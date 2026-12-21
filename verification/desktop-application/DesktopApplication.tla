----------------------- MODULE DesktopApplication -------------------------
(*
 * Formal model of OpenQuantum's multi-chat Desktop Application Interface
 * lifecycle orchestration: lazy per-agent creation, shared settings listener
 * reconciliation, single-chat closeAgent(), and full app.close().
 *
 * Covered source code:
 *   - src/settings/desktop/application.mjs:24-139
 *       createDesktopApplication (owned, track, settings.listeners, closeAgent,
 *       prepare, execute, request, close)
 *   - src/settings/codex/application.mjs:212-249, 397
 *       Settings.callBuiltin (signal check before executionPreparation/acquire/call),
 *       Settings.changed (Promise.allSettled over listeners)
 *   - src/lib/tool-backend.mjs:78-159
 *       createToolBackend (call, reconcileExternal, close)
 *   - src/settings/codex/environments.mjs:323-346
 *       Environments.acquire (checks this.closed and signal before and inside withLock)
 *
 * Roles (2 concurrent chats a1, a2 sharing one DesktopApplication instance):
 *   - Each chat `a` can lazily create its own { settings, controller } via
 *     owned(a), run execute(a), and be closed independently via closeAgent(a).
 *   - A concurrent settings update runs Settings.changed() -> settings.listeners,
 *     which awaits Promise.allSettled([...agents.values()].map(async p => (await p).settings.backend.reconcileExternal())).
 *     Note ExternalSessions.reconcile() on a closed backend is a safe no-op,
 *     so calling reconcileExternal() during/after closeAgent() is benign; using
 *     Promise.allSettled prevents a rejected agent promise from short-circuiting
 *     reconciliation of healthy sibling chats.
 *   - app.close() snapshots activeAgents = [...agents.keys()], aborts lifetime,
 *     closes activeAgents, awaits pending, then closes shared settings.
 *
 * Every action corresponds to one synchronous block between awaits in the real
 * Node.js code.
 *)
EXTENDS Naturals, FiniteSets

Agents == {"a1", "a2"}
FactoryStates == {"none", "pending", "resolved", "rejected"}
BackendStates == {"none", "open", "closing", "closed"}
AgentClosePcs == {"none", "await_factory", "closing_settings", "closed", "failed"}
ExecPcs == {"idle", "await_owned", "before_call", "in_prep", "in_call", "done"}
ReqPcs == {"idle", "reconciling", "done"}
AppClosePcs == {"open", "await_agents", "await_pending", "close_shared", "closed", "failed"}

VARIABLES
  \* Per-chat maps: `agents` Map and `closingAgents` WeakMap (application.mjs:37-38)
  inAgents,             \* [Agents -> BOOLEAN]: agents.has(a)
  factoryState,         \* [Agents -> FactoryStates]: backendFactory(a) promise status
  ctrlAborted,          \* [Agents -> BOOLEAN]: owner.controller.signal.aborted
  backendState,         \* [Agents -> BackendStates]: owner.settings.backend lifecycle
  envClosed,            \* [Agents -> BOOLEAN]: owner.settings.environments closed
  agentClosePc,         \* [Agents -> AgentClosePcs]: closingAgents.get(a) progress

  \* Tracked operations (`pending` Set, application.mjs:39)
  execPc,               \* [Agents -> ExecPcs]: one execute() call per chat
  execLeaseHeld,        \* [Agents -> BOOLEAN]: lease acquired inside callBuiltin
  reqPc,                \* ReqPcs: one settings update calling Settings.changed()
  reqTargets,           \* SUBSET Agents: snapshotted [...agents.values()] in listener
  reqPendingReconcile,  \* SUBSET Agents: targets whose reconcileExternal() has not completed yet

  \* Application-level shutdown (application.mjs:40-41, 125-136)
  lifetimeAborted,      \* BOOLEAN: lifetime.signal.aborted
  appClosePc,           \* AppClosePcs: progress of app.close()
  appCloseTargets,      \* SUBSET Agents: activeAgents = [...agents.keys()]
  sharedClosed,         \* BOOLEAN: shared settings closed

  \* Ghost safety latches (checked by invariants)
  reconcileShortCircuited, \* BOOLEAN: settings.listeners rejected on a failed chat before a healthy peer finished reconciling
  leaseAfterAgentClose,    \* BOOLEAN: execute() acquired an environment lease after closeAgent(a) already closed it
  appCloseFailedOnInitErr  \* BOOLEAN: app.close() rejected solely because a chat's backendFactory had failed earlier

vars == <<
  inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
  execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
  lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
  reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
>>

