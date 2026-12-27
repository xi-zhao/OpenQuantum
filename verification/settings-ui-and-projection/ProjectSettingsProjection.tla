------------------- MODULE ProjectSettingsProjection --------------------
(*
 * Formal model of OpenQuantum's serialized two-phase project settings save ->
 * Desktop preset projection and legacy web-capabilities async load lifecycle
 * (STATE_LIFECYCLES.md protocols B07 + B08).
 *
 * Covered source code (sync commit recorded in verify-settings-ui-and-projection):
 *   - src/settings/server/project-settings.mjs:44-49, 528-589, 762-797
 *       ProjectSettingsConflictError, updateMcpSettings (revision CAS),
 *       executeProjectSettingsCommand (withFileLock -> desktopPresetProjection
 *       Phase 1 -> mutate -> synchronize Phase 2)
 *   - src/settings/server/desktop-preset.mjs:7-35
 *       DesktopPresetConflictError(projectSaved), desktopPresetProjection:
 *       Phase 1 digest check against [state.files[rel], state.defaults?.[rel]] (L27),
 *       Phase 2 closure calling writeManagedHomeFiles (L28-34)
 *   - scripts/lib/managed-home-files.mjs:17-69
 *       writeManagedHomeFiles: checks [previous.files[rel], legacyFiles[rel]]
 *       (L36, omitting previous.defaults?.[rel]), preserves conflicts, stages
 *       .openquantum-defaults review file, updates .openquantum-home.json
 *   - runtime/openquantum/web-capabilities/index.mjs:134-154
 *       HTTP 409 mapping with { code: "DESKTOP_PRESET_CONFLICT", projectSaved }
 *   - runtime/openquantum/web-capabilities/client.js:51-65, 265-292, 308-326
 *       projectRequest (error.projectSaved), loadCredentials (L265-272),
 *       reload (L274-278), initial snapshot useEffect with `let current = true`
 *       and deps [loadCredentials, snapshot, tab] (L280-292), runProject (L308-326)
 *
 * Roles & Bounds:
 *   - Mode chosen at Init from {"save_projection", "async_load"}:
 *     - "save_projection" (B07 + B08 runProject): 2 writers (w1, w2) competing
 *       under withFileLock with revision CAS (projectRev 0..2), 1 external
 *       manual Desktop preset edit, and user reconciliation from staged
 *       .openquantum-defaults.
 *     - "async_load" (B08 CapabilitySettingsSection initial load): up to 2
 *       useEffect load generations across tab switches, unmount, passive
 *       [snapshot] cleanup, explicit reload(), and async describe() settlement.
 *
 * Every action maps to one indivisible synchronous block, lock-protected step,
 * React effect commit/cleanup, or await boundary in the source code.
 *)
EXTENDS Naturals

Modes == {"save_projection", "async_load"}
Writers == {"w1", "w2"}
LockHolders == {"none", "w1", "w2"}
WriterPcs == {
  "idle", "prechecked", "mutated",
  "done_ok", "done_rev_conflict", "done_early_conflict", "done_late_conflict"
}
FileVersions == {"v0", "v1", "v2"}
HomeContents == {"v0", "v1", "v2", "manual"}
ReviewValues == {"none", "v1", "v2"}

Effects == {1, 2}
Tabs == {"runtime", "mcp", "skills"}
SnapStates == {"none", "loaded"}
CredStates == {"empty", "eff1", "eff2", "reloaded"}
EffPcs == {"unused", "fetching_snap", "fetching_creds", "done"}

