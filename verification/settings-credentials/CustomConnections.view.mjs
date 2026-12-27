export const title = "OpenQuantum Custom MCP Connection Lifecycle and Bounded Calls (B03 + B04)";

export const colors = {
  idle: "teal",
  active: "blue",
  changed: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.activeCount > 2) return "Active connection capacity exceeded (>2)";
  if (v.crossInstanceTokenRead) return "Read token from replaced connection instance";
  if (v.removedWhileActiveOrCred) return "Removed enabled or token-holding connection";
  if (v.callRanInvalid) return "MCP call ran with stale instance/contract/disabled state";
  if (v.driftedToolKeptEnabled) return "Drifted tool contract stayed enabled";
  if (!v.connExists) return "Connection removed";
  if (v.activeCount > 0) return `MCP calls active (${v.activeCount}/2, inst=${v.connInst})`;
  if (v.connInst === 2) return "Connection replaced (inst=2)";
  return `Connection inst=1 (enabled=${v.connEnabled})`;
};

export const group = (v) => {
  if (
    v.activeCount > 2 ||
    v.crossInstanceTokenRead ||
    v.removedWhileActiveOrCred ||
    v.callRanInvalid ||
    v.driftedToolKeptEnabled
  ) {
    return "error";
  }
  if (!v.connExists || v.connInst === 2) return "changed";
  if (v.activeCount > 0) return "active";
  return "idle";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "ConnectionUpdateDestination":
      return "connection.update changes destination -> clears token, bumps instance to 2, disables";
    case "ConnectionSaveToken":
      return `token saved for connection instance ${to.connInst}`;
    case "ConnectionRemoveToken":
      return "token removed while connection disabled";
    case "ConnectionToggleEnabled":
      return to.connEnabled ? "connection enabled" : "connection disabled";
    case "ConnectionRemove":
      return "connection removed (disabled and no token)";
    case "RemoteContractDrift":
      return "remote MCP server tool contract drifts";
    case "InventoryRefresh":
      return "Settings.inventory refreshes tool list and disables drifted contracts";
    case "ConnCallAdmit":
      return `Connections.bounded admits call (active=${to.activeCount})`;
    case "ConnCallConnect":
      return "Connections.connect verifies instance and resolves token under withLock";
    case "ConnCallVerifyAndRun":
      return "Connections.callConnection verifies contract/instance/enabled";
    case "ConnCallFinish":
      return `Connections.callConnection closes client (active=${to.activeCount})`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
