---
name: verify-process-and-runtime
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for local subprocess
  stop, escalation, exit/close, and cleanup boundaries (C03:
  src/lib/local-json-process.mjs, src/lib/setup-process.mjs,
  runtime/chatgpt/external/process.mjs), bounded scientific MCP slot
  reservation and disconnect abort (C04: src/lib/bounded-science-mcp.mjs,
  fatqat-workbench, pairinteraction-rydberg, qdmi-device), and SDK install
  readiness markers and dependency groups (A04: src/lib/algorithm-environment.mjs,
  scripts/setup-open-algorithm-examples.mjs, scripts/setup-native-sdk.mjs,
  scripts/setup-lean-sdk.mjs, src/skill-suite/runtime/env-store.mjs). Use
  before merging any change to subprocess cleanup, MCP concurrency guards, or
  SDK readiness markers.
---

# Verify Subprocess Escalation, Bounded Scientific MCP, and SDK Install Markers (TLA+ / TLC)

This skill bundles three focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **C03**, **C04**, and **A04** across OpenQuantum's local subprocess runners, local scientific MCP servers, and SDK installation readiness markers (including `src/skill-suite/runtime/env-store.mjs`).

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `9967eb9f985beedbb0009c79ab261b9307f5e1a7`
- **Model 1 (`ProcessEscalation`, C03)**: [ProcessEscalation.tla](../../../verification/process-and-runtime/ProcessEscalation.tla), [ProcessEscalation.cfg](../../../verification/process-and-runtime/ProcessEscalation.cfg), [ProcessEscalation.view.mjs](../../../verification/process-and-runtime/ProcessEscalation.view.mjs)
- **Model 2 (`BoundedScienceMcp`, C04)**: [BoundedScienceMcp.tla](../../../verification/process-and-runtime/BoundedScienceMcp.tla), [BoundedScienceMcp.cfg](../../../verification/process-and-runtime/BoundedScienceMcp.cfg), [BoundedScienceMcp.view.mjs](../../../verification/process-and-runtime/BoundedScienceMcp.view.mjs)
- **Model 3 (`SdkInstallMarkers`, A04)**: [SdkInstallMarkers.tla](../../../verification/process-and-runtime/SdkInstallMarkers.tla), [SdkInstallMarkers.cfg](../../../verification/process-and-runtime/SdkInstallMarkers.cfg), [SdkInstallMarkers.view.mjs](../../../verification/process-and-runtime/SdkInstallMarkers.view.mjs)
- **Runner**: [check.mjs](../../../verification/process-and-runtime/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 9967eb9f985beedbb0009c79ab261b9307f5e1a7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- **C03 — Subprocess stop, escalation, exit/close, and cleanup**
  - [src/lib/local-json-process.mjs](../../../src/lib/local-json-process.mjs) — `runLocalJsonProcess` (lines 17-168: `closeOwnedPipes`, `stopOwnedProcesses`, `fail`, abort/timeout/output-limit triggers, `exit` vs async `close` awaiting `cleanup`, macOS `EPERM` zombie `kill(-pid, 0)` recheck, `AggregateError` `cleanupFailure` propagation)
  - [src/lib/setup-process.mjs](../../../src/lib/setup-process.mjs) — `runSetupCommand` (lines 5-145: `stop`, `cancel`, 5s POSIX `escalation` timer, Windows `!exited` tracked async `taskkill` awaited in `close`, Windows post-exit refusal + `closeOwnedPipes`, macOS `EPERM` zombie recheck, `AggregateError` `cleanupFailure` propagation)
  - [runtime/chatgpt/external/process.mjs](../../../runtime/chatgpt/external/process.mjs) — external MCP launcher (lines 46-180: `exited`/`spawnFailed`/`cleanupFailed`/`cleanupTasks`, Windows `!exited` tracked async `taskkill` awaited in `close`, Windows post-exit refusal + `closeOwnedPipes`, `clearTimeout(escalation)` in `error`/`exit`/`close`, `child.stdin` `close` resume, preserved non-zero `exitCode` on spawn/cleanup failure, macOS `EPERM` zombie recheck)
- **C04 — Bounded scientific MCP slot reservation and disconnect abort**
  - [src/lib/bounded-science-mcp.mjs](../../../src/lib/bounded-science-mcp.mjs) — `serveScienceTool` (lines 62-132; 1-slot `active` reservation, `finally` ownership check, and `server.onclose`/`stdin end`/`SIGTERM`/`SIGINT` abort wiring, lines 85-131)
  - [.agents/skills/fatqat-workbench/mcp/server.mjs](../../../.agents/skills/fatqat-workbench/mcp/server.mjs) — 2-slot `active` `Set`, `finally` `active.delete(controller)`, and `abortComputations` disconnect/signal wiring (lines 25-66)
  - [.agents/skills/pairinteraction-rydberg/mcp/server.mjs](../../../.agents/skills/pairinteraction-rydberg/mcp/server.mjs) — 1-slot `active` reservation, `finally` ownership check, and disconnect/signal abort wiring (lines 30-69)
  - [.agents/skills/qdmi-device/mcp/server.mjs](../../../.agents/skills/qdmi-device/mcp/server.mjs) — 1-slot `active` reserved synchronously before `await access(...)`, `finally` ownership release, and `server.onclose`/`stdin end`/`SIGTERM`/`SIGINT` abort wiring (lines 17-54)
- **A04 — SDK install readiness markers and dependency groups**
  - [src/lib/algorithm-environment.mjs](../../../src/lib/algorithm-environment.mjs) — `algorithmPreparation` (lines 80-134: lock check, `openquantum-groups.json` validation, legacy `openquantum-lock.sha256` fallback, interpreter `X_OK` check)
  - [scripts/setup-open-algorithm-examples.mjs](../../../scripts/setup-open-algorithm-examples.mjs) — `setupAlgorithmEnvironment` (lines 11-50: reuse verification, pre-mutation removal of both markers, `uv sync`, lock digest recheck, `assertInstalledPythonFiles`, atomic rename of `openquantum-groups.json` and optional legacy marker, `catch` cleanup)
  - [src/skill-suite/runtime/env-store.mjs](../../../src/skill-suite/runtime/env-store.mjs) — `readGroupsRecord` (lines 185-206), `inspectEnvironment` (lines 208-334), `prepareEnvironment` (lines 336-530: `openquantum-lock.sha256` removal before mutation/wipe, `uv sync`/Julia prepare, lock digest recheck, `verifyPython`, atomic `openquantum-groups.json` rename followed by atomic `openquantum-lock.sha256` rename; `acquirePrepareLock` is verified separately in [verify-file-locks](../verify-file-locks/SKILL.md))
  - [scripts/setup-native-sdk.mjs](../../../scripts/setup-native-sdk.mjs) (lines 25-65) and [src/lib/sdk-access.mjs](../../../src/lib/sdk-access.mjs) (`describeSdk` native readiness check, lines 152-160) — pre-build `openquantum-native.json` removal, atomic binary rename, manifest/lock/compiler recheck, atomic receipt rename
  - [scripts/setup-lean-sdk.mjs](../../../scripts/setup-lean-sdk.mjs) (`prepareLeanSdk`, lines 11-78) and [src/lib/sdk-lean.mjs](../../../src/lib/sdk-lean.mjs) (`leanPreparation`, lines 14-33) — `.openquantum-preparing` exclusive guard, pre-build `openquantum-lean.json` removal, `lake build`, `LEAN_PATH` and project/directory hash recheck, atomic receipt rename, `finally` guard removal

## Properties Checked

### `ProcessEscalation` (C03)

1. **`ExitDistinctFromClose`**: A runner never settles while inherited stdio pipes remain open (`exit` of the direct child is distinct from full stdio/descendant `close`). (*Harm*: returning before inherited pipes close drops output or leaves a computing descendant running under an allegedly finished call.)
2. **`NeverSettleBeforeCleanupSettles`**: A runner never resolves or rejects while an initiated async cleanup (`taskkill` on Windows) is still in flight. (*Harm*: callers release environment leases or start follow-up work while the process-tree killer is still running.)
3. **`CleanupFailurePropagated`**: Any spawn failure or unconfirmable/failed cleanup is propagated as an error—never overwritten into clean exit `0` / resolved success (and `local-json-process.mjs` / `setup-process.mjs` always surface `cleanupFailure` via `AggregateError`). (*Harm*: the host believes subprocess teardown or launch succeeded when descendants survived or Python failed to spawn.)
4. **`PosixNoSurvivingDescendantOnSuccess`**: On POSIX, settling a spawned process with clean success guarantees both the direct child and all descendants in its private process group are dead. (*Harm*: detached worker/training children leak CPU/RAM and keep touching files after a tool call reports success.)
5. **`WindowsNeverTaskkillsExitedPid`**: On Windows, `taskkill /PID <child.pid> /T /F` is never invoked after the direct child has already exited. (*Harm*: Windows PID reuse allows `taskkill` to kill an unrelated process sharing the recycled PID.)
6. **`NoLeakedTimerOnSettle`**: Once settled, no grace-escalation `setTimeout` remains armed. (*Harm*: leaked timers delay launcher exit and can fire late kills against recycled PIDs.)

### `BoundedScienceMcp` (C04)

1. **`BoundedActiveCalls`**: Concurrent active worker executions never exceed the server's capacity (`1` for `bounded-science-mcp.mjs`, `pairinteraction-rydberg`, and `qdmi-device`; `2` for `fatqat-workbench`). (*Harm*: concurrent scientific computations overrun CPU/memory budgets on a single-slot or dual-slot MCP server.)
2. **`ActiveSlotTracksAllRunning`**: Every running worker is tracked in the server's active slot variable/Set (`active` or `activeSet`). (*Harm*: an overwritten controller orphans a live worker so shutdown or `finally` loses control of it.)
3. **`FinallyReleasesOnlyOwnSlot`**: A rejected, invalid-input, failed, or completing call's `finally` block releases strictly its own slot and never clears another running caller's slot. (*Harm*: a rejected concurrent request clears the running worker's reservation, admitting unbounded concurrent work.)
4. **`DisconnectAbortsAllActiveCalls`**: Client stdio disconnect (`stdin` EOF) or termination signal (`SIGTERM`/`SIGINT`) immediately signals abort to all active calls; no call completes normally after disconnect. (*Harm*: closing a chat or MCP client leaves heavy local scientific computations running orphaned in the background.)
5. **`ZeroLeakedSlotsWhenQuiescent`**: Once all calls finish, reject, or abort, `active` / `activeSet` is empty. (*Harm*: a leaked slot permanently wedges a 1-slot MCP server into "busy" errors.)

### `SdkInstallMarkers` (A04)

1. **`MarkerRemovedBeforeMutation`**: Old ready/group markers are removed before mutating the venv, native binary, or Lean build directory; no reader observes `"prepared"` during sync, build, or verification. (*Harm*: a concurrent reader or crash during upgrade treats a half-mutated environment as ready.)
2. **`ReadyImpliesVerifiedAndMatchingLock`**: Whenever any reader reports `"prepared"` for group set `g`, the on-disk artifact is fully verified, matches the current lockfile/contract digest, and includes every group in `g`. (*Harm*: tools run against unverified, lock-drifted, or incomplete SDK installations.)
3. **`FailureOrCrashLeavesUnready`**: Any failure, cancellation, or hard crash (`SIGKILL`) during a mutating install prior to the atomic ready publish leaves an unready state—never reusing a stale success marker. (*Harm*: retrying or executing after an aborted install silently launches a broken runtime.)
4. **`AddingGroupRequiresReverification`**: Requesting an uninstalled dependency group reports `"missing_groups"` (never `"prepared"`) until the union of groups is synced, verified, and atomically published. (*Harm*: adding an optional group reports ready before the newly requested packages are verified.)
5. **`AtomicPublishOrderEnvStore`**: In `src/skill-suite/runtime/env-store.mjs`, `openquantum-groups.json` is atomically published before `openquantum-lock.sha256`. (*Harm*: a crash between renames exposes a valid lock marker paired with missing or stale group metadata.)
6. **`LeanGuardDiscipline`**: In `scripts/setup-lean-sdk.mjs`, a hard crash preserves `.openquantum-preparing` on disk for inspection while clean completion or normal error removes it in `finally`. (*Harm*: silent retries overwrite an interrupted Lean checkout or clean errors permanently wedge future installs.)

## Baseline Result at Sync Commit `9967eb9f`

All 4 real product concurrency bugs found at baseline commit `33949d26` (**C03-1, C03-2, C04-1, C04-2**) have been fixed in product code and covered by deterministic regression tests in [tests/process-and-mcp-concurrency.test.mjs](../../../tests/process-and-mcp-concurrency.test.mjs):

- **`ProcessEscalation` (C03)**: **all 8 checks pass (`exit 0`)** across **514 distinct reachable states** (1,469 generated, depth 8, ~0s; covers `TypeOK`, `ExitDistinctFromClose`, `NeverSettleBeforeCleanupSettles`, `CleanupFailurePropagated`, `PosixNoSurvivingDescendantOnSuccess`, `WindowsNeverTaskkillsExitedPid`, `NoLeakedTimerOnSettle`, and `NoDeadlock`).
  - *Fixed C03-1 (`runtime/chatgpt/external/process.mjs`)*: tracks `exited`, `spawnFailed`, `cleanupFailed`, and `cleanupTasks`; clears the 1s `escalation` timer in `error`/`exit`/`close` (and never arms it after spawn failure or exit); preserves non-zero `exitCode = 1` whenever `spawnFailed || cleanupFailed` instead of overwriting to `0` on `close`; resumes `process.stdin` if `child.stdin` closes early so `stdin` EOF is never lost.
  - *Fixed C03-2 (`src/lib/setup-process.mjs` & `runtime/chatgpt/external/process.mjs`)*: mirrors `local-json-process.mjs` on Windows — never invokes `taskkill` when `exited === true` (refusing PID-reuse kills, recording `cleanupFailure`/`cleanupFailed`, and calling `closeOwnedPipes()` instead), tracks `taskkill` `close`/`error`/timeout settlement, and awaits pending `cleanup`/`cleanupTasks` inside `child.once("close")` before settling.
- **`BoundedScienceMcp` (C04)**: **all 7 checks pass (`exit 0`)** across **1,185 distinct reachable states** (2,745 generated, depth 11, ~0s; covers `TypeOK`, `BoundedActiveCalls`, `ActiveSlotTracksAllRunning`, `FinallyReleasesOnlyOwnSlot`, `DisconnectAbortsAllActiveCalls`, `ZeroLeakedSlotsWhenQuiescent`, and `NoDeadlock`).
  - *Fixed C04-1 (`.agents/skills/qdmi-device/mcp/server.mjs`)*: reserves `controller = new AbortController(); active = controller;` synchronously after `if (active)` and before `await access(python); await access(driverConfiguration)`, releasing strictly own slot in `finally`.
  - *Fixed C04-2 (`.agents/skills/qdmi-device/mcp/server.mjs`)*: wires `server.onclose = abort`, `process.stdin.once("end", abort)`, and `SIGTERM`/`SIGINT` matching `bounded-science-mcp.mjs`.
- **`SdkInstallMarkers` (A04)**: **all 8 checks pass (`exit 0`)** across **1,496 distinct reachable states** (3,027 generated, depth 12, ~0s; covers `TypeOK`, `MarkerRemovedBeforeMutation`, `ReadyImpliesVerifiedAndMatchingLock`, `FailureOrCrashLeavesUnready`, `AddingGroupRequiresReverification`, `AtomicPublishOrderEnvStore`, `LeanGuardDiscipline`, and `NoDeadlock`).

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the three models (`ProcessEscalation`, `BoundedScienceMcp`, `SdkInstallMarkers`) under `verification/process-and-runtime/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/process-and-runtime/check.mjs --model process
   node verification/process-and-runtime/check.mjs --model mcp
   node verification/process-and-runtime/check.mjs --model markers
   node verification/process-and-runtime/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/process-and-runtime/check.mjs --model mcp --invariant BoundedActiveCalls
   node verification/process-and-runtime/check.mjs --model markers --invariant MarkerRemovedBeforeMutation
   ```
3. **Companion real-code tests**:
   ```sh
   node --test tests/process-and-mcp-concurrency.test.mjs tests/local-json-process.test.mjs tests/codex-plugin-external.test.mjs tests/codex-plugin-environments.test.mjs tests/interop-contracts.test.mjs tests/harness-fatqat.test.mjs tests/prepared-python.test.mjs tests/open-algorithm-skills.test.mjs tests/sdk-lean.test.mjs tests/sdk-native-build.test.mjs tests/skill-suite-runtime.test.mjs tests/security-chatgpt-and-mcp-guards.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Model each synchronous handler or block between `await` / filesystem / OS-signal points as its own indivisible action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on real `runLocalJsonProcess`, `runSetupCommand`, `external/process.mjs`, `serveScienceTool` / MCP server entrypoints, or `setupAlgorithmEnvironment` / `prepareEnvironment` / `prepareLeanSdk` in a scratch script before treating a failure as a product bug.
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy (such as skipping `rm(markerPath)` before mutation in `SdkInstallMarkers`, omitting `controller === active` in `BoundedScienceMcp`, or skipping `await cleanup` in `ProcessEscalation`) and confirm TLC catches it (`exit 1`), then clean up the scratch copy.
5. **Advance the sync commit only after verification describes the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `ProcessEscalation`: 3 runners (`local_json`, `setup`, `external`) × 2 platforms (`posix`, `win32`), 1 direct child + 1 descendant (`alive_pipe` or `alive_nopipe`), spawn error (`ENOENT`), stop trigger, grace escalation, POSIX kill errors (`ok`, `eperm`, `other`), and Windows `taskkill` outcomes (514 distinct states).
  - `BoundedScienceMcp`: 3 server variants (`shared_1slot` covering `bounded-science-mcp.mjs` and `pairinteraction-rydberg`, `fatqat_2slot`, `qdmi_1slot`), 3 concurrent callers (`c1`, `c2`, `c3`), invalid-input throws, `stdin` EOF disconnect, and `SIGTERM`/`SIGINT` stop (1,185 distinct states).
  - `SdkInstallMarkers`: 4 installer families (`algorithm_py`, `envstore_py`, `native_cmake`, `lean_lake`), 2 dependency groups (`g1`, `g2`), 2 lock versions (`1 -> 2`), up to 2 attempts (initial run + retry after clean failure), repair path, and hard crash (`SIGKILL`) at every active step (1,496 distinct states).
- **Assumptions**:
  - `acquirePrepareLock` (`src/skill-suite/runtime/env-store.mjs:109-172`) and `acquireAlgorithmSetup` (`src/lib/algorithm-environment.mjs:39-78`) provide single-writer mutual exclusion on install directories (verified separately in [verify-file-locks](../verify-file-locks/SKILL.md)).
  - POSIX `rename(tmp, target)` on the same filesystem is atomic, and OS `process.kill(-child.pid, "SIGKILL")` terminates all members of the private process group when it succeeds.
- **Not covered by these models**:
  - CLI wrapper launchers (`scripts/run-harness.mjs`, `scripts/run-desktop.mjs`, `scripts/run-cc-connect.mjs`) and `flagquantum-workbench/mcp/server.mjs` lightweight signal forwarding.
  - Secret redaction (`redactError`), output JSON/Ajv schema validation, `launch.py` allowlists, and `setup-paper-tools.mjs` / `pairinteraction-rydberg/scripts/setup.mjs` archive download mechanics (covered by unit tests).
  - Concurrent lock-free `inspectEnvironment()` interleaving mid-read with `prepareEnvironment()` in `env-store.mjs`, or concurrent un-locked runs of `setup-native-sdk.mjs`.