VARIABLES
  mode,                        \* Modes: "save_projection" or "async_load"

  \* --- B07 + B08 runProject state (mode = "save_projection") ---
  projectRev,                  \* 0..2: authoritative agent.cordis.yml revision
  homeFile,                    \* HomeContents: Desktop .agent-presets/.../agent.cordis.yml
  stateFiles,                  \* FileVersions: .openquantum-home.json state.files[rel]
  stateDefaults,               \* FileVersions: .openquantum-home.json state.defaults[rel]
  reviewStaged,                \* ReviewValues: .openquantum-defaults/<hash>/... candidate
  lockHolder,                  \* LockHolders: withFileLock(AGENT_CONFIG) owner
  extEditsUsed,                \* 0..1: external manual Desktop home edit budget
  reconciledFromDefaults,      \* BOOLEAN: user copied reviewStaged into homeFile
  wPc,                         \* [Writers -> WriterPcs]
  wReqRev,                     \* [Writers -> 0..2]
  wProjSavedFlag,              \* [Writers -> BOOLEAN]: error.projectSaved reported
  wClientReloaded,             \* [Writers -> BOOLEAN]: client.js:320 called reload()
  wClientNotice,               \* [Writers -> BOOLEAN]: client.js:316 showed success notice
  wClientError,                \* [Writers -> BOOLEAN]: client.js:322 showed error banner
  wSawConcurrentHomeEdit,      \* [Writers -> BOOLEAN]: external edit occurred after Phase 1

  \* --- B08 async load state (mode = "async_load") ---
  mounted,                     \* BOOLEAN: CapabilitySettingsSection mounted
  uiTab,                       \* Tabs
  uiSnap,                      \* SnapStates
  uiCreds,                     \* CredStates
  uiLoadError,                 \* BOOLEAN
  effGen,                      \* 0..2: total useEffect loads initiated
  effPc,                       \* [Effects -> EffPcs]
  effCurrent,                  \* [Effects -> BOOLEAN]: closure `let current = true`
  credsReloaded,               \* BOOLEAN: newer reload() published credentials

  \* --- Ghost safety latches ---
  doubleCommitSameRev,         \* BOOLEAN: two writers committed from same revision
  earlyConflictMutatedProject, \* BOOLEAN: early Phase-1 conflict mutated projectRev
  lateConflictHidSave,         \* BOOLEAN: late conflict misreported projectSaved/manual file
  falseConflictAfterReconcile, \* BOOLEAN: reconciled homeFile failed Phase 2 with zero concurrent edits
  staleSnapPublished,          \* BOOLEAN: revoked effect published snapshot or snap error
  staleCredsPublished,         \* BOOLEAN: unmounted/superseded effect called setCredentials
  mountedCredsErrorSwallowed   \* BOOLEAN: mounted effect dropped describe() error via [snapshot] cleanup

vars == <<
  mode,
  projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
  lockHolder, extEditsUsed, reconciledFromDefaults,
  wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
  wSawConcurrentHomeEdit,
  mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
  doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
  falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
  mountedCredsErrorSwallowed
>>

RevTag(r) == IF r = 0 THEN "v0" ELSE IF r = 1 THEN "v1" ELSE "v2"

Init ==
  /\ mode \in Modes
  /\ projectRev = 0
  /\ homeFile = "v0"
  /\ stateFiles = "v0"
  /\ stateDefaults = "v0"
  /\ reviewStaged = "none"
  /\ lockHolder = "none"
  /\ extEditsUsed = 0
  /\ reconciledFromDefaults = FALSE
  /\ wPc = [w \in Writers |-> "idle"]
  /\ wReqRev = [w \in Writers |-> 0]
  /\ wProjSavedFlag = [w \in Writers |-> FALSE]
  /\ wClientReloaded = [w \in Writers |-> FALSE]
  /\ wClientNotice = [w \in Writers |-> FALSE]
  /\ wClientError = [w \in Writers |-> FALSE]
  /\ wSawConcurrentHomeEdit = [w \in Writers |-> FALSE]
  /\ mounted = TRUE
  /\ uiTab = "runtime"
  /\ uiSnap = "none"
  /\ uiCreds = "empty"
  /\ uiLoadError = FALSE
  /\ effGen = 0
  /\ effPc = [e \in Effects |-> "unused"]
  /\ effCurrent = [e \in Effects |-> FALSE]
  /\ credsReloaded = FALSE
  /\ doubleCommitSameRev = FALSE
  /\ earlyConflictMutatedProject = FALSE
  /\ lateConflictHidSave = FALSE
  /\ falseConflictAfterReconcile = FALSE
  /\ staleSnapPublished = FALSE
  /\ staleCredsPublished = FALSE
  /\ mountedCredsErrorSwallowed = FALSE

