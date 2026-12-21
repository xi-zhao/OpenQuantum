export const title = "OpenQuantum Single-Use Credential Permits Across Channel, Bridge, and Window (B05)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.permitWrites > 1) return "Single-use nonce replayed";
  if (v.writeAfterExpiry) return "Credential written after permit expired";
  if (v.writeAfterClose) return `Credential written after close (${v.permitKind})`;
  if (v.crossInstanceTokenWrite) return "Token written to replaced connection instance";
  if (v.permitClosed) return `Closed (${v.permitKind}, writes=${v.permitWrites})`;
  if (v.permitExpired) return `Expired (${v.permitKind}, writes=${v.permitWrites})`;
  if (v.permitWrites === 1) return `Saved once (${v.permitKind})`;
  return `Active permit (${v.permitKind}, inst=${v.connInst})`;
};

export const group = (v) => {
  if (v.permitWrites > 1 || v.writeAfterExpiry || v.writeAfterClose || v.crossInstanceTokenWrite) {
    return "error";
  }
  if (v.permitClosed || v.permitExpired) return "closing";
  if (v.permitWrites === 1) return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "PermitExpire":
      return "credential permit expires";
    case "PermitClose":
      return "window.close() / channel.close() closes credential requests";
    case "ConnectionReplaceInstance":
      return "connection.update replaces destination (instance 1 -> 2)";
    case "SubmitStart":
      return to.permitKind === "window"
        ? "window /credential peeks permit before withLock"
        : `${to.permitKind} consumes permit synchronously before async work`;
    case "SubmitEnterWriteLock":
      return to.permitKind === "channel"
        ? "channel finishes compactDecrypt, checks isClosed(), enters writeCredentialField"
        : "bridge finishes body stream, checks isClosed(), enters writeCredentialField";
    case "SubmitAcquireLockRead":
      return `${to.permitKind} acquires withLock, checks permit validity, awaits store/settings read`;
    case "SubmitWriteUnderLock":
      return to.writeAfterClose
        ? `${to.permitKind} writes credential inside withLock AFTER close()`
        : `${to.permitKind} re-checks permit inside withLock and commits or rejects`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
