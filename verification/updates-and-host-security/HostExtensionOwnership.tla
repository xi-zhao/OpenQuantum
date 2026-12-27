-------------------- MODULE HostExtensionOwnership ----------------------
(*
 * Formal model of OpenQuantum's host wrapper stack ownership, web-security
 * readiness announcement cancellation, ACP staged readiness publication,
 * and generation-guarded empty-model setup hint
 * (STATE_LIFECYCLES.md protocols L09 and L10).
 *
 * Covered source code (sync commit recorded in verify-updates-and-host-security):
 *   - packages/openquantum-web-security/index.mjs:33-64, 70-81
 *       protectWebServer (method wrapper install + identity-checked dispose
 *       `if (server[name] === methods[name]) server[name] = originals[name]`)
 *       and apply (setImmediate + ctx.loader.await() readiness log guarded by
 *       `disposed` + clearImmediate)
 *   - packages/openquantum-web-branding/desktop.mjs:12-35
 *       installDesktopPresentation (runtime.schedule wrapper install +
 *       identity-checked dispose `if (runtime.schedule === schedule)`)
 *   - runtime/openquantum/cc-connect/ready.mjs:1-47
 *       apply (Stage 1: wait for provider in ctx.llm.listProviders() with
 *       finished latch, 30s timeout, ctx.effect dispose; Stage 2: poll
 *       openquantum-agent-extensions subtree and await fiber + subtree with
 *       30s timeout and finally cleanup; publish openquantumAcpModelReady)
 *   - packages/openquantum-web-branding/client.js:123-189
 *       showModelSetupHint (generation-guarded async models/providers refresh,
 *       connection/reset hide+refresh, single-slot idempotent registration,
 *       disposed guard preventing post-disposal slot mounting)
 *
 * Roles & Bounds:
 *   - Subsystem selected at Init from {"wrapper", "acp", "hint"} to verify
 *     each L09/L10 protocol exhaustively without cross-subsystem blowup:
 *       1. "wrapper": base host method + 2 stacked wrappers (w1, w2) disposing
 *          in either LIFO or out-of-order sequence + async readiness log.
 *       2. "acp": Stage 1 model adapter wait -> Stage 2 Tool composition wait
 *          -> openquantumAcpModelReady publication, with timeouts & failures.
 *       3. "hint": up to 3 generations of concurrent async catalog refreshes,
 *          connection/reset, and scope disposal.
 *
 * Every action maps to one indivisible synchronous block or await boundary in
 * the covered host/client extension files.
 *)
EXTENDS Naturals

Subsystems == {"wrapper", "acp", "hint"}
FnIds == {"base", "w1", "w2"}
WrapStates == {"uninstalled", "active", "disposed"}
AnnouncePhases == {"scheduled_imm", "awaiting_loader", "announced", "cancelled"}
AcpStages == {"stage1_wait_adapter", "stage2_poll_subtree", "stage2_await_subtree", "ready", "failed"}
HintReqStates == {"none", "pending", "done"}
HintOutcomes == {"none", "empty", "nonempty", "error"}
Gens == 1..3

