---------------------- MODULE InstallTransaction ------------------------
(*
 * Formal model of OpenQuantum's crash-recoverable Desktop installation
 * transaction and WRITER_GATE subprocess arming protocol
 * (STATE_LIFECYCLES.md protocols F01 + F02).
 *
 * Covered source code (sync commit recorded in verify-install-transaction):
 *   - scripts/lib/desktop-install-transaction.mjs:74-90, 125-149, 183-200,
 *       258-306, 310-464
 *       persist, clean, restoreLeaf, restoreDetached, assertNoWriters,
 *       rollback, recover, WRITER_GATE, begin (capture, detachDirectory,
 *       runWriter, commit, rollback), withDesktopInstall, recoverDesktopInstall
 *
 * Bounds:
 *   - One captured file (fileVal: "orig" | "modified"), one detached
 *     node_modules directory (nmLoc), and one WRITER_GATE subprocess
 *     (nondeterministically POSIX process-group or Windows non-group).
 *   - Up to MaxCrashes = 2 crash/restart recovery cycles (covering crashes
 *     during begin, detach, writer execution, commit/clean, and mid-rollback).
 *
 * Every action maps to one indivisible synchronous/fs-durable step between
 * awaits in scripts/lib/desktop-install-transaction.mjs.
 *)
EXTENDS Naturals

CONSTANTS
  MaxCrashes   \* Default: 2

ProcPcs == {
  "init",
  "begin_mkdir",
  "active",
  "detach_rename",
  "writer_spawned",
  "writer_registered",
  "writer_armed",
  "writer_unregister",
  "commit_clean_backups",
  "commit_clean_journal",
  "rb_restore_detached",
  "rb_pop_detached",
  "rb_restore_file",
  "rb_pop_file",
  "rb_mark_rolled_back",
  "rb_clean_backups",
  "rb_clean_journal",
  "crashed",
  "blocked_recovery",
  "done_committed",
  "done_rolled_back"
}

JournalStatuses == {"none", "pending", "committed", "rolled-back"}
FileVals == {"orig", "modified"}
NmLocs == {"at_target_orig", "at_backup_orig", "at_target_new"}
WriterGates == {"none", "unarmed", "armed_running", "exited"}

VARIABLES
  \* Process control & crash budget
  pc,                     \* ProcPcs: active installer/recoverer program counter
  crashes,                \* 0..MaxCrashes: process crashes injected so far
  persistenceFailed,      \* BOOLEAN: begin()'s in-memory persistenceFailed flag (L334)

  \* On-disk target state
  fileVal,                \* FileVals: captured target file content
  nmLoc,                  \* NmLocs: detached node_modules directory location

  \* On-disk durable transaction state (.openquantum/desktop-install-journal.json & backups)
  backupDirExists,        \* BOOLEAN: BACKUPS directory exists
  backupFileExists,       \* BOOLEAN: captured file backup blob exists in BACKUPS
  journalExists,          \* BOOLEAN: JOURNAL file exists
  journalStatus,          \* JournalStatuses: durable journal.status
  journalHasFile,         \* BOOLEAN: file capture entry present in journal.entries
  journalHasDetached,     \* BOOLEAN: detached node_modules entry present in journal.entries
  journalHasWriter,       \* BOOLEAN: writer registration present in journal.writers
  journalWriterGroup,     \* BOOLEAN: writer.group (TRUE on POSIX, FALSE on Windows)

  \* In-memory operation progress (lost on crash)
  opCapturedFile,         \* BOOLEAN: capture() completed in current process
  opDetachedNm,           \* BOOLEAN: detachDirectory() completed in current process
  opRanWriter,            \* BOOLEAN: runWriter() already ran in current process

  \* WRITER_GATE child process state (L310-328, L392-423)
  writerGate,             \* WriterGates
  writerPosix,            \* BOOLEAN: detached process-group flag for spawned WRITER_GATE
  writerCleanExit,        \* BOOLEAN: child exited cleanly without signal/maxBuffer failure

  \* Ghost safety latches
  armedBeforeRegister,    \* BOOLEAN: WRITER_GATE armed before journal.writers persisted
  mutatedBeforeRecord,    \* BOOLEAN: target mutated before write-ahead record durable
  rollbackWithActiveWriter, \* BOOLEAN: rollback mutated disk while writer alive or Windows unverified
  inMemoryRollbackAfterPersistErr, \* BOOLEAN: process ran rollback after persistenceFailed=TRUE
  rolledBackAfterCommit   \* BOOLEAN: rollback ran after status="committed" was durable

