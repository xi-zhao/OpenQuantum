----------------------- MODULE ManagedHomeFiles -------------------------
(*
 * Formal model of OpenQuantum's Managed Home File ownership lifecycle and
 * OpenMAIC UI overlay pre-check/manifest protocol (STATE_LIFECYCLES.md F04).
 *
 * Covered source code (sync commit recorded in verify-packaging-and-migrations):
 *   - scripts/lib/managed-home-files.mjs:6-71
 *       readManagedHomeState (L6-13), writeManagedHomeFiles (L17-71:
 *       path/symlink validation L23-25, matching-default adoption L32-35,
 *       user-edit and user-deletion preservation + candidate default emission
 *       L36-42, clean install/upgrade L43-45, atomic target writes L47-56,
 *       atomic .openquantum-home.json write last L57-69)
 *   - scripts/lib/desktop-profile-bundle.mjs:22-50
 *       desktopHomePatchMigration (only byte-proven defaults migrate L34-39;
 *       invalid YAML or edited @openquantum/ patch throws L41-48; unrelated
 *       user patch left untouched without claiming ownership L49)
 *   - scripts/lib/openmaic-ui-source.mjs:346-426
 *       applyOpenMaicUiOverlay (pinned HEAD check L348-349, pre-check all
 *       upstream patched files against original/expected/prior SHA L359-386,
 *       pre-check all added overlay files against expected/prior SHA L409-414,
 *       write files only after all checks pass L416-422, write
 *       .openquantum-ui.json manifest strictly last L423-424)
 *
 * Roles & Bounds:
 *   - `mode` selected at Init from {"managed_home", "openmaic_overlay"}.
 *   - In `managed_home` mode: 2 files in one batch (f1: managed file across
 *     never-managed / legacy / matching-default / user-modified / user-deleted /
 *     symlink; f2: cordis.patch.yml / second file testing cross-file pre-flight
 *     and @openquantum/ edit rejection), up to MaxRuns = 2 runs, MaxUserOps = 1
 *     user edit/delete/revert action, and MaxCrashes = 1 mid-write crash.
 *   - In `openmaic_overlay` mode: 1 upstream patched file (u1) and 1 added
 *     overlay file (a1), pinned or drifted git HEAD, up to MaxRuns = 2 overlay
 *     applies (ov1 -> ov2), MaxUserOps = 1 user edit, MaxCrashes = 1 crash.
 *
 * Every action maps to one indivisible validation phase or durable file write.
 *)
EXTENDS Naturals

CONSTANTS
  MaxRuns,      \* Default: 2
  MaxUserOps,   \* Default: 1
  MaxCrashes    \* Default: 1

Modes == {"managed_home", "openmaic_overlay"}

HomePcs == {"idle", "writing_targets", "writing_state", "done_rejected"}
DiskF1Vals == {"absent", "v0_legacy", "v1", "v2", "user_custom", "symlink"}
RecF1Vals == {"none", "v0_legacy", "v1", "v2"}
DiskF2Vals == {"v1", "migrated_empty", "user_oq_patch", "user_other_patch", "symlink"}
HomeVers == {"v1", "v2"}
PlanF1Kinds == {"none", "adopt_match", "preserve_candidate", "write_target"}
CandF1Vals == {"none", "v1", "v2"}

OvPcs == {"idle", "write_u1", "write_a1", "write_manifest", "done_rejected"}
HeadRevs == {"pinned", "drifted"}
U1Vals == {"orig", "ov1", "ov2", "user_edit", "deleted"}
A1Vals == {"absent", "ov1", "ov2", "user_edit"}
OvVers == {"ov1", "ov2"}
ManifestVers == {"none", "ov1", "ov2"}

