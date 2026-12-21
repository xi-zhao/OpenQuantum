export const title = "OpenQuantum SDK Environment Lifecycle";

export const colors = {
  idle: "teal",
  active: "blue",
  shutdown: "orange",
  error: "pink",
};

function envSummary(v) {
  if (v.leaseHeld) return "Lease held";
  const id = v.recJobId;
  const st = v.recJobStatus;
  if (id > 0 && ["starting", "running", "cancelling"].includes(st)) {
    const ws = v.workerState[id];
    if (["spawned", "running", "writing_terminal", "exiting"].includes(ws)) {
      return st === "cancelling" ? `Job ${id} cancelling` : `Job ${id} running`;
    }
    return `Job ${id} interrupted`;
  }
  if (v.recCheckReady) return "Ready";
  if (st === "failed") return "Install failed";
  if (st === "cancelled") return "Install cancelled";
  return "Not installed";
}

function m1Summary(v) {
  const cs = v.m1CloseState;
  if (cs === "failed") return "Close failed";
  if (cs === "closed") {
    const leaked = [1, 2].some(
      (j) =>
        v.jobOwner[j] === "m1" &&
        ["spawned", "running", "writing_terminal", "exiting"].includes(v.workerState[j]),
    );
    return leaked ? "Closed (worker still alive)" : "Closed";
  }
  if (cs !== "open") return "Closing";
  const owned = [...(v.m1OwnedJobs ?? [])].sort((a, b) => a - b);
  if (owned.length === 1) return `Owns job ${owned[0]}`;
  if (owned.length > 1) return `Owns jobs ${owned.join(" & ")}`;
  return "Open";
}

function peerSummary(v) {
  if (v.m2Closed) return "Closed";
  if (v.waiterPc === "waiting") return "Waiting on job";
  return "Open";
}

export const state = (v) => ({
  Environment: envSummary(v),
  Manager1: m1Summary(v),
  Peer: peerSummary(v),
});

export const group = (v) => {
  if (v.m1CloseState === "failed" || v.foreignCancel || v.badReadyReturn) {
    return "error";
  }
  if (v.m1CloseState !== "open" || v.m2Closed) return "shutdown";
  if (v.leaseHeld || ["starting", "running", "cancelling"].includes(v.recJobStatus)) {
    return "active";
  }
  return "idle";
};

export const step = (action, from, to) => {
  switch (action) {
    case "TogglePolicy":
      return to.policyAllowed ? "user allows skill" : "user forbids skill";
    case "AcquireLease":
      return "tool acquires execution lease";
    case "ReleaseLease":
      return "tool releases execution lease";
    case "ConfigureEnv":
      return "settings updates configuration";
    case "ManagerStartJob":
      return `manager starts job ${to.recJobId}`;
    case "UiCancelJob":
      return `user cancels job ${to.recJobId} from Settings UI`;
    case "WorkerBeginRunning":
      return "worker begins install/check";
    case "WorkerPollCancel":
      return "worker sees cancel or replacement";
    case "WorkerComplete":
      return "worker writes ready receipt";
    case "WorkerFail":
      return "worker install/check fails";
    case "WorkerWriteTerminal":
      return to.recJobStatus === "cancelled"
        ? "worker records cancelled"
        : "worker records failed";
    case "WorkerExit":
      return "worker process exits";
    case "WorkerCrash":
      return "worker process crashes";
    case "PrepareStart":
      return to.recJobId !== from.recJobId
        ? `prepare starts job ${to.recJobId}`
        : "prepare inspects or joins job";
    case "PreparePoll":
      return "prepare polls status";
    case "PrepareAbort":
      return "caller aborts prepare";
    case "PrepareFinishCancel":
      return "prepare finishes owned job";
    case "PrepareFinishWait":
      return "prepare waits for worker exit";
    case "PrepareRecheck":
      return "prepare rechecks policy";
    case "PeerWaiterJoin":
      return "peer waiter joins running job";
    case "PeerWaiterAbort":
      return "peer waiter aborts";
    case "M1CloseStart":
      return "manager begins close";
    case "M1CloseCancelOwned":
      return to.m1CloseState === "failed"
        ? "close cancel throws on changed job"
        : "close cancels owned job under lock";
    case "M1CloseFinish":
      return "close drains owned workers";
    case "M2Close":
      return "peer manager closes";
    case "Done":
      return null;
    default:
      return action;
  }
};
