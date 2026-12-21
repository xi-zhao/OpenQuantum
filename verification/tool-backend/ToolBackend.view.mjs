export const title = "OpenQuantum Shared Tool Backend Shutdown and External MCP Sessions";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  const missedCleanup =
    v.backendClosePc === "closed_ok" &&
    (v.shutdownExtDropFailed || v.shutdownOrdCleanupFailed);
  if (missedCleanup) return "Closed cleanly despite cleanup error";
  if (v.leaseReleasedBeforeClose) return "Lease released before client closed";
  if (v.acquiredAfterAbortOrClose) {
    if (v.backendClosePc === "closed_err") return "Closed with error (after post-abort lease)";
    if (v.backendClosePc === "microtask_pending" && v.sessDropPc === "settled_err") {
      return "Drop failed before external.close() ran";
    }
    if (v.backendClosePc === "microtask_pending") return "Closing queued (drop still in closing set)";
    if (v.backendClosePc === "awaiting" && v.extClosePc === "ok") {
      return "external.close() missed failed drop";
    }
    if (v.backendClosePc === "awaiting") return "Deferred external.close() running";
    if (v.sessDropPc === "releasing_lease") return "Aborted session releasing lease";
    if (v.sessDropPc !== "none") return "Dropping aborted session";
    return "Lease acquired after close or abort";
  }
  if (v.backendClosePc === "closed_ok") return "Backend closed cleanly";
  if (v.backendClosePc === "closed_err") return "Backend closed with cleanup error";
  if (v.backendClosePc === "microtask_pending") {
    if (v.sessDropPc === "settled_err") return "Drop failed before external.close() ran (clean start)";
    return "Closing (abort sent, external.close() queued)";
  }
  if (v.backendClosePc === "awaiting") return "Closing (waiting on external and calls)";
  if (v.extPc === "ext_read_values" && v.extAborted) return "Aborted while reading credentials";
  if (v.extPc === "ext_read_values") return "External call reading credentials";
  if (v.extPc === "opening") return "External session opening";
  if (v.extPc === "in_call") return "External call running";
  if (v.sessInMap && !v.sessBusy) return "Persistent session idle";
  if (v.ordPc !== "idle" && v.ordPc !== "done") return "Ordinary call active";
  return "Idle";
};

export const group = (v) => {
  const missedCleanup =
    v.backendClosePc === "closed_ok" &&
    (v.shutdownExtDropFailed || v.shutdownOrdCleanupFailed);
  if (missedCleanup || v.leaseReleasedBeforeClose || v.acquiredAfterAbortOrClose) {
    return "error";
  }
  if (v.backendClosePc !== "open") return "closing";
  if (v.extPc === "idle" && v.ordPc === "idle" && !v.sessInMap) return "idle";
  return "active";
};

export const step = (action, from, to) => {
  switch (action) {
    case "OrdCallAdmit":
      return "ordinary tool call starts";
    case "OrdAuthorizeAndConnect":
      return to.ordPc === "connecting" ? "ordinary call authorized" : "ordinary call rejected before connect";
    case "OrdConnectSucceed":
      return "ordinary adapter connects";
    case "OrdConnectFail":
      return "ordinary adapter connect fails";
    case "OrdCallFinish":
      return "ordinary call finishes";
    case "OrdCloseClientOk":
      return "ordinary adapter closes cleanly";
    case "OrdCloseClientFail":
      return "ordinary adapter close fails";
    case "ExtCallAdmit":
      return "external tool call starts";
    case "ExtEnterReadValues":
      return to.extPc === "ext_read_values" ? "external call reads credentials" : "external call rejected early";
    case "ExtCallerAbort":
      return "caller aborts external call";
    case "ExtAfterReadValues":
      return to.extPc === "done"
        ? "external call sees closed adapter"
        : "external call creates session and invokes acquire()";
    case "SessAcquireOk":
      return to.sessOpeningPc === "connecting" ? "environment lease acquired" : "lease acquired on aborted session";
    case "SessAcquireFail":
      return "environment acquire fails";
    case "SessConnectOk":
      return "external MCP subprocess connects";
    case "SessConnectFail":
      return "external MCP connect fails";
    case "ExtAfterOpening":
      return to.extPc === "in_call" ? "external call executes tool" : "external call drops failed or aborted session";
    case "ExtCallSucceedPersistent":
      return "external call succeeds (session stays idle)";
    case "ExtCallFailOrAbort":
      return "external call fails or aborts";
    case "ExtCatchDropDone":
      return "external call finishes teardown";
    case "DropAwaitOpening":
      return "session drop finishes awaiting opening";
    case "DropCloseClientOk":
      return "external subprocess closes cleanly";
    case "DropCloseClientFail":
      return "external subprocess close fails";
    case "DropReleaseLease":
      return to.sessDropPc === "settled_err"
        ? "session drop releases lease with error and leaves closing set"
        : "session drop releases lease cleanly";
    case "PolicyRevoke":
      return "tool policy revoked or credentials rotated";
    case "ReconcileDropSession":
      return "reconcile drops external session";
    case "BackendCloseStart":
      return "backend.close() aborts calls and queues external.close()";
    case "BackendCloseRunExternal":
      return "deferred external.close() microtask runs";
    case "ExternalCloseFinish":
      return to.extClosePc === "err" ? "external.close() rejects with error" : "external.close() resolves cleanly";
    case "BackendCloseFinish":
      return to.backendClosePc === "closed_err"
        ? "backend.close() rejects with cleanup error"
        : "backend.close() resolves cleanly";
    case "Done":
      return "terminal closed state";
    default:
      return action;
  }
};
