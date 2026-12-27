-------------------- MODULE LearningServiceAndBridge ----------------------
(*
 * Formal model of OpenQuantum's OpenMAIC service/process-tree lifecycle (L03),
 * embedded classroom iframe handshake & 3-strike health monitor (L04),
 * OpenMAIC Pro SSE connection recovery vs runner status separation (L07), and
 * PPTX import target-folder capture & save completion (L11).
 *
 * Covered source code (sync commit recorded in verify-learning-and-probes):
 *   - L03:
 *     - src/learning/ui-service.mjs:83-246
 *         createLearningUiService (reapAppGroup L92-102, stopApp L103-110,
 *         closeServices L111-118, read-only status L119-133, dispose L134-142,
 *         open L146-243 including post-status/post-prepare/post-readiness
 *         `if (stopped)` guards preventing async resurrection).
 *     - src/learning/ui-worker.mjs:6-60
 *         supervisor stop/terminate, app-started/app-stopped IPC, exit ->
 *         SIGKILL descendants -> close.
 *     - src/learning/database-service.mjs:9-41
 *         createLearningDatabase & idempotent dispose awaiting worker close.
 *     - runtime/openquantum/web-learning/index.mjs:14-63
 *         createLearningHandler routing open-ui / ui-status / dispatch; scope
 *         cleanup invoking service.dispose().
 *   - L04:
 *     - runtime/openquantum/web-learning/client.jsx:18-99
 *         LearningApp: open-ui effect with abort guard (L36-43), watchLearningUi
 *         effect (L44-52), 60s timeout (L53-57), verified peer theme "ready"
 *         handshake without iframe onLoad (L58-74, L95), library bridge with
 *         disposed guard (L75-91), explicit Retry button (L94).
 *     - src/learning/ui-connection.mjs:1-15
 *         watchLearningUi (3 consecutive failures, reset on ready, abort guard
 *         before onUnavailable, strictly read-only check).
 *     - src/learning/ui-bridge.mjs:1-9 & src/learning/ui-theme.mjs:27-33
 *         acceptsMessage & acceptsThemeRequest peer/origin/channel validation.
 *   - L07:
 *     - scripts/lib/openmaic-ui-source.mjs:100-118
 *         lib/workbench/use-workbench-session.ts overlay: metadata error guard
 *         `if (!isCurrent() || connected) return`, permanent 401/403/404 closing
 *         source + clearing replayWatchdog, transient 503/0 retaining SSE retry,
 *         onerror CLOSED guard skipping terminal runner statuses.
 *     - runtime/openquantum/openmaic-ui/session-connection.tsx:1-32
 *         SessionConnectionNotice: read-only banner, never mutates runner status.
 *   - L11:
 *     - scripts/lib/openmaic-ui-source.mjs:147-191
 *         app/page.tsx pptxImportFolderRef capture at triggerPptxImport (L159-167);
 *         lib/import/use-import-pptx.ts saving flag & await onImported before
 *         toast.success (L184-191).
 *     - runtime/openquantum/openmaic-ui/pptx-classroom.ts:1-57
 *         embedPptxMedia, assertDurableMedia, savePptxClassroom.
 *
 * Roles & Bounds:
 *   - Branching at Init via `mode \in {"l03_service", "l04_client_bridge",
 *     "l07_pro_session", "l11_pptx_import"}`:
 *     - l03_service: up to 2 instances (initial open + 1 explicit reopen on
 *       unhealthy service), concurrent read-only status(), worker exit/close,
 *       and dispose() racing at every await including readiness resolution.
 *     - l04_client_bridge: 2 attempts (initial + user Retry), iframe onload,
 *       untrusted foreign postMessage, verified peer handshake, 3-strike health
 *       monitor, stale open-ui / monitor / bridge effects.
 *     - l07_pro_session: 1 Pro session with metadata 401/403/404 vs 503/0,
 *       EventSource caught_up & CLOSED, runner lifecycle transitions, and
 *       session switching.
 *     - l11_pptx_import: 1 PPTX import with concurrent folder navigation
 *       folderA -> folderB and parse/save success & failure paths.
 *
 * Every action maps to one indivisible synchronous block between await points
 * in the real code.
 *)
EXTENDS Naturals

Modes == {"l03_service", "l04_client_bridge", "l07_pro_session", "l11_pptx_import"}
SvcOpenPcs == {
  "idle", "checking_status", "draining_old", "creating_db", "creating_gw",
  "waiting_ready", "ready_resolved", "draining_err", "done_ok", "done_err"
}
SvcDisposePcs == {"idle", "disposing", "disposed"}
SvcDbStates == {"none", "running", "disposing", "closed"}
SvcGwStates == {"none", "running", "closed"}
SvcWorkerStates == {"none", "running", "exited", "closed"}
Attempts == {1, 2}
OpenReqStates == {"none", "pending", "done"}
RunnerStatuses == {"connecting", "running", "succeeded", "failed", "cancelled"}
ConnErrors == {"none", "perm", "transient", "closed"}
Folders == {"folderA", "folderB"}
OptFolders == {"none", "folderA", "folderB"}
PptxPcs == {
  "idle", "picking", "parsing", "saving", "on_imported_done",
  "toast_success", "toast_parse_err", "toast_save_err"
}

