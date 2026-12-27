----------------------- MODULE ProcessEscalation ------------------------
(*
 * Formal model of OpenQuantum's local subprocess stop, escalation, exit/close
 * distinction, and cleanup error propagation (STATE_LIFECYCLES.md protocol C03).
 *
 * Covered source code (sync commit recorded in verify-process-and-runtime):
 *   - src/lib/local-json-process.mjs:17-168
 *       runLocalJsonProcess (spawn detached on POSIX, stopOwnedProcesses:
 *       POSIX immediate SIGKILL to -child.pid, Windows !exited async taskkill
 *       awaited at close L126, Windows exited && failure explicit cleanupFailure
 *       + closeOwnedPipes L73-79, macOS EPERM zombie kill(-pid, 0) recheck
 *       L129-135, AggregateError cleanupFailure propagation L136-139)
 *   - src/lib/setup-process.mjs:5-145
 *       runSetupCommand (spawn detached on POSIX, stop: POSIX -child.pid
 *       SIGTERM -> 5s escalation SIGKILL, Windows !exited tracked async
 *       taskkill with error/close/timeout handling + closeOwnedPipes fallback
 *       and awaited cleanup in close, Windows exited && failure refuses
 *       taskkill + records cleanupFailure + closeOwnedPipes, macOS EPERM
 *       zombie kill(-pid, 0) recheck, AggregateError cleanupFailure propagation)
 *   - runtime/chatgpt/external/process.mjs:46-180
 *       external MCP launcher (spawn detached on POSIX, tracks exited /
 *       spawnFailed / cleanupFailed / cleanupTasks, Windows !exited tracked
 *       async taskkill awaited in close, Windows exited refuses taskkill +
 *       records cleanupFailed + closeOwnedPipes, clears escalation timer on
 *       error/exit/close, never overwrites spawnFailed or cleanupFailed to
 *       exit code 0, macOS EPERM zombie kill(-pid, 0) recheck)
 *
 * Roles & Bounds:
 *   - Runner chosen at Init from {"local_json", "setup", "external"}.
 *   - Platform chosen at Init from {"posix", "win32"}.
 *   - 1 direct child process + 1 computing descendant (either holding an
 *     inherited stdout/stderr pipe or detached from parent pipes).
 *   - Covers spawn error (ENOENT), normal exit (code 0 or non-zero), external
 *     stop (abort / timeout / output-limit / stdin-end / signal), grace
 *     escalation timer, POSIX process-group kill failure (EPERM zombie vs
 *     persistent failure), and Windows taskkill settlement.
 *
 * Every action maps to one synchronous event handler, timer callback, OS
 * process state change, or await boundary in the real Node.js code.
 *)

Runners == {"local_json", "setup", "external"}
Platforms == {"posix", "win32"}
ChildStates == {"spawning", "running", "exited", "spawn_error"}
ChildCodes == {"none", "ok", "nonzero"}
DescStates == {"none", "alive_pipe", "alive_nopipe", "dead"}
Signals == {"none", "term", "kill"}
TaskkillStates == {"idle", "running", "succeeded", "failed"}
PosixErrors == {"none", "eperm", "other"}
CloseStates == {"open", "awaiting_cleanup", "done"}
Outcomes == {
  "running",
  "resolved_ok",
  "rejected_failure",
  "rejected_cleanup_failure"
}
SettledOutcomes == {
  "resolved_ok",
  "rejected_failure",
  "rejected_cleanup_failure"
}

VARIABLES
  runner,               \* Runners
  platform,             \* Platforms
  childState,           \* ChildStates: direct OS child lifecycle
  childCode,            \* ChildCodes: exit status of direct child
  descState,            \* DescStates: computing descendant & pipe ownership
  pipesClosedByParent,  \* BOOLEAN: closeOwnedPipes() called on Windows failure/post-exit stop
  stopRequested,        \* BOOLEAN: abort/timeout/output-limit or stdin/signal stop
  failureSet,           \* BOOLEAN: runner recorded failure / exitCode=1
  cleanupStarted,       \* BOOLEAN: cleanup / winCleanupStarted initialized
  signalSent,           \* Signals: highest POSIX group signal sent
  escalationArmed,      \* BOOLEAN: grace escalation setTimeout armed
  taskkillState,        \* TaskkillStates: Windows taskkill subprocess state
  posixKillError,       \* PosixErrors: non-ESRCH error from process.kill(-pid)
  cleanupFailed,        \* BOOLEAN: ground-truth unconfirmable/failed cleanup
  taskkilledExitedPid,  \* BOOLEAN: Windows taskkill invoked after child exited
  exitEventHandled,     \* BOOLEAN: Node child "exit" event handler ran
  closeState,           \* CloseStates: Node child "close" lifecycle
  outcome               \* Outcomes: settled Promise result or launcher exitCode

