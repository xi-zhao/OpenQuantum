----------------------- MODULE SdkInstallMarkers ------------------------
(*
 * Formal model of OpenQuantum's SDK installation readiness markers and
 * dependency-group verification protocol (STATE_LIFECYCLES.md protocol A04).
 *
 * Covered source code (sync commit recorded in verify-process-and-runtime):
 *   - src/lib/algorithm-environment.mjs:80-134
 *       algorithmPreparation (lock check, openquantum-groups.json parse &
 *       group subset check, legacy openquantum-lock.sha256 fallback,
 *       interpreter X_OK check -> prepared / missing_groups / stale / not_prepared)
 *   - scripts/setup-open-algorithm-examples.mjs:11-50
 *       setupAlgorithmEnvironment (reuse verify or rm BOTH markers L27 ->
 *       uv sync union of previous + requested groups L28-32 -> lock digest
 *       recheck L33 -> assertInstalledPythonFiles L34 -> atomic rename
 *       openquantum-groups.json L35-37 -> optional legacy marker L39-43 ->
 *       catch removes both markers L45-48)
 *   - src/skill-suite/runtime/env-store.mjs:185-530
 *       readGroupsRecord L185-206, inspectEnvironment L208-334 (checks
 *       openquantum-lock.sha256 FIRST L247-278, then interpreter L279-286,
 *       then openquantum-groups.json L289-329), prepareEnvironment L336-530
 *       (rm markerPath L476 BEFORE rm(finalDir)/uv sync L477-492 -> exit check
 *       + lock digest recheck L498-506 -> access + verifyPython L508-509 ->
 *       atomic rename openquantum-groups.json L511-518 -> atomic rename
 *       openquantum-lock.sha256 LAST L520-522)
 *   - scripts/setup-native-sdk.mjs:25-65 & src/lib/sdk-access.mjs:152-160
 *       rm openquantum-native.json L28 BEFORE source checkout & CMake build ->
 *       atomic binary rename L54-55 -> manifest & lock recheck L56 -> compiler
 *       check L57-60 -> atomic rename openquantum-native.json L62-64
 *   - scripts/setup-lean-sdk.mjs:11-78 & src/lib/sdk-lean.mjs:14-33
 *       mkdir .openquantum-preparing guard L32 -> rm openquantum-lean.json L34
 *       BEFORE copying project files, cloning deps & lake build -> LEAN_PATH &
 *       project/directory hash recheck L64-67 -> atomic rename
 *       openquantum-lean.json L70-73 -> finally rmdir guard L77
 *
 * Roles & Bounds:
 *   - Installer kind chosen at Init from:
 *       {"algorithm_py", "envstore_py", "native_cmake", "lean_lake"}.
 *   - 2 optional dependency groups: AllGroups == {"g1", "g2"} (for Python
 *     grouped environments; {} for native/Lean).
 *   - 2 lockfile/contract versions: lockVer \in {1, 2} (external LockDrift
 *     may occur before or during installation).
 *   - Starts either clean ("absent"), already prepared for {"g1"} at lock 1,
 *     or (for algorithm_py) already prepared with legacy full marker at lock 1.
 *   - Mutual exclusion locks (acquirePrepareLock / acquireAlgorithmSetup) are
 *     modeled separately in verify-file-locks; this model checks marker
 *     ordering, crash/failure safety, lock-drift invalidation, and group
 *     expansion directly on disk state.
 *
 * Every action maps to one filesystem/command/verification step in real code.
 *)
EXTENDS Naturals

Kinds == {"algorithm_py", "envstore_py", "native_cmake", "lean_lake"}
AllGroups == {"g1", "g2"}
ArtifactStates == {"absent", "mutating", "synced_unverified", "verified"}
Pcs == {
  "idle",
  "precheck",
  "markers_removed",
  "syncing",
  "verifying",
  "groups_published",
  "ready_published",
  "done",
  "failed",
  "crashed"
}

