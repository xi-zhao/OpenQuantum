---
name: verify-settings-ui-and-projection
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for Settings page
  preparation progress polling (B02: runtime/chatgpt/ui/preparation-poller.mjs
  and app.mjs), credential field cards and standalone window forms (B06:
  runtime/chatgpt/ui/credential-cards.mjs and src/settings/codex/credential-ui.mjs),
  and serialized project settings -> Desktop preset projection plus legacy
  web-capabilities async panel loading (B07+B08:
  src/settings/server/project-settings.mjs, desktop-preset.mjs,
  scripts/lib/managed-home-files.mjs, and
  runtime/openquantum/web-capabilities/client.js). Use before merging any change
  to preparation polling, credential forms, project settings projection, or
  web-capabilities panel async state.
---

# Verify Settings UI Polling, Credential Forms, and Project Settings Projection (TLA+ / TLC)

This skill bundles three focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **B02**, **B06**, and **B07 + B08** across OpenQuantum's settings page polling loop, inline and standalone credential submission forms, two-phase project settings to Desktop preset projection, and legacy web-capabilities panel async load revocation.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `33949d264ad35eed83dc4aa8ce2999a71a91add7`
- **Model 1 (`PreparationPoller`, B02)**: [PreparationPoller.tla](../../../verification/settings-ui-and-projection/PreparationPoller.tla), [PreparationPoller.cfg](../../../verification/settings-ui-and-projection/PreparationPoller.cfg), [PreparationPoller.view.mjs](../../../verification/settings-ui-and-projection/PreparationPoller.view.mjs)
- **Model 2 (`CredentialForms`, B06)**: [CredentialForms.tla](../../../verification/settings-ui-and-projection/CredentialForms.tla), [CredentialForms.cfg](../../../verification/settings-ui-and-projection/CredentialForms.cfg), [CredentialForms.view.mjs](../../../verification/settings-ui-and-projection/CredentialForms.view.mjs)
- **Model 3 (`ProjectSettingsProjection`, B07 + B08)**: [ProjectSettingsProjection.tla](../../../verification/settings-ui-and-projection/ProjectSettingsProjection.tla), [ProjectSettingsProjection.cfg](../../../verification/settings-ui-and-projection/ProjectSettingsProjection.cfg), [ProjectSettingsProjection.view.mjs](../../../verification/settings-ui-and-projection/ProjectSettingsProjection.view.mjs)
- **Runner**: [check.mjs](../../../verification/settings-ui-and-projection/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 33949d264ad35eed83dc4aa8ce2999a71a91add7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- [runtime/chatgpt/ui/preparation-poller.mjs](../../../runtime/chatgpt/ui/preparation-poller.mjs)
  - `PreparationPoller` (`#timer`, `#reading`, `#needed`, `#suspended`, `update`, `setSuspended`, `#schedule`, `#poll`, lines 4-42)
- [runtime/chatgpt/ui/app.mjs](../../../runtime/chatgpt/ui/app.mjs)
  - `preparationPoller` construction (`canPoll`, `refresh`, `onError`), initial `setSuspended(document.hidden)`, `pagehide` / `pageshow` / `visibilitychange` listeners (lines 29-37), `updateSnapshot` calling `preparationPoller.update(snapshot)` before `!result.confirmed` throw (lines 88-104), `run` `busy` guard (lines 105-136), `credentialOptions.refresh` (lines 437-443), and `app.ontoolresult` host notifications (lines 1101-1107)
- [runtime/chatgpt/ui/credential-cards.mjs](../../../runtime/chatgpt/ui/credential-cards.mjs)
  - Module stores `drafts`, `pending`, `failures`, `clearCredentialDrafts`, `window.addEventListener("pagehide", clearCredentialDrafts)` (lines 8-15), `renderField` -> `write(operation)` (`pending` guard, non-empty `set` check, `confirmRemoval` two-step gate + Cancel, `prepare` -> `sealCredentialField` -> pre-commit clear -> `commit` -> no-retry `catch` -> `finally` clear + read-only `refresh`, lines 92-135, 145-162)
- [src/settings/codex/credential-ui.mjs](../../../src/settings/codex/credential-ui.mjs)
  - `credentialPage` (`ready`, `submitting`, `send(action)` lockout and `finally` input clearing, `#remove` `confirm()` gate, `/credential-info` initialization, lines 18-78)
- [src/settings/server/project-settings.mjs](../../../src/settings/server/project-settings.mjs)
  - `ProjectSettingsConflictError` (lines 44-49), `updateSkillSettings` / `removeSkillSettings` / `updateMcpSettings` / `registerMcpSettings` / `removeMcpSettings` revision CAS (lines 468-727), `assertMcpEnableAllowed` (lines 729-760), and `executeProjectSettingsCommand` serialized two-phase `withFileLock` -> `desktopPresetProjection` -> `mutate` -> `synchronize` (lines 762-797)
- [src/settings/server/desktop-preset.mjs](../../../src/settings/server/desktop-preset.mjs)
  - `DesktopPresetConflictError(projectSaved)` (lines 7-15) and `desktopPresetProjection` Phase 1 digest check (`[state.files[relative], state.defaults?.[relative]]`) and Phase 2 closure calling `writeManagedHomeFiles` (lines 18-35)
- [scripts/lib/managed-home-files.mjs](../../../scripts/lib/managed-home-files.mjs)
  - `writeManagedHomeFiles` ownership digest check (`[previous.files[relative], legacyFiles[relative]]`), conflict preservation, `.openquantum-defaults` staging, and `.openquantum-home.json` update (lines 17-69, called by `desktop-preset.mjs:30`)
- [runtime/openquantum/web-capabilities/index.mjs](../../../runtime/openquantum/web-capabilities/index.mjs)
  - `createCapabilitySettingsHandler` mapping `DesktopPresetConflictError` to HTTP `409` `{ code: "DESKTOP_PRESET_CONFLICT", projectSaved }` (lines 134-154)
- [runtime/openquantum/web-capabilities/client.js](../../../runtime/openquantum/web-capabilities/client.js)
  - `projectRequest` setting `error.projectSaved` (lines 51-65), `loadCredentials` (lines 265-272), `reload` (lines 274-278), initial snapshot `useEffect` with `let current = true` and dependency array `[loadCredentials, snapshot, tab]` (lines 280-292), and `runProject` partial-save reload vs error handling (lines 308-326)

## Properties Checked

### `PreparationPoller` (B02)

1. **`SingleInFlightRead`**: At most one poll read (`refresh()`) is in flight at any time, and no polling timer is armed while `#reading = true`. (*Harm*: slow host reads overlap and hammer the settings RPC or race UI renders.)
2. **`SingleTimer`**: At most one `1500ms` timer exists at any time. (*Harm*: repeated snapshots or visibility transitions leak duplicate `setTimeout` chains.)
3. **`NeededSnapshotDrivesPolling`**: Any fresh snapshot with a `preparing` or `cancelling` environment—including from `app.ontoolresult` host notifications, credential refreshes, or unconfirmed saves—arms polling whenever the page is visible and idle; an idle/completed snapshot disarms polling. (*Harm*: an Agent-started SDK install never updates in the Settings UI, or polling continues forever after completion.)
4. **`BlockedStateSuppressesPollRead`**: While the user is editing an input, `run()` is `busy`, or `settingsSession.pending` is unresolved, `#poll()` never starts `refresh()` and instead re-arms the single timer so polling resumes once unblocked. (*Harm*: background polling clobbers active edits or conflicts with pending save recovery.)
5. **`HidePausesWithoutCancellingRequest`**: Hiding the page clears the polling timer without cancelling an in-flight shared `settingsSession` read. (*Harm*: switching tabs aborts a shared settings request needed by the session queue.)
6. **`LateResponseAfterHideNeverRestarts`**: When an in-flight read completes or rejects after the page is hidden, it never restarts the polling timer and never fires `onError()`. (*Harm*: background/hidden tabs keep polling indefinitely or surface stale error banners.)
7. **`DisposeStopsCleanly`**: Terminal `pagehide` / dispose keeps `#suspended = true`, clears the timer, and starts no further reads. (*Harm*: unmounted or closed settings views leak timers and RPC traffic.)

### `CredentialForms` (B06)

1. **`SecretDraftClearedOnCompletion`**: Secret inputs and the `drafts` Map are always cleared on submit completion—whether the submission succeeded, failed validation/auth, failed during `prepare`/`seal`, or ended in an unknown network/5xx error. (*Harm*: plaintext API keys remain in JS memory or DOM inputs after submission.)
2. **`SecretDraftClearedOnPageHide`**: Firing `pagehide` clears the inline credential `drafts` Map immediately. (*Harm*: unsent secret drafts survive page navigation or BFCache retention.)
3. **`NeverAutoRetriesWrite`**: Neither inline cards nor the standalone window ever automatically retries `credential.field.commit` or `POST /credential` on network or 5xx failure (inline cards only run read-only `refresh()` in `finally`). (*Harm*: auto-retrying after an ambiguous network drop replays credential mutations.)
4. **`RemovalRequiresConfirmation`**: Neither inline cards (`confirmRemoval` two-step toggle) nor the standalone window (`confirm()` dialog) initiates a `remove` write without explicit prior user confirmation. (*Harm*: a single misclick deletes saved OS keychain credentials.)
5. **`WindowSingleSubmissionLockout`**: In `credential-ui.mjs`, `ready` and `submitting` enforce single-submission lockout so at most one `/credential` POST can ever execute in a window's lifetime, regardless of whether the outcome is success, HTTP error, or network error. (*Harm*: retrying inside an invalidated single-use window confuses users or races expired permits.)
6. **`NoConcurrentCardWrite`**: `pending.has(field.name)` prevents overlapping writes on the same inline credential field. (*Harm*: double-clicking Save launches concurrent prepare/commit flows for the same secret.)

### `ProjectSettingsProjection` (B07 + B08)

1. **`SerializedRevisionCas`** (*holds*): Under `withFileLock(AGENT_CONFIG)`, two concurrent writers reading the same `revision` never both commit; the second fails with `ProjectSettingsConflictError` without modifying project config. (*Harm*: concurrent MCP or Skill saves silently overwrite each other.)
2. **`EarlyConflictLeavesProjectUnsaved`** (*holds*): When Phase 1 (`desktopPresetProjection`) detects a pre-existing Desktop preset mismatch, it throws `DesktopPresetConflictError(projectSaved = false)` before `mutate()`, leaving `projectRev` untouched. (*Harm*: project settings diverge from Desktop even when conflict was detectable up front.)
3. **`LateConflictReportsProjectSaved`** (*holds*): When `mutate()` has already saved project settings and Phase 2 (`synchronize()`) hits a Desktop conflict, `DesktopPresetConflictError` always sets `projectSaved = true`, preserves the user's manual Desktop file, stages the candidate in `.openquantum-defaults`, and causes `client.js` to `reload()` the saved project snapshot with an error banner (no success notice). (*Harm*: reporting a partial save as total failure hides that project config changed on disk, or overwrites the user's manual Desktop edits.)
4. **`ReconciledDefaultsCommitWithoutFalseConflict`** (*FAILS — real bug #1*): After a user reconciles a prior late conflict by copying the staged `.openquantum-defaults` file into Desktop's managed preset (`homeDigest = state.defaults[relative]`), a subsequent save accepted by Phase 1 with zero concurrent Desktop edits must not fail Phase 2 with a spurious `DesktopPresetConflictError(projectSaved = true)`. (*Harm*: the documented recovery workflow traps the user in false partial-save conflicts and corrupts `state.defaults` alignment.)
5. **`RevokedEffectNeverPublishesSnapshot`** (*holds*): Once an initial snapshot `useEffect` in `client.js` has its `current` flag revoked by tab switch or unmount before `projectRequest({ action: "snapshot" })` settles, it never calls `setSnapshot()` or `setError()`. (*Harm*: stale responses overwrite newer tab state.)
6. **`RevokedEffectNeverPublishesCredentials`** (*FAILS — real bug #2A*): Once the initial-load effect is unmounted or superseded by a fresh `reload()`, its in-flight `loadCredentials(next)` must not call `setCredentials()` with stale data. (*Harm*: stale credential metadata publishes after unmount or overwrites freshly saved credentials.)
7. **`MountedCredsErrorNotSwallowed`** (*FAILS — real bug #2B*): While `CapabilitySettingsSection` remains mounted, a `credentialOperations.describe(refs)` failure during initial load must surface via `setError()` rather than being silently swallowed by `[snapshot]` dependency cleanup. (*Harm*: keychain read failures disappear silently while the UI renders every required credential as unconfigured.)

## Baseline Result at Sync Commit `33949d26`

- **`PreparationPoller` (B02)**: **all 9 checks pass (`exit 0`)** across **336 distinct reachable states** (5,362 generated, depth 11, ~0s; `/statechart` draws a 9-state, 30-arrow chart).
- **`CredentialForms` (B06)**: **all 8 checks pass (`exit 0`)** across **169 distinct reachable states** (512 generated, depth 14, ~0s; `/statechart` draws a 19-state, 33-arrow chart).
- **`ProjectSettingsProjection` (B07 + B08)**: **6 rules hold, 3 real-code bugs exposed (`exit 1`)** across **363 distinct reachable states** (1,058 generated, depth 11, ~0s; `/statechart` draws a 56-state, 167-arrow chart):
  - **Passing rules (verified individually via `--invariant`, all `exit 0`)**: `TypeOK`, `SerializedRevisionCas`, `EarlyConflictLeavesProjectUnsaved`, `LateConflictReportsProjectSaved`, `RevokedEffectNeverPublishesSnapshot`, `NoDeadlock`.
  - **Real Bug #1 (`ReconciledDefaultsCommitWithoutFalseConflict`, 9-step trace, reproduced live on real Node.js modules)**:
    - *Code lines*: `src/settings/server/desktop-preset.mjs:27` vs `scripts/lib/managed-home-files.mjs:36` (called via `desktop-preset.mjs:30` inside `src/settings/server/project-settings.mjs:790-795`).
    - *Cause*: Phase 1 (`desktop-preset.mjs:27`) accepts `sha256(current)` matching `[state.files[relative], state.defaults?.[relative]]`. However, Phase 2 (`writeManagedHomeFiles` at `managed-home-files.mjs:36`) only checks `[previous.files[relative], legacyFiles[relative]]`, omitting `previous.defaults?.[relative]`.
    - *Replayed trace*: After a late conflict (`projectSaved = true`, project at `v1`, `state.files = v0`, `state.defaults = v1`), the user follows the conflict message and copies `.openquantum-defaults/<hash(v1)>` into Desktop's `agent.cordis.yml` (`home = v1`). On the next MCP command (`v1 -> v2`) with zero concurrent edits, Phase 1 passes (`v1 === state.defaults`), `mutate()` saves `v2` to project config, and Phase 2 spuriously preserves `v1` and throws `DesktopPresetConflictError(projectSaved = true)` while advancing `state.defaults` to `v2` (so `home = v1` now matches neither `state.files = v0` nor `state.defaults = v2`, causing subsequent saves to fail Phase 1 as well).
  - **Real Bug #2A (`RevokedEffectNeverPublishesCredentials`, 4-step trace, reproduced live on `client.js`)**:
    - *Code lines*: `runtime/openquantum/web-capabilities/client.js:265-272, 284-287`.
    - *Cause*: After `if (!current) return;` guards `setSnapshot(next)` (L285-286), `await loadCredentials(next)` (L287) awaits `credentialOperations.describe(refs)` and unconditionally calls `setCredentials(...)` (L271) without checking `current` or component mount/generation state.
    - *Replayed trace*: Switch to `"mcp"` -> `projectRequest({ action: "snapshot" })` resolves -> `setSnapshot(next)` runs and `describe(refs)` is awaited -> component unmounts (or a newer `reload()` publishes fresh credentials) -> `describe(refs)` resolves and calls `setCredentials(...)` after unmount / overwriting newer state.
  - **Real Bug #2B (`MountedCredsErrorNotSwallowed`, 4-step trace, reproduced live on `client.js`)**:
    - *Code lines*: `runtime/openquantum/web-capabilities/client.js:280-292`.
    - *Cause*: `snapshot` is in the initial-load `useEffect` dependency array `[loadCredentials, snapshot, tab]` (L292). Calling `setSnapshot(next)` (L286) triggers a React re-render (`null -> next`), which runs the effect cleanup `() => { current = false; }` (L291) while `await loadCredentials(next)` (L287) is still awaiting `credentialOperations.describe(refs)`.
    - *Replayed trace*: Switch to `"mcp"` -> `projectRequest` resolves -> `setSnapshot(next)` commits and React runs `[snapshot]` cleanup (`current = false`) -> `describe(refs)` rejects -> `.catch` checks `if (current) setError(...)` (L289), which is now `false`, silently swallowing the error while `snapshot` remains non-null (preventing effect retry) and `credentials` stays `{}`.
  - *Additional non-modeled UI observation (`src/settings/codex/credential-ui.mjs:37-41` vs `L75`)*: When a standalone credential window opens for an enabled custom connection (`data.canRemove === false`, `#remove` disabled at L75), submitting an empty form executes `form.querySelectorAll("button").forEach(button => button.disabled = false)` (L39), re-enabling `#remove` on the client; server-side lock validation (`credential-window.mjs:63`) still rejects removal with HTTP `409` and `confirm()` still gates the button.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the three models (`PreparationPoller`, `CredentialForms`, `ProjectSettingsProjection`) under `verification/settings-ui-and-projection/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/settings-ui-and-projection/check.mjs --model poller
   node verification/settings-ui-and-projection/check.mjs --model forms
   node verification/settings-ui-and-projection/check.mjs --model projection
   node verification/settings-ui-and-projection/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/settings-ui-and-projection/check.mjs --model projection --invariant SerializedRevisionCas
   node verification/settings-ui-and-projection/check.mjs --model projection --invariant ReconciledDefaultsCommitWithoutFalseConflict
   ```
3. **Companion real-code tests**:
   ```sh
   node scripts/build-chatgpt.mjs && node --test tests/settings-preparation-polling.test.mjs tests/codex-settings-recovery.test.mjs tests/codex-plugin-credential-channel.test.mjs tests/codex-plugin-credential-bridge.test.mjs tests/project-settings.test.mjs tests/project-settings-concurrency.test.mjs tests/desktop-home.test.mjs tests/harness-web-capabilities.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Model each synchronous block between `await` points, each `withLock` / `withFileLock` critical section, and each React effect cleanup or DOM event callback as its own indivisible action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on the real JS modules (`PreparationPoller`, `credential-cards.mjs` / `credential-ui.mjs`, `executeProjectSettingsCommand` / `desktopPresetProjection` / `writeManagedHomeFiles`, or `CapabilitySettingsSection`) in a scratch script before treating a failure as a product bug.
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy (such as dropping `~s` or `~CanPoll` in `PreparationPoller`, omitting `drafts.clear()` on `pagehide` or `ready = false` on window error in `CredentialForms`, or removing revision CAS / `projectSaved = true` / `if (!current) return;` in `ProjectSettingsProjection`) and verify TLC catches it (`exit 1`), then clean up the scratch copy.
5. **Advance the sync commit only after verification describes the new code.** Once the three `ProjectSettingsProjection` bugs above are fixed in product code, update the affected actions in `ProjectSettingsProjection.tla` to match the fixed code and confirm `check.mjs --model all` passes (`exit 0`). For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `PreparationPoller`: 1 poller instance, 3 independent UI blockers (`busy`, `sessionPending`, `editing`), 4 snapshot sources (`button`, `credential`, `host_notification`, `unconfirmed_save`), `MaxPolls = 2`, reversible visibility changes and terminal `pagehide` / dispose (336 states).
  - `CredentialForms`: 2 surfaces (`card`, `window`) chosen at `Init`, `MaxWrites = 2` sequential inline writes, all prepare/seal/commit/POST error classes, `pagehide`, and confirmation/lockout attempts (169 states).
  - `ProjectSettingsProjection`: 2 modes (`save_projection`, `async_load`) chosen at `Init`; 2 concurrent writers (`w1`, `w2`), `projectRev \in 0..2`, 1 manual Desktop edit + defaults reconciliation, and up to 2 `useEffect` load generations with tab switch, unmount, passive `[snapshot]` cleanup, and explicit `reload()` (363 states).
- **Assumptions**:
  - `withFileLock` (`@deepseek-ai/dsh-atomic-write`) provides cross-process mutual exclusion on `agent.cordis.yml` (file-locking protocols are verified separately in [verify-file-locks](../verify-file-locks/SKILL.md)).
  - `SettingsSession` serialized queue and lost-reply recovery (`B01`) and single-use credential permits (`B05`) are verified separately in [verify-settings-credentials](../verify-settings-credentials/SKILL.md).
  - Real `setTimeout(1500)` wall-clock timing, RSA-OAEP-256 / A256GCM JWE encryption (`sealCredentialField`), and YAML frontmatter/schema validation are verified by unit tests rather than symbolically.
- **Not covered by these models**:
  - `app.mjs` non-polling UI state (tab/filter/scroll/focus restoration, `doctorSnapshot` polling, `connectionDrafts` isolation, `pendingEnvironmentNotice` completion toast).
  - `web-capabilities/client.js` `refreshReadiness` and `MessageChannelSettingsSection` (`reload`/`setup`) effects (which also lack `current` revocation guards on unmount/overlap), `createMcp` draft clearing on failed `mcp.register`, and `project-settings.mjs` `skill.update` / `skill.remove` (which do not invoke `desktopPresetProjection`).
  - Browser BFCache DOM `<input>` restoration after `pagehide` on `credential-cards.mjs` (where `clearCredentialDrafts` clears the JS `drafts` Map, while unsubmitted DOM `<input>` nodes rely on re-render or teardown).
