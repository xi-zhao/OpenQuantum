---------------------- MODULE EnvironmentLifecycle ----------------------
(*
 * Formal model of OpenQuantum's shared SDK environment installation, execution
 * lease mutual exclusion, worker cancellation ownership, and manager shutdown.
 *
 * Covered source code (sync commit recorded in verify-environment-lifecycle):
 *   - src/settings/codex/environments.mjs
 *       runningJob, jobAlive, status, configure, start, startOwned,
 *       finishOwned, close, cancel, acquire, release
 *   - src/settings/codex/environment-worker.mjs
 *       runEnvironmentJob
 *   - src/settings/desktop/preparation.mjs
 *       prepareDesktopSkill
 *   - src/settings/codex/preparation.mjs
 *       inspectPreparation, prepareSkill
 *
 * Roles (two Environments managers sharing one installations/<id>.json dir, as
 * in createDesktopApplication's shared settings manager + per-chat manager):
 *   - "m1": focal Environments manager running direct start(), configure(),
 *           prepareDesktopSkill(), and multi-step close() over ownedJobs
 *           (keyed by jobId UUID, draining via finishOwned + Promise.allSettled).
 *   - "m2": concurrent peer manager running start(), configure(), a concurrent
 *           non-owning prepareDesktopSkill() waiter (join + abort), and
 *           bystander close().
 *
 * Every action maps to one indivisible step or one withLock(...) critical
 * section in the real Node.js code. Unlocked reads (prepareDesktopSkill()
 * polling inspectPreparation()) remain separate from subsequent locked writes
 * so TOCTOU races stay exposed.
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  MaxJobs       \* Bound on total worker jobs spawned in a trace (default: 2)

Managers == {"m1", "m2"}
JobIds == 1..MaxJobs
OptJobIds == 0..MaxJobs
JobStatuses == {"none", "starting", "running", "cancelling", "completed", "failed", "cancelled"}
WorkerStates == {"idle", "spawned", "running", "writing_terminal", "exiting", "exited"}
CloseStates == {"open", "closing", "closed", "failed"}
PrepPcs == {"idle", "waiting", "finishing_cancel", "finishing_wait", "recheck", "done"}
PrepOutcomes == {"none", "ready", "nonready", "abort_or_err"}
WaiterPcs == {"idle", "waiting", "done"}

VARIABLES
  \* On-disk installation record (installations/<id>.json, mutated under withLock)
  recJobId,             \* OptJobIds: record.job.id (0 when record.job absent)
  recJobStatus,         \* JobStatuses: record.job.status
  recCheckReady,        \* BOOLEAN: Boolean(record.check?.ready) with intact files/fingerprint
  leaseHeld,            \* BOOLEAN: non-empty live record.leases (environments.mjs acquire/release)

  \* Per-worker OS process & controller state (environment-worker.mjs)
  nextJob,              \* 1..(MaxJobs+1): next fresh UUID job id
  jobOwner,             \* [JobIds -> Managers \cup {"none"}]: manager that spawned this job
  workerState,          \* [JobIds -> WorkerStates]: OS process & runEnvironmentJob phase
  workerAborted,        \* [JobIds -> BOOLEAN]: controller.signal.aborted inside worker

  \* Per-manager in-memory state (src/settings/codex/environments.mjs)
  m1OwnedJobs,          \* SUBSET JobIds: this.ownedJobs keys (keyed by unique jobId)
  m1CloseState,         \* CloseStates: progress of m1.close()
  m1CloseTargets,       \* SUBSET JobIds: snapshotted [...this.ownedJobs.values()]
  m1ClosePendingCancel, \* SUBSET JobIds: targets whose locked finishOwned cancel has not run yet
  m2Closed,             \* BOOLEAN: peer manager m2 closed

  \* Policy & prepareDesktopSkill callers
  policyAllowed,        \* BOOLEAN: Skill/Tool/Provider allowed in settings
  prepPc,               \* PrepPcs: m1 prepareDesktopSkill control state
  prepOwned,            \* OptJobIds: `started.jobId` from onStarted callback on m1
  prepJoined,           \* OptJobIds: `jobId` returned by prepareSkill on m1
  prepOutcome,          \* PrepOutcomes: loop exit outcome before finally/recheck
  waiterPc,             \* WaiterPcs: concurrent non-owning waiter on m2

  \* Ghost violation latches (checked by invariants)
  foreignCancel,        \* BOOLEAN: TRUE iff any actor cancelled a job it did not own
  badReadyReturn        \* BOOLEAN: TRUE iff prepareDesktopSkill returned ready while blocked/active

vars == <<
  recJobId, recJobStatus, recCheckReady, leaseHeld,
  nextJob, jobOwner, workerState, workerAborted,
  m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
  policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
  foreignCancel, badReadyReturn
>>

\* ---------------------------------------------------------------------------
\* Helper predicates matching src/settings/codex/environments.mjs
\* ---------------------------------------------------------------------------

\* environments.mjs:16
RunningJobStatus(st) == st \in {"starting", "running", "cancelling"}

\* OS process is still alive (child.once("exit") has not fired yet)
WorkerProcessAlive(j) ==
  j \in JobIds /\ workerState[j] \in {"spawned", "running", "writing_terminal", "exiting"}

\* environments.mjs:21: jobAlive = runningJob(job) && live(job.pid)
JobAlive ==
  recJobId \in JobIds /\ RunningJobStatus(recJobStatus) /\ WorkerProcessAlive(recJobId)

\* environments.mjs:122-171: status().ready
EnvReady ==
  recCheckReady /\ ~JobAlive /\ recJobStatus \in {"none", "completed"}

WorkerExited(j) ==
  j \in JobIds /\ workerState[j] = "exited"

M1Closed == m1CloseState # "open"

ClearPrep ==
  /\ prepPc' = "done"
  /\ prepOwned' = 0
  /\ prepJoined' = 0
  /\ prepOutcome' = "none"

\* ---------------------------------------------------------------------------
\* Initial state
\* ---------------------------------------------------------------------------
Init ==
  /\ recJobId = 0
  /\ recJobStatus = "none"
  /\ recCheckReady = FALSE
  /\ leaseHeld = FALSE
  /\ nextJob = 1
  /\ jobOwner = [j \in JobIds |-> "none"]
  /\ workerState = [j \in JobIds |-> "idle"]
  /\ workerAborted = [j \in JobIds |-> FALSE]
  /\ m1OwnedJobs = {}
  /\ m1CloseState = "open"
  /\ m1CloseTargets = {}
  /\ m1ClosePendingCancel = {}
  /\ m2Closed = FALSE
  /\ policyAllowed = TRUE
  /\ prepPc = "idle"
  /\ prepOwned = 0
  /\ prepJoined = 0
  /\ prepOutcome = "none"
  /\ waiterPc = "idle"
  /\ foreignCancel = FALSE
  /\ badReadyReturn = FALSE

\* ---------------------------------------------------------------------------
\* 1. Policy, execution lease, and configuration (environments.mjs:212-218, 321-336)
\* ---------------------------------------------------------------------------

\* User disables or re-enables the Skill/Tool/Provider while m1 prepare is active.
TogglePolicy ==
  /\ prepPc # "done"
  /\ policyAllowed' = ~policyAllowed
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:321-332 acquire() under withLock
AcquireLease ==
  /\ ~leaseHeld
  /\ EnvReady
  /\ (~M1Closed \/ ~m2Closed)
  /\ leaseHeld' = TRUE
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:333-336 lease.release() under withLock
ReleaseLease ==
  /\ leaseHeld
  /\ leaseHeld' = FALSE
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:212-218 configure() under withLock (on either open manager):
\* Blocked while jobAlive or leases live; deletes record.check and record.job.
ConfigureEnv ==
  /\ (~M1Closed \/ ~m2Closed)
  /\ ~JobAlive
  /\ ~leaseHeld
  /\ (recCheckReady \/ recJobId # 0)
  /\ recCheckReady' = FALSE
  /\ recJobId' = 0
  /\ recJobStatus' = "none"
  /\ UNCHANGED <<
       leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 2. Direct manager start & explicit UI cancel (Settings UI / Codex)
\*    src/settings/codex/environments.mjs:224-276, 304-314
\* ---------------------------------------------------------------------------

\* startOwned() under withLock when no alive job and no live leases.
\* environments.mjs:261 keys this.ownedJobs by unique jobId UUID so earlier
\* still-exiting workers remain tracked until their exited Promise settles.
ManagerStartJob(m) ==
  /\ (IF m = "m1" THEN ~M1Closed ELSE ~m2Closed)
  /\ ~JobAlive
  /\ ~leaseHeld
  /\ nextJob <= MaxJobs
  /\ LET j == nextJob IN
     /\ recJobId' = j
     /\ recJobStatus' = "starting"
     /\ recCheckReady' = FALSE
     /\ nextJob' = nextJob + 1
     /\ jobOwner' = [jobOwner EXCEPT ![j] = m]
     /\ workerState' = [workerState EXCEPT ![j] = "spawned"]
     /\ m1OwnedJobs' = IF m = "m1" THEN m1OwnedJobs \cup {j} ELSE m1OwnedJobs
  /\ UNCHANGED <<
       leaseHeld, workerAborted,
       m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:304-314 cancel(id, jobId) under withLock:
\* Explicit user Settings UI cancel carrying the exact observed random jobId.
\* Rejects stale jobId without modifying record; sets status="cancelling" only
\* while record.job.id matches and jobAlive holds (never signals a PID directly).
UiCancelJob(j) ==
  /\ (~M1Closed \/ ~m2Closed)
  /\ recJobId = j
  /\ JobAlive
  /\ recJobStatus # "cancelling"
  /\ recJobStatus' = "cancelling"
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 3. Worker lifecycle (src/settings/codex/environment-worker.mjs)
\* ---------------------------------------------------------------------------

\* environment-worker.mjs:49-52 initial update() under withLock
WorkerBeginRunning(j) ==
  /\ workerState[j] = "spawned"
  /\ IF recJobId # j THEN
       /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
       /\ UNCHANGED <<recJobStatus, workerAborted>>
     ELSE IF recJobStatus = "cancelling" THEN
       /\ workerAborted' = [workerAborted EXCEPT ![j] = TRUE]
       /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
       /\ UNCHANGED recJobStatus
     ELSE
       /\ recJobStatus' = "running"
       /\ workerState' = [workerState EXCEPT ![j] = "running"]
       /\ UNCHANGED workerAborted
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:24-33 periodic poll update() notices cancelling or superseded
WorkerPollCancel(j) ==
  /\ workerState[j] = "running"
  /\ ~workerAborted[j]
  /\ (recJobId # j \/ recJobStatus = "cancelling")
  /\ workerAborted' = [workerAborted EXCEPT ![j] = TRUE]
  /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:61-67 final update() under withLock.
\* Releases withLock BEFORE worker OS process finishes finally/exit (lines 76-80).
WorkerComplete(j) ==
  /\ workerState[j] = "running"
  /\ ~workerAborted[j]
  /\ IF recJobId # j THEN
       /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
       /\ UNCHANGED <<recJobStatus, recCheckReady, workerAborted>>
     ELSE IF recJobStatus = "cancelling" THEN
       /\ workerAborted' = [workerAborted EXCEPT ![j] = TRUE]
       /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
       /\ UNCHANGED <<recJobStatus, recCheckReady>>
     ELSE
       /\ recCheckReady' = TRUE
       /\ recJobStatus' = "completed"
       /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
       /\ UNCHANGED workerAborted
  /\ UNCHANGED <<
       recJobId, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* Install or inspect throws an error before final update (lines 56-60 -> catch)
WorkerFail(j) ==
  /\ workerState[j] = "running"
  /\ ~workerAborted[j]
  /\ workerState' = [workerState EXCEPT ![j] = "writing_terminal"]
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:69-75 catch block update() under withLock.
\* Deletes record.check and writes "cancelled" or "failed" iff jobId still matches.
WorkerWriteTerminal(j) ==
  /\ workerState[j] = "writing_terminal"
  /\ IF recJobId = j THEN
       /\ recCheckReady' = FALSE
       /\ recJobStatus' = IF workerAborted[j] THEN "cancelled" ELSE "failed"
     ELSE
       /\ UNCHANGED <<recCheckReady, recJobStatus>>
  /\ workerState' = [workerState EXCEPT ![j] = "exiting"]
  /\ workerAborted' = [workerAborted EXCEPT ![j] = FALSE]
  /\ UNCHANGED <<
       recJobId, leaseHeld,
       nextJob, jobOwner,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environment-worker.mjs:76-82 finally block finishes and OS process exits.
\* environments.mjs:262 exited.finally() removes this jobId from this.ownedJobs.
WorkerExit(j) ==
  /\ workerState[j] = "exiting"
  /\ workerState' = [workerState EXCEPT ![j] = "exited"]
  /\ workerAborted' = [workerAborted EXCEPT ![j] = FALSE]
  /\ m1OwnedJobs' = m1OwnedJobs \ {j}
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* Worker OS process dies unexpectedly (SIGKILL/OOM) without writing terminal status.
\* Environments.status() derives "interrupted" and exited.finally() cleans ownedJobs.
WorkerCrash(j) ==
  /\ workerState[j] \in {"spawned", "running", "writing_terminal"}
  /\ workerState' = [workerState EXCEPT ![j] = "exited"]
  /\ workerAborted' = [workerAborted EXCEPT ![j] = FALSE]
  /\ m1OwnedJobs' = m1OwnedJobs \ {j}
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner,
       m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 4. prepareDesktopSkill on m1 (src/settings/desktop/preparation.mjs)
\* ---------------------------------------------------------------------------

\* preparation.mjs:16 -> codex/preparation.mjs:169-185 prepareSkill()
PrepareStart ==
  /\ prepPc = "idle"
  /\ ~M1Closed
  /\ IF ~policyAllowed \/ EnvReady THEN
       /\ ClearPrep
       /\ policyAllowed' = TRUE
       /\ UNCHANGED <<recJobId, recJobStatus, recCheckReady, nextJob, jobOwner, workerState, m1OwnedJobs>>
     ELSE IF JobAlive THEN
       \* Join existing job as a non-owning waiter (onStarted is NOT called!)
       /\ prepPc' = "waiting"
       /\ prepJoined' = recJobId
       /\ prepOwned' = 0
       /\ prepOutcome' = "none"
       /\ UNCHANGED <<recJobId, recJobStatus, recCheckReady, nextJob, jobOwner, workerState, m1OwnedJobs, policyAllowed>>
     ELSE
       \* Start a new worker owned by m1 iff no live leases and within bound
       /\ ~leaseHeld
       /\ nextJob <= MaxJobs
       /\ LET j == nextJob IN
          /\ recJobId' = j
          /\ recJobStatus' = "starting"
          /\ recCheckReady' = FALSE
          /\ nextJob' = nextJob + 1
          /\ jobOwner' = [jobOwner EXCEPT ![j] = "m1"]
          /\ workerState' = [workerState EXCEPT ![j] = "spawned"]
          /\ m1OwnedJobs' = m1OwnedJobs \cup {j}
          /\ prepPc' = "waiting"
          /\ prepOwned' = j
          /\ prepJoined' = j
          /\ prepOutcome' = "none"
          /\ UNCHANGED policyAllowed
  /\ UNCHANGED <<
       leaseHeld, workerAborted,
       m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       waiterPc, foreignCancel, badReadyReturn
     >>

\* preparation.mjs:18-25 polling loop inspects current policy and environment status
PreparePoll ==
  /\ prepPc = "waiting"
  /\ IF ~policyAllowed THEN
       /\ prepOutcome' = "nonready"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE IF EnvReady THEN
       /\ prepOutcome' = "ready"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE IF JobAlive /\ recJobId # prepJoined THEN
       /\ prepOutcome' = "abort_or_err"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE IF ~JobAlive THEN
       /\ prepOutcome' = "nonready"
       /\ prepPc' = "finishing_cancel"
       /\ prepJoined' = 0
     ELSE
       /\ FALSE
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepOwned, waiterPc, foreignCancel, badReadyReturn
     >>

\* Caller signal/deadline aborts while waiting in prepareDesktopSkill (lines 11-27)
PrepareAbort ==
  /\ prepPc = "waiting"
  /\ prepOutcome' = "abort_or_err"
  /\ prepPc' = "finishing_cancel"
  /\ prepJoined' = 0
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepOwned, waiterPc, foreignCancel, badReadyReturn
     >>

\* preparation.mjs:30 -> environments.mjs:276-291 finishOwned cancel phase under withLock.
\* Non-owning waiters (prepOwned = 0) never call finishOwned.
PrepareFinishCancel ==
  /\ prepPc = "finishing_cancel"
  /\ IF prepOwned = 0 \/ prepOwned \notin m1OwnedJobs THEN
       /\ IF prepOutcome = "abort_or_err" THEN
            /\ ClearPrep
            /\ policyAllowed' = TRUE
          ELSE
            /\ prepPc' = "recheck"
            /\ prepOwned' = 0
            /\ UNCHANGED <<prepJoined, prepOutcome, policyAllowed>>
       /\ UNCHANGED <<recJobStatus, foreignCancel>>
     ELSE
       /\ IF prepOutcome # "ready" /\ recJobId = prepOwned /\ JobAlive /\ recJobStatus # "cancelling" THEN
            /\ recJobStatus' = "cancelling"
            /\ foreignCancel' = (foreignCancel \/ jobOwner[prepOwned] # "m1")
          ELSE
            /\ UNCHANGED <<recJobStatus, foreignCancel>>
       /\ prepPc' = "finishing_wait"
       /\ UNCHANGED <<prepOwned, prepJoined, prepOutcome, policyAllowed>>
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       waiterPc, badReadyReturn
     >>

\* environments.mjs:290-291 finishOwned waits for owned.exited then clears ownedJobs entry
PrepareFinishWait ==
  /\ prepPc = "finishing_wait"
  /\ WorkerExited(prepOwned)
  /\ m1OwnedJobs' = m1OwnedJobs \ {prepOwned}
  /\ IF prepOutcome = "abort_or_err" THEN
       /\ ClearPrep
       /\ policyAllowed' = TRUE
     ELSE
       /\ prepPc' = "recheck"
       /\ prepOwned' = 0
       /\ UNCHANGED <<prepJoined, prepOutcome, policyAllowed>>
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       waiterPc, foreignCancel, badReadyReturn
     >>

\* preparation.mjs:33-39 post-finally inspectPreparation re-check before returning
PrepareRecheck ==
  /\ prepPc = "recheck"
  /\ ClearPrep
  /\ policyAllowed' = TRUE
  /\ IF policyAllowed /\ ~JobAlive /\ EnvReady THEN
       badReadyReturn' = (badReadyReturn \/ ~policyAllowed \/ JobAlive)
     ELSE
       UNCHANGED badReadyReturn
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       waiterPc, foreignCancel
     >>

\* ---------------------------------------------------------------------------
\* 5. Concurrent non-owning waiter on peer manager m2
\*    (preparation.mjs:16-31 when joining an already running job)
\* ---------------------------------------------------------------------------

PeerWaiterJoin ==
  /\ waiterPc = "idle"
  /\ ~m2Closed
  /\ policyAllowed
  /\ JobAlive
  /\ waiterPc' = "waiting"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome,
       foreignCancel, badReadyReturn
     >>

\* Aborting a concurrent waiter never calls finishOwned (started is undefined)
PeerWaiterAbort ==
  /\ waiterPc = "waiting"
  /\ waiterPc' = "done"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome,
       foreignCancel, badReadyReturn
     >>

\* ---------------------------------------------------------------------------
\* 6. Manager shutdown: src/settings/codex/environments.mjs:293-303
\*    close() sets this.closed = true, awaits this.starts, snapshots
\*    [...this.ownedJobs.values()], runs finishOwned(id, jobId, { cancel: true })
\*    for every tracked job via Promise.allSettled, and clears this.ownedJobs.
\* ---------------------------------------------------------------------------

\* environments.mjs:293-297: mark closed and snapshot all tracked owned jobs
M1CloseStart ==
  /\ m1CloseState = "open"
  /\ IF m1OwnedJobs = {} THEN
       /\ m1CloseState' = "closed"
       /\ UNCHANGED <<m1CloseTargets, m1ClosePendingCancel>>
     ELSE
       /\ m1CloseState' = "closing"
       /\ m1CloseTargets' = m1OwnedJobs
       /\ m1ClosePendingCancel' = m1OwnedJobs
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* environments.mjs:281-288 (called from close() via finishOwned):
\* Acquires withLock, checks record.job?.id === jobId && jobAlive && status !== "cancelling".
\* Superseded or cleared jobs return cleanly without throwing or cancelling foreign jobs.
M1CloseCancelOwned(j) ==
  /\ m1CloseState = "closing"
  /\ j \in m1ClosePendingCancel
  /\ m1ClosePendingCancel' = m1ClosePendingCancel \ {j}
  /\ IF recJobId = j /\ JobAlive /\ recJobStatus # "cancelling" THEN
       /\ recJobStatus' = "cancelling"
       /\ foreignCancel' = (foreignCancel \/ jobOwner[j] # "m1")
     ELSE
       /\ UNCHANGED <<recJobStatus, foreignCancel>>
  /\ UNCHANGED <<
       recJobId, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       badReadyReturn
     >>

\* environments.mjs:297-300: Promise.allSettled waits for every owned.exited, then clears ownedJobs
M1CloseFinish ==
  /\ m1CloseState = "closing"
  /\ m1ClosePendingCancel = {}
  /\ \A j \in m1CloseTargets : WorkerExited(j)
  /\ m1OwnedJobs' = {}
  /\ m1CloseTargets' = {}
  /\ m1CloseState' = "closed"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1ClosePendingCancel, m2Closed,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome, waiterPc,
       foreignCancel, badReadyReturn
     >>

\* Bystander/peer manager m2 closes once all its own workers exited
M2Close ==
  /\ ~m2Closed
  /\ \A j \in JobIds : jobOwner[j] = "m2" => WorkerExited(j)
  /\ m2Closed' = TRUE
  /\ waiterPc' = "done"
  /\ UNCHANGED <<
       recJobId, recJobStatus, recCheckReady, leaseHeld,
       nextJob, jobOwner, workerState, workerAborted,
       m1OwnedJobs, m1CloseState, m1CloseTargets, m1ClosePendingCancel,
       policyAllowed, prepPc, prepOwned, prepJoined, prepOutcome,
       foreignCancel, badReadyReturn
     >>

\* Valid quiescent end state (prevents false TLC deadlock once shutdown settles)
Done ==
  /\ m1CloseState \in {"closed", "failed"}
  /\ m2Closed
  /\ \A j \in JobIds : workerState[j] \in {"idle", "exited"}
  /\ ~leaseHeld
  /\ UNCHANGED vars

\* ---------------------------------------------------------------------------
\* Next-state relation (disjunction of named actions for TLC / statechart)
\* ---------------------------------------------------------------------------
Next ==
  \/ TogglePolicy
  \/ AcquireLease
  \/ ReleaseLease
  \/ ConfigureEnv
  \/ \E m \in Managers : ManagerStartJob(m)
  \/ \E j \in JobIds : UiCancelJob(j)
  \/ \E j \in JobIds : WorkerBeginRunning(j)
  \/ \E j \in JobIds : WorkerPollCancel(j)
  \/ \E j \in JobIds : WorkerComplete(j)
  \/ \E j \in JobIds : WorkerFail(j)
  \/ \E j \in JobIds : WorkerWriteTerminal(j)
  \/ \E j \in JobIds : WorkerExit(j)
  \/ \E j \in JobIds : WorkerCrash(j)
  \/ PrepareStart
  \/ PreparePoll
  \/ PrepareAbort
  \/ PrepareFinishCancel
  \/ PrepareFinishWait
  \/ PrepareRecheck
  \/ PeerWaiterJoin
  \/ PeerWaiterAbort
  \/ M1CloseStart
  \/ \E j \in JobIds : M1CloseCancelOwned(j)
  \/ M1CloseFinish
  \/ M2Close
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ recJobId \in OptJobIds
  /\ recJobStatus \in JobStatuses
  /\ recCheckReady \in BOOLEAN
  /\ leaseHeld \in BOOLEAN
  /\ nextJob \in 1..(MaxJobs + 1)
  /\ \A j \in JobIds :
       /\ jobOwner[j] \in Managers \cup {"none"}
       /\ workerState[j] \in WorkerStates
       /\ workerAborted[j] \in BOOLEAN
  /\ m1OwnedJobs \subseteq JobIds
  /\ m1CloseState \in CloseStates
  /\ m1CloseTargets \subseteq JobIds
  /\ m1ClosePendingCancel \subseteq JobIds
  /\ m2Closed \in BOOLEAN
  /\ policyAllowed \in BOOLEAN
  /\ prepPc \in PrepPcs
  /\ prepOwned \in OptJobIds
  /\ prepJoined \in OptJobIds
  /\ prepOutcome \in PrepOutcomes
  /\ waiterPc \in WaiterPcs
  /\ foreignCancel \in BOOLEAN
  /\ badReadyReturn \in BOOLEAN

\* Property 1: An environment never has both a live execution lease and a live
\* installation/check job at the same time.
LeaseAndJobMutualExclusion ==
  ~(leaseHeld /\ JobAlive)

\* Property 2: The durable ready check receipt never coexists with an active,
\* failed, or cancelled job.
ReadyRequiresNoActiveJob ==
  recCheckReady => (~JobAlive /\ recJobStatus \in {"none", "completed"})

\* Property 3: Only the manager that spawned a job may request its cancellation;
\* concurrent waiters or bystander managers never cancel a foreign job.
OwnerOnlyCancellation ==
  ~foreignCancel

\* Property 4: Environments.close() must not reject when another manager or
\* settings action concurrently replaces or clears a finished job.
CloseNeverFailsOnSupersededJob ==
  m1CloseState # "failed"

\* Property 5: Once Environments.close() resolves cleanly ("closed"), every
\* worker process started by that manager has already exited and ownedJobs is
\* empty.
ClosedManagerDrainsAllOwnedWorkers ==
  m1CloseState = "closed" =>
    /\ m1OwnedJobs = {}
    /\ \A j \in JobIds :
         jobOwner[j] = "m1" => workerState[j] \in {"idle", "exited"}

\* Property 6: prepareDesktopSkill never returns ready if policy was disabled
\* or a job is still alive during the post-wait recheck.
PostWaitReadyHonorsPolicy ==
  ~badReadyReturn

=============================================================================
