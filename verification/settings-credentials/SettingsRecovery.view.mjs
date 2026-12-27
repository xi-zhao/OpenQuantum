export const title = "OpenQuantum Settings Save Queue and Lost-Reply Recovery (B01)";

export const colors = {
  idle: "teal",
  active: "blue",
  pending: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.replayedWrite) return "Write auto-replayed during recovery";
  if (v.wroteWhilePending) return "Write sent while pending unresolved";
  if (v.confirmedWithoutReceipt) return "Add/update confirmed without receipt";
  if (v.confirmedWrongInstance) return "Confirmed against replacement connection instance";
  if (v.clearedPendingOnFail) return "Pending cleared on failed refresh";
  if (v.pc === "blocked_pending") return "Blocked on unresolved pending save";
  if (v.pc === "refreshing_err") return "Lost reply; readback refresh in progress";
  if (v.pc === "refreshing_ok") return "Receipt received; refreshing snapshot";
  if (v.pc === "sending") return `Sending ${v.curAction}`;
  if (v.pc === "done") return "Completed";
  return "Idle";
};

export const group = (v) => {
  if (
    v.replayedWrite ||
    v.wroteWhilePending ||
    v.confirmedWithoutReceipt ||
    v.confirmedWrongInstance ||
    v.clearedPendingOnFail
  ) {
    return "error";
  }
  if (v.pc === "blocked_pending" || v.pc === "refreshing_err") return "pending";
  if (v.pc === "idle" || v.pc === "done") return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "StartSave":
      return `SettingsSession starts ${to.curAction} (rev ${to.curReqRev}, inst ${to.curReqInst})`;
    case "BlockedWriteAttempt":
      return "subsequent write blocked by unresolved pending";
    case "SendApplyOnServer":
      return to.pendingHasReceipt
        ? `server applies write (rev ${to.srvRev}, inst ${to.srvConnInst}) and returns receipt`
        : `server applies write (rev ${to.srvRev}, inst ${to.srvConnInst}) but reply is lost`;
    case "SendRejectedOrDroppedBeforeServer":
      return "write rejected or dropped before server commit";
    case "RefreshSucceed":
      return to.lastConfirmed
        ? "readback snapshot succeeds -> pending cleared (confirmed=true)"
        : "readback snapshot succeeds -> pending cleared (confirmed=false, draft retained)";
    case "RefreshFail":
      return "readback snapshot fails -> pending preserved (writes blocked)";
    case "ExternalWriterReplace":
      return `concurrent writer replaces connection (rev ${to.srvRev}, inst ${to.srvConnInst})`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
