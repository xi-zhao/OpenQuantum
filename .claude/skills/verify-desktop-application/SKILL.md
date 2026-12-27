---
name: verify-desktop-application
description: >-
  Run and update OpenQuantum's TLA+ formal model check for createDesktopApplication
  multi-chat orchestration, settings listener reconciliation, single-chat
  closeAgent(), and full app.close(). Use before merging any change to
  src/settings/desktop/application.mjs, src/settings/codex/application.mjs
  (callBuiltin/changed), or src/settings/codex/environments.mjs (acquire/close).
---

# Verify DesktopApplication Multi-Chat Lifecycle (TLA+ / TLC)

This skill exhaustively checks every reachable interleaving (within stated bounds) of OpenQuantum's Desktop Application Interface (`createDesktopApplication`), covering lazy per-chat backend initialization, shared `settings.listeners` reconciliation, single-chat `closeAgent()`, and full `app.close()` shutdown.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `9967eb9f985beedbb0009c79ab261b9307f5e1a7`
- **Model**: [DesktopApplication.tla](../../../verification/desktop-application/DesktopApplication.tla)
- **Config**: [DesktopApplication.cfg](../../../verification/desktop-application/DesktopApplication.cfg)
- **Plain-language view**: [DesktopApplication.view.mjs](../../../verification/desktop-application/DesktopApplication.view.mjs)
- **Runner**: [check.mjs](../../../verification/desktop-application/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 9967eb9f985beedbb0009c79ab261b9307f5e1a7..HEAD` (plus `git status --short`). This check applies whenever a change touches any of the files or functions below:

- [src/settings/desktop/application.mjs](../../../src/settings/desktop/application.mjs)
  - `createDesktopApplication`: `owned`, `track`, `settings.listeners`, `closeAgent`, `prepare`, `execute`, `request`, `close`
- [src/settings/codex/application.mjs](../../../src/settings/codex/application.mjs)
  - `Settings.callBuiltin` (signal check before `executionPreparation` / `environments.acquire` / `backend.call`) and `Settings.changed` (`Promise.allSettled` over `this.listeners`)
- [src/lib/tool-backend.mjs](../../../src/lib/tool-backend.mjs)
  - `createToolBackend`: `call`, `reconcileExternal`, `close`
- [src/settings/codex/environments.mjs](../../../src/settings/codex/environments.mjs)
  - `Environments.acquire` interaction with `Environments.close`

## Properties Checked

1. **`ClosedAppDrainsEverything`**
   - *Guarantee*: Once `app.close()` resolves cleanly, `agents` is empty, every created chat backend is closed, no lease remains held, no tracked `pending` operation is still active, and shared `settings` is closed.
   - *Harm*: Closing OpenQuantum Desktop leaks live MCP subprocesses, environment leases, or pending operations.
2. **`SettingsReconcileWaitsForAllHealthyChats`**
   - *Guarantee*: When a settings change runs `Settings.changed()`, reconciliation waits for every healthy active chat's `reconcileExternal()` to finish rather than short-circuiting on a failed chat's initialization error.
   - *Harm*: Disabling a provider or rotating a cloud credential reports saved while another healthy chat's external session has not finished dropping.
3. **`NoLeaseAfterAgentClose`**
   - *Guarantee*: An in-flight `execute()` never acquires a new on-disk environment lease on a chat whose `closeAgent()` has already closed its `Environments` manager.
   - *Harm*: After single-chat disposal resolves, a trailing `execute()` writes a lease to `installations/<id>.json`, blocking concurrent environment configuration or installation until `backend.call()` fails and releases it.
4. **`CloseToleratesFailedChatInit`**
   - *Guarantee*: `app.close()` never rejects solely because a chat's lazy `backendFactory()` rejected earlier without creating live resources.
   - *Harm*: One transient chat initialization failure poisons the `agents` map permanently and breaks clean Desktop shutdown.

## Baseline Result at Sync Commit `9967eb9f`

At commit `9967eb9f` (covered files unchanged since `1eff3ff5`), **all 6 checks pass** (`TypeOK`, `ClosedAppDrainsEverything`, `SettingsReconcileWaitsForAllHealthyChats`, `NoLeaseAfterAgentClose`, `CloseToleratesFailedChatInit`, and `NoDeadlock`) across all **18,779 distinct reachable states** (65,581 generated, depth 22, `exit 0`, ~0s).

Commit `9dad92bc` updated `createToolBackend.close()` (`src/lib/tool-backend.mjs:137-158`) to invoke `external.close()` synchronously inside `try/catch` before aborting in-flight calls; this has no effect on `DesktopApplication.tla`'s coarse `backendState` (`open -> closing -> closed`) transition model because internal `createToolBackend` / `ExternalSessions` microtask interleavings are verified separately in [verify-tool-backend](../verify-tool-backend/SKILL.md).

Earlier, commit `1b99c429` resolved three concurrency bugs originally exposed by this model at `06a7ee0d`:
- `owned()` (`src/settings/desktop/application.mjs`) now evicts a rejected `backendFactory()` promise from `agents`, and `closeAgent()` catches a failed `backendFactory()` rejection as a clean no-op (zero live resources were created) instead of causing `app.close()` to throw the stale init error.
- `settings.listeners` (`src/settings/desktop/application.mjs`) now uses `Promise.allSettled` instead of `Promise.all`, so a rejected chat promise never short-circuits `reconcileExternal()` for healthy sibling chats before `Settings.changed()` returns.
- `Environments.acquire()` (`src/settings/codex/environments.mjs`) now checks `this.closed` and `signal?.throwIfAborted()` both before and inside `withLock` (and `Environments.close()` drains active `this.acquires`), while `Settings.callBuiltin()` passes `{ signal }` into `acquire()`.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on `verification/desktop-application/DesktopApplication.tla` using config `verification/desktop-application/DesktopApplication.cfg` and view `verification/desktop-application/DesktopApplication.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC command** (~1s, zero repo writes):
   ```sh
   node verification/desktop-application/check.mjs
   ```
   Check a single invariant:
   ```sh
   node verification/desktop-application/check.mjs --invariant ClosedAppDrainsEverything
   ```
3. **Companion real-code tests**:
   ```sh
   node --test tests/desktop-preparation.test.mjs tests/desktop-preparation-wait.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the model from the changed code first, never from TLC output.** Model each synchronous block between `await` points as one TLA+ action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on real `createDesktopApplication` in a scratch script before treating a failure as a product bug.
4. **Confirm a passing check can still fail:** After fixing code so TLC passes, temporarily break a guard (such as skipping `await Promise.allSettled([...pending])` in `app.close()`) in a scratch copy and confirm TLC catches it, then revert.
5. **Advance the sync commit only after verification describes the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 2 concurrent chats (`a1`, `a2`), 1 `execute()` per chat, 1 concurrent shared settings reconciliation request, 1 `app.close()`. Complete state space at sync commit `9967eb9f` is 18,779 distinct states.
- **Assumptions**:
  - `ExternalSessions.reconcile()` (`runtime/chatgpt/external/client.mjs:141-150`) is a safe no-op once `ExternalSessions.close()` has drained `this.sessions`, so benign reconcile calls during/after `closeAgent()` are not flagged as errors.
  - Internal `createToolBackend` shutdown and persistent `ExternalSessions` cleanup ordering are modeled separately in [verify-tool-backend](../verify-tool-backend/SKILL.md).
  - Per-environment worker draining and lease-vs-job mutual exclusion are modeled separately in [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md).
- **Not covered by this model**:
  - `prepare()` / `describeSdk()` interleavings beyond those covered in [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md).
  - `credentialChannel` one-time field token lifecycle (`src/settings/codex/credential-channel.mjs`).
  - Bugs requiring 3+ simultaneous chats or repeated reopen cycles on distinct agent object references.