VARIABLES
  mode,

  \* L03: OpenMAIC UI service + supervisor + DB + gateway (ui-service.mjs)
  svcStopped,            \* BOOLEAN: stopped flag (L85)
  svcOpenPc,             \* SvcOpenPcs
  svcDisposePc,          \* SvcDisposePcs
  svcInstance,           \* 0..2: generation counter (max 2 for explicit reopen)
  svcDescriptor,         \* 0..2: published descriptor instance (0 = undefined)
  svcDbState,            \* SvcDbStates
  svcGwState,            \* SvcGwStates
  svcWorkerState,        \* SvcWorkerStates
  svcNextGroupAlive,     \* BOOLEAN: supervisor's Next process group alive
  svcHealthy,            \* BOOLEAN: /api/openquantum/status returns ready

  \* L04: Embedded iframe client, handshake & 3-strike monitor (client.jsx)
  cliAttempt,            \* 1..2: React attempt counter
  cliServiceGen,         \* 0..2: active service state (0 = null)
  cliLoaded,             \* BOOLEAN: loaded state
  cliError,              \* BOOLEAN: error banner shown
  cliOpenReq,            \* [Attempts -> OpenReqStates]: open-ui effect requests
  cliMonFailures,        \* 0..3: consecutive health failures
  cliMonActive,          \* BOOLEAN: watchLearningUi running for current service
  cliStaleMonPending,    \* BOOLEAN: an aborted watchLearningUi check still in flight
  cliIframeOnLoad,       \* BOOLEAN: DOM onload fired
  cliPeerVerified,       \* BOOLEAN: acceptsThemeRequest verified peer handshake
  cliBridgePending,      \* BOOLEAN: bridge library request in flight
  cliBridgeDisposed,     \* BOOLEAN: bridge effect cleaned up

  \* L07: OpenMAIC Pro SSE connection vs runner status (openmaic-ui-source.mjs)
  proIsCurrent,          \* BOOLEAN: isCurrent()
  proConnected,          \* BOOLEAN: connected / attached
  proRunnerStatus,       \* RunnerStatuses
  proSseOpen,            \* BOOLEAN: EventSource open
  proWatchdogActive,     \* BOOLEAN: replayWatchdog timer active
  proConnError,          \* ConnErrors
  proMetaPending,        \* BOOLEAN: metadata fetch still in flight

  \* L11: PPTX import folder capture & save phase (openmaic-ui-source.mjs + pptx-classroom.ts)
  pptxCurrentFolder,     \* Folders: active UI folder
  pptxCapturedFolder,    \* OptFolders: pptxImportFolderRef.current
  pptxPc,                \* PptxPcs
  pptxSavedFolder,       \* OptFolders: folder passed to handleImportSuccess
  pptxOnImportedDone,    \* BOOLEAN: await onImported(...) resolved

  \* Ghost safety latches
  l03StatusMutatedService,       \* BOOLEAN: status() mutated service or spawned process
  l03OverlapOldInstance,         \* BOOLEAN: reopen started new instance before old worker/DB closed
  l03PublishedAfterDispose,      \* BOOLEAN: open() published descriptor / resolved OK after stopped=TRUE
  l03LeakedOnDispose,            \* BOOLEAN: dispose() resolved with DB/GW/worker/Next still alive
  l04LoadedWithoutHandshake,     \* BOOLEAN: loaded=TRUE without verified peer theme handshake
  l04MonitorRestartedService,    \* BOOLEAN: health monitor implicitly called open-ui
  l04StaleEffectPublished,       \* BOOLEAN: aborted open-ui/monitor or disposed bridge published
  l07FabricatedRunnerFailed,     \* BOOLEAN: transport failure set runner status="failed"
  l07TerminalShowedStreamClose,  \* BOOLEAN: terminal runner surfaced stream-closed error
  l07PermErrorLeftSseOpen,       \* BOOLEAN: 401/403/404 left SSE or watchdog active
  l07StaleOrConnectedCorrupted,  \* BOOLEAN: late metadata failure mutated stale/connected session
  l11WrongFolderSaved,           \* BOOLEAN: PPTX saved into switched folder instead of captured folder
  l11SuccessBeforeOnImported,    \* BOOLEAN: toast.success fired before await onImported completed
  l11SaveErrorMisclassified      \* BOOLEAN: error after saving=TRUE reported as parse error

vars == <<
  mode,
  svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
  svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
  cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
  cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
  cliPeerVerified, cliBridgePending, cliBridgeDisposed,
  proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
  proWatchdogActive, proConnError, proMetaPending,
  pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
  l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
  l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
  l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
  l07StaleOrConnectedCorrupted,
  l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
>>