VARIABLES
  subsystem,              \* Subsystems: "wrapper", "acp", or "hint"

  \* --- L09 Mode 1: Wrapper stack ownership & readiness announcement ---
  currentFn,              \* FnIds: host[method] current function pointer
  w1State,                \* WrapStates
  w1Orig,                 \* {"none"} \cup FnIds
  w2State,                \* WrapStates
  w2Orig,                 \* {"none"} \cup FnIds
  disposedOrder,          \* {"none", "w1_first", "w2_first"}
  announcePhase,          \* AnnouncePhases (web-security/index.mjs:72-80)
  secDisposed,            \* BOOLEAN
  clobberedLaterWrapper,  \* BOOLEAN (ghost)
  announcedAfterDispose,  \* BOOLEAN (ghost)

  \* --- L09 Mode 2: ACP staged readiness (cc-connect/ready.mjs:1-47) ---
  acpStage,               \* AcpStages
  adapterMounted,         \* BOOLEAN: provider in ctx.llm.listProviders()
  subtreeVisible,         \* BOOLEAN: openquantum-agent-extensions subtree present
  toolsComposed,          \* BOOLEAN: entry.fiber + entry.subtree awaited ok
  stage1Finished,         \* BOOLEAN
  stage1ListenerActive,   \* BOOLEAN
  stage1TimerActive,      \* BOOLEAN
  stage2Stopped,          \* BOOLEAN
  stage2TimerActive,      \* BOOLEAN
  acpReadyPublished,      \* BOOLEAN: ctx.provide("openquantumAcpModelReady")

  \* --- L10 Mode 3: Empty-model setup hint (web-branding/client.js:123-189) ---
  hintGen,                \* 0..3: monotonic generation counter
  hintDisposed,           \* BOOLEAN
  hintMounted,            \* BOOLEAN: removeHint !== undefined
  hintRegCount,           \* 0..2: active slot registrations (verifies ??= idempotence)
  hintInFlight,           \* [Gens -> HintReqStates]
  hintLatestOutcome,      \* HintOutcomes: outcome of latest applied generation
  staleHintOverwrite,     \* BOOLEAN (ghost)
  hintMountedAfterDispose \* BOOLEAN (ghost)

vars == <<
  subsystem,
  currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
  announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
  acpStage, adapterMounted, subtreeVisible, toolsComposed,
  stage1Finished, stage1ListenerActive, stage1TimerActive,
  stage2Stopped, stage2TimerActive, acpReadyPublished,
  hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
  hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
>>

Init ==
  /\ subsystem \in Subsystems
  \* Wrapper defaults (active when subsystem = "wrapper")
  /\ currentFn = IF subsystem = "wrapper" THEN "w1" ELSE "base"
  /\ w1State = IF subsystem = "wrapper" THEN "active" ELSE "uninstalled"
  /\ w1Orig = IF subsystem = "wrapper" THEN "base" ELSE "none"
  /\ w2State = "uninstalled"
  /\ w2Orig = "none"
  /\ disposedOrder = "none"
  /\ announcePhase = IF subsystem = "wrapper" THEN "scheduled_imm" ELSE "cancelled"
  /\ secDisposed = FALSE
  /\ clobberedLaterWrapper = FALSE
  /\ announcedAfterDispose = FALSE
  \* ACP defaults (active when subsystem = "acp")
  /\ acpStage = IF subsystem = "acp" THEN "stage1_wait_adapter" ELSE "failed"
  /\ adapterMounted = FALSE
  /\ subtreeVisible = FALSE
  /\ toolsComposed = FALSE
  /\ stage1Finished = FALSE
  /\ stage1ListenerActive = (subsystem = "acp")
  /\ stage1TimerActive = (subsystem = "acp")
  /\ stage2Stopped = FALSE
  /\ stage2TimerActive = FALSE
  /\ acpReadyPublished = FALSE
  \* Hint defaults (active when subsystem = "hint"; initial void refresh() at client.js:179)
  /\ hintGen = IF subsystem = "hint" THEN 1 ELSE 0
  /\ hintDisposed = FALSE
  /\ hintMounted = FALSE
  /\ hintRegCount = 0
  /\ hintInFlight = [g \in Gens |-> IF subsystem = "hint" /\ g = 1 THEN "pending" ELSE "none"]
  /\ hintLatestOutcome = "none"
  /\ staleHintOverwrite = FALSE
  /\ hintMountedAfterDispose = FALSE

\* ---------------------------------------------------------------------------
\* L09 Mode 1: Host wrapper stack ownership & web-security readiness log
\*   - packages/openquantum-web-security/index.mjs:33-64, 70-81
\*   - packages/openquantum-web-branding/desktop.mjs:12-35
\* ---------------------------------------------------------------------------

