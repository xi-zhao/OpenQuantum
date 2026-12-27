export const title = "OpenQuantum Desktop Per-Execution Authorization Grants (C06)";

export const colors = {
  idle: "teal",
  active: "blue",
  waiting: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.overrodeDenyOrAsk) return "Upstream deny/ask overridden";
  if (v.externalWriteAutoAllowed) return "External write bypassed host ask";
  if (v.unapprovedInstallStarted) return "Unapproved installation started";
  if (v.standingInstallStaleStart) return "Stale standing install started after mode drop";
  if (v.standingWriteStaleDispatch) return "Stale standing write dispatched after mode drop";
  const p1 = v.pc.e1;
  if (p1 === "idle") return `Idle (${v.sandboxMode})`;
  if (p1 === "pre_discover") return `Pre-execute discovering (${v.sandboxMode})`;
  if (p1 === "host_ask") return `Awaiting host approval (${v.execKind.e1})`;
  if (p1 === "exec_owned") return `Awaiting chat owner (${v.execKind.e1}, ${v.sandboxMode})`;
  if (p1 === "prepare_plan") return `Planning install under lock (${v.sandboxMode})`;
  if (p1 === "write_call_builtin") return `In callBuiltin setup (${v.execKind.e1}, ${v.sandboxMode})`;
  if (p1 === "done_ok") return `Executed (${v.execKind.e1})`;
  return `Denied or blocked (${v.execKind.e1})`;
};

export const group = (v) => {
  if (
    v.overrodeDenyOrAsk ||
    v.externalWriteAutoAllowed ||
    v.unapprovedInstallStarted ||
    v.standingInstallStaleStart ||
    v.standingWriteStaleDispatch
  ) {
    return "error";
  }
  if (v.pc.e1 === "host_ask" || v.pc.e1 === "write_call_builtin" || v.pc.e1 === "prepare_plan") {
    return "waiting";
  }
  if (v.pc.e1 === "idle" || v.pc.e1 === "done_ok" || v.pc.e1 === "done_denied") {
    return "idle";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "SandboxModeChange":
      return `session switches sandbox mode to ${to.sandboxMode}`;
    case "PreExecuteStart":
      return `pre-execute checks ${to.execKind.e1} (upstream=${to.upstreamDec.e1})`;
    case "PreExecuteDiscoverFinish":
      return to.preDecision.e1 === "ask"
        ? "discover requires install -> ask user"
        : "discover finishes -> allow";
    case "HostAskResolve":
      return to.hostAskApproved.e1
        ? "user approves host prompt once"
        : "user rejects or cancels host prompt";
    case "ExecuteAfterOwned":
      return to.pc.e1 === "done_denied"
        ? "standing write recheck rejects after mode drop"
        : to.execKind.e1 === "prepare"
          ? "chat owner ready -> enter prepareSkill lock"
          : "chat owner ready -> authorize() passes -> enter callBuiltin";
    case "PrepareCheckAndStart":
      return to.pc.e1 === "done_denied"
        ? "allowInstall() rejects install after mode/state change"
        : "prepareSkill completes or starts approved install";
    case "CallBuiltinBackendDispatch": {
      const rejected =
        (_from.pc.e1 === "write_call_builtin" && to.pc.e1 === "done_denied") ||
        (_from.pc.e2 === "write_call_builtin" && to.pc.e2 === "done_denied");
      if (rejected) {
        return "callBuiltin rechecks hostAuthorize() and rejects before callTool()";
      }
      return to.standingWriteStaleDispatch
        ? "callBuiltin dispatches backend callTool AFTER danger-full-access dropped"
        : "callBuiltin dispatches backend callTool";
    }
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
