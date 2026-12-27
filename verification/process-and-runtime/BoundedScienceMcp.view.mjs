export const title = "OpenQuantum Bounded Scientific MCP Concurrency and Disconnect Abort (C04)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

const isActivePc = (s) => s === "running" || s === "pre_check_await";

const activeCount = (v) =>
  Object.values(v.pc).filter(isActivePc).length;

const capacityOf = (v) => (v.serverKind === "fatqat_2slot" ? 2 : 1);

export const state = (v) => {
  const active = activeCount(v);
  const cap = capacityOf(v);
  const tag = v.serverKind;
  if (active > cap) {
    return `Capacity exceeded (${tag}: ${active}/${cap} active)`;
  }
  if (v.completedAfterDisconnect) {
    return `Worker completed after ${v.transportState} (${tag})`;
  }
  if (v.transportState !== "open" && active > 0) {
    const unaborted = Object.entries(v.pc).some(
      ([c, s]) => isActivePc(s) && !v.aborted[c],
    );
    if (unaborted) {
      return `Unaborted worker after ${v.transportState} (${tag})`;
    }
    return `Draining ${active} aborted call(s) (${tag})`;
  }
  if (v.transportState !== "open") {
    return `Closed cleanly (${tag}, ${v.transportState})`;
  }
  if (active === 0) {
    return `Idle (${tag}, 0/${cap})`;
  }
  const pre = Object.values(v.pc).filter((s) => s === "pre_check_await").length;
  if (pre > 0) {
    return `Pre-check await with slot held (${tag}, ${active}/${cap})`;
  }
  return `Active (${tag}, ${active}/${cap})`;
};

export const group = (v) => {
  const active = activeCount(v);
  const cap = capacityOf(v);
  const unabortedAfterClose =
    v.transportState !== "open" &&
    Object.entries(v.pc).some(([c, s]) => isActivePc(s) && !v.aborted[c]);
  if (active > cap || v.completedAfterDisconnect || unabortedAfterClose || v.foreignSlotReleased) {
    return "error";
  }
  if (v.transportState !== "open") return "closing";
  if (active === 0) return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "CallInvalidInput":
      return `normalize() rejects invalid input (${to.serverKind})`;
    case "CallStart":
      return to.serverKind === "qdmi_1slot"
        ? "QDMI checks capacity, reserves slot, and awaits fs.access()"
        : `caller checks capacity and reserves slot (${to.serverKind})`;
    case "QdmiFinishPreCheck":
      return "QDMI finishes fs.access() (starts worker or releases slot)";
    case "TransportStdinEnd":
      return `client closes stdin -> aborts active call(s) (${to.serverKind})`;
    case "SignalStop":
      return `SIGTERM/SIGINT -> abort() + server.close() (${to.serverKind})`;
    case "CallFinishNormal":
      return `call finishes normally and releases own slot (${to.serverKind})`;
    case "CallAbortFinish":
      return `aborted call exits and releases own slot (${to.serverKind})`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