vars == <<
  pc, crashes, persistenceFailed,
  fileVal, nmLoc,
  backupDirExists, backupFileExists, journalExists, journalStatus,
  journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
  opCapturedFile, opDetachedNm, opRanWriter,
  writerGate, writerPosix, writerCleanExit,
  armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
  inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
>>

WriterUnverifiedOrAlive ==
  \/ writerGate \in {"unarmed", "armed_running"}
  \/ (journalHasWriter /\ ~journalWriterGroup)

Init ==
  /\ pc = "init"
  /\ crashes = 0
  /\ persistenceFailed = FALSE
  /\ fileVal = "orig"
  /\ nmLoc = "at_target_orig"
  /\ backupDirExists = FALSE
  /\ backupFileExists = FALSE
  /\ journalExists = FALSE
  /\ journalStatus = "none"
  /\ journalHasFile = FALSE
  /\ journalHasDetached = FALSE
  /\ journalHasWriter = FALSE
  /\ journalWriterGroup = FALSE
  /\ opCapturedFile = FALSE
  /\ opDetachedNm = FALSE
  /\ opRanWriter = FALSE
  /\ writerGate = "none"
  /\ writerPosix = TRUE
  /\ writerCleanExit = FALSE
  /\ armedBeforeRegister = FALSE
  /\ mutatedBeforeRecord = FALSE
  /\ rollbackWithActiveWriter = FALSE
  /\ inMemoryRollbackAfterPersistErr = FALSE
  /\ rolledBackAfterCommit = FALSE

\* ---------------------------------------------------------------------------
\* 1. Transaction start: begin(root) (L330-338)
\* ---------------------------------------------------------------------------

\* L331: mkdir(BACKUPS)
BeginMkdirBackups ==
  /\ pc = "init"
  /\ backupDirExists' = TRUE
  /\ pc' = "begin_mkdir"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L333: persist(root, { status: "pending", entries: [], writers: [] })
BeginPersistJournal ==
  /\ pc = "begin_mkdir"
  /\ journalExists' = TRUE
  /\ journalStatus' = "pending"
  /\ pc' = "active"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* ---------------------------------------------------------------------------
\* 2. Write-ahead capture, detachDirectory, and target mutations (L350-391)
\* ---------------------------------------------------------------------------

\* L352-357: capture() snapshots file into BACKUPS and persists journal entry
CaptureFileOk ==
  /\ pc = "active"
  /\ ~opCapturedFile
  /\ ~journalHasFile
  /\ backupFileExists' = TRUE
  /\ journalHasFile' = TRUE
  /\ opCapturedFile' = TRUE
  /\ UNCHANGED <<
       pc, crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, journalExists, journalStatus,
       journalHasDetached, journalHasWriter, journalWriterGroup,
       opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L336-338: save() throws during capture -> persistenceFailed = TRUE, L431 blocks in-memory rollback
CaptureFilePersistFail ==
  /\ pc = "active"
  /\ ~opCapturedFile
  /\ ~journalHasFile
  /\ backupFileExists' = TRUE
  /\ persistenceFailed' = TRUE
  /\ pc' = "blocked_recovery"
  /\ UNCHANGED <<
       crashes, fileVal, nmLoc,
       backupDirExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* Operation writes modified content to the captured file
