-------------------- MODULE DynamicToolRegistration --------------------
(*
 * Formal model of OpenQuantum Desktop's dynamic Tool registration queue and
 * per-Agent optional Tool profile masking (STATE_LIFECYCLES.md protocol C07).
 *
 * Covered source code (sync commit recorded in verify-desktop-governance):
 *   - src/settings/desktop/provider.mjs:17, 21, 50-84, 108-122
 *       registered Map, owners Set, closed flag, serialized refreshes Promise
 *       chain (refresh = () => { const run = refreshes.catch(() => {}).then(...);
 *       refreshes = run.catch(() => {}); return run; }), settings listener
 *       registration, and ctx.effect teardown (closed = true; await
 *       refreshes.catch(() => {}); Promise.allSettled(closeAgent(owners));
 *       try/finally clearing owners and disposing/clearing registered).
 *   - runtime/openquantum/agent-presets/openquantum/optional-tool-profiles.mjs:63-99
 *       masks Map, refreshing synchronous re-entrancy guard, refresh() loop
 *       over masks calling dispose?.() + agent.ctx.tools.restrict({ deny }),
 *       agent/created hook (restrict before first prompt), tools/change hook,
 *       agent/disposed cleanup (delete before dispose), and ctx.effect cleanup
 *       (clear before dispose).
 *
 * Roles & Bounds:
 *   - Subsystem chosen at Init from {"provider", "profiles"} so both plugins'
 *     full state spaces are checked exhaustively without cross-product blowup.
 *   - "provider": 2 dynamic tools {"t1", "t2"}, up to MaxPolicyChanges (2)
 *     policy toggles, up to 1 transient settings.listTools() read failure
 *     (matching Settings.read() JSON/IO errors in src/settings/codex/application.mjs:58),
 *     and plugin teardown (ctx.effect cleanup).
 *   - "profiles": 2 agents {"a1", "a2"}, 1 allowed tool + 2 profile-denied
 *     tools (one initially registered, one added dynamically on reconnect),
 *     synchronous tools/change re-entrancy step inside refresh(), first prompt
 *     assembly per agent, agent/disposed, and plugin ctx.effect disposal.
 *
 * Every action maps to one indivisible synchronous block between await points
 * or one synchronous event callback in the real JS code.
 *)
EXTENDS Naturals

CONSTANTS
  MaxPolicyChanges  \* Default: 2

Subsystems == {"provider", "profiles"}
DynTools == {"t1", "t2"}
Agents == {"a1", "a2"}
ProfileTools == {"p_allow", "p_deny1", "p_deny2"}
ProfileDisallowed == {"p_deny1", "p_deny2"}

VARIABLES
  subsystem,               \* Subsystems: "provider" or "profiles"

  \* --- Subsystem 1: src/settings/desktop/provider.mjs ---
  policyAllowed,           \* SUBSET DynTools: current allowed tools in settings.json
  policyChanges,           \* 0..MaxPolicyChanges
  registered,              \* SUBSET DynTools: keys in `registered` Map (L17)
  hasOwner,                \* BOOLEAN: whether `owners` Set is non-empty (L21, L66, L81)
  providerClosed,          \* BOOLEAN: `closed` flag (L51)
  refreshState,            \* {"idle", "reading", "poisoned"}: state of `refreshes` Promise (L52-55)
  readSnapshot,            \* SUBSET DynTools: snapshot captured by in-flight settings.listTools()
  pendingRefreshes,        \* 0..2: queued `.then(...)` continuations chained on `refreshes`
  readFailures,            \* 0..1: bounded transient listTools() failures
  providerTeardown,        \* {"open", "waiting_refreshes", "closed_ok", "closed_err"}
  refreshSkippedAfterErr,  \* BOOLEAN: policy changed after recovery, queued refresh skipped due to poisoned chain
  registeredAfterClose,    \* BOOLEAN: refresh() mutated registered after closed=TRUE

  \* --- Subsystem 2: optional-tool-profiles.mjs ---
  globalTools,             \* SUBSET ProfileTools: tools currently registered in ctx.tools
  reconnectDone,           \* BOOLEAN: dynamic MCP reconnect added/removed a tool
  profileDisposed,         \* BOOLEAN: plugin ctx.effect cleanup has run (L95-98)
  agentState,              \* [Agents -> {"unborn", "active", "disposed"}]
  inMasks,                 \* [Agents -> BOOLEAN]: masks.has(agent) (L72)
  agentDenied,             \* [Agents -> SUBSET ProfileTools]: active restrict({ deny }) set
  prompted,                \* [Agents -> BOOLEAN]: first prompt assembled for agent
  refreshing,              \* BOOLEAN: synchronous `refreshing` guard (L73, L77-86)
  refreshPhase,            \* {"idle", "emitting_change"}: inside synchronous refresh()
  firstPromptViolated,     \* BOOLEAN: first prompt saw a disallowed tool while profile active
  recursiveLoop            \* BOOLEAN: tools/change re-entered refresh() while refreshing=TRUE

