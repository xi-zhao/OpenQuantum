------------------ MODULE StagedPublishAndMigration ---------------------
(*
 * Formal model of OpenQuantum's one-time marker-gated migrations (F05) and
 * staged temp -> verify -> rename / two-step SDK source publish (F06).
 *
 * Covered source code (sync commit recorded in verify-packaging-and-migrations):
 *   - F05 (One-time migrations & data-directory conflict handling):
 *       * scripts/lib/desktop-preparation-migration.mjs:42-122
 *           planDesktopPreparation (L42-107), migrateDesktopPreparation
 *           (L109-122: nested withLock, pre-check expected, atomicWrite in
 *           order with migration.json strictly last; user preset not claimed)
 *       * scripts/lib/desktop-environment.mjs:101-142
 *           desktopLaunchEnvironment (L101-110), persistDesktopCredentials
 *           (L114-142: symlink check on marker, never overwrite existing
 *           native cred, write marker after set, deleted native cred never
 *           resurrected from .env)
 *       * scripts/lib/desktop-credential-migration.mjs:14-58
 *           migrateDesktopCredentials (withFileLock, refuse non-grant records
 *           or links, write & byte-verify private backup BEFORE atomic rewrite)
 *       * src/channels/cc-connect.mjs:212-246
 *           ensureCcConnectConfig (exclusive wx create, withFileLock exact
 *           managed-launcher check, private backup BEFORE atomic replace)
 *       * src/learning/ui-service.mjs:65-83
 *           prepareLearningData (custom symlink & dual-directory fail closed
 *           without guessing ownership; crash between rename and symlink
 *           recovers cleanly)
 *   - F06 (Staged publish & SDK source two-step certification):
 *       * scripts/lib/install-pinned-source.mjs:56-112
 *           installPinnedSource (reuse verified match, refuse unknown existing
 *           target, mkdtemp -> checkout -> marker -> inspectPinnedSourceDirectory
 *           -> rename -> re-inspect)
 *       * scripts/lib/desktop-payload.mjs:8-44
 *           stageDesktopPayload (assertNoLinks, verify existing or source,
 *           copy to temp -> verify temp -> rename; on EEXIST/ENOTEMPTY re-run
 *           existingPayload() to verify identity and SHAs)
 *       * desktop/install.mjs:23-66
 *           standalone installer payload staging (verifyExistingPayload helper
 *           L23-47: lstat dir/file non-symlink + distribution.json identity
 *           check -> initial check L53-55 -> cp to staging L57 -> rename L58;
 *           catch EEXIST/ENOTEMPTY removes staging AND re-verifies payloadRoot
 *           via verifyExistingPayload before execFile(node, ...))
 *       * src/lib/sdk-source.mjs:38-90
 *           prepareSdkSource (skip clone if target exists, clone to pending ->
 *           rename -> verify origin/HEAD/clean/submodules/snapshot ->
 *           openquantum-source.json written strictly last; rename alone never
 *           counts as certified)
 *
 * Roles & Bounds:
 *   - `mode` selected at Init from {"prep_migration", "cred_and_channel",
 *     "learning_data", "pinned_and_payload", "desktop_install", "sdk_source"}.
 *   - Covers crashes before completion markers, concurrent target arrival
 *     during temp staging, dual-directory/symlink conflicts, and post-adoption
 *     user credential deletion.
 *
 * Every action maps to one indivisible synchronous block or durable FS step.
 *)
EXTENDS Naturals

CONSTANTS
  MaxCrashes   \* Default: 1

Modes == {
  "prep_migration",
  "cred_and_channel",
  "learning_data",
  "pinned_and_payload",
  "desktop_install",
  "sdk_source"
}

PcVals == {
  "idle",
  "prep_write_data",
  "prep_write_marker",
  "env_set_cred",
  "env_write_marker",
  "v1_write_backup",
  "v1_project_flat",
  "cc_write_backup",
  "cc_replace",
  "learn_link",
  "pub_stage_copy",
  "pub_verify_stage",
  "pub_rename",
  "dinst_copy",
  "dinst_rename",
  "dinst_verify_existing",
  "dinst_exec",
  "sdk_clone_rename",
  "sdk_verify",
  "sdk_write_marker",
  "done_ok",
  "done_failed"
}

SubKinds == {"env_adopt", "v1_cred_proj", "cc_connect"}
PresetKinds == {"managed_legacy", "user_edited_legacy", "invalid_legacy"}
NativeCreds == {"unset", "existing_native", "migrated_from_env", "deleted_by_user"}
CredDocs == {"flat", "v1_grants", "v1_structured_api", "symlink_or_world"}
CcDocs == {"absent", "legacy_managed", "upgraded", "user_custom"}
DataPaths == {"absent", "real_dir", "file", "sym_persistent", "sym_custom"}
PersistPaths == {"absent", "real_dir"}
PubKinds == {"pinned_source", "desktop_payload"}
TargetStates == {"absent", "valid_match", "unknown_or_damaged", "symlink"}
StageStates == {"none", "unverified", "verified"}
SdkDirs == {"absent", "unknown_or_dirty", "clean_unmarked", "clean_certified"}

