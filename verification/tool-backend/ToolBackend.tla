-------------------------- MODULE ToolBackend -----------------------------
(*
 * Formal model of OpenQuantum's shared Tool Backend shutdown and persistent
 * external MCP session lifecycle (STATE_LIFECYCLES.md protocols C01 + C02).
 *
 * Covered source code (sync baseline 67bd1c26):
 *   - src/lib/tool-backend.mjs:78-152
 *       createToolBackend (call, reconcileExternal, close, calls drain Map,
 *       closePromise microtask scheduling and synchronous controller.abort())
 *   - runtime/chatgpt/external/client.mjs:126-267
 *       ExternalSessions (drop, reconcile, call, #call, close, sessions Map,
 *       closing Set, session.opening/closing/lease/close ordering)
 *
 * Bounds:
 *   - One external persistent call (`ext`) sharing one ExternalSessions instance
 *     with up to one session (`s`), plus one concurrent ordinary (non-external)
 *     call (`ord`), both sharing `limits.concurrentCalls = 2`.
 *   - Microtask deferral window (`deferTicks \in {0, 1}`): models the real V8
 *     FIFO microtask gap in `tool-backend.mjs:139-146` where `close()` aborts
 *     `calls` synchronously while scheduling `external.close()` two microtask
 *     hops later (`Promise.resolve().then(async () => Promise.resolve().then(...))`).
 *     At most one already-queued continuation (`ExtAfterReadValues`,
 *     `DropReleaseLease`, `SessAcquireOk/Fail`, or `OrdCloseClientOk/Fail`) may
 *     drain before `BackendCloseRunExternal` executes; a multi-await chain
 *     started inside `BackendCloseStart` cannot outrun it.
 *   - Nondeterministic caller abort, policy/credential revocation (reconcile),
 *     and adapter/session/lease cleanup failures.
 *
 * Every action corresponds to one indivisible synchronous block between awaits
 * (or one microtask step) in the real Node.js implementation.
 *)
EXTENDS Naturals

BackendClosePcs == {"open", "microtask_pending", "awaiting", "closed_ok", "closed_err"}
ExtClosePcs == {"open", "awaiting", "ok", "err"}
OrdPcs == {"idle", "auth", "connecting", "in_call", "closing", "done"}
OrdOutcomes == {"none", "pending", "ok", "err"}
ExtPcs == {"idle", "auth_backend", "ext_read_values", "opening", "in_call", "catching_drop", "done"}
ExtOutcomes == {"none", "pending", "ok"}
OpeningPcs == {"none", "acquiring", "connecting", "done", "failed"}
DropPcs == {"none", "await_opening", "closing_client", "releasing_lease", "settled_ok", "settled_err"}

