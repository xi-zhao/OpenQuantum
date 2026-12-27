--------------------- MODULE LearningLibraryMigration ---------------------
(*
 * Formal model of OpenQuantum's Quantum Learning library migration, folder
 * migration recovery snapshot, and embedded OpenMAIC Harness library sync
 * (STATE_LIFECYCLES.md protocol L02).
 *
 * Covered source code (sync commit recorded in verify-learning-and-probes):
 *   - src/learning/library-migration.mjs:1-61
 *       migrateLearningLibrary (L5-35): document copy, per-session
 *       "copying"/"done" markers (L14-16, L31), record prefix verification
 *       (L24), sequential appendRecord with expectedLastSeq (L25-29),
 *       setSessionStatus (L30), completed `migrated` Set marker (L33-34).
 *       migrateLearningFolders (L41-61): saved.done skip (L47), targetId
 *       lookup & partial-delete anti-resurrection (L48-52), recovery snapshot
 *       written right after remote.create (L53-55), membership resume that
 *       preserves user-moved courses (L56-59).
 *   - runtime/openquantum/openmaic-ui/bridge.tsx:18-78
 *       importCourse (L41-49): loadStageData preserve-edits check (L43),
 *       saveStageData(..., stageDeletionEpoch(course.id)) (L46-47).
 *       syncQuantumLibrary (L65-77): navigator.locks.request wrapping
 *       migrateBrowserLibrary (L68), followed OUTSIDE navigator.locks by
 *       request('library') (L69), reading localStorage[importedKey] (L70),
 *       looping await importCourse(course) (L71-73), and writing
 *       localStorage[importedKey] (L74-75).
 *
 * Roles & Bounds:
 *   - Branching at Init via `mode \in {"doc_session", "folders", "bridge_import"}`:
 *     - doc_session: 1 local document + 1 session with 2 records, up to
 *       MaxRuns = 2 serialized runs (interruption possible at every await),
 *       concurrent remote record divergence, and post-completion user deletion.
 *     - folders: 1 local folder + 1 course membership, up to MaxRuns = 2
 *       serialized runs, concurrent user deletion of destination folder and
 *       user moving course to another folder.
 *     - bridge_import: 2 browser tabs (t1, t2) sharing origin localStorage and
 *       remote OpenMAIC DB; navigator.locks serializes migrateBrowserLibrary
 *       (L68) while the Harness import loop (L69-76) runs outside the lock,
 *       with concurrent user deletion bumping stageDeletionEpoch.
 *
 * Every action maps to one indivisible synchronous block between await points
 * in library-migration.mjs and bridge.tsx.
 *)
EXTENDS Naturals

CONSTANTS
  MaxRuns  \* Default: 2

Modes == {"doc_session", "folders", "bridge_import"}
DocPcs == {"idle", "checked_doc", "copied_doc", "session_ready", "appending", "status_set", "done", "failed"}
FolderPcs == {"idle", "listed", "snapshot_saved", "done", "failed"}
Tabs == {"t1", "t2"}
TabPcs == {"idle", "in_lock", "fetched", "loading", "saving", "done", "failed"}
LockHolders == {"none", "t1", "t2"}