VARIABLES
  kind,                 \* Kinds
  lockVer,              \* 1..2: current lockfile / contract digest on disk
  artifactState,        \* ArtifactStates: venv / native binary / Lean .olean
  artifactLock,         \* 0..2: lock digest the artifact was actually built for
  artifactGroups,       \* SUBSET AllGroups: groups actually verified in artifact
  lockMarker,           \* 0..2: openquantum-lock.sha256 or native/lean receipt lock
  groupMarkerLock,      \* 0..2: openquantum-groups.json lockSha256 (0 = absent)
  groupMarkerGroups,    \* SUBSET AllGroups: openquantum-groups.json groups
  receiptArtifactMatch, \* BOOLEAN: native executableSha256 / Lean proofSha256 matches
  leanGuard,            \* BOOLEAN: .openquantum-preparing directory present on disk

  pc,                   \* Pcs: installer progress
  capturedLock,         \* 0..2: lock digest captured before sync/build
  reqGroups,            \* SUBSET AllGroups: groups requested by this setup invocation
  targetGroups,         \* SUBSET AllGroups: union of existing valid groups + reqGroups
  mutated,              \* BOOLEAN: installer entered mutating path (not read-only reuse)
  publishedReady,       \* BOOLEAN: atomic ready commit point completed
  publishedStaleGroups, \* BOOLEAN: ghost latch (envstore lockMarker published before groups)
  attempts              \* 0..2: setup attempts (allows 1 retry after failure or group expansion)

vars == <<
  kind, lockVer, artifactState, artifactLock, artifactGroups,
  lockMarker, groupMarkerLock, groupMarkerGroups, receiptArtifactMatch,
  leanGuard, pc, capturedLock, reqGroups, targetGroups,
  mutated, publishedReady, publishedStaleGroups, attempts
>>

\* Pure on-disk readiness projection matching:
\*   - algorithmPreparation (algorithm-environment.mjs:102-130, ignoring lock dir)
\*   - inspectEnvironment   (env-store.mjs:247-334)
\*   - describeSdk native   (sdk-access.mjs:153-160)
\*   - leanPreparation      (sdk-lean.mjs:14-33)
ReaderState(req) ==
  IF kind = "algorithm_py" THEN
    IF artifactState = "absent" THEN "not_prepared"
    ELSE IF groupMarkerLock # 0 THEN
      IF groupMarkerLock # lockVer THEN "stale"
      ELSE IF req \subseteq groupMarkerGroups THEN "prepared"
      ELSE "missing_groups"
    ELSE IF lockMarker # 0 THEN
      IF lockMarker = lockVer THEN "prepared" ELSE "stale"
    ELSE "not_prepared"
  ELSE IF kind = "envstore_py" THEN
    IF lockMarker = 0 THEN "not_prepared"
    ELSE IF lockMarker # lockVer THEN "stale"
    ELSE IF artifactState = "absent" THEN "not_prepared"
    ELSE IF groupMarkerLock # lockVer THEN "stale"
    ELSE IF req \subseteq groupMarkerGroups THEN "prepared"
    ELSE "missing_groups"
  ELSE IF kind = "native_cmake" THEN
    IF lockMarker = lockVer /\ artifactState # "absent" /\ receiptArtifactMatch
    THEN "prepared"
    ELSE "not_prepared"
  ELSE
    \* lean_lake (sdk-lean.mjs:14-33)
    IF lockMarker = 0 \/ artifactState = "absent" THEN "not_prepared"
    ELSE IF lockMarker = lockVer /\ receiptArtifactMatch THEN "prepared"
    ELSE "stale"

ValidGroupReq(g) ==
  IF kind \in {"algorithm_py", "envstore_py"} THEN g \in SUBSET AllGroups
  ELSE g = {}

AvailableValidGroups ==
  IF kind = "algorithm_py" THEN
    IF artifactState # "absent" /\ groupMarkerLock = lockVer THEN groupMarkerGroups
    ELSE IF artifactState # "absent" /\ groupMarkerLock = 0 /\ lockMarker = lockVer THEN AllGroups
    ELSE {}
  ELSE IF kind = "envstore_py" THEN
    IF artifactState # "absent" /\ lockMarker = lockVer /\ groupMarkerLock = lockVer THEN groupMarkerGroups
    ELSE {}
  ELSE {}