\* Second wrapper w2 installs on top of current host method (desktop.mjs:13, 33; index.mjs:33, 55)
WrapperInstallSecond ==
  /\ subsystem = "wrapper"
  /\ w2State = "uninstalled"
  /\ w2State' = "active"
  /\ w2Orig' = currentFn
  /\ currentFn' = "w2"
  /\ UNCHANGED <<
       subsystem, w1State, w1Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Wrapper w1 scope disposes: restores w1Orig ONLY if currentFn = "w1", plus clears immediate (index.mjs:61, 79; desktop.mjs:34)
WrapperDisposeFirst ==
  /\ subsystem = "wrapper"
  /\ w1State = "active"
  /\ w1State' = "disposed"
  /\ secDisposed' = TRUE
  /\ announcePhase' = IF announcePhase = "scheduled_imm" THEN "cancelled" ELSE announcePhase
  /\ disposedOrder' = IF disposedOrder = "none" THEN "w1_first" ELSE disposedOrder
  /\ IF currentFn = "w1" THEN
       /\ currentFn' = w1Orig
       /\ UNCHANGED clobberedLaterWrapper
     ELSE
       \* Identity check failed (w2 is currently on top): do NOT overwrite currentFn!
       /\ UNCHANGED <<currentFn, clobberedLaterWrapper>>
  /\ UNCHANGED <<
       subsystem, w1Orig, w2State, w2Orig, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Wrapper w2 scope disposes: restores w2Orig ONLY if currentFn = "w2" (index.mjs:61; desktop.mjs:34)
WrapperDisposeSecond ==
  /\ subsystem = "wrapper"
  /\ w2State = "active"
  /\ w2State' = "disposed"
  /\ disposedOrder' = IF disposedOrder = "none" THEN "w2_first" ELSE disposedOrder
  /\ IF currentFn = "w2" THEN
       /\ currentFn' = w2Orig
       /\ UNCHANGED clobberedLaterWrapper
     ELSE
       /\ UNCHANGED <<currentFn, clobberedLaterWrapper>>
  /\ UNCHANGED <<
       subsystem, w1State, w1Orig, w2Orig,
       announcePhase, secDisposed, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* setImmediate callback runs and calls ctx.loader.await() (web-security/index.mjs:74-75)
SecAnnounceImmediateFire ==
  /\ subsystem = "wrapper"
  /\ announcePhase = "scheduled_imm"
  /\ ~secDisposed
  /\ announcePhase' = "awaiting_loader"
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* ctx.loader.await() resolves and checks `if (!disposed) console.log(...)` (index.mjs:75-77)
SecAnnounceLoaderReady ==
  /\ subsystem = "wrapper"
  /\ announcePhase = "awaiting_loader"
  /\ IF ~secDisposed THEN
       /\ announcePhase' = "announced"
       /\ announcedAfterDispose' = (announcedAfterDispose \/ secDisposed)
     ELSE
       /\ announcePhase' = "cancelled"
       /\ UNCHANGED announcedAfterDispose
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       secDisposed, clobberedLaterWrapper,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* L09 Mode 2: ACP staged readiness (runtime/openquantum/cc-connect/ready.mjs:1-47)
\* ---------------------------------------------------------------------------

