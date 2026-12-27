export const title = "OpenQuantum Managed Home Files and OpenMAIC Overlay Ownership (F04)";

export const colors = {
  idle: "teal",
  active: "blue",
  warning: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.mode === "managed_home") {
    if (v.userDeletionResurrected) return "User deletion silently resurrected";
    if (v.userEditOverwritten) return "User edit overwritten";
    if (v.claimedUserFile) return "User file claimed as managed";
    if (v.partialWriteOnReject) return "Partial Home write despite validation error";
    if (v.hPc === "done_rejected") return `Home rejected safely (f1=${v.diskF1}, f2=${v.diskF2})`;
    return `Home ${v.hPc} (f1=${v.diskF1}, rec=${v.recF1}, cand=${v.candF1})`;
  }
  if (v.overlayClobberedUserEdit) return "Overlay clobbered unrecognized local edit";
  if (v.overlayMutatedOnReject) return "Overlay wrote file despite pre-check failure";
  if (v.manifestWrittenBeforeFiles) return "Overlay manifest written before files";
  if (v.ovPc === "done_rejected") return `Overlay rejected safely (head=${v.headRev}, u1=${v.u1}, a1=${v.a1})`;
  return `Overlay ${v.ovPc} (u1=${v.u1}, a1=${v.a1}, manifest=${v.manifestVer})`;
};

export const group = (v) => {
  if (
    v.userDeletionResurrected ||
    v.userEditOverwritten ||
    v.claimedUserFile ||
    v.partialWriteOnReject ||
    v.overlayClobberedUserEdit ||
    v.overlayMutatedOnReject ||
    v.manifestWrittenBeforeFiles
  ) {
    return "error";
  }
  if (v.hPc === "done_rejected" || v.ovPc === "done_rejected") return "warning";
  if ((v.mode === "managed_home" && v.hPc === "idle") || (v.mode === "openmaic_overlay" && v.ovPc === "idle")) {
    return "idle";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "HomeValidateAndPlan":
      return to.hPc === "done_rejected"
        ? "validate Home files -> fail closed (symlink or edited @openquantum/ patch)"
        : `validate Home files -> plan=${to.planF1} for ${to.targetVer}`;
    case "HomeWriteTargets":
      return to.planF1 === "preserve_candidate"
        ? `preserve user f1, write candidate default ${to.candF1}`
        : `write target files atomically (${to.targetVer})`;
    case "HomeCrashBeforeState":
      return "crash before writing .openquantum-home.json";
    case "HomeWriteStateFile":
      return `write .openquantum-home.json atomically (rec=${to.recF1})`;
    case "HomeUserEditF1":
      return "user modifies managed Home file";
    case "HomeUserDeleteF1":
      return "user intentionally deletes managed Home file";
    case "HomeUserReconcileF1":
      return `user copies staged .openquantum-defaults candidate (${to.diskF1})`;
    case "OverlayPrecheck":
      return to.ovPc === "done_rejected"
        ? "OpenMAIC pre-check rejects drifted HEAD or unrecognized local edit"
        : `OpenMAIC pre-check passed all protected files for ${to.ovVer}`;
    case "OverlayWriteU1":
      return `write patched upstream file (${to.ovVer})`;
    case "OverlayWriteA1":
      return `write added overlay file (${to.ovVer})`;
    case "OverlayWriteManifest":
      return `write .openquantum-ui.json manifest last (${to.manifestVer})`;
    case "OverlayCrashMidWrite":
      return "crash mid-overlay before manifest";
    case "OverlayUserEditU1":
      return "developer modifies upstream file locally";
    case "OverlayUserEditA1":
      return "developer modifies added overlay file locally";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