VARIABLES
  mode,
  pc,
  crashes,

  \* Mode 1: prep_migration (desktop-preparation-migration.mjs)
  presetKind,
  settingsWritten,
  policyWritten,
  presetMigrated,
  homeOwned,
  migrationMarker,

  \* Mode 2: cred_and_channel (desktop-environment.mjs, desktop-credential-migration.mjs, cc-connect.mjs)
  subKind,
  nativeCred,
  credMarkerKind,
  credConsidered,
  credUserDeleted,
  credDoc,
  credBackup,
  ccDoc,
  ccBackup,
  resurrectedOrClobberedCred,
  mutatedBeforeBackup,

  \* Mode 3: learning_data (src/learning/ui-service.mjs)
  dataPath,
  initDataPath,
  persistentPath,
  initPersistentPath,
  overwroteConflict,

  \* Modes 4 & 5: pinned_and_payload / desktop_install (F06)
  pubKind,
  targetState,
  initTargetState,
  stageState,
  concurrentArrived,
  publishedUnverified,
  overwroteUnknownTarget,
  acceptedUnverifiedTarget,

  \* Mode 6: sdk_source (src/lib/sdk-source.mjs)
  sdkDir,
  initSdkDir,
  sdkVerified,
  sdkMarker,
  sdkCertifiedWithoutVerify

vars == <<
  mode, pc, crashes,
  presetKind, settingsWritten, policyWritten, presetMigrated, homeOwned, migrationMarker,
  subKind, nativeCred, credMarkerKind, credConsidered, credUserDeleted,
  credDoc, credBackup, ccDoc, ccBackup,
  resurrectedOrClobberedCred, mutatedBeforeBackup,
  dataPath, initDataPath, persistentPath, initPersistentPath, overwroteConflict,
  pubKind, targetState, initTargetState, stageState, concurrentArrived,
  publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
  sdkDir, initSdkDir, sdkVerified, sdkMarker, sdkCertifiedWithoutVerify
>>

PrepVars == <<presetKind, settingsWritten, policyWritten, presetMigrated, homeOwned, migrationMarker>>
CredVars == <<subKind, nativeCred, credMarkerKind, credConsidered, credUserDeleted,
              credDoc, credBackup, ccDoc, ccBackup, resurrectedOrClobberedCred, mutatedBeforeBackup>>
LearnVars == <<dataPath, initDataPath, persistentPath, initPersistentPath, overwroteConflict>>
PubVars == <<pubKind, targetState, initTargetState, stageState, concurrentArrived,
             publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget>>
SdkVars == <<sdkDir, initSdkDir, sdkVerified, sdkMarker, sdkCertifiedWithoutVerify>>

NeutralPrep ==
  /\ presetKind = "managed_legacy"
  /\ settingsWritten = FALSE
  /\ policyWritten = FALSE
  /\ presetMigrated = FALSE
  /\ homeOwned = FALSE
  /\ migrationMarker = FALSE

NeutralCred ==
  /\ subKind = "env_adopt"
  /\ nativeCred = "unset"
  /\ credMarkerKind = "none"
  /\ credConsidered = FALSE
  /\ credUserDeleted = FALSE
  /\ credDoc = "flat"
  /\ credBackup = FALSE
  /\ ccDoc = "absent"
  /\ ccBackup = FALSE
  /\ resurrectedOrClobberedCred = FALSE
  /\ mutatedBeforeBackup = FALSE

NeutralLearn ==
  /\ dataPath = "absent"
  /\ initDataPath = "absent"
  /\ persistentPath = "absent"
  /\ initPersistentPath = "absent"
  /\ overwroteConflict = FALSE

NeutralPub ==
  /\ pubKind = "pinned_source"
  /\ targetState = "absent"
  /\ initTargetState = "absent"
  /\ stageState = "none"
  /\ concurrentArrived = FALSE
  /\ publishedUnverified = FALSE
  /\ overwroteUnknownTarget = FALSE
  /\ acceptedUnverifiedTarget = FALSE

NeutralSdk ==
  /\ sdkDir = "absent"
  /\ initSdkDir = "absent"
  /\ sdkVerified = FALSE
  /\ sdkMarker = FALSE
  /\ sdkCertifiedWithoutVerify = FALSE

InitPrep ==
  /\ mode = "prep_migration"
  /\ pc = "idle"
  /\ crashes = 0
  /\ presetKind \in PresetKinds
  /\ settingsWritten = FALSE
  /\ policyWritten = FALSE
  /\ presetMigrated = FALSE
  /\ homeOwned = (presetKind = "managed_legacy")
  /\ migrationMarker = FALSE
  /\ NeutralCred /\ NeutralLearn /\ NeutralPub /\ NeutralSdk

InitCredAndChannel ==
  /\ mode = "cred_and_channel"
  /\ pc = "idle"
  /\ crashes = 0
  /\ subKind \in SubKinds
  /\ IF subKind = "env_adopt" THEN
       /\ nativeCred \in {"unset", "existing_native"}
       /\ credMarkerKind \in {"none", "symlink"}
       /\ credDoc = "flat"
       /\ ccDoc = "absent"
     ELSE IF subKind = "v1_cred_proj" THEN
       /\ nativeCred = "unset"
       /\ credMarkerKind = "none"
       /\ credDoc \in CredDocs
       /\ ccDoc = "absent"
     ELSE
       /\ nativeCred = "unset"
       /\ credMarkerKind = "none"
       /\ credDoc = "flat"
       /\ ccDoc \in {"absent", "legacy_managed", "user_custom"}
  /\ credConsidered = FALSE
  /\ credUserDeleted = FALSE
  /\ credBackup = FALSE
  /\ ccBackup = FALSE
  /\ resurrectedOrClobberedCred = FALSE
  /\ mutatedBeforeBackup = FALSE
  /\ NeutralPrep /\ NeutralLearn /\ NeutralPub /\ NeutralSdk