\* External: model adapter provider registers in ctx.llm.listProviders()
AcpMountAdapter ==
  /\ subsystem = "acp"
  /\ ~adapterMounted
  /\ acpStage \in {"stage1_wait_adapter", "stage2_poll_subtree", "stage2_await_subtree"}
  /\ adapterMounted' = TRUE
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* External: Loader populates openquantum-agent-extensions entry.subtree
AcpExposeSubtree ==
  /\ subsystem = "acp"
  /\ ~subtreeVisible
  /\ acpStage \in {"stage1_wait_adapter", "stage2_poll_subtree", "stage2_await_subtree"}
  /\ subtreeVisible' = TRUE
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Stage 1 resolves when provider is mounted -> cleans listener/timer, enters Stage 2 (ready.mjs:8-29)
AcpStage1AdapterReady ==
  /\ subsystem = "acp"
  /\ acpStage = "stage1_wait_adapter"
  /\ adapterMounted
  /\ stage1Finished' = TRUE
  /\ stage1ListenerActive' = FALSE
  /\ stage1TimerActive' = FALSE
  /\ acpStage' = "stage2_poll_subtree"
  /\ stage2TimerActive' = TRUE
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       adapterMounted, subtreeVisible, toolsComposed,
       stage2Stopped, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Stage 1 fails via 30s timeout or ctx.effect disposal -> cleans up and rejects (ready.mjs:20-21)
AcpStage1TimeoutOrDispose ==
  /\ subsystem = "acp"
  /\ acpStage = "stage1_wait_adapter"
  /\ stage1Finished' = TRUE
  /\ stage1ListenerActive' = FALSE
  /\ stage1TimerActive' = FALSE
  /\ acpStage' = "failed"
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       adapterMounted, subtreeVisible, toolsComposed,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Stage 2 polling loop finds entry.subtree and begins awaiting fiber + subtree (ready.mjs:32-40)
AcpStage2FindSubtree ==
  /\ subsystem = "acp"
  /\ acpStage = "stage2_poll_subtree"
  /\ subtreeVisible
  /\ ~stage2Stopped
  /\ acpStage' = "stage2_await_subtree"
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Stage 2 subtree.await() resolves -> finally clears timer, publishes openquantumAcpModelReady (ready.mjs:40-46)
AcpStage2ToolsResolve ==
  /\ subsystem = "acp"
  /\ acpStage = "stage2_await_subtree"
  /\ toolsComposed' = TRUE
  /\ stage2Stopped' = TRUE
  /\ stage2TimerActive' = FALSE
  /\ acpStage' = "ready"
  /\ acpReadyPublished' = TRUE
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       adapterMounted, subtreeVisible,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Stage 2 subtree.await() rejects -> finally clears timer, never publishes ready (ready.mjs:37-45)
AcpStage2ToolsFail ==
  /\ subsystem = "acp"
  /\ acpStage = "stage2_await_subtree"
  /\ stage2Stopped' = TRUE
  /\ stage2TimerActive' = FALSE
  /\ acpStage' = "failed"
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Stage 2 30s timeout wins Promise.race -> finally stops poll loop & clears timer, rejects (ready.mjs:41-45)
AcpStage2Timeout ==
  /\ subsystem = "acp"
  /\ acpStage \in {"stage2_poll_subtree", "stage2_await_subtree"}
  /\ stage2Stopped' = TRUE
  /\ stage2TimerActive' = FALSE
  /\ acpStage' = "failed"
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive, acpReadyPublished,
       hintGen, hintDisposed, hintMounted, hintRegCount, hintInFlight,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* ---------------------------------------------------------------------------
\* L10 Mode 3: Generation-guarded async empty-model hint (web-branding/client.js:123-189)
\* ---------------------------------------------------------------------------

\* Event (llm/adapters-updated, settings/document-updated, credentials/updated) invokes refresh() (L144-149, 173-175)
HintTriggerRefresh ==
  /\ subsystem = "hint"
  /\ ~hintDisposed
  /\ hintGen < 3
  /\ LET nextGen == hintGen + 1 IN
     /\ hintGen' = nextGen
     /\ hintInFlight' = [hintInFlight EXCEPT ![nextGen] = "pending"]
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintDisposed, hintMounted, hintRegCount,
       hintLatestOutcome, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Event connection/reset synchronously hides old hint and starts a new generation refresh (L176)