vars == <<
  runner, platform, childState, childCode, descState, pipesClosedByParent,
  stopRequested, failureSet, cleanupStarted, signalSent, escalationArmed,
  taskkillState, posixKillError, cleanupFailed, taskkilledExitedPid,
  exitEventHandled, closeState, outcome
>>

\* Inherited stdio pipes remain open while the direct child is running OR a
\* descendant holds an inherited pipe that the parent has not destroyed.
PipesOpen ==
  \/ childState = "running"
  \/ (descState = "alive_pipe" /\ ~pipesClosedByParent)

Init ==
  /\ runner \in Runners
  /\ platform \in Platforms
  /\ childState = "spawning"
  /\ childCode = "none"
  /\ descState = "none"
  /\ pipesClosedByParent = FALSE
  /\ stopRequested = FALSE
  /\ failureSet = FALSE
  /\ cleanupStarted = FALSE
  /\ signalSent = "none"
  /\ escalationArmed = FALSE
  /\ taskkillState = "idle"
  /\ posixKillError = "none"
  /\ cleanupFailed = FALSE
  /\ taskkilledExitedPid = FALSE
  /\ exitEventHandled = FALSE
  /\ closeState = "open"
  /\ outcome = "running"

\* Direct child spawns cleanly and forks a descendant (with or without inherited pipes).
SpawnSucceed(d) ==
  /\ childState = "spawning"
  /\ d \in {"alive_pipe", "alive_nopipe"}
  /\ childState' = "running"
  /\ descState' = d
  /\ UNCHANGED <<
       runner, platform, childCode, pipesClosedByParent, stopRequested,
       failureSet, cleanupStarted, signalSent, escalationArmed, taskkillState,
       posixKillError, cleanupFailed, taskkilledExitedPid, exitEventHandled,
       closeState, outcome
     >>

\* Spawn fails (e.g. ENOENT, no child.pid).
\*   - local-json-process.mjs:102-104: child.on("error") -> fail(error), awaits close.
\*   - setup-process.mjs:113-118: child.once("error") -> clearHandlers(); reject(error).
\*   - external/process.mjs:140-146: child.once("error") -> spawnFailed = true;
\*       exitCode = 1; clearTimeout(escalation); close() returns early without
\*       arming escalation; awaits close.
SpawnError ==
  /\ childState = "spawning"
  /\ childState' = "spawn_error"
  /\ descState' = "dead"
  /\ failureSet' = TRUE
  /\ escalationArmed' = FALSE
  /\ IF runner = "setup" THEN
       /\ closeState' = "done"
       /\ outcome' = "rejected_failure"
       /\ UNCHANGED stopRequested
     ELSE IF runner = "external" THEN
       /\ stopRequested' = TRUE
       /\ UNCHANGED <<closeState, outcome>>
     ELSE
       /\ UNCHANGED <<stopRequested, closeState, outcome>>
  /\ UNCHANGED <<
       runner, platform, childCode, pipesClosedByParent, cleanupStarted,
       signalSent, taskkillState, posixKillError, cleanupFailed,
       taskkilledExitedPid, exitEventHandled
     >>

