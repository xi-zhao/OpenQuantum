export const title = "OpenQuantum Host/CDP Probes and Marketing Site Lifecycle (G01 + G02)";

export const colors = {
  idle: "teal",
  active: "blue",
  disconnected: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.mode !== "g02_site_ui") {
    const staleTimeout =
      (v.reqState[1] === "rejected_timeout" && v.inPendingMap[1]) ||
      (v.reqState[2] === "rejected_timeout" && v.inPendingMap[2]);
    if (v.disconnectLeftInFlight) return `${v.mode}: host disconnect left in-flight request hanging`;
    if (v.postDisconnectCallHung) return `${v.mode}: post-disconnect call hung in pending Map`;
    if (staleTimeout) return `${v.mode}: timeout leaked pending Map entry`;
    if (!v.hostAlive) return `${v.mode}: disconnected cleanly`;
    return `${v.mode}: alive (r1=${v.reqState[1]}, r2=${v.reqState[2]})`;
  }
  if (v.copyTruncatedByStaleTimer) return "G02 stale copy timer cleared active feedback early";
  if (v.rmMatches && v.obsConnected) return "G02 observer stayed connected under reduceMotion";
  if (v.animStartedWhileRm) return "G02 animation started during reduceMotion";
  if (v.rmMatches) return `G02 reduced motion active (obs=${v.obsConnected})`;
  return `G02 site active (copy=${v.copyDomState}, clicks=${v.copyClicks}, obs=${v.obsConnected})`;
};

export const group = (v) => {
  if (v.mode !== "g02_site_ui") {
    const anyPending = v.reqState[1] === "pending" || v.reqState[2] === "pending";
    const staleTimeout =
      (v.reqState[1] === "rejected_timeout" && v.inPendingMap[1]) ||
      (v.reqState[2] === "rejected_timeout" && v.inPendingMap[2]);
    if (v.disconnectLeftInFlight || v.postDisconnectCallHung || staleTimeout) return "error";
    if (!v.hostAlive) return "disconnected";
    if (!anyPending) return "idle";
    return "active";
  }
  if (v.copyTruncatedByStaleTimer || (v.rmMatches && v.obsConnected) || v.animStartedWhileRm) {
    return "error";
  }
  if (v.rmMatches) return "disconnected";
  if (v.copyDomState === "idle" && !v.animInMoving[1] && !v.animInMoving[2]) return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "ProbeSend":
      return to.hostAlive
        ? `${to.mode} sends request into pending Map`
        : to.reqState[1] === "pending" || to.reqState[2] === "pending"
          ? `${to.mode} sends request AFTER disconnect -> hangs in pending Map!`
          : `${to.mode} rejects post-disconnect call immediately via hostError`;
    case "ProbeReply":
      return `${to.mode} matches response id -> deletes pending entry and clears timer`;
    case "ProbeTimeout":
      return to.inPendingMap[1] || to.inPendingMap[2]
        ? `${to.mode} timeout rejects WITHOUT deleting pending Map entry!`
        : `${to.mode} timeout deletes pending entry and rejects`;
    case "ProbeHostDisconnect":
      if (to.mode === "g01_verify_host") {
        return to.disconnectLeftInFlight
          ? "g01_verify_host host disconnects -> NO exit/error listener, pending hangs!"
          : "g01_verify_host host disconnects (no exit/error listener installed)";
      }
      return to.mode === "g01_probe_host"
        ? "g01_probe_host host disconnects -> fail() latches hostError and rejects all pending"
        : "g01_settings_smoke socket closes -> fail() clears current pending (no disconnected latch)";
    case "SiteCopyClick":
      return `copy click #${to.copyClicks} sets state=${to.copyDomState} and schedules 2400ms timer`;
    case "SiteCopyTimerFire":
      return to.copyTruncatedByStaleTimer
        ? "stale timer #1 fires and clears click #2 feedback prematurely!"
        : "2400ms timer clears copy button feedback";
    case "SiteStartAnimation":
      return "move() starts animation if !reduceMotion.matches";
    case "SiteAnimationSettle":
      return "animation.finished settles -> removes animation from moving Set";
    case "SiteReduceMotionToggle":
      return to.rmMatches
        ? "reduceMotion -> true: cancels moving animations (observer stays connected!)"
        : "reduceMotion -> false: returns without rebuilding observer";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