MutateCapturedFile ==
  /\ pc = "active"
  /\ opCapturedFile
  /\ fileVal = "orig"
  /\ mutatedBeforeRecord' = (mutatedBeforeRecord \/ ~journalHasFile \/ ~backupFileExists)
  /\ fileVal' = "modified"
  /\ UNCHANGED <<
       pc, crashes, persistenceFailed, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L380-389: detachDirectory() persists { kind: "detached", existed: TRUE } BEFORE rename
DetachPersistRecord ==
  /\ pc = "active"
  /\ ~opDetachedNm
  /\ ~journalHasDetached
  /\ journalHasDetached' = TRUE
  /\ pc' = "detach_rename"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L390: rename(node_modules, BACKUPS/<uuid>.directory)
DetachRenameToBackup ==
  /\ pc = "detach_rename"
  /\ nmLoc = "at_target_orig"
  /\ mutatedBeforeRecord' = (mutatedBeforeRecord \/ ~journalHasDetached)
  /\ nmLoc' = "at_backup_orig"
  /\ opDetachedNm' = TRUE
  /\ pc' = "active"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* Operation writes a new node_modules directory after detachDirectory() completed
InstallNewNodeModules ==
  /\ pc = "active"
  /\ opDetachedNm
  /\ nmLoc = "at_backup_orig"
  /\ nmLoc' = "at_target_new"
  /\ UNCHANGED <<
       pc, crashes, persistenceFailed, fileVal,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* ---------------------------------------------------------------------------
\* 3. WRITER_GATE subprocess lifecycle (F02: L310-328, L392-423)
\* ---------------------------------------------------------------------------

\* L394-395: spawn WRITER_GATE unarmed on either POSIX (group=TRUE) or Windows (group=FALSE)
RunWriterSpawn(posix) ==
  /\ pc = "active"
  /\ ~opRanWriter
  /\ writerGate = "none"
  /\ posix \in {TRUE, FALSE}
  /\ writerGate' = "unarmed"
  /\ writerPosix' = posix
  /\ writerCleanExit' = FALSE
  /\ pc' = "writer_spawned"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L411: durably persist { pid, group } in journal.writers BEFORE child.send()
RunWriterRegister ==
  /\ pc = "writer_spawned"
  /\ writerGate = "unarmed"
  /\ journalHasWriter' = TRUE
  /\ journalWriterGroup' = writerPosix
  /\ pc' = "writer_registered"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L412 + L319-321: send IPC message to WRITER_GATE, which sets armed=true and spawns writer
RunWriterArm ==
  /\ pc = "writer_registered"
  /\ writerGate = "unarmed"
  /\ armedBeforeRegister' = (armedBeforeRegister \/ ~journalExists \/ ~journalHasWriter)
  /\ writerGate' = "armed_running"
  /\ pc' = "writer_armed"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerPosix, writerCleanExit,
       mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L411 save() fails -> finally disconnects unarmed child (L316: !armed -> exit 0),
\* persistenceFailed = TRUE blocks in-memory rollback (L431).
RunWriterRegisterFail ==
  /\ pc = "writer_spawned"
  /\ writerGate = "unarmed"
  /\ writerGate' = "exited"
  /\ persistenceFailed' = TRUE
  /\ pc' = "blocked_recovery"
  /\ UNCHANGED <<
       crashes, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L322-326 + L413-415: writer finishes cleanly (code 0 or clean non-zero without signal/failure)
WriterCloseClean ==
  /\ pc = "writer_armed"
  /\ writerGate = "armed_running"
  /\ writerGate' = "exited"
  /\ writerCleanExit' = TRUE
  /\ pc' = "writer_unregister"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerPosix,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L414-415: on Windows (group=FALSE) with maxBuffer/signal failure, parent throws BEFORE
\* removing writer from journal.writers; rollback then hits assertNoWriters (L261) and stays pending.
WriterCloseUnverifiableWindows ==
  /\ pc = "writer_armed"
  /\ writerGate = "armed_running"
  /\ ~writerPosix
  /\ writerGate' = "exited"
  /\ writerCleanExit' = FALSE
  /\ pc' = "blocked_recovery"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerPosix,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L416: remove finished writer from journal.writers and continue installation