VARIABLES
  mode,

  \* Mode A: migrateLearningLibrary (library-migration.mjs:5-35)
  docRuns,                 \* 0..MaxRuns
  docPc,                   \* DocPcs
  docMigratedMarker,       \* BOOLEAN: item.id in localStorage[key]
  docRemoteExists,         \* BOOLEAN: remote document store has course
  docUserDeletedAfterDone, \* BOOLEAN: user deleted course after docMigratedMarker=TRUE
  sessMarker,              \* {"none", "copying", "done"}
  sessRemoteExists,        \* BOOLEAN: remoteRuntime has session
  sessRemoteStatus,        \* {"none", "active", "completed"}
  sessRemoteRecs,          \* 0..2: copied records on remote (local has 2)
  sessRemoteDiverged,      \* BOOLEAN: remote history diverged from local prefix

  \* Mode B: migrateLearningFolders (library-migration.mjs:41-61)
  fldRuns,                 \* 0..MaxRuns
  fldPc,                   \* FolderPcs
  fldSavedTarget,          \* BOOLEAN: recovery snapshot saved with targetId
  fldSavedDone,            \* BOOLEAN: snapshot marked done=TRUE
  fldRemoteExists,         \* BOOLEAN: destination folder currently exists on remote
  fldUserDeleted,          \* BOOLEAN: user deleted destination folder after snapshot/done
  fldStageFolder,          \* {"old", "dest", "other"}: current membership of stage s1
  fldUserMoved,            \* BOOLEAN: user explicitly moved s1 to "other"

  \* Mode C: bridge.tsx syncQuantumLibrary (L41-77)
  lockHolder,              \* LockHolders: navigator.locks('openquantum-library-migration')
  storageImportedKey,      \* BOOLEAN: course c1 recorded in localStorage[importedKey]
  bridgeRemoteExists,      \* BOOLEAN: course c1 currently exists in OpenMAIC DB
  deletionEpoch,           \* 0..2: stageDeletionEpoch(c1)
  bridgeUserDeleted,       \* BOOLEAN: user deleted c1 after it had been imported
  tabPc,                   \* [Tabs -> TabPcs]
  tabLocalImported,        \* [Tabs -> BOOLEAN]: stale in-memory imported.has(c1) read at L70
  tabCapturedEpoch,        \* [Tabs -> 0..2]: stageDeletionEpoch(c1) captured at L46

  \* Ghost safety latches
  replayedOntoDivergedSession, \* BOOLEAN: appendRecord/setSessionStatus ran after prefix divergence
  seqMismatch,                 \* BOOLEAN: appendRecord used wrong expectedLastSeq
  resurrectedCompletedDoc,     \* BOOLEAN: migrateLearningLibrary re-created deleted migrated course
  resurrectedDeletedFolder,    \* BOOLEAN: migrateLearningFolders re-created deleted folder
  overwroteUserFolderMove,     \* BOOLEAN: resumed folder migration overwrote user's new folder choice
  savedAcrossEpochChange,      \* BOOLEAN: saveStageData succeeded despite deletionEpoch drift
  resurrectedDeletedCourse     \* BOOLEAN: stale bridge sync re-created user-deleted imported course

vars == <<
  mode,
  docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
  sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
  fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
  fldStageFolder, fldUserMoved,
  lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
  tabPc, tabLocalImported, tabCapturedEpoch,
  replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
  resurrectedDeletedFolder, overwroteUserFolderMove,
  savedAcrossEpochChange, resurrectedDeletedCourse
>>

Init ==
  /\ mode \in Modes
  /\ docRuns = 0
  /\ docPc = "idle"
  /\ docMigratedMarker = FALSE
  /\ docRemoteExists = FALSE
  /\ docUserDeletedAfterDone = FALSE
  /\ sessMarker = "none"
  /\ sessRemoteExists = FALSE
  /\ sessRemoteStatus = "none"
  /\ sessRemoteRecs = 0
  /\ sessRemoteDiverged = FALSE
  /\ fldRuns = 0
  /\ fldPc = "idle"
  /\ fldSavedTarget = FALSE
  /\ fldSavedDone = FALSE
  /\ fldRemoteExists = FALSE
  /\ fldUserDeleted = FALSE
  /\ fldStageFolder = "old"
  /\ fldUserMoved = FALSE
  /\ lockHolder = "none"
  /\ storageImportedKey = FALSE
  /\ bridgeRemoteExists = FALSE
  /\ deletionEpoch = 0
  /\ bridgeUserDeleted = FALSE
  /\ tabPc = [t \in Tabs |-> "idle"]
  /\ tabLocalImported = [t \in Tabs |-> FALSE]
  /\ tabCapturedEpoch = [t \in Tabs |-> 0]
  /\ replayedOntoDivergedSession = FALSE
  /\ seqMismatch = FALSE
  /\ resurrectedCompletedDoc = FALSE
  /\ resurrectedDeletedFolder = FALSE
  /\ overwroteUserFolderMove = FALSE
  /\ savedAcrossEpochChange = FALSE
  /\ resurrectedDeletedCourse = FALSE

\* ===========================================================================
\* PART 1: migrateLearningLibrary (src/learning/library-migration.mjs:5-35)
\* ===========================================================================

