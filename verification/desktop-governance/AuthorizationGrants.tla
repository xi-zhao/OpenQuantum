---------------------- MODULE AuthorizationGrants ----------------------
(*
 * Formal model of OpenQuantum Desktop's per-execution authorization grants
 * across tools/pre-execute, host approval, and async execution boundaries
 * (STATE_LIFECYCLES.md protocol C06).
 *
 * Covered source code (sync commit recorded in verify-desktop-governance):
 *   - src/settings/desktop/provider.mjs:18-49
 *       installationApproved, standingInstallations, standingWrites WeakSets
 *       keyed by exec.token; fullAccess(exec); tools/pre-execute hook preserving
 *       upstream deny/ask, gating PREPARE_TOOL installations, granting standing
 *       local workspace-write only under danger-full-access, and always asking
 *       for external-write.
 *   - src/settings/desktop/provider.mjs:65-84
 *       Registered Tool execute() authorize() callback for standingWrites;
 *       PREPARE_TOOL execute() allowInstall() callback for installationApproved
 *       and standingInstallations.
 *   - src/settings/desktop/application.mjs:100-111
 *       prepare(): await owned(exec.agent) -> prepareDesktopSkill(..., options)
 *       execute(): await owned(exec.agent) -> await authorize?.() ->
 *       callBuiltin(..., { cwd, authorize })
 *   - src/settings/codex/preparation.mjs:154-174
 *       prepareSkill(): withLock -> inspectPreparation -> allowInstall() check
 *       immediately before settings.environments.start().
 *   - src/settings/codex/application.mjs:212-250 & src/lib/tool-backend.mjs:78-112
 *       callBuiltin(): extracts hostAuthorize from context, re-runs it inside
 *       callBuiltin's authorize() callback alongside builtinAllowed /
 *       externalWriteAllowed at backend.call() (before connect() and again right
 *       before client.callTool()) and ExternalSessions.#call().
 *
 * Roles & Bounds:
 *   - 2 distinct tool executions ("e1", "e2") carrying distinct exec.token
 *     identities within the same session.
 *   - e1 explores all 4 tool kinds (prepare, workspace_write, external_write,
 *     read_only) and all 3 upstream host decisions (allow, ask, deny).
 *   - e2 runs a concurrent prepare or workspace_write call under upstream allow
 *     to verify WeakSet token isolation across overlapping calls.
 *   - Live session sandbox/mode may change up to MaxModeChanges (2) times
 *     between danger-full-access, workspace-write, and read-only.
 *
 * Every action maps to one indivisible synchronous block between await points
 * in the real JS code.
 *)
EXTENDS Naturals

CONSTANTS
  MaxModeChanges  \* Default: 2

Execs == {"e1", "e2"}
ToolKinds == {"none", "prepare", "workspace_write", "external_write", "read_only"}
Decisions == {"none", "allow", "ask", "deny"}
SandboxModes == {"danger-full-access", "workspace-write", "read-only"}
ExecPcs == {
  "idle",
  "pre_discover",
  "host_ask",
  "exec_owned",
  "prepare_plan",
  "write_call_builtin",
  "done_ok",
  "done_denied"
}

VARIABLES
  sandboxMode,                 \* SandboxModes: session's live sandboxPolicy mode
  modeChanges,                 \* 0..MaxModeChanges
  execKind,                    \* [Execs -> ToolKinds]
  upstreamDec,                 \* [Execs -> Decisions]
  preDecision,                 \* [Execs -> Decisions]
  pc,                          \* [Execs -> ExecPcs]

  \* WeakSets keyed by exec.token (provider.mjs:18-20)
  installApproved,             \* [Execs -> BOOLEAN]
  standingInstall,             \* [Execs -> BOOLEAN]
  standingWrite,               \* [Execs -> BOOLEAN]

  \* Host ask resolution tracking (dsh-tools/lib/index.js:3099)
  hostAskApproved,             \* [Execs -> BOOLEAN]

  \* Ghost safety latches
  overrodeDenyOrAsk,           \* BOOLEAN: pre-execute weakened upstream deny or ask
  externalWriteAutoAllowed,    \* BOOLEAN: external-write skipped ask / dispatched unapproved
  unapprovedInstallStarted,    \* BOOLEAN: install started without valid approval or standing grant
  standingInstallStaleStart,   \* BOOLEAN: standing install started after danger-full-access dropped
  standingWriteStaleDispatch   \* BOOLEAN: standing workspace-write dispatched after danger-full-access dropped

