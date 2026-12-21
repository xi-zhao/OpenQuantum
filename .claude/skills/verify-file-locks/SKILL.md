---
name: verify-file-locks
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for cross-process
  filesystem mutexes: acquirePrepareLock (src/skill-suite/runtime/env-store.mjs)
  and withLock (src/settings/codex/storage.mjs). Use before merging any change
  to lock acquisition, stale-lock recovery, graveyard rename, or lock release.
---

# Verify Cross-Process File Locks (TLA+ / TLC)

This skill exhaustively checks every reachable interleaving (within stated bounds) of OpenQuantum's two cross-process filesystem locks: the directory mutex `acquirePrepareLock` used by standalone `oq prepare`, and the lock-file mutex `withLock` used by shared Codex/Desktop settings and environment receipts.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `1eff3ff5dfa54347be13959050e40388d18bc0c3`
- **Model 1 (`PrepareLock`)**: [PrepareLock.tla](../../../verification/file-locks/PrepareLock.tla), [PrepareLock.cfg](../../../verification/file-locks/PrepareLock.cfg), [PrepareLock.view.mjs](../../../verification/file-locks/PrepareLock.view.mjs)
- **Model 2 (`StorageLock`)**: [StorageLock.tla](../../../verification/file-locks/StorageLock.tla), [StorageLock.cfg](../../../verification/file-locks/StorageLock.cfg), [StorageLock.view.mjs](../../../verification/file-locks/StorageLock.view.mjs)
- **Runner**: [check.mjs](../../../verification/file-locks/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 1eff3ff5dfa54347be13959050e40388d18bc0c3..HEAD` (plus `git status --short`). This check applies whenever a change touches either file below or adds a new caller writing lock directories/files under the same paths:

- [src/skill-suite/runtime/env-store.mjs](../../../src/skill-suite/runtime/env-store.mjs)
  - `acquirePrepareLock` (lines 109-172: private `stageDir`, unique `owner-<token>.json`, atomic `rename(stageDir, lockDir)`, targeted dead-entry `unlink`, non-recursive `rmdir`)
- [src/settings/codex/storage.mjs](../../../src/settings/codex/storage.mjs)
  - `recoverStaleLock`, `withLock` (lines 30-123: private `stageDir`, unique `owner-<nonce>.json`, atomic `rename(stageDir, lock)`, legacy flat-file `ENOTDIR` recovery, targeted dead-entry `unlink`, non-recursive `rmdir`)
- [scripts/lib/desktop-install-transaction.mjs](../../../scripts/lib/desktop-install-transaction.mjs)
  - `restoreLock` (handles both directory `settings-lock` and legacy flat lock files during Desktop rollback recovery)

## Properties Checked

### `PrepareLock` (`acquirePrepareLock`)

1. **`MutualExclusion`**
   - *Guarantee*: At most one live `oq prepare` process holds `lockDir` at any instant.
   - *Harm*: Two concurrent `oq prepare` runs mutate and unpack into the same SDK cache directory simultaneously, corrupting Python/Julia environments.
2. **`LiveOwnerNotEvicted`**
   - *Guarantee*: No process renames away or deletes a `lockDir` owned by a currently live holder.
   - *Harm*: A competing process steals an active lock and removes its `owner.json` while the first process is still installing.
3. **`OwnerFileIntegrity`**
   - *Guarantee*: No process overwrites another live holder's `owner.json` inside `lockDir`.
   - *Harm*: Ownership verification during release breaks, causing one holder to delete the other's live lock.

### `StorageLock` (`withLock`)

1. **`MutualExclusion`**
   - *Guarantee*: At most one live process executes `action()` under `withLock` at any instant.
   - *Harm*: Concurrent writes to `settings.json`, `codex` policy, or `installations/<id>.json` interleave, breaking the atomicity assumption that [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md) depends on.
2. **`LiveLockNeverUnlinkedByOther`**
   - *Guarantee*: No process unlinks a lock file inode currently held by another live process.
   - *Harm*: Removing a live lock file allows a third caller (or the evicting caller's next retry) to create a second lock and enter `action()` concurrently.

## Baseline Result at Sync Commit `1eff3ff5`

At commit `1eff3ff5` (unchanged covered files since `1b99c429`), **all checks pass on both models (`exit 0`)**:

- **`PrepareLock`**: all 5 checks pass (`TypeOK`, `MutualExclusion`, `LiveOwnerNotEvicted`, `OwnerFileIntegrity`, and `NoDeadlock`) across all **1,737 distinct reachable states** (4,007 generated, depth 21, ~0s), covering both POSIX and Windows `rename` semantics on empty directories.
- **`StorageLock`**: all 4 checks pass (`TypeOK`, `MutualExclusion`, `LiveLockNeverUnlinkedByOther`, and `NoDeadlock`) across all **847 distinct reachable states** (2,142 generated, depth 18, ~0s), covering both the new directory lock and recovery from legacy flat lock files (`ENOTDIR`).

Commit `1b99c429` resolved two real mutual-exclusion bugs originally exposed by these models at `06a7ee0d`:
- `acquirePrepareLock` previously used two-step `mkdir(lockDir)` + `writeFile(owner.json)` and unconditional `rename(lockDir, graveyard)` during stale recovery, allowing a paused recoverer to steal a newer live holder's directory (or overwrite its `owner.json` after `staleGraceMs`). It now stages `owner-<token>.json` privately, publishes atomically via `rename(stageDir, lockDir)`, unlinks only specific dead filenames, and uses non-recursive `rmdir(lockDir)`.
- `withLock` previously checked `readOptional(lock) === raw && (await fs.lstat(lock)).ino === stat.ino` across an `await` before calling `fs.unlink(lock)`, allowing a paused recoverer to unlink a newer live holder's lock file and enter `action()` concurrently. It now uses the same stage-and-publish unique-token directory mutex while retaining safe recovery of legacy flat lock files (`unlink` on a directory fails atomically with `EISDIR`/`EPERM`).

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on `verification/file-locks/PrepareLock.tla` (with `PrepareLock.cfg` and `PrepareLock.view.mjs`) or `verification/file-locks/StorageLock.tla` (with `StorageLock.cfg` and `StorageLock.view.mjs`), writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (~1s each, zero repo writes):
   ```sh
   node verification/file-locks/check.mjs --model prepare
   node verification/file-locks/check.mjs --model storage
   node verification/file-locks/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/file-locks/check.mjs --model prepare --invariant MutualExclusion
   node verification/file-locks/check.mjs --model storage --invariant MutualExclusion
   ```
3. **Companion real-code tests**:
   ```sh
   node --test tests/skill-suite-runtime.test.mjs tests/codex-plugin-settings.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the model from the changed code first, never from TLC output.** Keep every `await` / filesystem syscall as its own action so TOCTOU windows remain visible.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step against real `acquirePrepareLock` or `withLock` in a small scratch script. Tighten the model only if a trace step is impossible in real Node.js/POSIX semantics.
4. **Confirm a passing check can still fail:** Once product fixes make TLC pass (`exit 0`), introduce a temporary scratch break (for example re-introducing an unconditional `rename` or `unlink`), confirm TLC catches it, and revert the break.
5. **Advance the sync commit only after verification describes the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 2 live competing processes (`p1`, `p2`) plus 1 optional initially-dead holder (`p0`), `MaxAttempts = 3` in `PrepareLock`, `MaxCreates = 3` in `StorageLock`.
- **Assumptions**:
  - `rename(stageDir, lockDir)` fails atomically when `lockDir` is a non-empty directory, `rmdir(lockDir)` fails atomically when `lockDir` is non-empty, and `unlink(lock)` fails atomically when `lock` is a directory (POSIX local filesystems and Windows NTFS/exFAT; broken NFS v2/v3 mounts are outside scope).
  - `process.kill(pid, 0)` does not suffer OS PID reuse during a single lock lifecycle.
- **Not covered by these models**:
  - OS PID wrap-around / reuse assigning a live process's PID to an old dead lock file.
  - Filesystem crashes, power loss, symlink attacks (checked separately by `lstat` unit tests), or 3+ simultaneous competing processes.
  - Lock contention performance, backoff jitter, or exact wall-clock timeout values (`5000 ms`, `30000 ms`).
