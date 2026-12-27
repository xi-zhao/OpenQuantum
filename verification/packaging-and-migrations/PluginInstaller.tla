----------------------- MODULE PluginInstaller --------------------------
(*
 * Formal model of OpenQuantum's Codex plugin installer (STATE_LIFECYCLES.md
 * protocol F03) and standalone skill-suite host installer.
 *
 * Covered source code (sync commit recorded in verify-packaging-and-migrations):
 *   - scripts/install-codex-plugin.mjs:88-253
 *       withMarketplaceLock (L88-119), atomicWriteFile (L121-130),
 *       unpackPlugin (L132-154), updateMarketplace (L156-172),
 *       installPlugin (L181-253): exclusive content-digest dir creation
 *       (L195-201), unpack/npm/probe -> installed.json marker (L202-220),
 *       cleanup of newly created dir only (L221-224), locked marketplace
 *       read/update/atomic-rename (L228-235), host probe/enable + locked
 *       atomic rollback on failure (L236-251)
 *   - src/skill-suite/runtime/installer.mjs:155-429
 *       isManagedOpenQuantumSkillDir (L155-167),
 *       isRetiredOpenQuantumSkillDir (L169-176),
 *       validateSourceSkillsRoot (L233-257),
 *       installSkillSuite (L259-361: Pass 1 fail-closed preflight across all
 *       targets L269-305, Pass 2 retire + staged rename L307-351),
 *       uninstallSkillSuite (L363-429: Pass 1 fail-closed preflight L371-407,
 *       Pass 2 remove managed/retired only L409-424)
 *
 * Roles & Bounds:
 *   - `mode` selected at Init from {"codex_plugin", "skill_suite"}.
 *   - In `codex_plugin` mode: 1 installPlugin run over all initial destination
 *     states (absent, partial unmarked dir, matching marker, mismatched marker)
 *     and marketplace states (none, managed, unowned), with 1 cooperative
 *     concurrent marketplace writer serialized by withMarketplaceLock.
 *   - In `skill_suite` mode: 2 host targets (t1, t2) under install,
 *     install_dry, uninstall, and uninstall_dry, covering third-party skills,
 *     colliding third-party directories, retired OQ dirs, unrecognized dirs,
 *     regular files, and symlinks.
 *
 * Every action maps to one indivisible synchronous block or durable FS syscall
 * in scripts/install-codex-plugin.mjs or src/skill-suite/runtime/installer.mjs.
 *)
EXTENDS Naturals

Modes == {"codex_plugin", "skill_suite"}
Targets == {"t1", "t2"}

CxPcs == {
  "idle",
  "unpacking",
  "write_marker",
  "probe_existing",
  "market_read",
  "market_locked_read",
  "market_staged",
  "host_enable",
  "rollback_wait",
  "rollback_check",
  "rollback_apply",
  "done_ok",
  "done_failed",
  "crashed"
}

DestStates == {"absent", "partial_unmarked", "unpacking", "installed_match", "installed_mismatch"}
InitDestStates == {"absent", "partial_unmarked", "installed_match", "installed_mismatch"}
MarketVals == {"none", "prev_managed", "prev_unowned", "updated_by_run", "concurrent_edit"}
InitMarketVals == {"none", "prev_managed", "prev_unowned"}
SavedPrevVals == InitMarketVals \cup {"concurrent_edit"}
MarketLocks == {"none", "installer"}

SkOps == {"install", "install_dry", "uninstall", "uninstall_dry"}
SkPcs == {"idle", "pass2_t1", "pass2_t2", "done_ok", "done_failed"}
TargetSafes == {"dir", "symlink"}
SuiteSlots == {"absent", "oq_old", "oq_new", "third_party_collision", "symlink", "file"}
InitSuiteSlots == {"absent", "oq_old", "third_party_collision", "symlink", "file"}
RetiredSlots == {"absent", "oq_retired", "unrecognized_dir", "symlink"}