VARIABLES
  \* src/lib/tool-backend.mjs:62-64, 136-149
  backendClosePc,    \* BackendClosePcs: closePromise lifecycle
  deferTicks,        \* 0..1: remaining pre-queued microtask turns before external.close() runs
  drainingOrd,       \* BOOLEAN: ordinary call snapshotted in draining = [...calls.values()]
  drainingExt,       \* BOOLEAN: external call snapshotted in draining = [...calls.values()]
  ordDrainOutcome,   \* OrdOutcomes: ordinary call drain promise outcome
  extDrainOutcome,   \* ExtOutcomes: external call drain promise outcome (always undefined on exit)

  \* Ordinary (non-external) call in tool-backend.mjs:78-133
  ordPc,             \* OrdPcs
  ordAborted,        \* BOOLEAN: controller.signal.aborted
  ordClientOpen,     \* BOOLEAN: connect() returned client and client.close() not yet finished

  \* External call in tool-backend.mjs:78-104 + runtime/chatgpt/external/client.mjs:176-247
  extPc,             \* ExtPcs
  extAborted,        \* BOOLEAN: combined AbortSignal aborted (from backend.close() or caller)
  extAbortListener,  \* BOOLEAN: signal.addEventListener("abort", abort, { once: true }) active

  \* ExternalSessions state in runtime/chatgpt/external/client.mjs:126-255
  extClosed,         \* BOOLEAN: this.closed (set when external.close() executes)
  extClosePc,        \* ExtClosePcs
  extCloseWatched,   \* BOOLEAN: external.close() captured session in active or this.closing
  sessInMap,         \* BOOLEAN: this.sessions.has(s)
  sessCtrlAborted,   \* BOOLEAN: session.controller.signal.aborted
  sessOpeningPc,     \* OpeningPcs: session.opening progress
  sessLeaseHeld,     \* BOOLEAN: session.lease acquired and not yet released
  sessClientOpen,    \* BOOLEAN: session.close / subprocess open and not yet closed
  sessDropPc,        \* DropPcs: session.closing progress
  sessDropErr,       \* BOOLEAN: session.close() or session.lease.release() threw
  sessInClosingSet,  \* BOOLEAN: this.closing.has(session.closing)
  sessBusy,          \* BOOLEAN: session.busy

  \* Environment events & ghost safety latches
  policyRevoked,                \* BOOLEAN: authorization revoked or credentials rotated
  acquiredAfterAbortOrClose,    \* Ghost: acquire() invoked after backend.close() or caller abort
  leaseReleasedBeforeClose,     \* Ghost: lease.release() invoked while opening or client still open
  shutdownExtDropFailed,        \* Ghost: an external session live/closing during shutdown failed cleanup
  shutdownOrdCleanupFailed      \* Ghost: an ordinary call snapshotted by shutdown failed client.close()

vars == <<
  backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
  ordPc, ordAborted, ordClientOpen,
  extPc, extAborted, extAbortListener,
  extClosed, extClosePc, extCloseWatched,
  sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
  sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
  policyRevoked,
  acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
  shutdownExtDropFailed, shutdownOrdCleanupFailed
>>

OrdInCalls == ordPc \in {"auth", "connecting", "in_call", "closing"}
ExtInCalls == extPc \in {"auth_backend", "ext_read_values", "opening", "in_call", "catching_drop"}
BackendClosing == backendClosePc # "open"
InMicrotaskWindow == backendClosePc = "microtask_pending"
SessionLiveOrClosing == sessInMap \/ sessInClosingSet

\* Actions that represent a single already-queued microtask continuation may run
\* once during `microtask_pending` (decrementing `deferTicks` from 1 to 0);
\* actions that require fresh I/O or multi-hop chains only run outside that window.
AllowPreQueuedMicrotask ==
  ~InMicrotaskWindow \/ deferTicks > 0

ConsumeDeferTick ==
  IF InMicrotaskWindow THEN deferTicks - 1 ELSE deferTicks

Init ==
  /\ backendClosePc = "open"
  /\ deferTicks = 0
  /\ drainingOrd = FALSE
  /\ drainingExt = FALSE
  /\ ordDrainOutcome = "none"
  /\ extDrainOutcome = "none"
  /\ ordPc = "idle"
  /\ ordAborted = FALSE
  /\ ordClientOpen = FALSE
  /\ extPc = "idle"
  /\ extAborted = FALSE
  /\ extAbortListener = FALSE
  /\ extClosed = FALSE
  /\ extClosePc = "open"
  /\ extCloseWatched = FALSE
  /\ sessInMap = FALSE
  /\ sessCtrlAborted = FALSE
  /\ sessOpeningPc = "none"
  /\ sessLeaseHeld = FALSE
  /\ sessClientOpen = FALSE
  /\ sessDropPc = "none"
  /\ sessDropErr = FALSE
  /\ sessInClosingSet = FALSE
  /\ sessBusy = FALSE
  /\ policyRevoked = FALSE
  /\ acquiredAfterAbortOrClose = FALSE
  /\ leaseReleasedBeforeClose = FALSE
  /\ shutdownExtDropFailed = FALSE
  /\ shutdownOrdCleanupFailed = FALSE