Init ==
  /\ mode \in Modes
  /\ svcStopped = FALSE
  /\ svcOpenPc = "idle"
  /\ svcDisposePc = "idle"
  /\ svcInstance = 0
  /\ svcDescriptor = 0
  /\ svcDbState = "none"
  /\ svcGwState = "none"
  /\ svcWorkerState = "none"
  /\ svcNextGroupAlive = FALSE
  /\ svcHealthy = TRUE
  /\ cliAttempt = 1
  /\ cliServiceGen = 0
  /\ cliLoaded = FALSE
  /\ cliError = FALSE
  /\ cliOpenReq = [a \in Attempts |-> IF a = 1 THEN "pending" ELSE "none"]
  /\ cliMonFailures = 0
  /\ cliMonActive = FALSE
  /\ cliStaleMonPending = FALSE
  /\ cliIframeOnLoad = FALSE
  /\ cliPeerVerified = FALSE
  /\ cliBridgePending = FALSE
  /\ cliBridgeDisposed = FALSE
  /\ proIsCurrent = TRUE
  /\ proConnected = FALSE
  /\ proRunnerStatus = "connecting"
  /\ proSseOpen = TRUE
  /\ proWatchdogActive = TRUE
  /\ proConnError = "none"
  /\ proMetaPending = TRUE
  /\ pptxCurrentFolder = "folderA"
  /\ pptxCapturedFolder = "none"
  /\ pptxPc = "idle"
  /\ pptxSavedFolder = "none"
  /\ pptxOnImportedDone = FALSE
  /\ l03StatusMutatedService = FALSE
  /\ l03OverlapOldInstance = FALSE
  /\ l03PublishedAfterDispose = FALSE
  /\ l03LeakedOnDispose = FALSE
  /\ l04LoadedWithoutHandshake = FALSE
  /\ l04MonitorRestartedService = FALSE
  /\ l04StaleEffectPublished = FALSE
  /\ l07FabricatedRunnerFailed = FALSE
  /\ l07TerminalShowedStreamClose = FALSE
  /\ l07PermErrorLeftSseOpen = FALSE
  /\ l07StaleOrConnectedCorrupted = FALSE
  /\ l11WrongFolderSaved = FALSE
  /\ l11SuccessBeforeOnImported = FALSE
  /\ l11SaveErrorMisclassified = FALSE

\* ===========================================================================
\* PART 1: L03 OpenMAIC Service, Supervisor, Database & Gateway Lifecycle
\*         src/learning/ui-service.mjs + ui-worker.mjs + database-service.mjs
\* ===========================================================================

\* ui-service.mjs:119-133: status() is strictly read-only (never stops/restarts/spawns).
SvcStatusReadOnly ==
  /\ mode = "l03_service"
  /\ UNCHANGED vars

\* Running app becomes unresponsive (e.g. /api/openquantum/status returns 503)
SvcBecomeUnhealthy ==
  /\ mode = "l03_service"
  /\ svcDescriptor # 0
  /\ svcHealthy
  /\ svcHealthy' = FALSE
  /\ UNCHANGED <<
       mode, svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:146-160: explicit open() call.
SvcOpenStart ==
  /\ mode = "l03_service"
  /\ svcOpenPc \in {"idle", "done_ok", "done_err"}
  /\ svcInstance < 2
  /\ IF svcStopped THEN
       \* L148: stopped rejects synchronously
       svcOpenPc' = "done_err"
     ELSE IF svcDescriptor # 0 /\ svcWorkerState = "running" THEN
       \* L152-154: existing running instance -> check status() first
       svcOpenPc' = "checking_status"
     ELSE
       \* L160: await closing before starting fresh instance
       svcOpenPc' = "draining_old"
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:154-159: open() checks status(); if healthy, reuses descriptor;
\* otherwise clears descriptor, stops old worker, and closes old services.
SvcOpenAfterStatusCheck ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "checking_status"
  /\ IF ~svcStopped /\ svcHealthy /\ svcDescriptor # 0 /\ svcWorkerState = "running" THEN
       /\ svcOpenPc' = "done_ok"
       /\ UNCHANGED <<svcDescriptor, svcDbState, svcGwState>>
     ELSE
       /\ svcDescriptor' = 0
       /\ svcGwState' = IF svcGwState = "running" THEN "closed" ELSE svcGwState
       /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
       /\ svcOpenPc' = "draining_old"
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance,
       svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:160-169: await closing (old DB & worker fully closed!), check
\* if (stopped) (L162 & L167 after prepareLearningData), then createLearningDatabase.
SvcOpenDrainAndStartDb ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "draining_old"
  /\ svcDbState \in {"none", "closed"}
  /\ svcGwState \in {"none", "closed"}
  /\ svcWorkerState \in {"none", "closed"}
  /\ IF svcStopped THEN
       /\ svcOpenPc' = "done_err"
       /\ UNCHANGED <<svcInstance, svcDbState, l03OverlapOldInstance>>
     ELSE
       /\ l03OverlapOldInstance' =
            (l03OverlapOldInstance \/ svcWorkerState \in {"running", "exited"}
              \/ svcDbState \in {"running", "disposing"} \/ svcNextGroupAlive)
       /\ svcInstance' = svcInstance + 1
       /\ svcDbState' = "running"
       /\ svcOpenPc' = "creating_db"
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcDescriptor,
       svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:168-170: after DB starts, check if (stopped) (L169); if stopped,
\* closeServices(owned) and throw; else start createModelGateway (L170).
SvcOpenAfterDbStartGw ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "creating_db"
  /\ IF svcStopped THEN
       /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
       /\ svcOpenPc' = "draining_err"
       /\ UNCHANGED svcGwState
     ELSE
       /\ svcGwState' = "running"
       /\ svcOpenPc' = "creating_gw"
       /\ UNCHANGED svcDbState
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance, svcDescriptor,
       svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:171-229: after gateway starts, check if (stopped) (L171); if