vars == <<
  subsystem,
  policyAllowed, policyChanges, registered, hasOwner, providerClosed,
  refreshState, readSnapshot, pendingRefreshes, readFailures,
  providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
  globalTools, reconnectDone, profileDisposed, agentState, inMasks,
  agentDenied, prompted, refreshing, refreshPhase,
  firstPromptViolated, recursiveLoop
>>

Init ==
  /\ subsystem \in Subsystems
  \* Provider state starts right after initial `await refresh()` (provider.mjs:109)
  /\ policyAllowed = {"t1"}
  /\ policyChanges = 0
  /\ registered = {"t1"}
  /\ hasOwner = TRUE
  /\ providerClosed = FALSE
  /\ refreshState = "idle"
  /\ readSnapshot = {}
  /\ pendingRefreshes = 0
  /\ readFailures = 0
  /\ providerTeardown = "open"
  /\ refreshSkippedAfterErr = FALSE
  /\ registeredAfterClose = FALSE
  \* Profiles state starts after apply(ctx, config) with p_allow and p_deny1 registered
  /\ globalTools = {"p_allow", "p_deny1"}
  /\ reconnectDone = FALSE
  /\ profileDisposed = FALSE
  /\ agentState = [a \in Agents |-> "unborn"]
  /\ inMasks = [a \in Agents |-> FALSE]
  /\ agentDenied = [a \in Agents |-> {}]
  /\ prompted = [a \in Agents |-> FALSE]
  /\ refreshing = FALSE
  /\ refreshPhase = "idle"
  /\ firstPromptViolated = FALSE
  /\ recursiveLoop = FALSE

\* ===========================================================================
\* Subsystem 1: src/settings/desktop/provider.mjs (L50-77, L101-109)
\* ===========================================================================

\* Settings change (skill.set / tool.set / provider.set) flips tool permission
\* and invokes settings.listeners -> refresh() (provider.mjs:53, 101).
ProviderPolicyToggle(t) ==
  /\ subsystem = "provider"
  /\ t \in DynTools
  /\ policyChanges < MaxPolicyChanges
  /\ providerTeardown = "open"
  /\ LET nextAllowed ==
           IF t \in policyAllowed THEN policyAllowed \ {t} ELSE policyAllowed \cup {t}
     IN
     /\ policyAllowed' = nextAllowed
     /\ policyChanges' = policyChanges + 1
     /\ IF ~providerClosed THEN
          IF refreshState = "poisoned" THEN
            \* provider.mjs:53: refreshes = refreshes.then(async () => ...)
            \* Without a rejection handler, chaining onto a rejected Promise NEVER runs
            \* the callback; the refresh is silently skipped while policyAllowed diverges!
            /\ refreshSkippedAfterErr' = TRUE
            /\ UNCHANGED pendingRefreshes
          ELSE
            /\ pendingRefreshes' = IF pendingRefreshes < 2 THEN pendingRefreshes + 1 ELSE 2
            /\ UNCHANGED refreshSkippedAfterErr
        ELSE
          UNCHANGED <<pendingRefreshes, refreshSkippedAfterErr>>
  /\ UNCHANGED <<
       subsystem, registered, hasOwner, providerClosed, refreshState, readSnapshot,
       readFailures, providerTeardown, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, prompted, refreshing, refreshPhase,
       firstPromptViolated, recursiveLoop
     >>

\* Serialized refresh() dequeues one pending callback from `refreshes` (provider.mjs:53-55).
ProviderRefreshStart ==
  /\ subsystem = "provider"
  /\ refreshState = "idle"
  /\ pendingRefreshes > 0
  /\ pendingRefreshes' = pendingRefreshes - 1
  /\ IF providerClosed THEN
       \* provider.mjs:54 — if (closed) return;
       /\ UNCHANGED <<refreshState, readSnapshot>>
     ELSE
       \* provider.mjs:55 — awaits settings.listTools()
       /\ refreshState' = "reading"
       /\ readSnapshot' = policyAllowed
  /\ UNCHANGED <<
       subsystem, policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       readFailures, providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, prompted, refreshing, refreshPhase,
       firstPromptViolated, recursiveLoop
     >>