VARIABLES
  mode,
  runs,
  userOps,
  crashes,

  \* Managed Home state (scripts/lib/managed-home-files.mjs + desktop-profile-bundle.mjs)
  hPc,
  stateFileExists,
  diskF1,
  recF1,
  recDefF1,
  legacyF1,
  diskF2,
  candF1,
  targetVer,
  planF1,
  planNextRecF1,
  planMigrateF2,
  userDeletedF1,
  userEditOverwritten,
  userDeletionResurrected,
  claimedUserFile,
  partialWriteOnReject,

  \* OpenMAIC Overlay state (scripts/lib/openmaic-ui-source.mjs)
  ovPc,
  headRev,
  u1,
  a1,
  manifestVer,
  ovVer,
  ovUserEditedSinceManifest,
  ovCrashedMidUpgrade,
  overlayClobberedUserEdit,
  overlayMutatedOnReject,
  manifestWrittenBeforeFiles

vars == <<
  mode, runs, userOps, crashes,
  hPc, stateFileExists, diskF1, recF1, recDefF1, legacyF1, diskF2, candF1,
  targetVer, planF1, planNextRecF1, planMigrateF2,
  userDeletedF1, userEditOverwritten, userDeletionResurrected,
  claimedUserFile, partialWriteOnReject,
  ovPc, headRev, u1, a1, manifestVer, ovVer,
  ovUserEditedSinceManifest, ovCrashedMidUpgrade, overlayClobberedUserEdit,
  overlayMutatedOnReject, manifestWrittenBeforeFiles
>>

HomeVars == <<
  hPc, stateFileExists, diskF1, recF1, recDefF1, legacyF1, diskF2, candF1,
  targetVer, planF1, planNextRecF1, planMigrateF2,
  userDeletedF1, userEditOverwritten, userDeletionResurrected,
  claimedUserFile, partialWriteOnReject
>>

OverlayVars == <<
  ovPc, headRev, u1, a1, manifestVer, ovVer,
  ovUserEditedSinceManifest, ovCrashedMidUpgrade, overlayClobberedUserEdit,
  overlayMutatedOnReject, manifestWrittenBeforeFiles
>>