InitLearningData ==
  /\ mode = "learning_data"
  /\ pc = "idle"
  /\ crashes = 0
  /\ initDataPath \in DataPaths
  /\ dataPath = initDataPath
  /\ initPersistentPath \in PersistPaths
  /\ persistentPath = initPersistentPath
  /\ overwroteConflict = FALSE
  /\ NeutralPrep /\ NeutralCred /\ NeutralPub /\ NeutralSdk

InitPinnedAndPayload ==
  /\ mode = "pinned_and_payload"
  /\ pc = "idle"
  /\ crashes = 0
  /\ pubKind \in PubKinds
  /\ initTargetState \in TargetStates
  /\ targetState = initTargetState
  /\ stageState = "none"
  /\ concurrentArrived = FALSE
  /\ publishedUnverified = FALSE
  /\ overwroteUnknownTarget = FALSE
  /\ acceptedUnverifiedTarget = FALSE
  /\ NeutralPrep /\ NeutralCred /\ NeutralLearn /\ NeutralSdk

InitDesktopInstall ==
  /\ mode = "desktop_install"
  /\ pc = "idle"
  /\ crashes = 0
  /\ pubKind = "desktop_payload"
  /\ initTargetState \in TargetStates
  /\ targetState = initTargetState
  /\ stageState = "none"
  /\ concurrentArrived = FALSE
  /\ publishedUnverified = FALSE
  /\ overwroteUnknownTarget = FALSE
  /\ acceptedUnverifiedTarget = FALSE
  /\ NeutralPrep /\ NeutralCred /\ NeutralLearn /\ NeutralSdk

InitSdkSource ==
  /\ mode = "sdk_source"
  /\ pc = "idle"
  /\ crashes = 0
  /\ initSdkDir \in SdkDirs
  /\ sdkDir = initSdkDir
  /\ sdkVerified = (initSdkDir = "clean_certified")
  /\ sdkMarker = (initSdkDir = "clean_certified")
  /\ sdkCertifiedWithoutVerify = FALSE
  /\ NeutralPrep /\ NeutralCred /\ NeutralLearn /\ NeutralPub

Init ==
  \/ InitPrep
  \/ InitCredAndChannel
  \/ InitLearningData
  \/ InitPinnedAndPayload
  \/ InitDesktopInstall
  \/ InitSdkSource

\* ---------------------------------------------------------------------------
\* Mode 1: Desktop Preparation Migration (desktop-preparation-migration.mjs:42-122)
\* ---------------------------------------------------------------------------

\* L42-107, L111-118: under nested withLock, read-only planDesktopPreparation validates preset
PrepPlanAndPrecheck ==
  /\ mode = "prep_migration"
  /\ pc = "idle"
  /\ IF migrationMarker THEN
       pc' = "done_ok"
     ELSE IF presetKind = "invalid_legacy" THEN
       \* L12, L36, L81: fails during read-only planning with zero writes
       pc' = "done_failed"
     ELSE
       pc' = "prep_write_data"
  /\ UNCHANGED <<mode, crashes, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* L119: writes settings.json, skill-policy.json, legacy-preset.yml, presetFile,
\* and (ONLY if owned) .openquantum-home.json — BEFORE migration.json!
PrepWriteDataFiles ==
  /\ mode = "prep_migration"
  /\ pc = "prep_write_data"
  /\ settingsWritten' = TRUE
  /\ policyWritten' = TRUE
  /\ presetMigrated' = TRUE
  \* L100-103: transforming a user-edited preset never transfers ownership
  /\ homeOwned' = (presetKind = "managed_legacy")
  /\ pc' = "prep_write_marker"
  /\ UNCHANGED <<mode, crashes, presetKind, migrationMarker, CredVars, LearnVars, PubVars, SdkVars>>

\* L119 (L105 appended marker last): writes migration.json strictly LAST
PrepWriteMarkerLast ==
  /\ mode = "prep_migration"
  /\ pc = "prep_write_marker"
  /\ migrationMarker' = TRUE
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, presetKind, settingsWritten, policyWritten,
       presetMigrated, homeOwned, CredVars, LearnVars, PubVars, SdkVars
     >>

\* Crash or atomicWrite conflict after data writes and BEFORE migration.json -> restart recovers
PrepCrashBeforeMarker ==
  /\ mode = "prep_migration"
  /\ pc = "prep_write_marker"
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ pc' = "idle"
  /\ UNCHANGED <<mode, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* ---------------------------------------------------------------------------
\* Mode 2: Credential Adoption, v1 Projection, and CC Connect Migration (F05)
\* ---------------------------------------------------------------------------

