export const title = "OpenQuantum Local Subprocess Stop, Escalation, and Cleanup Boundaries (C03)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  const tag = `${v.runner}/${v.platform}`;
  if (v.taskkilledExitedPid) return `Unsafe Windows taskkill on exited PID (${tag})`;
  if (v.outcome === "resolved_ok" && (v.cleanupFailed || v.childState === "spawn_error")) {
    return `Swallowed failure as clean exit 0 (${tag})`;
  }
  if (v.outcome !== "running" && v.taskkillState === "running") {
    return `Settled while taskkill still running (${tag})`;
  }
  if (v.outcome !== "running" && v.escalationArmed) {
    return `Settled with leaked escalation timer (${tag})`;
  }
  if (v.outcome !== "running") {
    return `Settled: ${v.outcome} (${tag})`;
  }
  if (v.closeState === "awaiting_cleanup") {
    return `Close awaiting taskkill (${tag})`;
  }
  if (v.stopRequested) {
    return `Stopping (${tag}, child=${v.childState}, desc=${v.descState}, sig=${v.signalSent})`;
  }
  return `Running (${tag}, child=${v.childState}, desc=${v.descState})`;
};

export const group = (v) => {
  const broken =
    v.taskkilledExitedPid ||
    (v.outcome === "resolved_ok" && (v.cleanupFailed || v.childState === "spawn_error")) ||
    (v.outcome !== "running" && v.taskkillState === "running") ||
    (v.outcome !== "running" && v.escalationArmed);
  if (broken) return "error";
  if (v.outcome !== "running") return "idle";
  if (v.stopRequested || v.closeState === "awaiting_cleanup" || v.childState === "exited") {
    return "closing";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "SpawnSucceed":
      return `spawn direct child + descendant (${to.descState})`;
    case "SpawnError":
      return `spawn fails with ENOENT (${to.runner})`;
    case "TriggerStop":
      return `stop requested (${to.runner}/${to.platform}, sig=${to.signalSent})`;
    case "EscalationFire":
      return `grace escalation timer fires SIGKILL/taskkill (${to.runner}/${to.platform})`;
    case "TaskkillSettle":
      return `Windows taskkill finishes (${to.taskkillState})`;
    case "ChildNaturalExit":
      return `direct child exits (${to.childCode}); descendant=${to.descState}`;
    case "ChildExitHandler":
      return `child.on("exit") runs (${to.runner}/${to.platform})`;
    case "DescendantExit":
      return "descendant exits and releases inherited pipes";
    case "ChildCloseHandler":
      return to.closeState === "awaiting_cleanup"
        ? "child.on(\"close\") awaits in-flight taskkill"
        : `child.on("close") settles (${to.outcome})`;
    case "LocalJsonResumeAfterCleanup":
      return `local_json resumes after await cleanup (${to.outcome})`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