InitHome ==
  /\ mode = "managed_home"
  /\ runs = 0
  /\ userOps = 0
  /\ crashes = 0
  /\ hPc = "idle"
  /\ \E d1 \in {"absent", "v0_legacy", "v1", "user_custom", "symlink"},
        sf \in BOOLEAN,
        r1 \in {"none", "v1"},
        leg \in {"none", "v0_legacy"},
        d2 \in {"v1", "user_oq_patch", "user_other_patch", "symlink"} :
       /\ (~sf => r1 = "none")
       /\ (d1 = "v0_legacy" => (r1 = "none" /\ leg = "v0_legacy"))
       /\ (d1 # "v0_legacy" /\ d1 # "absent" => leg = "none")
       /\ (d1 = "absent" /\ sf => leg = "none")
       /\ diskF1 = d1
       /\ stateFileExists = sf
       /\ recF1 = r1
       /\ legacyF1 = leg
       /\ diskF2 = d2
       \* Track whether initial state already represents an intentional deletion of a previously managed file
       /\ userDeletedF1 = (d1 = "absent" /\ ((sf /\ r1 # "none") \/ (~sf /\ leg # "none")))
  /\ candF1 = "none"
  /\ recDefF1 = IF stateFileExists THEN recF1 ELSE "none"
  /\ targetVer = "v1"
  /\ planF1 = "none"
  /\ planNextRecF1 = "none"
  /\ planMigrateF2 = FALSE
  /\ userEditOverwritten = FALSE
  /\ userDeletionResurrected = FALSE
  /\ claimedUserFile = FALSE
  /\ partialWriteOnReject = FALSE
  \* Neutral overlay defaults
  /\ ovPc = "idle"
  /\ headRev = "pinned"
  /\ u1 = "orig"
  /\ a1 = "absent"
  /\ manifestVer = "none"
  /\ ovVer = "ov1"
  /\ ovUserEditedSinceManifest = FALSE
  /\ ovCrashedMidUpgrade = FALSE
  /\ overlayClobberedUserEdit = FALSE
  /\ overlayMutatedOnReject = FALSE
  /\ manifestWrittenBeforeFiles = FALSE

InitOverlay ==
  /\ mode = "openmaic_overlay"
  /\ runs = 0
  /\ userOps = 0
  /\ crashes = 0
  /\ ovPc = "idle"
  /\ headRev \in HeadRevs
  /\ manifestVer \in {"none", "ov1"}
  /\ u1 \in {"orig", "ov1", "user_edit", "deleted"}
  /\ a1 \in {"absent", "ov1", "user_edit"}
  \* When manifestVer = "ov1" at Init and files differ, treat as user edit after prior manifest
  /\ ovUserEditedSinceManifest = (manifestVer = "ov1" /\ (u1 # "ov1" \/ a1 # "ov1"))
  /\ ovCrashedMidUpgrade = FALSE
  /\ ovVer = "ov1"
  /\ overlayClobberedUserEdit = FALSE
  /\ overlayMutatedOnReject = FALSE
  /\ manifestWrittenBeforeFiles = FALSE
  \* Neutral managed_home defaults
  /\ hPc = "idle"
  /\ stateFileExists = FALSE
  /\ diskF1 = "absent"
  /\ recF1 = "none"
  /\ recDefF1 = "none"
  /\ legacyF1 = "none"
  /\ diskF2 = "v1"
  /\ candF1 = "none"
  /\ recDefF1 = IF stateFileExists THEN recF1 ELSE "none"
  /\ targetVer = "v1"
  /\ planF1 = "none"
  /\ planNextRecF1 = "none"
  /\ planMigrateF2 = FALSE
  /\ userDeletedF1 = FALSE
  /\ userEditOverwritten = FALSE
  /\ userDeletionResurrected = FALSE
  /\ claimedUserFile = FALSE
  /\ partialWriteOnReject = FALSE

Init == InitHome \/ InitOverlay

\* ---------------------------------------------------------------------------
\* Part A: Managed Home Files + Desktop Home Patch Migration
\* (scripts/lib/managed-home-files.mjs:6-71, desktop-profile-bundle.mjs:22-50)
\* ---------------------------------------------------------------------------

\* L6-13, L19-45 + desktop-profile-bundle.mjs:22-50:
\* Read state, validate ALL targets (assertNoLinks + desktopHomePatchMigration),
\* classify each file BEFORE mutating any file.
HomeValidateAndPlan(ver) ==
  /\ mode = "managed_home"
  /\ hPc = "idle"
  /\ runs < MaxRuns
  /\ ver \in HomeVers
  /\ LET effectivePrev == IF stateFileExists THEN recF1 ELSE legacyF1 IN
     IF diskF1 = "symlink" \/ diskF2 = "symlink" \/ diskF2 = "user_oq_patch" THEN
       \* Symlink or user-edited @openquantum/ patch fails closed BEFORE any writes
       /\ hPc' = "done_rejected"
       /\ runs' = runs + 1
       /\ UNCHANGED <<
            targetVer, planF1, planNextRecF1, planMigrateF2
          >>
     ELSE
       /\ targetVer' = ver
       /\ planMigrateF2' = (diskF2 = "v1")
       /\ IF diskF1 = ver THEN
            \* L32-35: current exists and matches new default -> record ownership, no write
            /\ planF1' = "adopt_match"
            /\ planNextRecF1' = ver
          ELSE IF (diskF1 # "absent" /\ diskF1 # effectivePrev /\ diskF1 # (IF stateFileExists THEN recDefF1 ELSE "none") /\ diskF1 # legacyF1)
                  \/ (diskF1 = "absent" /\ effectivePrev # "none") THEN
            \* L36-42: user-modified (not matching files, defaults, or legacy) OR user-deleted managed file -> preserve & emit candidate default
            /\ planF1' = "preserve_candidate"
            /\ planNextRecF1' = effectivePrev
          ELSE
            \* L43-45: never-managed absent OR unmodified matching default -> install/upgrade cleanly
            /\ planF1' = "write_target"
            /\ planNextRecF1' = ver
       /\ hPc' = "writing_targets"
       /\ UNCHANGED runs
  /\ UNCHANGED <<
       mode, userOps, crashes,
       stateFileExists, diskF1, recF1, recDefF1, legacyF1, diskF2, candF1,
       userDeletedF1, userEditOverwritten, userDeletionResurrected,
       claimedUserFile, partialWriteOnReject,
       OverlayVars
     >>

\* L47-56: atomic temp+rename writes for planned target or .openquantum-defaults/<hash>/ review file
HomeWriteTargets ==
  /\ mode = "managed_home"
  /\ hPc = "writing_targets"
  /\ IF planF1 = "write_target" THEN
       /\ userEditOverwritten' = (userEditOverwritten \/ diskF1 = "user_custom")
       /\ userDeletionResurrected' = (userDeletionResurrected \/ (diskF1 = "absent" /\ userDeletedF1))
       /\ diskF1' = targetVer
       /\ UNCHANGED candF1
     ELSE IF planF1 = "preserve_candidate" THEN
       /\ candF1' = targetVer
       /\ UNCHANGED <<diskF1, userEditOverwritten, userDeletionResurrected>>
     ELSE
       /\ UNCHANGED <<diskF1, candF1, userEditOverwritten, userDeletionResurrected>>
  /\ diskF2' = IF planMigrateF2 THEN "migrated_empty" ELSE diskF2
  /\ partialWriteOnReject' = (partialWriteOnReject \/ diskF2 = "user_oq_patch" \/ diskF2 = "symlink")
  /\ hPc' = "writing_state"
  /\ UNCHANGED <<
       mode, runs, userOps, crashes,
       stateFileExists, recF1, recDefF1, legacyF1,
       targetVer, planF1, planNextRecF1, planMigrateF2,
       userDeletedF1, claimedUserFile,
       OverlayVars
     >>

\* Process crashes after writing targets (L53) and BEFORE writing .openquantum-home.json (L68)
HomeCrashBeforeState ==
  /\ mode = "managed_home"
  /\ hPc = "writing_state"
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ runs' = runs + 1
  /\ hPc' = "idle"
  /\ UNCHANGED <<
       mode, userOps,
       stateFileExists, diskF1, recF1, recDefF1, legacyF1, diskF2, candF1,
       targetVer, planF1, planNextRecF1, planMigrateF2,
       userDeletedF1, userEditOverwritten, userDeletionResurrected,
       claimedUserFile, partialWriteOnReject,
       OverlayVars
     >>

\* L57-69: atomic temp+rename write of .openquantum-home.json strictly LAST
HomeWriteStateFile ==
  /\ mode = "managed_home"
  /\ hPc = "writing_state"
  /\ claimedUserFile' = (claimedUserFile \/ (diskF1 = "user_custom" /\ planNextRecF1 = "user_custom"))
  /\ recF1' = planNextRecF1
  /\ recDefF1' = targetVer
  /\ stateFileExists' = TRUE
  /\ runs' = runs + 1
  /\ hPc' = "idle"
  /\ UNCHANGED <<
       mode, userOps, crashes,
       diskF1, legacyF1, diskF2, candF1,
       targetVer, planF1, planNextRecF1, planMigrateF2,
       userDeletedF1, userEditOverwritten, userDeletionResurrected,
       partialWriteOnReject,
       OverlayVars
     >>

\* User modifies f1 between installer runs
HomeUserEditF1 ==
  /\ mode = "managed_home"
  /\ hPc = "idle"
  /\ userOps < MaxUserOps
  /\ diskF1 \notin {"user_custom", "symlink"}
  /\ diskF1' = "user_custom"
  /\ userDeletedF1' = FALSE
  /\ userOps' = userOps + 1
  /\ UNCHANGED <<
       mode, runs, crashes,
       hPc, stateFileExists, recF1, recDefF1, legacyF1, diskF2, candF1,
       targetVer, planF1, planNextRecF1, planMigrateF2,
       userEditOverwritten, userDeletionResurrected,
       claimedUserFile, partialWriteOnReject,
       OverlayVars
     >>

\* User intentionally deletes a managed f1 between installer runs
HomeUserDeleteF1 ==
  /\ mode = "managed_home"
  /\ hPc = "idle"
  /\ userOps < MaxUserOps
  /\ diskF1 # "absent"
  /\ (IF stateFileExists THEN recF1 ELSE legacyF1) # "none"
  /\ diskF1' = "absent"
  /\ userDeletedF1' = TRUE
  /\ userOps' = userOps + 1
  /\ UNCHANGED <<
       mode, runs, crashes,
       hPc, stateFileExists, recF1, recDefF1, legacyF1, diskF2, candF1,
       targetVer, planF1, planNextRecF1, planMigrateF2,
       userEditOverwritten, userDeletionResurrected,
       claimedUserFile, partialWriteOnReject,
       OverlayVars
     >>

\* User explicitly reconciles a preserved file by copying the staged .openquantum-defaults candidate
HomeUserReconcileF1 ==
  /\ mode = "managed_home"
  /\ hPc = "idle"
  /\ userOps < MaxUserOps
  /\ candF1 # "none"
  /\ diskF1 # candF1
  /\ diskF1 # "symlink"
  /\ diskF1' = candF1
  /\ userDeletedF1' = FALSE
  /\ userOps' = userOps + 1
  /\ UNCHANGED <<
       mode, runs, crashes,
       hPc, stateFileExists, recF1, recDefF1, legacyF1, diskF2, candF1,
       targetVer, planF1, planNextRecF1, planMigrateF2,
       userEditOverwritten, userDeletionResurrected,
       claimedUserFile, partialWriteOnReject,
       OverlayVars
     >>

\* ---------------------------------------------------------------------------
\* Part B: OpenMAIC UI Overlay Pre-Check and Manifest-Last Protocol
\* (scripts/lib/openmaic-ui-source.mjs:346-426)
\* ---------------------------------------------------------------------------

\* L348-414: Check git HEAD === OPENMAIC_REVISION, then check EVERY protected
\* upstream file (u1: L385) AND EVERY added overlay file (a1: L413) BEFORE any write!
OverlayPrecheck(ver) ==
  /\ mode = "openmaic_overlay"
  /\ ovPc = "idle"
  /\ runs < MaxRuns
  /\ ver \in OvVers
  /\ LET u1Ok == u1 # "deleted" /\ (u1 = "orig" \/ u1 = ver \/ (manifestVer # "none" /\ u1 = manifestVer))
         a1Ok == a1 = "absent" \/ a1 = ver \/ (manifestVer # "none" /\ a1 = manifestVer)
     IN
     IF headRev # "pinned" \/ ~u1Ok \/ ~a1Ok THEN
       /\ ovPc' = "done_rejected"
       /\ runs' = runs + 1
       /\ UNCHANGED ovVer
     ELSE
       /\ ovVer' = ver
       /\ ovPc' = "write_u1"
       /\ UNCHANGED runs
  /\ UNCHANGED <<
       mode, userOps, crashes, HomeVars,
       headRev, u1, a1, manifestVer,
       ovUserEditedSinceManifest, ovCrashedMidUpgrade, overlayClobberedUserEdit,
       overlayMutatedOnReject, manifestWrittenBeforeFiles
     >>

\* L416-422: write upstream patched file u1 after all pre-checks passed
OverlayWriteU1 ==
  /\ mode = "openmaic_overlay"
  /\ ovPc = "write_u1"
  /\ overlayClobberedUserEdit' = (overlayClobberedUserEdit \/ u1 = "user_edit")
  /\ overlayMutatedOnReject' = (overlayMutatedOnReject \/ headRev # "pinned" \/ a1 = "user_edit")
  /\ u1' = ovVer
  /\ ovPc' = "write_a1"
  /\ UNCHANGED <<
       mode, runs, userOps, crashes, HomeVars,
       headRev, a1, manifestVer, ovVer,
       ovUserEditedSinceManifest, ovCrashedMidUpgrade, manifestWrittenBeforeFiles
     >>

\* L416-422: write added overlay file a1
OverlayWriteA1 ==
  /\ mode = "openmaic_overlay"
  /\ ovPc = "write_a1"
  /\ overlayClobberedUserEdit' = (overlayClobberedUserEdit \/ a1 = "user_edit")
  /\ a1' = ovVer
  /\ ovPc' = "write_manifest"
  /\ UNCHANGED <<
       mode, runs, userOps, crashes, HomeVars,
       headRev, u1, manifestVer, ovVer,
       ovUserEditedSinceManifest, ovCrashedMidUpgrade, overlayMutatedOnReject,
       manifestWrittenBeforeFiles
     >>

\* L423-424: write .openquantum-ui.json manifest strictly LAST
OverlayWriteManifest ==
  /\ mode = "openmaic_overlay"
  /\ ovPc = "write_manifest"
  /\ manifestWrittenBeforeFiles' = (manifestWrittenBeforeFiles \/ u1 # ovVer \/ a1 # ovVer)
  /\ manifestVer' = ovVer
  /\ ovUserEditedSinceManifest' = FALSE
  /\ ovCrashedMidUpgrade' = FALSE
  /\ runs' = runs + 1
  /\ ovPc' = "idle"
  /\ UNCHANGED <<
       mode, userOps, crashes, HomeVars,
       headRev, u1, a1, ovVer,
       overlayClobberedUserEdit, overlayMutatedOnReject
     >>

\* Crash mid-overlay before writing a1 or before writing manifest
OverlayCrashMidWrite ==
  /\ mode = "openmaic_overlay"
  /\ ovPc \in {"write_a1", "write_manifest"}
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ runs' = runs + 1
  /\ ovCrashedMidUpgrade' = TRUE
  /\ ovPc' = "idle"
  /\ UNCHANGED <<
       mode, userOps, HomeVars,
       headRev, u1, a1, manifestVer, ovVer,
       ovUserEditedSinceManifest, overlayClobberedUserEdit,
       overlayMutatedOnReject, manifestWrittenBeforeFiles
     >>

\* Local developer edits u1 or a1 between overlay runs
OverlayUserEditU1 ==
  /\ mode = "openmaic_overlay"
  /\ ovPc = "idle"
  /\ userOps < MaxUserOps
  /\ u1 # "user_edit"
  /\ u1' = "user_edit"
  /\ ovUserEditedSinceManifest' = TRUE
  /\ userOps' = userOps + 1
  /\ UNCHANGED <<
       mode, runs, crashes, HomeVars,
       ovPc, headRev, a1, manifestVer, ovVer,
       ovCrashedMidUpgrade, overlayClobberedUserEdit, overlayMutatedOnReject,
       manifestWrittenBeforeFiles
     >>

OverlayUserEditA1 ==
  /\ mode = "openmaic_overlay"
  /\ ovPc = "idle"
  /\ userOps < MaxUserOps
  /\ a1 # "user_edit"
  /\ a1' = "user_edit"
  /\ ovUserEditedSinceManifest' = TRUE
  /\ userOps' = userOps + 1
  /\ UNCHANGED <<
       mode, runs, crashes, HomeVars,
       ovPc, headRev, u1, manifestVer, ovVer,
       ovCrashedMidUpgrade, overlayClobberedUserEdit, overlayMutatedOnReject,
       manifestWrittenBeforeFiles
     >>

Done ==
  /\ IF mode = "managed_home" THEN
       hPc \in {"idle", "done_rejected"}
     ELSE
       ovPc \in {"idle", "done_rejected"}
  /\ UNCHANGED vars

Next ==
  \/ \E v \in HomeVers : HomeValidateAndPlan(v)
  \/ HomeWriteTargets
  \/ HomeCrashBeforeState
  \/ HomeWriteStateFile
  \/ HomeUserEditF1
  \/ HomeUserDeleteF1
  \/ HomeUserReconcileF1
  \/ \E v \in OvVers : OverlayPrecheck(v)
  \/ OverlayWriteU1
  \/ OverlayWriteA1
  \/ OverlayWriteManifest
  \/ OverlayCrashMidWrite
  \/ OverlayUserEditU1
  \/ OverlayUserEditA1
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ runs \in 0..MaxRuns
  /\ userOps \in 0..MaxUserOps
  /\ crashes \in 0..MaxCrashes
  /\ hPc \in HomePcs
  /\ stateFileExists \in BOOLEAN
  /\ diskF1 \in DiskF1Vals
  /\ recF1 \in RecF1Vals
  /\ recDefF1 \in RecF1Vals
  /\ legacyF1 \in {"none", "v0_legacy"}
  /\ diskF2 \in DiskF2Vals
  /\ candF1 \in CandF1Vals
  /\ targetVer \in HomeVers
  /\ planF1 \in PlanF1Kinds
  /\ planNextRecF1 \in RecF1Vals
  /\ planMigrateF2 \in BOOLEAN
  /\ userDeletedF1 \in BOOLEAN
  /\ userEditOverwritten \in BOOLEAN
  /\ userDeletionResurrected \in BOOLEAN
  /\ claimedUserFile \in BOOLEAN
  /\ partialWriteOnReject \in BOOLEAN
  /\ ovPc \in OvPcs
  /\ headRev \in HeadRevs
  /\ u1 \in U1Vals
  /\ a1 \in A1Vals
  /\ manifestVer \in ManifestVers
  /\ ovVer \in OvVers
  /\ ovUserEditedSinceManifest \in BOOLEAN
  /\ ovCrashedMidUpgrade \in BOOLEAN
  /\ overlayClobberedUserEdit \in BOOLEAN
  /\ overlayMutatedOnReject \in BOOLEAN
  /\ manifestWrittenBeforeFiles \in BOOLEAN

\* Property 1 (F04): Intentional user deletion of a managed file is never silently resurrected.
UserDeletionNeverResurrected ==
  mode = "managed_home" =>
    /\ ~userDeletionResurrected
    /\ (userDeletedF1 => diskF1 = "absent")

\* Property 2 (F04): User modifications are never overwritten and never claimed as installer-owned;
\* whenever a run preserves a user edit/deletion, a candidate default is emitted.
UserEditPreservedWithCandidate ==
  mode = "managed_home" =>
    /\ ~userEditOverwritten
    /\ ~claimedUserFile
    /\ ((hPc = "writing_state" /\ planF1 = "preserve_candidate") => candF1 = targetVer)

\* Property 3 (F04): Validation failures (symlink or edited @openquantum/ patch) abort
\* before mutating any file in the batch, and unrelated user patches are never overwritten.
PreflightBlocksPartialHomeWrites ==
  mode = "managed_home" =>
    /\ ~partialWriteOnReject
    /\ (diskF2 = "user_other_patch" => ~planMigrateF2)

\* Property 4 (F04): OpenMAIC overlay pre-checks ALL protected files (upstream and added)
\* and git HEAD before writing any file, rejecting unrecognized local edits atomically.
OverlayRejectsUnrecognizedEditsAtomically ==
  mode = "openmaic_overlay" =>
    /\ ~overlayClobberedUserEdit
    /\ ~overlayMutatedOnReject

\* Property 5 (F04): OpenMAIC writes .openquantum-ui.json manifest strictly AFTER all
\* protected files match the target overlay version.
OverlayManifestWrittenLast ==
  mode = "openmaic_overlay" =>
    /\ ~manifestWrittenBeforeFiles
    /\ ((manifestVer # "none" /\ ~ovUserEditedSinceManifest /\ ~ovCrashedMidUpgrade /\ ovPc = "idle") =>
          (u1 = manifestVer /\ a1 = manifestVer))

=============================================================================
