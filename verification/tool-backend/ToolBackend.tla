-------------------------- MODULE ToolBackend -----------------------------
(*
 * Formal model of OpenQuantum's shared Tool Backend shutdown and persistent
 * external MCP session lifecycle (STATE_LIFECYCLES.md protocols C01 + C02).
 *
 * Covered source code (sync commit recorded in verify-tool-backend):
 *   - src/lib/tool-backend.mjs:78-159
 *       createToolBackend (call, reconcileExternal, close, calls drain Map,
 *       synchronous external.close() inside try/catch before controller.abort())
 *   - runtime/chatgpt/external/client.mjs:117-269
 *       ExternalSessions (drop, reconcile, call, #call with post-readValues
 *       this.closed and signal.throwIfAborted() guards, close, sessions Map,
 *       closing Set, session.opening/closing/lease/close ordering)
 *
 * Bounds:
 *   - One external persistent call (`ext`) sharing one ExternalSessions instance
 *     with up to one session (`s`), plus one concurrent ordinary (non-external)
 *     call (`ord`), both sharing `limits.concurrentCalls = 2`.
 *   - Nondeterministic caller abort, policy/credential revocation (reconcile),
 *     and adapter/session/lease cleanup failures.
 *
 * Every action corresponds to one indivisible synchronous block between awaits
 * in the real Node.js implementation.
 *)
EXTENDS Naturals

BackendClosePcs == {"open", "awaiting", "closed_ok", "closed_err"}
ExtClosePcs == {"open", "awaiting", "ok", "err"}
OrdPcs == {"idle", "auth", "connecting", "in_call", "closing", "done"}
OrdOutcomes == {"none", "pending", "ok", "err"}
ExtPcs == {"idle", "auth_backend", "ext_read_values", "opening", "in_call", "catching_drop", "done"}
ExtOutcomes == {"none", "pending", "ok"}
OpeningPcs == {"none", "acquiring", "connecting", "done", "failed"}
DropPcs == {"none", "await_opening", "closing_client", "releasing_lease", "settled_ok", "settled_err"}

VARIABLES
  \* src/lib/tool-backend.mjs:62-64, 137-158
  backendClosePc,    \* BackendClosePcs: closePromise lifecycle
  drainingOrd,       \* BOOLEAN: ordinary call snapshotted in draining = [...calls.values()]
  drainingExt,       \* BOOLEAN: external call snapshotted in draining = [...calls.values()]
  ordDrainOutcome,   \* OrdOutcomes: ordinary call drain promise outcome
  extDrainOutcome,   \* ExtOutcomes: external call drain promise outcome (always undefined on exit)

  \* Ordinary (non-external) call in tool-backend.mjs:78-135
  ordPc,             \* OrdPcs
  ordAborted,        \* BOOLEAN: controller.signal.aborted
  ordClientOpen,     \* BOOLEAN: connect() returned client and client.close() not yet finished

  \* External call in tool-backend.mjs:78-104 + runtime/chatgpt/external/client.mjs:173-247
  extPc,             \* ExtPcs
  extAborted,        \* BOOLEAN: combined AbortSignal aborted (from backend.close() or caller)
  extAbortListener,  \* BOOLEAN: signal.addEventListener("abort", abort, { once: true }) active

  \* ExternalSessions state in runtime/chatgpt/external/client.mjs:117-256
  extClosed,         \* BOOLEAN: this.closed (set synchronously when external.close() executes)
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
  backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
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
SessionLiveOrClosing == sessInMap \/ sessInClosingSet

Init ==
  /\ backendClosePc = "open"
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
\* 1. Ordinary (non-external) tool call (src/lib/tool-backend.mjs:78-135)
\* ---------------------------------------------------------------------------

OrdCallAdmit ==
  /\ ordPc = "idle"
  /\ ~BackendClosing
  /\ ordPc' = "auth"
  /\ ordDrainOutcome' = "pending"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, extDrainOutcome,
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
  /\ ordPc = "auth"
  /\ IF policyRevoked \/ ordAborted THEN
       /\ ordPc' = "done"
       /\ ordDrainOutcome' = "ok"
     ELSE
       /\ ordPc' = "connecting"
       /\ UNCHANGED ordDrainOutcome
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, extDrainOutcome,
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
  /\ ordPc = "connecting"
  /\ ordClientOpen' = TRUE
  /\ ordPc' = IF ordAborted THEN "closing" ELSE "in_call"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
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
  /\ ordPc = "connecting"
  /\ ordPc' = "done"
  /\ ordDrainOutcome' = "ok"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, extDrainOutcome,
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
  /\ ordPc = "in_call"
  /\ ordPc' = "closing"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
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
  /\ ordPc = "closing"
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
  /\ ordPc = "closing"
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
\* 2. External tool call (tool-backend.mjs:78-104 + external/client.mjs:173-247)
\* ---------------------------------------------------------------------------