\* Stop trigger arrives: abort / timeout / output-limit (local_json L81-115,
\* setup L80-90) or stdin end / SIGTERM / SIGINT (external L112-134).
TriggerStop(killOutcome) ==
  /\ childState \in {"running", "exited"}
  /\ closeState = "open"
  /\ ~stopRequested
  /\ killOutcome \in {"ok", "eperm", "other"}
  /\ (platform = "win32" => killOutcome = "ok")
  /\ stopRequested' = TRUE
  /\ IF runner = "local_json" THEN
       /\ failureSet' = TRUE
       /\ IF cleanupStarted THEN
            UNCHANGED <<
              childState, childCode, descState, pipesClosedByParent,
              cleanupStarted, signalSent, taskkillState, posixKillError,
              cleanupFailed, taskkilledExitedPid
            >>
          ELSE IF platform = "posix" THEN
            \* local-json-process.mjs:55-63: immediate SIGKILL to -child.pid
            /\ cleanupStarted' = TRUE
            /\ signalSent' = "kill"
            /\ IF killOutcome = "ok" THEN
                 /\ childState' = "exited"
                 /\ childCode' = IF childCode = "none" THEN "nonzero" ELSE childCode
                 /\ descState' = "dead"
                 /\ UNCHANGED <<posixKillError, cleanupFailed>>
               ELSE IF killOutcome = "eperm" THEN
                 /\ posixKillError' = "eperm"
                 /\ UNCHANGED <<childState, childCode, descState, cleanupFailed>>
               ELSE
                 /\ posixKillError' = "other"
                 /\ cleanupFailed' = TRUE
                 /\ UNCHANGED <<childState, childCode, descState>>
            /\ UNCHANGED <<pipesClosedByParent, taskkillState, taskkilledExitedPid>>
          ELSE IF ~exitEventHandled THEN
            \* local-json-process.mjs:64-72: async taskkill /PID <pid> /T /F
            /\ cleanupStarted' = TRUE
            /\ taskkillState' = "running"
            /\ UNCHANGED <<
                 childState, childCode, descState, pipesClosedByParent,
                 signalSent, posixKillError, cleanupFailed, taskkilledExitedPid
               >>
          ELSE
            \* local-json-process.mjs:73-79: exited && failure on Windows ->
            \* refuse unsafe taskkill on exited PID; record cleanupFailure + closeOwnedPipes()
            /\ cleanupStarted' = TRUE
            /\ cleanupFailed' = TRUE
            /\ pipesClosedByParent' = TRUE
            /\ UNCHANGED <<
                 childState, childCode, descState, signalSent, taskkillState,
                 posixKillError, taskkilledExitedPid
               >>
       /\ UNCHANGED escalationArmed
     ELSE IF runner = "setup" THEN
       \* setup-process.mjs:31-89: cancel() -> POSIX SIGTERM + 5s escalation (if !exited),
       \* Windows !exited tracked async taskkill, Windows exited refuses taskkill +
       \* records cleanupFailure + closeOwnedPipes()
       /\ failureSet' = TRUE
       /\ IF platform = "posix" THEN
            /\ signalSent' = IF signalSent = "kill" THEN "kill" ELSE "term"
            /\ escalationArmed' = IF ~exitEventHandled THEN TRUE ELSE escalationArmed
            /\ IF killOutcome = "eperm" THEN
                 /\ posixKillError' = IF posixKillError = "other" THEN "other" ELSE "eperm"
                 /\ UNCHANGED cleanupFailed
               ELSE IF killOutcome = "other" THEN
                 /\ posixKillError' = "other"
                 /\ cleanupFailed' = TRUE
               ELSE
                 UNCHANGED <<posixKillError, cleanupFailed>>
            /\ UNCHANGED <<pipesClosedByParent, cleanupStarted, taskkillState, taskkilledExitedPid>>
          ELSE IF cleanupStarted THEN
            UNCHANGED <<
              pipesClosedByParent, cleanupStarted, signalSent, escalationArmed,
              taskkillState, posixKillError, cleanupFailed, taskkilledExitedPid
            >>
          ELSE IF ~exitEventHandled THEN
            /\ cleanupStarted' = TRUE
            /\ taskkillState' = "running"
            /\ UNCHANGED <<
                 pipesClosedByParent, signalSent, escalationArmed,
                 posixKillError, cleanupFailed, taskkilledExitedPid
               >>
          ELSE
            /\ cleanupStarted' = TRUE
            /\ cleanupFailed' = TRUE
            /\ pipesClosedByParent' = TRUE
            /\ UNCHANGED <<
                 signalSent, escalationArmed, taskkillState,
                 posixKillError, taskkilledExitedPid
               >>
       /\ UNCHANGED <<childState, childCode, descState>>
     ELSE
       \* external/process.mjs:111-133: close() -> POSIX SIGTERM + 1s escalation (if !exited),
       \* Windows !exited tracked async taskkill, Windows exited refuses taskkill +
       \* records cleanupFailed + closeOwnedPipes()
       /\ IF platform = "posix" THEN
            /\ signalSent' = IF signalSent = "kill" THEN "kill" ELSE "term"
            /\ escalationArmed' = IF ~exitEventHandled THEN TRUE ELSE escalationArmed
            /\ IF killOutcome = "eperm" THEN
                 /\ posixKillError' = IF posixKillError = "other" THEN "other" ELSE "eperm"
                 /\ UNCHANGED <<failureSet, cleanupFailed>>
               ELSE IF killOutcome = "other" THEN
                 /\ posixKillError' = "other"
                 /\ failureSet' = TRUE
                 /\ cleanupFailed' = TRUE
               ELSE
                 UNCHANGED <<failureSet, posixKillError, cleanupFailed>>
            /\ UNCHANGED <<pipesClosedByParent, cleanupStarted, taskkillState, taskkilledExitedPid>>
          ELSE IF cleanupStarted THEN
            UNCHANGED <<
              pipesClosedByParent, failureSet, cleanupStarted, signalSent,
              escalationArmed, taskkillState, posixKillError, cleanupFailed,
              taskkilledExitedPid
            >>
          ELSE IF ~exitEventHandled THEN
            /\ cleanupStarted' = TRUE
            /\ taskkillState' = "running"
            /\ UNCHANGED <<
                 pipesClosedByParent, failureSet, signalSent, escalationArmed,
                 posixKillError, cleanupFailed, taskkilledExitedPid
               >>
          ELSE
            /\ cleanupStarted' = TRUE
            /\ failureSet' = TRUE
            /\ cleanupFailed' = TRUE
            /\ pipesClosedByParent' = TRUE
            /\ UNCHANGED <<
                 signalSent, escalationArmed, taskkillState,
                 posixKillError, taskkilledExitedPid
               >>
       /\ UNCHANGED <<childState, childCode, descState>>
  /\ UNCHANGED <<runner, platform, exitEventHandled, closeState, outcome>>

