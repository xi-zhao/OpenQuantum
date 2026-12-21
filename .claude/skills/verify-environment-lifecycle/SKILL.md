---
name: verify-environment-lifecycle
description: >-
  Run and update OpenQuantum's TLA+ formal model check for SDK environment
  installation, execution lease mutual exclusion, worker cancellation ownership,
  and manager shutdown. Use before merging any change to
  src/settings/codex/environments.mjs, src/settings/codex/environment-worker.mjs,
  src/settings/desktop/preparation.mjs, or src/settings/codex/preparation.mjs.
---

# Verify SDK Environment Lifecycle (TLA+ / TLC)

This skill checks every reachable interleaving (within the stated bounds) of OpenQuantum's shared SDK environment installation, execution lease locking, worker cancellation ownership, `prepareDesktopSkill` policy re-checking, and `Environments.close()` shutdown drain.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `45bf2264ebe7b06b145c8ec897dfc65bf8c70db4`
- **Model**: [EnvironmentLifecycle.tla](../../../verification/environment-lifecycle/EnvironmentLifecycle.tla)
- **Config**: [EnvironmentLifecycle.cfg](../../../verification/environment-lifecycle/EnvironmentLifecycle.cfg)
- **Plain-language view**: [EnvironmentLifecycle.view.mjs](../../../verification/environment-lifecycle/EnvironmentLifecycle.view.mjs)
- **Runner**: [check.mjs](../../../verification/environment-lifecycle/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 45bf2264ebe7b06b145c8ec897dfc65bf8c70db4..HEAD` (plus working tree `git status --short`). This check applies whenever a change touches any of the files or functions below, or any new caller that writes `installations/<id>.json` or mutates `ownedJobs`, `leases`, `record.job`, or `record.check`:

- [src/settings/codex/environments.mjs](../../../src/settings/codex/environments.mjs)
  - `runningJob`, `jobAlive`, `Environments.status`, `Environments.configure`, `Environments.start`, `Environments.startOwned`, `Environments.finishOwned`, `Environments.close`, `Environments.cancel`, `Environments.acquire`, and the returned `lease.release`
- [src/settings/codex/environment-worker.mjs](../../../src/settings/codex/environment-worker.mjs)
  - `runEnvironmentJob` (`update`, poll timer cancellation check, `completed` write, `catch` terminal write, and `finally` teardown before OS process exit)
- [src/settings/desktop/preparation.mjs](../../../src/settings/desktop/preparation.mjs)
  - `prepareDesktopSkill` (wait loop, `finally` `finishOwned` cancellation ownership, and post-wait `inspectPreparation` re-check)
- [src/settings/codex/preparation.mjs](../../../src/settings/codex/preparation.mjs)
  - `inspectPreparation`, `prepareSkill` (`onStarted` ownership handoff vs non-owning join)

## Properties Checked

Each invariant states a concrete guarantee the code makes and the user harm if it breaks:

1. **`LeaseAndJobMutualExclusion`**
   - *Guarantee*: An environment never has both a live execution lease and a live installation/check job at the same time.
   - *Harm*: Installing or reconfiguring an SDK environment while a calculation holds a lease corrupts the active Python, Julia, or Lean runtime mid-execution.
2. **`ReadyRequiresNoActiveJob`**
   - *Guarantee*: The durable `record.check.ready` receipt is never true while a job is starting, running, cancelling, failed, or cancelled.
   - *Harm*: A tool call could acquire a lease and run against a half-installed, cancelled, or failed environment.
3. **`OwnerOnlyCancellation`**
   - *Guarantee*: Only the manager that spawned a job may request its cancellation; concurrent waiters and bystander managers never cancel a foreign job.
   - *Harm*: Aborting one chat or closing one panel kills another chat's active SDK installation.
4. **`CloseNeverFailsOnSupersededJob`**
   - *Guarantee*: `Environments.close()` completes cleanly without throwing when another manager or settings update concurrently replaces or clears a finished job.
   - *Harm*: Closing a Desktop chat or shutting down the plugin fails with an error, skips awaiting remaining owned workers, and leaks `ownedJobs`.
5. **`ClosedManagerDrainsAllOwnedWorkers`**
   - *Guarantee*: Once `Environments.close()` resolves cleanly, every worker process started by that manager has already exited and `ownedJobs` is empty.
   - *Harm*: Orphaned installer subprocesses stay alive after shutdown reports complete.
6. **`PostWaitReadyHonorsPolicy`**
   - *Guarantee*: `prepareDesktopSkill` never returns `ready` from its post-wait re-check when the user has forbidden the Skill, Tool, or Provider, or while a job is still alive.
   - *Harm*: An explicit user prohibition added during installation is bypassed.
7. **`NoDeadlock`**
   - *Guarantee*: Every reachable state can make progress until managers close, leases release, and workers exit.
   - *Harm*: A lock, shutdown wait, or preparation loop hangs permanently.

## Known Baseline Findings at Sync Commit `45bf2264`

At commit `45bf2264`, **2 invariants fail** on real, reproduced concurrency bugs in `src/settings/codex/environments.mjs` while the other 5 checks (`TypeOK`, `LeaseAndJobMutualExclusion`, `ReadyRequiresNoActiveJob`, `OwnerOnlyCancellation`, `PostWaitReadyHonorsPolicy`, and `NoDeadlock`) hold across all 85,723 reachable states:

- **Finding 1 (`CloseNeverFailsOnSupersededJob` fails in 6 steps)**: `Environments.close()` (`src/settings/codex/environments.mjs:294-295`) performs an unlocked `this.read(id)` and `jobAlive(record.job)` check, then calls `this.cancel(id, owned.jobId)` which yields at `await this.entry(id)` and `await withLock(this.file(id))` (lines 301-302). If the worker exits/crashes and a peer manager runs `configure()` or `start()` before `cancel()` enters `withLock`, `cancel()` throws `"环境操作已变化，请刷新后重试"` (line 304). Because `close()` uses fail-fast `Promise.all`, it rejects, skips `await owned.exited` for remaining workers, and skips `this.ownedJobs.clear()`.
- **Finding 2 (`ClosedManagerDrainsAllOwnedWorkers` fails in 9 steps)**: `Environments.startOwned()` (`src/settings/codex/environments.mjs:268`) stores only one `ownedJobs.set(id, { jobId, exited })` entry per environment ID. If Worker 1 writes `status = "completed"` (or `"failed"`/`"cancelled"`) and releases `withLock` while its OS process is still finishing `finally { await pendingPoll }` (`environment-worker.mjs:78`), `jobAlive` becomes false, so a second `start()` on the same manager overwrites Worker 1's `exited` handle. Subsequent `close()` waits only for Worker 2 and resolves while Worker 1 is still alive.

Do **not** weaken either invariant to make the suite green. Both should pass only after the underlying code in `src/settings/codex/environments.mjs` is fixed and the model is updated to reflect the fixed code.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on `verification/environment-lifecycle/EnvironmentLifecycle.tla` using config `verification/environment-lifecycle/EnvironmentLifecycle.cfg` and plain-language view `verification/environment-lifecycle/EnvironmentLifecycle.view.mjs`, writing output to a temporary scratch folder outside the repository. `/statechart` shows each violated invariant as its shortest plain-language trace (and draws the state chart when all rules pass).
2. **Direct TLC command** (fast CI / regression check, ~2 seconds, zero files written to the repo):
   ```sh
   node verification/environment-lifecycle/check.mjs
   ```
   Check a single invariant (useful while debugging one property or checking a fix):
   ```sh
   node verification/environment-lifecycle/check.mjs --invariant LeaseAndJobMutualExclusion
   ```
   If `tla2tools.jar` or Java is missing, `check.mjs` prints the exact pinned `mise install` command (Java + `tla2tools.jar` `v1.7.4` with SHA-256 verification) or accepts `TLA2TOOLS` and `JAVA` environment variables.
3. **Companion real-code tests**:
   ```sh
   node scripts/build-chatgpt.mjs && node --test tests/codex-plugin-environments.test.mjs tests/desktop-preparation-wait.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Check whether your change touches covered steps.** Compare your diff against the actions in `EnvironmentLifecycle.tla`. Did you add/remove an `await`, move a check outside `withLock`, change `ownedJobs` storage, change `close()` / `finishOwned()` / `cancel()` error handling, or change `prepareDesktopSkill`'s polling or post-wait re-check?
2. **Update the model from the code first, never from the TLC result.** Keep one indivisible step or `withLock` block in Node.js as one action in TLA+, and model any unlocked read before a locked write as two separate actions. Only change an invariant if the product contract changed intentionally (and cite the PR/test/doc evidence).
3. **Run the check and inspect with `/statechart`.**
4. **Tell a real bug from a modeling error:**
   - Replay every step of any counterexample trace against the real Node.js code (`Environments`, `runEnvironmentJob`, `prepareDesktopSkill`) as a small scratch reproduction or unit test, one step per action.
   - If a step in the trace cannot actually happen in the Node.js code, the model is over-approximate: tighten that action in `EnvironmentLifecycle.tla` to match the real code guard, explain what was wrong, and rerun.
   - If every step executes on the real code, it is a real bug. Fix your change (or report the finding if you are auditing existing code) rather than weakening the invariant.
5. **Confirm a passing check can still fail.** If you added a new guard or fixed one of the baseline findings so all invariants pass, temporarily break that guard in a scratch edit and verify TLC catches it, then revert the scratch edit.
6. **Advance the sync commit only after verification matches the code.** Once `EnvironmentLifecycle.tla` accurately describes the updated files and TLC + `/statechart` reflect the true state of the code, update the **Last confirmed sync commit** above to the commit you verified. For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 1 environment (`installations/<id>.json`), 2 concurrent `Environments` managers (`m1` focal manager + `m2` peer/waiter manager), at most `MaxJobs = 2` worker spawns per trace, 1 abstract lease flag (`leaseHeld`), and 1 policy bit (`policyAllowed`). Complete state space at sync commit `45bf2264` is 85,723 distinct states.
- **Assumptions**:
  - `withLock` (`src/settings/codex/storage.mjs`) provides mutual exclusion on `installations/<id>.json`, and `atomicWrite` writes the JSON record atomically.
  - `process.kill(pid, 0)` accurately reflects whether a worker process is alive without OS PID reuse during a single install lifecycle.
- **Not covered by this model**:
  - Correctness of `withLock` stale-lock eviction itself or `atomicWrite` filesystem durability across power loss.
  - Multi-environment interactions (for example, `Environments.close()` failing on `envA` and aborting `Promise.all` before `envB` finishes exiting; Finding 1 already exposes the single-environment root cause).
  - Real `uv` / Julia / Lean / CMake subprocess tree reaping (`runSetupCommand`), file-hash integrity (`fingerprint` / `markers`), or `quantum-algorithms` dependency-group selection.
  - Unbounded `MaxJobs > 2` or > 2 concurrent managers (bugs requiring 3+ simultaneous managers or 3+ sequential spawns are outside this bound).