\* stopped, dispose gateway + closeServices(owned) and throw; else fork ui-worker
\* (spawning Next app group) and await waitForLearningUi (L229).
SvcOpenAfterGwForkWorker ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "creating_gw"
  /\ IF svcStopped THEN
       /\ svcGwState' = "closed"
       /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
       /\ svcOpenPc' = "draining_err"
       /\ UNCHANGED <<svcWorkerState, svcNextGroupAlive, svcHealthy>>
     ELSE
       /\ svcWorkerState' = "running"
       /\ svcNextGroupAlive' = TRUE
       /\ svcHealthy' = TRUE
       /\ svcOpenPc' = "waiting_ready"
       /\ UNCHANGED <<svcDbState, svcGwState>>
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance, svcDescriptor,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:229 (ui-readiness.mjs:25-29): waitForLearningUi receives matching
\* instance+revision while not yet aborted and resolves its promise (queueing L230).
SvcReadinessResolve ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "waiting_ready"
  /\ ~svcStopped
  /\ svcWorkerState = "running"
  /\ svcOpenPc' = "ready_resolved"
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:230-238: continuation after `await waitForLearningUi(...)`.
\* Checks `if (stopped || readiness.signal.aborted)` BEFORE assigning `descriptor`:
\* if stopped or readiness aborted (e.g. worker exited), stops app, closes services,
\* and throws without publishing `descriptor`.
SvcOpenPublishDescriptor ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "ready_resolved"
  /\ IF svcStopped \/ svcWorkerState # "running" THEN
       /\ svcGwState' = IF svcGwState = "running" THEN "closed" ELSE svcGwState
       /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
       /\ svcOpenPc' = "draining_err"
       /\ UNCHANGED <<svcDescriptor, l03PublishedAfterDispose>>
     ELSE
       /\ svcDescriptor' = svcInstance
       /\ l03PublishedAfterDispose' = (l03PublishedAfterDispose \/ svcStopped)
       /\ svcOpenPc' = "done_ok"
       /\ UNCHANGED <<svcDbState, svcGwState>>
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance,
       svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:229, 234: waitForLearningUi rejects (timeout / abort / worker exit);
\* catch block invokes stopApp() and awaits closeServices() before settling open().
SvcReadinessFail ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "waiting_ready"
  /\ svcGwState' = IF svcGwState = "running" THEN "closed" ELSE svcGwState
  /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
  /\ svcOpenPc' = "draining_err"
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance, svcDescriptor,
       svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:234: catch block finishes awaiting closeServices() (DB + worker close)
SvcOpenFinishErrDrain ==
  /\ mode = "l03_service"
  /\ svcOpenPc = "draining_err"
  /\ svcDbState \in {"none", "closed"}
  /\ svcGwState \in {"none", "closed"}
  /\ svcWorkerState \in {"none", "closed"}
  /\ svcOpenPc' = "done_err"
  /\ UNCHANGED <<
       mode, svcStopped, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:221 + ui-worker.mjs:52-55: worker emits "exit"; Host calls
\* reapAppGroup (reaping Next group), clears descriptor, calls closeServices().
SvcWorkerExit ==
  /\ mode = "l03_service"
  /\ svcWorkerState = "running"
  /\ svcWorkerState' = "exited"
  /\ svcNextGroupAlive' = FALSE
  /\ svcDescriptor' = 0
  /\ svcGwState' = IF svcGwState = "running" THEN "closed" ELSE svcGwState
  /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
  /\ UNCHANGED <<
       mode, svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:206, 222 + ui-worker.mjs:56-59: worker stdio closes -> appClosed resolves
SvcWorkerClose ==
  /\ mode = "l03_service"
  /\ svcWorkerState = "exited"
  /\ svcWorkerState' = "closed"
  /\ UNCHANGED <<
       mode, svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* database-service.mjs:24-29: Postgres worker finishes shutdown and emits "close"
SvcDbClose ==
  /\ mode = "l03_service"
  /\ svcDbState = "disposing"
  /\ svcDbState' = "closed"
  /\ UNCHANGED <<
       mode, svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:134-138: dispose() sets stopped=TRUE, aborts startup, calls
\* stopApp() and closeServices().
SvcDisposeStart ==
  /\ mode = "l03_service"
  /\ svcDisposePc = "idle"
  /\ svcStopped' = TRUE
  /\ svcDisposePc' = "disposing"
  /\ svcGwState' = IF svcGwState = "running" THEN "closed" ELSE svcGwState
  /\ svcDbState' = IF svcDbState = "running" THEN "disposing" ELSE svcDbState
  /\ UNCHANGED <<
       mode, svcOpenPc, svcInstance, svcDescriptor,
       svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-service.mjs:140-141: dispose() resolves only after `await starting?.catch(() => {})`