Init ==
  /\ kind \in Kinds
  /\ lockVer = 1
  /\ leanGuard = FALSE
  /\ pc = "idle"
  /\ capturedLock = 0
  /\ reqGroups = {}
  /\ targetGroups = {}
  /\ mutated = FALSE
  /\ publishedReady = FALSE
  /\ publishedStaleGroups = FALSE
  /\ attempts = 0
  /\ \/ \* Case A: fresh unprepared environment
        /\ artifactState = "absent"
        /\ artifactLock = 0
        /\ artifactGroups = {}
        /\ lockMarker = 0
        /\ groupMarkerLock = 0
        /\ groupMarkerGroups = {}
        /\ receiptArtifactMatch = FALSE
     \/ \* Case B: already prepared at lockVer=1 (with {"g1"} for grouped Python)
        /\ artifactState = "verified"
        /\ artifactLock = 1
        /\ IF kind = "algorithm_py" THEN
             /\ artifactGroups = {"g1"}
             /\ lockMarker = 0
             /\ groupMarkerLock = 1
             /\ groupMarkerGroups = {"g1"}
             /\ receiptArtifactMatch = TRUE
           ELSE IF kind = "envstore_py" THEN
             /\ artifactGroups = {"g1"}
             /\ lockMarker = 1
             /\ groupMarkerLock = 1
             /\ groupMarkerGroups = {"g1"}
             /\ receiptArtifactMatch = TRUE
           ELSE
             /\ artifactGroups = {}
             /\ lockMarker = 1
             /\ groupMarkerLock = 0
             /\ groupMarkerGroups = {}
             /\ receiptArtifactMatch = TRUE
     \/ \* Case C (algorithm_py only): pre-on-demand legacy full marker at lockVer=1
        /\ kind = "algorithm_py"
        /\ artifactState = "verified"
        /\ artifactLock = 1
        /\ artifactGroups = AllGroups
        /\ lockMarker = 1
        /\ groupMarkerLock = 0
        /\ groupMarkerGroups = {}
        /\ receiptArtifactMatch = TRUE

\* External lockfile / manifest / Lean project file update (digest 1 -> 2).
\* Can happen before setup starts OR concurrently during setup!
LockDrift ==
  /\ lockVer = 1
  /\ lockVer' = 2
  /\ UNCHANGED <<
       kind, artifactState, artifactLock, artifactGroups,
       lockMarker, groupMarkerLock, groupMarkerGroups, receiptArtifactMatch,
       leanGuard, pc, capturedLock, reqGroups, targetGroups,
       mutated, publishedReady, publishedStaleGroups, attempts
     >>

\* Step 1: Setup starts (or retries after clean failure), captures lock digest,
\* and inspects current readiness.
\*   - algorithm_py (setup-open-algorithm-examples.mjs:20-21)
\*   - envstore_py  (env-store.mjs:372-375, 439)
\*   - native_cmake (setup-native-sdk.mjs:14-26)
\*   - lean_lake    (setup-lean-sdk.mjs:15-32: creates .openquantum-preparing guard)
StartSetup(req) ==
  /\ pc \in {"idle", "failed"}
  /\ attempts < 2
  /\ ValidGroupReq(req)
  \* Restrict to meaningful non-empty group additions or base checks to stay compact
  /\ (kind \in {"algorithm_py", "envstore_py"} => req \in {{"g1"}, {"g2"}, {"g1", "g2"}})
  /\ IF kind = "lean_lake" THEN
       /\ ~leanGuard
       /\ leanGuard' = TRUE
     ELSE
       UNCHANGED leanGuard
  /\ capturedLock' = lockVer
  /\ reqGroups' = req
  /\ mutated' = FALSE
  /\ publishedReady' = FALSE
  /\ attempts' = attempts + 1
  /\ pc' = "precheck"
  /\ UNCHANGED <<
       kind, lockVer, artifactState, artifactLock, artifactGroups,
       lockMarker, groupMarkerLock, groupMarkerGroups, receiptArtifactMatch,
       targetGroups, publishedStaleGroups
     >>