\* ---------------------------------------------------------------------------
\* 1. Ordinary (non-external) tool call (src/lib/tool-backend.mjs:78-133)
\* ---------------------------------------------------------------------------

OrdCallAdmit ==
  /\ ordPc = "idle"
  /\ ~BackendClosing
  /\ ordPc' = "auth"
  /\ ordDrainOutcome' = "pending"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, extDrainOutcome,
       ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

OrdAuthorizeAndConnect ==
  /\ ~InMicrotaskWindow
  /\ ordPc = "auth"
  /\ IF policyRevoked \/ ordAborted THEN
       /\ ordPc' = "done"
       /\ ordDrainOutcome' = "ok"
     ELSE
       /\ ordPc' = "connecting"
       /\ UNCHANGED ordDrainOutcome
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, extDrainOutcome,
       ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

OrdConnectSucceed ==
  /\ ~InMicrotaskWindow
  /\ ordPc = "connecting"
  /\ ordClientOpen' = TRUE
  /\ ordPc' = IF ordAborted THEN "closing" ELSE "in_call"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordAborted,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

OrdConnectFail ==
  /\ ~InMicrotaskWindow
  /\ ordPc = "connecting"
  /\ ordPc' = "done"
  /\ ordDrainOutcome' = "ok"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, extDrainOutcome,
       ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

OrdCallFinish ==
  /\ ~InMicrotaskWindow
  /\ ordPc = "in_call"
  /\ ordPc' = "closing"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

OrdCloseClientOk ==
  /\ AllowPreQueuedMicrotask
  /\ ordPc = "closing"
  /\ deferTicks' = ConsumeDeferTick
  /\ ordClientOpen' = FALSE
  /\ ordPc' = "done"
  /\ ordDrainOutcome' = "ok"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, extDrainOutcome,
       ordAborted,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

OrdCloseClientFail ==
  /\ AllowPreQueuedMicrotask
  /\ ordPc = "closing"
  /\ deferTicks' = ConsumeDeferTick
  /\ ordClientOpen' = FALSE
  /\ ordPc' = "done"
  /\ ordDrainOutcome' = "err"
  /\ shutdownOrdCleanupFailed' = (shutdownOrdCleanupFailed \/ drainingOrd)
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, extDrainOutcome,
       ordAborted,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed
     >>

\* ---------------------------------------------------------------------------
\* 2. External tool call (tool-backend.mjs:78-104 + external/client.mjs:176-247)
\* ---------------------------------------------------------------------------

ExtCallAdmit ==
  /\ extPc = "idle"
  /\ ~BackendClosing
  /\ extPc' = "auth_backend"
  /\ extDrainOutcome' = "pending"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Passes tool-backend.mjs:91-92 authorize + combined.throwIfAborted(),
\* enters ExternalSessions.#call:177-187 (this.closed check, validate,
\* authorize, then awaits readValues()).
ExtEnterReadValues ==
  /\ ~InMicrotaskWindow
  /\ extPc = "auth_backend"
  /\ IF policyRevoked \/ extAborted \/ extClosed THEN
       /\ extPc' = "done"
       /\ extDrainOutcome' = "ok"
     ELSE
       /\ extPc' = "ext_read_values"
       /\ UNCHANGED extDrainOutcome
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Caller aborts its own signal before backend.close() runs.
\* If the abort listener at client.mjs:201 is attached, drop(session) runs
\* synchronously inside the abort event dispatch.
ExtCallerAbort ==
  /\ ~InMicrotaskWindow
  /\ ExtInCalls
  /\ ~extAborted
  /\ extAborted' = TRUE
  /\ IF extAbortListener THEN
       /\ extAbortListener' = FALSE
       /\ IF sessDropPc = "none" THEN
            /\ sessInMap' = FALSE
            /\ sessCtrlAborted' = TRUE
            /\ sessDropPc' = "await_opening"
            /\ sessInClosingSet' = TRUE
          ELSE
            UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
     ELSE
       UNCHANGED <<extAbortListener, sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:189-214: synchronous block immediately after `await readValues()`.