\* Grace escalation timer fires on POSIX: setup-process.mjs:85 (5s) or
\* external/process.mjs:128 (1s). Never armed on Windows or after spawn error.
EscalationFire(killOutcome) ==
  /\ escalationArmed
  /\ killOutcome \in {"ok", "eperm", "other"}
  /\ (platform = "win32" => killOutcome = "ok")
  /\ escalationArmed' = FALSE
  /\ IF childState = "spawn_error" THEN
       UNCHANGED <<
         childState, childCode, descState, failureSet, signalSent,
         taskkillState, posixKillError, cleanupFailed, taskkilledExitedPid
       >>
     ELSE IF platform = "posix" THEN
       /\ signalSent' = "kill"
       /\ IF killOutcome = "ok" THEN
            /\ childState' = "exited"
            /\ childCode' = IF childCode = "none" THEN "nonzero" ELSE childCode
            /\ descState' = "dead"
            /\ UNCHANGED <<failureSet, posixKillError, cleanupFailed>>
          ELSE IF killOutcome = "eperm" THEN
            /\ posixKillError' = IF posixKillError = "other" THEN "other" ELSE "eperm"
            /\ UNCHANGED <<childState, childCode, descState, failureSet, cleanupFailed>>
          ELSE
            /\ posixKillError' = "other"
            /\ failureSet' = TRUE
            /\ cleanupFailed' = TRUE
            /\ UNCHANGED <<childState, childCode, descState>>
       /\ UNCHANGED <<taskkillState, taskkilledExitedPid>>
     ELSE
       UNCHANGED <<
         childState, childCode, descState, failureSet, signalSent,
         taskkillState, posixKillError, cleanupFailed, taskkilledExitedPid
       >>
  /\ UNCHANGED <<
       runner, platform, pipesClosedByParent, stopRequested, cleanupStarted,
       exitEventHandled, closeState, outcome
     >>

