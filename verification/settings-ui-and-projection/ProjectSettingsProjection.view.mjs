export const title = "OpenQuantum Project Settings Two-Phase Desktop Projection & Async Panel Load (B07 + B08)";

export const colors = {
  idle: "teal",
  active: "blue",
  conflict: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.doubleCommitSameRev) return "Two writers committed from same revision";
  if (v.earlyConflictMutatedProject) return "Early conflict mutated project settings";
  if (v.lateConflictHidSave) return "Late conflict hid partial project save";
  if (v.falseConflictAfterReconcile) return "False Phase-2 conflict after .openquantum-defaults reconcile";
  if (v.staleSnapPublished) return "Revoked effect published stale snapshot";
  if (v.staleCredsPublished) return "Unmounted/superseded effect published stale credentials";
  if (v.mountedCredsErrorSwallowed) return "Mounted loadCredentials error swallowed by [snapshot] cleanup";

  if (v.mode === "save_projection") {
    if (v.lockHolder !== "none") {
      return `Lock held by ${v.lockHolder} (${v.wPc[v.lockHolder]}, rev=${v.projectRev}, home=${v.homeFile})`;
    }
    if (v.wPc.w1 === "done_late_conflict" || v.wPc.w2 === "done_late_conflict") {
      return `Late conflict saved project rev=${v.projectRev} (home=${v.homeFile}, review=${v.reviewStaged})`;
    }
    if (v.wPc.w1 === "done_early_conflict" || v.wPc.w2 === "done_early_conflict") {
      return `Early conflict rejected unsaved (rev=${v.projectRev}, home=${v.homeFile})`;
    }
    if (v.reconciledFromDefaults) {
      return `Reconciled home=${v.homeFile} from defaults (files=${v.stateFiles}, defaults=${v.stateDefaults})`;
    }
    return `Idle (rev=${v.projectRev}, home=${v.homeFile}, files=${v.stateFiles})`;
  }

  if (!v.mounted) {
    const inFlight = v.effPc[1] === "fetching_creds" || v.effPc[2] === "fetching_creds";
    return inFlight ? "Panel unmounted while loadCredentials still in flight" : "Panel unmounted";
  }
  if (v.effPc[1] === "fetching_creds" || v.effPc[2] === "fetching_creds") {
    const active = v.effPc[1] === "fetching_creds" ? 1 : 2;
    return `Snapshot loaded; loadCredentials in flight (current=${v.effCurrent[active]})`;
  }
  if (v.effPc[1] === "fetching_snap" || v.effPc[2] === "fetching_snap") {
    return `Tab=${v.uiTab}; fetching initial snapshot (gen=${v.effGen})`;
  }
  if (v.uiLoadError) return `Tab=${v.uiTab}; load error displayed`;
  return `Tab=${v.uiTab} (snap=${v.uiSnap}, creds=${v.uiCreds})`;
};

export const group = (v) => {
  if (
    v.doubleCommitSameRev ||
    v.earlyConflictMutatedProject ||
    v.lateConflictHidSave ||
    v.falseConflictAfterReconcile ||
    v.staleSnapPublished ||
    v.staleCredsPublished ||
    v.mountedCredsErrorSwallowed
  ) {
    return "error";
  }
  if (v.mode === "save_projection") {
    if (
      v.wPc.w1 === "done_early_conflict" ||
      v.wPc.w2 === "done_early_conflict" ||
      v.wPc.w1 === "done_late_conflict" ||
      v.wPc.w2 === "done_late_conflict" ||
      v.wPc.w1 === "done_rev_conflict" ||
      v.wPc.w2 === "done_rev_conflict"
    ) {
      return "conflict";
    }
    return v.lockHolder === "none" ? "idle" : "active";
  }
  if (!v.mounted) return "conflict";
  if (v.effPc[1] === "fetching_snap" || v.effPc[2] === "fetching_snap" ||
      v.effPc[1] === "fetching_creds" || v.effPc[2] === "fetching_creds") {
    return "active";
  }
  return "idle";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "ExternalManualHomeEdit":
      return "external user manually edits Desktop agent.cordis.yml";
    case "UserReconcileFromDefaults":
      return `user copies .openquantum-defaults (${to.homeFile}) into Desktop home file`;
    case "WriterRefreshRev":
      return `idle writer refreshes project revision to rev=${to.projectRev}`;
    case "WriterAcquireAndPhase1":
      return to.lockHolder !== "none"
        ? `${to.lockHolder} acquires withFileLock -> Phase 1 accepts home=${to.homeFile} in {files, defaults}`
        : "Phase 1 detects manual Desktop edit -> throws DesktopPresetConflictError(projectSaved=false)";
    case "WriterMutateProject":
      return to.lockHolder !== "none"
        ? `${to.lockHolder} passes revision CAS -> writes project rev=${to.projectRev}`
        : "stale revision rejected -> throws ProjectSettingsConflictError";
    case "WriterPhase2Synchronize":
      return to.falseConflictAfterReconcile
        ? "Phase 2 writeManagedHomeFiles rejects reconciled defaults (only checks state.files) -> spurious projectSaved=true conflict!"
        : to.wPc.w1 === "done_late_conflict" || to.wPc.w2 === "done_late_conflict"
          ? "Phase 2 detects concurrent home edit -> preserves manual file, stages review, throws projectSaved=true, client reloads"
          : `Phase 2 syncs Desktop home=${to.homeFile} and state.files=${to.stateFiles}`;
    case "SwitchTab":
      return `user switches tab to ${to.uiTab} (runs previous effect cleanup)`;
    case "UnmountPanel":
      return "CapabilitySettingsSection unmounts -> effect cleanup sets current=false";
    case "EffectSnapshotResolve":
      return to.uiSnap === "loaded"
        ? "projectRequest(snapshot) resolves while current=true -> setSnapshot(next), starts loadCredentials()"
        : "projectRequest(snapshot) resolves after current=false -> safely ignored";
    case "ReactCommitSnapshotCleanup":
      return "React commits setSnapshot(next) -> [snapshot] dependency change runs cleanup current=false!";
    case "EffectSnapshotReject":
      return to.uiLoadError
        ? "projectRequest(snapshot) rejects while current=true -> setError()"
        : "projectRequest(snapshot) rejects after current=false -> safely ignored";
    case "ExplicitReloadCreds":
      return "explicit reload()/save completes and publishes fresh credentials";
    case "EffectCredsResolve":
      return to.staleCredsPublished
        ? "loadCredentials() resolves without checking current/mounted -> publishes stale credentials!"
        : "loadCredentials() resolves and updates credentials";
    case "EffectCredsReject":
      return to.mountedCredsErrorSwallowed
        ? "loadCredentials() rejects while mounted, but current=false dropped setError()!"
        : "loadCredentials() rejects -> setError()";
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