HintConnectionReset ==
  /\ subsystem = "hint"
  /\ ~hintDisposed
  /\ hintGen < 3
  /\ LET nextGen == hintGen + 1 IN
     /\ hintMounted' = FALSE
     /\ hintRegCount' = 0
     /\ hintLatestOutcome' = "none"
     /\ hintGen' = nextGen
     /\ hintInFlight' = [hintInFlight EXCEPT ![nextGen] = "pending"]
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintDisposed, staleHintOverwrite, hintMountedAfterDispose
     >>

\* Async Promise.all([models, providers]) settles with empty / nonempty / error (client.js:146-171)
HintResolve(g, outcome) ==
  /\ subsystem = "hint"
  /\ g \in Gens
  /\ outcome \in {"empty", "nonempty", "error"}
  /\ hintInFlight[g] = "pending"
  /\ hintInFlight' = [hintInFlight EXCEPT ![g] = "done"]
  /\ IF hintDisposed \/ g # hintGen THEN
       \* L150 / L170: disposed or stale generation -> ignore completely
       UNCHANGED <<
         hintMounted, hintRegCount, hintLatestOutcome,
         staleHintOverwrite, hintMountedAfterDispose
       >>
     ELSE IF outcome = "empty" THEN
       \* L158: removeHint ??= scope.slots.register(...) (idempotent, at most 1 registration)
       /\ hintMounted' = TRUE
       /\ hintRegCount' = IF hintMounted THEN hintRegCount ELSE hintRegCount + 1
       /\ hintLatestOutcome' = "empty"
       /\ staleHintOverwrite' = (staleHintOverwrite \/ g # hintGen)
       /\ hintMountedAfterDispose' = (hintMountedAfterDispose \/ hintDisposed)
     ELSE
       \* L168 / L170: non-empty catalog, active provider, failures, or RPC error -> hide()
       /\ hintMounted' = FALSE
       /\ hintRegCount' = 0
       /\ hintLatestOutcome' = outcome
       /\ staleHintOverwrite' = (staleHintOverwrite \/ g # hintGen)
       /\ UNCHANGED hintMountedAfterDispose
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintDisposed
     >>

\* Scope disposal sets disposed = true, unsubscribes events, and calls hide() (client.js:180-184)
HintDispose ==
  /\ subsystem = "hint"
  /\ ~hintDisposed
  /\ hintDisposed' = TRUE
  /\ hintMounted' = FALSE
  /\ hintRegCount' = 0
  /\ hintLatestOutcome' = "none"
  /\ UNCHANGED <<
       subsystem, currentFn, w1State, w1Orig, w2State, w2Orig, disposedOrder,
       announcePhase, secDisposed, clobberedLaterWrapper, announcedAfterDispose,
       acpStage, adapterMounted, subtreeVisible, toolsComposed,
       stage1Finished, stage1ListenerActive, stage1TimerActive,
       stage2Stopped, stage2TimerActive, acpReadyPublished,
       hintGen, hintInFlight, staleHintOverwrite, hintMountedAfterDispose
     >>

Done ==
  /\ UNCHANGED vars

