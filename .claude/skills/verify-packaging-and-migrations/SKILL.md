---
name: verify-packaging-and-migrations
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for Codex plugin
  installation and standalone skill-suite installation (F03:
  scripts/install-codex-plugin.mjs, src/skill-suite/runtime/installer.mjs),
  managed Home files and OpenMAIC UI overlay ownership (F04:
  scripts/lib/managed-home-files.mjs, desktop-profile-bundle.mjs,
  openmaic-ui-source.mjs), and one-time migrations plus staged source/payload
  publish (F05+F06: desktop-preparation-migration.mjs, desktop-environment.mjs,
  desktop-credential-migration.mjs, src/channels/cc-connect.mjs,
  src/learning/ui-service.mjs, install-pinned-source.mjs, desktop-payload.mjs,
  desktop/install.mjs, src/lib/sdk-source.mjs). Use before merging any change
  to plugin/skill-suite installers, managed Home ownership, migrations, or
  staged source/payload publication.
---

# Verify Packaging, Managed Home Ownership, and Staged Migrations (TLA+ / TLC)

This skill bundles three focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **F03**, **F04**, **F05**, and **F06**, plus standalone skill-suite installation (`src/skill-suite/runtime/installer.mjs`), across OpenQuantum's packaging, managed Home file ownership, one-time migration, and staged source/payload publish flows.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `33949d264ad35eed83dc4aa8ce2999a71a91add7`
- **Model 1 (`PluginInstaller`, F03 + skill-suite installer)**: [PluginInstaller.tla](../../../verification/packaging-and-migrations/PluginInstaller.tla), [PluginInstaller.cfg](../../../verification/packaging-and-migrations/PluginInstaller.cfg), [PluginInstaller.view.mjs](../../../verification/packaging-and-migrations/PluginInstaller.view.mjs)
- **Model 2 (`ManagedHomeFiles`, F04)**: [ManagedHomeFiles.tla](../../../verification/packaging-and-migrations/ManagedHomeFiles.tla), [ManagedHomeFiles.cfg](../../../verification/packaging-and-migrations/ManagedHomeFiles.cfg), [ManagedHomeFiles.view.mjs](../../../verification/packaging-and-migrations/ManagedHomeFiles.view.mjs)
- **Model 3 (`StagedPublishAndMigration`, F05 + F06)**: [StagedPublishAndMigration.tla](../../../verification/packaging-and-migrations/StagedPublishAndMigration.tla), [StagedPublishAndMigration.cfg](../../../verification/packaging-and-migrations/StagedPublishAndMigration.cfg), [StagedPublishAndMigration.view.mjs](../../../verification/packaging-and-migrations/StagedPublishAndMigration.view.mjs)
- **Runner**: [check.mjs](../../../verification/packaging-and-migrations/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 33949d264ad35eed83dc4aa8ce2999a71a91add7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- **F03 + standalone skill-suite installer (`PluginInstaller`)**
  - [scripts/install-codex-plugin.mjs](../../../scripts/install-codex-plugin.mjs)
    - `unpackPlugin` (lines 29-51), `updateMarketplace` (lines 53-69), `installPlugin` (lines 78-147: marker check & exclusive `fs.mkdir(destination)` L92-98, unpack/npm/mcp.json/probe -> `installed.json` L99-117, catch cleanup of newly created dir only L118-121, marketplace read/stage -> check -> rename L125-135, host probe/enable & rollback L136-146)
  - [src/skill-suite/runtime/installer.mjs](../../../src/skill-suite/runtime/installer.mjs)
    - `isManagedOpenQuantumSkillDir` (lines 155-167), `isRetiredOpenQuantumSkillDir` (lines 169-176), `validateSourceSkillsRoot` (lines 233-257), `installSkillSuite` (lines 259-361: Pass 1 fail-closed pre-flight across all targets L269-305, Pass 2 retire + staged rename L307-351), `uninstallSkillSuite` (lines 363-429: Pass 1 pre-flight L371-407, Pass 2 managed/retired removal L409-424)
- **F04 (`ManagedHomeFiles`)**
  - [scripts/lib/managed-home-files.mjs](../../../scripts/lib/managed-home-files.mjs)
    - `readManagedHomeState` (lines 6-13), `writeManagedHomeFiles` (lines 17-71: path/link checks L23-25, matching-default adoption L32-35, user-edit/user-deletion preservation + candidate default emission L36-42, atomic target writes L47-56, atomic `.openquantum-home.json` write last L57-69)
  - [scripts/lib/desktop-profile-bundle.mjs](../../../scripts/lib/desktop-profile-bundle.mjs)
    - `desktopHomePatchMigration` (lines 22-50: byte-proven default migration L34-39, invalid YAML and edited `@openquantum/` rejection L41-48, non-OpenQuantum user patch preservation L49)
  - [scripts/lib/openmaic-ui-source.mjs](../../../scripts/lib/openmaic-ui-source.mjs)
    - `patchOpenMaicUiSource` (lines 332-344), `applyOpenMaicUiOverlay` (lines 346-426: pinned `HEAD` check L348-349, pre-check all upstream patched files L359-386, pre-check all added overlay files L409-414, file writes after all checks pass L416-422, `.openquantum-ui.json` manifest written last L423-424)
- **F05 + F06 (`StagedPublishAndMigration`)**
  - [scripts/lib/desktop-preparation-migration.mjs](../../../scripts/lib/desktop-preparation-migration.mjs)
    - `planDesktopPreparation` (lines 42-107), `migrateDesktopPreparation` (lines 109-122: nested `withLock`, `expected` pre-check, ordered `atomicWrite` with `migration.json` last, user preset ownership preserved)
  - [scripts/lib/desktop-environment.mjs](../../../scripts/lib/desktop-environment.mjs)
    - `desktopLaunchEnvironment` (lines 101-110), `persistDesktopCredentials` (lines 114-142: symlink check on marker, never overwrite existing native credential, atomic marker write after `credentials.set`, adopted deletions never resurrected from `.env`)
  - [scripts/lib/desktop-credential-migration.mjs](../../../scripts/lib/desktop-credential-migration.mjs)
    - `migrateDesktopCredentials` (lines 14-58: `withFileLock`, owner-only non-link check, non-grant record refusal, verified private backup before `writeFileAtomic`)
  - [src/channels/cc-connect.mjs](../../../src/channels/cc-connect.mjs)
    - `ensureCcConnectConfig` (lines 212-246: exclusive `wx` create, `withFileLock` exact managed launcher match, private `.pre-dsh-0.1.5` backup before `writeFileAtomic`)
  - [src/learning/ui-service.mjs](../../../src/learning/ui-service.mjs)
    - `prepareLearningData` (lines 65-83: custom symlink and dual-directory conflicts fail closed without guessing ownership; crash between `rename` and `symlink` recovers cleanly)
  - [scripts/lib/install-pinned-source.mjs](../../../scripts/lib/install-pinned-source.mjs)
    - `installPinnedSource` (lines 56-112: reuse verified match, refuse unknown existing target, `mkdtemp` -> checkout -> `SOURCE_MARKER` -> `inspectPinnedSourceDirectory` -> `rename` -> re-inspect)
  - [scripts/lib/desktop-payload.mjs](../../../scripts/lib/desktop-payload.mjs)
    - `stageDesktopPayload` (lines 8-44: `assertNoLinks`, `existingPayload()`, verify source and temp staging before `rename`, re-verify via `existingPayload()` on `EEXIST`/`ENOTEMPTY`)
  - [desktop/install.mjs](../../../desktop/install.mjs)
    - Standalone payload staging and execution (lines 23-41: `lstat` check, `cp` to staging, `rename`, `EEXIST`/`ENOTEMPTY` catch, `execFile(node, prepare-installed-desktop.mjs)`)
  - [src/lib/sdk-source.mjs](../../../src/lib/sdk-source.mjs)
    - `prepareSdkSource` (lines 38-90: skip clone if target exists, clone to `pending` -> `rename` -> verify origin/HEAD/cleanliness/submodules/snapshot -> `openquantum-source.json` written last)

## Properties Checked

### `PluginInstaller` (F03 + `src/skill-suite/runtime/installer.mjs`)

1. **`PartialDirNeverAdoptedOrDeleted`** (F03): A pre-existing unmarked partial directory or mismatched-digest installation is never adopted and never deleted by `installPlugin`. (*Harm*: blindly adopting a half-installed directory enables a broken runtime; deleting a pre-existing directory destroys unrelated data.)
2. **`EnabledRequiresVerifiedRuntimeAndMarker`** (F03): Codex host enablement never occurs without both a matching `installed.json` success marker and a verified `probePlugin` run. (*Harm*: the host registers a broken or wrong-version MCP server.)
3. **`UnownedMarketplaceNeverOverwritten`** (F03): An existing `openquantum` marketplace entry pointing outside `~/.local/share/openquantum/desktop/` is never overwritten. (*Harm*: installer clobbers a developer's custom or remote plugin source.)
4. **`ConcurrentMarketplaceEditNeverClobbered`** (F03): Neither marketplace publication (`L133-134`) nor registration-failure rollback (`L141-143`) ever overwrites or deletes a concurrent edit to `marketplace.json`. (*Harm*: installing or rolling back OpenQuantum silently drops or deletes plugins added concurrently by another installer run or the user.)
5. **`ThirdPartySkillsPreserved`** (`installer.mjs`): `installSkillSuite`, `uninstallSkillSuite`, and dry runs never overwrite or remove unrelated third-party skills, colliding non-OpenQuantum skill directories lacking `OPENQUANTUM_OPENAI_YAML_SIGNATURE`, unrecognized non-empty retired directories, or symlink/file collisions. (*Harm*: installing or uninstalling OpenQuantum skills destroys user-installed skills or follows symlinks outside the host root.)
6. **`PreflightAtomicAcrossTargets`** (`installer.mjs`): Any Pass 1 pre-flight failure on a later target aborts before mutating earlier targets, and `dryRun` never mutates disk. (*Harm*: multi-host installation leaves `~/.agents/skills` partially modified while `~/.claude/skills` fails.)
7. **`RetiredPrunedOnInstallSuccess`** (`installer.mjs`): A completed non-dry `installSkillSuite` prunes verified retired OpenQuantum skill directories and installs managed skills across all targets. (*Harm*: retired skill names shadow current top-level skills.)

### `ManagedHomeFiles` (F04)

1. **`UserDeletionNeverResurrected`** (F04): Once a previously managed file is deleted by the user, subsequent `writeManagedHomeFiles` runs never recreate it and instead emit a candidate default under `.openquantum-defaults/<hash>/`. (*Harm*: deleted user defaults silently reappear on every Desktop startup or upgrade.)
2. **`UserEditPreservedWithCandidate`** (F04): User-modified files are never overwritten and never claimed in `.openquantum-home.json`; candidate defaults are written to `.openquantum-defaults/<hash>/` for review. (*Harm*: upgrades silently wipe custom Harness configurations.)
3. **`PreflightBlocksPartialHomeWrites`** (F04): Symlinks or user-edited `@openquantum/` entries in `cordis.patch.yml` abort before mutating any file in the batch, and unrelated user patches are never migrated. (*Harm*: partial batch updates leave Home files inconsistent with `.openquantum-home.json`.)
4. **`OverlayRejectsUnrecognizedEditsAtomically`** (F04): `applyOpenMaicUiOverlay` checks pinned `HEAD` and every protected upstream and added file SHA before writing any file, rejecting unrecognized local edits without mutating other files. (*Harm*: half-applied overlays corrupt a local developer's OpenMAIC edits.)
5. **`OverlayManifestWrittenLast`** (F04): `.openquantum-ui.json` is written strictly after all protected files match the target overlay version. (*Harm*: a premature manifest certifies files that were never updated.)

### `StagedPublishAndMigration` (F05 + F06)

1. **`MarkerNeverWrittenPrematurely`** (F05): `migration.json` is written strictly after `settings.json`, `skill-policy.json`, backup, and preset updates succeed (without transferring ownership of user-edited presets); `.openquantum-credential-migration.json` is written after `credentials.set`, never overwrites existing native credentials, and never resurrects deleted native credentials from `.env`. (*Harm*: a premature marker permanently skips incomplete migrations, or stale `.env` resurrects revoked secrets.)
2. **`BackupBeforeMigrationRewrite`** (F05): `migrateDesktopCredentials` and `ensureCcConnectConfig` persist a private backup before atomically rewriting the live file and refuse unsupported credential records or custom user configs. (*Harm*: interrupted or incompatible migration loses login grants or channel settings.)
3. **`DualDirAndSymlinkConflictsFailClosed`** (F05): `prepareLearningData` fails closed without mutating when both `data` and persistent `openmaic-data` exist or when `data` is a custom symlink or regular file, while recovering cleanly from a crash between `rename` and `symlink`. (*Harm*: silent overwrite destroys user classroom materials.)
4. **`StagedPublishVerifiedAndNonDestructive`** (F06): `installPinnedSource` and `stageDesktopPayload` verify staged directories before `rename` and never overwrite an existing unknown, damaged, or symlink target. (*Harm*: corrupt or unreviewed upstream code replaces user files.)
5. **`AcceptedTargetAlwaysVerified`** (F06): Any target accepted or executed after staged publish—including after a concurrent `EEXIST`/`ENOTEMPTY` rename collision—must be identity-verified. (*Harm*: a racing unknown or tampered directory at `<dataRoot>/versions/<identity>` is executed without verification.)
6. **`SdkRenameAloneNeverCertified`** (F06): In `src/lib/sdk-source.mjs`, `rename(pending, directory)` alone never creates `openquantum-source.json`; certification occurs only after origin, `HEAD`, cleanliness, submodules, and snapshot checks pass, and unknown/dirty existing directories are never overwritten. (*Harm*: an unverified or dirty checkout is treated as an attested SDK source.)

## Baseline Result at Sync Commit `33949d26`

- **`ManagedHomeFiles` (F04)**: **all 7 checks pass (`exit 0`)** across **1,509 distinct reachable states** (2,916 generated, depth 10, `00s`; `/statechart` exits `0` — 1,509 states exceeds the 500-state chart budget, all rules confirmed holding).
- **`PluginInstaller` (F03 + `installer.mjs`)**: **7 of 8 checks pass (`exit 0` individually across 1,446 distinct states, 2,041 generated, depth 11, `00s`); 1 invariant (`ConcurrentMarketplaceEditNeverClobbered`) FAILS (`exit 1`)** in 6 steps (1,398 distinct states explored; `/statechart` exits `1` and draws the 7-state, 6-arrow bug path).
  - **Confirmed real bug (`scripts/install-codex-plugin.mjs:133-134` and `141-143`)**: `installPlugin` performs lockless two-syscall `await readOptional(marketplacePath)` checks followed by separate `await fs.rename(temporary, marketplacePath)` (`L134`) and `await fs.rm(marketplacePath)` / non-atomic `await fs.writeFile(marketplacePath, previous)` (`L142-143`). Replayed live on Node 24 against untouched `scripts/install-codex-plugin.mjs`:
    1. **Publish TOCTOU (`L133 -> L134`)**: a concurrent edit arriving between `L133` and `L134` is unconditionally overwritten by `fs.rename`.
    2. **Rollback TOCTOU (`L141 -> L142-143`)**: after host probe/enable failure, a concurrent edit arriving between `L141` and `L142-143` is deleted (`fs.rm` when `previous === null`) or non-atomically overwritten with `previous` (`fs.writeFile`).
  - *Harm*: Two concurrent `installPlugin` runs or a concurrent marketplace update silently lose plugin registrations or have `marketplace.json` deleted/corrupted during rollback. Fix requires a shared cross-process lock (e.g., `withLock` / `withFileLock` around read-check-write and rollback) plus atomic temp+rename on rollback restore.
- **`StagedPublishAndMigration` (F05 + F06)**: **6 of 7 checks pass (`exit 0` individually across 178 distinct states, 263 generated, depth 7, `00s`); 1 invariant (`AcceptedTargetAlwaysVerified`) FAILS (`exit 1`)** in 5 steps (172 distinct states explored; `/statechart` exits `1` and draws a 53-state, 66-arrow chart highlighting the bug path).
  - **Confirmed real bug (`desktop/install.mjs:34-41`)**: when `payloadRoot` is initially absent (`L27`) and a foreign/mismatched directory appears at `payloadRoot` during `cp(source, staging)` (`L33`), `rename(staging, payloadRoot)` (`L34`) throws `EEXIST`/`ENOTEMPTY`; `L36-37` swallows the error, deletes `staging`, and proceeds directly to `execFile(payloadRoot/runtimes/bin/node, [payloadRoot/openquantum/scripts/prepare-installed-desktop.mjs, ...])` (`L40-41`) **without re-verifying `payloadRoot`** (unlike `scripts/lib/desktop-payload.mjs:39`, which calls `existingPayload()`). Replayed live on Node 24 against untouched `desktop/install.mjs`: the foreign directory's `runtimes/bin/node` executed despite a tampered `distribution.json`.
  - *Harm*: A racing unknown, damaged, or foreign directory at `<dataRoot>/versions/<identity>` bypasses identity verification and executes arbitrary code as the Desktop installer.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the three models (`PluginInstaller`, `ManagedHomeFiles`, `StagedPublishAndMigration`) under `verification/packaging-and-migrations/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/packaging-and-migrations/check.mjs --model installer
   node verification/packaging-and-migrations/check.mjs --model home
   node verification/packaging-and-migrations/check.mjs --model staged
   node verification/packaging-and-migrations/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/packaging-and-migrations/check.mjs --model home --invariant UserDeletionNeverResurrected
   node verification/packaging-and-migrations/check.mjs --model installer --invariant PartialDirNeverAdoptedOrDeleted
   node verification/packaging-and-migrations/check.mjs --model staged --invariant SdkRenameAloneNeverCertified
   ```
3. **Companion real-code tests**:
   ```sh
   node --test \
     tests/codex-plugin-package.test.mjs \
     tests/skill-suite-runtime.test.mjs \
     tests/desktop-home.test.mjs \
     tests/harness-home-roundtrip.test.mjs \
     tests/learning-ui-runtime.test.mjs \
     tests/desktop-preparation.test.mjs \
     tests/desktop-credential-migration.test.mjs \
     tests/project-environment.test.mjs \
     tests/cc-connect-integration.test.mjs \
     tests/learning-ui-bridge.test.mjs \
     tests/desktop-payload.test.mjs \
     tests/desktop-distribution.test.mjs \
     tests/pinned-source-integrity.test.mjs \
     tests/sdk-source.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Keep every `await` / filesystem syscall boundary as its own action so TOCTOU and crash windows remain visible.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every failing trace step against real product code in a scratch script before treating a failure as a product bug (or before weakening an invariant).
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy in `/tmp` via `check.mjs --model <key> --spec <tmp> --invariant <inv>` (e.g., removing user-deletion preservation in `ManagedHomeFiles`, adopting `partial_unmarked` in `PluginInstaller`, or marking `sdkMarker = TRUE` on rename in `StagedPublishAndMigration`) and confirm TLC returns `exit 1`, then clean up `/tmp`.
5. **Advance the sync commit only after verification matches the new code.** Once the two baseline bugs in `scripts/install-codex-plugin.mjs` and `desktop/install.mjs` are fixed, update those actions in `PluginInstaller.tla` and `StagedPublishAndMigration.tla` to reflect the new locks/re-checks and confirm `--model all` exits `0`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `PluginInstaller`: 1 `installPlugin` run over all 4 initial destination states and 3 initial marketplace states with 1 concurrent marketplace writer; 2 host targets (`t1`, `t2`) in `skill_suite` mode across `install`, `install_dry`, `uninstall`, and `uninstall_dry` (1,446 distinct states).
  - `ManagedHomeFiles`: 2 batched Home files (`f1`, `f2` with `cordis.patch.yml` semantics) and 2 protected OpenMAIC overlay files (`u1` upstream patched, `a1` added), `MaxRuns = 2`, `MaxUserOps = 1`, `MaxCrashes = 1` (1,509 distinct states).
  - `StagedPublishAndMigration`: 6 protocol modes covering all F05 migrations and F06 staged publish/SDK certification paths, `MaxCrashes = 1` (178 distinct states).
- **Assumptions**:
  - `withLock` (`src/settings/codex/storage.mjs`) and `withFileLock` (`@deepseek-ai/dsh-atomic-write`) provide mutual exclusion among OpenQuantum processes (verified separately in [verify-file-locks](../verify-file-locks/SKILL.md)).
  - POSIX atomic `mkdir` (`EEXIST`), `open("wx")` (`EEXIST`), and `rename(dir, nonEmptyDir)` (`ENOTEMPTY`/`EEXIST`) semantics hold on local filesystems; Windows empty-directory vs non-empty-directory differences and broken NFS mounts are outside scope.
  - SHA-256 / SHA-1 collision resistance and `fflate` ZIP path-traversal checks (`unpackPlugin`) are covered by unit tests rather than modeled symbolically.
- **Not covered by these models**:
  - Multi-process races during `writeManagedHomeFiles` or `applyOpenMaicUiOverlay` (assumed serialized by F01 `withDesktopInstall` or single-operator setup; F01/F02 are verified separately in [verify-install-transaction](../verify-install-transaction/SKILL.md)).
  - Concurrent modifications to `src/skill-suite/runtime/installer.mjs` targets between Pass 1 and Pass 2 (no cross-process lock in `installer.mjs`).
  - `desktop/install.mjs` macOS `~/Applications/OpenQuantum.app` symlink check (L49-58), `desktop/install.mjs` missing file-SHA check on the non-racing `if (existing)` branch (L28-31), or `git` network retry backoff in `src/lib/sdk-source.mjs`.