RunWriterUnregister ==
  /\ pc = "writer_unregister"
  /\ writerGate = "exited"
  /\ writerCleanExit
  /\ journalHasWriter' = FALSE
  /\ opRanWriter' = TRUE
  /\ pc' = "active"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalWriterGroup,
       opCapturedFile, opDetachedNm,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* ---------------------------------------------------------------------------
\* 4. Commit and clean (L429, L84-90)
\* ---------------------------------------------------------------------------

\* L429: commit() checks assertNoWriters then persists status = "committed"
CommitPersist ==
  /\ pc = "active"
  /\ ~journalHasWriter
  /\ journalStatus = "pending"
  /\ journalStatus' = "committed"
  /\ pc' = "commit_clean_backups"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L85-86: clean() removes BACKUPS before removing JOURNAL
CleanBackups ==
  /\ pc \in {"commit_clean_backups", "rb_clean_backups"}
  /\ backupDirExists' = FALSE
  /\ backupFileExists' = FALSE
  /\ pc' = IF pc = "commit_clean_backups" THEN "commit_clean_journal" ELSE "rb_clean_journal"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L88: clean() removes JOURNAL after BACKUPS are gone
CleanJournal ==
  /\ pc \in {"commit_clean_journal", "rb_clean_journal"}
  /\ journalExists' = FALSE
  /\ journalStatus' = "none"
  /\ journalHasFile' = FALSE
  /\ journalHasDetached' = FALSE
  /\ journalHasWriter' = FALSE
  /\ pc' = IF pc = "commit_clean_journal" THEN "done_committed" ELSE "done_rolled_back"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* ---------------------------------------------------------------------------
\* 5. Operation failure -> in-process rollback (L449-453, L266-285)
\* ---------------------------------------------------------------------------

NextRollbackPc ==
  IF journalHasDetached THEN "rb_restore_detached"
  ELSE IF journalHasFile THEN "rb_restore_file"
  ELSE "rb_mark_rolled_back"

OpFailStartRollback ==
  /\ pc = "active"
  /\ journalStatus = "pending"
  /\ IF persistenceFailed THEN
       /\ pc' = "blocked_recovery"
       /\ UNCHANGED inMemoryRollbackAfterPersistErr
     ELSE IF WriterUnverifiedOrAlive THEN
       /\ pc' = "blocked_recovery"
       /\ UNCHANGED inMemoryRollbackAfterPersistErr
     ELSE
       /\ pc' = NextRollbackPc
       /\ UNCHANGED inMemoryRollbackAfterPersistErr
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       rolledBackAfterCommit
     >>

\* L183-200: restoreDetached() is idempotent whether rename ran or already rolled back
RollbackRestoreDetached ==
  /\ pc = "rb_restore_detached"
  /\ rollbackWithActiveWriter' = (rollbackWithActiveWriter \/ WriterUnverifiedOrAlive)
  /\ inMemoryRollbackAfterPersistErr' = (inMemoryRollbackAfterPersistErr \/ persistenceFailed)
  /\ rolledBackAfterCommit' = (rolledBackAfterCommit \/ journalStatus = "committed")
  /\ nmLoc' = "at_target_orig"
  /\ pc' = "rb_pop_detached"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord
     >>

\* L276-278: persist reduced entries after restoreDetached()
RollbackPopDetached ==
  /\ pc = "rb_pop_detached"
  /\ journalHasDetached' = FALSE
  /\ pc' = IF journalHasFile THEN "rb_restore_file" ELSE "rb_mark_rolled_back"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L125-149: restoreLeaf() restores file from durable backup blob
RollbackRestoreFile ==
  /\ pc = "rb_restore_file"
  /\ backupFileExists
  /\ rollbackWithActiveWriter' = (rollbackWithActiveWriter \/ WriterUnverifiedOrAlive)
  /\ inMemoryRollbackAfterPersistErr' = (inMemoryRollbackAfterPersistErr \/ persistenceFailed)
  /\ rolledBackAfterCommit' = (rolledBackAfterCommit \/ journalStatus = "committed")
  /\ fileVal' = "orig"
  /\ pc' = "rb_pop_file"
  /\ UNCHANGED <<
       crashes, persistenceFailed, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord
     >>