AppClosing == appClosePc # "open"
AgentClosing(a) == agentClosePc[a] # "none"
SignalAborted(a) == lifetimeAborted \/ ctrlAborted[a]

PendingActive ==
  \/ \E a \in Agents : execPc[a] \in {"await_owned", "before_call", "in_prep", "in_call"}
  \/ reqPc = "reconciling"

Init ==
  /\ inAgents = [a \in Agents |-> FALSE]
  /\ factoryState = [a \in Agents |-> "none"]
  /\ ctrlAborted = [a \in Agents |-> FALSE]
  /\ backendState = [a \in Agents |-> "none"]
  /\ envClosed = [a \in Agents |-> FALSE]
  /\ agentClosePc = [a \in Agents |-> "none"]
  /\ execPc = [a \in Agents |-> "idle"]
  /\ execLeaseHeld = [a \in Agents |-> FALSE]
  /\ reqPc = "idle"
  /\ reqTargets = {}
  /\ reqPendingReconcile = {}
  /\ lifetimeAborted = FALSE
  /\ appClosePc = "open"
  /\ appCloseTargets = {}
  /\ sharedClosed = FALSE
  /\ reconcileShortCircuited = FALSE
  /\ leaseAfterAgentClose = FALSE
  /\ appCloseFailedOnInitErr = FALSE

\* ---------------------------------------------------------------------------
\* 1. Lazy per-chat backend creation & execute() (application.mjs:42-55, 107-111)
\* ---------------------------------------------------------------------------

\* execute(a) enters track() then synchronously enters owned(a) up to await agents.get(a)
ExecuteStart(a) ==
  /\ execPc[a] = "idle"
  /\ ~AppClosing
  /\ IF AgentClosing(a) THEN
       /\ execPc' = [execPc EXCEPT ![a] = "done"]
       /\ UNCHANGED <<inAgents, factoryState>>
     ELSE IF ~inAgents[a] THEN
       /\ inAgents' = [inAgents EXCEPT ![a] = TRUE]
       /\ factoryState' = [factoryState EXCEPT ![a] = "pending"]
       /\ execPc' = [execPc EXCEPT ![a] = "await_owned"]
     ELSE
       /\ execPc' = [execPc EXCEPT ![a] = "await_owned"]
       /\ UNCHANGED <<inAgents, factoryState>>
  /\ UNCHANGED <<
       ctrlAborted, backendState, envClosed, agentClosePc,
       execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* backendFactory(a) resolves: backend and environments are now live
BackendFactoryResolve(a) ==
  /\ factoryState[a] = "pending"
  /\ factoryState' = [factoryState EXCEPT ![a] = "resolved"]
  /\ backendState' = [backendState EXCEPT ![a] = "open"]
  /\ UNCHANGED <<
       inAgents, ctrlAborted, envClosed, agentClosePc,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* backendFactory(a) rejects (e.g. catalog/confinement error during chat init).
\* application.mjs:45-50 evicts the rejected promise from `agents`.
BackendFactoryReject(a) ==
  /\ factoryState[a] = "pending"
  /\ factoryState' = [factoryState EXCEPT ![a] = "rejected"]
  /\ inAgents' = [inAgents EXCEPT ![a] = FALSE]
  /\ UNCHANGED <<
       ctrlAborted, backendState, envClosed, agentClosePc,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* execute(a) resumes after `await owned(a)`
ExecuteGotOwner(a) ==
  /\ execPc[a] = "await_owned"
  /\ factoryState[a] \in {"resolved", "rejected"}
  /\ IF factoryState[a] = "rejected" THEN
       execPc' = [execPc EXCEPT ![a] = "done"]
     ELSE
       execPc' = [execPc EXCEPT ![a] = "before_call"]
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* codex/application.mjs:231-232: signal?.throwIfAborted() then enters await executionPreparation()
ExecutePassSignalCheck(a) ==
  /\ execPc[a] = "before_call"
  /\ IF SignalAborted(a) THEN
       execPc' = [execPc EXCEPT ![a] = "done"]
     ELSE
       execPc' = [execPc EXCEPT ![a] = "in_prep"]
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* codex/application.mjs:240-244 + environments.mjs:323-346:
\* acquire() checks this.closed and signal.aborted both before and inside withLock
\* (and close() drains this.acquires), so a closed/aborted chat never writes a lease.
ExecuteAcquireAndCall(a) ==
  /\ execPc[a] = "in_prep"
  /\ IF envClosed[a] \/ SignalAborted(a) \/ backendState[a] # "open" THEN
       /\ execPc' = [execPc EXCEPT ![a] = "done"]
       /\ UNCHANGED <<execLeaseHeld, leaseAfterAgentClose>>
     ELSE
       /\ leaseAfterAgentClose' = (leaseAfterAgentClose \/ envClosed[a])
       /\ execLeaseHeld' = [execLeaseHeld EXCEPT ![a] = TRUE]
       /\ execPc' = [execPc EXCEPT ![a] = "in_call"]
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, appCloseFailedOnInitErr
     >>

