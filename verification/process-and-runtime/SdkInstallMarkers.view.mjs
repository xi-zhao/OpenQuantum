export const title = "OpenQuantum SDK Installation Readiness Markers and Group Verification (A04)";

export const colors = {
  idle: "teal",
  active: "blue",
  closing: "orange",
  error: "pink",
};

export const state = (v) => {
  const tag = `${v.kind} (lock=v${v.lockVer})`;
  if (v.publishedStaleGroups) return `Stale groups published with lock marker (${tag})`;
  if (v.pc === "crashed") return `Crashed (${tag}, art=${v.artifactState}, ready=${v.publishedReady})`;
  if (v.pc === "failed") return `Failed (${tag}, art=${v.artifactState})`;
  if (v.pc === "done") return `Prepared (${tag}, groups=[${v.artifactGroups.join(",")}])`;
  if (v.pc === "idle") return `Idle (${tag}, art=${v.artifactState})`;
  return `${v.pc} (${tag}, art=${v.artifactState})`;
};

export const group = (v) => {
  if (v.publishedStaleGroups) return "error";
  if (v.pc === "failed" || v.pc === "crashed") return "closing";
  if (v.pc === "idle" || v.pc === "done") return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "LockDrift":
      return `lockfile/contract changes externally (v1 -> v2)`;
    case "StartSetup":
      return `start ${to.kind} setup (req=[${to.reqGroups.join(",")}])`;
    case "ReusePrepared":
      return to.pc === "done"
        ? `verified prepared env reused (${to.kind})`
        : `reuse verification failed -> remove markers (${to.kind})`;
    case "RemoveOldMarkersBeforeMutate":
      return `remove old ready/group marker before mutating (${to.kind})`;
    case "StartSyncOrBuild":
      return `begin uv sync / cmake build / lake build (${to.kind})`;
    case "FinishSyncOrBuild":
      return `sync/build wrote files (unverified, ${to.kind})`;
    case "SyncOrBuildFail":
      return `sync/build failed or cancelled (${to.kind})`;
    case "VerifyBuild":
      return to.pc === "failed"
        ? `verification or lock-drift check rejected (${to.kind})`
        : `verification passed -> atomic marker publish (${to.kind})`;
    case "EnvStorePublishLockMarker":
      return "env-store atomically publishes openquantum-lock.sha256 LAST";
    case "AlgorithmPublishLegacyMarker":
      return "algorithm setup publishes legacy openquantum-lock.sha256 for full groups";
    case "LeanReleaseGuard":
      return "Lean setup finally removes .openquantum-preparing guard";
    case "HardCrash":
      return `hard crash (SIGKILL) during ${to.kind} setup`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