\* L7-12: start run (under navigator.locks), skip if migrated.has(id); else
\* load remote doc and save only if absent.
DocRunStart ==
  /\ mode = "doc_session"
  /\ docPc \in {"idle", "done", "failed"}
  /\ docRuns < MaxRuns
  /\ docRuns' = docRuns + 1
  /\ IF docMigratedMarker THEN
       /\ docPc' = "done"
       /\ UNCHANGED <<docRemoteExists, resurrectedCompletedDoc>>
     ELSE IF ~docRemoteExists THEN
       /\ docRemoteExists' = TRUE
       /\ resurrectedCompletedDoc' = (resurrectedCompletedDoc \/ docUserDeletedAfterDone)
       /\ docPc' = "copied_doc"
     ELSE
       /\ docPc' = "copied_doc"
       /\ UNCHANGED <<docRemoteExists, resurrectedCompletedDoc>>
  /\ UNCHANGED <<
       mode, docMigratedMarker, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedDeletedFolder,
       overwroteUserFolderMove, savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L13-21: check remote session + sessionKey marker; skip if existing & marker # "copying";
\* otherwise mark "copying" BEFORE createSession({ status: "active" }).
DocEnsureSession ==
  /\ mode = "doc_session"
  /\ docPc = "copied_doc"
  /\ IF sessRemoteExists /\ sessMarker # "copying" THEN
       \* Session already migrated or pre-existed on server -> finish document
       /\ docMigratedMarker' = TRUE
       /\ docPc' = "done"
       /\ UNCHANGED <<sessMarker, sessRemoteExists, sessRemoteStatus>>
     ELSE
       /\ sessMarker' = "copying"
       /\ sessRemoteExists' = TRUE
       /\ sessRemoteStatus' = IF ~sessRemoteExists THEN "active" ELSE sessRemoteStatus
       /\ docPc' = "session_ready"
       /\ UNCHANGED docMigratedMarker
  /\ UNCHANGED <<
       mode, docRuns, docRemoteExists, docUserDeletedAfterDone,
       sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L22-24: read local & remote records and verify prefix match before appending.
DocVerifyPrefix ==
  /\ mode = "doc_session"
  /\ docPc = "session_ready"
  /\ IF sessRemoteDiverged THEN
       docPc' = "failed"
     ELSE
       docPc' = "appending"
  /\ UNCHANGED <<
       mode, docRuns, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L25-29: append next record (0 or 1) with expectedLastSeq = index-1 (or null).
DocAppendRecord ==
  /\ mode = "doc_session"
  /\ docPc = "appending"
  /\ sessRemoteRecs < 2
  /\ replayedOntoDivergedSession' = (replayedOntoDivergedSession \/ sessRemoteDiverged)
  /\ seqMismatch' = (seqMismatch \/ sessRemoteRecs > 1)
  /\ sessRemoteRecs' = sessRemoteRecs + 1
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       resurrectedCompletedDoc, resurrectedDeletedFolder,
       overwroteUserFolderMove, savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L30-34: after all 2 records copied, setSessionStatus("completed"), mark sessionKey="done",
\* and persist docMigratedMarker=TRUE.
DocFinishSessionAndDoc ==
  /\ mode = "doc_session"
  /\ docPc = "appending"
  /\ sessRemoteRecs = 2
  /\ replayedOntoDivergedSession' = (replayedOntoDivergedSession \/ sessRemoteDiverged)
  /\ sessRemoteStatus' = "completed"
  /\ sessMarker' = "done"
  /\ docMigratedMarker' = TRUE
  /\ docPc' = "done"
  /\ UNCHANGED <<
       mode, docRuns, docRemoteExists, docUserDeletedAfterDone,
       sessRemoteExists, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       seqMismatch, resurrectedCompletedDoc, resurrectedDeletedFolder,
       overwroteUserFolderMove, savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* Network failure / tab reload interrupting migration before completion
DocInterrupt ==
  /\ mode = "doc_session"
  /\ docPc \in {"copied_doc", "session_ready", "appending"}
  /\ docPc' = "failed"
  /\ UNCHANGED <<
       mode, docRuns, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* Server history diverges while migration is paused/interrupted (user added new server record)
DocServerDiverge ==
  /\ mode = "doc_session"
  /\ docPc = "failed"
  /\ sessRemoteRecs >= 1
  /\ ~sessRemoteDiverged
  /\ sessRemoteDiverged' = TRUE
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* User deletes remote course AFTER migration wrote the completed marker (L2 comment)
DocUserDeleteAfterCompleted ==
  /\ mode = "doc_session"
  /\ docPc = "done"
  /\ docMigratedMarker
  /\ docRemoteExists
  /\ docRemoteExists' = FALSE
  /\ docUserDeletedAfterDone' = TRUE
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* ===========================================================================
\* PART 2: migrateLearningFolders (src/learning/library-migration.mjs:41-61)
\* ===========================================================================