\* Note: line 189 checks `if (this.closed)` but does NOT check `signal.aborted`.
\* Line 201 attaches `abort` listener (a no-op if signal is already aborted).
\* Line 205-206 invokes `acquire()` synchronously BEFORE line 213 aborts
\* `session.controller` when `signal.aborted` is true.
ExtAfterReadValues ==
  /\ AllowPreQueuedMicrotask
  /\ extPc = "ext_read_values"
  /\ deferTicks' = ConsumeDeferTick
  /\ IF extClosed THEN
       /\ extPc' = "done"
       /\ extDrainOutcome' = "ok"
       /\ UNCHANGED <<
            extAbortListener, sessInMap, sessCtrlAborted, sessOpeningPc,
            sessBusy, acquiredAfterAbortOrClose
          >>
     ELSE
       /\ sessInMap' = TRUE
       /\ sessBusy' = TRUE
       /\ extAbortListener' = ~extAborted
       /\ sessOpeningPc' = "acquiring"
       /\ sessCtrlAborted' = extAborted
       /\ acquiredAfterAbortOrClose' = (acquiredAfterAbortOrClose \/ extAborted \/ BackendClosing)
       /\ extPc' = "opening"
       /\ UNCHANGED extDrainOutcome
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted,
       extClosed, extClosePc, extCloseWatched,
       sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet,
       policyRevoked,
       leaseReleasedBeforeClose, shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:206-208: acquire() resolves and sets session.lease, then checks
\* session.controller.signal.throwIfAborted() before calling this.connect().
SessAcquireOk ==
  /\ AllowPreQueuedMicrotask
  /\ sessOpeningPc = "acquiring"
  /\ deferTicks' = ConsumeDeferTick
  /\ sessLeaseHeld' = TRUE
  /\ sessOpeningPc' = IF sessCtrlAborted THEN "failed" ELSE "connecting"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

SessAcquireFail ==
  /\ AllowPreQueuedMicrotask
  /\ sessOpeningPc = "acquiring"
  /\ deferTicks' = ConsumeDeferTick
  /\ sessOpeningPc' = "failed"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:208-211: connect() succeeds (assigning session.client/close) and
\* listTools matches contract.
SessConnectOk ==
  /\ ~InMicrotaskWindow
  /\ sessOpeningPc = "connecting"
  /\ ~sessCtrlAborted
  /\ sessClientOpen' = TRUE
  /\ sessOpeningPc' = "done"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessLeaseHeld,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* connect() fails (or aborts inside connectExternal, which cleans up its own
\* partial transport/client before rethrowing), or listTools fails after connect.
SessConnectFail ==
  /\ ~InMicrotaskWindow
  /\ sessOpeningPc = "connecting"
  /\ sessOpeningPc' = "failed"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:214-230: #call resumes after `await session.opening`.
\* On failure, abort, or revoked authorization, enters `catch { await this.drop(session) }`.
ExtAfterOpening ==
  /\ ~InMicrotaskWindow
  /\ extPc = "opening"
  /\ sessOpeningPc \in {"done", "failed"}
  /\ IF sessOpeningPc = "failed" \/ extAborted \/ sessCtrlAborted \/ policyRevoked THEN
       /\ extPc' = "catching_drop"
       /\ IF sessDropPc = "none" THEN
            /\ sessInMap' = FALSE
            /\ sessCtrlAborted' = TRUE
            /\ sessDropPc' = "await_opening"
            /\ sessInClosingSet' = TRUE
          ELSE
            UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
     ELSE
       /\ extPc' = "in_call"
       /\ UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:231-246: persistent call succeeds; session stays open & idle in sessions.
