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

- **Last confirmed sync commit**: `06a7ee0d896fe614de2646c77a4f25d858b5e6a3`
- **Model 1 (`PrepareLock`)**: [PrepareLock.tla](../../../verification/file-locks/PrepareLock.tla), [PrepareLock.cfg](../../../verification/file-locks/PrepareLock.cfg), [PrepareLock.view.mjs](../../../verification/file-locks/PrepareLock.view.mjs)
- **Model 2 (`StorageLock`)**: [StorageLock.tla](../../../verification/file-locks/StorageLock.tla), [StorageLock.cfg](../../../verification/file-locks/StorageLock.cfg), [StorageLock.view.mjs](../../../verification/file-locks/StorageLock.view.mjs)
- **Runner**: [check.mjs](../../../verification/file-locks/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 06a7ee0d896fe614de2646c77a4f25d858b5e6a3..HEAD` (plus `git status --short`). This check applies whenever a change touches either file below or adds a new caller writing lock directories/files under the same paths:

- [src/skill-suite/runtime/env-store.mjs](../../../src/skill-suite/runtime/env-store.mjs)
  - `acquirePrepareLock` (lines 109-148: `mkdir`, `writeFile(owner.json)`, `EEXIST` owner/mtime check, graveyard `rename` + `rm`, release `readFile` + `rm`)
- [src/settings/codex/storage.mjs](../../../src/settings/codex/storage.mjs)
  - `withLock` (lines 29-63: `fs.open("wx")`, `handle.writeFile(owner)`, `lstat` + `readOptional` stale check, double-checked `readOptional` + `lstat.ino` + `unlink`, `finally` `handle.close` + `readOptional` + `unlink`)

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

## Baseline Findings at Sync Commit `06a7ee0d`

At commit `06a7ee0d`, **both `acquirePrepareLock` and `withLock` break mutual exclusion** (confirmed by TLC counterexamples and reproduced directly on the real Node.js functions):

1. **Bug in `acquirePrepareLock` (`src/skill-suite/runtime/env-store.mjs:127-145`)**:
   - *Violated*: `MutualExclusion`, `LiveOwnerNotEvicted`, `OwnerFileIntegrity` (`TypeOK` passes across 6,652 distinct states).
   - *Counterexample A (stale recovery TOCTOU, zero clock stall required)*: Dead process `p0` leaves `lockDir/owner.json`. Both `p1` and `p2` hit `EEXIST` on `mkdir(lockDir)` and read `owner.json` (`p0`, dead). `p1` pauses before `fsOps.rename(lockDir, graveyard1)` (line 139). `p2` renames `lockDir` to `graveyard2`, removes `graveyard2`, calls `mkdir(lockDir)` and `writeFile(owner.json, p2)`, and enters the critical section. `p1` resumes and runs `fsOps.rename(lockDir, graveyard1)`, renaming `p2`'s live `lockDir` away, removes it, calls `mkdir(lockDir)` + `writeFile(owner.json, p1)`, and also enters the critical section.
   - *Counterexample B (slow init past `staleGraceMs`)*: `p1` runs `mkdir(lockDir)` and pauses past `staleGraceMs` before `writeFile(owner.json)`. `p2` sees missing `owner.json` and stale mtime, renames `lockDir`, creates a fresh `lockDir`, and writes `owner.json(p2)`. `p1` resumes `writeFile(lockDir/owner.json, payload1)` into `p2`'s directory and both enter the critical section.
2. **Bug in `withLock` (`src/settings/codex/storage.mjs:42-50`)**:
   - *Violated*: `MutualExclusion`, `LiveLockNeverUnlinkedByOther` (`TypeOK` passes across 9,757 distinct states).
   - *Counterexample (stale recovery TOCTOU before `unlink`)*: Dead process `p0` leaves lock inode 1. `p1` reads `stat` (inode 1) and `raw` (`p0`, dead), passes both `await readOptional(lock) === raw` and `(await fs.lstat(lock)).ino === stat.ino` (line 50), and pauses right before `await fs.unlink(lock)`. `p2` recovers and unlinks inode 1, creates fresh live lock inode 2 via `fs.open(lock, "wx")`, writes its owner JSON, and enters `action()`. `p1` resumes `await fs.unlink(lock)`, unlinking `p2`'s live inode 2, retries `fs.open(lock, "wx")` (creating inode 3), and enters `action()` concurrently with `p2`. (Slow creation past 30s before `handle.writeFile(owner)` also breaks mutual exclusion because `handle.writeFile` writes to the unlinked fd.)

Do **not** weaken these invariants or models to make them pass. Fix the lock protocols in product code first, update the models from the fixed code, and confirm TLC reaches `exit 0`.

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
  - `mkdir` and `open(..., "wx")` are atomic on the target filesystem (POSIX local filesystems; NFS v2/v3 or broken network mounts are outside scope).
  - `process.kill(pid, 0)` does not suffer OS PID reuse during a single lock lifecycle.
- **Not covered by these models**:
  - OS PID wrap-around / reuse assigning a live process's PID to an old dead lock file.
  - Filesystem crashes, power loss, symlink attacks (checked separately by `lstat` unit tests), or 3+ simultaneous competing processes.
  - Lock contention performance, backoff jitter, or exact wall-clock timeout values (`5000 ms`, `30000 ms`).