VARIABLES
  mode,

  \* Codex plugin installer state (F03: scripts/install-codex-plugin.mjs)
  cxPc,
  destState,
  initDestState,
  createdDest,
  runtimeProbed,
  hostEnabled,
  marketVal,
  initMarketVal,
  savedPrev,
  marketLock,
  concurrentEdited,
  tempExists,

  \* Codex ghost safety latches
  adoptedPartialOrMismatch,
  deletedPreexistingDest,
  overwroteUnownedMarket,
  clobberedConcurrentMarket,

  \* Skill-suite installer state (src/skill-suite/runtime/installer.mjs)
  skOp,
  skPc,
  targetSafe,
  suiteSlot,
  initSuiteSlot,
  retiredSlot,
  initRetiredSlot,
  thirdPartyOther,
  planRemoveRetired,
  planRemoveSuite,
  skMutated,
  skPreflightFailed

vars == <<
  mode,
  cxPc, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
  marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
  adoptedPartialOrMismatch, deletedPreexistingDest,
  overwroteUnownedMarket, clobberedConcurrentMarket,
  skOp, skPc, targetSafe, suiteSlot, initSuiteSlot,
  retiredSlot, initRetiredSlot, thirdPartyOther,
  planRemoveRetired, planRemoveSuite, skMutated, skPreflightFailed
>>

CodexVars == <<
  cxPc, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
  marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
  adoptedPartialOrMismatch, deletedPreexistingDest,
  overwroteUnownedMarket, clobberedConcurrentMarket
>>

SkillVars == <<
  skOp, skPc, targetSafe, suiteSlot, initSuiteSlot,
  retiredSlot, initRetiredSlot, thirdPartyOther,
  planRemoveRetired, planRemoveSuite, skMutated, skPreflightFailed
>>

InitCodex ==
  /\ mode = "codex_plugin"
  /\ cxPc = "idle"
  /\ initDestState \in InitDestStates
  /\ destState = initDestState
  /\ createdDest = FALSE
  /\ runtimeProbed = FALSE
  /\ hostEnabled = FALSE
  /\ initMarketVal \in InitMarketVals
  /\ marketVal = initMarketVal
  /\ savedPrev = "none"
  /\ marketLock = "none"
  /\ concurrentEdited = FALSE
  /\ tempExists = FALSE
  /\ adoptedPartialOrMismatch = FALSE
  /\ deletedPreexistingDest = FALSE
  /\ overwroteUnownedMarket = FALSE
  /\ clobberedConcurrentMarket = FALSE
  \* Unused skill-suite variables fixed to neutral defaults
  /\ skOp = "install"
  /\ skPc = "done_ok"
  /\ targetSafe = [t \in Targets |-> "dir"]
  /\ initSuiteSlot = [t \in Targets |-> "absent"]
  /\ suiteSlot = initSuiteSlot
  /\ initRetiredSlot = [t \in Targets |-> "absent"]
  /\ retiredSlot = initRetiredSlot
  /\ thirdPartyOther = [t \in Targets |-> TRUE]
  /\ planRemoveRetired = [t \in Targets |-> FALSE]
  /\ planRemoveSuite = [t \in Targets |-> FALSE]
  /\ skMutated = FALSE
  /\ skPreflightFailed = FALSE