\* settings.listTools() resolves cleanly (provider.mjs:55-76).
ProviderRefreshCompleteOk ==
  /\ subsystem = "provider"
  /\ refreshState = "reading"
  /\ refreshState' = "idle"
  /\ readSnapshot' = {}
  /\ IF providerClosed THEN
       \* provider.mjs:56 — if (closed) return; (prevents post-close registration!)
       /\ UNCHANGED <<registered, registeredAfterClose>>
     ELSE
       \* provider.mjs:57-74 — remove disallowed tools, register newly allowed tools
       /\ registered' = readSnapshot
       /\ registeredAfterClose' = (registeredAfterClose \/ providerClosed)
  /\ UNCHANGED <<
       subsystem, policyAllowed, policyChanges, hasOwner, providerClosed,
       pendingRefreshes, readFailures, providerTeardown, refreshSkippedAfterErr,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, prompted, refreshing, refreshPhase,
       firstPromptViolated, recursiveLoop
     >>

\* settings.listTools() rejects transiently (e.g. Settings.read() IO/JSON parse error,
\* src/settings/codex/application.mjs:58). Because provider.mjs:53-81 chains
\* `refreshes.catch(() => {}).then(...)` and sets `refreshes = run.catch(() => {})`,
\* the serialized queue settles back to "idle" and preserves already-queued
\* `pendingRefreshes` instead of poisoning `refreshes`.
ProviderRefreshFailRead ==
  /\ subsystem = "provider"
  /\ refreshState = "reading"
  /\ readFailures < 1
  /\ readFailures' = readFailures + 1
  /\ refreshState' = "idle"
  /\ readSnapshot' = {}
  /\ UNCHANGED <<
       subsystem, policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       pendingRefreshes, providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, prompted, refreshing, refreshPhase,
       firstPromptViolated, recursiveLoop
     >>

\* Plugin disposal begins: ctx.effect cleanup (provider.mjs:103-105).
\* Sets closed = true, removes refresh listener, and suspends at `await refreshes`.
ProviderCloseStart ==
  /\ subsystem = "provider"
  /\ providerTeardown = "open"
  /\ providerClosed' = TRUE
  /\ providerTeardown' = "waiting_refreshes"
  /\ UNCHANGED <<
       subsystem, policyAllowed, policyChanges, registered, hasOwner,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, prompted, refreshing, refreshPhase,
       firstPromptViolated, recursiveLoop
     >>

\* Plugin disposal resumes after `await refreshes.catch(() => {})` (provider.mjs:109-121).
\* Drains all `owners` with `Promise.allSettled`, ALWAYS clears `owners` and disposes/clears
\* `registered` inside `finally`, then surfaces any `closeAgent()` rejection (`closed_err`)
\* with zero leaked owners or tool registrations.
ProviderCloseAfterRefreshes(closeAgentFailed) ==
  /\ subsystem = "provider"
  /\ providerTeardown = "waiting_refreshes"
  /\ closeAgentFailed \in BOOLEAN
  /\ IF refreshState = "poisoned" THEN
       \* Unreachable once refreshes = run.catch(() => {}); retained so mutation checks
       \* reverting refreshes recovery immediately violate PostCloseZeroLeakedRegistrations.
       /\ providerTeardown' = "closed_err"
       /\ UNCHANGED <<registered, hasOwner>>
     ELSE
       /\ refreshState = "idle"
       /\ pendingRefreshes = 0
       /\ hasOwner' = FALSE
       /\ registered' = {}
       /\ providerTeardown' = IF closeAgentFailed THEN "closed_err" ELSE "closed_ok"
  /\ UNCHANGED <<
       subsystem, policyAllowed, policyChanges, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, prompted, refreshing, refreshPhase,
       firstPromptViolated, recursiveLoop
     >>

\* ===========================================================================
\* Subsystem 2: runtime/openquantum/agent-presets/openquantum/optional-tool-profiles.mjs
\* ===========================================================================

\* Helper: desired deny set for current globalTools (optional-tool-profiles.mjs:82-83)
DesiredDeny(tools) == tools \cap ProfileDisallowed