\* desktop-environment.mjs:114-133: check marker not symlink, set native cred ONLY if unset
EnvAdoptStart ==
  /\ mode = "cred_and_channel"
  /\ subKind = "env_adopt"
  /\ pc = "idle"
  /\ IF credMarkerKind = "symlink" THEN
       /\ pc' = "done_failed"
       /\ UNCHANGED <<nativeCred, resurrectedOrClobberedCred>>
     ELSE IF credConsidered THEN
       \* Already adopted -> skip (even if user deleted native cred!)
       /\ pc' = "done_ok"
       /\ UNCHANGED <<nativeCred, resurrectedOrClobberedCred>>
     ELSE
       /\ IF nativeCred = "unset" THEN
            /\ nativeCred' = "migrated_from_env"
            /\ UNCHANGED resurrectedOrClobberedCred
          ELSE
            \* L130: existing native credential is never overwritten
            /\ UNCHANGED <<nativeCred, resurrectedOrClobberedCred>>
       /\ pc' = "env_write_marker"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, credMarkerKind, credConsidered,
       credUserDeleted, credDoc, credBackup, ccDoc, ccBackup, mutatedBeforeBackup,
       LearnVars, PubVars, SdkVars
     >>

\* desktop-environment.mjs:135-138: atomically write .openquantum-credential-migration.json AFTER set
EnvAdoptWriteMarker ==
  /\ mode = "cred_and_channel"
  /\ subKind = "env_adopt"
  /\ pc = "env_write_marker"
  /\ credConsidered' = TRUE
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, nativeCred, credMarkerKind,
       credUserDeleted, credDoc, credBackup, ccDoc, ccBackup,
       resurrectedOrClobberedCred, mutatedBeforeBackup,
       LearnVars, PubVars, SdkVars
     >>

\* Crash between credentials.set (L131) and marker rename (L138): retry sees configured=TRUE and finishes marker
EnvAdoptCrashBeforeMarker ==
  /\ mode = "cred_and_channel"
  /\ subKind = "env_adopt"
  /\ pc = "env_write_marker"
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ pc' = "idle"
  /\ UNCHANGED <<mode, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* User deletes adopted credential in native Settings and triggers a subsequent launch/migration
EnvUserDeleteAndRerun ==
  /\ mode = "cred_and_channel"
  /\ subKind = "env_adopt"
  /\ pc = "done_ok"
  /\ credConsidered
  /\ ~credUserDeleted
  /\ nativeCred' = "deleted_by_user"
  /\ credUserDeleted' = TRUE
  /\ pc' = "idle"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, credMarkerKind, credConsidered,
       credDoc, credBackup, ccDoc, ccBackup,
       resurrectedOrClobberedCred, mutatedBeforeBackup,
       LearnVars, PubVars, SdkVars
     >>

\* desktop-credential-migration.mjs:14-50: lock, validate, write & verify private backup FIRST
V1CredValidateAndBackup ==
  /\ mode = "cred_and_channel"
  /\ subKind = "v1_cred_proj"
  /\ pc = "idle"
  /\ IF credDoc = "flat" THEN
       /\ pc' = "done_ok"
       /\ UNCHANGED credBackup
     ELSE IF credDoc \in {"v1_structured_api", "symlink_or_world"} THEN
       \* L19, L33-41: refuse unsupported records or non-owner-only links
       /\ pc' = "done_failed"
       /\ UNCHANGED credBackup
     ELSE
       \* L43-50: write private backup (flag wx, mode 0600, flush) and verify exact bytes
       /\ credBackup' = TRUE
       /\ pc' = "v1_project_flat"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, nativeCred, credMarkerKind,
       credConsidered, credUserDeleted, credDoc, ccDoc, ccBackup,
       resurrectedOrClobberedCred, mutatedBeforeBackup,
       LearnVars, PubVars, SdkVars
     >>

\* desktop-credential-migration.mjs:51-56: atomic flat-ref rewrite strictly AFTER verified backup
V1CredProjectFlat ==
  /\ mode = "cred_and_channel"
  /\ subKind = "v1_cred_proj"
  /\ pc = "v1_project_flat"
  /\ mutatedBeforeBackup' = (mutatedBeforeBackup \/ ~credBackup)
  /\ credDoc' = "flat"
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, nativeCred, credMarkerKind,
       credConsidered, credUserDeleted, credBackup, ccDoc, ccBackup,
       resurrectedOrClobberedCred,
       LearnVars, PubVars, SdkVars
     >>

V1CredCrashBeforeProject ==
  /\ mode = "cred_and_channel"
  /\ subKind = "v1_cred_proj"
  /\ pc = "v1_project_flat"
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ pc' = "idle"
  /\ UNCHANGED <<mode, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* src/channels/cc-connect.mjs:212-235: wx create or withFileLock exact managed launcher check + backup
CcConnectInspectAndBackup ==
  /\ mode = "cred_and_channel"
  /\ subKind = "cc_connect"
  /\ pc = "idle"
  /\ IF ccDoc = "absent" THEN
       /\ ccDoc' = "upgraded"
       /\ pc' = "done_ok"
       /\ UNCHANGED ccBackup
     ELSE IF ccDoc \in {"user_custom", "upgraded"} THEN
       \* L230: exact managed launcher check returns false -> leave user config untouched
       /\ pc' = "done_ok"
       /\ UNCHANGED <<ccDoc, ccBackup>>
     ELSE
       \* L233-235: write private .pre-dsh-0.1.5 backup BEFORE replacement
       /\ ccBackup' = TRUE
       /\ pc' = "cc_replace"
       /\ UNCHANGED ccDoc
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, nativeCred, credMarkerKind,
       credConsidered, credUserDeleted, credDoc, credBackup,
       resurrectedOrClobberedCred, mutatedBeforeBackup,
       LearnVars, PubVars, SdkVars
     >>