\* and `await closing` (all owned DB, gateway, worker, and Next app group drained).
SvcDisposeFinish ==
  /\ mode = "l03_service"
  /\ svcDisposePc = "disposing"
  /\ svcOpenPc \in {"idle", "done_ok", "done_err"}
  /\ svcDbState \in {"none", "closed"}
  /\ svcGwState \in {"none", "closed"}
  /\ svcWorkerState \in {"none", "closed"}
  /\ svcDisposePc' = "disposed"
  /\ l03LeakedOnDispose' =
       (l03LeakedOnDispose \/ svcNextGroupAlive
         \/ svcDbState \in {"running", "disposing"}
         \/ svcGwState = "running"
         \/ svcWorkerState \in {"running", "exited"})
  /\ UNCHANGED <<
       mode, svcStopped, svcOpenPc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ===========================================================================
\* PART 2: L04 Embedded Classroom Handshake, 3-Strike Monitor & Stale Effects
\*         runtime/openquantum/web-learning/client.jsx + ui-connection.mjs + ui-bridge.mjs
\* ===========================================================================

\* client.jsx:41: open-ui promise resolves or rejects; stale attempt is aborted
\* and MUST NOT call setService or setError.
CliOpenSettle(a, ok) ==
  /\ mode = "l04_client_bridge"
  /\ a \in Attempts
  /\ ok \in {TRUE, FALSE}
  /\ cliOpenReq[a] = "pending"
  /\ cliOpenReq' = [cliOpenReq EXCEPT ![a] = "done"]
  /\ IF a # cliAttempt THEN
       \* Stale effect: controller.signal.aborted is TRUE -> drops result
       UNCHANGED <<
         cliServiceGen, cliError, cliMonActive, cliMonFailures,
         l04StaleEffectPublished
       >>
     ELSE IF ok THEN
       /\ cliServiceGen' = a
       /\ cliMonActive' = TRUE
       /\ cliMonFailures' = 0
       /\ UNCHANGED <<cliError, l04StaleEffectPublished>>
     ELSE
       /\ cliError' = TRUE
       /\ UNCHANGED <<cliServiceGen, cliMonActive, cliMonFailures, l04StaleEffectPublished>>
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliLoaded, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* client.jsx:95: iframe DOM onload fires; client.jsx has NO onLoad handler ->
\* NEVER sets loaded = TRUE!
CliIframeOnLoad ==
  /\ mode = "l04_client_bridge"
  /\ cliServiceGen # 0
  /\ ~cliIframeOnLoad
  /\ cliIframeOnLoad' = TRUE
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-theme.mjs:27-33 + ui-bridge.mjs:5-8: postMessage from wrong source/origin/channel
\* is rejected without setting loaded or replying.
CliForeignMessage ==
  /\ mode = "l04_client_bridge"
  /\ cliServiceGen # 0
  /\ UNCHANGED vars

\* client.jsx:70 + ui-theme.mjs:27-33: verified peer sends theme "ready" from
\* frame.current.contentWindow at service.origin -> sets loaded = TRUE.
CliVerifiedHandshake ==
  /\ mode = "l04_client_bridge"
  /\ cliServiceGen # 0
  /\ ~cliLoaded
  /\ cliPeerVerified' = TRUE
  /\ cliLoaded' = TRUE
  /\ l04LoadedWithoutHandshake' = (l04LoadedWithoutHandshake \/ FALSE)
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-connection.mjs:5-8: read-only health monitor check returns ready (resets
\* failure counter) or fails (at 3 consecutive failures -> onUnavailable, NEVER open-ui).
CliMonitorTick(isReady) ==
  /\ mode = "l04_client_bridge"
  /\ isReady \in {TRUE, FALSE}
  /\ cliMonActive
  /\ IF isReady THEN
       /\ cliMonFailures' = 0
       /\ UNCHANGED <<cliError, cliMonActive>>
     ELSE IF cliMonFailures + 1 >= 3 THEN
       /\ cliMonFailures' = 3
       /\ cliError' = TRUE
       /\ cliMonActive' = FALSE
     ELSE
       /\ cliMonFailures' = cliMonFailures + 1
       /\ UNCHANGED <<cliError, cliMonActive>>
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliOpenReq,
       cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ui-connection.mjs:7: late check from an aborted monitor returns early without onUnavailable.
CliStaleMonitorReturn ==
  /\ mode = "l04_client_bridge"
  /\ cliStaleMonPending
  /\ cliStaleMonPending' = FALSE
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* client.jsx:78-88: verified library bridge request starts, then replies only if !disposed
CliBridgeStart ==
  /\ mode = "l04_client_bridge"
  /\ cliServiceGen # 0
  /\ ~cliBridgePending
  /\ ~cliBridgeDisposed
  /\ cliBridgePending' = TRUE
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

CliBridgeReply ==
  /\ mode = "l04_client_bridge"
  /\ cliBridgePending
  /\ cliBridgePending' = FALSE
  \* L81: `if (!disposed) postMessage(...)` suppresses reply after unmount/retry
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* client.jsx:94: explicit user Retry button clears service, increments attempt 1 -> 2,
\* aborts old open-ui & monitor effects, and disposes old bridge effect.
CliUserRetry ==
  /\ mode = "l04_client_bridge"
  /\ cliError
  /\ cliAttempt = 1
  /\ cliAttempt' = 2
  /\ cliServiceGen' = 0
  /\ cliLoaded' = FALSE
  /\ cliPeerVerified' = FALSE
  /\ cliIframeOnLoad' = FALSE
  /\ cliError' = FALSE
  /\ cliMonFailures' = 0
  /\ cliStaleMonPending' = (cliStaleMonPending \/ cliMonActive)
  /\ cliMonActive' = FALSE
  /\ cliBridgeDisposed' = TRUE
  /\ cliOpenReq' = [cliOpenReq EXCEPT ![2] = "pending"]
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliBridgePending,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ===========================================================================
\* PART 3: L07 OpenMAIC Pro SSE Recovery vs Runner Execution Status Separation
\*         scripts/lib/openmaic-ui-source.mjs:100-118 + session-connection.tsx
\* ===========================================================================

