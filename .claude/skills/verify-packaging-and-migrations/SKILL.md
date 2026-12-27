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

- **Last confirmed sync commit**: `9967eb9f985beedbb0009c79ab261b9307f5e1a7`
- **Model 1 (`PluginInstaller`, F03 + skill-suite installer)**: [PluginInstaller.tla](../../../verification/packaging-and-migrations/PluginInstaller.tla), [PluginInstaller.cfg](../../../verification/packaging-and-migrations/PluginInstaller.cfg), [PluginInstaller.view.mjs](../../../verification/packaging-and-migrations/PluginInstaller.view.mjs)
- **Model 2 (`ManagedHomeFiles`, F04)**: [ManagedHomeFiles.tla](../../../verification/packaging-and-migrations/ManagedHomeFiles.tla), [ManagedHomeFiles.cfg](../../../verification/packaging-and-migrations/ManagedHomeFiles.cfg), [ManagedHomeFiles.view.mjs](../../../verification/packaging-and-migrations/ManagedHomeFiles.view.mjs)
- **Model 3 (`StagedPublishAndMigration`, F05 + F06)**: [StagedPublishAndMigration.tla](../../../verification/packaging-and-migrations/StagedPublishAndMigration.tla), [StagedPublishAndMigration.cfg](../../../verification/packaging-and-migrations/StagedPublishAndMigration.cfg), [StagedPublishAndMigration.view.mjs](../../../verification/packaging-and-migrations/StagedPublishAndMigration.view.mjs)
- **Runner**: [check.mjs](../../../verification/packaging-and-migrations/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 9967eb9f985beedbb0009c79ab261b9307f5e1a7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- **F03 + standalone skill-suite installer (`PluginInstaller`)**
  - [scripts/install-codex-plugin.mjs](../../../scripts/install-codex-plugin.mjs)
    - `withMarketplaceLock` (lines 88-119), `atomicWriteFile` (lines 121-130), `unpackPlugin` (lines 132-154), `updateMarketplace` (lines 156-172), `installPlugin` (lines 181-253: marker check & exclusive `fs.mkdir(destination)` L195-201, unpack/npm/mcp.json/probe -> `installed.json` L202-220, catch cleanup of newly created dir only L221-224, locked marketplace read/update/atomic-rename L228-235, host probe/enable & locked atomic rollback L236-251)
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
    - `verifyExistingPayload` (lines 23-47: real-directory/non-symlink and `openquantum/distribution.json` identity verification) and standalone payload staging/execution (lines 49-66: `lstat` + `verifyExistingPayload`, `cp` to staging, `rename`, `EEXIST`/`ENOTEMPTY` catch removes staging and re-verifies via `verifyExistingPayload`, `execFile(node, prepare-installed-desktop.mjs)`)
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

## Baseline Result at Sync Commit `9967eb9f`

All three models pass (`node verification/packaging-and-migrations/check.mjs --model all` exits `0` and `/statechart` exits `0` on every model):

- **`PluginInstaller` (F03 + `installer.mjs`)**: **all 8 checks pass (`exit 0`)** (`TypeOK`, `PartialDirNeverAdoptedOrDeleted`, `EnabledRequiresVerifiedRuntimeAndMarker`, `UnownedMarketplaceNeverOverwritten`, `ConcurrentMarketplaceEditNeverClobbered`, `ThirdPartySkillsPreserved`, `PreflightAtomicAcrossTargets`, `RetiredPrunedOnInstallSuccess`, plus `NoDeadlock`) across **1,460 distinct reachable states** (2,047 generated, depth 12, `00s`; `/statechart` exits `0` — 1,460 states exceeds the 500-state chart budget, all rules confirmed holding).
- **`ManagedHomeFiles` (F04)**: **all 7 checks pass (`exit 0`)** (`TypeOK`, `UserDeletionNeverResurrected`, `UserEditPreservedWithCandidate`, `PreflightBlocksPartialHomeWrites`, `OverlayRejectsUnrecognizedEditsAtomically`, `OverlayManifestWrittenLast`, plus `NoDeadlock`) across **1,833 distinct reachable states** (3,484 generated, depth 10, `00s`; includes `previous.defaults?.[relative]` acceptance after `.openquantum-defaults` reconciliation; `/statechart` exits `0` — 1,833 states exceeds the 500-state chart budget, all rules confirmed holding).
- **`StagedPublishAndMigration` (F05 + F06)**: **all 7 checks pass (`exit 0`)** (`TypeOK`, `MarkerNeverWrittenPrematurely`, `BackupBeforeMigrationRewrite`, `DualDirAndSymlinkConflictsFailClosed`, `StagedPublishVerifiedAndNonDestructive`, `AcceptedTargetAlwaysVerified`, `SdkRenameAloneNeverCertified`, plus `NoDeadlock`) across **179 distinct reachable states** (264 generated, depth 7, `00s`; `/statechart` exits `0` and draws 53 states and 67 arrows).

### Resolved Baseline Bugs (Originally Exposed at `33949d26`)

1. **F03 (`ConcurrentMarketplaceEditNeverClobbered` in `scripts/install-codex-plugin.mjs`)**: Previously performed lockless two-syscall `readOptional` checks before `fs.rename` (publish TOCTOU) and before `fs.rm` / non-atomic `fs.writeFile` (rollback TOCTOU), allowing concurrent marketplace edits to be silently overwritten, deleted, or corrupted. Fixed by adding a standalone cross-process directory mutex `withMarketplaceLock` (matching `src/settings/codex/storage.mjs`'s verified `StorageLock` protocol on `${file}.openquantum.lock`) and `atomicWriteFile` (temp `wx` + `rename`), wrapping both marketplace publish and registration-failure rollback under the lock.
2. **F06 (`AcceptedTargetAlwaysVerified` in `desktop/install.mjs`)**: Previously caught `EEXIST`/`ENOTEMPTY` on `rename(staging, payloadRoot)`, removed `staging`, and fell straight through to `execFile(payloadRoot/runtimes/bin/node, ...)` without verifying `payloadRoot`. Fixed by extracting `verifyExistingPayload(payloadRoot, manifest)` (checking real non-symlink directory, real `openquantum` dir, real `distribution.json` file, and exact manifest identity match) and invoking it on both the initial `if (existing)` branch and the `EEXIST`/`ENOTEMPTY` rename-collision catch branch.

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
     tests/packaging-concurrency.test.mjs \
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
5. **Advance the sync commit only after verification matches the new code.** Confirm `node verification/packaging-and-migrations/check.mjs --model all` and `/statechart` exit `0` after any future edits to covered files.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `PluginInstaller`: 1 `installPlugin` run over all 4 initial destination states and 3 initial marketplace states with 1 cooperative concurrent marketplace writer serialized by `withMarketplaceLock`; 2 host targets (`t1`, `t2`) in `skill_suite` mode across `install`, `install_dry`, `uninstall`, and `uninstall_dry` (1,460 distinct states).
  - `ManagedHomeFiles`: 2 batched Home files (`f1`, `f2` with `cordis.patch.yml` semantics, including `.openquantum-defaults` reconciliation via `recDefF1`) and 2 protected OpenMAIC overlay files (`u1` upstream patched, `a1` added), `MaxRuns = 2`, `MaxUserOps = 1`, `MaxCrashes = 1` (1,833 distinct states).
  - `StagedPublishAndMigration`: 6 protocol modes covering all F05 migrations and F06 staged publish/SDK certification paths, `MaxCrashes = 1` (179 distinct states).
- **Assumptions**:
  - `withLock` (`src/settings/codex/storage.mjs`), `withMarketplaceLock` (`scripts/install-codex-plugin.mjs`), and `withFileLock` (`@deepseek-ai/dsh-atomic-write`) provide mutual exclusion among OpenQuantum processes (verified separately in [verify-file-locks](../verify-file-locks/SKILL.md)).
  - POSIX atomic `mkdir` (`EEXIST`), `open("wx")` (`EEXIST`), and `rename(dir, nonEmptyDir)` (`ENOTEMPTY`/`EEXIST`) semantics hold on local filesystems; Windows empty-directory vs non-empty-directory differences and broken NFS mounts are outside scope.
  - SHA-256 / SHA-1 collision resistance and `fflate` ZIP path-traversal checks (`unpackPlugin`) are covered by unit tests rather than modeled symbolically.
- **Not covered by these models**:
  - Multi-process races during `writeManagedHomeFiles` or `applyOpenMaicUiOverlay` (assumed serialized by F01 `withDesktopInstall` or single-operator setup; F01/F02 are verified separately in [verify-install-transaction](../verify-install-transaction/SKILL.md)).
  - Concurrent modifications to `src/skill-suite/runtime/installer.mjs` targets between Pass 1 and Pass 2 (no cross-process lock in `installer.mjs`).
  - `desktop/install.mjs` macOS `~/Applications/OpenQuantum.app` symlink check (L76-85), `desktop/install.mjs` per-file SHA check inside `verifyExistingPayload` (L23-47), or `git` network retry backoff in `src/lib/sdk-source.mjs`.
