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
    case "CodexMarketReadAndStage":
      return "read marketplace.json, check ownership, write temp file";
    case "CodexMarketCheckBeforeRename":
      return "re-read marketplace.json === previous before rename (L133)";
    case "CodexMarketPublishRename":
      return to.clobberedConcurrentMarket
        ? "rename(tmp, marketplace.json) CLOBBERS concurrent edit (L134)"
        : "rename(tmp, marketplace.json) publishes plugin entry (L134)";
    case "CodexHostEnableOk":
      return "probeHostPlugin + codex plugin add succeeded";
    case "CodexHostEnableFail":
      return "host probe or codex plugin add failed -> enter catch rollback";
    case "CodexRollbackCheckMarket":
      return "re-read marketplace.json === updated before rollback (L141)";
    case "CodexRollbackApply":
      return to.clobberedConcurrentMarket
        ? "rollback rm/writeFile CLOBBERS concurrent edit (L142-143)"
        : "rollback restores previous marketplace.json (L142-143)";
    case "ConcurrentMarketplaceWrite":
      return "concurrent process updates marketplace.json";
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
