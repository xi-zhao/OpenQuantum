export const title = "OpenQuantum Codex Plugin Installer (F03) and Standalone Skill-Suite Installer";

export const colors = {
  idle: "teal",
  active: "blue",
  warning: "orange",
  error: "pink",
  done: "purple",
};

export const state = (v) => {
  if (v.mode === "codex_plugin") {
    if (v.clobberedConcurrentMarket) return `Clobbered concurrent marketplace edit (${v.cxPc})`;
    if (v.overwroteUnownedMarket) return "Overwrote unowned marketplace entry";
    if (v.adoptedPartialOrMismatch) return "Adopted partial or mismatched plugin dir";
    if (v.deletedPreexistingDest) return "Deleted pre-existing plugin dir";
    if (v.cxPc === "done_ok") return "Codex plugin enabled (runtime verified)";
    if (v.cxPc === "done_failed") return `Codex install stopped (${v.destState}, market=${v.marketVal})`;
    if (v.cxPc === "crashed") return "Codex installer crashed (partial dir left)";
    return `Codex ${v.cxPc} (dest=${v.destState}, market=${v.marketVal})`;
  }
  if (v.skPc === "done_ok") return `Skill suite ${v.skOp} complete`;
  if (v.skPc === "done_failed") return `Skill suite ${v.skOp} refused (mutated=${v.skMutated})`;
  return `Skill suite ${v.skOp} ${v.skPc}`;
};

export const group = (v) => {
  if (
    v.clobberedConcurrentMarket ||
    v.overwroteUnownedMarket ||
    v.adoptedPartialOrMismatch ||
    v.deletedPreexistingDest
  ) {
    return "error";
  }
  if (v.mode === "codex_plugin") {
    if (v.cxPc === "done_ok") return "done";
    if (v.cxPc === "done_failed" || v.cxPc === "crashed") return "warning";
    if (v.cxPc === "idle") return "idle";
    return "active";
  }
  if (v.skPc === "done_ok") return "done";
  if (v.skPc === "done_failed") return "warning";
  if (v.skPc === "idle") return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "CodexCheckMarkerAndMkdir":
      return "check installed.json and exclusive mkdir(destination)";
    case "CodexUnpackAndProbeOk":
      return "unpack archive, npm ci, patch mcp.json, probePlugin ok";
    case "CodexUnpackOrProbeFail":
      return "install/probe failed -> rm newly created destination";
    case "CodexCrashDuringUnpack":
      return "process crashes mid-unpack (leaves unmarked partial dir)";
    case "CodexWriteMarker":
      return "write installed.json success marker";
    case "CodexProbeExistingOk":
      return "re-probe existing installed plugin ok";
    case "CodexProbeExistingFail":
      return "re-probe existing installed plugin failed";
    case "CodexMarketLockAcquire":
      return "acquire withMarketplaceLock(marketplacePath) for publish (L230)";
    case "CodexMarketReadAndStage":
      return "under lock: read marketplace.json, check ownership, write temp file (L231-234)";
    case "CodexMarketPublishRename":
      return to.clobberedConcurrentMarket
        ? "rename(tmp, marketplace.json) CLOBBERS concurrent edit (L234)"
        : "under lock: atomic rename(tmp, marketplace.json) & release lock (L128, L234-235)";
    case "CodexHostEnableOk":
      return "probeHostPlugin + codex plugin add succeeded (L237-239)";
    case "CodexHostEnableFail":
      return "host probe or codex plugin add failed -> enter catch rollback (L237-241)";
    case "CodexRollbackLockAcquire":
      return "acquire withMarketplaceLock(marketplacePath) for rollback (L242)";
    case "CodexRollbackCheckMarket":
      return to.cxPc === "done_failed"
        ? "under lock: marketplace changed concurrently -> preserve edit & release lock (L243)"
        : "under lock: marketplace === updated -> proceed to atomic rollback (L243)";
    case "CodexRollbackApply":
      return to.clobberedConcurrentMarket
        ? "rollback rm/rename CLOBBERS concurrent edit (L244-245)"
        : "under lock: atomic rm/temp+rename restores previous & releases lock (L244-247)";
    case "ConcurrentMarketplaceWrite":
      return "concurrent process updates marketplace.json under shared lock";
    case "SkillPass1Preflight":
      return to.skPreflightFailed
        ? "Pass 1 pre-flight rejects unsafe/colliding target (0 mutations)"
        : "Pass 1 pre-flight passed across all targets";
    case "SkillPass2Target":
      return `Pass 2 ${to.skOp} applied to target`;
    case "SkillPass2InstallFail":
      return "Pass 2 staged rename failed (staging cleaned, third-party untouched)";
    case "Done":
      return "terminal state";
    default:
      return action;
  }
};
