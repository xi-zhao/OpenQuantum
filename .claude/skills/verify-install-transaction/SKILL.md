---
name: verify-install-transaction
description: >-
  Run and update OpenQuantum's TLA+ formal model check for the crash-recoverable
  Desktop installation transaction and WRITER_GATE subprocess arming protocol
  (scripts/lib/desktop-install-transaction.mjs, protocols F01 and F02). Use
  before merging any change to begin(), capture(), detachDirectory(),
  runWriter(), WRITER_GATE, commit(), rollback(), recover(), or clean().
---

# Verify Desktop Install Transaction and WRITER_GATE (TLA+ / TLC)

This skill exhaustively checks every reachable crash, persistence-failure, and recovery interleaving (within stated bounds) of OpenQuantum's crash-recoverable Desktop installation transaction and `WRITER_GATE` subprocess arming gate (`STATE_LIFECYCLES.md` protocols F01 and F02) in `scripts/lib/desktop-install-transaction.mjs`.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `9967eb9f985beedbb0009c79ab261b9307f5e1a7`
- **Model**: [InstallTransaction.tla](../../../verification/install-transaction/InstallTransaction.tla)
- **Config**: [InstallTransaction.cfg](../../../verification/install-transaction/InstallTransaction.cfg)
- **Plain-language view**: [InstallTransaction.view.mjs](../../../verification/install-transaction/InstallTransaction.view.mjs)
- **Runner**: [check.mjs](../../../verification/install-transaction/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 9967eb9f985beedbb0009c79ab261b9307f5e1a7..HEAD` (plus `git status --short`). This check applies whenever a change touches any of the functions below or adds a new caller mutating `.openquantum/desktop-install-journal.json` or `.openquantum/desktop-install-backups`:

- [scripts/lib/desktop-install-transaction.mjs](../../../scripts/lib/desktop-install-transaction.mjs)
  - `persist` (lines 74-82), `clean` (lines 84-90), `restoreLeaf` (lines 125-149), `restoreDetached` (lines 183-200)
  - `assertNoWriters` (lines 258-264), `rollback` (lines 266-285), `recover` (lines 287-306)
  - `WRITER_GATE` (lines 310-328), `begin` (`save`, `capture`, `detachDirectory`, `runWriter`, `commit`, `rollback`, lines 330-436)
  - `withDesktopInstall` (lines 439-459), `recoverDesktopInstall` (lines 462-464)

## Properties Checked

1. **`WriterRegisteredBeforeArmed`** (F02)
   - *Guarantee*: `WRITER_GATE` never arms or spawns the installer subprocess until its `{ pid, group }` entry is durably persisted in on-disk `journal.writers`.
   - *Harm*: If the parent installer crashes right after spawning a writer such as `pnpm`, recovery has no durable PID/process-group record and may roll back files while orphaned descendants are still mutating the tree.
2. **`NoMutationBeforeWriteAheadRecord`** (F01)
   - *Guarantee*: Neither a captured file nor a detached `node_modules` directory is modified or renamed until its backup/detached entry is durably persisted in the `pending` journal.
   - *Harm*: A crash between target mutation and journal write leaves half-applied installation changes that `recover()` cannot undo.
3. **`NoRollbackWithActiveOrUnverifiableWriters`** (F01 + F02)
   - *Guarantee*: `rollback()` never restores or deletes targets while any registered writer process group is alive or while a Windows non-group (`group: false`) writer entry remains unverified.
   - *Harm*: Recovery overwrites files concurrently with surviving `pnpm` descendants, corrupting the Desktop installation.
4. **`PersistenceFailureNeverRollsBackInMemory`** (F01)
   - *Guarantee*: Once `save()` sets `persistenceFailed = true`, the failing process refuses to run in-memory `rollback()` over the durable on-disk journal.
   - *Harm*: A stale in-memory journal snapshot overwrites newer on-disk journal state or skips rolling back already-persisted entries.
5. **`RecoveryRestoresOriginalState`** (F01)
   - *Guarantee*: Whenever rollback or multi-crash recovery completes (`done_rolled_back`), captured files and detached `node_modules` equal their exact pre-install state and both backup directory and journal are cleaned.
   - *Harm*: An interrupted or retried rollback leaves a half-restored Desktop installation or loses the original `node_modules` directory.
6. **`CommittedNeverRolledBack`** (F01)
   - *Guarantee*: Once `status: "committed"` is durably persisted, a crash during `clean()` finishes cleaning backups/journal without rolling back committed targets.
   - *Harm*: A crash between `commit()` and `clean()` silently downgrades or destroys a completed Desktop installation on the next launch.
7. **`TypeOK` and `NoDeadlock`**
   - *Guarantee*: Every modeled state stays within its domain and every path reaches a clean terminal committed, rolled-back, or fail-closed `blocked_recovery` state.

## Baseline Result at Sync Commit `9967eb9f`

At commit `9967eb9f` (covered file unchanged since `3f0f0537`), **all 8 checks pass (`exit 0`)** across all **1,103 distinct reachable states** (1,647 generated, depth 20, ~0s): `TypeOK`, `WriterRegisteredBeforeArmed`, `NoMutationBeforeWriteAheadRecord`, `NoRollbackWithActiveOrUnverifiableWriters`, `PersistenceFailureNeverRollsBackInMemory`, `RecoveryRestoresOriginalState`, `CommittedNeverRolledBack`, and `NoDeadlock`.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on `verification/install-transaction/InstallTransaction.tla` using config `verification/install-transaction/InstallTransaction.cfg` and plain-language view `verification/install-transaction/InstallTransaction.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC command** (<1s, zero files written to the repo):
   ```sh
   node verification/install-transaction/check.mjs
   ```
   Check a single invariant:
   ```sh
   node verification/install-transaction/check.mjs --invariant RecoveryRestoresOriginalState
   ```
   If `tla2tools.jar` or Java is missing, `check.mjs` prints the exact pinned `mise install` command (Java + `tla2tools.jar` `v1.7.4` with SHA-256 verification) or accepts `TLA2TOOLS` and `JAVA` environment variables.
3. **Companion real-code tests**:
   ```sh
   node --test tests/desktop-install-transaction.test.mjs tests/desktop-install-home.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Check whether your change touches covered steps.** Compare your diff against `InstallTransaction.tla`: did you reorder `persist()` vs `rename()` / `child.send()`, change `WRITER_GATE` disconnect handling, alter `assertNoWriters`, change `persistenceFailed`, or reorder `clean()`'s removal of `BACKUPS` vs `JOURNAL`?
2. **Update the model from the changed code first, never from TLC output.** Keep every `await` / durable filesystem step as one action so crashes between steps remain visible. Only change an invariant if the product contract changed intentionally (and cite PR/test/doc evidence).
3. **Rerun TLC and inspect with `/statechart`.**
4. **Tell a real bug from a modeling error:** Replay every trace step against real `withDesktopInstall` / `recoverDesktopInstall` in a small scratch script before treating a failure as a product bug.
5. **Confirm a passing check can still fail:** Temporarily break a guard in a scratch copy (for example arming `WRITER_GATE` before `save(writers)`, skipping `assertNoWriters`, or removing the `persistenceFailed` check in `rollback()`) and confirm TLC catches it, then revert the scratch break.
6. **Advance the sync commit only after verification matches the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 1 captured file, 1 detached `node_modules` directory, 1 `WRITER_GATE` subprocess (covering both POSIX `group: true` and Windows `group: false`), and up to `MaxCrashes = 2` crash/restart recovery cycles (1,103 distinct states at `9967eb9f`).
- **Assumptions**:
  - `withLock` (`desktop-install-transaction.mjs:50-72`) prevents concurrent `withDesktopInstall` / `recoverDesktopInstall` processes from overlapping on the same `projectRoot`.
  - `durableFile` + `rename` + `syncDirectory` atomically publish `journal.next -> desktop-install-journal.json`, and `lstat` inode/dev checks accurately identify the original detached directory.
- **Companion formal checks**:
  - [verify-file-locks](../verify-file-locks/SKILL.md) models cross-process `withLock` (`src/settings/codex/storage.mjs`) and `acquirePrepareLock` (`src/skill-suite/runtime/env-store.mjs`) and notes `restoreLock` compatibility.
- **Not covered by this model**:
  - Multi-process `desktop-install.lock` claim races (`withLock` L50-72), symlink traversal attacks (`noLinks`), SHA-256 backup corruption (`readBlob`), `captureTree` / `restoreTree` exclusion lists, Windows junction unlink retries (`restoreLeaf` L144-146), or `desktop-extension-preparation.mjs` hash digest skipping.