vars == <<
  sandboxMode, modeChanges, execKind, upstreamDec, preDecision, pc,
  installApproved, standingInstall, standingWrite, hostAskApproved,
  overrodeDenyOrAsk, externalWriteAutoAllowed, unapprovedInstallStarted,
  standingInstallStaleStart, standingWriteStaleDispatch
>>

FullAccess == sandboxMode = "danger-full-access"

Init ==
  /\ sandboxMode \in {"danger-full-access", "read-only"}
  /\ modeChanges = 0
  /\ execKind = [e \in Execs |-> "none"]
  /\ upstreamDec = [e \in Execs |-> "none"]
  /\ preDecision = [e \in Execs |-> "none"]
  /\ pc = [e \in Execs |-> "idle"]
  /\ installApproved = [e \in Execs |-> FALSE]
  /\ standingInstall = [e \in Execs |-> FALSE]
  /\ standingWrite = [e \in Execs |-> FALSE]
  /\ hostAskApproved = [e \in Execs |-> FALSE]
  /\ overrodeDenyOrAsk = FALSE
  /\ externalWriteAutoAllowed = FALSE
  /\ unapprovedInstallStarted = FALSE
  /\ standingInstallStaleStart = FALSE
  /\ standingWriteStaleDispatch = FALSE

\* Live session sandbox/mode change (e.g. session.append("sandbox/mode", ...))
SandboxModeChange(newMode) ==
  /\ modeChanges < MaxModeChanges
  /\ newMode \in SandboxModes
  /\ newMode # sandboxMode
  /\ \E e \in Execs : pc[e] \in {"pre_discover", "host_ask", "exec_owned", "prepare_plan", "write_call_builtin"}
  /\ sandboxMode' = newMode
  /\ modeChanges' = modeChanges + 1
  /\ UNCHANGED <<
       execKind, upstreamDec, preDecision, pc,
       installApproved, standingInstall, standingWrite, hostAskApproved,
       overrodeDenyOrAsk, externalWriteAutoAllowed, unapprovedInstallStarted,
       standingInstallStaleStart, standingWriteStaleDispatch
     >>

\* Step 1: tools/pre-execute enters provider.mjs:28-49 after `const decision = await next()`.
\* e1 explores all kinds and upstream decisions; e2 runs a concurrent prepare/workspace_write
\* call to test per-token WeakSet isolation without redundant cross-product blowup.
PreExecuteStart(e, kind, upDec) ==
  /\ pc[e] = "idle"
  /\ IF e = "e1" THEN
       /\ kind \in {"prepare", "workspace_write", "external_write", "read_only"}
       /\ upDec \in {"allow", "ask", "deny"}
     ELSE
       /\ pc["e1"] # "idle"
       /\ kind \in {"prepare", "workspace_write"}
       /\ upDec = "allow"
  /\ execKind' = [execKind EXCEPT ![e] = kind]
  /\ upstreamDec' = [upstreamDec EXCEPT ![e] = upDec]
  /\ IF upDec = "deny" THEN
       \* provider.mjs:30 — if (!["allow", "ask"].includes(decision.kind)) return decision;
       /\ preDecision' = [preDecision EXCEPT ![e] = "deny"]
       /\ pc' = [pc EXCEPT ![e] = "done_denied"]
       /\ UNCHANGED <<
            installApproved, standingInstall, standingWrite,
            overrodeDenyOrAsk, externalWriteAutoAllowed
          >>
     ELSE IF kind = "prepare" THEN
       \* provider.mjs:31-34 — record installationApproved if upstream asked, then await discover()
       /\ installApproved' =
            IF upDec = "ask" THEN [installApproved EXCEPT ![e] = TRUE] ELSE installApproved
       /\ pc' = [pc EXCEPT ![e] = "pre_discover"]
       /\ UNCHANGED <<
            preDecision, standingInstall, standingWrite,
            overrodeDenyOrAsk, externalWriteAutoAllowed
          >>
     ELSE IF upDec = "ask" THEN
       \* provider.mjs:43, 48 — non-prepare with upstream ask preserves ask without mutating WeakSets
       /\ preDecision' = [preDecision EXCEPT ![e] = "ask"]
       /\ pc' = [pc EXCEPT ![e] = "host_ask"]
       /\ UNCHANGED <<
            installApproved, standingInstall, standingWrite,
            overrodeDenyOrAsk, externalWriteAutoAllowed
          >>
     ELSE
       \* provider.mjs:43-48 — non-prepare with upstream allow
       IF kind = "workspace_write" /\ FullAccess THEN
         \* provider.mjs:45 — standingWrites.add(exec.token); return decision ("allow")
         /\ standingWrite' = [standingWrite EXCEPT ![e] = TRUE]
         /\ preDecision' = [preDecision EXCEPT ![e] = "allow"]
         /\ pc' = [pc EXCEPT ![e] = "exec_owned"]
         /\ UNCHANGED <<installApproved, standingInstall, overrodeDenyOrAsk, externalWriteAutoAllowed>>
       ELSE IF kind # "read_only" THEN
         \* provider.mjs:46 — workspace-write without fullAccess or external-write ALWAYS returns ask
         /\ preDecision' = [preDecision EXCEPT ![e] = "ask"]
         /\ pc' = [pc EXCEPT ![e] = "host_ask"]
         /\ UNCHANGED <<installApproved, standingInstall, standingWrite, overrodeDenyOrAsk, externalWriteAutoAllowed>>
       ELSE
         \* read-only tool returns upstream allow
         /\ preDecision' = [preDecision EXCEPT ![e] = "allow"]
         /\ pc' = [pc EXCEPT ![e] = "exec_owned"]
         /\ UNCHANGED <<installApproved, standingInstall, standingWrite, overrodeDenyOrAsk, externalWriteAutoAllowed>>
  /\ UNCHANGED <<
       sandboxMode, modeChanges, hostAskApproved,
       unapprovedInstallStarted, standingInstallStaleStart, standingWriteStaleDispatch
     >>