\* L42-55: list remote folders, skip if saved.done; if !destination && saved.targetId,
\* mark done=TRUE without recreating deleted folder (L51); else create if absent
\* and immediately write recovery snapshot with targetId (L53-55).
FldRunStartAndSnapshot ==
  /\ mode = "folders"
  /\ fldPc \in {"idle", "done", "failed"}
  /\ fldRuns < MaxRuns
  /\ fldRuns' = fldRuns + 1
  /\ IF fldSavedDone THEN
       /\ fldPc' = "done"
       /\ UNCHANGED <<fldSavedTarget, fldSavedDone, fldRemoteExists, resurrectedDeletedFolder>>
     ELSE IF ~fldRemoteExists /\ fldSavedTarget THEN
       \* L51: A destination deleted after a partial migration must stay deleted.
       /\ fldSavedDone' = TRUE
       /\ fldPc' = "done"
       /\ UNCHANGED <<fldSavedTarget, fldRemoteExists, resurrectedDeletedFolder>>
     ELSE IF ~fldRemoteExists THEN
       /\ fldRemoteExists' = TRUE
       /\ resurrectedDeletedFolder' = (resurrectedDeletedFolder \/ fldUserDeleted)
       /\ fldSavedTarget' = TRUE
       /\ fldPc' = "snapshot_saved"
       /\ UNCHANGED fldSavedDone
     ELSE
       /\ fldSavedTarget' = TRUE
       /\ fldPc' = "snapshot_saved"
       /\ UNCHANGED <<fldSavedDone, fldRemoteExists, resurrectedDeletedFolder>>
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldUserDeleted, fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       overwroteUserFolderMove, savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L56-59: move membership only if current memberships still name the old folder;
\* then mark snapshot done=TRUE.
FldApplyMembershipAndDone ==
  /\ mode = "folders"
  /\ fldPc = "snapshot_saved"
  /\ IF fldStageFolder = "old" THEN
       /\ fldStageFolder' = "dest"
       /\ overwroteUserFolderMove' = (overwroteUserFolderMove \/ fldUserMoved)
     ELSE
       UNCHANGED <<fldStageFolder, overwroteUserFolderMove>>
  /\ fldSavedDone' = TRUE
  /\ fldPc' = "done"
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldSavedTarget, fldRemoteExists, fldUserDeleted, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* Failure during setMembership (before done=TRUE written)
FldInterrupt ==
  /\ mode = "folders"
  /\ fldPc = "snapshot_saved"
  /\ fldPc' = "failed"
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* User deletes remote destination folder after partial or full migration
FldUserDeleteRemote ==
  /\ mode = "folders"
  /\ fldPc \in {"failed", "done"}
  /\ fldRemoteExists
  /\ fldRemoteExists' = FALSE
  /\ fldUserDeleted' = TRUE
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* User moves course s1 to "other" folder after an interrupted folder migration
FldUserMoveStage ==
  /\ mode = "folders"
  /\ fldPc = "failed"
  /\ ~fldUserMoved
  /\ fldStageFolder' = "other"
  /\ fldUserMoved' = TRUE
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       lockHolder, storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* ===========================================================================
\* PART 3: bridge.tsx syncQuantumLibrary (runtime/openquantum/openmaic-ui/bridge.tsx:41-77)
\* ===========================================================================