\* agent/created (optional-tool-profiles.mjs:88):
\*   masks.set(agent, undefined); refresh();
\* Synchronously enters refresh() (refreshing = TRUE) before returning to prompt assembly.
ProfileAgentCreated(a) ==
  /\ subsystem = "profiles"
  /\ refreshPhase = "idle"
  /\ agentState[a] = "unborn"
  /\ agentState' = [agentState EXCEPT ![a] = "active"]
  /\ IF ~profileDisposed THEN
       /\ inMasks' = [inMasks EXCEPT ![a] = TRUE]
       /\ refreshing' = TRUE
       /\ refreshPhase' = "emitting_change"
     ELSE
       UNCHANGED <<inMasks, refreshing, refreshPhase>>
  /\ UNCHANGED <<
       subsystem,
       policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentDenied, prompted,
       firstPromptViolated, recursiveLoop
     >>

\* Dynamic MCP reconnect registers p_deny2 or unregisters p_deny1, emitting tools/change
\* (optional-tool-profiles.mjs:91).
ProfileGlobalToolChange ==
  /\ subsystem = "profiles"
  /\ refreshPhase = "idle"
  /\ ~reconnectDone
  /\ reconnectDone' = TRUE
  /\ globalTools' = globalTools \cup {"p_deny2"}
  /\ IF ~profileDisposed /\ (\E a \in Agents : inMasks[a]) THEN
       /\ refreshing' = TRUE
       /\ refreshPhase' = "emitting_change"
     ELSE
       UNCHANGED <<refreshing, refreshPhase>>
  /\ UNCHANGED <<
       subsystem,
       policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       profileDisposed, agentState, inMasks, agentDenied, prompted,
       firstPromptViolated, recursiveLoop
     >>

\* Inside synchronous refresh() (optional-tool-profiles.mjs:74-87):
\* Calling dispose?.() and agent.ctx.tools.restrict({ deny }) synchronously emits
\* tools/change -> refresh(). The `if (refreshing) return;` guard at L77 blocks
\* recursive re-entry; finally resets refreshing = FALSE after updating all masks.
ProfileRefreshStep ==
  /\ subsystem = "profiles"
  /\ refreshPhase = "emitting_change"
  /\ LET reentered == ~refreshing IN
     /\ recursiveLoop' = (recursiveLoop \/ reentered)
     /\ agentDenied' =
          [a \in Agents |-> IF inMasks[a] THEN DesiredDeny(globalTools) ELSE agentDenied[a]]
     /\ refreshing' = FALSE
     /\ refreshPhase' = "idle"
  /\ UNCHANGED <<
       subsystem,
       policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       prompted, firstPromptViolated
     >>

