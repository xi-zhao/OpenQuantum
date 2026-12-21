export const title = "OpenQuantum DesktopApplication Multi-Chat Lifecycle";

export const colors = {
  idle: "teal",
  active: "blue",
  shutdown: "orange",
  error: "pink",
};

function chatSummary(v, a) {
  if (!v.inAgents[a] && v.agentClosePc[a] === "none") return "Idle";
  const parts = [];
  if (v.factoryState[a] === "pending") parts.push("init");
  else if (v.factoryState[a] === "rejected") parts.push("init-failed");
  else parts.push(`backend=${v.backendState[a]}`);
  if (v.execPc[a] !== "idle" && v.execPc[a] !== "done") parts.push(`exec=${v.execPc[a]}`);
  if (v.agentClosePc[a] !== "none") parts.push(`close=${v.agentClosePc[a]}`);
  return parts.join(", ");
}

export const state = (v) => ({
  App: v.appClosePc === "open" ? "Open" : `Close: ${v.appClosePc}`,
  Chat1: chatSummary(v, "a1"),
  Chat2: chatSummary(v, "a2"),
  SettingsReq: v.reqPc,
});

export const group = (v) => {
  if (v.reconcileShortCircuited || v.leaseAfterAgentClose || v.appCloseFailedOnInitErr) return "error";
  if (v.appClosePc !== "open" || v.agentClosePc.a1 !== "none" || v.agentClosePc.a2 !== "none") return "shutdown";
  if (v.inAgents.a1 || v.inAgents.a2 || v.reqPc === "reconciling") return "active";
  return "idle";
};

export const step = (action, from, to) => {
  const chat = ["a1", "a2"].find(
    (a) =>
      from.execPc[a] !== to.execPc[a] ||
      from.factoryState[a] !== to.factoryState[a] ||
      from.agentClosePc[a] !== to.agentClosePc[a] ||
      (from.reqPendingReconcile.includes?.(a) && !to.reqPendingReconcile.includes?.(a)),
  ) ?? "";
  switch (action) {
    case "ExecuteStart":
      return `${chat} execute() enters owned()`;
    case "BackendFactoryResolve":
      return `${chat} backendFactory resolves`;
    case "BackendFactoryReject":
      return `${chat} backendFactory rejects (remains in agents)`;
    case "ExecuteGotOwner":
      return `${chat} execute() receives owned() result`;
    case "ExecutePassSignalCheck":
      return `${chat} callBuiltin passes signal check`;
    case "ExecuteAcquireAndCall":
      return `${chat} callBuiltin acquires lease and invokes backend.call`;
    case "ExecuteFinishCall":
      return `${chat} callBuiltin releases lease`;
    case "SettingsRequestStart":
      return "settings.changed() snapshots agents for reconcile";
    case "SettingsReconcileAgent":
      return to.reconcileShortCircuited && !from.reconcileShortCircuited
        ? `Promise.all short-circuits on rejected ${chat} before healthy peer finishes`
        : `settings listener reconciles ${chat}`;
    case "CloseAgentStart":
      return `closeAgent(${chat}) starts`;
    case "CloseAgentAwaitFactory":
      return to.agentClosePc[chat] === "failed"
        ? `closeAgent(${chat}) throws stale backendFactory error`
        : `closeAgent(${chat}) aborts controller and closes settings`;
    case "CloseAgentFinish":
      return `closeAgent(${chat}) finishes and deletes from agents`;
    case "AppCloseStart":
      return "app.close() snapshots activeAgents and aborts lifetime";
    case "AppCloseAwaitAgents":
      return "app.close() finishes awaiting activeAgents";
    case "AppCloseAwaitPending":
      return "app.close() finishes awaiting pending operations";
    case "AppCloseFinish":
      return to.appClosePc === "failed" ? "app.close() rejects via throwCloseFailure" : "app.close() resolves cleanly";
    case "Done":
      return null;
    default:
      return action;
  }
};
