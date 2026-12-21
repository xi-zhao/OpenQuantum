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

- **Last confirmed sync commit**: `06a7ee0d896fe614de2646c77a4f25d858b5e6a3`
- **Model**: [DesktopApplication.tla](../../../verification/desktop-application/DesktopApplication.tla)
- **Config**: [DesktopApplication.cfg](../../../verification/desktop-application/DesktopApplication.cfg)
- **Plain-language view**: [DesktopApplication.view.mjs](../../../verification/desktop-application/DesktopApplication.view.mjs)
- **Runner**: [check.mjs](../../../verification/desktop-application/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 06a7ee0d896fe614de2646c77a4f25d858b5e6a3..HEAD` (plus `git status --short`). This check applies whenever a change touches any of the files or functions below:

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

## Baseline Findings at Sync Commit `06a7ee0d`

At commit `06a7ee0d`, **1 property passes and 3 real bugs fail** (all 3 reproduced directly against the real Node.js `createDesktopApplication` and `Environments` code):

- **PASS**: `TypeOK` and `ClosedAppDrainsEverything` pass across all **17,181 distinct reachable states** (60,020 generated).
- **Bug 1 (`SettingsReconcileWaitsForAllHealthyChats`)**:
  - *Where*: `src/settings/desktop/application.mjs:44, 65` + `src/settings/codex/application.mjs:397`.
  - *Counterexample*: Chat `a1`'s `backendFactory()` rejects; `owned(a1)` leaves the rejected promise in `agents`. Chat `a2` initializes cleanly. An unrelated settings save runs `Settings.changed()`, invoking `settings.listeners` (`Promise.all([...agents.values()].map(async p => (await p).settings.backend.reconcileExternal()))`). `Promise.all` immediately rejects on `a1`'s poisoned promise, so `Settings.changed()` (`Promise.allSettled`) returns before `a2`'s `reconcileExternal()` finishes.
- **Bug 2 (`CloseToleratesFailedChatInit`)**:
  - *Where*: `src/settings/desktop/application.mjs:44, 74, 117-120`.
  - *Counterexample*: Chat `a1`'s `backendFactory()` rejects and remains in `agents`. Later, `app.close()` includes `a1` in `activeAgents`, calls `closeAgent(a1)`, awaits the poisoned promise at line 74 (re-throwing the startup error), and rejects `app.close()` via `throwCloseFailure([...sessions, ...shared])`.
- **Bug 3 (`NoLeaseAfterAgentClose`)**:
  - *Where*: `src/settings/codex/application.mjs:231-244`, `src/settings/codex/environments.mjs:321-336`, `src/settings/desktop/application.mjs:68-82`.
  - *Counterexample*: Chat `a1` enters `execute()` -> `callBuiltin()`, passes `signal?.throwIfAborted()` (line 231), and awaits `executionPreparation()` (line 232). Concurrently, `closeAgent(a1)` aborts `owner.controller`, closes `owner.settings.backend` and `owner.settings.environments` (which resolves immediately because no call or install job is active yet), and resolves. `execute()` resumes and calls `this.environments.acquire()` (which never checks `this.closed`), writing a new lease to disk on the already-closed manager before `backend.call()` rejects with `"计算连接已关闭"`.

Do **not** weaken these invariants or models to make them pass. Fix the code bugs first, update `DesktopApplication.tla` from the fixed code, and confirm TLC reaches `exit 0`.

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

- **Bounds**: 2 concurrent chats (`a1`, `a2`), 1 `execute()` per chat, 1 concurrent shared settings reconciliation request, 1 `app.close()`. Complete state space at sync commit `06a7ee0d` is 17,181 distinct states (when checking passing invariants).
- **Assumptions**:
  - `ExternalSessions.reconcile()` (`runtime/chatgpt/external/client.mjs:141-150`) is a safe no-op once `ExternalSessions.close()` has drained `this.sessions`, so benign reconcile calls during/after `closeAgent()` are not flagged as errors.
  - Per-environment worker draining and lease-vs-job mutual exclusion are modeled separately in [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md).
- **Not covered by this model**:
  - `prepare()` / `describeSdk()` interleavings beyond those covered in [verify-environment-lifecycle](../verify-environment-lifecycle/SKILL.md).
  - `credentialChannel` one-time field token lifecycle (`src/settings/codex/credential-channel.mjs`).
  - Bugs requiring 3+ simultaneous chats or repeated reopen cycles on distinct agent object references.
