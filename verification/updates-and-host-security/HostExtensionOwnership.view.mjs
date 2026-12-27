export const title = "OpenQuantum Host Wrapper Ownership, ACP Staged Readiness, and Empty-Model Hint (L09-L10)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.clobberedLaterWrapper) return "Earlier wrapper clobbered later active wrapper";
  if (v.announcedAfterDispose) return "Web-security readiness announced after dispose";
  if (v.staleHintOverwrite) return "Stale generation overwrote newer empty-model hint";
  if (v.hintMountedAfterDispose) return "Empty-model hint mounted after scope disposal";
  if (v.subsystem === "wrapper") {
    return `Wrapper fn=${v.currentFn} (w1=${v.w1State}, w2=${v.w2State}, log=${v.announcePhase})`;
  }
  if (v.subsystem === "acp") {
    return `ACP ${v.acpStage} (adapter=${v.adapterMounted}, tools=${v.toolsComposed}, ready=${v.acpReadyPublished})`;
  }
  if (v.hintDisposed) return `Hint disposed (mounted=${v.hintMounted})`;
  return `Hint gen=${v.hintGen} (mounted=${v.hintMounted}, outcome=${v.hintLatestOutcome})`;
};

export const group = (v) => {
  if (
    v.clobberedLaterWrapper ||
    v.announcedAfterDispose ||
    v.staleHintOverwrite ||
    v.hintMountedAfterDispose ||
    v.hintRegCount > 1
  ) {
    return "error";
  }
  if (
    (v.subsystem === "wrapper" && v.secDisposed) ||
    (v.subsystem === "acp" && v.acpStage === "failed") ||
    (v.subsystem === "hint" && v.hintDisposed)
  ) {
    return "closing";
  }
  if (
    (v.subsystem === "wrapper" && v.currentFn === "base" && v.w1State === "disposed") ||
    (v.subsystem === "acp" && v.acpReadyPublished)
  ) {
    return "idle";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "WrapperInstallSecond":
      return "wrapper w2 installs on top of current host method";
    case "WrapperDisposeFirst":
      return to.currentFn === "base"
        ? "w1 owns host method and restores original base"
        : `w1 sees ${to.currentFn} on top and leaves later wrapper intact`;
    case "WrapperDisposeSecond":
      return `w2 owns host method and restores ${to.currentFn}`;
    case "SecAnnounceImmediateFire":
      return "setImmediate fires and awaits ctx.loader.await()";
    case "SecAnnounceLoaderReady":
      return to.announcePhase === "announced"
        ? "loader ready while active -> announces authenticated URL"
        : "loader ready after dispose -> suppresses announcement";
    case "AcpMountAdapter":
      return "model adapter provider mounts in ctx.llm";
    case "AcpExposeSubtree":
      return "Loader exposes openquantum-agent-extensions subtree";
    case "AcpStage1AdapterReady":
      return "ACP Stage 1 finishes on adapter mount and enters Stage 2 Tool wait";
    case "AcpStage1TimeoutOrDispose":
      return "ACP Stage 1 rejects on 30s timeout or scope disposal";
    case "AcpStage2FindSubtree":
      return "ACP Stage 2 poll finds subtree and awaits fiber + subtree";
    case "AcpStage2ToolsResolve":
      return "ACP Stage 2 Tool composition finishes and publishes openquantumAcpModelReady";
    case "AcpStage2ToolsFail":
      return "ACP Stage 2 Tool composition fails without publishing ready";
    case "AcpStage2Timeout":
      return "ACP Stage 2 times out after 30s without publishing ready";
    case "HintTriggerRefresh":
      return `hint event increments generation -> ${to.hintGen} and starts async refresh`;
    case "HintConnectionReset":
      return `connection/reset hides hint immediately and starts generation ${to.hintGen}`;
    case "HintResolve":
      return to.hintDisposed
        ? "late catalog response ignored after scope disposal"
        : `catalog response settles (gen=${to.hintGen}, mounted=${to.hintMounted})`;
    case "HintDispose":
      return "hint scope disposes, unsubscribes events, and hides hint";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