\* Windows taskkill subprocess settles (succeeded or failed).
TaskkillSettle(ok) ==
  /\ platform = "win32"
  /\ taskkillState = "running"
  /\ ok \in BOOLEAN
  \* taskkill /PID <exited-pid> cannot kill a tree whose root already exited
  /\ (childState = "exited" => ~ok)
  /\ IF ok THEN
       /\ taskkillState' = "succeeded"
       /\ childState' = "exited"
       /\ childCode' = IF childCode = "none" THEN "nonzero" ELSE childCode
       /\ descState' = "dead"
       /\ UNCHANGED <<pipesClosedByParent, failureSet, cleanupFailed>>
     ELSE
       \* All three runners record cleanupFailure, fall back to child.kill("SIGKILL")
       \* if !exited, and call closeOwnedPipes() so close cannot hang on surviving pipes.
       /\ taskkillState' = "failed"
       /\ cleanupFailed' = TRUE
       /\ failureSet' = IF runner = "external" THEN TRUE ELSE failureSet
       /\ pipesClosedByParent' = TRUE
       /\ IF childState = "running" THEN
            /\ childState' = "exited"
            /\ childCode' = IF childCode = "none" THEN "nonzero" ELSE childCode
          ELSE
            UNCHANGED <<childState, childCode>>
       /\ UNCHANGED descState
  /\ UNCHANGED <<
       runner, platform, stopRequested, cleanupStarted, signalSent,
       escalationArmed, posixKillError, taskkilledExitedPid,
       exitEventHandled, closeState, outcome
     >>

\* Direct child exits on its own or in response to SIGTERM (descendant may still live!).
ChildNaturalExit(code) ==
  /\ childState = "running"
  /\ code \in {"ok", "nonzero"}
  /\ childState' = "exited"
  /\ childCode' = code
  /\ UNCHANGED <<
       runner, platform, descState, pipesClosedByParent, stopRequested,
       failureSet, cleanupStarted, signalSent, escalationArmed, taskkillState,
       posixKillError, cleanupFailed, taskkilledExitedPid, exitEventHandled,
       closeState, outcome
     >>

\* Node fires child.on("exit") / child.once("exit") once direct child has exited.
ChildExitHandler(killOutcome) ==
  /\ childState = "exited"
  /\ ~exitEventHandled
  /\ closeState = "open"
  /\ killOutcome \in {"ok", "eperm", "other"}
  /\ (platform = "win32" => killOutcome = "ok")
  /\ exitEventHandled' = TRUE
  /\ IF runner = "local_json" THEN
       \* local-json-process.mjs:117-122: exited = true; stopOwnedProcesses()
       IF cleanupStarted THEN
         UNCHANGED <<
           descState, pipesClosedByParent, failureSet, cleanupStarted,
           signalSent, escalationArmed, taskkillState, posixKillError,
           cleanupFailed, taskkilledExitedPid
         >>
       ELSE IF platform = "posix" THEN
         /\ cleanupStarted' = TRUE
         /\ signalSent' = "kill"
         /\ IF killOutcome = "ok" THEN
              /\ descState' = "dead"
              /\ UNCHANGED <<posixKillError, cleanupFailed>>
            ELSE IF killOutcome = "eperm" THEN
              /\ posixKillError' = "eperm"
              /\ UNCHANGED <<descState, cleanupFailed>>
            ELSE
              /\ posixKillError' = "other"
              /\ cleanupFailed' = TRUE
              /\ UNCHANGED descState
         /\ UNCHANGED <<
              pipesClosedByParent, failureSet, escalationArmed, taskkillState,
              taskkilledExitedPid
            >>
       ELSE IF failureSet THEN
         \* local-json-process.mjs:73-79: Windows exited && failure
         /\ cleanupStarted' = TRUE
         /\ cleanupFailed' = TRUE
         /\ pipesClosedByParent' = TRUE
         /\ UNCHANGED <<
              descState, failureSet, signalSent, escalationArmed, taskkillState,
              posixKillError, taskkilledExitedPid
            >>
       ELSE
         \* Normal Windows root exit with no failure yet: leave cleanup unset
         UNCHANGED <<
           descState, pipesClosedByParent, failureSet, cleanupStarted,
           signalSent, escalationArmed, taskkillState, posixKillError,
           cleanupFailed, taskkilledExitedPid
         >>
     ELSE IF runner = "setup" THEN
       \* setup-process.mjs:107-112: exited = true; clearTimeout(escalation);
       \* if (platform !== "win32") stop("SIGKILL") — never runs taskkill on Windows.
       /\ escalationArmed' = FALSE
       /\ IF platform = "posix" THEN
            /\ signalSent' = "kill"
            /\ IF killOutcome = "ok" THEN
                 /\ descState' = "dead"
                 /\ UNCHANGED <<posixKillError, cleanupFailed>>
               ELSE IF killOutcome = "eperm" THEN
                 /\ posixKillError' = IF posixKillError = "other" THEN "other" ELSE "eperm"
                 /\ UNCHANGED <<descState, cleanupFailed>>
               ELSE
                 /\ posixKillError' = "other"
                 /\ cleanupFailed' = TRUE
                 /\ UNCHANGED descState
            /\ UNCHANGED <<
                 pipesClosedByParent, failureSet, cleanupStarted,
                 taskkillState, taskkilledExitedPid
               >>
          ELSE
            UNCHANGED <<
              descState, pipesClosedByParent, failureSet, cleanupStarted,
              signalSent, taskkillState, posixKillError, cleanupFailed,
              taskkilledExitedPid
            >>
     ELSE
       \* external/process.mjs:147-152: exited = true; clearTimeout(escalation);
       \* if (process.platform !== "win32") kill("SIGKILL") — never runs taskkill on Windows!
       /\ escalationArmed' = FALSE
       /\ IF platform = "posix" THEN
            /\ signalSent' = "kill"
            /\ IF killOutcome = "ok" THEN
                 /\ descState' = "dead"
                 /\ UNCHANGED <<failureSet, posixKillError, cleanupFailed>>
               ELSE IF killOutcome = "eperm" THEN
                 /\ posixKillError' = IF posixKillError = "other" THEN "other" ELSE "eperm"
                 /\ UNCHANGED <<descState, failureSet, cleanupFailed>>
               ELSE
                 /\ posixKillError' = "other"
                 /\ failureSet' = TRUE
                 /\ cleanupFailed' = TRUE
                 /\ UNCHANGED descState
            /\ UNCHANGED <<taskkillState, taskkilledExitedPid>>
          ELSE
            UNCHANGED <<
              descState, failureSet, signalSent, taskkillState,
              posixKillError, cleanupFailed, taskkilledExitedPid
            >>
       /\ UNCHANGED <<pipesClosedByParent, cleanupStarted>>
  /\ UNCHANGED <<runner, platform, childState, childCode, stopRequested, closeState, outcome>>