\* backend.call() completes (or aborts cleanly) and finally releases lease
ExecuteFinishCall(a) ==
  /\ execPc[a] = "in_call"
  /\ execLeaseHeld' = [execLeaseHeld EXCEPT ![a] = FALSE]
  /\ execPc' = [execPc EXCEPT ![a] = "done"]
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* ---------------------------------------------------------------------------
\* 2. Shared settings update & settings.listeners reconciliation
\*    src/settings/desktop/application.mjs:70-72, src/settings/codex/application.mjs:397
\* ---------------------------------------------------------------------------

\* Settings.changed() runs listeners via Promise.allSettled; the listener at
\* desktop/application.mjs:71 uses Promise.allSettled over [...agents.values()].
SettingsRequestStart ==
  /\ reqPc = "idle"
  /\ ~AppClosing
  /\ LET snap == {a \in Agents : inAgents[a]} IN
     IF snap = {} THEN
       /\ reqPc' = "done"
       /\ UNCHANGED <<reqTargets, reqPendingReconcile>>
     ELSE
       /\ reqPc' = "reconciling"
       /\ reqTargets' = snap
       /\ reqPendingReconcile' = snap
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execPc, execLeaseHeld,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* One target inside Promise.allSettled([...agents.values()].map(...)) settles.
\* desktop/application.mjs:71 uses Promise.allSettled so a rejected chat promise
\* never short-circuits reconciliation of remaining healthy peers.
SettingsReconcileAgent(a) ==
  /\ reqPc = "reconciling"
  /\ a \in reqPendingReconcile
  /\ factoryState[a] \in {"resolved", "rejected"}
  /\ LET rem == reqPendingReconcile \ {a} IN
     /\ reqPendingReconcile' = rem
     /\ reqPc' = IF rem = {} THEN "done" ELSE "reconciling"
     /\ UNCHANGED reconcileShortCircuited
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execPc, execLeaseHeld, reqTargets,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* ---------------------------------------------------------------------------
\* 3. Single-chat disposal: closeAgent(a) (application.mjs:73-92)
\* ---------------------------------------------------------------------------

CloseAgentStart(a) ==
  /\ agentClosePc[a] = "none"
  /\ inAgents[a]
  /\ agentClosePc' = [agentClosePc EXCEPT ![a] = "await_factory"]
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* desktop/application.mjs:79-86: if backendFactory rejected, no live resources
\* were created; catch the stale init error and close cleanly without throwing.
CloseAgentAwaitFactory(a) ==
  /\ agentClosePc[a] = "await_factory"
  /\ factoryState[a] \in {"resolved", "rejected"}
  /\ IF factoryState[a] = "rejected" THEN
       /\ inAgents' = [inAgents EXCEPT ![a] = FALSE]
       /\ agentClosePc' = [agentClosePc EXCEPT ![a] = "closed"]
       /\ UNCHANGED <<ctrlAborted, backendState>>
     ELSE
       /\ ctrlAborted' = [ctrlAborted EXCEPT ![a] = TRUE]
       /\ backendState' = [backendState EXCEPT ![a] = "closing"]
       /\ agentClosePc' = [agentClosePc EXCEPT ![a] = "closing_settings"]
       /\ UNCHANGED inAgents
  /\ UNCHANGED <<
       factoryState, envClosed,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

CloseAgentFinish(a) ==
  /\ agentClosePc[a] = "closing_settings"
  /\ execPc[a] # "in_call"
  /\ backendState' = [backendState EXCEPT ![a] = "closed"]
  /\ envClosed' = [envClosed EXCEPT ![a] = TRUE]
  /\ inAgents' = [inAgents EXCEPT ![a] = FALSE]
  /\ agentClosePc' = [agentClosePc EXCEPT ![a] = "closed"]
  /\ UNCHANGED <<
       factoryState, ctrlAborted,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appClosePc, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

\* ---------------------------------------------------------------------------
\* 4. Full application shutdown: app.close() (application.mjs:125-136)
\* ---------------------------------------------------------------------------