InitSkillSuite ==
  /\ mode = "skill_suite"
  /\ skOp \in SkOps
  /\ skPc = "idle"
  /\ \E t2Safe \in TargetSafes,
        s1 \in {"absent", "oq_old", "third_party_collision"},
        r1 \in {"absent", "oq_retired"},
        s2 \in InitSuiteSlots,
        r2 \in RetiredSlots :
       /\ targetSafe = [t \in Targets |-> IF t = "t1" THEN "dir" ELSE t2Safe]
       /\ (t2Safe = "symlink" => (s2 = "absent" /\ r2 = "absent"))
       /\ initSuiteSlot = [t \in Targets |-> IF t = "t1" THEN s1 ELSE s2]
       /\ initRetiredSlot = [t \in Targets |-> IF t = "t1" THEN r1 ELSE r2]
  /\ suiteSlot = initSuiteSlot
  /\ retiredSlot = initRetiredSlot
  /\ thirdPartyOther = [t \in Targets |-> TRUE]
  /\ planRemoveRetired = [t \in Targets |-> FALSE]
  /\ planRemoveSuite = [t \in Targets |-> FALSE]
  /\ skMutated = FALSE
  /\ skPreflightFailed = FALSE
  \* Unused Codex variables fixed to neutral defaults
  /\ cxPc = "done_ok"
  /\ initDestState = "absent"
  /\ destState = "absent"
  /\ createdDest = FALSE
  /\ runtimeProbed = FALSE
  /\ hostEnabled = FALSE
  /\ initMarketVal = "none"
  /\ marketVal = "none"
  /\ savedPrev = "none"
  /\ marketLock = "none"
  /\ concurrentEdited = FALSE
  /\ tempExists = FALSE
  /\ adoptedPartialOrMismatch = FALSE
  /\ deletedPreexistingDest = FALSE
  /\ overwroteUnownedMarket = FALSE
  /\ clobberedConcurrentMarket = FALSE

Init == InitCodex \/ InitSkillSuite

\* ---------------------------------------------------------------------------
\* Part A: Codex Plugin Installer (F03: scripts/install-codex-plugin.mjs)
\* ---------------------------------------------------------------------------

\* L92-98: readOptional(marker); digest check (L94); exclusive fs.mkdir(destination) (L98)
\* Notice L98 runs OUTSIDE the try/catch (L99-121), so EEXIST on partial_unmarked
\* never enters catch and never deletes or adopts the pre-existing directory.
CodexCheckMarkerAndMkdir ==
  /\ mode = "codex_plugin"
  /\ cxPc = "idle"
  /\ IF destState = "installed_mismatch" THEN
       \* L94: existing installed.json has a different sha256 -> throw
       /\ cxPc' = "done_failed"
       /\ UNCHANGED <<destState, createdDest, adoptedPartialOrMismatch>>
     ELSE IF destState = "installed_match" THEN
       \* L95 skipped; proceed to L123 probePlugin(pluginDirectory)
       /\ cxPc' = "probe_existing"
       /\ UNCHANGED <<destState, createdDest, adoptedPartialOrMismatch>>
     ELSE IF destState = "partial_unmarked" THEN
       \* L98: exclusive fs.mkdir(destination) throws EEXIST before try/catch
       /\ cxPc' = "done_failed"
       /\ UNCHANGED <<destState, createdDest, adoptedPartialOrMismatch>>
     ELSE
       \* destState = "absent": L98 exclusive mkdir succeeds
       /\ destState' = "unpacking"
       /\ createdDest' = TRUE
       /\ cxPc' = "unpacking"
       /\ UNCHANGED adoptedPartialOrMismatch
  /\ UNCHANGED <<
       mode, initDestState, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       deletedPreexistingDest, overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L202-219: extract archive + npm ci + rewrite mcp.json + probePlugin version match
CodexUnpackAndProbeOk ==
  /\ mode = "codex_plugin"
  /\ cxPc = "unpacking"
  /\ runtimeProbed' = TRUE
  /\ cxPc' = "write_marker"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L202-224: unpack, npm ci, mcp.json patch, or probePlugin fails -> catch deletes ONLY newly created destination
CodexUnpackOrProbeFail ==
  /\ mode = "codex_plugin"
  /\ cxPc \in {"unpacking", "write_marker"}
  /\ deletedPreexistingDest' = (deletedPreexistingDest \/ ~createdDest)
  /\ destState' = "absent"
  /\ cxPc' = "done_failed"
  /\ UNCHANGED <<
       mode, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* Process crashes mid-unpack before catch or marker write -> leaves partial_unmarked dir
CodexCrashDuringUnpack ==
  /\ mode = "codex_plugin"
  /\ cxPc \in {"unpacking", "write_marker"}
  /\ destState' = "partial_unmarked"
  /\ cxPc' = "crashed"
  /\ UNCHANGED <<
       mode, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L220: await fs.writeFile(marker, json({ sha256, version, probe }))