\* openmaic-ui-source.mjs:106-116: metadata fetch fails (permanent 401/403/404 vs
\* transient 503/0). Ignored if !isCurrent() or already connected. Never modifies runner status.
ProMetadataFail(isPermanent) ==
  /\ mode = "l07_pro_session"
  /\ isPermanent \in {TRUE, FALSE}
  /\ proMetaPending
  /\ proMetaPending' = FALSE
  /\ IF ~proIsCurrent \/ proConnected THEN
       UNCHANGED <<
         proConnected, proSseOpen, proWatchdogActive, proConnError,
         l07PermErrorLeftSseOpen, l07StaleOrConnectedCorrupted
       >>
     ELSE
       /\ proConnected' = FALSE
       /\ IF isPermanent THEN
            /\ proSseOpen' = FALSE
            /\ proWatchdogActive' = FALSE
            /\ proConnError' = "perm"
            /\ l07PermErrorLeftSseOpen' = FALSE
          ELSE
            \* Transient error retains EventSource retry behavior
            /\ proConnError' = "transient"
            /\ UNCHANGED <<proSseOpen, proWatchdogActive, l07PermErrorLeftSseOpen>>
       /\ UNCHANGED l07StaleOrConnectedCorrupted
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proRunnerStatus,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* EventSource receives caught_up while open -> attaches and clears transient error
ProSseCaughtUp ==
  /\ mode = "l07_pro_session"
  /\ proIsCurrent
  /\ proSseOpen
  /\ ~proConnected
  /\ proConnected' = TRUE
  /\ proWatchdogActive' = FALSE
  /\ proConnError' = "none"
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proRunnerStatus, proSseOpen, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* Upstream runner legitimately advances its own status
ProRunnerAdvance(nextStatus) ==
  /\ mode = "l07_pro_session"
  /\ (proRunnerStatus = "connecting" /\ nextStatus = "running")
       \/ (proRunnerStatus = "running" /\ nextStatus \in {"succeeded", "failed", "cancelled"})
  /\ proRunnerStatus' = nextStatus
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proSseOpen, proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* openmaic-ui-source.mjs:117-118: EventSource transitions to CLOSED -> checks
\* terminal = status \in {"succeeded", "failed", "cancelled"}; only sets connection
\* error when !terminal, and NEVER mutates runner status.
ProSseClosed ==
  /\ mode = "l07_pro_session"
  /\ proSseOpen
  /\ proSseOpen' = FALSE
  /\ proWatchdogActive' = FALSE
  /\ LET terminal == proRunnerStatus \in {"succeeded", "failed", "cancelled"} IN
     IF ~terminal THEN
       /\ proConnError' = "closed"
       /\ UNCHANGED l07TerminalShowedStreamClose
     ELSE
       /\ UNCHANGED <<proConnError, l07TerminalShowedStreamClose>>
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07PermErrorLeftSseOpen, l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* User switches to another Pro session -> isCurrent() becomes FALSE
ProSwitchSession ==
  /\ mode = "l07_pro_session"
  /\ proIsCurrent
  /\ proIsCurrent' = FALSE
  /\ proSseOpen' = FALSE
  /\ proWatchdogActive' = FALSE
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proConnected, proRunnerStatus, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* ===========================================================================
\* PART 4: L11 PPTX Import Folder Capture & Durable Save Sequencing
\*         scripts/lib/openmaic-ui-source.mjs:147-191 + pptx-classroom.ts
\* ===========================================================================

\* openmaic-ui-source.mjs:164-167: triggerPptxImport captures currentFolderId
\* into pptxImportFolderRef.current at picker-open time.
PptxTriggerPicker ==
  /\ mode = "l11_pptx_import"
  /\ pptxPc = "idle"
  /\ pptxCapturedFolder' = pptxCurrentFolder
  /\ pptxPc' = "picking"
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* User switches UI folder while picker/parsing/saving is in progress
PptxSwitchFolder ==
  /\ mode = "l11_pptx_import"
  /\ pptxPc \in {"picking", "parsing", "saving"}
  /\ pptxCurrentFolder = "folderA"
  /\ pptxCurrentFolder' = "folderB"
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCapturedFolder, pptxPc, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

