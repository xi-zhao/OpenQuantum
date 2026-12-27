---
name: verify-learning-and-probes
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for Quantum Learning
  classroom generation and model gateway/outline retry (L01+L05), library and
  folder migration with embedded bridge sync (L02), OpenMAIC service/process
  lifecycle, iframe handshake/health monitor, Pro SSE recovery, and PPTX import
  (L03+L04+L07+L11), plus host/CDP probes and marketing site lifecycle
  (G01+G02). Use before merging any change to src/learning/*,
  runtime/openquantum/web-learning/*, runtime/openquantum/openmaic-ui/*,
  runtime/openquantum/agent-presets/openquantum/learning-tools.mjs,
  scripts/lib/openmaic-ui-source.mjs, scripts/*codex*host*.mjs,
  scripts/lib/desktop-settings-smoke.mjs, or site/main.mjs.
---

# Verify Quantum Learning, OpenMAIC Bridge, Host Probes, and Site Lifecycle (TLA+ / TLC)

This skill bundles four focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **L01 + L05**, **L02**, **L03 + L04 + L07 + L11**, and **G01 + G02** across OpenQuantum's Quantum Learning subsystem, embedded OpenMAIC UI/service lifecycle, host/CDP validation probes, and marketing site interaction handlers.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `33949d264ad35eed83dc4aa8ce2999a71a91add7` (`33949d26`)
- **Model 1 (`LearningGenerationAndGateway`, L01 + L05)**: [LearningGenerationAndGateway.tla](../../../verification/learning-and-probes/LearningGenerationAndGateway.tla), [LearningGenerationAndGateway.cfg](../../../verification/learning-and-probes/LearningGenerationAndGateway.cfg), [LearningGenerationAndGateway.view.mjs](../../../verification/learning-and-probes/LearningGenerationAndGateway.view.mjs)
- **Model 2 (`LearningLibraryMigration`, L02)**: [LearningLibraryMigration.tla](../../../verification/learning-and-probes/LearningLibraryMigration.tla), [LearningLibraryMigration.cfg](../../../verification/learning-and-probes/LearningLibraryMigration.cfg), [LearningLibraryMigration.view.mjs](../../../verification/learning-and-probes/LearningLibraryMigration.view.mjs)
- **Model 3 (`LearningServiceAndBridge`, L03 + L04 + L07 + L11)**: [LearningServiceAndBridge.tla](../../../verification/learning-and-probes/LearningServiceAndBridge.tla), [LearningServiceAndBridge.cfg](../../../verification/learning-and-probes/LearningServiceAndBridge.cfg), [LearningServiceAndBridge.view.mjs](../../../verification/learning-and-probes/LearningServiceAndBridge.view.mjs)
- **Model 4 (`ProbeAndSiteLifecycle`, G01 + G02)**: [ProbeAndSiteLifecycle.tla](../../../verification/learning-and-probes/ProbeAndSiteLifecycle.tla), [ProbeAndSiteLifecycle.cfg](../../../verification/learning-and-probes/ProbeAndSiteLifecycle.cfg), [ProbeAndSiteLifecycle.view.mjs](../../../verification/learning-and-probes/ProbeAndSiteLifecycle.view.mjs)
- **Runner**: [check.mjs](../../../verification/learning-and-probes/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 33949d264ad35eed83dc4aa8ce2999a71a91add7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- **L01 + L05 (`LearningGenerationAndGateway`)**
  - [src/learning/application.mjs](../../../src/learning/application.mjs)
    - `createLearningApplication` (`active` Set mutual exclusion, `read`, `sessionId` binding, existing `course.document` reuse, `signal.throwIfAborted`, atomic `save`, lines 51-128)
  - [runtime/openquantum/agent-presets/openquantum/learning-tools.mjs](../../../runtime/openquantum/agent-presets/openquantum/learning-tools.mjs)
    - `createHarnessAiCall` (15-call bridge budget, abort checks, `finish(stop)` requirement, lines 13-49) and `classroomTool` (`failedAttempts` WeakMap retry guard, lines 51-92)
  - [src/learning/model-gateway.mjs](../../../src/learning/model-gateway.mjs)
    - `createModelGateway` (6-slot `controllers` cap, client `close` abort, SSE `headersSent` gate on useful deltas, valid `finish` requirement rejecting raw EOF, HTTP error only before `headersSent`, `dispose()` aborting all controllers, lines 88-184)
  - [scripts/lib/openmaic-ui-source.mjs](../../../scripts/lib/openmaic-ui-source.mjs)
    - `app/api/generate/scene-outlines-stream/route.ts` overlay (`fullStream` error throw and retry `catch` resetting `parsedOutlines`, `languageDirective`, `courseTitle`, lines 129-144)
- **L02 (`LearningLibraryMigration`)**
  - [src/learning/library-migration.mjs](../../../src/learning/library-migration.mjs)
    - `migrateLearningLibrary` (resumable `copying`/`done` session markers, record prefix verification, sequential `expectedLastSeq`, completed `migrated` Set marker, lines 5-35) and `migrateLearningFolders` (recovery snapshot with `targetId`, partial/full delete anti-resurrection, user-moved membership preservation, lines 41-61)
  - [runtime/openquantum/openmaic-ui/bridge.tsx](../../../runtime/openquantum/openmaic-ui/bridge.tsx)
    - `importCourse` (`loadStageData`, `saveStageData(..., stageDeletionEpoch(course.id))`, lines 41-49) and `syncQuantumLibrary` (`navigator.locks` around `migrateBrowserLibrary` followed outside the lock by `request('library')` and `importedKey` loop, lines 50-77)
- **L03 + L04 + L07 + L11 (`LearningServiceAndBridge`)**
  - [src/learning/ui-service.mjs](../../../src/learning/ui-service.mjs)
    - `createLearningUiService` (`reapAppGroup`, `stopApp`, `closeServices`, read-only `status`, `dispose`, `open`, lines 83-238)
  - [src/learning/ui-worker.mjs](../../../src/learning/ui-worker.mjs)
    - supervisor `terminate`, `report`, `stop`, `app-started`/`app-stopped` IPC, exit SIGKILL escalation, and stdio close (lines 6-60)
  - [src/learning/database-service.mjs](../../../src/learning/database-service.mjs)
    - `createLearningDatabase` and idempotent `dispose()` awaiting worker `close` (lines 9-41)
  - [runtime/openquantum/web-learning/index.mjs](../../../runtime/openquantum/web-learning/index.mjs)
    - `createLearningHandler` (`open-ui`, `ui-status`, `dispatch`) and scope disposal (lines 14-63)
  - [runtime/openquantum/web-learning/client.jsx](../../../runtime/openquantum/web-learning/client.jsx)
    - `LearningApp` (`open-ui` abortable effect, `watchLearningUi` effect, 60s handshake timeout, verified peer theme handshake without iframe `onLoad`, library bridge `disposed` guard, explicit Retry button, lines 18-99)
  - [src/learning/ui-connection.mjs](../../../src/learning/ui-connection.mjs)
    - `watchLearningUi` (3 consecutive failures, ready reset, abort check before `onUnavailable`, lines 1-15)
  - [src/learning/ui-bridge.mjs](../../../src/learning/ui-bridge.mjs) & [src/learning/ui-theme.mjs](../../../src/learning/ui-theme.mjs)
    - `acceptsMessage` (lines 1-9) and `acceptsThemeRequest` (lines 27-33)
  - [scripts/lib/openmaic-ui-source.mjs](../../../scripts/lib/openmaic-ui-source.mjs)
    - `lib/workbench/use-workbench-session.ts` overlay (lines 100-118), `app/page.tsx` PPTX folder capture (lines 147-169), and `lib/import/use-import-pptx.ts` `saving` phase & `await onImported` (lines 184-191)
  - [runtime/openquantum/openmaic-ui/session-connection.tsx](../../../runtime/openquantum/openmaic-ui/session-connection.tsx)
    - `SessionConnectionNotice` read-only banner (lines 1-32)
  - [runtime/openquantum/openmaic-ui/pptx-classroom.ts](../../../runtime/openquantum/openmaic-ui/pptx-classroom.ts)
    - `embedPptxMedia`, `assertDurableMedia`, `savePptxClassroom` (lines 1-57)
- **G01 + G02 (`ProbeAndSiteLifecycle`)**
  - [scripts/probe-codex-host.mjs](../../../scripts/probe-codex-host.mjs)
    - `probeHostPlugin` (`pending` Map, `hostError` latch, `fail`, `call`, timeout cleanup, lines 8-52)
  - [scripts/verify-codex-plugin-host.mjs](../../../scripts/verify-codex-plugin-host.mjs)
    - `skills` (`pending` Map, response handler, `call` timeout and disconnect handling, lines 20-77)
  - [scripts/lib/desktop-settings-smoke.mjs](../../../scripts/lib/desktop-settings-smoke.mjs)
    - `verifyDesktopSettingsScrolling` (`pending` Map, `fail`, `command`, WebSocket close cleanup, lines 9-30, 89-94)
  - [site/main.mjs](../../../site/main.mjs)
    - copy feedback timer (lines 39-59), `moving` Set animation cleanup (lines 72-79), `IntersectionObserver` setup (lines 81-101), and `reduceMotion` `change` listener (lines 123-128)

## Properties Checked

### `LearningGenerationAndGateway` (L01 + L05)

1. **`ActiveCourseMutualExclusion`**: In-instance `active` Set prevents concurrent generation of the same course ID. (*Harm*: parallel model runs race on disk and double-spend user model quota.)
2. **`ExistingDocumentReusedWithoutModel`**: A course with a persisted `document` returns immediately without invoking `generate()` or `aiCall()`. (*Harm*: idempotent retries bill the user again and overwrite a completed classroom.)
3. **`FailedAttemptBlocksSameTurnRetry`**: A failed `generate_quantum_classroom` call blocks automatic same-turn retry for that course until a new turn starts. (*Harm*: a looping model turn burns repeated SDK budgets on a broken route.)
4. **`BridgeBudgetBounded`**: One `createHarnessAiCall` bridge never executes more than `BridgeBudget` (`15` in production) `llm.stream` calls. (*Harm*: runaway generation loops exhaust token limits.)
5. **`AbortNeverPublishesCourse`**: An aborted generation never persists `course.document`. (*Harm*: cancelled requests publish partial or stale classrooms.)
6. **`GatewayConcurrencyBounded`**: `createModelGateway` never admits more than `GatewayCap` (`6` in production) concurrent active controllers. (*Harm*: unbounded OpenMAIC fan-out starves Harness providers.)
7. **`HttpErrorOnlyBeforeHeadersSent`**: HTTP 400/502 error JSON is sent only before SSE `headersSent`; empty deltas and `usage` chunks do not flush headers early. (*Harm*: premature 200 SSE headers mask startup errors or crash `writeHead` after streaming starts.)
8. **`RawEofNeverSucceeds`**: A gateway stream never reports success without a valid `finish` (`stop`, `tool-calls`, `max-tokens`). (*Harm*: truncated TCP/SSE EOF is misreported as a complete classroom response.)
9. **`DisposeAbortsAllActiveStreams`**: `gateway.dispose()` synchronously aborts every active controller in `controllers`. (*Harm*: background model streams keep consuming tokens after OpenMAIC stops.)
10. **`OutlineRetryClearsFailedPrefix`**: On outline stream error, `parsedOutlines` / `languageDirective` / `courseTitle` are cleared before retry and a failed prefix is never finalized as `done`. (*Harm*: retried outlines concatenate or finalize truncated slides from an earlier failed stream.)

### `LearningLibraryMigration` (L02)

1. **`SessionPrefixDivergenceHaltsReplay`**: Diverged remote runtime records halt automatic `appendRecord` / `setSessionStatus`. (*Harm*: stale browser history corrupts newer server quiz attempts.)
2. **`NoDuplicateOrSkippedSeq`**: Resumed session appends maintain contiguous `expectedLastSeq` with no duplicates. (*Harm*: interrupted migrations duplicate quiz events.)
3. **`SessionDoneRequiresAllRecords`**: Session `"done"` marker is written only after every record and final session status persist. (*Harm*: premature `"done"` skips remaining records on resume.)
4. **`CompletedMigrationNeverResurrects`**: Once `migrated` records a course, deleting it on the server never causes a later migration run to re-save it. (*Harm*: deleted classrooms come back on reload.)
5. **`DeletedFolderNeverResurrected`**: A destination folder deleted after partial (`targetId` snapshot) or full (`done`) migration is never re-created. (*Harm*: deleted folders reappear on reload.)
6. **`UserFolderMovePreserved`**: Resumed folder migration never overwrites a course the user moved to another folder. (*Harm*: interrupted migration undoes the user's organization.)
7. **`StageDeletionEpochGuardsInFlightSave`**: `saveStageData` never commits across a concurrent `stageDeletionEpoch` increment. (*Harm*: in-flight import writes over a concurrent deletion.)
8. **`DeletedCourseNeverResurrected`**: A course deleted by the user after Harness import is never re-created by a stale concurrent `syncQuantumLibrary()` tab. (*Harm*: deleted classrooms silently reappear when two embedded tabs overlap.)

### `LearningServiceAndBridge` (L03 + L04 + L07 + L11)

1. **`StatusIsReadOnly`** (L03): `service.status()` is strictly read-only and never stops, restarts, or spawns processes. (*Harm*: health polling triggers surprise process churn.)
2. **`ReopenAwaitsOldInstanceExit`** (L03): Explicit `open()` on an unhealthy instance waits for old DB/gateway/worker `"close"` before spawning a replacement. (*Harm*: overlapping Next/Postgres instances collide on port 3037 or the data directory.)
3. **`DisposeDrainsAllResources`** (L03): `dispose()` resolves only after DB, gateway, supervisor worker, and Next app group have all closed/reaped. (*Harm*: shutdown leaks orphaned Next or Postgres processes.)
4. **`DisposePreventsAsyncResurrection`** (L03): After `dispose()` sets `stopped = true`, an in-flight `open()` never publishes `descriptor` or resolves successfully. (*Harm*: `open-ui` returns HTTP 200 with a dead URL after the service has already disposed its database, gateway, and worker.)
5. **`LoadedRequiresVerifiedHandshake`** (L04): Iframe DOM `onload` or untrusted `postMessage` never sets `loaded = true`; only verified peer theme `"ready"` from `frame.contentWindow` at `service.origin` does. (*Harm*: an error page or foreign frame dismisses the loading guard.)
6. **`HealthMonitorNeverRestartsService`** (L04): `watchLearningUi` only performs read-only `ui-status` checks and reports unavailable after 3 consecutive failures without calling `open-ui`. (*Harm*: background polling implicitly restarts the server and disrupts active work.)
7. **`StaleEffectLosesPublishRight`** (L04): Aborted `open-ui`, aborted `watchLearningUi`, and disposed library bridge effects never publish state or post replies. (*Harm*: stale responses from an earlier retry clobber the active classroom frame.)
8. **`TransportFailureNeverFabricatesRunnerFailed`** (L07): Metadata or SSE transport failures only set `openquantum:session-connection:*` error state and never mutate runner `status` to `"failed"`. (*Harm*: temporary disconnect looks like a failed server build.)
9. **`TerminatedRunnerIgnoresStreamClose`** (L07): Once runner `status` is `succeeded`, `failed`, or `cancelled`, SSE `onerror(CLOSED)` does not raise a disconnect banner. (*Harm*: completed sessions show spurious connection errors.)
10. **`PermanentMetadataErrorClosesSse`** (L07): Permanent metadata failures (`401`/`403`/`404`) close `EventSource` and clear `replayWatchdog`, while stale (`!isCurrent`) or already `connected` sessions ignore late metadata errors. (*Harm*: unauthorized sessions spin forever reconnecting, or late responses corrupt a newly opened conversation.)
11. **`PptxImportUsesCapturedFolder`** (L11): PPTX import files the saved classroom into the folder captured at picker-open time (`pptxImportFolderRef`), not a folder switched to mid-import. (*Harm*: navigating during parsing/saving files the imported deck in the wrong folder.)
12. **`PptxSuccessAwaitsOnImported`** (L11): `toast.success` is emitted only after `await onImported` (`savePptxClassroom` + `handleImportSuccess`) resolves, and post-parse save errors are reported as `savePptx` rather than `invalidPptx` or success. (*Harm*: failed storage writes falsely report an imported course.)

### `ProbeAndSiteLifecycle` (G01 + G02)

1. **`ResponseClearsPendingAndTimer`** (G01): Matched responses and RPC errors clear both the `pending` Map entry and timeout timer. (*Harm*: lingering timers keep Node probe scripts alive.)
2. **`TimeoutClearsPendingAndTimer`** (G01): Request timeouts clear both the timeout timer and `pending` Map entry. (*Harm*: stale entries leak in `pending` after timeout.)
3. **`HostDisconnectRejectsPending`** (G01): Child exit/error or WebSocket close immediately rejects every already in-flight pending request and clears its timer. (*Harm*: crashed test hosts stall CI probes until 20-60s timeouts expire.)
4. **`PostDisconnectCallRejectsImmediately`** (G01): Calls issued after host disconnect reject immediately instead of inserting a hanging entry into `pending`. (*Harm*: follow-up probe commands hang for 15-60s on a dead stdio pipe or closed Node 24 WebSocket.)
5. **`AnimationSetDrainsAfterFinishOrCancel`** (G02): Every finished or cancelled animation is removed from `moving` Set. (*Harm*: `moving` retains completed `Animation` objects indefinitely.)
6. **`NoAnimationStartedWhileReducedMotion`** (G02): `move()` never starts an animation while `prefers-reduced-motion: reduce` matches. (*Harm*: motion plays despite OS accessibility preference.)
7. **`ReduceMotionCancelsActiveAnimations`** (G02): Toggling `prefers-reduced-motion` to `true` cancels every running animation in `moving`. (*Harm*: infinite hero motion continues after enabling reduced motion.)
8. **`CopyFeedbackNotTruncatedByStaleTimer`** (G02): Clicking a `[data-copy]` button again within 2400ms does not let the earlier click's timer prematurely clear the active feedback state. (*Harm*: second click's "Copied" feedback flashes and disappears early.)
9. **`ReduceMotionDisconnectsObserver`** (G02): Toggling `prefers-reduced-motion` to `true` disconnects the `IntersectionObserver` (while intentionally not rebuilding it on `true -> false` if initially loaded with `reduceMotion = true`). (*Harm*: observer keeps firing on scroll and unobserving targets during reduced motion; also drifts from `STATE_LIFECYCLES.md` G02.)

## Baseline Result at Sync Commit `33949d26`

- **`LearningGenerationAndGateway` (L01 + L05)**: **all 12 checks pass (`exit 0`)** across **2,901 distinct reachable states** (8,502 generated, depth 14, ~0s; `/statechart` exit 0, exceeds 500-state chart budget so prints full passing rule summary).
- **`LearningLibraryMigration` (L02)**: **1 real bug exposed (`exit 1`)** across **104 distinct reachable states** (195 generated, depth 11, ~0s; `/statechart` draws 52 states and 86 arrows). All 8 other invariants + `NoDeadlock` pass; **`DeletedCourseNeverResurrected` fails** (9-step trace):
  - **Code**: `runtime/openquantum/openmaic-ui/bridge.tsx:68-76` runs the Harness course import loop (`request('library')` -> `localStorage.getItem(importedKey)` -> `await importCourse(course)` -> `localStorage.setItem(importedKey)`) **outside** `navigator.locks.request('openquantum-library-migration', migrateBrowserLibrary)`, while `let syncing` (L50) is per-tab.
  - **Trace (reproduced on real `bridge.tsx` with esbuild + Node 24)**: Tab 1 and Tab 2 both finish `navigator.locks`, fetch `[c1]`, and read `importedKey = []` -> Tab 1 imports `c1` and writes `importedKey = ["c1"]` -> User deletes `c1` (bumping `stageDeletionEpoch('c1')`) -> Tab 2 checks its stale in-memory `imported` Set (`false`), sees `loadStageData('c1') === null` (L43), reads current `stageDeletionEpoch('c1')` (L46, after deletion), and calls `saveStageData(...)` -> **resurrects deleted course `c1`**!
  - **Harm**: A user-deleted classroom silently reappears when two embedded tabs overlap on startup sync.
- **`LearningServiceAndBridge` (L03 + L04 + L07 + L11)**: **1 real bug exposed (`exit 1`)** across **606 distinct reachable states** (2,041 generated, depth 22, ~0s; `/statechart` draws 8-state, 7-arrow bug path). All 12 other invariants + `NoDeadlock` pass; **`DisposePreventsAsyncResurrection` fails** (7-step trace):
  - **Code**: `src/learning/ui-service.mjs:229-231` has no `if (stopped)` check after `await waitForLearningUi(...)` (unlike L161, L169, L171).
  - **Trace (reproduced on real `createLearningUiService` with esbuild + Node 24)**: `open()` reaches `await waitForLearningUi(...)` (L229) -> readiness resolves and queues L230 -> `dispose()` runs synchronously (`stopped = true`, aborts `startup`, sends `SIGTERM` to worker, disposes both `database` and `gateway`) -> L230 resumes without checking `if (stopped)` -> sets `descriptor` and resolves `open()` with `{ url: "http://localhost:3037/" }` on an already-disposed service! (Note: L162-167 also awaits `verifyUiInstallation` / `mkdir` / `prepareLearningData` before `createLearningDatabase` without re-checking `if (stopped)`, causing a wasted Postgres start that L169 then disposes.)
  - **Harm**: `open-ui` returns HTTP 200 with a dead service URL while shutdown has already torn down the database, gateway, and worker.
- **`ProbeAndSiteLifecycle` (G01 + G02)**: **5 real findings exposed (`exit 1`)** across **794 distinct reachable states** (2,584 generated, depth 11, ~0s; `/statechart` draws 11-state, 9-arrow bug paths). `scripts/probe-codex-host.mjs` passes all 4 G01 invariants, and `ResponseClearsPendingAndTimer`, `AnimationSetDrainsAfterFinishOrCancel`, `NoAnimationStartedWhileReducedMotion`, `ReduceMotionCancelsActiveAnimations`, and `NoDeadlock` all pass. Failing invariants:
  - **`HostDisconnectRejectsPending` (2-step trace)** — `scripts/verify-codex-plugin-host.mjs:20-34`: no `child.on("exit")` / `child.on("error")` / `child.stdin.on("error")` handler rejects `pending` on child crash, hanging active calls until 20-60s timeout.
  - **`TimeoutClearsPendingAndTimer` (2-step trace)** — `scripts/verify-codex-plugin-host.mjs:32`: timeout callback `setTimeout(() => reject(...), timeoutMs)` omits `pending.delete(id)`, leaking timed-out entries in `pending`.
  - **`PostDisconnectCallRejectsImmediately` (2-step trace)** — `scripts/lib/desktop-settings-smoke.mjs:19-28` (and `scripts/verify-codex-plugin-host.mjs:30-34`): `fail()` clears currently pending entries on WebSocket `error`/`close` without latching a `disconnected` flag; calling `command()` afterward invokes `socket.send()` on a `CLOSED` Node 24 WebSocket (which does NOT throw), inserting a hanging entry into `pending` for 15s.
  - **`CopyFeedbackNotTruncatedByStaleTimer` (3-step trace)** — `site/main.mjs:57`: `setTimeout(...)` handle is discarded without `clearTimeout`, so a second click within 2400ms has its feedback cleared early when click 1's timer fires.
  - **`ReduceMotionDisconnectsObserver` (1-step trace)** — `site/main.mjs:81-101, 123-128`: `const observer` is block-scoped inside `if (!reduceMotion.matches)` and is never disconnected in `reduceMotion`'s `change` listener (contrary to `STATE_LIFECYCLES.md` G02's description; `move()` still prevents animations while `reduceMotion.matches === true`, and `true -> false` non-rebuild when initially `true` is intentionally preserved).

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the four models (`LearningGenerationAndGateway`, `LearningLibraryMigration`, `LearningServiceAndBridge`, `ProbeAndSiteLifecycle`) under `verification/learning-and-probes/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/learning-and-probes/check.mjs --model gateway
   node verification/learning-and-probes/check.mjs --model migration
   node verification/learning-and-probes/check.mjs --model service
   node verification/learning-and-probes/check.mjs --model probes
   node verification/learning-and-probes/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/learning-and-probes/check.mjs --model service --invariant DisposePreventsAsyncResurrection
   ```
3. **Companion real-code tests**:
   ```sh
   node --test tests/quantum-learning.test.mjs tests/learning-model-gateway.test.mjs tests/learning-openmaic-model.test.mjs tests/learning-library-migration.test.mjs tests/learning-ui-service-lifecycle.test.mjs tests/learning-ui-supervision.test.mjs tests/learning-ui-bridge.test.mjs tests/learning-ui-runtime.test.mjs tests/learning-pptx-import.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Model each synchronous block between `await` points and each event listener / `navigator.locks` boundary as its own indivisible action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on the real JS/TS module in a scratch script before treating a failure as a product bug. Never weaken an invariant to hide a real code defect.
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy (such as relaxing `gwActiveSlots >= GatewayCap` in `LearningGenerationAndGateway`, skipping `saved?.targetId` in `LearningLibraryMigration`, substituting `pptxCurrentFolder` in `LearningServiceAndBridge`, or dropping `if (rmMatches)` in `ProbeAndSiteLifecycle`) and confirm TLC exits `1`, then clean up the scratch copy.
5. **Advance the sync commit only after verification describes the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `LearningGenerationAndGateway`: 2 concurrent L01 callers on 1 course across 2 turns with scaled `BridgeBudget = 2` (production `15`); 3 concurrent L05 requests (`r1` = outline consumer with `MaxOutlineAttempts = 2`, production `3`; `r2` streamed, `r3` non-streamed) competing for scaled `GatewayCap = 2` (production `6`) (2,901 states).
  - `LearningLibraryMigration`: 1 document + 1 session with 2 records (`MaxRuns = 2`); 1 folder + 1 stage (`MaxRuns = 2`); 2 concurrent browser tabs sharing `localStorage[importedKey]` and remote DB for 1 Harness course (104 states).
  - `LearningServiceAndBridge`: up to 2 L03 service instances (initial open + 1 reopen) with concurrent `status()` and `dispose()`; 2 L04 attempts (initial + Retry) with 3-strike monitor and bridge effect; 1 L07 Pro session; 1 L11 PPTX import across 2 folders (606 states).
  - `ProbeAndSiteLifecycle`: 2 request IDs across all 3 G01 probes; 2 copy clicks, 2 animations, 1 `IntersectionObserver`, and `MaxRmFlips = 2` in G02 (794 states).
- **Assumptions**:
  - `navigator.locks` provides cross-tab mutual exclusion for `migrateBrowserLibrary` (`bridge.tsx:68`).
  - L01 `failedAttempts` (`WeakMap<agent, string>`) tracks only the most recent failed attempt per agent (as documented in `STATE_LIFECYCLES.md` L01, not a per-turn set across multiple distinct courses).
  - G02 `reduceMotion: true -> false` does not rebuild `IntersectionObserver` when the page initially loaded with `reduceMotion = true` (explicitly documented as intentional in `STATE_LIFECYCLES.md` G02).
- **Not covered by these models**:
  - `src/learning/generation.mjs` JSON schema/KaTeX sanitization, `prepareLearningData` symlink/directory conflicts (protocol F05), or Windows `taskkill` timeout behavior beyond POSIX process-group reaping.
  - Multi-course `localStorage.setItem(importedKey, ...)` clobbering across tabs in `bridge.tsx:75` (though caused by the same missing cross-tab lock already exposed by `DeletedCourseNeverResurrected`).
  - `site/main.mjs` mobile menu `Escape`/link toggles, benchmark case switching, or pointer parallax math.