\* L68: acquire navigator.locks('openquantum-library-migration')
BridgeAcquireMigrationLock(t) ==
  /\ mode = "bridge_import"
  /\ tabPc[t] = "idle"
  /\ lockHolder = "none"
  /\ lockHolder' = t
  /\ tabPc' = [tabPc EXCEPT ![t] = "in_lock"]
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L68-70: release navigator.locks, fetch courses from parent, read localStorage[importedKey]
\* OUTSIDE navigator.locks into a tab-local Set `imported`.
BridgeReleaseLockAndReadImported(t) ==
  /\ mode = "bridge_import"
  /\ tabPc[t] = "in_lock"
  /\ lockHolder = t
  /\ lockHolder' = "none"
  /\ tabLocalImported' = [tabLocalImported EXCEPT ![t] = storageImportedKey]
  /\ tabPc' = [tabPc EXCEPT ![t] = "fetched"]
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       storageImportedKey, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L71-73 + L43 + L46: check tab-local `imported.has(c1)` (never re-reads localStorage);
\* if false, await loadStageData(c1); if absent, capture stageDeletionEpoch(c1) at L46
\* and invoke saveStageData(c1, ..., capturedEpoch).
BridgeCheckAndStartSave(t) ==
  /\ mode = "bridge_import"
  /\ tabPc[t] = "fetched"
  /\ IF tabLocalImported[t] THEN
       /\ tabPc' = [tabPc EXCEPT ![t] = "done"]
       /\ UNCHANGED <<storageImportedKey, tabCapturedEpoch>>
     ELSE IF bridgeRemoteExists THEN
       \* L43: existing stage preserved -> returns early, then L74-75 marks importedKey
       /\ storageImportedKey' = TRUE
       /\ tabPc' = [tabPc EXCEPT ![t] = "done"]
       /\ UNCHANGED tabCapturedEpoch
     ELSE
       \* L46: captures CURRENT stageDeletionEpoch(c1) right before saveStageData
       /\ tabCapturedEpoch' = [tabCapturedEpoch EXCEPT ![t] = deletionEpoch]
       /\ tabPc' = [tabPc EXCEPT ![t] = "saving"]
       /\ UNCHANGED storageImportedKey
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, bridgeRemoteExists, deletionEpoch, bridgeUserDeleted,
       tabLocalImported,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

\* L46-48 + L74-75: saveStageData checks expectedDeletionEpoch === deletionEpoch;
\* if stale, returns non-null outcome -> throws without marking importedKey;
\* if matching, persists course c1 to DB and writes localStorage[importedKey].
BridgeCompleteSave(t) ==
  /\ mode = "bridge_import"
  /\ tabPc[t] = "saving"
  /\ IF deletionEpoch # tabCapturedEpoch[t] THEN
       /\ tabPc' = [tabPc EXCEPT ![t] = "failed"]
       /\ UNCHANGED <<
            storageImportedKey, bridgeRemoteExists,
            savedAcrossEpochChange, resurrectedDeletedCourse
          >>
     ELSE
       /\ savedAcrossEpochChange' = (savedAcrossEpochChange \/ (deletionEpoch # tabCapturedEpoch[t]))
       /\ resurrectedDeletedCourse' = (resurrectedDeletedCourse \/ bridgeUserDeleted)
       /\ bridgeRemoteExists' = TRUE
       /\ storageImportedKey' = TRUE
       /\ tabPc' = [tabPc EXCEPT ![t] = "done"]
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, deletionEpoch, bridgeUserDeleted,
       tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove
     >>

\* User deletes imported course c1 in OpenMAIC -> deletes from DB and bumps deletionEpoch
BridgeUserDeleteCourse ==
  /\ mode = "bridge_import"
  /\ bridgeRemoteExists
  /\ deletionEpoch < 2
  /\ bridgeRemoteExists' = FALSE
  /\ deletionEpoch' = deletionEpoch + 1
  /\ bridgeUserDeleted' = TRUE
  /\ UNCHANGED <<
       mode, docRuns, docPc, docMigratedMarker, docRemoteExists, docUserDeletedAfterDone,
       sessMarker, sessRemoteExists, sessRemoteStatus, sessRemoteRecs, sessRemoteDiverged,
       fldRuns, fldPc, fldSavedTarget, fldSavedDone, fldRemoteExists, fldUserDeleted,
       fldStageFolder, fldUserMoved,
       lockHolder, storageImportedKey, tabPc, tabLocalImported, tabCapturedEpoch,
       replayedOntoDivergedSession, seqMismatch, resurrectedCompletedDoc,
       resurrectedDeletedFolder, overwroteUserFolderMove,
       savedAcrossEpochChange, resurrectedDeletedCourse
     >>

Done ==
  /\ CASE mode = "doc_session" -> docPc \in {"idle", "done", "failed"}
       [] mode = "folders" -> fldPc \in {"idle", "done", "failed"}
       [] mode = "bridge_import" -> lockHolder = "none" /\ \A t \in Tabs : tabPc[t] \in {"idle", "done", "failed"}
  /\ UNCHANGED vars

