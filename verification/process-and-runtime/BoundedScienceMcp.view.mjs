export const title = "OpenQuantum Bounded Scientific MCP Concurrency and Disconnect Abort (C04)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

const runningCount = (v) =>
  Object.values(v.pc).filter((s) => s === "running").length;

const capacityOf = (v) => (v.serverKind === "fatqat_2slot" ? 2 : 1);

export const state = (v) => {
  const running = runningCount(v);
  const cap = capacityOf(v);
  const tag = v.serverKind;
  if (running > cap) {
    return `Capacity exceeded (${tag}: ${running}/${cap} running)`;
  }
  if (v.completedAfterDisconnect) {
    return `Worker completed after ${v.transportState} (${tag})`;
  }
  if (v.transportState !== "open" && running > 0) {
    const unaborted = Object.entries(v.pc).some(
      ([c, s]) => s === "running" && !v.aborted[c],
    );
    if (unaborted) {
      return `Unaborted worker after ${v.transportState} (${tag})`;
    }
    return `Draining ${running} aborted call(s) (${tag})`;
  }
  if (v.transportState !== "open") {
    return `Closed cleanly (${tag}, ${v.transportState})`;
  }
  if (running === 0) {
    const pre = Object.values(v.pc).filter((s) => s === "pre_check_await").length;
    return pre > 0
      ? `Pre-check await (${tag}, ${pre} waiting)`
      : `Idle (${tag}, 0/${cap})`;
  }
  return `Active (${tag}, ${running}/${cap})`;
};

export const group = (v) => {
  const running = runningCount(v);
  const cap = capacityOf(v);
  const unabortedAfterClose =
    v.transportState !== "open" &&
    Object.entries(v.pc).some(([c, s]) => s === "running" && !v.aborted[c]);
  if (running > cap || v.completedAfterDisconnect || unabortedAfterClose || v.foreignSlotReleased) {
    return "error";
  }
  if (v.transportState !== "open") return "closing";
  if (running === 0) return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "CallInvalidInput":
      return `normalize() rejects invalid input (${to.serverKind})`;
    case "CallStart":
      return to.serverKind === "qdmi_1slot"
        ? "QDMI passes if(active) check and awaits fs.access()"
        : `caller checks capacity and reserves slot (${to.serverKind})`;
    case "QdmiFinishPreCheck":
      return "QDMI finishes fs.access() and overwrites active = controller";
    case "TransportStdinEnd":
      return to.serverKind === "qdmi_1slot"
        ? "client closes stdin (QDMI has no stdin end listener)"
        : `client closes stdin -> aborts active call(s) (${to.serverKind})`;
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