ExtCallSucceedPersistent ==
  /\ ~InMicrotaskWindow
  /\ extPc = "in_call"
  /\ ~extAborted
  /\ ~sessCtrlAborted
  /\ extPc' = "done"
  /\ extDrainOutcome' = "ok"
  /\ sessBusy' = FALSE
  /\ extAbortListener' = FALSE
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:231-245: callTool fails or aborts; catch calls await this.drop(session).
ExtCallFailOrAbort ==
  /\ ~InMicrotaskWindow
  /\ extPc = "in_call"
  /\ extPc' = "catching_drop"
  /\ IF sessDropPc = "none" THEN
       /\ sessInMap' = FALSE
       /\ sessCtrlAborted' = TRUE
       /\ sessDropPc' = "await_opening"
       /\ sessInClosingSet' = TRUE
     ELSE
       UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:245-246 + tool-backend.mjs:120-132: await this.drop(session) finishes;
\* finally clears session.busy, removes abort listener, deletes controller from calls,
\* and resolves drain with `undefined` (client is undefined for external calls).
ExtCatchDropDone ==
  /\ ~InMicrotaskWindow
  /\ extPc = "catching_drop"
  /\ sessDropPc \in {"settled_ok", "settled_err"}
  /\ extPc' = "done"
  /\ extDrainOutcome' = "ok"
  /\ sessBusy' = FALSE
  /\ extAbortListener' = FALSE
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* ---------------------------------------------------------------------------
\* 3. ExternalSessions.drop(session) (runtime/chatgpt/external/client.mjs:133-147)
\* ---------------------------------------------------------------------------

\* Line 139: await session.opening?.catch(() => {})
DropAwaitOpening ==
  /\ ~InMicrotaskWindow
  /\ sessDropPc = "await_opening"
  /\ sessOpeningPc \in {"none", "done", "failed"}
  /\ sessDropPc' = IF sessClientOpen THEN "closing_client" ELSE "releasing_lease"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Line 140: session.close() succeeds
DropCloseClientOk ==
  /\ ~InMicrotaskWindow
  /\ sessDropPc = "closing_client"
  /\ sessClientOpen' = FALSE
  /\ sessDropPc' = "releasing_lease"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld,
       sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Line 140: session.close() throws; finally still runs session.lease.release()
DropCloseClientFail ==
  /\ ~InMicrotaskWindow
  /\ sessDropPc = "closing_client"
  /\ sessClientOpen' = FALSE
  /\ sessDropErr' = TRUE
  /\ sessDropPc' = "releasing_lease"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld,
       sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Line 140 + 145: finally { await session.lease?.release() } settles, then
\* `.finally(() => this.closing.delete(session.closing))` removes it from `this.closing`.
\* If `sessDropPc` was already in `"releasing_lease"` when `backend.close()` was called,
\* its `.finally` continuation can run on microtask 1 before deferred `external.close()`
\* runs on microtask 2.
DropReleaseLease(releaseFailed) ==
  /\ AllowPreQueuedMicrotask
  /\ sessDropPc = "releasing_lease"
  /\ releaseFailed \in (IF sessLeaseHeld THEN {FALSE, TRUE} ELSE {FALSE})
  /\ deferTicks' = ConsumeDeferTick
  /\ leaseReleasedBeforeClose' =
       (leaseReleasedBeforeClose \/ (sessLeaseHeld /\ (sessOpeningPc \in {"acquiring", "connecting"} \/ sessClientOpen)))
  /\ sessLeaseHeld' = FALSE
  /\ sessInClosingSet' = FALSE
  /\ LET failed == sessDropErr \/ releaseFailed IN
     /\ sessDropErr' = failed
     /\ sessDropPc' = IF failed THEN "settled_err" ELSE "settled_ok"
     /\ shutdownExtDropFailed' = (shutdownExtDropFailed \/ (failed /\ BackendClosing))
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessClientOpen, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, shutdownOrdCleanupFailed
     >>

\* ---------------------------------------------------------------------------
\* 4. Policy / credential change & ExternalSessions.reconcile() (client.mjs:148-156)
\* ---------------------------------------------------------------------------

PolicyRevoke ==
  /\ ~InMicrotaskWindow
  /\ ~policyRevoked
  /\ policyRevoked' = TRUE
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