\* Step 2 (prepare only): provider.mjs:34-42, 48 resumes from `await application.discover(selection)`.
PreExecuteDiscoverFinish(e, discNeedsInstall) ==
  /\ pc[e] = "pre_discover"
  /\ execKind[e] = "prepare"
  /\ discNeedsInstall \in BOOLEAN
  /\ IF discNeedsInstall THEN
       \* provider.mjs:35 — plan.state === "environment_required" || plan.state === "retry_required"
       IF upstreamDec[e] = "allow" /\ FullAccess THEN
         \* provider.mjs:36-38 — standingInstallations.add(exec.token); return decision ("allow")
         /\ standingInstall' = [standingInstall EXCEPT ![e] = TRUE]
         /\ preDecision' = [preDecision EXCEPT ![e] = "allow"]
         /\ pc' = [pc EXCEPT ![e] = "exec_owned"]
         /\ UNCHANGED <<installApproved, overrodeDenyOrAsk>>
       ELSE
         \* provider.mjs:40-41 — installationApproved.add(exec.token); return ask
         /\ installApproved' = [installApproved EXCEPT ![e] = TRUE]
         /\ preDecision' = [preDecision EXCEPT ![e] = "ask"]
         /\ pc' = [pc EXCEPT ![e] = "host_ask"]
         /\ UNCHANGED <<standingInstall, overrodeDenyOrAsk>>
     ELSE
       \* provider.mjs:48 — plan.state is ready/other: return upstream decision unchanged
       /\ preDecision' = [preDecision EXCEPT ![e] = upstreamDec[e]]
       /\ pc' = [pc EXCEPT ![e] = IF upstreamDec[e] = "ask" THEN "host_ask" ELSE "exec_owned"]
       /\ overrodeDenyOrAsk' =
            (overrodeDenyOrAsk \/ (upstreamDec[e] \in {"ask", "deny"} /\ upstreamDec[e] # preDecision'[e]))
       /\ UNCHANGED <<installApproved, standingInstall>>
  /\ UNCHANGED <<
       sandboxMode, modeChanges, execKind, upstreamDec, standingWrite, hostAskApproved,
       externalWriteAutoAllowed, unapprovedInstallStarted,
       standingInstallStaleStart, standingWriteStaleDispatch
     >>

\* Step 3: DSH host approval resolution (dsh-tools/lib/index.js:3099-3123).
\* Approval belongs to the host; rejected/cancelled/unavailable never dispatches execute().
HostAskResolve(e, approved) ==
  /\ pc[e] = "host_ask"
  /\ approved \in BOOLEAN
  /\ IF approved THEN
       /\ hostAskApproved' = [hostAskApproved EXCEPT ![e] = TRUE]
       /\ pc' = [pc EXCEPT ![e] = "exec_owned"]
     ELSE
       /\ pc' = [pc EXCEPT ![e] = "done_denied"]
       /\ UNCHANGED hostAskApproved
  /\ UNCHANGED <<
       sandboxMode, modeChanges, execKind, upstreamDec, preDecision,
       installApproved, standingInstall, standingWrite,
       overrodeDenyOrAsk, externalWriteAutoAllowed, unapprovedInstallStarted,
       standingInstallStaleStart, standingWriteStaleDispatch
     >>

\* Step 4: execute() finishes `await owned(exec.agent)` (src/settings/desktop/application.mjs:101, 108).
\*   - prepare -> enters prepareDesktopSkill -> prepareSkill (withLock + inspectPreparation).
\*   - registered tools -> runs provider.mjs:69-71 authorize() at application.mjs:109,
\*     then forwards authorize into owner.settings.callBuiltin(..., { cwd, authorize }) (application.mjs:110).
ExecuteAfterOwned(e) ==
  /\ pc[e] = "exec_owned"
  /\ IF execKind[e] = "prepare" THEN
       pc' = [pc EXCEPT ![e] = "prepare_plan"]
     ELSE
       \* application.mjs:109 -> provider.mjs:68:
       \*   if (standingWrites.has(exec.token) && !fullAccess(exec)) throw new Error(...)
       IF standingWrite[e] /\ ~FullAccess THEN
         pc' = [pc EXCEPT ![e] = "done_denied"]
       ELSE
         pc' = [pc EXCEPT ![e] = "write_call_builtin"]
  /\ UNCHANGED <<
       sandboxMode, modeChanges, execKind, upstreamDec, preDecision,
       installApproved, standingInstall, standingWrite, hostAskApproved,
       overrodeDenyOrAsk, externalWriteAutoAllowed, unapprovedInstallStarted,
       standingInstallStaleStart, standingWriteStaleDispatch
     >>

\* Step 5 (prepare only): prepareSkill finishes `await inspectPreparation()` inside withLock
\* (src/settings/codex/preparation.mjs:160-167) and calls provider.mjs:82 `allowInstall()`
\* immediately before `settings.environments.start()`.
PrepareCheckAndStart(e, planNeedsInstall) ==
  /\ pc[e] = "prepare_plan"
  /\ execKind[e] = "prepare"
  /\ planNeedsInstall \in BOOLEAN
  /\ IF ~planNeedsInstall THEN
       /\ pc' = [pc EXCEPT ![e] = "done_ok"]
       /\ UNCHANGED <<unapprovedInstallStarted, standingInstallStaleStart>>
     ELSE
       LET allowInstall ==
             installApproved[e] \/ (standingInstall[e] /\ FullAccess)
       IN
       IF ~allowInstall THEN
         \* codex/preparation.mjs:165 — refuses installation when permission or state changed
         /\ pc' = [pc EXCEPT ![e] = "done_denied"]
         /\ UNCHANGED <<unapprovedInstallStarted, standingInstallStaleStart>>
       ELSE
         \* codex/preparation.mjs:167 — starts installer worker
         /\ pc' = [pc EXCEPT ![e] = "done_ok"]
         /\ unapprovedInstallStarted' =
              (unapprovedInstallStarted \/ ~(hostAskApproved[e] \/ (standingInstall[e] /\ FullAccess)))
         /\ standingInstallStaleStart' =
              (standingInstallStaleStart \/ (~hostAskApproved[e] /\ ~FullAccess))
  /\ UNCHANGED <<
       sandboxMode, modeChanges, execKind, upstreamDec, preDecision,
       installApproved, standingInstall, standingWrite, hostAskApproved,
       overrodeDenyOrAsk, externalWriteAutoAllowed, standingWriteStaleDispatch
     >>

\* Step 6 (non-prepare tools): owner.settings.callBuiltin() finishes async read(), validateCall(),
\* executionPreparation(), environments.acquire(), getValues(), and backend.call() connect() +
\* listTools() (src/settings/codex/application.mjs:212-250; src/lib/tool-backend.mjs:78-112).
\* Right before client.callTool() (tool-backend.mjs:108 / ExternalSessions.#call:224),
\* callBuiltin's authorize() invokes the forwarded hostAuthorize() closure from provider.mjs:69-71:
\*   if (standingWrites.has(exec.token) && !fullAccess(exec)) throw new Error(...)
CallBuiltinBackendDispatch(e) ==
  /\ pc[e] = "write_call_builtin"
  /\ execKind[e] \in {"workspace_write", "external_write", "read_only"}
  /\ IF standingWrite[e] /\ ~FullAccess THEN
       \* hostAuthorize() rejects before client.callTool() executes
       /\ pc' = [pc EXCEPT ![e] = "done_denied"]
       /\ UNCHANGED <<externalWriteAutoAllowed, standingWriteStaleDispatch>>
     ELSE
       /\ pc' = [pc EXCEPT ![e] = "done_ok"]
       /\ externalWriteAutoAllowed' =
            (externalWriteAutoAllowed \/ (execKind[e] = "external_write" /\ ~hostAskApproved[e]))
       /\ standingWriteStaleDispatch' =
            (standingWriteStaleDispatch \/
              (execKind[e] = "workspace_write" /\ ~hostAskApproved[e] /\ ~FullAccess))
  /\ UNCHANGED <<
       sandboxMode, modeChanges, execKind, upstreamDec, preDecision,
       installApproved, standingInstall, standingWrite, hostAskApproved,
       overrodeDenyOrAsk, unapprovedInstallStarted, standingInstallStaleStart
     >>

Done ==
  /\ \A e \in Execs : pc[e] \in {"idle", "done_ok", "done_denied"}
  /\ UNCHANGED vars

Next ==
  \/ \E m \in SandboxModes : SandboxModeChange(m)
  \/ \E e \in Execs, k \in {"prepare", "workspace_write", "external_write", "read_only"},
        d \in {"allow", "ask", "deny"} : PreExecuteStart(e, k, d)
  \/ \E e \in Execs, b \in BOOLEAN : PreExecuteDiscoverFinish(e, b)
  \/ \E e \in Execs, b \in BOOLEAN : HostAskResolve(e, b)
  \/ \E e \in Execs : ExecuteAfterOwned(e)
  \/ \E e \in Execs, b \in BOOLEAN : PrepareCheckAndStart(e, b)
  \/ \E e \in Execs : CallBuiltinBackendDispatch(e)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants (STATE_LIFECYCLES.md C06)
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ sandboxMode \in SandboxModes
  /\ modeChanges \in 0..MaxModeChanges
  /\ \A e \in Execs :
       /\ execKind[e] \in ToolKinds
       /\ upstreamDec[e] \in Decisions
       /\ preDecision[e] \in Decisions
       /\ pc[e] \in ExecPcs
       /\ installApproved[e] \in BOOLEAN
       /\ standingInstall[e] \in BOOLEAN
       /\ standingWrite[e] \in BOOLEAN
       /\ hostAskApproved[e] \in BOOLEAN
  /\ overrodeDenyOrAsk \in BOOLEAN
  /\ externalWriteAutoAllowed \in BOOLEAN
  /\ unapprovedInstallStarted \in BOOLEAN
  /\ standingInstallStaleStart \in BOOLEAN
  /\ standingWriteStaleDispatch \in BOOLEAN

\* Property 1 (C06): provider.mjs never overrides an upstream deny or ask into a weaker decision.
NeverOverridesDenyOrAsk ==
  /\ ~overrodeDenyOrAsk
  /\ \A e \in Execs :
       /\ (upstreamDec[e] = "deny" /\ preDecision[e] # "none") => preDecision[e] = "deny"
       /\ (upstreamDec[e] = "ask" /\ preDecision[e] # "none") => preDecision[e] \in {"ask", "deny"}

\* Property 2 (C06): Full access never auto-allows external-write tools without host ask.
ExternalWriteNeverAutoAllowed ==
  /\ ~externalWriteAutoAllowed
  /\ \A e \in Execs :
       (execKind[e] = "external_write" /\ preDecision[e] # "none") => preDecision[e] # "allow"

\* Property 3 (C06): Installation never starts without explicit host approval or valid standing grant.
UnapprovedInstallNeverStarts ==
  ~unapprovedInstallStarted

\* Property 4 (C06): A standing installation grant must still be valid (danger-full-access) at start().
StandingInstallValidAtStart ==
  ~standingInstallStaleStart

\* Property 5 (C06): A standing local write grant must still be valid (danger-full-access)
\* at the backend execution boundary before client.callTool() runs.
StandingWriteValidAtBackendDispatch ==
  ~standingWriteStaleDispatch

=============================================================================