ExtCallAdmit ==
  /\ extPc = "idle"
  /\ ~BackendClosing
  /\ extPc' = "auth_backend"
  /\ extDrainOutcome' = "pending"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome,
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
\* enters ExternalSessions.#call:173-182 (this.closed check, validate,
\* authorize, then awaits readValues()).
ExtEnterReadValues ==
  /\ extPc = "auth_backend"
  /\ IF policyRevoked \/ extAborted \/ extClosed THEN
       /\ extPc' = "done"
       /\ extDrainOutcome' = "ok"
     ELSE
       /\ extPc' = "ext_read_values"
       /\ UNCHANGED extDrainOutcome
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome,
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
\* If the abort listener at client.mjs:199 is attached, drop(session) runs
\* synchronously inside the abort event dispatch.
ExtCallerAbort ==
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
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:183-212: synchronous block immediately after `await readValues()`.
\* Checks both `this.closed` and `signal?.throwIfAborted()` before allocating a
\* session or invoking `acquire()`.
ExtAfterReadValues ==
  /\ extPc = "ext_read_values"
  /\ IF extClosed \/ extAborted THEN
       /\ extPc' = "done"
       /\ extDrainOutcome' = "ok"
       /\ UNCHANGED <<
            extAbortListener, sessInMap, sessCtrlAborted, sessOpeningPc,
            sessBusy, acquiredAfterAbortOrClose
          >>
     ELSE
       /\ sessInMap' = TRUE
       /\ sessBusy' = TRUE
       /\ extAbortListener' = TRUE
       /\ sessOpeningPc' = "acquiring"
       /\ sessCtrlAborted' = FALSE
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

\* client.mjs:208-210: acquire() resolves and sets session.lease, then checks
\* session.controller.signal.throwIfAborted() before calling this.connect().
SessAcquireOk ==
  /\ sessOpeningPc = "acquiring"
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
  /\ sessOpeningPc = "acquiring"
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

\* client.mjs:210-213: connect() succeeds (assigning session.client/close) and
\* listTools matches contract.
SessConnectOk ==
  /\ sessOpeningPc = "connecting"
  /\ ~sessCtrlAborted
  /\ sessClientOpen' = TRUE
  /\ sessOpeningPc' = "done"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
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
  /\ sessOpeningPc = "connecting"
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

\* client.mjs:216-232: #call resumes after `await session.opening`.
\* On failure, abort, or revoked authorization, enters `catch { await this.drop(session) }`.
ExtAfterOpening ==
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
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:233-248: persistent call succeeds; session stays open & idle in sessions.
ExtCallSucceedPersistent ==
  /\ extPc = "in_call"
  /\ ~extAborted
  /\ ~sessCtrlAborted
  /\ extPc' = "done"
  /\ extDrainOutcome' = "ok"
  /\ sessBusy' = FALSE
  /\ extAbortListener' = FALSE
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:233-247: callTool fails or aborts; catch calls await this.drop(session).
ExtCallFailOrAbort ==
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
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* client.mjs:247-248 + tool-backend.mjs:120-132: await this.drop(session) finishes;
\* finally clears session.busy, removes abort listener, deletes controller from calls,
\* and resolves drain with `undefined` (client is undefined for external calls).
ExtCatchDropDone ==
  /\ extPc = "catching_drop"
  /\ sessDropPc \in {"settled_ok", "settled_err"}
  /\ extPc' = "done"
  /\ extDrainOutcome' = "ok"
  /\ sessBusy' = FALSE
  /\ extAbortListener' = FALSE
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome,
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
\* 3. ExternalSessions.drop(session) (runtime/chatgpt/external/client.mjs:124-140)
\* ---------------------------------------------------------------------------

\* Line 131: await session.opening?.catch(() => {})
DropAwaitOpening ==
  /\ sessDropPc = "await_opening"
  /\ sessOpeningPc \in {"none", "done", "failed"}
  /\ sessDropPc' = IF sessClientOpen THEN "closing_client" ELSE "releasing_lease"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Line 132: session.close() succeeds
