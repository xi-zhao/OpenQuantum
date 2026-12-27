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

- **Last confirmed sync commit**: `a720a5f07a5fa0b3d9f31b8446083118e526ccd4`
- **Model**: [ToolBackend.tla](../../../verification/tool-backend/ToolBackend.tla)
- **Config**: [ToolBackend.cfg](../../../verification/tool-backend/ToolBackend.cfg)
- **Plain-language view**: [ToolBackend.view.mjs](../../../verification/tool-backend/ToolBackend.view.mjs)
- **Runner**: [check.mjs](../../../verification/tool-backend/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only a720a5f07a5fa0b3d9f31b8446083118e526ccd4..HEAD` (plus `git status --short`). This check applies whenever a change touches either file below:

- [src/lib/tool-backend.mjs](../../../src/lib/tool-backend.mjs)
  - `createToolBackend` (`calls` capacity/drain Map, `closePromise`, `call()` lines 78-135, `reconcileExternal()` line 136, `close()` lines 137-158 invoking `external.close()` synchronously inside `try/catch` before `controller.abort()`)
- [runtime/chatgpt/external/client.mjs](../../../runtime/chatgpt/external/client.mjs)
  - `ExternalSessions` (`sessions` Map, `closing` Set, `closed` flag, `drop()` lines 124-140, `reconcile()` lines 141-150, `call()` / `#call()` lines 151-247 checking both `this.closed` and `signal?.throwIfAborted()` after `await readValues()`, `close()` lines 248-256)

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

## Baseline Result at Sync Commit `a720a5f0`

At commit `a720a5f0` (covered files unchanged since PR #116 merge `1eff3ff5`), **all 6 checks pass (`exit 0`)** across all **3,362 distinct reachable states** (10,846 generated, depth 21, ~0s): `TypeOK`, `NoLeaseAcquiredAfterCloseOrAbort`, `ShutdownReportsAllCleanupFailures`, `LeaseNeverReleasedBeforeClientClose`, `ClosedBackendDrainsAllResources`, and `NoDeadlock`.

Commit `9dad92bc` resolved both real concurrency bugs originally exposed by this model at `67bd1c26`:
- `ExternalSessions.#call` (`runtime/chatgpt/external/client.mjs:183-186`) now checks `signal?.throwIfAborted()` right after `if (this.closed)` following `await readValues()`, preventing an aborted call from creating a session or calling `acquire()`.
- `createToolBackend.close()` (`src/lib/tool-backend.mjs:137-158`) now invokes `external.close()` synchronously inside `try/catch` before aborting `calls`, setting `external.closed = true` and snapshotting `[...active, ...this.closing]` before any microtask can remove a failing cleanup promise from `this.closing`.

## How to Run

1. **Read every result with `/statechart`** (required for TLA+ models):
   Invoke the pstack `/statechart` skill on `verification/tool-backend/ToolBackend.tla` with config `verification/tool-backend/ToolBackend.cfg` and plain-language view `verification/tool-backend/ToolBackend.view.mjs`, pointing its output to a temporary scratch folder outside the repository. `/statechart` renders each violated invariant as its shortest plain-language path and summarizes every holding rule.
2. **Direct TLC command** (fast regression check, ~1 second, zero files written to the repo):
   ```sh
   node verification/tool-backend/check.mjs
   ```
   Check a single invariant:
   ```sh
   node verification/tool-backend/check.mjs --invariant ShutdownReportsAllCleanupFailures
   ```
   If `tla2tools.jar` or Java is missing, `check.mjs` prints the exact pinned `mise install` command (Java + `tla2tools.jar` `v1.7.4` with SHA-256 verification) or accepts `TLA2TOOLS` and `JAVA` environment variables.
3. **Companion real-code tests**:
   ```sh
   node scripts/build-chatgpt.mjs && node --test tests/shared-tool-backend.test.mjs tests/codex-plugin-external.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Check whether your change touches covered steps.** Compare your diff against `ToolBackend.tla`. Did you change `backend.close()` synchronous vs deferred `external.close()` ordering or `draining` aggregation, `calls` registration/deletion, `ExternalSessions.#call` abort/`this.closed` checks, `session.opening` ordering, `drop()`'s `await session.opening` / `close()` / `lease.release()` / `this.closing.delete()` sequence, or `ExternalSessions.close()`?
2. **Update the model from the code first, never from TLC output.** Model each synchronous block between `await`s (and any microtask boundary) as one indivisible action. Only change an invariant if the product contract changed intentionally (and cite PR/test/doc evidence).
3. **Run the check and inspect with `/statechart`.**
4. **Tell a real bug from a modeling error:**
   - Replay every step of any counterexample trace against the real `createToolBackend` and `ExternalSessions` in a small scratch script or unit test, one step per action.
   - If a step in the trace cannot happen in real Node.js (for example, impossible V8 microtask ordering), tighten that action in `ToolBackend.tla` to match the real runtime semantics, explain the modeling fix, and rerun.
   - If every step executes on the real code, it is a real bug. Fix the product change (or report the finding if auditing existing code) rather than weakening the invariant.
5. **Confirm every passing invariant can still fail.** Temporarily break a guarded step in a scratch edit (e.g., removing `signal?.throwIfAborted()` after `readValues()`, omitting `this.closing` from `external.close()`, removing `await session.opening?.catch(() => {})` in `drop()`, or omitting `draining` from `backend.close()`) and confirm TLC catches it, then revert the scratch edit.
6. **Advance the sync commit only after verification matches the code.** Once `ToolBackend.tla` accurately describes the updated files and TLC + `/statechart` pass on the real code, update **Last confirmed sync commit** above to the verified commit. To catch up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 1 external persistent call (`ext`) with up to 1 `ExternalSessions` entry (`s`), 1 concurrent ordinary call (`ord`), and `limits.concurrentCalls = 2`. Complete state space at sync commit `a720a5f0` is 3,362 distinct states (depth 21).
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