\* src/channels/cc-connect.mjs:236-238: writeFileAtomic strictly AFTER backup
CcConnectReplace ==
  /\ mode = "cred_and_channel"
  /\ subKind = "cc_connect"
  /\ pc = "cc_replace"
  /\ mutatedBeforeBackup' = (mutatedBeforeBackup \/ ~ccBackup)
  /\ ccDoc' = "upgraded"
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, subKind, nativeCred, credMarkerKind,
       credConsidered, credUserDeleted, credDoc, credBackup, ccBackup,
       resurrectedOrClobberedCred,
       LearnVars, PubVars, SdkVars
     >>

\* ---------------------------------------------------------------------------
\* Mode 3: Learning Data Directory Conflict & Crash Recovery
\* (src/learning/ui-service.mjs:65-83)
\* ---------------------------------------------------------------------------

\* L65-80: inspect data & persistent; fail closed on custom symlink, regular file,
\* or dual directories; otherwise rename(data, persistent) or mkdir(persistent)
LearningInspectAndMove ==
  /\ mode = "learning_data"
  /\ pc = "idle"
  /\ IF dataPath = "sym_persistent" THEN
       \* L70-74: already linked to persistent -> reuse
       /\ pc' = "done_ok"
       /\ UNCHANGED <<dataPath, persistentPath, overwroteConflict>>
     ELSE IF dataPath \in {"sym_custom", "file"}
             \/ (dataPath = "real_dir" /\ persistentPath = "real_dir") THEN
       \* L74, L78: custom symlink, non-dir, or dual directories -> fail closed without mutating
       /\ pc' = "done_failed"
       /\ UNCHANGED <<dataPath, persistentPath, overwroteConflict>>
     ELSE IF dataPath = "real_dir" /\ persistentPath = "absent" THEN
       \* L79: rename(data, persistent)
       /\ dataPath' = "absent"
       /\ persistentPath' = "real_dir"
       /\ pc' = "learn_link"
       /\ UNCHANGED overwroteConflict
     ELSE
       \* dataPath = "absent": L80 mkdir(persistent, { recursive: true })
       /\ persistentPath' = "real_dir"
       /\ pc' = "learn_link"
       /\ UNCHANGED <<dataPath, overwroteConflict>>
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, initDataPath, initPersistentPath,
       PubVars, SdkVars
     >>

\* L81-82: chmod(persistent, 0700) + symlink(persistent, data, "dir")
LearningCreateSymlink ==
  /\ mode = "learning_data"
  /\ pc = "learn_link"
  /\ dataPath' = "sym_persistent"
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, initDataPath, persistentPath,
       initPersistentPath, overwroteConflict, PubVars, SdkVars
     >>

\* Crash after rename(data, persistent) (L79) and BEFORE symlink(persistent, data) (L82)
LearningCrashBeforeSymlink ==
  /\ mode = "learning_data"
  /\ pc = "learn_link"
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ pc' = "idle"
  /\ UNCHANGED <<mode, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* ---------------------------------------------------------------------------
\* Mode 4: Staged Publish for Pinned Sources & Desktop Payloads (F06)
\* (scripts/lib/install-pinned-source.mjs:56-112, scripts/lib/desktop-payload.mjs:8-44)
\* ---------------------------------------------------------------------------

\* pinned-source L65-84; desktop-payload L11, L19-29
PubInspectExisting ==
  /\ mode = "pinned_and_payload"
  /\ pc = "idle"
  /\ IF targetState = "valid_match" THEN
       pc' = "done_ok"
     ELSE IF targetState \in {"unknown_or_damaged", "symlink"} THEN
       \* Existing unknown/damaged/symlink target is refused and never overwritten
       pc' = "done_failed"
     ELSE
       pc' = "pub_stage_copy"
  /\ UNCHANGED <<mode, crashes, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* pinned-source L86-94; desktop-payload L30-35: stage in private temp dir
PubStageCopy ==
  /\ mode = "pinned_and_payload"
  /\ pc = "pub_stage_copy"
  /\ stageState' = "unverified"
  /\ pc' = "pub_verify_stage"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, targetState, initTargetState, concurrentArrived,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* pinned-source L95-104; desktop-payload L36: verify temp dir BEFORE rename
PubVerifyStagingOk ==
  /\ mode = "pinned_and_payload"
  /\ pc = "pub_verify_stage"
  /\ stageState' = "verified"
  /\ pc' = "pub_rename"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, targetState, initTargetState, concurrentArrived,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* Staging copy or verification failure -> cleans temp dir, never publishes
PubStageOrVerifyFail ==
  /\ mode = "pinned_and_payload"
  /\ pc \in {"pub_stage_copy", "pub_verify_stage"}
  /\ stageState' = "none"
  /\ pc' = "done_failed"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, targetState, initTargetState, concurrentArrived,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* Concurrent publisher or unknown actor creates target while staging is in progress
