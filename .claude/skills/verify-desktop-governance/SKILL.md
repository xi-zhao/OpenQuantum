---
name: verify-desktop-governance
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for Desktop
  per-execution authorization grants (C06: src/settings/desktop/provider.mjs
  and application.mjs), dynamic Tool registration and optional Tool profile
  masking (C07: src/settings/desktop/provider.mjs and
  runtime/openquantum/agent-presets/openquantum/optional-tool-profiles.mjs),
  and scientific result candidate/materialization/delivery lifecycle (L06:
  scientific-result-projection.mjs, scientific-result-materializer.mjs, and
  science-result-delivery.mjs). Use before merging any change to Desktop Tool
  authorization, dynamic registration, profile masking, or scientific result
  materialization/delivery.
---

# Verify Desktop Authorization Grants, Dynamic Tool Registration, and Scientific Result Projection (TLA+ / TLC)

This skill bundles three focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **C06**, **C07**, and **L06** across OpenQuantum Desktop's native Tool Provider authorization grants, serialized dynamic Tool registration and Agent profile masking, and scientific result projection, materialization, and large-result delivery.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `33949d264ad35eed83dc4aa8ce2999a71a91add7`
- **Model 1 (`AuthorizationGrants`, C06)**: [AuthorizationGrants.tla](../../../verification/desktop-governance/AuthorizationGrants.tla), [AuthorizationGrants.cfg](../../../verification/desktop-governance/AuthorizationGrants.cfg), [AuthorizationGrants.view.mjs](../../../verification/desktop-governance/AuthorizationGrants.view.mjs)
- **Model 2 (`DynamicToolRegistration`, C07)**: [DynamicToolRegistration.tla](../../../verification/desktop-governance/DynamicToolRegistration.tla), [DynamicToolRegistration.cfg](../../../verification/desktop-governance/DynamicToolRegistration.cfg), [DynamicToolRegistration.view.mjs](../../../verification/desktop-governance/DynamicToolRegistration.view.mjs)
- **Model 3 (`ScientificResultProjection`, L06)**: [ScientificResultProjection.tla](../../../verification/desktop-governance/ScientificResultProjection.tla), [ScientificResultProjection.cfg](../../../verification/desktop-governance/ScientificResultProjection.cfg), [ScientificResultProjection.view.mjs](../../../verification/desktop-governance/ScientificResultProjection.view.mjs)
- **Runner**: [check.mjs](../../../verification/desktop-governance/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 33949d264ad35eed83dc4aa8ce2999a71a91add7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- [src/settings/desktop/provider.mjs](../../../src/settings/desktop/provider.mjs)
  - C06: `installationApproved`, `standingInstallations`, `standingWrites`, `fullAccess`, `tools/pre-execute` (lines 18-49); Tool `execute()` `authorize` callback and `PREPARE_TOOL` `allowInstall` callback (lines 65-84)
  - C07: `registered`, `owners`, `invalidate`, `closed`, `refreshes`, `refresh` (lines 17, 21, 50-77); `settings.listeners.add(refresh)`, `agent/disposed`, `ctx.effect` teardown, initial `await refresh()` (lines 101-109)
- [src/settings/desktop/application.mjs](../../../src/settings/desktop/application.mjs)
  - C06: `prepare` (`await owned(exec.agent)` -> `prepareDesktopSkill(..., options)`) and `execute` (`await owned(exec.agent)` -> `authorize?.()` -> `owner.settings.callBuiltin(...)`, lines 101-111)
- [src/settings/codex/preparation.mjs](../../../src/settings/codex/preparation.mjs)
  - C06: `prepareSkill` (`withLock` -> `inspectPreparation` -> `allowInstall()` check before `settings.environments.start()`, lines 154-174)
- [src/settings/codex/application.mjs](../../../src/settings/codex/application.mjs)
  - C06: `Settings.callBuiltin` (internal settings-only `authorize` closure and async `read` / `validateCall` / `executionPreparation` / `environments.acquire` / `getValues` / `backend.call`, lines 193-227)
  - C07: `Settings.read` (lines 53-65), `Settings.listTools` (lines 285-291), `Settings.changed` (`Promise.allSettled`, line 397)
- [src/lib/tool-backend.mjs](../../../src/lib/tool-backend.mjs)
  - C06: `createToolBackend.call` (`connect`, `listTools`, `authorize`, `client.callTool`, lines 78-112)
- [runtime/openquantum/agent-presets/openquantum/optional-tool-profiles.mjs](../../../runtime/openquantum/agent-presets/openquantum/optional-tool-profiles.mjs)
  - C07: `apply` (`selections`, `masks` Map, `refreshing` re-entrancy guard, `refresh`, `agent/created`, `tools/change`, `agent/disposed`, `ctx.effect` disposal, lines 63-99)
- [runtime/openquantum/agent-presets/openquantum/scientific-result-projection.mjs](../../../runtime/openquantum/agent-presets/openquantum/scientific-result-projection.mjs)
  - L06: `matchingCallEvent`, `matchesResult`, `apply` (`sessions` WeakMap of `candidates`/`jobs`, `executions` WeakMap, `drain`, `cancel`, `tools/post-execute`, `tools/result`, `session/event`, `agent/pre-step`, `agent/turn-stopping`, `session/disposed`, lines 34-178)
- [runtime/openquantum/agent-presets/openquantum/scientific-result-materializer.mjs](../../../runtime/openquantum/agent-presets/openquantum/scientific-result-materializer.mjs)
  - L06: `resolveContainedTarget`, `writeNewText` (`createIfAbsent`), `resultDirectory` (`sessionDigest`/`callDigest(callId, callEventSeq)`), `readPersistedJson`, `defineScientificResultMaterializer` (persisted readback, Validator, central `buildAcceptanceReport`, `loadAcceptanceReport`, `buildResultCommit`, lines 67-118, 169-445)
- [runtime/openquantum/agent-presets/openquantum/science-result-delivery.mjs](../../../runtime/openquantum/agent-presets/openquantum/science-result-delivery.mjs)
  - L06: `saveResult` (`read-only` check, recorded `tool/call` + args verification, `(session, callId, call.seq)` path, containment, `createIfAbsent` / collision guard, exact readback verification, abort check) and `apply` (`tools/post-execute` summary without Acceptance and raw output fallback, lines 26-87)

## Properties Checked

### `AuthorizationGrants` (C06)

1. **`NeverOverridesDenyOrAsk`**: `tools/pre-execute` in `provider.mjs` never weakens an upstream host `deny` or `ask` decision into `allow` (or `deny` into `ask`). (*Harm*: OpenQuantum bypasses an operator or Harness permission policy.)
2. **`ExternalWriteNeverAutoAllowed`**: Standing `danger-full-access` never auto-allows an `external-write` Tool without going through host `ask`. (*Harm*: remote cloud/hardware jobs submit or consume quota without explicit user approval.)
3. **`UnapprovedInstallNeverStarts`**: `prepare_openquantum_skill` never starts an installer without either explicit host `ask` approval (`installationApproved`) or a valid standing `danger-full-access` grant (`standingInstallations`). (*Harm*: a call discovered as `ready` that later becomes `environment_required` installs dependencies unapproved.)
4. **`StandingInstallValidAtStart`**: A standing installation grant must still hold `danger-full-access` when `prepareSkill` calls `allowInstall()` after async owner creation and planning before starting the installer. (*Harm*: switching a chat out of full access mid-preparation still downloads and installs dependencies.)
5. **`StandingWriteValidAtBackendDispatch`**: A standing `workspace-write` grant (`standingWrites`, bypassing host `ask`) must still hold `danger-full-access` at the backend execution boundary before `client.callTool()` runs. (*Harm*: revoking `danger-full-access` while `callBuiltin` prepares, acquires leases, or starts an MCP server still executes a local-write Tool unapproved.)

### `DynamicToolRegistration` (C07)

1. **`FirstPromptObeysMask`**: Every active Agent's very first model prompt obeys the active `optional-tool-profiles` restriction mask. (*Harm*: the initial prompt exposes prohibited tools before `agent/pre-step`.)
2. **`NoRecursiveToolsChangeLoop`**: Disposing and re-applying restrictions inside `optional-tool-profiles.mjs` `refresh()` never recursively re-enters `refresh()` via synchronous `tools/change` events. (*Harm*: unbounded recursion or stack overflow on agent creation or MCP reconnect.)
3. **`NoMaskLeakAfterDispose`**: Neither `agent/disposed` nor plugin `ctx.effect` teardown leaves entries in `masks` or active restrictions on disposed agents. (*Harm*: disposed chats or disabled profile plugins leak restrictions or retain dead agent references.)
4. **`NoRegisterAfterProviderClose`**: An in-flight `settings.listTools()` resolving after `provider.mjs` sets `closed = true` never registers new Tools. (*Harm*: plugin teardown completes while a stale refresh re-registers Tools into the Harness.)
5. **`RefreshRecoversAfterReadError`**: A transient `settings.listTools()` failure (such as an unreadable or malformed `settings.json` during `Settings.read()`) does not permanently poison the serialized `refreshes` Promise chain and starve later policy updates. (*Harm*: every subsequent `skill.set`/`tool.set`/`provider.set` silently fails to update `registered`, leaving prohibited Tools exposed.)
6. **`PostCloseZeroLeakedRegistrations`**: Once `provider.mjs` `ctx.effect` teardown settles, zero dynamic Tool registrations in `registered` and zero tracked chat `owners` remain uncleaned. (*Harm*: plugin disposal throws before disposing registered Tools and closing per-chat resources.)

### `ScientificResultProjection` (L06)

1. **`RawCompletionNeverClaimsAcceptance`**: Raw Tool execution completion (`tools/post-execute` or unvalidated output) never surfaces Acceptance without persisted readback, Validator execution, and central `buildAcceptanceReport()`. (*Harm*: raw computational facts masquerade as centrally accepted scientific results.)
2. **`OnlyFinalizedMatchingCallMaterializes`**: Materialization never starts unless `tools/result` confirmed `candidate.finalized = TRUE` (unchanged value/content, non-error, not aborted) and `session/event` matched `sourceEventSeqs === [callEvent.seq]`. (*Harm*: mutated, failed, or unrelated tool results materialize forged evidence.)
3. **`SelfPublishNeverSelfCancels`**: When `job.publishing = TRUE` appends the replacement `tool/result` event, the synchronous `session/event` observer never aborts the publishing job. (*Harm*: Acceptance publication cancels itself or records spurious warnings.)
4. **`CancelledOrReplacedNeverPublishesAcceptance`**: Once `exec.signal` aborts, `turn/end` or `session/disposed` fires, `sandbox/mode` switches to `read-only`, or an external extension replaces `event.seq` on the session surface, a stale materialization job never publishes Acceptance. (*Harm*: stale or revoked Acceptance overwrites a newer surface result or violates a read-only session.)
5. **`SessionCallSeqBindingPreserved`**: Reusing the same `callId` in a later step binds distinct `(session, callId, call.seq)` directories via `createIfAbsent`, and `drain()` clears stale candidates so neither overwrites prior evidence nor cross-matches. (*Harm*: provider call-id reuse corrupts earlier persisted artifacts or misattributes provenance.)
6. **`DeliveryReadbackVerifiedAndNoAcceptance`**: Large-result delivery (`science-result-delivery.mjs`) returns `openquantum-science-summary` only after verified write and exact readback (`saved === content` and `!aborted`), refuses to overwrite colliding files, retains complete raw output on failure, and never fabricates Acceptance. (*Harm*: truncated summaries point to missing/corrupt files or claim Acceptance for `not_evaluated` results.)
7. **`DrainLeavesNoDanglingState`**: Once `drain(session)` returns at `agent/pre-step` or `agent/turn-stopping`, no materialization job or unmatched candidate remains pending. (*Harm*: step boundaries advance while evidence jobs or stale candidates leak across steps.)

## Baseline Result at Sync Commit `33949d26`

- **`AuthorizationGrants` (C06)**: **1 real product bug found (`exit 1`)**; 6 other checks pass (`TypeOK`, `NeverOverridesDenyOrAsk`, `ExternalWriteNeverAutoAllowed`, `UnapprovedInstallNeverStarts`, `StandingInstallValidAtStart`, `NoDeadlock`) across **9,227 distinct states** (28,511 generated, depth 13, ~0s).
  - **Real Bug 1 — `StandingWriteValidAtBackendDispatch` violated (4-step shortest counterexample; 582 distinct states searched, depth 5; `/statechart` draws a 5-state, 4-arrow bug path)**:
    - *Code lines*: [src/settings/desktop/provider.mjs:44-45, 67-69](../../../src/settings/desktop/provider.mjs#L44-L69), [src/settings/desktop/application.mjs:107-111](../../../src/settings/desktop/application.mjs#L107-L111), [src/settings/codex/application.mjs:193-227](../../../src/settings/codex/application.mjs#L193-L227), [src/lib/tool-backend.mjs:78-112](../../../src/lib/tool-backend.mjs#L78-L112).
    - *Trace (replayed live against real worktree code)*:
      1. Session starts in `sandbox/mode = "danger-full-access"`. `tools/pre-execute` sees a `workspace-write` Tool with upstream `allow`, adds `exec.token` to `standingWrites` (`provider.mjs:45`), and returns `allow` (`asks = 0`).
      2. `execute()` runs `application.execute(...)` (`application.mjs:107-110`): `await owned(exec.agent)` resolves, `authorize?.()` checks `standingWrites.has(exec.token) && !fullAccess(exec)` once (`application.mjs:109`) while still `danger-full-access`, and passes.
      3. `application.execute` calls `owner.settings.callBuiltin(...)` **without forwarding `authorize`** (`application.mjs:110`). `callBuiltin` suspends across async `read()`, `validateCall()`, `executionPreparation()`, `environments.acquire()`, `getValues()`, and `backend.call()`'s `connect()` + `client.listTools()`.
      4. The session switches `sandbox/mode` to `read-only` (or `workspace-write`). `callBuiltin` / `backend.call` invokes only `callBuiltin`'s internal settings-file `authorize()` (`codex/application.mjs:196-201`, `tool-backend.mjs:92, 108`), never re-checking `standingWrites` / `fullAccess(exec)`, and dispatches `client.callTool()` (`dispatched: 1, isError: false, modeAtDispatch: "read-only", asks: 0`).
    - *Harm*: A `workspace-write` Tool that bypassed user approval solely via a standing `danger-full-access` grant executes on the backend after `danger-full-access` has been revoked.
- **`DynamicToolRegistration` (C07)**: **2 real invariant violations from 1 root-cause product bug (`exit 1`)**; 6 other checks pass (`TypeOK`, `FirstPromptObeysMask`, `NoRecursiveToolsChangeLoop`, `NoMaskLeakAfterDispose`, `NoRegisterAfterProviderClose`, `NoDeadlock`) across **256 distinct states** (538 generated, depth 10, ~0s; `/statechart` draws the full 23-state, 48-arrow chart).
  - **Real Bug 2 — Poisoned `refreshes` Promise chain violates `RefreshRecoversAfterReadError` (4-step trace, depth 5) and `PostCloseZeroLeakedRegistrations` (5-step trace, depth 6)**:
    - *Code lines*: [src/settings/desktop/provider.mjs:52-55, 103-108](../../../src/settings/desktop/provider.mjs#L52-L108) and [src/settings/codex/application.mjs:53-65, 285-291, 397](../../../src/settings/codex/application.mjs#L53-L65).
    - *Trace (replayed live against real worktree code)*:
      1. `refresh()` (`provider.mjs:53`) chains `refreshes = refreshes.then(async () => ...)` with no rejection handler, while `Settings.changed()` (`codex/application.mjs:397`) swallows listener rejections via `Promise.allSettled`.
      2. A single transient `settings.listTools()` failure (e.g., unreadable/corrupted `settings.json` throwing in `Settings.read()`) leaves `refreshes` permanently rejected.
      3. Every subsequent policy toggle (`skill.set` / `tool.set` / `provider.set`) chains `.then(...)` onto the rejected Promise, so `refresh()` never executes again and newly prohibited Tools remain registered in `ctx.tools` (`RefreshRecoversAfterReadError` violated).
      4. When the plugin tears down (`provider.mjs:103-108`), `await refreshes` (`L105`) throws the stale rejection before `await Promise.all([...owners].map(agent => application.closeAgent(agent)))` (`L106`) and before `for (const dispose of registered.values()) dispose(); registered.clear();` (`L107`), leaking all registered Tools and tracked chat owners (`PostCloseZeroLeakedRegistrations` violated; note also that a rejection from `closeAgent` at `L106` would likewise skip `L107` due to missing `try/finally`).
- **`ScientificResultProjection` (L06)**: **all 9 checks pass (`exit 0`)** across **362 distinct reachable states** (840 generated, depth 20, ~0s; `/statechart` draws the complete 25-state, 52-arrow chart).
  - Verified non-vacuous via scratch mutation tests in `/tmp` catching injected breaks in `RawCompletionNeverClaimsAcceptance`, `OnlyFinalizedMatchingCallMaterializes`, `SelfPublishNeverSelfCancels`, `CancelledOrReplacedNeverPublishesAcceptance`, `SessionCallSeqBindingPreserved`, and `DeliveryReadbackVerifiedAndNoAcceptance` (all `exit 1`). Passing guards in `AuthorizationGrants` (`StandingInstallValidAtStart`, `ExternalWriteNeverAutoAllowed`) and `DynamicToolRegistration` (`NoRecursiveToolsChangeLoop`, `NoRegisterAfterProviderClose`, `FirstPromptObeysMask`) were likewise confirmed via scratch mutations (`exit 1`).

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the three models (`AuthorizationGrants`, `DynamicToolRegistration`, `ScientificResultProjection`) under `verification/desktop-governance/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/desktop-governance/check.mjs --model grants
   node verification/desktop-governance/check.mjs --model tools
   node verification/desktop-governance/check.mjs --model science
   node verification/desktop-governance/check.mjs --model all
   ```
   Check a single invariant:
   ```sh
   node verification/desktop-governance/check.mjs --model grants --invariant StandingWriteValidAtBackendDispatch
   node verification/desktop-governance/check.mjs --model tools --invariant PostCloseZeroLeakedRegistrations
   node verification/desktop-governance/check.mjs --model science --invariant SelfPublishNeverSelfCancels
   ```
3. **Companion real-code tests**:
   ```sh
   node --test tests/desktop-preparation.test.mjs tests/optional-tool-profiles.test.mjs tests/scientific-result-materialization.test.mjs tests/quantum-circuit-materialization.test.mjs tests/science-result-delivery.test.mjs tests/harness-science-result-delivery.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Model each synchronous block between `await` points and each synchronous event listener as its own indivisible action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on real `provider.mjs`, `createDesktopApplication`, `optional-tool-profiles.mjs`, `scientific-result-projection.mjs`, or `science-result-delivery.mjs` in a scratch script before treating a failure as a product bug.
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy (such as dropping `fullAccess(exec)` from `allowInstall` in `AuthorizationGrants`, dropping `if (refreshing) return;` in `DynamicToolRegistration`, or dropping `!job.publishing` or `candidate.finalized` in `ScientificResultProjection`) and verify TLC catches it via `check.mjs --model <key> --spec <tmp> --invariant <name>`, then remove the scratch copy.
5. **Advance the sync commit only after verification describes the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `AuthorizationGrants`: 2 distinct tool executions (`e1`, `e2`) with distinct `exec.token` WeakSet entries (`e1` explores all 4 tool kinds and all 3 upstream host decisions; `e2` runs concurrent `prepare`/`workspace_write`), `MaxModeChanges = 2` live `sandbox/mode` transitions (9,227 distinct states).
  - `DynamicToolRegistration`: `subsystem \in {"provider", "profiles"}`; `"provider"` models 2 dynamic tools (`t1`, `t2`), `MaxPolicyChanges = 2`, up to 1 transient `settings.listTools()` failure, and `ctx.effect` teardown; `"profiles"` models 2 agents (`a1`, `a2`), 1 allowed + 2 disallowed profile tools with dynamic reconnect, synchronous `tools/change` re-entrancy inside `refresh()`, first prompt assembly, `agent/disposed`, and plugin `ctx.effect` teardown (256 distinct states).
  - `ScientificResultProjection`: `mode \in {"materialize", "delivery"}`; `"materialize"` models Step 1 full lifecycle under concurrent abort, read-only switch, turn/end or session disposal, external surface replacement, finalizer mutation, and materializer fault, plus Step 2 reusing the same `callId` at `callSeq = 3` after `drain()`; `"delivery"` models `saveResult` containment, `createIfAbsent` collision, write/readback fault, and abort (362 distinct states).
- **Assumptions**:
  - `withLock` (`src/settings/codex/storage.mjs`), `Environments` worker/lease management (`A01`–`A03`), `createDesktopApplication` multi-chat `owned`/`closeAgent`/`app.close()` (`C05`), and `createToolBackend` shutdown (`C01`) are verified separately in `verify-file-locks`, `verify-environment-lifecycle`, `verify-desktop-application`, and `verify-tool-backend`.
  - DSH's `tools/pre-execute` waterfall, `serviceAsk` approval gating, `tools.restrict()` scope intersection, and `session.surface.nodes` update semantics follow `@deepseek-ai/dsh-tools` and `@deepseek-ai/dsh-session`.
  - SHA-256 collision resistance (`node:crypto`), JSON canonicalization, and capability-specific numerical Validators are verified by unit/integration tests rather than modeled symbolically.
- **Not covered by these models**:
  - `settings.environments.start()` internal `withLock` suspension after `prepareSkill` passes `allowInstall()` (`A01`).
  - `science-result-delivery.mjs` resolving `sandboxPolicy` once at `saveResult` entry (`L28`) rather than subscribing to live `session/event` `sandbox/mode` transitions during `post-execute`.
  - `optional-tool-profiles.mjs` edge case where an unrelated synchronous `tools/change` listener registers a new global tool mid-`refresh()` while `refreshing === true`.
  - `provider.mjs` `closeAgent()` throwing inside `Promise.all([...owners].map(...))` (`L106`) during teardown (same missing `try/finally` pattern as `await refreshes` at `L105`, noted above).
  - Skill catalog `candidates()` / `get()` content rendering (`provider.mjs:84-100`) and optional `readable-report.md` byte-length cap (`materializer.mjs:418-433`).
