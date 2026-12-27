---
name: verify-updates-and-host-security
description: >-
  Run and update OpenQuantum's TLA+ formal model checks for release update
  checks, version-bound reminders, and browser panel snapshots (D01-D03:
  src/updates/service.mjs and runtime/openquantum/web-updates/client.js),
  launch-token exchange and stateless cookie authentication (L08:
  packages/openquantum-web-security/browser-auth.mjs and index.mjs), and host
  extension wrapper ownership, ACP staged readiness, and generation-guarded
  empty-model hint (L09-L10: web-security/index.mjs,
  web-branding/desktop.mjs, cc-connect/ready.mjs, and web-branding/client.js).
  Use before merging any change to release updates, web security auth, host
  method wrapping, ACP startup readiness, or the empty-model setup hint.
---

# Verify Release Updates, Web Security Auth, and Host Extension Ownership (TLA+ / TLC)

This skill bundles three focused TLA+ models checking `STATE_LIFECYCLES.md` protocols **D01 + D02 + D03**, **L08**, and **L09 + L10** across OpenQuantum's release update service and UI panel, launch-token/stateless-cookie web authentication, host wrapper ownership, ACP staged readiness, and empty-model hint concurrency.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `33949d264ad35eed83dc4aa8ce2999a71a91add7` (`33949d26`)
- **Model 1 (`ReleaseUpdates`, D01 + D02 + D03)**: [ReleaseUpdates.tla](../../../verification/updates-and-host-security/ReleaseUpdates.tla), [ReleaseUpdates.cfg](../../../verification/updates-and-host-security/ReleaseUpdates.cfg), [ReleaseUpdates.view.mjs](../../../verification/updates-and-host-security/ReleaseUpdates.view.mjs)
- **Model 2 (`BrowserAuth`, L08)**: [BrowserAuth.tla](../../../verification/updates-and-host-security/BrowserAuth.tla), [BrowserAuth.cfg](../../../verification/updates-and-host-security/BrowserAuth.cfg), [BrowserAuth.view.mjs](../../../verification/updates-and-host-security/BrowserAuth.view.mjs)
- **Model 3 (`HostExtensionOwnership`, L09 + L10)**: [HostExtensionOwnership.tla](../../../verification/updates-and-host-security/HostExtensionOwnership.tla), [HostExtensionOwnership.cfg](../../../verification/updates-and-host-security/HostExtensionOwnership.cfg), [HostExtensionOwnership.view.mjs](../../../verification/updates-and-host-security/HostExtensionOwnership.view.mjs)
- **Runner**: [check.mjs](../../../verification/updates-and-host-security/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 33949d264ad35eed83dc4aa8ce2999a71a91add7..HEAD` (plus `git status --short`). This check applies whenever a change touches any file below:

- [src/updates/service.mjs](../../../src/updates/service.mjs)
  - `releaseStatus` (lines 10-13), `createUpdateService` state/`enqueue`/`publish`/`persist`/`snapshot` (lines 16-71), `check` (lines 73-99), `dispatch` (lines 101-139), `checkFromDesktop`/`start`/`dispose` (lines 141-158)
- [runtime/openquantum/web-updates/client.js](../../../runtime/openquantum/web-updates/client.js)
  - `apply` (`emit`, `accept`, `request`, `action`, `poll`, effect cleanup, lines 19-60 and 109-120)
- [packages/openquantum-web-security/browser-auth.mjs](../../../packages/openquantum-web-security/browser-auth.mjs)
  - `PROCESS_LAUNCH_TOKENS` / `processLaunchToken` (lines 12, 24-30), `requestAuthority`, `tokenMatches`, `cookieName`, `cookieValue`, `sessionCookie`, `encodeCookie`, `decodeCookie`, `cleanRoot` (lines 37-104), `BrowserAuth` (`constructor`, `authenticatedUrl`, `authorizeIndex`, `isAuthenticated`, `writeUnauthorized`, lines 106-200)
- [packages/openquantum-web-security/index.mjs](../../../packages/openquantum-web-security/index.mjs)
  - `originRejection` (lines 6-17), `protectWebServer` (`requestRejection`, `authorize`, `register`, `registerFallback`, `registerUpgrade`, `dispose`, lines 23-64), `apply` (lines 66-81)
- [packages/openquantum-web-branding/desktop.mjs](../../../packages/openquantum-web-branding/desktop.mjs)
  - `installDesktopPresentation` (lines 12-35), `apply` (lines 37-55)
- [runtime/openquantum/cc-connect/ready.mjs](../../../runtime/openquantum/cc-connect/ready.mjs)
  - `inject` and staged `apply` (Stage 1 model adapter wait, Stage 2 `openquantum-agent-extensions` subtree wait, `openquantumAcpModelReady` publication, lines 1-47)
- [packages/openquantum-web-branding/client.js](../../../packages/openquantum-web-branding/client.js)
  - `showModelSetupHint` (`generation`, `disposed`, `removeHint`, `hide`, `refresh`, `connection/reset`, scope disposal, lines 123-189)

## Properties Checked

### `ReleaseUpdates` (D01 + D02 + D03)

1. **`CoalescedSingleFetch`**: Concurrent `check()` calls reuse the single in-flight `pending` promise so at most one `fetchRelease()` request runs at a time. (*Harm*: concurrent timers or manual clicks storm the release feed and race state writes.)
2. **`ErrorPreservesVerifiedRelease`**: Network/validation failures set `status = "error"` (never `"current"`) and preserve the last verified `state.release`; a 404 with no prior verified release reports `"unpublished"` rather than `"current"`. (*Harm*: transient offline errors or unpublished staging feeds falsely reassure users that OpenQuantum is up to date or wipe verified upgrade links.)
3. **`ClaimAtMostOncePerCycle`**: `dispatch({ action: "claim" })` grants `claimed = true` at most once per release reminder cycle (including on read-only state directories), until `later` + cooldown expiry or a newer version arrives. (*Harm*: multiple open tabs or overlapping polls pop duplicate update banners for the same release.)
4. **`OldVersionNeverHidesNewer`**: `skip`, `later`, and `notifiedVersion` are bound to release version identity; snoozing or skipping `"v1"` never hides `"v2"`, and a stale `skip("v1")` / `later("v1")` is rejected once `"v2"` is active. (*Harm*: snoozing an older release silently suppresses notifications for a subsequent security or feature release, or a delayed button click skips the newly discovered version.)
5. **`ManualCheckSuppressesAutoReminder`**: When `dispatch({ action: "check" })` discovers a newly available release, the manual view consumes its automatic reminder so a concurrent background poll cannot steal `claimed = true` and pop a duplicate banner. (*Harm*: a user who explicitly clicked "Check for updates" and is already reading the result gets interrupted by a redundant automatic reminder popup.)
6. **`DisposeDrainsAndHaltsMutations`**: `dispose()` aborts in-flight checks, blocks new checks and post-dispose mutations/writes, and resolves only after `pending`, `writes`, and `commands` have settled. (*Harm*: Host shutdown completes while an update state write or network check is still mutating disk.)
7. **`ClientRejectsSameInstanceRegression`**: Within a single Host `instanceId`, `accept(snapshot)` never regresses `state.snapshot` to a lower `revision`. (*Harm*: a slow poll response overwrites a freshly completed user action such as `skip` or `automatic`.)
8. **`ClientRejectsStaleRetiredInstance`**: After the client has accepted a snapshot from a newer Host `instanceId`, a delayed in-flight response from a retired older `instanceId` never overwrites `state.snapshot` back to the dead instance. (*Harm*: across a Host restart or upgrade, an in-flight `poll()` from the old process reverts the UI from the upgraded Host back to the old version/status.)
9. **`ClientNoEmitAfterDispose`**: Once the client effect cleans up (`disposed = true`), `emit()` never mutates panel state. (*Harm*: unmounted UI listeners receive stale state updates after plugin teardown.)

### `BrowserAuth` (L08)

1. **`NeverServesUnauthenticated`**: Neither HTTP route/fallback handlers nor WebSocket upgrade handlers execute without a valid, untampered cookie matching request authority, current activation secret, and validity window. (*Harm*: unauthenticated local processes or stale tabs execute privileged Harness routes or RPC upgrades.)
2. **`NeverServesCrossOrigin`**: Cross-site (`sec-fetch-site: cross-site`), foreign `Origin`, or malformed `Host` requests never reach route or WebSocket handlers. (*Harm*: CSRF or DNS-rebinding pages invoke local Harness APIs.)
3. **`OnlyValidRootGetExchangesToken`**: Only a same-origin `GET /` carrying a single matching process launch token mints a cookie and returns `303` redirecting to `cleanRoot(url)` (stripping `token` and foreign return parameters) without serving the route handler on the exchange response. (*Harm*: launch tokens leak in referrers/history, get exchanged on `POST`/API routes, or enable open redirects.)
4. **`RotationAuthorityAndExpiryInvalidateCookies`**: Activation secret rotation, process restart, authority mismatch, cookie tampering, expiry (`now >= expiresAt`), or backward clock skew (`now < issuedAt`) immediately invalidate previously issued cookies. (*Harm*: cookies survive plugin reloads, cross-port swaps, or expiry windows.)
5. **`RejectionStatusesAccurate`**: Unauthenticated requests without a valid launch exchange receive `401`, and cross-origin/malformed HTTP requests (and authenticated cross-origin upgrades) receive `403`. (*Harm*: silent failure modes or wrong HTTP status codes break client re-auth and security telemetry.)
6. **`NoServerSideSessionRegistry`**: Authentication remains completely stateless HMAC cookie verification plus the immutable per-process `WeakMap` launch token (zero mutable server-side browser session table). (*Harm*: unbounded browser session accumulation leaks memory in long-lived Hosts.)

### `HostExtensionOwnership` (L09 + L10)

1. **`NeverClobbersLaterWrapper`**: Disposing an earlier wrapper in `protectWebServer` (`web-security/index.mjs:61`) or `installDesktopPresentation` (`web-branding/desktop.mjs:34`) restores `original` only if it still owns the current host function, never clobbering a later active wrapper. (*Harm*: out-of-order plugin teardown silently removes another active extension's security or presentation wrapper.)
2. **`LifoDisposalRestoresOriginal`**: Single-wrapper or LIFO disposal cleanly restores the original host method (`base`). (*Harm*: disposed branding or security closures remain permanently attached to a reused host runtime.)
3. **`NeverAnnouncesAfterDispose`**: `web-security/index.mjs:70-81` never logs the authenticated readiness URL after scope disposal (cancelling via `clearImmediate` or `if (!disposed)` after `ctx.loader.await()`). (*Harm*: a disposed Host logs a stale launch URL for an already-stopped server.)
4. **`AcpReadyRequiresAdapterAndTools`**: `cc-connect/ready.mjs` never calls `ctx.provide("openquantumAcpModelReady", ...)` until **both** Stage 1 (model adapter mounted in `ctx.llm`) **and** Stage 2 (`openquantum-agent-extensions` fiber + subtree awaited) succeed. (*Harm*: ACP accepts stdio turns when only the model adapter is up while quantum Tools are still loading or failed.)
5. **`AcpResourcesCleanedOnSettle`**: Stage 1 clears its `llm/adapters-updated` listener and 30s timeout upon settling; Stage 2 stops its poll loop and clears its 30s timeout in `.finally()`. (*Harm*: leaked timers or listeners keep Node alive or fire after startup completes/fails.)
6. **`HintNoMountAfterDispose`**: `showModelSetupHint` (`web-branding/client.js:123-189`) unmounts any hint on scope disposal and ignores late async `models`/`providers` responses arriving after disposal. (*Harm*: a late RPC remounts the empty-model hint into a disposed conversation slot.)
7. **`HintGenerationAndCatalogIntegrity`**: Stale generation responses (`request !== generation`) never overwrite newer state or post-`connection/reset` state; `removeHint ??= ...` keeps at most one slot registration; non-empty catalogs, active providers, catalog failures, or RPC errors always hide the hint so the native selector remains visible. (*Harm*: an older empty response hides a newly configured model selector, or duplicate hints stack in the composer.)

## Baseline Result at Sync Commit `33949d26`

- **`ReleaseUpdates`**: **2 real product bugs exposed (`exit 1`)**; all other **8 invariants + `NoDeadlock` pass (`exit 0`)** across **26,384 distinct reachable states** (110,174 generated, depth 27, ~0s; `/statechart` draws both shortest bug paths in a 10-state, 11-arrow chart).
  1. **Bug 1 (`ManualCheckSuppressesAutoReminder`, D02 — `src/updates/service.mjs:88-97, 106-110`)**:
     - *TLC*: violated at depth 7 (497 distinct states, 1,090 generated, ~0s; `/statechart` 6-step path).
     - *Root cause*: `dispatch({ action: "check" })` runs `check({ manual: true }).then(async () => { await dispatch({ action: "claim" }); return snapshot(); })`. Inside `check()`, `enqueue()` updates `state.release` and `status = "available"` and awaits `persist()` (`mkdir` + `writeFileAtomic`) *before* `pending` settles and before the trailing `dispatch({ action: "claim" })` is even enqueued. Meanwhile `snapshot().notify` is already `true` (even while `checking: true`). A concurrent background poll (`web-updates/client.js:51-56`) observing `notify: true` enqueues `dispatch({ action: "claim" })` ahead of the manual check's trailing `.then(...)` and wins `claimed: true`.
     - *Verified on real JS*: replayed directly on `createUpdateService` (`src/updates/service.mjs`): mid-persist snapshot returned `{ status: "available", checking: true, notify: true }`, and concurrent `service.dispatch({ action: "claim" })` resolved with `{ claimed: true }` before `dispatch({ action: "check" })` ran its trailing claim.
     - *Harm*: pops a duplicate automatic update banner while the user is already viewing the manual check result.
  2. **Bug 2 (`ClientRejectsStaleRetiredInstance`, D03 — `runtime/openquantum/web-updates/client.js:29-32, 42-59`)**:
     - *TLC*: violated at depth 6 (388 distinct states, 825 generated, ~0s; `/statechart` 5-step path).
     - *Root cause*: `poll()` (`polling` guard only) and `action()` (`busy` guard only) run concurrently, and `accept(snapshot)` checks `if (!state.snapshot || state.snapshot.instanceId !== snapshot.instanceId || snapshot.revision >= state.snapshot.revision) emit({ snapshot })`. Because `instanceId` is an unordered UUID and `accept` accepts *any* `instanceId` different from `state.snapshot.instanceId` without tracking retired instances or request order, a delayed `poll()` response from a retired Host `inst-1` arriving after an `action()` response from restarted Host `inst-2` passes `inst-2 !== inst-1` and overwrites `state.snapshot` back to `inst-1`.
     - *Verified on real JS*: replayed directly on `runtime/openquantum/web-updates/client.js`: after `action({ action: "check" })` updated the UI to `OpenQuantum 0.5.0 / current` (`inst-2`), delivering the earlier in-flight `poll()` response (`inst-1`) reverted the rendered panel back to `OpenQuantum 0.4.0 / available`.
     - *Harm*: reverts the update panel to dead-process version/status metadata after a Host restart or upgrade, causing UI flicker and stale-version command errors until the next poll.
- **`BrowserAuth`**: **all 7 invariants + `NoDeadlock` pass (`exit 0`)** across **418 distinct reachable states** (69,672 generated, depth 7, ~0s; `/statechart` draws a 78-state, 402-arrow chart).
- **`HostExtensionOwnership`**: **all 8 invariants + `NoDeadlock` pass (`exit 0`)** across **95 distinct reachable states** (407 generated, depth 7, ~0s; `/statechart` draws a 41-state, 89-arrow chart).

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on any of the three models (`ReleaseUpdates`, `BrowserAuth`, `HostExtensionOwnership`) under `verification/updates-and-host-security/` with its matching `.cfg` and `.view.mjs`, writing output to a temporary scratch folder outside the repository.
2. **Direct TLC commands** (<1s each, zero files written to the repo):
   ```sh
   node verification/updates-and-host-security/check.mjs --model updates
   node verification/updates-and-host-security/check.mjs --model auth
   node verification/updates-and-host-security/check.mjs --model host
   node verification/updates-and-host-security/check.mjs --model all
   ```
   Check specific invariants (for example, checking the 8 passing invariants of `ReleaseUpdates` or isolating one failing invariant):
   ```sh
   node verification/updates-and-host-security/check.mjs --model updates --invariant ManualCheckSuppressesAutoReminder
   node verification/updates-and-host-security/check.mjs --model updates --invariant ClientRejectsStaleRetiredInstance
   node verification/updates-and-host-security/check.mjs --model auth --invariant RotationAuthorityAndExpiryInvalidateCookies
   node verification/updates-and-host-security/check.mjs --model host --invariant NeverClobbersLaterWrapper
   ```
3. **Companion real-code tests**:
   ```sh
   node --test tests/updates.test.mjs tests/web-security.test.mjs tests/desktop-branding.test.mjs tests/cc-connect-readiness.test.mjs tests/harness-web-branding.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Update the matching model from the changed code first, never from TLC output.** Map every synchronous block between `await` points (such as `enqueue()` critical sections, `accept()` checks, HTTP/WS auth handlers, wrapper disposers, and `refresh()` generation checks) to its own indivisible TLA+ action.
2. **Rerun TLC and inspect with `/statechart`.**
3. **Tell a real bug from a modeling error:** Replay every trace step on real `createUpdateService`, `web-updates/client.js`, `BrowserAuth`/`protectWebServer`, `installDesktopPresentation`, `cc-connect/ready.mjs`, or `showModelSetupHint` in a scratch script before treating a failure as a product bug. Never weaken an honest invariant to mask a real code race.
4. **Confirm every passing invariant can still fail:** Temporarily break a guarded step in a scratch copy (such as dropping `cookieSecret = activeSecret` in `BrowserAuth`, removing `currentFn = "w1"` or `g # hintGen` in `HostExtensionOwnership`, or removing `~pending` coalescing / `ver # release` checks in `ReleaseUpdates`) via `check.mjs --model <key> --spec <tmp> --invariant <inv>` and confirm TLC catches it (`exit 1`), then clean up the scratch copy.
5. **Advance the sync commit only after verification matches the updated code.** When both `ReleaseUpdates` bugs are fixed in product code, update `ReleaseUpdates.tla` from the fixed implementation, confirm `--model all` exits `0`, and record the new sync commit.

## Scope, Bounds, and What Is Not Covered

- **Bounds**:
  - `ReleaseUpdates`: mode-split into `"service"` (D01+D02: `MaxChecks = 2`, installed `"v0"`, feed outcomes `{"v0", "v1", "v2", "not_found", "error"}`, coalescing, read-only persist rollback, manual check vs background poll claim, `dispose()` drain) and `"client"` (D03: `MaxRev = 2`, `MaxClientSends = 3`, Host restart `1 -> 2`, concurrent `poll()` + `action()` delivery, client disposal) — 26,384 distinct reachable states.
  - `BrowserAuth`: 2 authorities (`"a1"`, `"a2"`), activation secret rotation `1 -> 2`, process restart `1 -> 2`, discrete clock `now \in 0..2` (`MaxAge = 1`, expiry advance + backward skew), cookie tampering, and full HTTP/WS request matrix — 418 distinct reachable states.
  - `HostExtensionOwnership`: subsystem-split into `"wrapper"` (base + 2 wrappers `w1`/`w2` in LIFO and out-of-order disposal + `setImmediate`/`loader.await()` readiness log), `"acp"` (Stage 1 model adapter wait + Stage 2 Tool subtree poll/await + timeouts/failures), and `"hint"` (up to 3 concurrent generations + `connection/reset` + scope disposal) — 95 distinct reachable states.
- **Assumptions**:
  - Cryptographic primitives (`createHmac("sha256")`, `createHash("sha256")`, `timingSafeEqual`, `randomBytes(32)`) and `writeFileAtomic` disk atomicity behave according to their contracts.
  - In `cc-connect/ready.mjs`, Cordis's `_reload()` holds `fiber.inertia` until async `apply()` settles and withholds `openquantumAcpModelReady` publication whenever `epoch = INACTIVE`; Stage 2 cancels via its 30s timeout (rather than a separate `ctx.effect` hook, matching `STATE_LIFECYCLES.md` L09's note that each readiness sub-protocol defines its own cancellation path).
- **Not covered by these models**:
  - SemVer comparison, HTTPS redirect/size validation (`src/updates/release.mjs`), and HTTP request body/header limits (`runtime/openquantum/web-updates/index.mjs`) — covered by `tests/updates.test.mjs`.
  - Desktop launcher file/symlink ownership (`scripts/lib/desktop-branding.mjs`), `MinimalSettings` keyboard/focus trap, and `OpenQuantumModelsSection` editor forms in `packages/openquantum-web-branding/client.js`.
  - External OS process/socket teardown timing beyond the in-process `BrowserAuth` / `protectWebServer` / `dispose()` boundaries.
