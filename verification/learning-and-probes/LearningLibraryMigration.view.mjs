export const title = "OpenQuantum Learning Library Migration and Bridge Sync (L02)";

export const colors = {
  idle: "teal",
  active: "blue",
  deleted: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.resurrectedDeletedCourse) return "Stale tab resurrected user-deleted course";
  if (v.resurrectedCompletedDoc) return "Resurrected deleted migrated document";
  if (v.resurrectedDeletedFolder) return "Recreated deleted migration folder";
  if (v.overwroteUserFolderMove) return "Resumed migration overwrote user folder move";
  if (v.replayedOntoDivergedSession) return "Replayed records onto diverged server session";
  if (v.savedAcrossEpochChange) return "saveStageData committed across stageDeletionEpoch bump";
  if (v.mode === "doc_session") {
    if (v.docUserDeletedAfterDone) return `Doc deleted after migration (remote=${v.docRemoteExists})`;
    return `Doc migration ${v.docPc} (sess=${v.sessMarker}, recs=${v.sessRemoteRecs}/2)`;
  }
  if (v.mode === "folders") {
    if (v.fldUserDeleted) return `Folder deleted (remote=${v.fldRemoteExists}, done=${v.fldSavedDone})`;
    return `Folder migration ${v.fldPc} (stage=${v.fldStageFolder})`;
  }
  if (v.bridgeUserDeleted) return `Bridge course deleted (epoch=${v.deletionEpoch}, remote=${v.bridgeRemoteExists})`;
  return `Bridge sync (t1=${v.tabPc.t1}, t2=${v.tabPc.t2}, importedKey=${v.storageImportedKey})`;
};

export const group = (v) => {
  if (
    v.resurrectedDeletedCourse ||
    v.resurrectedCompletedDoc ||
    v.resurrectedDeletedFolder ||
    v.overwroteUserFolderMove ||
    v.replayedOntoDivergedSession ||
    v.savedAcrossEpochChange
  ) {
    return "error";
  }
  if (v.bridgeUserDeleted || v.docUserDeletedAfterDone || v.fldUserDeleted) return "deleted";
  if (v.docPc === "done" || v.fldPc === "done" || (v.mode === "bridge_import" && v.tabPc.t1 === "idle" && v.tabPc.t2 === "idle")) {
    return "idle";
  }
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "DocRunStart":
      return to.docMigratedMarker
        ? "migrateLearningLibrary skips already-migrated document"
        : "migrateLearningLibrary checks/copies document to remote";
    case "DocEnsureSession":
      return `session marker set to ${to.sessMarker}`;
    case "DocVerifyPrefix":
      return to.docPc === "failed"
        ? "prefix mismatch aborts session replay"
        : "session record prefix verified";
    case "DocAppendRecord":
      return `appendRecord writes seq ${to.sessRemoteRecs - 1}`;
    case "DocFinishSessionAndDoc":
      return "setSessionStatus completed -> session=done and migrated marker saved";
    case "DocInterrupt":
      return "migration interrupted before completion";
    case "DocServerDiverge":
      return "remote session diverges with newer server record";
    case "DocUserDeleteAfterCompleted":
      return "user deletes course on remote after migration completed";
    case "FldRunStartAndSnapshot":
      return to.fldSavedDone
        ? "migrateLearningFolders respects deleted/done target without recreating"
        : "migrateLearningFolders resolves targetId and saves recovery snapshot";
    case "FldApplyMembershipAndDone":
      return `membership check finished (stage in ${to.fldStageFolder}) -> done=true`;
    case "FldInterrupt":
      return "folder migration interrupted before done";
    case "FldUserDeleteRemote":
      return "user deletes destination folder on remote";
    case "FldUserMoveStage":
      return "user moves course to another folder";
    case "BridgeAcquireMigrationLock":
      return `tab ${to.lockHolder} acquires navigator.locks for migrateBrowserLibrary`;
    case "BridgeReleaseLockAndReadImported":
      return "tab releases navigator.locks, fetches library, reads importedKey outside lock";
    case "BridgeCheckAndStartSave":
      return "tab checks stale in-memory imported Set and starts saveStageData(epoch)";
    case "BridgeCompleteSave":
      return to.resurrectedDeletedCourse
        ? "stale tab saveStageData commits AFTER user delete (RESURRECTION!)"
        : "saveStageData completes or rejects on epoch mismatch";
    case "BridgeUserDeleteCourse":
      return `user deletes imported course (deletionEpoch -> ${to.deletionEpoch})`;
    case "Done":
      return "quiescent state";
    default:
      return action;
  }
};