\* L276-278: persist reduced entries after restoreLeaf()
RollbackPopFile ==
  /\ pc = "rb_pop_file"
  /\ journalHasFile' = FALSE
  /\ pc' = "rb_mark_rolled_back"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* L280-281: persist status = "rolled-back" before clean()
RollbackMarkRolledBack ==
  /\ pc = "rb_mark_rolled_back"
  /\ journalStatus' = "rolled-back"
  /\ pc' = "rb_clean_backups"
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* ---------------------------------------------------------------------------
\* 6. Process crash and subsequent recover(root) (L287-306, L313-317)
\* ---------------------------------------------------------------------------

\* Crash at any non-terminal point; WRITER_GATE disconnect handler (L313-317) fires:
\*   - unarmed: exits cleanly (L316)
\*   - armed on POSIX: SIGKILLs entire process group (L315) -> exited
\*   - armed on Windows: cannot kill group; writer may keep running or exit later
ProcessCrash ==
  /\ crashes < MaxCrashes
  /\ pc \notin {"init", "crashed", "blocked_recovery", "done_committed", "done_rolled_back"}
  /\ crashes' = crashes + 1
  /\ pc' = "crashed"
  /\ persistenceFailed' = FALSE
  /\ opCapturedFile' = FALSE
  /\ opDetachedNm' = FALSE
  /\ opRanWriter' = FALSE
  /\ writerGate' =
       IF writerGate = "unarmed" THEN "exited"
       ELSE IF writerGate = "armed_running" /\ writerPosix THEN "exited"
       ELSE writerGate
  /\ UNCHANGED <<
       fileVal, nmLoc,
       backupDirExists, backupFileExists, journalExists, journalStatus,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

\* Fresh process invokes recover(root) after a crash (L287-306)
RecoverStart ==
  /\ pc = "crashed"
  /\ IF ~journalExists THEN
       \* L292-298: no durable journal; only empty/journal.next backups can be removed
       /\ IF backupDirExists /\ ~backupFileExists /\ nmLoc # "at_backup_orig" THEN
            /\ backupDirExists' = FALSE
            /\ pc' = "done_rolled_back"
          ELSE IF ~backupDirExists THEN
            /\ pc' = "done_rolled_back"
            /\ UNCHANGED backupDirExists
          ELSE
            /\ pc' = "blocked_recovery"
            /\ UNCHANGED backupDirExists
       /\ UNCHANGED <<journalStatus>>
     ELSE IF WriterUnverifiedOrAlive THEN
       \* L302 -> L258-263: assertNoWriters blocks recovery while writer alive or Windows !group
       /\ pc' = "blocked_recovery"
       /\ UNCHANGED <<backupDirExists, journalStatus>>
     ELSE IF journalStatus = "pending" THEN
       \* L303: pending journal -> idempotent rollback from durable entries
       /\ pc' = NextRollbackPc
       /\ UNCHANGED <<backupDirExists, journalStatus>>
     ELSE IF journalStatus = "committed" THEN
       \* L304: committed journal -> clean backups & journal without rolling back
       /\ pc' = IF backupDirExists THEN "commit_clean_backups" ELSE "commit_clean_journal"
       /\ UNCHANGED <<backupDirExists, journalStatus>>
     ELSE
       \* L304: rolled-back journal -> finish clean
       /\ pc' = IF backupDirExists THEN "rb_clean_backups" ELSE "rb_clean_journal"
       /\ UNCHANGED <<backupDirExists, journalStatus>>
  /\ UNCHANGED <<
       crashes, persistenceFailed, fileVal, nmLoc,
       backupFileExists, journalExists,
       journalHasFile, journalHasDetached, journalHasWriter, journalWriterGroup,
       opCapturedFile, opDetachedNm, opRanWriter,
       writerGate, writerPosix, writerCleanExit,
       armedBeforeRegister, mutatedBeforeRecord, rollbackWithActiveWriter,
       inMemoryRollbackAfterPersistErr, rolledBackAfterCommit
     >>