PptxSelectFile ==
  /\ mode = "l11_pptx_import"
  /\ pptxPc = "picking"
  /\ pptxPc' = "parsing"
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* openmaic-ui-source.mjs:186-190: parse succeeds (non-empty slides) -> saving=true,
\* awaits onImported(slides, file.name); or parse fails before saving=true -> invalidPptx.
PptxParseResult(ok) ==
  /\ mode = "l11_pptx_import"
  /\ ok \in {TRUE, FALSE}
  /\ pptxPc = "parsing"
  /\ pptxPc' = IF ok THEN "saving" ELSE "toast_parse_err"
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* pptx-classroom.ts:32-57 + openmaic-ui-source.mjs:159-163, 189-190:
\*   savePptxClassroom persists aggregate & awaits handleImportSuccess(id, pptxImportFolderRef.current).
\*   If save or durable media check fails (saving=true), catch reports savePptx (never success).
PptxOnImportedSettle(ok) ==
  /\ mode = "l11_pptx_import"
  /\ ok \in {TRUE, FALSE}
  /\ pptxPc = "saving"
  /\ IF ok THEN
       /\ pptxSavedFolder' = pptxCapturedFolder
       /\ l11WrongFolderSaved' = (l11WrongFolderSaved \/ (pptxCapturedFolder # "folderA"))
       /\ pptxOnImportedDone' = TRUE
       /\ pptxPc' = "on_imported_done"
     ELSE
       /\ pptxPc' = "toast_save_err"
       /\ UNCHANGED <<pptxSavedFolder, pptxOnImportedDone, l11WrongFolderSaved>>
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11SuccessBeforeOnImported, l11SaveErrorMisclassified
     >>

\* openmaic-ui-source.mjs:189: toast.success emitted ONLY after await onImported completes
PptxEmitSuccess ==
  /\ mode = "l11_pptx_import"
  /\ pptxPc = "on_imported_done"
  /\ l11SuccessBeforeOnImported' = (l11SuccessBeforeOnImported \/ ~pptxOnImportedDone)
  /\ pptxPc' = "toast_success"
  /\ UNCHANGED <<
       mode,
       svcStopped, svcOpenPc, svcDisposePc, svcInstance, svcDescriptor,
       svcDbState, svcGwState, svcWorkerState, svcNextGroupAlive, svcHealthy,
       cliAttempt, cliServiceGen, cliLoaded, cliError, cliOpenReq,
       cliMonFailures, cliMonActive, cliStaleMonPending, cliIframeOnLoad,
       cliPeerVerified, cliBridgePending, cliBridgeDisposed,
       proIsCurrent, proConnected, proRunnerStatus, proSseOpen,
       proWatchdogActive, proConnError, proMetaPending,
       pptxCurrentFolder, pptxCapturedFolder, pptxSavedFolder, pptxOnImportedDone,
       l03StatusMutatedService, l03OverlapOldInstance, l03PublishedAfterDispose, l03LeakedOnDispose,
       l04LoadedWithoutHandshake, l04MonitorRestartedService, l04StaleEffectPublished,
       l07FabricatedRunnerFailed, l07TerminalShowedStreamClose, l07PermErrorLeftSseOpen,
       l07StaleOrConnectedCorrupted,
       l11WrongFolderSaved, l11SaveErrorMisclassified
     >>

