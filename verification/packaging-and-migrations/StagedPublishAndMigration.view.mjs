export const title = "OpenQuantum One-Time Migrations (F05) and Staged Source/Payload Publish (F06)";

export const colors = {
  idle: "teal",
  active: "blue",
  warning: "orange",
  error: "pink",
  done: "purple",
};

export const state = (v) => {
  if (v.acceptedUnverifiedTarget) return `Accepted unverified target (${v.mode}, target=${v.targetState})`;
  if (v.publishedUnverified) return "Published unverified staging dir";
  if (v.overwroteUnknownTarget) return "Overwrote unknown target";
  if (v.overwroteConflict) return "Overwrote dual-dir/symlink conflict";
  if (v.mutatedBeforeBackup) return "Replaced config before backup";
  if (v.resurrectedOrClobberedCred) return "Resurrected/clobbered credential";
  if (v.sdkCertifiedWithoutVerify) return "SDK certified without verification";
  if (v.pc === "done_ok") {
    if (v.mode === "cred_and_channel") return `F05 ${v.subKind} done`;
    if (v.mode === "pinned_and_payload") return `F06 ${v.pubKind} ready (${v.targetState})`;
    return `${v.mode} done`;
  }
  if (v.pc === "done_failed") return `${v.mode} failed closed`;
  if (v.mode === "desktop_install") {
    return `desktop/install ${v.pc} (target=${v.targetState}, stage=${v.stageState})`;
  }
  if (v.mode === "sdk_source") {
    return `sdk-source ${v.pc} (dir=${v.sdkDir}, marker=${v.sdkMarker})`;
  }
  return `${v.mode} ${v.pc}`;
};

export const group = (v) => {
  if (
    v.acceptedUnverifiedTarget ||
    v.publishedUnverified ||
    v.overwroteUnknownTarget ||
    v.overwroteConflict ||
    v.mutatedBeforeBackup ||
    v.resurrectedOrClobberedCred ||
    v.sdkCertifiedWithoutVerify
  ) {
    return "error";
  }
  if (v.pc === "done_ok") return "done";
  if (v.pc === "done_failed") return "warning";
  if (v.pc === "idle") return "idle";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "PrepPlanAndPrecheck":
      return "planDesktopPreparation validates legacy preset under locks";
    case "PrepWriteDataFiles":
      return "write settings.json, skill-policy.json, backup, and preset";
    case "PrepWriteMarkerLast":
      return "write migration.json strictly last";
    case "PrepCrashBeforeMarker":
      return "crash before writing migration.json";
    case "EnvAdoptStart":
      return "persistDesktopCredentials checks marker & adopts unset native cred";
    case "EnvAdoptWriteMarker":
      return "write .openquantum-credential-migration.json after set";
    case "EnvAdoptCrashBeforeMarker":
      return "crash before credential migration marker write";
    case "EnvUserDeleteAndRerun":
      return "user deletes native cred -> subsequent launch skips .env";
    case "V1CredValidateAndBackup":
      return "validate v1 .credentials.yaml and write verified backup";
    case "V1CredProjectFlat":
      return "atomic flat-ref rewrite after verified backup";
    case "V1CredCrashBeforeProject":
      return "crash after backup before flat-ref rewrite";
    case "CcConnectInspectAndBackup":
      return "check exact managed CC Connect launcher and write backup";
    case "CcConnectReplace":
      return "atomic replace CC Connect launcher after backup";
    case "LearningInspectAndMove":
      return to.pc === "done_failed"
        ? "prepareLearningData fails closed on dual-dir or custom symlink"
        : "prepareLearningData reuses link or moves/creates persistent dir";
    case "LearningCreateSymlink":
      return "chmod(0700) + symlink(persistent, data)";
    case "LearningCrashBeforeSymlink":
      return "crash after rename before symlink creation";
    case "PubInspectExisting":
      return "inspect existing target (reuse valid match, reject unknown/symlink)";
    case "PubStageCopy":
      return "copy/fetch into isolated temporary staging directory";
    case "PubVerifyStagingOk":
      return "verify staged checkout/payload integrity before rename";
    case "PubStageOrVerifyFail":
      return "staging or verification failed -> clean temp dir";
    case "PubConcurrentTargetAppears":
      return `concurrent actor creates target (${to.targetState})`;
    case "PubRenameToTarget":
      return "atomic rename(staging, target) with EEXIST identity re-check";
    case "DesktopInstCheckExisting":
      return "desktop/install.mjs lstat + verifyExistingPayload initial check (L53-55)";
    case "DesktopInstCopy":
      return "desktop/install.mjs cp(source, staging) (L57)";
    case "DesktopInstConcurrentTarget":
      return `concurrent actor creates payloadRoot (${to.targetState})`;
    case "DesktopInstRename":
      return to.pc === "dinst_verify_existing"
        ? "rename hits EEXIST/ENOTEMPTY -> removes staging & invokes verifyExistingPayload (L60-62)"
        : "rename(staging, payloadRoot) (L58-63)";
    case "DesktopInstVerifyExisting":
      return to.pc === "done_failed"
        ? "verifyExistingPayload rejects foreign/tampered/symlink payloadRoot (L23-47, L62)"
        : "verifyExistingPayload confirms matching identity on payloadRoot (L23-47, L62)";
    case "DesktopInstExecPayload":
      return to.acceptedUnverifiedTarget
        ? "execFile(payloadRoot/runtimes/bin/node, ...) runs UNVERIFIED payload (L65-66)"
        : "execFile(payloadRoot/runtimes/bin/node, prepare-installed-desktop.mjs) (L65-66)";
    case "SdkCheckExists":
      return "prepareSdkSource fs.access(directory) (existing dir skips clone)";
    case "SdkCloneAndRename":
      return "clone to pending and rename(pending, directory) (still uncertified)";
    case "SdkCloneFail":
      return "SDK clone failed -> clean pending";
    case "SdkCrashAfterRename":
      return "crash after rename before verify/marker (remains uncertified)";
    case "SdkVerifyCheckout":
      return "verify origin, HEAD, clean status, submodules, snapshot";
    case "SdkWriteMarker":
      return "write openquantum-source.json strictly after verification";
    case "Done":
      return "terminal state";
    default:
      return action;
  }
};