\* Step 2a: Reuse path when already prepared (algorithm_py L22-24, envstore_py L440-467).
\*   - algorithm_py runs assertInstalledPythonFiles; if it fails, catch (L46) removes both markers!
\*   - envstore_py without repair returns already_prepared immediately (L441).
ReusePrepared(healthy) ==
  /\ pc = "precheck"
  /\ kind \in {"algorithm_py", "envstore_py"}
  /\ ReaderState(reqGroups) = "prepared"
  /\ healthy \in BOOLEAN
  /\ (kind = "envstore_py" => healthy = TRUE)
  /\ IF healthy THEN
       /\ pc' = "done"
       /\ UNCHANGED <<lockMarker, groupMarkerLock, groupMarkerGroups>>
     ELSE
       \* algorithm_py L23 -> L46 catch: assertInstalledPythonFiles throws -> removes both markers
       /\ lockMarker' = 0
       /\ groupMarkerLock' = 0
       /\ groupMarkerGroups' = {}
       /\ pc' = "failed"
  /\ UNCHANGED <<
       kind, lockVer, artifactState, artifactLock, artifactGroups,
       receiptArtifactMatch, leanGuard, capturedLock, reqGroups, targetGroups,
       mutated, publishedReady, publishedStaleGroups, attempts
     >>