PubConcurrentTargetAppears(arrival) ==
  /\ mode = "pinned_and_payload"
  /\ ~concurrentArrived
  /\ targetState = "absent"
  /\ pc \in {"pub_stage_copy", "pub_verify_stage", "pub_rename"}
  /\ arrival \in {"valid_match", "unknown_or_damaged"}
  /\ targetState' = arrival
  /\ concurrentArrived' = TRUE
  /\ UNCHANGED <<
       mode, pc, crashes, PrepVars, CredVars, LearnVars,
       pubKind, initTargetState, stageState,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* pinned-source L105-111; desktop-payload L38-41: atomic rename; EEXIST/ENOTEMPTY handling
PubRenameToTarget ==
  /\ mode = "pinned_and_payload"
  /\ pc = "pub_rename"
  /\ IF targetState = "absent" THEN
       /\ publishedUnverified' = (publishedUnverified \/ stageState # "verified")
       /\ targetState' = "valid_match"
       /\ stageState' = "none"
       /\ pc' = "done_ok"
       /\ UNCHANGED <<overwroteUnknownTarget, acceptedUnverifiedTarget>>
     ELSE
       \* Non-empty target causes rename EEXIST/ENOTEMPTY; temp cleaned in catch/finally
       /\ stageState' = "none"
       /\ IF pubKind = "desktop_payload" /\ targetState = "valid_match" THEN
            \* desktop-payload.mjs:39 re-runs existingPayload() -> verifies identity & SHAs
            /\ pc' = "done_ok"
            /\ UNCHANGED <<targetState, publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget>>
          ELSE
            \* pinned_source always throws on conflict; desktop_payload throws if existingPayload() fails
            /\ pc' = "done_failed"
            /\ UNCHANGED <<targetState, publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget>>
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, initTargetState, concurrentArrived, SdkVars
     >>

\* ---------------------------------------------------------------------------
\* Mode 5: Standalone Desktop Installer Payload Staging (desktop/install.mjs:23-66)
\* ---------------------------------------------------------------------------

\* desktop/install.mjs:23-55: initial lstat + verifyExistingPayload(payloadRoot, manifest)
DesktopInstCheckExisting ==
  /\ mode = "desktop_install"
  /\ pc = "idle"
  /\ IF targetState = "valid_match" THEN
       pc' = "dinst_exec"
     ELSE IF targetState \in {"unknown_or_damaged", "symlink"} THEN
       pc' = "done_failed"
     ELSE
       pc' = "dinst_copy"
  /\ UNCHANGED <<mode, crashes, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* desktop/install.mjs:57: cp(source, staging, { recursive: true, dereference: true })
DesktopInstCopy ==
  /\ mode = "desktop_install"
  /\ pc = "dinst_copy"
  /\ stageState' = "unverified"
  /\ pc' = "dinst_rename"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, targetState, initTargetState, concurrentArrived,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* Concurrent arrival at payloadRoot while cp(source, staging) is running
DesktopInstConcurrentTarget(arrival) ==
  /\ mode = "desktop_install"
  /\ ~concurrentArrived
  /\ targetState = "absent"
  /\ pc \in {"dinst_copy", "dinst_rename"}
  /\ arrival \in {"valid_match", "unknown_or_damaged", "symlink"}
  /\ targetState' = arrival
  /\ concurrentArrived' = TRUE
  /\ UNCHANGED <<
       mode, pc, crashes, PrepVars, CredVars, LearnVars,
       pubKind, initTargetState, stageState,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* desktop/install.mjs:58-63: rename(staging, payloadRoot); on EEXIST/ENOTEMPTY,
\* catches error, removes staging, and re-verifies payloadRoot via verifyExistingPayload!
DesktopInstRename ==
  /\ mode = "desktop_install"
  /\ pc = "dinst_rename"
  /\ IF targetState = "absent" THEN
       /\ targetState' = "valid_match"
       /\ stageState' = "none"
       /\ pc' = "dinst_exec"
     ELSE IF targetState = "symlink" THEN
       \* POSIX rename(dir, symlink) fails with ENOTDIR -> rethrown (L60)
       /\ stageState' = "none"
       /\ pc' = "done_failed"
       /\ UNCHANGED targetState
     ELSE
       \* L60-62: EEXIST/ENOTEMPTY caught, staging removed, enters verifyExistingPayload
       /\ stageState' = "none"
       /\ pc' = "dinst_verify_existing"
       /\ UNCHANGED targetState
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, initTargetState, concurrentArrived,
       publishedUnverified, overwroteUnknownTarget, acceptedUnverifiedTarget,
       SdkVars
     >>

\* desktop/install.mjs:23-47, L62: verifyExistingPayload(payloadRoot, manifest) after rename collision
DesktopInstVerifyExisting ==
  /\ mode = "desktop_install"
  /\ pc = "dinst_verify_existing"
  /\ IF targetState = "valid_match" THEN
       pc' = "dinst_exec"
     ELSE
       \* Foreign, tampered, missing-manifest, or symlink payloadRoot fails closed before execFile
       pc' = "done_failed"
  /\ UNCHANGED <<mode, crashes, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* desktop/install.mjs:65-66: executes payloadRoot/runtimes/bin/node + prepare-installed-desktop.mjs