\* ===========================================================================
\* Mode A: Serialized Two-Phase Project Settings -> Desktop Projection (B07)
\* ===========================================================================

\* External user manually edits Desktop managed preset file (before or during a save)
ExternalManualHomeEdit ==
  /\ mode = "save_projection"
  /\ extEditsUsed < 1
  /\ homeFile # "manual"
  /\ homeFile' = "manual"
  /\ extEditsUsed' = extEditsUsed + 1
  /\ reconciledFromDefaults' = FALSE
  /\ wSawConcurrentHomeEdit' =
       [w \in Writers |->
         wSawConcurrentHomeEdit[w] \/ (lockHolder = w /\ wPc[w] \in {"prechecked", "mutated"})]
  /\ UNCHANGED <<
       mode, projectRev, stateFiles, stateDefaults, reviewStaged, lockHolder,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* User follows conflict guidance and copies .openquantum-defaults review file
\* into Desktop homeFile (desktop-preset.mjs:9, tests/desktop-home.test.mjs:287)
UserReconcileFromDefaults ==
  /\ mode = "save_projection"
  /\ lockHolder = "none"
  /\ reviewStaged # "none"
  /\ homeFile # reviewStaged
  /\ homeFile' = reviewStaged
  /\ reconciledFromDefaults' = TRUE
  /\ UNCHANGED <<
       mode, projectRev, stateFiles, stateDefaults, reviewStaged, lockHolder,
       extEditsUsed,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Idle writer reloads fresh project revision before submitting its command
WriterRefreshRev(w) ==
  /\ mode = "save_projection"
  /\ lockHolder = "none"
  /\ wPc[w] = "idle"
  /\ wReqRev[w] < projectRev
  /\ wReqRev' = [wReqRev EXCEPT ![w] = projectRev]
  /\ UNCHANGED <<
       mode, projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Step 1 under withFileLock(AGENT_CONFIG): desktopPresetProjection(root) pre-check
\*   project-settings.mjs:790-792 + desktop-preset.mjs:18-27
\*   Checks sha256(current) \in [state.files[rel], state.defaults?.[rel]].
\*   If mismatch: throws DesktopPresetConflictError(projectSaved = false), releases lock.
WriterAcquireAndPhase1(w) ==
  /\ mode = "save_projection"
  /\ lockHolder = "none"
  /\ wPc[w] = "idle"
  /\ IF homeFile \notin {stateFiles, stateDefaults} THEN
       \* Early conflict: project file untouched, lock released, projectSaved = FALSE
       /\ wPc' = [wPc EXCEPT ![w] = "done_early_conflict"]
       /\ wProjSavedFlag' = [wProjSavedFlag EXCEPT ![w] = FALSE]
       /\ wClientReloaded' = [wClientReloaded EXCEPT ![w] = FALSE]
       /\ wClientNotice' = [wClientNotice EXCEPT ![w] = FALSE]
       /\ wClientError' = [wClientError EXCEPT ![w] = TRUE]
       /\ UNCHANGED <<
            lockHolder, wSawConcurrentHomeEdit
          >>
     ELSE
       \* Phase 1 pre-check accepted homeFile -> hold lock, proceed to mutate()
       /\ lockHolder' = w
       /\ wPc' = [wPc EXCEPT ![w] = "prechecked"]
       /\ wSawConcurrentHomeEdit' = [wSawConcurrentHomeEdit EXCEPT ![w] = FALSE]
       /\ UNCHANGED <<
            wProjSavedFlag, wClientReloaded, wClientNotice, wClientError
          >>
  /\ UNCHANGED <<
       mode, projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       extEditsUsed, reconciledFromDefaults, wReqRev,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Step 2 under withFileLock: mutate(root, command) checks revision CAS and writes
