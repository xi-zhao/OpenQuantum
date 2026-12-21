---
name: verify-tool-backend
description: >-
  Run and update OpenQuantum's TLA+ formal model check for shared Tool Backend
  shutdown and persistent external MCP session lifecycle (src/lib/tool-backend.mjs
  and runtime/chatgpt/external/client.mjs). Use before merging any change to
  createToolBackend.call(), createToolBackend.close(), ExternalSessions.#call(),
  drop(), reconcile(), or close().
---

# Verify Shared Tool Backend Shutdown and External MCP Sessions (TLA+ / TLC)

This skill exhaustively checks every reachable asynchronous interleaving (within stated bounds) of OpenQuantum's shared cross-host Tool execution and shutdown protocol (`STATE_LIFECYCLES.md` protocols C01 and C02): `createToolBackend` in `src/lib/tool-backend.mjs` coupled with `ExternalSessions` in `runtime/chatgpt/external/client.mjs`.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `67bd1c267e25561ce4e1e1fb0f2ede60fb34aca5`
- **Model**: [ToolBackend.tla](../../../verification/tool-backend/ToolBackend.tla)
- **Config**: [ToolBackend.cfg](../../../verification/tool-backend/ToolBackend.cfg)
- **Plain-language view**: [ToolBackend.view.mjs](../../../verification/tool-backend/ToolBackend.view.mjs)
- **Runner**: [check.mjs](../../../verification/tool-backend/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 67bd1c267e25561ce4e1e1fb0f2ede60fb34aca5..HEAD` (plus `git status --short`). This check applies whenever a change touches either file below:

- [src/lib/tool-backend.mjs](../../../src/lib/tool-backend.mjs)
  - `createToolBackend` (`calls` capacity/drain Map, `closePromise`, `call()` lines 78-133, `reconcileExternal()` line 135, `close()` lines 136-149)
- [runtime/chatgpt/external/client.mjs](../../../runtime/chatgpt/external/client.mjs)
  - `ExternalSessions` (`sessions` Map, `closing` Set, `closed` flag, `drop()` lines 133-147, `reconcile()` lines 148-156, `call()` / `#call()` lines 157-247, `close()` lines 248-255)

## Properties Checked

1. **`NoLeaseAcquiredAfterCloseOrAbort`**
   - *Guarantee*: Once `backend.close()` has started or the caller's `AbortSignal` has aborted, an external call never invokes `acquire()` to take a new environment lease.
   - *Harm*: Acquiring a fresh environment lease after abort or shutdown races with environment teardown and can block subsequent SDK installs or config changes.
2. **`ShutdownReportsAllCleanupFailures`**
   - *Guarantee*: If an external session (or ordinary adapter) fails cleanup while `backend.close()` is shutting down, `backend.close()` rejects with that failure instead of resolving cleanly.
   - *Harm*: The host (`DesktopApplication.close()` or Codex shutdown) believes all MCP subprocesses and environment leases released cleanly while cleanup actually failed, silently leaking resources.
3. **`LeaseNeverReleasedBeforeClientClose`**
   - *Guarantee*: `session.lease.release()` never runs while `session.opening` is still in flight or while `session.close()` has not finished closing the external MCP subprocess.
   - *Harm*: Releasing an environment lease while the external Python MCP process is still alive lets a concurrent `Environments.start` uninstall or mutate the venv underneath the running process.
4. **`ClosedBackendDrainsAllResources`**
   - *Guarantee*: Once `backend.close()` finishes (whether resolved or rejected), `calls` is empty, `external.closed` is true, `sessions` and `closing` are empty, and zero adapters, external subprocesses, or environment leases remain held.
   - *Harm*: Background MCP subprocesses, open clients, or environment leases leak past shutdown.
5. **`TypeOK` and `NoDeadlock`**
   - *Guarantee*: Every modeled state stays within its domain and every path can reach a clean terminal closed state without stalling.

## Baseline Findings at Sync Commit `67bd1c26`

TLC explores all **6,119 distinct reachable states** (16,745 generated, depth 22, ~0s). At commit `67bd1c26`, **four checks pass** and **two invariants fail on real bugs confirmed by 1-for-1 Node.js replay**:

- **Passing at `67bd1c26`**: `TypeOK`, `LeaseNeverReleasedBeforeClientClose`, `ClosedBackendDrainsAllResources`, and `NoDeadlock`.
- **Finding 1 (`NoLeaseAcquiredAfterCloseOrAbort` violated — 4-step counterexample)**:
  - *Code cause*: In `ExternalSessions.#call` (`runtime/chatgpt/external/client.mjs:187-213`), after `await readValues()` returns, line 189 checks `if (this.closed)` but does **not** check `signal?.aborted`. Line 205-206 invokes `acquire()` synchronously inside the `session.opening` IIFE *before* line 213 runs `if (signal?.aborted) session.controller.abort()`. Furthermore, `createToolBackend.close()` (`src/lib/tool-backend.mjs:139-146`) aborts `calls` synchronously while deferring `external.close()` two microtask hops behind `Promise.resolve().then(...)`, so a `readValues()` continuation queued just before `backend.close()` also sees `this.closed === false` and calls `acquire()` after `backend.close()` has started.
  - *Shortest path*: (1) External call admitted -> (2) enters `await readValues()` -> (3) caller aborts `signal` (or `backend.close()` aborts `controller` while `external.close()` is still queued) -> (4) `readValues()` resolves, creates `session`, and invokes `acquire()`.
- **Finding 2 (`ShutdownReportsAllCleanupFailures` violated — 13-step counterexample)**:
  - *Code cause*: `createToolBackend.close()` (`src/lib/tool-backend.mjs:139-146`) defers `external.close()` two microtask hops (`Promise.resolve().then(async () => { Promise.resolve().then(() => external.close()) })`), and for external calls `backend.call()`'s `finally` (`src/lib/tool-backend.mjs:120-132`) always settles `drain` with `undefined` because `client` is unused on the external route. When an external session is already in `this.closing` (from caller abort, `reconcile()`, or an in-flight call error) at the moment `backend.close()` is invoked, `session.closing`'s `.finally(() => this.closing.delete(session.closing))` (`runtime/chatgpt/external/client.mjs:145`) can reject and delete itself from `this.closing` on microtask 1 before deferred `external.close()` reads `[...active, ...this.closing]` on microtask 2. `external.close()` and `backend.close()` then both resolve cleanly, silently swallowing the cleanup failure.
  - *Shortest path*: (1) External call enters `drop(session)` (with `session.closing` in `this.closing` awaiting `lease.release()` after `session.close()` or `release()` fails) -> (2) `backend.close()` is called while `this.closing.size === 1`, queuing `external.close()` two microtasks later -> (3) on microtask 1, `session.closing` rejects and `.finally` removes it from `this.closing` -> (4) on microtask 2, deferred `external.close()` sees empty `sessions` and empty `closing` and resolves cleanly -> (5) `backend.close()` resolves cleanly even though the active cleanup failed.

Do **not** weaken either invariant to make TLC exit 0. Keep both invariants strict until the underlying code in `src/lib/tool-backend.mjs` and `runtime/chatgpt/external/client.mjs` is fixed and the model is updated to reflect the fix.

## How to Run

1. **Read every result with `/statechart`** (required for TLA+ models):
   Invoke the pstack `/statechart` skill on `verification/tool-backend/ToolBackend.tla` with config `verification/tool-backend/ToolBackend.cfg` and plain-language view `verification/tool-backend/ToolBackend.view.mjs`, pointing its output to a temporary scratch folder outside the repository. `/statechart` renders each violated invariant as its shortest plain-language path and summarizes every holding rule.
2. **Direct TLC command** (fast regression check, ~1 second, zero files written to the repo):
   ```sh
   node verification/tool-backend/check.mjs
   ```
   Check a single invariant (for example, to confirm the currently passing invariants still hold while baseline findings remain open):
   ```sh
   node verification/tool-backend/check.mjs --invariant LeaseNeverReleasedBeforeClientClose --invariant ClosedBackendDrainsAllResources
   ```
   If `tla2tools.jar` or Java is missing, `check.mjs` prints the exact pinned `mise install` command (Java + `tla2tools.jar` `v1.7.4` with SHA-256 verification) or accepts `TLA2TOOLS` and `JAVA` environment variables.
3. **Companion real-code tests**:
   ```sh
   node scripts/build-chatgpt.mjs && node --test tests/shared-tool-backend.test.mjs tests/codex-plugin-external.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Check whether your change touches covered steps.** Compare your diff against `ToolBackend.tla`. Did you change `backend.close()` microtask scheduling or `draining` aggregation, `calls` registration/deletion, `ExternalSessions.#call` abort/`this.closed` checks, `session.opening` ordering, `drop()`'s `await session.opening` / `close()` / `lease.release()` / `this.closing.delete()` sequence, or `ExternalSessions.close()`?
2. **Update the model from the code first, never from TLC output.** Model each synchronous block between `await`s (and each microtask boundary) as one indivisible action. If you fix Finding 1 (checking `signal?.aborted` before session creation / `acquire()`) or Finding 2 (invoking `external.close()` synchronously inside `backend.close()` under `try/catch` before aborting `calls` or propagating external cleanup errors through `drain`), update the matching actions in `ToolBackend.tla` (`ExtAfterReadValues`, `BackendCloseStart`, `BackendCloseRunExternal`) to match the real code. Only change an invariant if the product contract changed intentionally.
3. **Run the check and inspect with `/statechart`.**
4. **Tell a real bug from a modeling error:**
   - Replay every step of any counterexample trace against the real `createToolBackend` and `ExternalSessions` in a small scratch script or unit test, one step per action.
   - If a step in the trace cannot happen in real Node.js (for example, impossible V8 microtask ordering), tighten that action in `ToolBackend.tla` to match the real runtime semantics, explain the modeling fix, and rerun.
   - If every step executes on the real code, it is a real bug. Fix the product change (or keep it reported as a finding if auditing existing code) rather than weakening the invariant.
5. **Confirm every passing invariant can still fail.** Temporarily break a guarded step in a scratch edit (e.g., removing `await session.opening?.catch(() => {})` in `drop()`, or omitting `draining` from `backend.close()`'s `Promise.all`) and confirm TLC catches it, then revert the scratch edit.
6. **Advance the sync commit only after verification matches the code.** Once `ToolBackend.tla` accurately describes the updated files and TLC + `/statechart` reflect the code's actual behavior, update **Last confirmed sync commit** above to the verified commit. To catch up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 1 external persistent call (`ext`) with up to 1 `ExternalSessions` entry (`s`), 1 concurrent ordinary call (`ord`), `limits.concurrentCalls = 2`, and a 1-turn pre-queued microtask window (`deferTicks \in {0, 1}`) modeling `tool-backend.mjs:139-146`'s 2-microtask deferral of `external.close()`. Complete state space at sync commit `67bd1c26` is 6,119 distinct states (depth 22).
- **Assumptions**:
  - `ExternalSessions.reconcile()` observes policy revocation or idle status and triggers `drop(session)`.
  - `connectExternal` cleans up its own partial transport/run directory before rejecting if aborted during `connect()`.
  - The underlying `Environments.acquire()` / `release()` and `withLock` contracts are verified separately in [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md) and [verify-file-locks](../verify-file-locks/SKILL.md).
- **Companion formal checks**:
  - [verify-desktop-application](../verify-desktop-application/SKILL.md) models the caller above `createToolBackend` (`createDesktopApplication`, multi-chat `closeAgent()` and `app.close()`).
  - [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md) models the `Environments` lease and install job manager underneath `acquire()`.
  - [verify-file-locks](../verify-file-locks/SKILL.md) models cross-process `withLock` and `acquirePrepareLock`.
- **Not covered by this model**:
  - Multi-session capacity eviction (`maxSessions = 4`) or two concurrent external calls racing on the same `sessionId`.
  - Subprocess OS process-group termination (`runtime/chatgpt/external/process.mjs`), `source.json` SHA-256 verification inside `connectExternal`, or `qpanda_runtime` remote account initialization (`setup_origin_quantum_account_tool`).
  - Result secret redaction (`redactToolResult`) and 2 MiB output budget enforcement (covered by `tests/shared-tool-backend.test.mjs`).