DesktopInstExecPayload ==
  /\ mode = "desktop_install"
  /\ pc = "dinst_exec"
  /\ acceptedUnverifiedTarget' = (acceptedUnverifiedTarget \/ targetState # "valid_match")
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars,
       pubKind, targetState, initTargetState, stageState, concurrentArrived,
       publishedUnverified, overwroteUnknownTarget, SdkVars
     >>

\* ---------------------------------------------------------------------------
\* Mode 6: SDK Source Two-Step Checkout -> Rename -> Verify -> Marker
\* (src/lib/sdk-source.mjs:38-90)
\* ---------------------------------------------------------------------------

\* L42: fs.access(directory); existing target skips clone (never overwritten)
SdkCheckExists ==
  /\ mode = "sdk_source"
  /\ pc = "idle"
  /\ IF sdkDir = "absent" THEN
       pc' = "sdk_clone_rename"
     ELSE
       pc' = "sdk_verify"
  /\ UNCHANGED <<mode, crashes, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* L44-66: mkdtemp -> git init/fetch/checkout -> fs.rename(pending, directory)
\* Note: rename publishes an UNCERTIFIED checkout (openquantum-source.json is NOT written yet!).
SdkCloneAndRename ==
  /\ mode = "sdk_source"
  /\ pc = "sdk_clone_rename"
  /\ sdkDir' = "clean_unmarked"
  /\ sdkMarker' = FALSE
  /\ sdkVerified' = FALSE
  /\ pc' = "sdk_verify"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars, PubVars,
       initSdkDir, sdkCertifiedWithoutVerify
     >>

\* Clone/fetch failure before rename -> cleans pending, leaves directory absent
SdkCloneFail ==
  /\ mode = "sdk_source"
  /\ pc = "sdk_clone_rename"
  /\ pc' = "done_failed"
  /\ UNCHANGED <<mode, crashes, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* Crash right after rename(pending, directory) (L63) and BEFORE verification/marker:
\* leaves clean_unmarked on disk with sdkMarker = FALSE; retry verifies & certifies cleanly.
SdkCrashAfterRename ==
  /\ mode = "sdk_source"
  /\ pc = "sdk_verify"
  /\ sdkDir = "clean_unmarked"
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ pc' = "idle"
  /\ UNCHANGED <<mode, PrepVars, CredVars, LearnVars, PubVars, SdkVars>>

\* L69-84: verify origin, HEAD, clean git status, submodules, zero untracked/ignored extras,
\* trackedSourceFiles, and verifySdkSourceSnapshot
SdkVerifyCheckout ==
  /\ mode = "sdk_source"
  /\ pc = "sdk_verify"
  /\ IF sdkDir = "unknown_or_dirty" THEN
       \* L69-84: refuses to attest and preserves directory untouched
       /\ pc' = "done_failed"
       /\ UNCHANGED sdkVerified
     ELSE
       /\ sdkVerified' = TRUE
       /\ pc' = "sdk_write_marker"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars, PubVars,
       sdkDir, initSdkDir, sdkMarker, sdkCertifiedWithoutVerify
     >>

\* L85-88: write openquantum-source.json atomically ONLY after verification passes
SdkWriteMarker ==
  /\ mode = "sdk_source"
  /\ pc = "sdk_write_marker"
  /\ sdkCertifiedWithoutVerify' = (sdkCertifiedWithoutVerify \/ ~sdkVerified)
  /\ sdkDir' = "clean_certified"
  /\ sdkMarker' = TRUE
  /\ pc' = "done_ok"
  /\ UNCHANGED <<
       mode, crashes, PrepVars, CredVars, LearnVars, PubVars,
       initSdkDir, sdkVerified
     >>

Done ==
  /\ pc \in {"done_ok", "done_failed"}
  /\ UNCHANGED vars