\*   project-settings.mjs:544-588, 793
WriterMutateProject(w) ==
  /\ mode = "save_projection"
  /\ lockHolder = w
  /\ wPc[w] = "prechecked"
  /\ IF wReqRev[w] # projectRev THEN
       \* Stale revision -> throws ProjectSettingsConflictError, releases lock
       /\ lockHolder' = "none"
       /\ wPc' = [wPc EXCEPT ![w] = "done_rev_conflict"]
       /\ wClientError' = [wClientError EXCEPT ![w] = TRUE]
       /\ UNCHANGED <<
            projectRev, doubleCommitSameRev
          >>
     ELSE
       /\ projectRev < 2
       /\ projectRev' = projectRev + 1
       /\ wPc' = [wPc EXCEPT ![w] = "mutated"]
       /\ doubleCommitSameRev' =
            (doubleCommitSameRev \/
              (\E q \in Writers :
                q # w /\ wPc[q] \in {"mutated", "done_ok", "done_late_conflict"} /\ wReqRev[q] = wReqRev[w]))
       /\ UNCHANGED <<lockHolder, wClientError>>
  /\ UNCHANGED <<
       mode, homeFile, stateFiles, stateDefaults, reviewStaged,
       extEditsUsed, reconciledFromDefaults, wReqRev,
       wProjSavedFlag, wClientReloaded, wClientNotice, wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
       earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Step 3 under withFileLock: synchronize() -> writeManagedHomeFiles()
\*   project-settings.mjs:794 + desktop-preset.mjs:28-34 + managed-home-files.mjs:30-68
\*   + index.mjs:142-145 + client.js:58-63, 316-322
\*   NOTE: managed-home-files.mjs:36 checks ONLY [previous.files[rel], legacyFiles[rel]]
\*   (NOT previous.defaults?.[rel]), whereas desktop-preset.mjs:27 accepted state.defaults?.[rel].
WriterPhase2Synchronize(w) ==
  /\ mode = "save_projection"
  /\ lockHolder = w
  /\ wPc[w] = "mutated"
  /\ LET nextContent == RevTag(projectRev) IN
     IF homeFile = nextContent THEN
       \* managed-home-files.mjs:32-35: already matches target hash -> adopt into files
       /\ stateFiles' = nextContent
       /\ stateDefaults' = nextContent
       /\ reviewStaged' = "none"
       /\ reconciledFromDefaults' = FALSE
       /\ lockHolder' = "none"
       /\ wPc' = [wPc EXCEPT ![w] = "done_ok"]
       /\ wClientNotice' = [wClientNotice EXCEPT ![w] = TRUE]
       /\ wClientError' = [wClientError EXCEPT ![w] = FALSE]
       /\ UNCHANGED <<
            homeFile, wProjSavedFlag, wClientReloaded,
            lateConflictHidSave, falseConflictAfterReconcile
          >>
     ELSE IF homeFile # stateFiles THEN
       \* managed-home-files.mjs:36-41: preserves homeFile, writes review file,
       \* updates state.defaults[rel] = nextContent (state.files[rel] unchanged),
       \* desktop-preset.mjs:31-33 throws DesktopPresetConflictError(projectSaved = TRUE),
       \* client.js:318-322 calls reload() and sets error (no success notice).
       /\ stateDefaults' = nextContent
       /\ reviewStaged' = nextContent
       /\ lockHolder' = "none"
       /\ wPc' = [wPc EXCEPT ![w] = "done_late_conflict"]
       /\ wProjSavedFlag' = [wProjSavedFlag EXCEPT ![w] = TRUE]
       /\ wClientReloaded' = [wClientReloaded EXCEPT ![w] = TRUE]
       /\ wClientNotice' = [wClientNotice EXCEPT ![w] = FALSE]
       /\ wClientError' = [wClientError EXCEPT ![w] = TRUE]
       \* Honest check: if NO external Desktop edit occurred after Phase 1 passed,
       \* Phase 2 must not throw a spurious conflict (catches desktop-preset.mjs:27
       \* vs managed-home-files.mjs:36 digest mismatch after defaults reconciliation).
       /\ falseConflictAfterReconcile' =
            (falseConflictAfterReconcile \/ ~wSawConcurrentHomeEdit[w])
       /\ UNCHANGED <<
            homeFile, stateFiles, reconciledFromDefaults, lateConflictHidSave
          >>
     ELSE
       \* managed-home-files.mjs:42-43: homeFile matched state.files[rel] -> overwrite cleanly
       /\ homeFile' = nextContent
       /\ stateFiles' = nextContent
       /\ stateDefaults' = nextContent
       /\ reviewStaged' = "none"
       /\ reconciledFromDefaults' = FALSE
       /\ lockHolder' = "none"
       /\ wPc' = [wPc EXCEPT ![w] = "done_ok"]
       /\ wClientNotice' = [wClientNotice EXCEPT ![w] = TRUE]
       /\ wClientError' = [wClientError EXCEPT ![w] = FALSE]
       /\ UNCHANGED <<
            wProjSavedFlag, wClientReloaded,
            lateConflictHidSave, falseConflictAfterReconcile
          >>
  /\ UNCHANGED <<
       mode, projectRev, extEditsUsed, wReqRev, wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject,
       staleSnapPublished, staleCredsPublished, mountedCredsErrorSwallowed
     >>

\* ===========================================================================
\* Mode B: CapabilitySettingsSection Async Load & Revocation (B08)
\*   runtime/openquantum/web-capabilities/client.js:265-292
\* ===========================================================================

\* User switches tab (L437) -> runs cleanup on prior effect (L291);
\* if nextTab # "runtime" and snapshot === null, launches new initial load effect (L280-284)
SwitchTab(nextTab) ==
  /\ mode = "async_load"
  /\ mounted
  /\ nextTab \in Tabs
  /\ nextTab # uiTab
  /\ uiTab' = nextTab
  /\ IF nextTab # "runtime" /\ uiSnap = "none" /\ effGen < 2 THEN
       LET nextGen == effGen + 1 IN
       /\ effGen' = nextGen
       /\ effPc' = [effPc EXCEPT ![nextGen] = "fetching_snap"]
       /\ effCurrent' = [e \in Effects |-> IF e = nextGen THEN TRUE ELSE FALSE]
       /\ uiLoadError' = FALSE
     ELSE
       /\ effCurrent' = [e \in Effects |-> FALSE]
       /\ UNCHANGED <<effGen, effPc, uiLoadError>>
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiSnap, uiCreds, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Component unmounts -> React runs effect cleanup `current = false` (L291)
UnmountPanel ==
  /\ mode = "async_load"
  /\ mounted
  /\ mounted' = FALSE
  /\ effCurrent' = [e \in Effects |-> FALSE]
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Initial load projectRequest({ action: "snapshot" }) resolves (client.js:284-287)
\*   L285: if (!current) return;
\*   L286: setSnapshot(next);
\*   L287: await loadCredentials(next);
EffectSnapshotResolve(e) ==
  /\ mode = "async_load"
  /\ e \in Effects
  /\ effPc[e] = "fetching_snap"
  /\ IF ~effCurrent[e] THEN
       \* Revoked before snapshot resolved -> safely drops without publishing
       /\ effPc' = [effPc EXCEPT ![e] = "done"]
       /\ UNCHANGED <<uiSnap, staleSnapPublished>>
     ELSE
       /\ uiSnap' = "loaded"
       /\ effPc' = [effPc EXCEPT ![e] = "fetching_creds"]
       /\ staleSnapPublished' = (staleSnapPublished \/ ~mounted \/ ~effCurrent[e])
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiCreds, uiLoadError, effGen, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleCredsPublished, mountedCredsErrorSwallowed
     >>

\* React commits the re-render triggered by setSnapshot(next) (L286) while
\* await loadCredentials(next) (L287) is suspended: because `snapshot` is in
\* the useEffect dependency array [loadCredentials, snapshot, tab] (L292),
\* React executes the effect cleanup `() => { current = false; }` (L291).
ReactCommitSnapshotCleanup(e) ==
  /\ mode = "async_load"
  /\ mounted
  /\ e \in Effects
  /\ effPc[e] = "fetching_creds"
  /\ effCurrent[e]
  /\ uiSnap = "loaded"
  /\ effCurrent' = [effCurrent EXCEPT ![e] = FALSE]
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, uiLoadError, effGen, effPc, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* Initial load projectRequest({ action: "snapshot" }) rejects (client.js:288-290)
\*   L289: if (current) setError(...)
EffectSnapshotReject(e) ==
  /\ mode = "async_load"
  /\ e \in Effects
  /\ effPc[e] = "fetching_snap"
  /\ effPc' = [effPc EXCEPT ![e] = "done"]
  /\ IF effCurrent[e] THEN
       /\ uiLoadError' = TRUE
       /\ staleSnapPublished' = (staleSnapPublished \/ ~mounted)
     ELSE
       /\ UNCHANGED <<uiLoadError, staleSnapPublished>>
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, effGen, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleCredsPublished, mountedCredsErrorSwallowed
     >>

\* Mounted user triggers reload() / credential save (client.js:274-278),
\* publishing fresh credentials while an initial load's describe() is in flight
ExplicitReloadCreds ==
  /\ mode = "async_load"
  /\ mounted
  /\ uiSnap = "loaded"
  /\ ~credsReloaded
  /\ uiCreds' = "reloaded"
  /\ credsReloaded' = TRUE
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiLoadError, effGen, effPc, effCurrent,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished,
       mountedCredsErrorSwallowed
     >>

\* loadCredentials(next) resolves credentialOperations.describe(refs) (client.js:271)
\*   L271: setCredentials(await credentialOperations.describe(refs));
\*   NOTE: No `if (!current)` or mounted check after await!
EffectCredsResolve(e) ==
  /\ mode = "async_load"
  /\ e \in Effects
  /\ effPc[e] = "fetching_creds"
  /\ uiCreds' = IF e = 1 THEN "eff1" ELSE "eff2"
  /\ effPc' = [effPc EXCEPT ![e] = "done"]
  /\ staleCredsPublished' = (staleCredsPublished \/ ~mounted \/ credsReloaded)
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiLoadError, effGen, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, mountedCredsErrorSwallowed
     >>

\* loadCredentials(next) rejects -> enters .catch at client.js:288-290
\*   L289: if (current) setError(...);
\*   NOTE: If ReactCommitSnapshotCleanup already set current=FALSE while still
\*   mounted, the error is silently dropped!
EffectCredsReject(e) ==
  /\ mode = "async_load"
  /\ e \in Effects
  /\ effPc[e] = "fetching_creds"
  /\ effPc' = [effPc EXCEPT ![e] = "done"]
  /\ IF effCurrent[e] THEN
       /\ uiLoadError' = TRUE
       /\ UNCHANGED mountedCredsErrorSwallowed
     ELSE
       /\ mountedCredsErrorSwallowed' = (mountedCredsErrorSwallowed \/ mounted)
       /\ UNCHANGED uiLoadError
  /\ UNCHANGED <<
       mode,
       projectRev, homeFile, stateFiles, stateDefaults, reviewStaged,
       lockHolder, extEditsUsed, reconciledFromDefaults,
       wPc, wReqRev, wProjSavedFlag, wClientReloaded, wClientNotice, wClientError,
       wSawConcurrentHomeEdit,
       mounted, uiTab, uiSnap, uiCreds, effGen, effCurrent, credsReloaded,
       doubleCommitSameRev, earlyConflictMutatedProject, lateConflictHidSave,
       falseConflictAfterReconcile, staleSnapPublished, staleCredsPublished
     >>

Done ==
  /\ \/ (mode = "save_projection" /\ lockHolder = "none" /\
          \A w \in Writers : wPc[w] \in {"done_ok", "done_rev_conflict", "done_early_conflict", "done_late_conflict"})
     \/ (mode = "async_load" /\ ~mounted /\
          \A e \in Effects : effPc[e] \in {"unused", "done"})
  /\ UNCHANGED vars

Next ==
  \/ ExternalManualHomeEdit
  \/ UserReconcileFromDefaults
  \/ \E w \in Writers :
       \/ WriterRefreshRev(w)
       \/ WriterAcquireAndPhase1(w)
       \/ WriterMutateProject(w)
       \/ WriterPhase2Synchronize(w)
  \/ \E e \in Effects :
       \/ ReactCommitSnapshotCleanup(e)
       \/ EffectSnapshotResolve(e)
       \/ EffectSnapshotReject(e)
       \/ EffectCredsResolve(e)
       \/ EffectCredsReject(e)
  \/ \E tb \in Tabs : SwitchTab(tb)
  \/ UnmountPanel
  \/ ExplicitReloadCreds
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ projectRev \in 0..2
  /\ homeFile \in HomeContents
  /\ stateFiles \in FileVersions
  /\ stateDefaults \in FileVersions
  /\ reviewStaged \in ReviewValues
  /\ lockHolder \in LockHolders
  /\ extEditsUsed \in 0..1
  /\ reconciledFromDefaults \in BOOLEAN
  /\ \A w \in Writers : wPc[w] \in WriterPcs
  /\ \A w \in Writers : wReqRev[w] \in 0..2
  /\ \A w \in Writers : wProjSavedFlag[w] \in BOOLEAN
  /\ \A w \in Writers : wClientReloaded[w] \in BOOLEAN
  /\ \A w \in Writers : wClientNotice[w] \in BOOLEAN
  /\ \A w \in Writers : wClientError[w] \in BOOLEAN
  /\ \A w \in Writers : wSawConcurrentHomeEdit[w] \in BOOLEAN
  /\ mounted \in BOOLEAN
  /\ uiTab \in Tabs
  /\ uiSnap \in SnapStates
  /\ uiCreds \in CredStates
  /\ uiLoadError \in BOOLEAN
  /\ effGen \in 0..2
  /\ \A e \in Effects : effPc[e] \in EffPcs
  /\ \A e \in Effects : effCurrent[e] \in BOOLEAN
  /\ credsReloaded \in BOOLEAN
  /\ doubleCommitSameRev \in BOOLEAN
  /\ earlyConflictMutatedProject \in BOOLEAN
  /\ lateConflictHidSave \in BOOLEAN
  /\ falseConflictAfterReconcile \in BOOLEAN
  /\ staleSnapPublished \in BOOLEAN
  /\ staleCredsPublished \in BOOLEAN
  /\ mountedCredsErrorSwallowed \in BOOLEAN

\* Property 1 (B07): Under withFileLock, two writers from the same revision never both commit.
SerializedRevisionCas ==
  ~doubleCommitSameRev

\* Property 2 (B07): Early Phase-1 Desktop conflict reports projectSaved=FALSE and never mutates projectRev.
EarlyConflictLeavesProjectUnsaved ==
  ~earlyConflictMutatedProject
  /\ (\A w \in Writers : wPc[w] = "done_early_conflict" => ~wProjSavedFlag[w])

\* Property 3 (B07+B08): Late Phase-2 projection conflict reports projectSaved=TRUE,
\* triggers client reload with error banner (no success notice), and never overwrites a manual Desktop edit.
LateConflictReportsProjectSaved ==
  ~lateConflictHidSave
  /\ (\A w \in Writers :
        wPc[w] = "done_late_conflict" =>
          (wProjSavedFlag[w] /\ wClientReloaded[w] /\ wClientError[w] /\ ~wClientNotice[w]))

\* Property 4 (B07): After reconciling Desktop preset from .openquantum-defaults,
\* a subsequent save accepted by Phase 1 with zero concurrent Desktop edits must not
\* fail Phase 2 with a spurious DesktopPresetConflictError(projectSaved=TRUE).
\* (Honest invariant: exposes real digest mismatch between desktop-preset.mjs:27
\* and managed-home-files.mjs:36!)
ReconciledDefaultsCommitWithoutFalseConflict ==
  ~falseConflictAfterReconcile

\* Property 5 (B08): A revoked initial-load effect never publishes a stale snapshot or snapshot error.
RevokedEffectNeverPublishesSnapshot ==
  ~staleSnapPublished

\* Property 6 (B08): Once an initial-load effect is unmounted or superseded by a fresh reload(),
\* its in-flight loadCredentials() never calls setCredentials() with stale data.
\* (Honest invariant: exposes missing guard in client.js:211!)
RevokedEffectNeverPublishesCredentials ==
  ~staleCredsPublished

\* Property 7 (B08): While the panel remains mounted, a credential-describe failure during
\* initial load is surfaced via setError() rather than silently dropped by [snapshot] cleanup.
\* (Honest invariant: exposes [snapshot] dependency cleanup race in client.js:224-230!)
MountedCredsErrorNotSwallowed ==
  ~mountedCredsErrorSwallowed

=============================================================================