Next ==
  \/ WrapperInstallSecond
  \/ WrapperDisposeFirst
  \/ WrapperDisposeSecond
  \/ SecAnnounceImmediateFire
  \/ SecAnnounceLoaderReady
  \/ AcpMountAdapter
  \/ AcpExposeSubtree
  \/ AcpStage1AdapterReady
  \/ AcpStage1TimeoutOrDispose
  \/ AcpStage2FindSubtree
  \/ AcpStage2ToolsResolve
  \/ AcpStage2ToolsFail
  \/ AcpStage2Timeout
  \/ HintTriggerRefresh
  \/ HintConnectionReset
  \/ \E g \in Gens : \E o \in {"empty", "nonempty", "error"} : HintResolve(g, o)
  \/ HintDispose
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ subsystem \in Subsystems
  /\ currentFn \in FnIds
  /\ w1State \in WrapStates
  /\ w1Orig \in ({"none"} \cup FnIds)
  /\ w2State \in WrapStates
  /\ w2Orig \in ({"none"} \cup FnIds)
  /\ disposedOrder \in {"none", "w1_first", "w2_first"}
  /\ announcePhase \in AnnouncePhases
  /\ secDisposed \in BOOLEAN
  /\ clobberedLaterWrapper \in BOOLEAN
  /\ announcedAfterDispose \in BOOLEAN
  /\ acpStage \in AcpStages
  /\ adapterMounted \in BOOLEAN
  /\ subtreeVisible \in BOOLEAN
  /\ toolsComposed \in BOOLEAN
  /\ stage1Finished \in BOOLEAN
  /\ stage1ListenerActive \in BOOLEAN
  /\ stage1TimerActive \in BOOLEAN
  /\ stage2Stopped \in BOOLEAN
  /\ stage2TimerActive \in BOOLEAN
  /\ acpReadyPublished \in BOOLEAN
  /\ hintGen \in 0..3
  /\ hintDisposed \in BOOLEAN
  /\ hintMounted \in BOOLEAN
  /\ hintRegCount \in 0..2
  /\ \A g \in Gens : hintInFlight[g] \in HintReqStates
  /\ hintLatestOutcome \in HintOutcomes
  /\ staleHintOverwrite \in BOOLEAN
  /\ hintMountedAfterDispose \in BOOLEAN

\* Property 1 (L09): Disposing an earlier wrapper never clobbers a later active wrapper.
NeverClobbersLaterWrapper ==
  subsystem = "wrapper" =>
    /\ ~clobberedLaterWrapper
    /\ (w2State = "active" => currentFn = "w2")

\* Property 2 (L09): LIFO (or single-wrapper) disposal cleanly restores the original host method.
LifoDisposalRestoresOriginal ==
  subsystem = "wrapper" =>
    /\ ((w1State = "disposed" /\ w2State = "uninstalled") => currentFn = "base")
    /\ ((w1State = "disposed" /\ w2State = "disposed" /\ disposedOrder = "w2_first") => currentFn = "base")

\* Property 3 (L09): Web-security readiness URL is never announced after scope disposal.
NeverAnnouncesAfterDispose ==
  subsystem = "wrapper" => ~announcedAfterDispose

\* Property 4 (L09): ACP never publishes openquantumAcpModelReady until BOTH model adapter AND Tool composition succeed.
AcpReadyRequiresAdapterAndTools ==
  subsystem = "acp" =>
    (acpReadyPublished => (adapterMounted /\ subtreeVisible /\ toolsComposed /\ stage1Finished))

\* Property 5 (L09): ACP cleans up Stage 1/2 listeners and timers upon settling.
AcpResourcesCleanedOnSettle ==
  subsystem = "acp" =>
    /\ (stage1Finished => (~stage1ListenerActive /\ ~stage1TimerActive))
    /\ (acpStage \in {"ready", "failed"} => (~stage1ListenerActive /\ ~stage1TimerActive /\ ~stage2TimerActive))

\* Property 6 (L10): Empty-model hint never mounts after scope disposal and cleans up on dispose.
HintNoMountAfterDispose ==
  subsystem = "hint" =>
    /\ ~hintMountedAfterDispose
    /\ (hintDisposed => (~hintMounted /\ hintRegCount = 0))

\* Property 7 (L10): Stale generation responses never overwrite newer state, and non-empty/failed catalogs hide the hint.
HintGenerationAndCatalogIntegrity ==
  subsystem = "hint" =>
    /\ ~staleHintOverwrite
    /\ hintRegCount <= 1
    /\ (hintMounted <=> hintRegCount = 1)
    /\ (hintLatestOutcome \in {"nonempty", "error"} => ~hintMounted)
    /\ ((hintLatestOutcome = "empty" /\ ~hintDisposed) => hintMounted)

=============================================================================