CodexWriteMarker ==
  /\ mode = "codex_plugin"
  /\ cxPc = "write_marker"
  /\ destState' = "installed_match"
  /\ cxPc' = "market_read"
  /\ UNCHANGED <<
       mode, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L226-227: probePlugin on previously installed destination succeeds
CodexProbeExistingOk ==
  /\ mode = "codex_plugin"
  /\ cxPc = "probe_existing"
  /\ runtimeProbed' = TRUE
  /\ cxPc' = "market_read"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L226-227: probePlugin on previously installed destination fails -> does NOT delete existing dir
CodexProbeExistingFail ==
  /\ mode = "codex_plugin"
  /\ cxPc = "probe_existing"
  /\ cxPc' = "done_failed"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L230: acquire cross-process directory mutex via withMarketplaceLock(marketplacePath, ...)
CodexMarketLockAcquire ==
  /\ mode = "codex_plugin"
  /\ cxPc = "market_read"
  /\ marketLock = "none"
  /\ marketLock' = "installer"
  /\ cxPc' = "market_locked_read"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L231-234 (under lock): readOptional(marketplacePath), updateMarketplace() ownership check (L156-172),
\* write temp file (L127)
CodexMarketReadAndStage ==
  /\ mode = "codex_plugin"
  /\ cxPc = "market_locked_read"
  /\ IF marketVal = "prev_unowned" THEN
       \* L167: existing OpenQuantum entry is not owned by this installer -> throw, finally releases lock
       /\ marketLock' = "none"
       /\ cxPc' = "done_failed"
       /\ UNCHANGED <<savedPrev, tempExists>>
     ELSE
       /\ savedPrev' = marketVal
       /\ tempExists' = TRUE
       /\ cxPc' = "market_staged"
       /\ UNCHANGED marketLock
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, concurrentEdited,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L128, L234-235 (under lock): atomic fs.rename(temporary, marketplacePath), then release lock in finally
CodexMarketPublishRename ==
  /\ mode = "codex_plugin"
  /\ cxPc = "market_staged"
  /\ overwroteUnownedMarket' = (overwroteUnownedMarket \/ marketVal = "prev_unowned")
  /\ clobberedConcurrentMarket' =
       (clobberedConcurrentMarket \/ (marketVal = "concurrent_edit" /\ savedPrev # "concurrent_edit"))
  /\ marketVal' = "updated_by_run"
  /\ tempExists' = FALSE
  /\ marketLock' = "none"
  /\ cxPc' = "host_enable"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       initMarketVal, savedPrev, concurrentEdited,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       SkillVars
     >>

\* L237-239: probeHostPlugin confirms MCP server + codex plugin add succeeds
CodexHostEnableOk ==
  /\ mode = "codex_plugin"
  /\ cxPc = "host_enable"
  /\ adoptedPartialOrMismatch' =
       (adoptedPartialOrMismatch \/ initDestState \in {"partial_unmarked", "installed_mismatch"})
  /\ hostEnabled' = TRUE
  /\ cxPc' = "done_ok"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       deletedPreexistingDest, overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L237-241: probeHostPlugin or codex plugin add fails -> enters catch rollback
CodexHostEnableFail ==
  /\ mode = "codex_plugin"
  /\ cxPc = "host_enable"
  /\ cxPc' = "rollback_wait"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, marketLock, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L242: acquire cross-process directory mutex before inspecting/rolling back marketplace.json
CodexRollbackLockAcquire ==
  /\ mode = "codex_plugin"
  /\ cxPc = "rollback_wait"
  /\ marketLock = "none"
  /\ marketLock' = "installer"
  /\ cxPc' = "rollback_check"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L243 (under lock): await readOptional(marketplacePath) === updated
CodexRollbackCheckMarket ==
  /\ mode = "codex_plugin"
  /\ cxPc = "rollback_check"
  /\ IF marketVal = "updated_by_run" THEN
       /\ cxPc' = "rollback_apply"
       /\ UNCHANGED marketLock
     ELSE
       \* Concurrent edit detected under lock -> leave marketplace untouched, release lock
       /\ marketLock' = "none"
       /\ cxPc' = "done_failed"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       marketVal, initMarketVal, savedPrev, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* L244-247 (under lock): if (previous === null) fs.rm(marketplacePath, { force: true })
\* else atomicWriteFile(marketplacePath, previous) via temp+rename, then release lock in finally
CodexRollbackApply ==
  /\ mode = "codex_plugin"
  /\ cxPc = "rollback_apply"
  /\ clobberedConcurrentMarket' = (clobberedConcurrentMarket \/ marketVal = "concurrent_edit")
  /\ marketVal' = savedPrev
  /\ marketLock' = "none"
  /\ cxPc' = "done_failed"
  /\ UNCHANGED <<
       mode, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       initMarketVal, savedPrev, concurrentEdited, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest, overwroteUnownedMarket,
       SkillVars
     >>

\* Cooperative concurrent marketplace writer (second installPlugin run or locked marketplace editor)
\* acquires and releases the shared withMarketplaceLock only when marketLock = "none".
\* Preserves unowned OpenQuantum entries (updateMarketplace ownership rule).
ConcurrentMarketplaceWrite ==
  /\ mode = "codex_plugin"
  /\ ~concurrentEdited
  /\ marketLock = "none"
  /\ marketVal # "prev_unowned"
  /\ cxPc \in {"market_read", "market_locked_read", "market_staged", "host_enable", "rollback_wait", "rollback_check", "rollback_apply"}
  /\ marketVal' = "concurrent_edit"
  /\ concurrentEdited' = TRUE
  /\ UNCHANGED <<
       mode, cxPc, destState, initDestState, createdDest, runtimeProbed, hostEnabled,
       initMarketVal, savedPrev, marketLock, tempExists,
       adoptedPartialOrMismatch, deletedPreexistingDest,
       overwroteUnownedMarket, clobberedConcurrentMarket,
       SkillVars
     >>

\* ---------------------------------------------------------------------------
\* Part B: Standalone Skill-Suite Installer (src/skill-suite/runtime/installer.mjs)
\* ---------------------------------------------------------------------------

\* Pass 1 (install: L269-305; uninstall: L371-407): fail-closed pre-flight across ALL targets
\* before mutating ANY target (also runs on dryRun).
SkillPass1Preflight ==
  /\ mode = "skill_suite"
  /\ skPc = "idle"
  /\ IF skOp \in {"install", "install_dry"} THEN
       IF \E t \in Targets :
            \/ targetSafe[t] = "symlink"
            \/ retiredSlot[t] \in {"unrecognized_dir", "symlink"}
            \/ suiteSlot[t] \in {"third_party_collision", "symlink", "file"}
       THEN
         /\ skPreflightFailed' = TRUE
         /\ skPc' = "done_failed"
         /\ UNCHANGED <<planRemoveRetired, planRemoveSuite>>
       ELSE
         /\ planRemoveRetired' = [t \in Targets |-> retiredSlot[t] = "oq_retired"]
         /\ planRemoveSuite' = [t \in Targets |-> FALSE]
         /\ skPc' = "pass2_t1"
         /\ UNCHANGED skPreflightFailed
     ELSE
       \* uninstall / uninstall_dry (L371-407): rejects symlinks and non-dir files,
       \* skips non-managed colliding third-party dirs without throwing.
       IF \E t \in Targets :
            \/ targetSafe[t] = "symlink"
            \/ retiredSlot[t] = "symlink"
            \/ suiteSlot[t] \in {"symlink", "file"}
       THEN
         /\ skPreflightFailed' = TRUE
         /\ skPc' = "done_failed"
         /\ UNCHANGED <<planRemoveRetired, planRemoveSuite>>
       ELSE
         /\ planRemoveRetired' = [t \in Targets |-> retiredSlot[t] = "oq_retired"]
         /\ planRemoveSuite' = [t \in Targets |-> suiteSlot[t] \in {"oq_old", "oq_new"}]
         /\ skPc' = "pass2_t1"
         /\ UNCHANGED skPreflightFailed
  /\ UNCHANGED <<
       mode, CodexVars, skOp, targetSafe, suiteSlot, initSuiteSlot,
       retiredSlot, initRetiredSlot, thirdPartyOther, skMutated
     >>

\* Pass 2 (install: L307-351; uninstall: L409-424): execute mutations per target
SkillPass2Target(t) ==
  /\ mode = "skill_suite"
  /\ ((t = "t1" /\ skPc = "pass2_t1") \/ (t = "t2" /\ skPc = "pass2_t2"))
  /\ LET nextPc == IF t = "t1" THEN "pass2_t2" ELSE "done_ok" IN
     IF skOp \in {"install_dry", "uninstall_dry"} THEN
       /\ skPc' = nextPc
       /\ UNCHANGED <<suiteSlot, retiredSlot, skMutated>>
     ELSE IF skOp = "install" THEN
       /\ retiredSlot' = [retiredSlot EXCEPT ![t] = IF planRemoveRetired[t] THEN "absent" ELSE @]
       /\ suiteSlot' = [suiteSlot EXCEPT ![t] = "oq_new"]
       /\ skMutated' = TRUE
       /\ skPc' = nextPc
     ELSE
       \* uninstall: remove ONLY managed OQ skills and verified retired OQ dirs
       /\ retiredSlot' = [retiredSlot EXCEPT ![t] = IF planRemoveRetired[t] THEN "absent" ELSE @]
       /\ suiteSlot' = [suiteSlot EXCEPT ![t] = IF planRemoveSuite[t] THEN "absent" ELSE @]
       /\ skMutated' = (skMutated \/ planRemoveRetired[t] \/ planRemoveSuite[t])
       /\ skPc' = nextPc
  /\ UNCHANGED <<
       mode, CodexVars, skOp, targetSafe, initSuiteSlot,
       initRetiredSlot, thirdPartyOther, planRemoveRetired, planRemoveSuite,
       skPreflightFailed
     >>

\* Pass 2 install staging/rename error (L335-338): cleans staging, preserves third-party skills
SkillPass2InstallFail(t) ==
  /\ mode = "skill_suite"
  /\ skOp = "install"
  /\ ((t = "t1" /\ skPc = "pass2_t1") \/ (t = "t2" /\ skPc = "pass2_t2"))
  /\ skPc' = "done_failed"
  /\ UNCHANGED <<
       mode, CodexVars, skOp, targetSafe, suiteSlot, initSuiteSlot,
       retiredSlot, initRetiredSlot, thirdPartyOther,
       planRemoveRetired, planRemoveSuite, skMutated, skPreflightFailed
     >>

Done ==
  /\ IF mode = "codex_plugin" THEN
       cxPc \in {"done_ok", "done_failed", "crashed"}
     ELSE
       skPc \in {"done_ok", "done_failed"}
  /\ UNCHANGED vars

Next ==
  \/ CodexCheckMarkerAndMkdir
  \/ CodexUnpackAndProbeOk
  \/ CodexUnpackOrProbeFail
  \/ CodexCrashDuringUnpack
  \/ CodexWriteMarker
  \/ CodexProbeExistingOk
  \/ CodexProbeExistingFail
  \/ CodexMarketLockAcquire
  \/ CodexMarketReadAndStage
  \/ CodexMarketPublishRename
  \/ CodexHostEnableOk
  \/ CodexHostEnableFail
  \/ CodexRollbackLockAcquire
  \/ CodexRollbackCheckMarket
  \/ CodexRollbackApply
  \/ ConcurrentMarketplaceWrite
  \/ SkillPass1Preflight
  \/ \E t \in Targets : SkillPass2Target(t) \/ SkillPass2InstallFail(t)
  \/ Done

Spec == Init /\ [][Next]_vars

\* ---------------------------------------------------------------------------
\* Safety Invariants
\* ---------------------------------------------------------------------------

TypeOK ==
  /\ mode \in Modes
  /\ cxPc \in CxPcs
  /\ destState \in DestStates
  /\ initDestState \in InitDestStates
  /\ createdDest \in BOOLEAN
  /\ runtimeProbed \in BOOLEAN
  /\ hostEnabled \in BOOLEAN
  /\ marketVal \in MarketVals
  /\ initMarketVal \in InitMarketVals
  /\ savedPrev \in SavedPrevVals
  /\ marketLock \in MarketLocks
  /\ concurrentEdited \in BOOLEAN
  /\ tempExists \in BOOLEAN
  /\ adoptedPartialOrMismatch \in BOOLEAN
  /\ deletedPreexistingDest \in BOOLEAN
  /\ overwroteUnownedMarket \in BOOLEAN
  /\ clobberedConcurrentMarket \in BOOLEAN
  /\ skOp \in SkOps
  /\ skPc \in SkPcs
  /\ \A t \in Targets :
       /\ targetSafe[t] \in TargetSafes
       /\ suiteSlot[t] \in SuiteSlots
       /\ initSuiteSlot[t] \in InitSuiteSlots
       /\ retiredSlot[t] \in RetiredSlots
       /\ initRetiredSlot[t] \in RetiredSlots
       /\ thirdPartyOther[t] \in BOOLEAN
       /\ planRemoveRetired[t] \in BOOLEAN
       /\ planRemoveSuite[t] \in BOOLEAN
  /\ skMutated \in BOOLEAN
  /\ skPreflightFailed \in BOOLEAN

\* Property 1 (F03): A pre-existing partial unmarked or mismatched directory is
\* never adopted and never deleted by installPlugin.
PartialDirNeverAdoptedOrDeleted ==
  mode = "codex_plugin" =>
    /\ ~adoptedPartialOrMismatch
    /\ ~deletedPreexistingDest
    /\ (initDestState \in {"partial_unmarked", "installed_mismatch"} =>
          destState = initDestState /\ ~hostEnabled)

\* Property 2 (F03): Host enablement requires a verified runtime probe and installed.json marker.
EnabledRequiresVerifiedRuntimeAndMarker ==
  (mode = "codex_plugin" /\ hostEnabled) =>
    (destState = "installed_match" /\ runtimeProbed)

\* Property 3 (F03): An existing unowned OpenQuantum marketplace entry is never overwritten.
UnownedMarketplaceNeverOverwritten ==
  mode = "codex_plugin" =>
    /\ ~overwroteUnownedMarket
    /\ (initMarketVal = "prev_unowned" => marketVal = "prev_unowned")

\* Property 4 (F03): Neither marketplace publish nor registration-failure rollback
\* ever clobbers a concurrent edit to marketplace.json.
ConcurrentMarketplaceEditNeverClobbered ==
  mode = "codex_plugin" => ~clobberedConcurrentMarket

\* Property 5 (installer.mjs): Third-party skills (unrelated or colliding without
\* OpenQuantum signature), unrecognized retired dirs, and symlinks/files are never overwritten or deleted.
ThirdPartySkillsPreserved ==
  mode = "skill_suite" =>
    \A t \in Targets :
      /\ thirdPartyOther[t] = TRUE
      /\ (initSuiteSlot[t] \in {"third_party_collision", "symlink", "file"} =>
            suiteSlot[t] = initSuiteSlot[t])
      /\ (initRetiredSlot[t] \in {"unrecognized_dir", "symlink"} =>
            retiredSlot[t] = initRetiredSlot[t])

\* Property 6 (installer.mjs): Pass 1 pre-flight failure on any target prevents mutation
\* on ALL targets, and dry-run never mutates disk.
PreflightAtomicAcrossTargets ==
  mode = "skill_suite" =>
    /\ (skPreflightFailed => ~skMutated)
    /\ (skOp \in {"install_dry", "uninstall_dry"} => ~skMutated)

\* Property 7 (installer.mjs): Successful non-dry install prunes retired OQ skills
\* and installs managed OQ skills across all targets.
RetiredPrunedOnInstallSuccess ==
  (mode = "skill_suite" /\ skOp = "install" /\ skPc = "done_ok") =>
    \A t \in Targets :
      /\ suiteSlot[t] = "oq_new"
      /\ retiredSlot[t] = "absent"

=============================================================================