ReconcileDropSession ==
  /\ ~InMicrotaskWindow
  /\ sessInMap
  /\ (policyRevoked \/ ~sessBusy)
  /\ sessDropPc = "none"
  /\ sessInMap' = FALSE
  /\ sessCtrlAborted' = TRUE
  /\ sessDropPc' = "await_opening"
  /\ sessInClosingSet' = TRUE
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* ---------------------------------------------------------------------------
\* 5. Shared backend shutdown (tool-backend.mjs:136-149 + client.mjs:248-255)
\* ---------------------------------------------------------------------------

\* tool-backend.mjs:136-148 synchronous body of backend.close():
\*   1. Snapshots draining = [...calls.values()]
\*   2. Queues external.close() inside Promise.resolve().then(...) (2 microtasks away)
\*   3. Synchronously calls controller.abort() for every entry in calls,
\*      which synchronously fires any attached external abort listener -> drop(session)!
BackendCloseStart ==
  /\ backendClosePc = "open"
  /\ backendClosePc' = "microtask_pending"
  /\ deferTicks' = 1
  /\ drainingOrd' = OrdInCalls
  /\ drainingExt' = ExtInCalls
  /\ ordAborted' = (ordAborted \/ OrdInCalls)
  /\ extAborted' = (extAborted \/ ExtInCalls)
  /\ IF ExtInCalls /\ extAbortListener THEN
       /\ extAbortListener' = FALSE
       /\ IF sessDropPc = "none" THEN
            /\ sessInMap' = FALSE
            /\ sessCtrlAborted' = TRUE
            /\ sessDropPc' = "await_opening"
            /\ sessInClosingSet' = TRUE
          ELSE
            UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
     ELSE
       UNCHANGED <<extAbortListener, sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
  /\ UNCHANGED <<
       ordDrainOutcome, extDrainOutcome,
       ordPc, ordClientOpen,
       extPc,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* tool-backend.mjs:142 + client.mjs:248-255: deferred microtask executes
\* external.close(), sets this.closed = true, drops any remaining active
\* session in this.sessions, and snapshots [...active, ...this.closing].
BackendCloseRunExternal ==
  /\ backendClosePc = "microtask_pending"
  /\ backendClosePc' = "awaiting"
  /\ deferTicks' = 0
  /\ extClosed' = TRUE
  /\ extClosePc' = "awaiting"
  /\ extCloseWatched' = SessionLiveOrClosing
  /\ IF sessInMap /\ sessDropPc = "none" THEN
       /\ sessInMap' = FALSE
       /\ sessCtrlAborted' = TRUE
       /\ sessDropPc' = "await_opening"
       /\ sessInClosingSet' = TRUE
     ELSE
       UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
  /\ UNCHANGED <<
       drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:252-254: external.close() settles after Promise.allSettled([...active, ...this.closing]).
ExternalCloseFinish ==
  /\ extClosePc = "awaiting"
  /\ (~extCloseWatched \/ sessDropPc \in {"settled_ok", "settled_err"})
  /\ extClosePc' = IF extCloseWatched /\ sessDropPc = "settled_err" THEN "err" ELSE "ok"
  /\ UNCHANGED <<
       backendClosePc, deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* tool-backend.mjs:143-146: backend.close() settles after Promise.all([externalCleanup, ...draining]).
BackendCloseFinish ==
  /\ backendClosePc = "awaiting"
  /\ extClosePc \in {"ok", "err"}
  /\ (~drainingOrd \/ ordDrainOutcome \in {"ok", "err"})
  /\ (~drainingExt \/ extDrainOutcome = "ok")
  /\ LET hasErr == (extClosePc = "err") \/ (drainingOrd /\ ordDrainOutcome = "err") IN
     backendClosePc' = IF hasErr THEN "closed_err" ELSE "closed_ok"
  /\ UNCHANGED <<
       deferTicks, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

Done ==
  /\ backendClosePc \in {"closed_ok", "closed_err"}
  /\ ~OrdInCalls
  /\ ~ExtInCalls
  /\ ~SessionLiveOrClosing
  /\ UNCHANGED vars