Next ==
  \/ DocRunStart
  \/ DocEnsureSession
  \/ DocVerifyPrefix
  \/ DocAppendRecord
  \/ DocFinishSessionAndDoc
  \/ DocInterrupt
  \/ DocServerDiverge
  \/ DocUserDeleteAfterCompleted
  \/ FldRunStartAndSnapshot
  \/ FldApplyMembershipAndDone
  \/ FldInterrupt
  \/ FldUserDeleteRemote
  \/ FldUserMoveStage
  \/ \E t \in Tabs :
       \/ BridgeAcquireMigrationLock(t)
       \/ BridgeReleaseLockAndReadImported(t)
       \/ BridgeCheckAndStartSave(t)
       \/ BridgeCompleteSave(t)
  \/ BridgeUserDeleteCourse
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ docRuns \in 0..MaxRuns
  /\ docPc \in DocPcs
  /\ docMigratedMarker \in BOOLEAN
  /\ docRemoteExists \in BOOLEAN
  /\ docUserDeletedAfterDone \in BOOLEAN
  /\ sessMarker \in {"none", "copying", "done"}
  /\ sessRemoteExists \in BOOLEAN
  /\ sessRemoteStatus \in {"none", "active", "completed"}
  /\ sessRemoteRecs \in 0..2
  /\ sessRemoteDiverged \in BOOLEAN
  /\ fldRuns \in 0..MaxRuns
  /\ fldPc \in FolderPcs
  /\ fldSavedTarget \in BOOLEAN
  /\ fldSavedDone \in BOOLEAN
  /\ fldRemoteExists \in BOOLEAN
  /\ fldUserDeleted \in BOOLEAN
  /\ fldStageFolder \in {"old", "dest", "other"}
  /\ fldUserMoved \in BOOLEAN
  /\ lockHolder \in LockHolders
  /\ storageImportedKey \in BOOLEAN
  /\ bridgeRemoteExists \in BOOLEAN
  /\ deletionEpoch \in 0..2
  /\ bridgeUserDeleted \in BOOLEAN
  /\ \A t \in Tabs :
       /\ tabPc[t] \in TabPcs
       /\ tabLocalImported[t] \in BOOLEAN
       /\ tabCapturedEpoch[t] \in 0..2
  /\ replayedOntoDivergedSession \in BOOLEAN
  /\ seqMismatch \in BOOLEAN
  /\ resurrectedCompletedDoc \in BOOLEAN
  /\ resurrectedDeletedFolder \in BOOLEAN
  /\ overwroteUserFolderMove \in BOOLEAN
  /\ savedAcrossEpochChange \in BOOLEAN
  /\ resurrectedDeletedCourse \in BOOLEAN

\* Property 1 (L02): Diverged remote session history halts automatic replay.
SessionPrefixDivergenceHaltsReplay ==
  ~replayedOntoDivergedSession

\* Property 2 (L02): Resumable session append keeps contiguous seq without duplicates.
NoDuplicateOrSkippedSeq ==
  ~seqMismatch /\ sessRemoteRecs <= 2

\* Property 3 (L02): Session "done" marker is written only after all records & status persist.
SessionDoneRequiresAllRecords ==
  sessMarker = "done" => (sessRemoteRecs = 2 /\ sessRemoteStatus = "completed")

\* Property 4 (L02): A course deleted after completed library migration is never resurrected.
CompletedMigrationNeverResurrects ==
  ~resurrectedCompletedDoc

\* Property 5 (L02): A remote folder deleted after partial or full migration is never re-created.
DeletedFolderNeverResurrected ==
  ~resurrectedDeletedFolder

\* Property 6 (L02): Resumed folder migration never overwrites a course moved by the user.
UserFolderMovePreserved ==
  ~overwroteUserFolderMove

\* Property 7 (L02): saveStageData never commits across a concurrent stageDeletionEpoch bump.
StageDeletionEpochGuardsInFlightSave ==
  ~savedAcrossEpochChange

\* Property 8 (L02): A deleted imported course is never re-created by a stale sync/import.
\* (EXPOSES REAL BUG in runtime/openquantum/openmaic-ui/bridge.tsx:68-76: two concurrent
\*  tabs run the Harness import loop outside navigator.locks with stale in-memory imported Set.)
DeletedCourseNeverResurrected ==
  ~resurrectedDeletedCourse

=============================================================================