Done ==
  /\ CASE mode = "l03_service" ->
            svcOpenPc \in {"idle", "done_ok", "done_err"}
            /\ svcDisposePc \in {"idle", "disposed"}
       [] mode = "l04_client_bridge" ->
            (\A a \in Attempts : cliOpenReq[a] # "pending")
            /\ ~cliStaleMonPending /\ ~cliBridgePending
       [] mode = "l07_pro_session" ->
            ~proMetaPending /\ ~proSseOpen
       [] mode = "l11_pptx_import" ->
            pptxPc \in {"idle", "toast_success", "toast_parse_err", "toast_save_err"}
  /\ UNCHANGED vars

Next ==
  \/ SvcStatusReadOnly
  \/ SvcBecomeUnhealthy
  \/ SvcOpenStart
  \/ SvcOpenAfterStatusCheck
  \/ SvcOpenDrainAndStartDb
  \/ SvcOpenAfterDbStartGw
  \/ SvcOpenAfterGwForkWorker
  \/ SvcReadinessResolve
  \/ SvcOpenPublishDescriptor
  \/ SvcReadinessFail
  \/ SvcOpenFinishErrDrain
  \/ SvcWorkerExit
  \/ SvcWorkerClose
  \/ SvcDbClose
  \/ SvcDisposeStart
  \/ SvcDisposeFinish
  \/ \E a \in Attempts, ok \in {TRUE, FALSE} : CliOpenSettle(a, ok)
  \/ CliIframeOnLoad
  \/ CliForeignMessage
  \/ CliVerifiedHandshake
  \/ \E r \in {TRUE, FALSE} : CliMonitorTick(r)
  \/ CliStaleMonitorReturn
  \/ CliBridgeStart
  \/ CliBridgeReply
  \/ CliUserRetry
  \/ \E p \in {TRUE, FALSE} : ProMetadataFail(p)
  \/ ProSseCaughtUp
  \/ \E s \in RunnerStatuses : ProRunnerAdvance(s)
  \/ ProSseClosed
  \/ ProSwitchSession
  \/ PptxTriggerPicker
  \/ PptxSwitchFolder
  \/ PptxSelectFile
  \/ \E ok \in {TRUE, FALSE} : PptxParseResult(ok)
  \/ \E ok \in {TRUE, FALSE} : PptxOnImportedSettle(ok)
  \/ PptxEmitSuccess
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ svcStopped \in BOOLEAN
  /\ svcOpenPc \in SvcOpenPcs
  /\ svcDisposePc \in SvcDisposePcs
  /\ svcInstance \in 0..2
  /\ svcDescriptor \in 0..2
  /\ svcDbState \in SvcDbStates
  /\ svcGwState \in SvcGwStates
  /\ svcWorkerState \in SvcWorkerStates
  /\ svcNextGroupAlive \in BOOLEAN
  /\ svcHealthy \in BOOLEAN
  /\ cliAttempt \in Attempts
  /\ cliServiceGen \in 0..2
  /\ cliLoaded \in BOOLEAN
  /\ cliError \in BOOLEAN
  /\ \A a \in Attempts : cliOpenReq[a] \in OpenReqStates
  /\ cliMonFailures \in 0..3
  /\ cliMonActive \in BOOLEAN
  /\ cliStaleMonPending \in BOOLEAN
  /\ cliIframeOnLoad \in BOOLEAN
  /\ cliPeerVerified \in BOOLEAN
  /\ cliBridgePending \in BOOLEAN
  /\ cliBridgeDisposed \in BOOLEAN
  /\ proIsCurrent \in BOOLEAN
  /\ proConnected \in BOOLEAN
  /\ proRunnerStatus \in RunnerStatuses
  /\ proSseOpen \in BOOLEAN
  /\ proWatchdogActive \in BOOLEAN
  /\ proConnError \in ConnErrors
  /\ proMetaPending \in BOOLEAN
  /\ pptxCurrentFolder \in Folders
  /\ pptxCapturedFolder \in OptFolders
  /\ pptxPc \in PptxPcs
  /\ pptxSavedFolder \in OptFolders
  /\ pptxOnImportedDone \in BOOLEAN
  /\ l03StatusMutatedService \in BOOLEAN
  /\ l03OverlapOldInstance \in BOOLEAN
  /\ l03PublishedAfterDispose \in BOOLEAN
  /\ l03LeakedOnDispose \in BOOLEAN
  /\ l04LoadedWithoutHandshake \in BOOLEAN
  /\ l04MonitorRestartedService \in BOOLEAN
  /\ l04StaleEffectPublished \in BOOLEAN
  /\ l07FabricatedRunnerFailed \in BOOLEAN
  /\ l07TerminalShowedStreamClose \in BOOLEAN
  /\ l07PermErrorLeftSseOpen \in BOOLEAN
  /\ l07StaleOrConnectedCorrupted \in BOOLEAN
  /\ l11WrongFolderSaved \in BOOLEAN
  /\ l11SuccessBeforeOnImported \in BOOLEAN
  /\ l11SaveErrorMisclassified \in BOOLEAN

\* Property 1 (L03): status() is strictly read-only.
StatusIsReadOnly ==
  ~l03StatusMutatedService

\* Property 2 (L03): Explicit reopen awaits old worker/DB close before starting new instance.
ReopenAwaitsOldInstanceExit ==
  ~l03OverlapOldInstance

\* Property 3 (L03): dispose() drains DB, gateway, supervisor worker, and Next app group.
DisposeDrainsAllResources ==
  ~l03LeakedOnDispose

\* Property 4 (L03): dispose() prevents async open() from publishing a descriptor after stopped=TRUE.
DisposePreventsAsyncResurrection ==
  ~l03PublishedAfterDispose

\* Property 5 (L04): iframe onload or untrusted messages never mark loaded=TRUE without peer handshake.
LoadedRequiresVerifiedHandshake ==
  ~l04LoadedWithoutHandshake /\ (cliLoaded => cliPeerVerified)

\* Property 6 (L04): 3-strike health monitor never implicitly restarts the service.
HealthMonitorNeverRestartsService ==
  ~l04MonitorRestartedService

\* Property 7 (L04): Stale open-ui / monitor / bridge effects lose publish right after cleanup.
StaleEffectLosesPublishRight ==
  ~l04StaleEffectPublished

\* Property 8 (L07): SSE/metadata transport failures never fabricate runner status="failed".
TransportFailureNeverFabricatesRunnerFailed ==
  ~l07FabricatedRunnerFailed

\* Property 9 (L07): Terminated runner ignores SSE stream close without showing connection error.
TerminatedRunnerIgnoresStreamClose ==
  ~l07TerminalShowedStreamClose

\* Property 10 (L07): Permanent metadata errors (401/403/404) close SSE and clear watchdog.
PermanentMetadataErrorClosesSse ==
  ~l07PermErrorLeftSseOpen /\ ~l07StaleOrConnectedCorrupted
  /\ (proConnError = "perm" => (~proSseOpen /\ ~proWatchdogActive))

\* Property 11 (L11): PPTX import saves into the folder captured at picker-open time.
PptxImportUsesCapturedFolder ==
  ~l11WrongFolderSaved /\ (pptxSavedFolder # "none" => pptxSavedFolder = pptxCapturedFolder)

\* Property 12 (L11): PPTX import reports success only after await onImported completes.
PptxSuccessAwaitsOnImported ==
  ~l11SuccessBeforeOnImported /\ ~l11SaveErrorMisclassified
  /\ (pptxPc = "toast_success" => pptxOnImportedDone)

=============================================================================