\* First prompt assembly precedes agent/pre-step (optional-tool-profiles.mjs:89-90).
\* Must obey the active profile mask whenever the plugin is not disposed.
ProfilePromptAssemble(a) ==
  /\ subsystem = "profiles"
  /\ refreshPhase = "idle"
  /\ agentState[a] = "active"
  /\ ~prompted[a]
  /\ prompted' = [prompted EXCEPT ![a] = TRUE]
  /\ firstPromptViolated' =
       (firstPromptViolated \/
         (~profileDisposed /\ (DesiredDeny(globalTools) \ agentDenied[a]) # {}))
  /\ UNCHANGED <<
       subsystem,
       policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, agentState, inMasks,
       agentDenied, refreshing, refreshPhase, recursiveLoop
     >>

\* agent/disposed (optional-tool-profiles.mjs:92-94):
\*   const dispose = masks.get(agent); masks.delete(agent); dispose?.();
\* Deleting before calling dispose?.() ensures the synchronous tools/change emitted
\* by dispose?.() refreshes remaining agents without touching or re-masking `a`.
ProfileAgentDisposed(a) ==
  /\ subsystem = "profiles"
  /\ refreshPhase = "idle"
  /\ agentState[a] = "active"
  /\ agentState' = [agentState EXCEPT ![a] = "disposed"]
  /\ IF ~profileDisposed THEN
       /\ inMasks' = [inMasks EXCEPT ![a] = FALSE]
       /\ agentDenied' = [agentDenied EXCEPT ![a] = {}]
       /\ IF \E b \in Agents : b # a /\ inMasks[b] THEN
            /\ refreshing' = TRUE
            /\ refreshPhase' = "emitting_change"
          ELSE
            UNCHANGED <<refreshing, refreshPhase>>
     ELSE
       UNCHANGED <<inMasks, agentDenied, refreshing, refreshPhase>>
  /\ UNCHANGED <<
       subsystem,
       policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, profileDisposed, prompted,
       firstPromptViolated, recursiveLoop
     >>

\* Plugin ctx.effect cleanup (optional-tool-profiles.mjs:95-98):
\*   const disposers = [...masks.values()]; masks.clear();
\*   for (const dispose of disposers) dispose?.();
ProfilePluginDispose ==
  /\ subsystem = "profiles"
  /\ refreshPhase = "idle"
  /\ ~profileDisposed
  /\ profileDisposed' = TRUE
  /\ inMasks' = [a \in Agents |-> FALSE]
  /\ agentDenied' = [a \in Agents |-> {}]
  /\ UNCHANGED <<
       subsystem,
       policyAllowed, policyChanges, registered, hasOwner, providerClosed,
       refreshState, readSnapshot, pendingRefreshes, readFailures,
       providerTeardown, refreshSkippedAfterErr, registeredAfterClose,
       globalTools, reconnectDone, agentState, prompted, refreshing,
       refreshPhase, firstPromptViolated, recursiveLoop
     >>

Done ==
  /\ IF subsystem = "provider" THEN
       providerTeardown \in {"closed_ok", "closed_err"}
     ELSE
       refreshPhase = "idle" /\ profileDisposed
  /\ UNCHANGED vars

Next ==
  \/ \E t \in DynTools : ProviderPolicyToggle(t)
  \/ ProviderRefreshStart
  \/ ProviderRefreshCompleteOk
  \/ ProviderRefreshFailRead
  \/ ProviderCloseStart
  \/ \E closeAgentFailed \in BOOLEAN : ProviderCloseAfterRefreshes(closeAgentFailed)
  \/ \E a \in Agents : ProfileAgentCreated(a)
  \/ ProfileGlobalToolChange
  \/ ProfileRefreshStep
  \/ \E a \in Agents : ProfilePromptAssemble(a)
  \/ \E a \in Agents : ProfileAgentDisposed(a)
  \/ ProfilePluginDispose
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants (STATE_LIFECYCLES.md C07)
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ subsystem \in Subsystems
  /\ policyAllowed \subseteq DynTools
  /\ policyChanges \in 0..MaxPolicyChanges
  /\ registered \subseteq DynTools
  /\ hasOwner \in BOOLEAN
  /\ providerClosed \in BOOLEAN
  /\ refreshState \in {"idle", "reading", "poisoned"}
  /\ readSnapshot \subseteq DynTools
  /\ pendingRefreshes \in 0..2
  /\ readFailures \in 0..1
  /\ providerTeardown \in {"open", "waiting_refreshes", "closed_ok", "closed_err"}
  /\ refreshSkippedAfterErr \in BOOLEAN
  /\ registeredAfterClose \in BOOLEAN
  /\ globalTools \subseteq ProfileTools
  /\ reconnectDone \in BOOLEAN
  /\ profileDisposed \in BOOLEAN
  /\ \A a \in Agents :
       /\ agentState[a] \in {"unborn", "active", "disposed"}
       /\ inMasks[a] \in BOOLEAN
       /\ agentDenied[a] \subseteq ProfileTools
       /\ prompted[a] \in BOOLEAN
  /\ refreshing \in BOOLEAN
  /\ refreshPhase \in {"idle", "emitting_change"}
  /\ firstPromptViolated \in BOOLEAN
  /\ recursiveLoop \in BOOLEAN

\* Property 1 (C07): First model prompt of every active agent obeys the profile mask.
FirstPromptObeysMask ==
  ~firstPromptViolated

\* Property 2 (C07): Restrictions emitting tools/change never recursively re-enter refresh().
NoRecursiveToolsChangeLoop ==
  ~recursiveLoop

\* Property 3 (C07): Disposed agents and a disposed profile plugin retain zero leaked masks.
NoMaskLeakAfterDispose ==
  /\ \A a \in Agents : (agentState[a] = "disposed" /\ refreshPhase = "idle") => (~inMasks[a] /\ agentDenied[a] = {})
  /\ (profileDisposed /\ refreshPhase = "idle") => (\A a \in Agents : ~inMasks[a] /\ agentDenied[a] = {})

\* Property 4 (C07): provider.mjs never registers tools after closed = TRUE.
NoRegisterAfterProviderClose ==
  ~registeredAfterClose

\* Property 5 (C07): A transient settings.listTools() read error must not permanently poison
\* the serialized `refreshes` chain and starve subsequent policy updates.
RefreshRecoversAfterReadError ==
  ~refreshSkippedAfterErr

\* Property 6 (C07): Once provider.mjs teardown finishes, zero dynamic registrations
\* or tracked chat owners remain leaked.
PostCloseZeroLeakedRegistrations ==
  (providerTeardown \in {"closed_ok", "closed_err"}) => (registered = {} /\ ~hasOwner)

=============================================================================
