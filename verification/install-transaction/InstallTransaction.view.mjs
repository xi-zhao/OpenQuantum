export const title = "OpenQuantum Desktop Install Transaction and WRITER_GATE";

export const colors = {
  idle: "teal",
  active: "blue",
  recovery: "orange",
  error: "pink",
};

export const state = (v) => {
  if (v.armedBeforeRegister) return "WRITER_GATE armed before registration";
  if (v.mutatedBeforeRecord) return "Target mutated before write-ahead journal";
  if (v.rollbackWithActiveWriter) return "Rollback ran with active/unverified writer";
  if (v.inMemoryRollbackAfterPersistErr) return "In-memory rollback after persist failure";
  if (v.rolledBackAfterCommit) return "Committed transaction rolled back";
  if (v.pc === "done_committed") return "Committed and cleaned";
  if (v.pc === "done_rolled_back") return "Rolled back to original state";
  if (v.pc === "blocked_recovery") return "Recovery blocked safely (pending inspection)";
  if (v.pc === "crashed") return "Process crashed (durable journal on disk)";
  if (v.pc.startsWith("rb_")) return "Rolling back transaction";
  if (v.pc === "writer_armed") return "WRITER_GATE armed and running";
  if (v.pc === "writer_spawned") return "WRITER_GATE spawned (unarmed)";
  if (v.pc === "init") return "Idle";
  return `Installing (${v.pc})`;
};

export const group = (v) => {
  if (
    v.armedBeforeRegister ||
    v.mutatedBeforeRecord ||
    v.rollbackWithActiveWriter ||
    v.inMemoryRollbackAfterPersistErr ||
    v.rolledBackAfterCommit
  ) {
    return "error";
  }
  if (v.pc === "init" || v.pc === "done_committed" || v.pc === "done_rolled_back") return "idle";
  if (v.pc === "crashed" || v.pc === "blocked_recovery" || v.pc.startsWith("rb_")) return "recovery";
  return "active";
};

export const step = (action, _from, to) => {
  switch (action) {
    case "BeginMkdirBackups":
      return "begin() creates backups directory";
    case "BeginPersistJournal":
      return "begin() persists initial pending journal";
    case "CaptureFileOk":
      return "capture() writes backup blob and persists file entry";
    case "CaptureFilePersistFail":
      return "capture() journal persist fails (persistenceFailed=true)";
    case "MutateCapturedFile":
      return "installer writes modified content to captured file";
    case "DetachPersistRecord":
      return "detachDirectory() persists detached entry before rename";
    case "DetachRenameToBackup":
      return "detachDirectory() renames node_modules into backups";
    case "InstallNewNodeModules":
      return "installer populates new node_modules directory";
    case "RunWriterSpawn":
      return to.writerPosix
        ? "runWriter() spawns unarmed WRITER_GATE (POSIX group)"
        : "runWriter() spawns unarmed WRITER_GATE (Windows non-group)";
    case "RunWriterRegister":
      return "runWriter() persists writer PID/group in journal.writers";
    case "RunWriterArm":
      return "runWriter() sends IPC message and arms WRITER_GATE";
    case "RunWriterRegisterFail":
      return "runWriter() persist fails and disconnects unarmed gate";
    case "WriterCloseClean":
      return "WRITER_GATE writer exits cleanly";
    case "WriterCloseUnverifiableWindows":
      return "Windows writer interrupted; descendants unverified so recovery blocks";
    case "RunWriterUnregister":
      return "runWriter() removes exited writer from journal.writers";
    case "CommitPersist":
      return "commit() persists status=committed";
    case "CleanBackups":
      return "clean() removes backups directory";
    case "CleanJournal":
      return "clean() removes durable journal";
    case "OpFailStartRollback":
      return to.pc === "blocked_recovery"
        ? "operation fails; rollback blocked safely"
        : "operation fails; in-process rollback begins";
    case "RollbackRestoreDetached":
      return "restoreDetached() restores original node_modules";
    case "RollbackPopDetached":
      return "rollback() persists journal after detached restore";
    case "RollbackRestoreFile":
      return "restoreLeaf() restores original captured file";
    case "RollbackPopFile":
      return "rollback() persists journal after file restore";
    case "RollbackMarkRolledBack":
      return "rollback() persists status=rolled-back";
    case "ProcessCrash":
      return "installer process crashes";
    case "RecoverStart":
      return `fresh process runs recover() -> ${to.pc}`;
    case "Done":
      return "terminal state";
    default:
      return action;
  }
};