DropCloseClientOk ==
  /\ sessDropPc = "closing_client"
  /\ sessClientOpen' = FALSE
  /\ sessDropPc' = "releasing_lease"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld,
       sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Line 132: session.close() throws; finally still runs session.lease.release()
DropCloseClientFail ==
  /\ sessDropPc = "closing_client"
  /\ sessClientOpen' = FALSE
  /\ sessDropErr' = TRUE
  /\ sessDropPc' = "releasing_lease"
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld,
       sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* Line 132 + 137: finally { await session.lease?.release() } settles, then
\* `.finally(() => this.closing.delete(session.closing))` removes it from `this.closing`.
DropReleaseLease(releaseFailed) ==
  /\ sessDropPc = "releasing_lease"
  /\ releaseFailed \in (IF sessLeaseHeld THEN {FALSE, TRUE} ELSE {FALSE})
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
\* 4. Policy / credential change & ExternalSessions.reconcile() (client.mjs:141-150)
\* ---------------------------------------------------------------------------

PolicyRevoke ==
  /\ ~policyRevoked
  /\ policyRevoked' = TRUE
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extClosePc, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

ReconcileDropSession ==
  /\ sessInMap
  /\ (policyRevoked \/ ~sessBusy)
  /\ sessDropPc = "none"
  /\ sessInMap' = FALSE
  /\ sessCtrlAborted' = TRUE
  /\ sessDropPc' = "await_opening"
  /\ sessInClosingSet' = TRUE
  /\ UNCHANGED <<
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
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
\* 5. Shared backend shutdown (tool-backend.mjs:137-158 + client.mjs:248-256)
\* ---------------------------------------------------------------------------

\* tool-backend.mjs:137-158 synchronous body of backend.close():
\*   1. Snapshots draining = [...calls.values()]
\*   2. Invokes external.close() synchronously inside try/catch, which sets
\*      external.closed = true, drops any active session, and snapshots
\*      [...active, ...this.closing] before any microtask can delete from closing
\*   3. Synchronously calls controller.abort() for every entry in calls
BackendCloseStart ==
  /\ backendClosePc = "open"
  /\ backendClosePc' = "awaiting"
  /\ drainingOrd' = OrdInCalls
  /\ drainingExt' = ExtInCalls
  /\ ordAborted' = (ordAborted \/ OrdInCalls)
  /\ extAborted' = (extAborted \/ ExtInCalls)
  /\ extClosed' = TRUE
  /\ extClosePc' = "awaiting"
  /\ extCloseWatched' = SessionLiveOrClosing
  /\ extAbortListener' = IF ExtInCalls THEN FALSE ELSE extAbortListener
  /\ IF sessInMap /\ sessDropPc = "none" THEN
       /\ sessInMap' = FALSE
       /\ sessCtrlAborted' = TRUE
       /\ sessDropPc' = "await_opening"
       /\ sessInClosingSet' = TRUE
     ELSE
       UNCHANGED <<sessInMap, sessCtrlAborted, sessDropPc, sessInClosingSet>>
  /\ UNCHANGED <<
       ordDrainOutcome, extDrainOutcome,
       ordPc, ordClientOpen,
       extPc,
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
       backendClosePc, drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
       ordPc, ordAborted, ordClientOpen,
       extPc, extAborted, extAbortListener,
       extClosed, extCloseWatched,
       sessInMap, sessCtrlAborted, sessOpeningPc, sessLeaseHeld, sessClientOpen,
       sessDropPc, sessDropErr, sessInClosingSet, sessBusy,
       policyRevoked,
       acquiredAfterAbortOrClose, leaseReleasedBeforeClose,
       shutdownExtDropFailed, shutdownOrdCleanupFailed
     >>

\* tool-backend.mjs:150-154: backend.close() settles after Promise.all([externalCleanup, ...draining]).
BackendCloseFinish ==
  /\ backendClosePc = "awaiting"
  /\ extClosePc \in {"ok", "err"}
  /\ (~drainingOrd \/ ordDrainOutcome \in {"ok", "err"})
  /\ (~drainingExt \/ extDrainOutcome = "ok")
  /\ LET hasErr == (extClosePc = "err") \/ (drainingOrd /\ ordDrainOutcome = "err") IN
     backendClosePc' = IF hasErr THEN "closed_err" ELSE "closed_ok"
  /\ UNCHANGED <<
       drainingOrd, drainingExt, ordDrainOutcome, extDrainOutcome,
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
  \/ ExternalCloseFinish
  \/ BackendCloseFinish
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ backendClosePc \in BackendClosePcs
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
