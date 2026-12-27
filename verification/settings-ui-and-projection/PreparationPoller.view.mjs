export const title = "OpenQuantum Settings Preparation Progress Poller and Page Lifecycle (B02)";

export const colors = {
  idle: "teal",
  active: "blue",
  paused: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.activeReads > 1) return "Overlapping poll reads in flight";
  if (v.timerCount > 1) return "Multiple polling timers scheduled";
  if (v.polledWhileBlocked) return "Polled while editing, busy, or pending";
  if (v.restartedWhileSuspended) return "Polling restarted while page hidden";
  if (v.errorWhileSuspended) return "Poll error surfaced while page hidden";
  if (v.polledAfterDispose) return "Poll started after page dispose";
  if (v.missedHostPolling) return "Host preparing snapshot failed to arm polling";
  if (v.disposed && v.activeReads === 0) return "Disposed (stopped cleanly)";
  if (v.disposed && v.activeReads > 0) return "Disposed (draining shared read)";
  if (v.reading) return v.suspended ? "Hidden with shared read in flight" : "Reading snapshot";
  if (v.suspended) return v.needed ? "Hidden (polling paused)" : "Hidden (idle)";
  if (v.timerCount === 1) {
    return v.busy || v.sessionPending || v.editing
      ? "Timer armed (blocked: deferring reads)"
      : "Timer armed (polling active)";
  }
  return "Idle (no polling needed)";
};

export const group = (v) => {
  if (
    v.activeReads > 1 ||
    v.timerCount > 1 ||
    v.polledWhileBlocked ||
    v.restartedWhileSuspended ||
    v.errorWhileSuspended ||
    v.polledAfterDispose ||
    v.missedHostPolling
  ) {
    return "error";
  }
  if (v.disposed || v.suspended) return "paused";
  if (v.reading || v.timerCount === 1) return "active";
  return "idle";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "ReceiveSnapshot":
      return to.needed
        ? "fresh snapshot reports preparing/cancelling -> update(#needed=true) & #schedule()"
        : "fresh snapshot reports idle/ready -> update(#needed=false) & stop timer";
    case "ToggleBlocker":
      return `UI blocker changed (busy=${to.busy}, pending=${to.sessionPending}, editing=${to.editing})`;
    case "SetVisibility":
      return to.suspended
        ? "page hidden -> setSuspended(true), clear timer without cancelling read"
        : "page visible -> setSuspended(false), resume #schedule()";
    case "DisposePage":
      return "pagehide/dispose -> setSuspended(true), clear timer";
    case "TimerFire":
      return to.reading
        ? "1500ms timer fires -> canPoll() true, start single refresh()"
        : "1500ms timer fires -> blocked or paused, defer without starting read";
    case "PollDeliverSnapshot":
      return to.needed
        ? "in-flight refresh delivers preparing/cancelling snapshot (still #reading=true)"
        : "in-flight refresh delivers completed snapshot (still #reading=true)";
    case "PollFinishOk":
      return to.timerCount === 1
        ? "refresh resolves -> #reading=false, re-arm timer"
        : "refresh resolves -> #reading=false, stay stopped";
    case "PollFinishError":
      return to.suspended
        ? "refresh fails while hidden -> suppress onError, stay stopped"
        : "refresh fails -> report onError once, re-arm timer if needed";
    case "Done":
      return "disposed and drained";
    default:
      return action;
  }
};