Next ==
  \/ OrdCallAdmit
  \/ OrdAuthorizeAndConnect
  \/ OrdConnectSucceed
  \/ OrdConnectFail
  \/ OrdCallFinish
  \/ OrdCloseClientOk
  \/ OrdCloseClientFail
  \/ ExtCallAdmit
  \/ ExtEnterReadValues
  \/ ExtCallerAbort
  \/ ExtAfterReadValues
  \/ SessAcquireOk
  \/ SessAcquireFail
  \/ SessConnectOk
  \/ SessConnectFail
  \/ ExtAfterOpening
  \/ ExtCallSucceedPersistent
  \/ ExtCallFailOrAbort
  \/ ExtCatchDropDone
  \/ DropAwaitOpening
  \/ DropCloseClientOk
  \/ DropCloseClientFail
  \/ \E rf \in BOOLEAN : DropReleaseLease(rf)
  \/ PolicyRevoke
  \/ ReconcileDropSession
  \/ BackendCloseStart
  \/ BackendCloseRunExternal
  \/ ExternalCloseFinish
  \/ BackendCloseFinish
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ backendClosePc \in BackendClosePcs
  /\ deferTicks \in {0, 1}
  /\ drainingOrd \in BOOLEAN
  /\ drainingExt \in BOOLEAN
  /\ ordDrainOutcome \in OrdOutcomes
  /\ extDrainOutcome \in ExtOutcomes
  /\ ordPc \in OrdPcs
  /\ ordAborted \in BOOLEAN
  /\ ordClientOpen \in BOOLEAN
  /\ extPc \in ExtPcs
  /\ extAborted \in BOOLEAN
  /\ extAbortListener \in BOOLEAN
  /\ extClosed \in BOOLEAN
  /\ extClosePc \in ExtClosePcs
  /\ extCloseWatched \in BOOLEAN
  /\ sessInMap \in BOOLEAN
  /\ sessCtrlAborted \in BOOLEAN
  /\ sessOpeningPc \in OpeningPcs
  /\ sessLeaseHeld \in BOOLEAN
  /\ sessClientOpen \in BOOLEAN
  /\ sessDropPc \in DropPcs
  /\ sessDropErr \in BOOLEAN
  /\ sessInClosingSet \in BOOLEAN
  /\ sessBusy \in BOOLEAN
  /\ policyRevoked \in BOOLEAN
  /\ acquiredAfterAbortOrClose \in BOOLEAN
  /\ leaseReleasedBeforeClose \in BOOLEAN
  /\ shutdownExtDropFailed \in BOOLEAN
  /\ shutdownOrdCleanupFailed \in BOOLEAN

\* Property 1: Once backend.close() starts or the caller's signal aborts,
\* ExternalSessions.#call must never invoke acquire() to take a new lease.
NoLeaseAcquiredAfterCloseOrAbort ==
  ~acquiredAfterAbortOrClose

\* Property 2: If an external session (or ordinary adapter) fails cleanup while
\* backend.close() is shutting down, backend.close() must reject instead of
\* silently resolving cleanly.
ShutdownReportsAllCleanupFailures ==
  backendClosePc = "closed_ok" =>
    /\ ~shutdownExtDropFailed
    /\ ~shutdownOrdCleanupFailed

\* Property 3: session.lease.release() never executes while session.opening is
\* still in flight or while session.close() has not finished closing the client.
LeaseNeverReleasedBeforeClientClose ==
  ~leaseReleasedBeforeClose

\* Property 4: Once backend.close() settles (ok or error), no calls, sessions,
\* open clients, or environment leases remain leaked.
ClosedBackendDrainsAllResources ==
  backendClosePc \in {"closed_ok", "closed_err"} =>
    /\ extClosed
    /\ ~OrdInCalls
    /\ ~ExtInCalls
    /\ ~ordClientOpen
    /\ ~sessInMap
    /\ ~sessInClosingSet
    /\ ~sessClientOpen
    /\ ~sessLeaseHeld

=============================================================================