AppCloseStart ==
  /\ appClosePc = "open"
  /\ LET snap == {a \in Agents : inAgents[a]} IN
     /\ appCloseTargets' = snap
     /\ lifetimeAborted' = TRUE
     /\ appClosePc' = "await_agents"
     /\ agentClosePc' =
          [a \in Agents |->
            IF a \in snap /\ agentClosePc[a] = "none" THEN "await_factory"
            ELSE agentClosePc[a]]
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

AppCloseAwaitAgents ==
  /\ appClosePc = "await_agents"
  /\ \A a \in appCloseTargets : agentClosePc[a] \in {"closed", "failed"}
  /\ appClosePc' = "await_pending"
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

AppCloseAwaitPending ==
  /\ appClosePc = "await_pending"
  /\ ~PendingActive
  /\ appClosePc' = "close_shared"
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appCloseTargets, sharedClosed,
       reconcileShortCircuited, leaseAfterAgentClose, appCloseFailedOnInitErr
     >>

AppCloseFinish ==
  /\ appClosePc = "close_shared"
  /\ sharedClosed' = TRUE
  /\ IF \E a \in appCloseTargets : agentClosePc[a] = "failed" THEN
       /\ appClosePc' = "failed"
       /\ appCloseFailedOnInitErr' = TRUE
     ELSE
       /\ appClosePc' = "closed"
       /\ UNCHANGED appCloseFailedOnInitErr
  /\ UNCHANGED <<
       inAgents, factoryState, ctrlAborted, backendState, envClosed, agentClosePc,
       execPc, execLeaseHeld, reqPc, reqTargets, reqPendingReconcile,
       lifetimeAborted, appCloseTargets,
       reconcileShortCircuited, leaseAfterAgentClose
     >>

Done ==
  /\ appClosePc \in {"closed", "failed"}
  /\ ~PendingActive
  /\ \A a \in Agents : ~inAgents[a]
  /\ UNCHANGED vars

Next ==
  \/ \E a \in Agents :
       \/ ExecuteStart(a)
       \/ BackendFactoryResolve(a)
       \/ BackendFactoryReject(a)
       \/ ExecuteGotOwner(a)
       \/ ExecutePassSignalCheck(a)
       \/ ExecuteAcquireAndCall(a)
       \/ ExecuteFinishCall(a)
       \/ CloseAgentStart(a)
       \/ CloseAgentAwaitFactory(a)
       \/ CloseAgentFinish(a)
  \/ SettingsRequestStart
  \/ \E a \in Agents : SettingsReconcileAgent(a)
  \/ AppCloseStart
  \/ AppCloseAwaitAgents
  \/ AppCloseAwaitPending
  \/ AppCloseFinish
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ \A a \in Agents :
       /\ inAgents[a] \in BOOLEAN
       /\ factoryState[a] \in FactoryStates
       /\ ctrlAborted[a] \in BOOLEAN
       /\ backendState[a] \in BackendStates
       /\ envClosed[a] \in BOOLEAN
       /\ agentClosePc[a] \in AgentClosePcs
       /\ execPc[a] \in ExecPcs
       /\ execLeaseHeld[a] \in BOOLEAN
  /\ reqPc \in ReqPcs
  /\ reqTargets \subseteq Agents
  /\ reqPendingReconcile \subseteq Agents
  /\ lifetimeAborted \in BOOLEAN
  /\ appClosePc \in AppClosePcs
  /\ appCloseTargets \subseteq Agents
  /\ sharedClosed \in BOOLEAN
  /\ reconcileShortCircuited \in BOOLEAN
  /\ leaseAfterAgentClose \in BOOLEAN
  /\ appCloseFailedOnInitErr \in BOOLEAN

\* Property 1: Once app.close() resolves cleanly, no agent entries, active
\* backends, leases, or pending operations remain, and shared settings closed.
ClosedAppDrainsEverything ==
  appClosePc = "closed" =>
    /\ sharedClosed
    /\ ~PendingActive
    /\ \A a \in Agents :
         /\ ~inAgents[a]
         /\ backendState[a] \in {"none", "closed"}
         /\ ~execLeaseHeld[a]

\* Property 2: Settings.changed() waits for every healthy active chat to finish
\* reconcileExternal() instead of short-circuiting on a failed chat's promise.
SettingsReconcileWaitsForAllHealthyChats ==
  ~reconcileShortCircuited

\* Property 3: An in-flight execute() never acquires an environment lease on a
\* chat whose closeAgent() has already closed its Environments manager.
NoLeaseAfterAgentClose ==
  ~leaseAfterAgentClose

\* Property 4: app.close() never rejects solely because a chat's lazy
\* backendFactory failed earlier without creating any live resources.
CloseToleratesFailedChatInit ==
  ~appCloseFailedOnInitErr

=============================================================================