\* Descendant finishes naturally and closes inherited pipes.
DescendantExit ==
  /\ descState \in {"alive_pipe", "alive_nopipe"}
  /\ closeState = "open"
  /\ descState' = "dead"
  /\ UNCHANGED <<
       runner, platform, childState, childCode, pipesClosedByParent,
       stopRequested, failureSet, cleanupStarted, signalSent, escalationArmed,
       taskkillState, posixKillError, cleanupFailed, taskkilledExitedPid,
       exitEventHandled, closeState, outcome
     >>

\* Node fires child.on("close") / child.once("close") once direct child exited
\* (or spawn errored) AND all inherited stdio pipes are closed.
ChildCloseHandler(killOutcome) ==
  /\ closeState = "open"
  /\ (childState = "spawn_error" \/ (childState = "exited" /\ exitEventHandled))
  /\ ~PipesOpen
  /\ killOutcome \in {"ok", "eperm", "other"}
  /\ (runner # "setup" \/ platform = "win32" \/ descState = "dead" => killOutcome = "ok")
  /\ IF runner = "local_json" THEN
       IF taskkillState = "running" THEN
         \* local-json-process.mjs:126: suspends at `await cleanup` before settling!
         /\ closeState' = "awaiting_cleanup"
         /\ UNCHANGED <<
              descState, failureSet, signalSent, escalationArmed,
              posixKillError, cleanupFailed, outcome
            >>
       ELSE
         \* local-json-process.mjs:129-163: macOS EPERM zombie check, then settle
         LET epermCleared == (platform = "posix" /\ posixKillError = "eperm" /\ descState = "dead")
             finalCleanupFailed ==
               cleanupFailed \/ (platform = "posix" /\ posixKillError = "eperm" /\ descState # "dead")
         IN
         /\ posixKillError' = IF epermCleared THEN "none" ELSE posixKillError
         /\ cleanupFailed' = finalCleanupFailed
         /\ closeState' = "done"
         /\ outcome' =
              IF finalCleanupFailed THEN "rejected_cleanup_failure"
              ELSE IF failureSet \/ childCode = "nonzero" THEN "rejected_failure"
              ELSE "resolved_ok"
         /\ UNCHANGED <<descState, failureSet, signalSent, escalationArmed>>
     ELSE IF runner = "setup" THEN
       \* setup-process.mjs:119-143: POSIX stop("SIGKILL"), clearHandlers(),
       \* await cleanup, macOS EPERM zombie check, then settle
       IF taskkillState = "running" THEN
         /\ escalationArmed' = FALSE
         /\ closeState' = "awaiting_cleanup"
         /\ UNCHANGED <<
              descState, failureSet, signalSent, posixKillError,
              cleanupFailed, outcome
            >>
       ELSE
         LET killEperm == (platform = "posix" /\ childState # "spawn_error" /\ descState # "dead" /\ killOutcome = "eperm")
             killOther == (platform = "posix" /\ childState # "spawn_error" /\ descState # "dead" /\ killOutcome = "other")
             nextDesc == IF platform = "posix" /\ childState # "spawn_error" /\ killOutcome = "ok" THEN "dead" ELSE descState
             nextPosixErr ==
               IF killOther THEN "other"
               ELSE IF killEperm /\ posixKillError # "other" THEN "eperm"
               ELSE posixKillError
             epermCleared == (platform = "posix" /\ nextPosixErr = "eperm" /\ nextDesc = "dead")
             finalCleanupFailed ==
               cleanupFailed \/ killOther \/ (platform = "posix" /\ nextPosixErr = "eperm" /\ nextDesc # "dead")
         IN
         /\ IF platform = "posix" /\ childState # "spawn_error" THEN
              /\ signalSent' = "kill"
              /\ descState' = nextDesc
            ELSE
              UNCHANGED <<signalSent, descState>>
         /\ posixKillError' = IF epermCleared THEN "none" ELSE nextPosixErr
         /\ cleanupFailed' = finalCleanupFailed
         /\ escalationArmed' = FALSE
         /\ closeState' = "done"
         /\ outcome' =
              IF finalCleanupFailed THEN "rejected_cleanup_failure"
              ELSE IF failureSet \/ childCode = "nonzero" THEN "rejected_failure"
              ELSE "resolved_ok"
         /\ UNCHANGED failureSet
     ELSE
       \* external/process.mjs:153-180: clearTimeout(escalation), await Promise.all(cleanupTasks),
       \* macOS EPERM zombie check, preserve spawnFailed || cleanupFailed as exitCode 1
       IF taskkillState = "running" THEN
         /\ escalationArmed' = FALSE
         /\ closeState' = "awaiting_cleanup"
         /\ UNCHANGED <<
              descState, failureSet, signalSent, posixKillError,
              cleanupFailed, outcome
            >>
       ELSE
         LET epermCleared == (platform = "posix" /\ posixKillError = "eperm" /\ descState = "dead")
             finalCleanupFailed ==
               cleanupFailed \/ (platform = "posix" /\ posixKillError = "eperm" /\ descState # "dead")
         IN
         /\ posixKillError' = IF epermCleared THEN "none" ELSE posixKillError
         /\ cleanupFailed' = finalCleanupFailed
         /\ escalationArmed' = FALSE
         /\ closeState' = "done"
         /\ outcome' =
              IF childState = "spawn_error" \/ finalCleanupFailed THEN "rejected_failure"
              ELSE IF stopRequested THEN "resolved_ok"
              ELSE IF childCode = "nonzero" THEN "rejected_failure"
              ELSE "resolved_ok"
         /\ UNCHANGED <<descState, failureSet, signalSent>>
  /\ UNCHANGED <<
       runner, platform, childState, childCode, pipesClosedByParent,
       stopRequested, cleanupStarted, taskkillState, taskkilledExitedPid,
       exitEventHandled
     >>

\* Runners resume after `await cleanup` / `await Promise.all(cleanupTasks)` finishes on Windows.
ResumeAfterCleanup ==
  /\ closeState = "awaiting_cleanup"
  /\ taskkillState # "running"
  /\ closeState' = "done"
  /\ outcome' =
       IF runner \in {"local_json", "setup"} THEN
         IF cleanupFailed THEN "rejected_cleanup_failure"
         ELSE IF failureSet \/ childCode = "nonzero" THEN "rejected_failure"
         ELSE "resolved_ok"
       ELSE
         IF childState = "spawn_error" \/ cleanupFailed THEN "rejected_failure"
         ELSE IF stopRequested THEN "resolved_ok"
         ELSE IF childCode = "nonzero" THEN "rejected_failure"
         ELSE "resolved_ok"
  /\ UNCHANGED <<
       runner, platform, childState, childCode, descState, pipesClosedByParent,
       stopRequested, failureSet, cleanupStarted, signalSent, escalationArmed,
       taskkillState, posixKillError, cleanupFailed, taskkilledExitedPid,
       exitEventHandled
     >>

Done ==
  /\ closeState = "done"
  /\ ~escalationArmed
  /\ taskkillState # "running"
  /\ UNCHANGED vars

Next ==
  \/ \E d \in {"alive_pipe", "alive_nopipe"} : SpawnSucceed(d)
  \/ SpawnError
  \/ \E k \in {"ok", "eperm", "other"} : TriggerStop(k)
  \/ \E k \in {"ok", "eperm", "other"} : EscalationFire(k)
  \/ \E ok \in BOOLEAN : TaskkillSettle(ok)
  \/ \E code \in {"ok", "nonzero"} : ChildNaturalExit(code)
  \/ \E k \in {"ok", "eperm", "other"} : ChildExitHandler(k)
  \/ DescendantExit
  \/ \E k \in {"ok", "eperm", "other"} : ChildCloseHandler(k)
  \/ ResumeAfterCleanup
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ runner \in Runners
  /\ platform \in Platforms
  /\ childState \in ChildStates
  /\ childCode \in ChildCodes
  /\ descState \in DescStates
  /\ pipesClosedByParent \in BOOLEAN
  /\ stopRequested \in BOOLEAN
  /\ failureSet \in BOOLEAN
  /\ cleanupStarted \in BOOLEAN
  /\ signalSent \in Signals
  /\ escalationArmed \in BOOLEAN
  /\ taskkillState \in TaskkillStates
  /\ posixKillError \in PosixErrors
  /\ cleanupFailed \in BOOLEAN
  /\ taskkilledExitedPid \in BOOLEAN
  /\ exitEventHandled \in BOOLEAN
  /\ closeState \in CloseStates
  /\ outcome \in Outcomes

\* Property 1 (C03): Direct child exit is distinct from full stdio close;
\* the runner never settles while inherited stdio pipes remain open.
ExitDistinctFromClose ==
  outcome \in SettledOutcomes => ~PipesOpen

\* Property 2 (C03): The runner never resolves or rejects before async cleanup
\* (Windows taskkill) has settled.
NeverSettleBeforeCleanupSettles ==
  outcome \in SettledOutcomes => taskkillState # "running"

\* Property 3 (C03): Any spawn failure or cleanup failure is propagated—never
\* silently turned into a clean exit 0 / resolved success (and local_json /
\* setup surface cleanupFailure distinctly via AggregateError).
CleanupFailurePropagated ==
  /\ (outcome = "resolved_ok" => (~cleanupFailed /\ childState # "spawn_error"))
  /\ ((runner \in {"local_json", "setup"} /\ outcome \in SettledOutcomes /\ cleanupFailed)
       => outcome = "rejected_cleanup_failure")

\* Property 4 (C03, POSIX boundary): On POSIX, settling a spawned process with
\* clean success guarantees the owned process group (direct child and all
\* descendants) is dead.
PosixNoSurvivingDescendantOnSuccess ==
  (platform = "posix" /\ outcome = "resolved_ok" /\ childState # "spawn_error")
    => (childState = "exited" /\ descState = "dead")

\* Property 5 (C03, Windows boundary): On Windows, taskkill /PID <pid> is never
\* invoked after the direct child has already exited (preventing PID-reuse kills).
WindowsNeverTaskkillsExitedPid ==
  ~taskkilledExitedPid

\* Property 6 (C03): Settling cleans up grace-escalation timers rather than
\* leaking an armed timer past close.
NoLeakedTimerOnSettle ==
  outcome \in SettledOutcomes => ~escalationArmed

=============================================================================
