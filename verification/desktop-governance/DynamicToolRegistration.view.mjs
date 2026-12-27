export const title = "OpenQuantum Dynamic Tool Registration and Profile Masking (C07)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.firstPromptViolated) return "First prompt bypassed profile mask";
  if (v.recursiveLoop) return "Recursive tools/change refresh loop";
  if (v.registeredAfterClose) return "Tool registered after provider closed";
  if (v.refreshSkippedAfterErr) return "Policy refresh permanently starved by poisoned queue";
  if (v.providerTeardown === "closed_err" && (v.registered.length > 0 || v.hasOwner)) {
    return "Provider teardown aborted with leaked registrations";
  }
  if (v.subsystem === "provider") {
    if (v.providerTeardown === "closed_ok") return "Provider closed cleanly";
    if (v.providerTeardown === "closed_err") return "Provider closed after closeAgent error (0 leaks)";
    if (v.providerTeardown === "waiting_refreshes") return `Provider closing (refreshes=${v.refreshState})`;
    if (v.refreshState === "poisoned") return "Provider refresh chain poisoned";
    if (v.refreshState === "reading") return "Provider reading settings.listTools()";
    return `Provider open (registered=${v.registered.length}, queued=${v.pendingRefreshes})`;
  }
  if (v.profileDisposed) return "Profile plugin disposed cleanly";
  if (v.refreshPhase === "emitting_change") return "Profile refreshing masks (re-entrancy guarded)";
  const activeCount = Object.values(v.agentState).filter((s) => s === "active").length;
  return `Profiles active (agents=${activeCount}, tools=${v.globalTools.length})`;
};

export const group = (v) => {
  const leakedOnClose = v.providerTeardown === "closed_err" && (v.registered.length > 0 || v.hasOwner);
  if (
    v.firstPromptViolated ||
    v.recursiveLoop ||
    v.registeredAfterClose ||
    v.refreshSkippedAfterErr ||
    leakedOnClose
  ) {
    return "error";
  }
  if (v.providerTeardown === "waiting_refreshes" || v.refreshState === "poisoned") return "closing";
  if (v.providerTeardown === "closed_ok" || v.providerTeardown === "closed_err" || v.profileDisposed) return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "ProviderPolicyToggle":
      return to.refreshSkippedAfterErr
        ? "policy toggled -> refresh() chained onto rejected Promise (skipped)"
        : "policy toggled -> queues serialized refresh()";
    case "ProviderRefreshStart":
      return to.refreshState === "reading"
        ? "refresh() reads settings.listTools()"
        : "queued refresh() sees closed=true and exits";
    case "ProviderRefreshCompleteOk":
      return to.providerClosed
        ? "listTools() finishes after close -> skipped without registering"
        : "listTools() finishes -> syncs registered tools";
    case "ProviderRefreshFailRead":
      return to.refreshState === "poisoned"
        ? "settings.listTools() rejects -> refreshes Promise poisoned"
        : "settings.listTools() rejects -> run.catch() keeps refreshes chain healthy";
    case "ProviderCloseStart":
      return "provider teardown sets closed=true and awaits refreshes";
    case "ProviderCloseAfterRefreshes":
      if (to.providerTeardown === "closed_err" && (to.registered.length > 0 || to.hasOwner)) {
        return "teardown throws before cleanup -> skips closeAgent() and registered cleanup";
      }
      return to.providerTeardown === "closed_err"
        ? "closeAgent() rejects -> finally still closes remaining owners and clears registered tools"
        : "refreshes settled -> closes owners and clears registered tools";
    case "ProfileAgentCreated":
      return "agent created -> registers in masks and triggers refresh()";
    case "ProfileGlobalToolChange":
      return "late disallowed tool registered -> tools/change triggers refresh()";
    case "ProfileRefreshStep":
      return "refresh() updates masks while refreshing guard blocks tools/change recursion";
    case "ProfilePromptAssemble":
      return "first prompt assembled under active mask";
    case "ProfileAgentDisposed":
      return "agent disposed -> removes from masks before disposing restriction";
    case "ProfilePluginDispose":
      return "profile plugin disposed -> clears masks and disposes all restrictions";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
