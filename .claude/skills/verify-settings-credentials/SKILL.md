---
name: verify-settings-credentials
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for Settings save
  recovery (B01: runtime/chatgpt/ui/settings-recovery.mjs), custom MCP
  connection lifecycle and bounded calls (B03+B04:
  src/settings/codex/application.mjs and connections.mjs), and single-use
  credential permits across channel, bridge, and window (B05:
  src/settings/codex/credential-*.mjs). Use before merging any change to
  settings save recovery, custom connections, or credential submission.
---

# Verify Settings Recovery, Custom MCP Connections, and Credential Permits (TLA+ / TLC)

This skill bundles three focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **B01**, **B03 + B04**, and **B05** across OpenQuantum's shared Codex/Desktop settings recovery queue, custom MCP connection manager, and single-use credential submission transports.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `3f0f0537813f4b10fc51ef82fa97346d959da0c3`
- **Model 1 (`SettingsRecovery`, B01)**: [SettingsRecovery.tla](../../../verification/settings-credentials/SettingsRecovery.tla), [SettingsRecovery.cfg](../../../verification/settings-credentials/SettingsRecovery.cfg), [SettingsRecovery.view.mjs](../../../verification/settings-credentials/SettingsRecovery.view.mjs)
- **Model 2 (`CustomConnections`, B03 + B04)**: [CustomConnections.tla](../../../verification/settings-credentials/CustomConnections.tla), [CustomConnections.cfg](../../../verification/settings-credentials/CustomConnections.cfg), [CustomConnections.view.mjs](../../../verification/settings-credentials/CustomConnections.view.mjs)
- **Model 3 (`CredentialPermits`, B05 + B03 instance)**: [CredentialPermits.tla](../../../verification/settings-credentials/CredentialPermits.tla), [CredentialPermits.cfg](../../../verification/settings-credentials/CredentialPermits.cfg), [CredentialPermits.view.mjs](../../../verification/settings-credentials/CredentialPermits.view.mjs)
- **Runner**: [check.mjs](../../../verification/settings-credentials/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 3f0f0537813f4b10fc51ef82fa97346d959da0c3..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- [runtime/chatgpt/ui/settings-recovery.mjs](../../../runtime/chatgpt/ui/settings-recovery.mjs)
  - `isSettingsSave`, `sameConnectionDestination`, `settingsSaveMatches`, `SettingsSession` (`update`, `refresh`, `perform`, lines 1-81)
- [src/settings/codex/application.mjs](../../../src/settings/codex/application.mjs)
  - `Settings.command` (`revision` / `connectionInstance` / `connection.add` / `connection.update` / `connection.set` / `connection.tool.set` / `connection.remove` / `savedConnection` receipt, lines 301-383) and `Settings.inventory` (lines 385-395)
- [src/settings/codex/connections.mjs](../../../src/settings/codex/connections.mjs)
  - `Connections` (`bounded` `active <= 2`, `connect` under `withLock`, `closeClient`, `probeConnection`, `callConnection`, `close`, lines 25-110)
- [src/settings/codex/credential-requests.mjs](../../../src/settings/codex/credential-requests.mjs)
  - `createCredentialRequests` (`issue`, `peek`, `consume`, `has`, `close`, lines 9-42)
- [src/settings/codex/credential-channel.mjs](../../../src/settings/codex/credential-channel.mjs)
  - `createCredentialChannel` (`prepare`, `commit`, `close`, lines 9-48)
- [src/settings/codex/credential-bridge.mjs](../../../src/settings/codex/credential-bridge.mjs)
  - `createCredentialBridge` (`issue`, `handle`, lines 15-60)
- [src/settings/codex/credential-window.mjs](../../../src/settings/codex/credential-window.mjs)
  - `createCredentialWindow` (`/credential`, `/credential-info`, `open`, `openService`, `close`, lines 10-96)
- [src/settings/codex/credential-field-write.mjs](../../../src/settings/codex/credential-field-write.mjs)
  - `writeCredentialField` (lines 5-36)

## Properties Checked

### `SettingsRecovery` (B01)

1. **`NeverAutoReplaysWrite`**: Lost-reply recovery and failed refreshes never automatically re-send a mutating settings command. (*Harm*: silently replaying a write overwrites concurrent user or peer edits.)
2. **`PendingBlocksSubsequentWrites`**: While a prior save's readback refresh failed (`pending !== null`), subsequent mutating commands throw without sending RPCs until an explicit snapshot refresh succeeds. (*Harm*: queued saves execute blindly on top of an unknown server state.)
3. **`AddOrUpdateWithoutReceiptNeverConfirmed`**: `connection.add` and `connection.update` never report `confirmed = true` when the write reply (and its `savedConnection` instance receipt) was lost, even if a peer created a connection at the same destination. (*Harm*: the UI discards the user's draft while confirming another writer's connection.)
4. **`ReplacementInstanceNeverConfirmed`**: A save never confirms against a replacement connection carrying a different `instance` UUID. (*Harm*: enabling or editing a stale connection silently applies to a replaced destination.)
5. **`FailedRefreshPreservesPending`**: A failed `refresh()` never clears `pending`. (*Harm*: clearing `pending` without reading a snapshot unblocks new writes before state is reconciled.)

### `CustomConnections` (B03 + B04)

1. **`ActiveConnectionsBounded`**: `Connections.active` never exceeds `2` across concurrent probes and tool calls. (*Harm*: unbounded MCP subprocesses or HTTP connections exhaust host resources.)
2. **`NoCrossInstanceTokenRead`**: `Connections.connect()` never resolves a token belonging to a replaced `connection.instance`. (*Harm*: an in-flight call sends a replacement connection's secret to an old destination.)
3. **`DeleteRequiresDisabledAndNoToken`**: `connection.remove` never removes an enabled connection or one whose token is still stored. (*Harm*: orphaned credentials remain in the OS keychain or active tools break mid-configuration.)
4. **`CallRequiresMatchingInstanceContractAndEnabled`**: `client.callTool()` never executes if `connection.instance`, tool contract, or enabled status drifted before the pre-call check. (*Harm*: a newly disabled or altered remote tool executes under stale authorization.)
5. **`InventoryDisablesDriftedTools`**: `Settings.inventory()` automatically disables any tool whose schema/annotations changed. (*Harm*: a remote MCP server silently widens a tool's contract while remaining enabled.)

### `CredentialPermits` (B05 + B03 instance)

1. **`NonceUsedAtMostOnce`**: Each issued single-use nonce authorizes at most one credential write across `channel`, `bridge`, and `window` (zero replay under concurrent requests). (*Harm*: replayed or retried requests mutate OS credentials twice.)
2. **`NoExpiredWrite`**: An expired permit never writes a credential. (*Harm*: stale browser tabs or delayed requests write credentials past the 10-minute window.)
3. **`NoWriteAfterClose`**: Once `window.close()` or `channel.close()` closes `requests`, in-flight submissions never write a credential to the OS store. (*Harm*: closing the Desktop app or credential window reports shutdown complete while an in-flight write still mutates the OS keychain afterward.)
4. **`NoCrossInstanceTokenWrite`**: A standalone window permit never writes a token onto a replaced `connection.instance`. (*Harm*: an old credential window saves a token onto a newly edited connection destination.)

## Baseline Result at Sync Commit `3f0f0537`

- **`SettingsRecovery`**: **all 7 checks pass (`exit 0`)** across **373 distinct reachable states** (842 generated, depth 8, ~0s; `/statechart` draws an 8-state chart).
- **`CustomConnections`**: **all 7 checks pass (`exit 0`)** across **10,690 distinct reachable states** (38,368 generated, depth 17, ~0s).
- **`CredentialPermits`**: **403 distinct reachable states** (1,221 generated, depth 8, ~0s):
  - `TypeOK`, `NonceUsedAtMostOnce`, `NoExpiredWrite`, `NoCrossInstanceTokenWrite`, and `NoDeadlock` **all pass**.
  - **`NoWriteAfterClose` FAILS (`exit 1`) — exposing TWO verified real concurrency bugs at `3f0f0537`** (both confirmed live on real Node.js `createCredentialWindow` and `createCredentialChannel` against `withLock`):
    1. **Encrypted channel post-close write (`src/settings/codex/credential-channel.mjs:39-41` + `credential-field-write.mjs:10-35`)**: `commit()` checks `if (closed) return invalid()` *outside* `withLock(settings.file)` before invoking `writeCredentialField()`. When `channel.close()` runs while `writeCredentialField()` is queued on `withLock(settings.file)`, `channel.close()` returns immediately, and once the lock frees, `writeCredentialField()` (which checks `session.expires` but not `closed`) writes the credential to the OS store and returns `status: 200`.
    2. **Cross-origin field bridge post-close write (`src/settings/codex/credential-bridge.mjs:44-55` + `credential-field-write.mjs:10-35`)**: `bridge.handle()` synchronously consumes the nonce at line 44, reads the HTTP body, and calls `writeCredentialField()` without ever checking whether `requests.close()` / `window.close()` ran. If `window.close()` resolves while `writeCredentialField()` awaits `withLock(settings.file)`, the orphaned handler still writes the credential to the OS store after `window.close()` resolved.
    - By contrast, the standalone window `/credential` route (`src/settings/codex/credential-window.mjs:35-66`) re-checks `requests.peek()` and calls `requests.consume()` *inside* `withLock(settings.file)`, so it is immune to this race.

Do **not** weaken `NoWriteAfterClose` to make `CredentialPermits` pass. Once product code checks `closed` inside `withLock(settings.file)` in `writeCredentialField` (and/or exposes a closed predicate from `createCredentialRequests` / `createCredentialChannel`), update `CredentialPermits.tla` from the fixed code and confirm all 5 invariants pass.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the three models (`SettingsRecovery`, `CustomConnections`, `CredentialPermits`) under `verification/settings-credentials/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/settings-credentials/check.mjs --model recovery
   node verification/settings-credentials/check.mjs --model connections
   node verification/settings-credentials/check.mjs --model permits
   node verification/settings-credentials/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/settings-credentials/check.mjs --model permits --invariant NoWriteAfterClose
   ```
3. **Companion real-code tests**:
   ```sh
   node scripts/build-chatgpt.mjs && node --test tests/codex-settings-recovery.test.mjs tests/codex-plugin-settings.test.mjs tests/codex-plugin-connections.test.mjs tests/codex-plugin-credential-requests.test.mjs tests/codex-plugin-credential-channel.test.mjs tests/codex-plugin-credential-bridge.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Model each synchronous block between `await` points and each `withLock()` critical section as its own indivisible action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on real `SettingsSession`, `Settings`, `Connections`, or `createCredentialWindow` / `createCredentialChannel` in a scratch script before treating a failure as a product bug.
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy (such as omitting `pendingHasReceipt` in `SettingsRecovery`, raising `activeCount < 3` in `CustomConnections`, or switching `channel` to `peek` without locking in `CredentialPermits`) and verify TLC catches it, then revert.
5. **Advance the sync commit only after verification describes the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `SettingsRecovery`: up to 2 queued user saves, 1 concurrent external replacement writer, `MaxRev = 4` (373 states).
  - `CustomConnections`: 1 custom connection (`instance` `1 -> 2`), `MaxToggles = 2`, 1 contract drift + 1 inventory refresh, 3 concurrent callers competing for `active <= 2` (10,690 states).
  - `CredentialPermits`: 1 issued single-use nonce raced by 2 concurrent submitters across all 3 transports (`channel`, `bridge`, `window`), with concurrent expiry, `close()`, and `connection.instance` replacement (403 states).
- **Assumptions**:
  - `withLock` (`src/settings/codex/storage.mjs`) provides mutual exclusion on `settings.json` (verified separately in [verify-file-locks](../verify-file-locks/SKILL.md)).
  - RSA-OAEP-256 / A256GCM JWE cryptography (`jose`), `allowedOrigin`, and `MAX_REQUESTS = 32` cap are checked by unit tests rather than modeled symbolically.
- **Not covered by these models**:
  - `skill.set` / `tool.set` / `provider.set` non-connection actions in `SettingsSession`, `PreparationPoller` (`B02`), or `Connections.close()` overlapping `client.connect()` before `this.clients.add(client)`.
  - `credential-ui.mjs` browser form state (`B06`), HTTP timeout/body-size limits, or OS keychain internal atomicity.
