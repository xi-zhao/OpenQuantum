export const title = "OpenQuantum Release Update Checks, Version-Bound Reminders, and Client Snapshots (D01-D03)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.bgStoleManualReminder) {
    return `Background poll stole reminder during manual check (${v.release})`;
  }
  if (v.clientRevertedToRetiredInst) {
    return `Client reverted to retired Host instance ${v.clientInst}`;
  }
  if (v.clientRegressedSameInst) {
    return `Client regressed to older revision on instance ${v.clientInst}`;
  }
  if (v.staleVersionAccepted) {
    return "Stale version accepted by skip/later";
  }
  if (v.postDisposeMutation) {
    return "Mutation started after dispose()";
  }
  if (v.mode === "client") {
    if (v.clientDisposed) return `Client disposed (last=${v.clientInst}@${v.clientRev})`;
    return `Client ${v.clientInst}@${v.clientRev} vs Host ${v.hostInst}@${v.rev}`;
  }
  if (v.disposeDone) {
    return `Service disposed cleanly (release=${v.release}, status=${v.status})`;
  }
  if (v.disposed) {
    return `Service disposing (pending=${v.pending}, write=${v.writeInFlight})`;
  }
  if (v.pending) {
    return `Checking (${v.fetchPhase}, rel=${v.release}, status=${v.status})`;
  }
  return `Service: ${v.status} (rel=${v.release}, skip=${v.skippedVersion}, notif=${v.notifiedVersion})`;
};

export const group = (v) => {
  if (
    v.bgStoleManualReminder ||
    v.clientRevertedToRetiredInst ||
    v.clientRegressedSameInst ||
    v.staleVersionAccepted ||
    v.postDisposeMutation ||
    v.manualDoneWithNotify ||
    v.clientEmittedAfterDispose
  ) {
    return "error";
  }
  if (v.disposed || v.clientDisposed) return "closing";
  if (v.pending || v.writeInFlight || v.pollInFlight || v.actionInFlight) return "active";
  return "idle";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "StartCheck":
      return to.manualCheckActive
        ? "manual dispatch({ action: 'check' }) starts fetchRelease"
        : "automatic check() starts fetchRelease";
    case "CoalesceCheck":
      return "concurrent check() reuses existing pending promise";
    case "FetchComplete":
      return `fetchRelease settles with outcome=${to.fetchOutcome}`;
    case "CheckCommitAndStartPersist":
      return to.disposed
        ? "check enqueue sees disposed=true and skips mutation"
        : `check enqueue sets status=${to.status}, release=${to.release} and awaits persist()`;
    case "CheckFinishPersist":
      return "check persist() finishes; .finally clears pending and publishes revision";
    case "CooldownExpire":
      return "check cooldown expires";
    case "BgObserveNotifyAndQueueClaim":
      return "background poll sees snapshot().notify=true and queues dispatch({ action: 'claim' })";
    case "BgClaimRun":
      return to.bgStoleManualReminder
        ? "background poll claim runs BEFORE manual check's trailing claim and wins claimed=true"
        : "queued background claim executes inside enqueue()";
    case "ManualCheckPostClaim":
      return "manual check runs trailing dispatch({ action: 'claim' })";
    case "DirectClaim":
      return "direct claim runs inside enqueue()";
    case "DispatchSkipOrLater":
      return `version-bound ${to.cmdLock} runs inside enqueue()`;
    case "CmdFinishPersist":
      return "command persist() completes (or rolls back on read-only FS)";
    case "SnoozeExpire":
      return "later snooze interval expires (remindAfter <= now)";
    case "ServiceDisposeStart":
      return "service.dispose() sets disposed=true and aborts controller";
    case "ServiceDisposeFinish":
      return "service.dispose() drains pending, writes, and commands";
    case "HostPublishRevision":
      return `Host publishes revision ${to.rev} on instance ${to.hostInst}`;
    case "HostRestart":
      return `Host restarts with new instanceId=${to.hostInst}, rev=${to.rev}`;
    case "ClientPollSend":
      return `client poll() captures snapshot (inst=${to.pollSnapInst}, rev=${to.pollSnapRev})`;
    case "ClientActionSend":
      return `client action() captures snapshot (inst=${to.actionSnapInst}, rev=${to.actionSnapRev})`;
    case "ClientDeliver":
      return to.clientRevertedToRetiredInst
        ? `accept() sees instanceId mismatch and overwrites client with retired inst=${to.clientInst}`
        : `client delivers response through accept() (now inst=${to.clientInst}, rev=${to.clientRev})`;
    case "ClientDispose":
      return "client effect disposes and aborts controller";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