Next ==
  \/ PrepPlanAndPrecheck
  \/ PrepWriteDataFiles
  \/ PrepWriteMarkerLast
  \/ PrepCrashBeforeMarker
  \/ EnvAdoptStart
  \/ EnvAdoptWriteMarker
  \/ EnvAdoptCrashBeforeMarker
  \/ EnvUserDeleteAndRerun
  \/ V1CredValidateAndBackup
  \/ V1CredProjectFlat
  \/ V1CredCrashBeforeProject
  \/ CcConnectInspectAndBackup
  \/ CcConnectReplace
  \/ LearningInspectAndMove
  \/ LearningCreateSymlink
  \/ LearningCrashBeforeSymlink
  \/ PubInspectExisting
  \/ PubStageCopy
  \/ PubVerifyStagingOk
  \/ PubStageOrVerifyFail
  \/ \E a \in {"valid_match", "unknown_or_damaged"} : PubConcurrentTargetAppears(a)
  \/ PubRenameToTarget
  \/ DesktopInstCheckExisting
  \/ DesktopInstCopy
  \/ \E a \in {"valid_match", "unknown_or_damaged", "symlink"} : DesktopInstConcurrentTarget(a)
  \/ DesktopInstRename
  \/ DesktopInstVerifyExisting
  \/ DesktopInstExecPayload
  \/ SdkCheckExists
  \/ SdkCloneAndRename
  \/ SdkCloneFail
  \/ SdkCrashAfterRename
  \/ SdkVerifyCheckout
  \/ SdkWriteMarker
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ pc \in PcVals
  /\ crashes \in 0..MaxCrashes
  /\ presetKind \in PresetKinds
  /\ settingsWritten \in BOOLEAN
  /\ policyWritten \in BOOLEAN
  /\ presetMigrated \in BOOLEAN
  /\ homeOwned \in BOOLEAN
  /\ migrationMarker \in BOOLEAN
  /\ subKind \in SubKinds
  /\ nativeCred \in NativeCreds
  /\ credMarkerKind \in {"none", "symlink"}
  /\ credConsidered \in BOOLEAN
  /\ credUserDeleted \in BOOLEAN
  /\ credDoc \in CredDocs
  /\ credBackup \in BOOLEAN
  /\ ccDoc \in CcDocs
  /\ ccBackup \in BOOLEAN
  /\ resurrectedOrClobberedCred \in BOOLEAN
  /\ mutatedBeforeBackup \in BOOLEAN
  /\ dataPath \in DataPaths
  /\ initDataPath \in DataPaths
  /\ persistentPath \in PersistPaths
  /\ initPersistentPath \in PersistPaths
  /\ overwroteConflict \in BOOLEAN
  /\ pubKind \in PubKinds
  /\ targetState \in TargetStates
  /\ initTargetState \in TargetStates
  /\ stageState \in StageStates
  /\ concurrentArrived \in BOOLEAN
  /\ publishedUnverified \in BOOLEAN
  /\ overwroteUnknownTarget \in BOOLEAN
  /\ acceptedUnverifiedTarget \in BOOLEAN
  /\ sdkDir \in SdkDirs
  /\ initSdkDir \in SdkDirs
  /\ sdkVerified \in BOOLEAN
  /\ sdkMarker \in BOOLEAN
  /\ sdkCertifiedWithoutVerify \in BOOLEAN

\* Property 1 (F05): Completion markers (migration.json, credential migration marker)
\* are never written prematurely before all required migration outputs succeed;
\* user-edited preset ownership is never stolen.
MarkerNeverWrittenPrematurely ==
  /\ (mode = "prep_migration" =>
        /\ (migrationMarker => (settingsWritten /\ policyWritten /\ presetMigrated))
        /\ (presetKind = "user_edited_legacy" => ~homeOwned))
  /\ (mode = "cred_and_channel" /\ subKind = "env_adopt" =>
        /\ (credConsidered => nativeCred # "unset")
        /\ (credUserDeleted => nativeCred = "deleted_by_user")
        /\ ~resurrectedOrClobberedCred)

\* Property 2 (F05): Credential v1 projection and CC Connect launcher migration
\* always persist a verified backup before replacing the config file, and refuse
\* unrecognized / unsupported user configs.
BackupBeforeMigrationRewrite ==
  mode = "cred_and_channel" =>
    /\ ~mutatedBeforeBackup
    /\ (subKind = "v1_cred_proj" =>
          (credDoc \in {"v1_structured_api", "symlink_or_world"} => pc # "done_ok"))
    /\ (subKind = "cc_connect" => (ccDoc = "user_custom" => ~ccBackup))

\* Property 3 (F05): Dual learning data directories, custom symlinks, and non-directories
\* fail closed without overwriting or guessing ownership.
DualDirAndSymlinkConflictsFailClosed ==
  mode = "learning_data" =>
    /\ ~overwroteConflict
    /\ ((initDataPath \in {"sym_custom", "file"}
         \/ (initDataPath = "real_dir" /\ initPersistentPath = "real_dir")) =>
          (dataPath = initDataPath /\ persistentPath = initPersistentPath /\ pc # "done_ok"))

\* Property 4 (F06): Staged publish never renames an unverified staging dir and never
\* overwrites an existing unknown/damaged/symlink target.
StagedPublishVerifiedAndNonDestructive ==
  mode \in {"pinned_and_payload", "desktop_install"} =>
    /\ ~publishedUnverified
    /\ ~overwroteUnknownTarget
    /\ (initTargetState \in {"unknown_or_damaged", "symlink"} =>
          targetState = initTargetState /\ pc # "done_ok")

\* Property 5 (F06): Any target accepted or executed after staged publish (including
\* after a concurrent EEXIST/ENOTEMPTY rename race) must be identity-verified.
AcceptedTargetAlwaysVerified ==
  mode \in {"pinned_and_payload", "desktop_install"} =>
    /\ ~acceptedUnverifiedTarget
    /\ (pc = "done_ok" => targetState = "valid_match")

\* Property 6 (F06): In sdk-source.mjs, rename alone never counts as certified
\* (openquantum-source.json is written only after verification), and unknown/dirty
\* existing targets are never overwritten or certified.
SdkRenameAloneNeverCertified ==
  mode = "sdk_source" =>
    /\ ~sdkCertifiedWithoutVerify
    /\ (sdkMarker => (sdkDir = "clean_certified" /\ sdkVerified))
    /\ (initSdkDir = "unknown_or_dirty" =>
          sdkDir = "unknown_or_dirty" /\ ~sdkMarker /\ pc # "done_ok")

=============================================================================