\* Step 2b: Mutating setup path — ALWAYS removes old ready marker BEFORE mutating!
\*   - algorithm_py (L27-28): rm(marker) + rm(groupMarker); selected = union(prev, groups)
\*   - envstore_py  (L451-479): rm(markerPath); rm(finalDir) if repair or state # "missing_groups"
\*   - native_cmake (L28): rm(openquantum-native.json)
\*   - lean_lake    (L34): rm(openquantum-lean.json)
RemoveOldMarkersBeforeMutate ==
  /\ pc = "precheck"
  /\ (kind = "algorithm_py" => ReaderState(reqGroups) # "prepared")
  \* envstore_py can also enter here when ReaderState = "prepared" under repair=true
  \* after verifyPython returns unhealthy (env-store.mjs:451-478)
  /\ mutated' = TRUE
  /\ IF kind = "algorithm_py" THEN
       /\ targetGroups' = AvailableValidGroups \cup reqGroups
       /\ lockMarker' = 0
       /\ groupMarkerLock' = 0
       /\ groupMarkerGroups' = {}
       /\ UNCHANGED <<artifactState, artifactLock, artifactGroups, receiptArtifactMatch>>
     ELSE IF kind = "envstore_py" THEN
       LET prevState == ReaderState(reqGroups)
       IN
       /\ targetGroups' = AvailableValidGroups \cup reqGroups
       /\ lockMarker' = 0
       /\ IF prevState # "missing_groups" THEN
            \* L477-479: wipes finalDir (including old openquantum-groups.json & venv)
            \* Note: repair on "prepared" ALSO has prevState # "missing_groups" so wipes finalDir!
            /\ groupMarkerLock' = 0
            /\ groupMarkerGroups' = {}
            /\ artifactState' = "absent"
            /\ artifactLock' = 0
            /\ artifactGroups' = {}
          ELSE
            \* Incremental missing_groups sync keeps finalDir & old groupMarker,
            \* while lockMarker=0 ALREADY marks the env not_prepared!
            UNCHANGED <<groupMarkerLock, groupMarkerGroups, artifactState, artifactLock, artifactGroups>>
       /\ UNCHANGED receiptArtifactMatch
     ELSE
       \* native_cmake L28 & lean_lake L34: remove receipt marker before build/checkout
       /\ targetGroups' = {}
       /\ lockMarker' = 0
       /\ UNCHANGED <<
            groupMarkerLock, groupMarkerGroups, artifactState, artifactLock,
            artifactGroups, receiptArtifactMatch
          >>
  /\ pc' = "markers_removed"
  /\ UNCHANGED <<
       kind, lockVer, leanGuard, capturedLock, reqGroups,
       publishedReady, publishedStaleGroups, attempts
     >>

\* Step 3: Begin mutating venv / binary / Lean build directory.
\*   - algorithm_py L30 (`uv sync`), envstore_py L492 (`uv sync`),
\*   - native_cmake L29-55 (checkout + CMake build + atomic binary rename),
\*   - lean_lake L35-63 (copy project files + clone packages + `lake build`).
StartSyncOrBuild ==
  /\ pc = "markers_removed"
  /\ pc' = "syncing"
  /\ artifactState' = "mutating"
  /\ receiptArtifactMatch' = FALSE
  /\ UNCHANGED <<
       kind, lockVer, artifactLock, artifactGroups,
       lockMarker, groupMarkerLock, groupMarkerGroups,
       leanGuard, capturedLock, reqGroups, targetGroups,
       mutated, publishedReady, publishedStaleGroups, attempts
     >>

\* Step 4a: Sync/build completes writing files against the current on-disk lockfile
\* (NOT yet verified!).
FinishSyncOrBuild ==
  /\ pc = "syncing"
  /\ pc' = "verifying"
  /\ artifactState' = "synced_unverified"
  /\ artifactLock' = lockVer
  /\ artifactGroups' = targetGroups
  /\ receiptArtifactMatch' = (kind \in {"native_cmake", "lean_lake"})
  /\ UNCHANGED <<
       kind, lockVer, lockMarker, groupMarkerLock, groupMarkerGroups,
       leanGuard, capturedLock, reqGroups, targetGroups,
       mutated, publishedReady, publishedStaleGroups, attempts
     >>

\* Step 4b: Sync/build fails or is cancelled cleanly (JS throw + catch/cleanup).
\*   - algorithm_py L45-48: catch removes both markers
\*   - envstore_py  L498-501: removes finalDir on uv failure
\*   - native_cmake: throws with marker already removed
\*   - lean_lake    L77: finally removes .openquantum-preparing guard
SyncOrBuildFail ==
  /\ pc = "syncing"
  /\ pc' = "failed"
  /\ IF kind = "envstore_py" THEN
       /\ artifactState' = "absent"
       /\ artifactLock' = 0
       /\ artifactGroups' = {}
       /\ groupMarkerLock' = 0
       /\ groupMarkerGroups' = {}
       /\ UNCHANGED <<lockMarker, leanGuard>>
     ELSE IF kind = "lean_lake" THEN
       /\ leanGuard' = FALSE
       /\ UNCHANGED <<
            artifactState, artifactLock, artifactGroups,
            lockMarker, groupMarkerLock, groupMarkerGroups
          >>
     ELSE
       /\ lockMarker' = 0
       /\ groupMarkerLock' = 0
       /\ groupMarkerGroups' = {}
       /\ UNCHANGED <<artifactState, artifactLock, artifactGroups, leanGuard>>
  /\ UNCHANGED <<
       kind, lockVer, receiptArtifactMatch, capturedLock, reqGroups,
       targetGroups, mutated, publishedReady, publishedStaleGroups, attempts
     >>

\* Step 5: Post-sync verification:
\*   - Re-reads lockfile/manifest/project hashes (fails if lockVer # capturedLock!).
\*   - Runs assertInstalledPythonFiles / verifyPython / CMakeCache compiler / LEAN_PATH check.
VerifyBuild(verifyOk) ==
  /\ pc = "verifying"
  /\ verifyOk \in BOOLEAN
  /\ IF lockVer # capturedLock \/ ~verifyOk THEN
       /\ pc' = "failed"
       /\ UNCHANGED publishedReady
       /\ IF kind = "envstore_py" /\ lockVer # capturedLock THEN
            \* env-store.mjs:503-505 removes finalDir on lock drift; L509 verifyPython
            \* failure leaves finalDir without lockMarker (still not_prepared!)
            /\ artifactState' = "absent"
            /\ artifactLock' = 0
            /\ artifactGroups' = {}
            /\ groupMarkerLock' = 0
            /\ groupMarkerGroups' = {}
            /\ UNCHANGED <<lockMarker, leanGuard>>
          ELSE IF kind = "lean_lake" THEN
            /\ leanGuard' = FALSE
            /\ UNCHANGED <<
                 artifactState, artifactLock, artifactGroups,
                 lockMarker, groupMarkerLock, groupMarkerGroups
               >>
          ELSE
            /\ UNCHANGED <<
                 artifactState, artifactLock, artifactGroups,
                 lockMarker, groupMarkerLock, groupMarkerGroups, leanGuard
               >>
     ELSE
       /\ artifactState' = "verified"
       /\ UNCHANGED <<artifactLock, artifactGroups>>
       /\ IF kind = "envstore_py" THEN
            \* env-store.mjs:511-518: atomically publish openquantum-groups.json FIRST
            \* (while lockMarker is STILL 0 -> still not_prepared until L522!)
            /\ groupMarkerLock' = capturedLock
            /\ groupMarkerGroups' = targetGroups
            /\ pc' = "groups_published"
            /\ UNCHANGED <<lockMarker, publishedReady, leanGuard>>
          ELSE IF kind = "algorithm_py" THEN
            \* setup-open-algorithm-examples.mjs:35-37: atomic rename openquantum-groups.json
            /\ groupMarkerLock' = capturedLock
            /\ groupMarkerGroups' = targetGroups
            /\ publishedReady' = TRUE
            /\ pc' = IF targetGroups = AllGroups THEN "ready_published" ELSE "done"
            /\ UNCHANGED <<lockMarker, leanGuard>>
          ELSE IF kind = "native_cmake" THEN
            \* setup-native-sdk.mjs:62-64: atomic rename openquantum-native.json
            /\ lockMarker' = capturedLock
            /\ publishedReady' = TRUE
            /\ pc' = "done"
            /\ UNCHANGED <<groupMarkerLock, groupMarkerGroups, leanGuard>>
          ELSE
            \* setup-lean-sdk.mjs:70-73: atomic rename openquantum-lean.json
            /\ lockMarker' = capturedLock
            /\ publishedReady' = TRUE
            /\ pc' = "ready_published"
            /\ UNCHANGED <<groupMarkerLock, groupMarkerGroups, leanGuard>>
  /\ UNCHANGED <<
       kind, lockVer, receiptArtifactMatch, capturedLock, reqGroups,
       targetGroups, mutated, publishedStaleGroups, attempts
     >>

\* Step 6a (envstore_py L520-522): atomic rename openquantum-lock.sha256 LAST!
EnvStorePublishLockMarker ==
  /\ kind = "envstore_py"
  /\ pc = "groups_published"
  /\ lockMarker' = capturedLock
  /\ publishedReady' = TRUE
  /\ publishedStaleGroups' =
       (publishedStaleGroups \/ groupMarkerLock # capturedLock \/ groupMarkerGroups # targetGroups)
  /\ pc' = "done"
  /\ UNCHANGED <<
       kind, lockVer, artifactState, artifactLock, artifactGroups,
       groupMarkerLock, groupMarkerGroups, receiptArtifactMatch, leanGuard,
       capturedLock, reqGroups, targetGroups, mutated, attempts
     >>

\* Step 6b (algorithm_py L39-43): after groupMarker is published with all groups,
\* also atomically publish compatibility legacy openquantum-lock.sha256.
AlgorithmPublishLegacyMarker ==
  /\ kind = "algorithm_py"
  /\ pc = "ready_published"
  /\ lockMarker' = capturedLock
  /\ pc' = "done"
  /\ UNCHANGED <<
       kind, lockVer, artifactState, artifactLock, artifactGroups,
       groupMarkerLock, groupMarkerGroups, receiptArtifactMatch, leanGuard,
       capturedLock, reqGroups, targetGroups, mutated, publishedReady,
       publishedStaleGroups, attempts
     >>

\* Step 6c (lean_lake L77): finally { await fs.rmdir(guard); } after receipt published.
LeanReleaseGuard ==
  /\ kind = "lean_lake"
  /\ pc = "ready_published"
  /\ leanGuard' = FALSE
  /\ pc' = "done"
  /\ UNCHANGED <<
       kind, lockVer, artifactState, artifactLock, artifactGroups,
       lockMarker, groupMarkerLock, groupMarkerGroups, receiptArtifactMatch,
       capturedLock, reqGroups, targetGroups, mutated, publishedReady,
       publishedStaleGroups, attempts
     >>

\* Hard crash (SIGKILL / power loss): bypasses catch and finally blocks!
\* Can strike at any active setup phase before "done".
HardCrash ==
  /\ pc \in {"precheck", "markers_removed", "syncing", "verifying", "groups_published", "ready_published"}
  /\ pc' = "crashed"
  /\ UNCHANGED <<
       kind, lockVer, artifactState, artifactLock, artifactGroups,
       lockMarker, groupMarkerLock, groupMarkerGroups, receiptArtifactMatch,
       leanGuard, capturedLock, reqGroups, targetGroups,
       mutated, publishedReady, publishedStaleGroups, attempts
     >>

Done ==
  /\ pc \in {"done", "failed", "crashed"}
  /\ UNCHANGED vars

Next ==
  \/ LockDrift
  \/ \E req \in SUBSET AllGroups : StartSetup(req)
  \/ \E h \in BOOLEAN : ReusePrepared(h)
  \/ RemoveOldMarkersBeforeMutate
  \/ StartSyncOrBuild
  \/ FinishSyncOrBuild
  \/ SyncOrBuildFail
  \/ \E ok \in BOOLEAN : VerifyBuild(ok)
  \/ EnvStorePublishLockMarker
  \/ AlgorithmPublishLegacyMarker
  \/ LeanReleaseGuard
  \/ HardCrash
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ kind \in Kinds
  /\ lockVer \in 1..2
  /\ artifactState \in ArtifactStates
  /\ artifactLock \in 0..2
  /\ artifactGroups \subseteq AllGroups
  /\ lockMarker \in 0..2
  /\ groupMarkerLock \in 0..2
  /\ groupMarkerGroups \subseteq AllGroups
  /\ receiptArtifactMatch \in BOOLEAN
  /\ leanGuard \in BOOLEAN
  /\ pc \in Pcs
  /\ capturedLock \in 0..2
  /\ reqGroups \subseteq AllGroups
  /\ targetGroups \subseteq AllGroups
  /\ mutated \in BOOLEAN
  /\ publishedReady \in BOOLEAN
  /\ publishedStaleGroups \in BOOLEAN
  /\ attempts \in 0..2

\* Property 1 (A04): Old ready/group markers are removed BEFORE mutating the
\* venv, binary, or Lean project; during mutation or verification, no reader
\* ever observes "prepared".
MarkerRemovedBeforeMutation ==
  (pc \in {"markers_removed", "syncing", "verifying", "groups_published"}
    \/ artifactState \in {"mutating", "synced_unverified"})
  => \A g \in SUBSET AllGroups : ValidGroupReq(g) => ReaderState(g) # "prepared"

\* Property 2 (A04): Whenever any reader observes "prepared" for group set g,
\* the on-disk artifact is verified, matches the current lockVer, and contains
\* every group in g.
ReadyImpliesVerifiedAndMatchingLock ==
  \A g \in SUBSET AllGroups :
    (ValidGroupReq(g) /\ ReaderState(g) = "prepared")
    => (artifactState = "verified" /\ artifactLock = lockVer /\ g \subseteq artifactGroups)

\* Property 3 (A04): Any failure, cancellation, or hard crash during a mutating
\* install before the atomic ready publish point leaves an unready state—never
\* reusing a stale success marker.
FailureOrCrashLeavesUnready ==
  (mutated /\ ~publishedReady /\ pc \in {"failed", "crashed"})
  => \A g \in SUBSET AllGroups : ValidGroupReq(g) => ReaderState(g) # "prepared"

\* Property 4 (A04): Requesting a missing dependency group is never treated as
\* prepared until the union of groups is synced, verified, and atomically published.
AddingGroupRequiresReverification ==
  (kind \in {"algorithm_py", "envstore_py"} /\ ~(reqGroups \subseteq artifactGroups))
  => ReaderState(reqGroups) # "prepared"

\* Property 5 (A04, env-store.mjs): openquantum-lock.sha256 is never atomically
\* published ahead of openquantum-groups.json.
AtomicPublishOrderEnvStore ==
  ~publishedStaleGroups

\* Property 6 (A04, setup-lean-sdk.mjs): A hard crash during Lean setup leaves
\* .openquantum-preparing on disk so subsequent runs require inspection, while
\* clean completion or normal error always removes the guard in finally.
LeanGuardDiscipline ==
  kind = "lean_lake" =>
    /\ (pc = "crashed" => leanGuard)
    /\ (pc \in {"done", "failed"} => ~leanGuard)

=============================================================================