Done ==
  /\ pc \in {"blocked_recovery", "done_committed", "done_rolled_back"}
  /\ UNCHANGED vars

Next ==
  \/ BeginMkdirBackups
  \/ BeginPersistJournal
  \/ CaptureFileOk
  \/ CaptureFilePersistFail
  \/ MutateCapturedFile
  \/ DetachPersistRecord
  \/ DetachRenameToBackup
  \/ InstallNewNodeModules
  \/ \E posix \in {TRUE, FALSE} : RunWriterSpawn(posix)
  \/ RunWriterRegister
  \/ RunWriterArm
  \/ RunWriterRegisterFail
  \/ WriterCloseClean
  \/ WriterCloseUnverifiableWindows
  \/ RunWriterUnregister
  \/ CommitPersist
  \/ CleanBackups
  \/ CleanJournal
  \/ OpFailStartRollback
  \/ RollbackRestoreDetached
  \/ RollbackPopDetached
  \/ RollbackRestoreFile
  \/ RollbackPopFile
  \/ RollbackMarkRolledBack
  \/ ProcessCrash
  \/ RecoverStart
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ pc \in ProcPcs
  /\ crashes \in 0..MaxCrashes
  /\ persistenceFailed \in BOOLEAN
  /\ fileVal \in FileVals
  /\ nmLoc \in NmLocs
  /\ backupDirExists \in BOOLEAN
  /\ backupFileExists \in BOOLEAN
  /\ journalExists \in BOOLEAN
  /\ journalStatus \in JournalStatuses
  /\ journalHasFile \in BOOLEAN
  /\ journalHasDetached \in BOOLEAN
  /\ journalHasWriter \in BOOLEAN
  /\ journalWriterGroup \in BOOLEAN
  /\ opCapturedFile \in BOOLEAN
  /\ opDetachedNm \in BOOLEAN
  /\ opRanWriter \in BOOLEAN
  /\ writerGate \in WriterGates
  /\ writerPosix \in BOOLEAN
  /\ writerCleanExit \in BOOLEAN
  /\ armedBeforeRegister \in BOOLEAN
  /\ mutatedBeforeRecord \in BOOLEAN
  /\ rollbackWithActiveWriter \in BOOLEAN
  /\ inMemoryRollbackAfterPersistErr \in BOOLEAN
  /\ rolledBackAfterCommit \in BOOLEAN

\* Property 1 (F02): WRITER_GATE never arms before its PID/group is durably in journal.writers.
WriterRegisteredBeforeArmed ==
  ~armedBeforeRegister /\ (writerGate = "armed_running" => journalHasWriter)

\* Property 2 (F01): No captured file or detached node_modules is mutated before its durable write-ahead entry.
NoMutationBeforeWriteAheadRecord ==
  ~mutatedBeforeRecord

\* Property 3 (F01+F02): Rollback never restores targets while a writer is alive or Windows descendants are unverified.
NoRollbackWithActiveOrUnverifiableWriters ==
  ~rollbackWithActiveWriter

\* Property 4 (F01): A process whose save() failed never runs in-memory rollback over the durable journal.
PersistenceFailureNeverRollsBackInMemory ==
  ~inMemoryRollbackAfterPersistErr

\* Property 5 (F01): Completing rollback or crash recovery leaves original targets intact and transaction artifacts cleaned.
RecoveryRestoresOriginalState ==
  pc = "done_rolled_back" =>
    /\ fileVal = "orig"
    /\ nmLoc = "at_target_orig"
    /\ ~journalExists
    /\ ~backupDirExists

\* Property 6 (F01): Once committed durably, a crash and recovery never rolls back committed changes.
CommittedNeverRolledBack ==
  ~rolledBackAfterCommit /\ (pc = "done_committed" => ~journalExists /\ ~backupDirExists)

=============================================================================
