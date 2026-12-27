import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { buildUpdateManifest } from "../scripts/build-update-manifest.mjs";
import { compareVersions, DEFAULT_UPDATE_FEED, fetchRelease, MAX_MANIFEST_BYTES, parseVersion, validateRelease } from "../src/updates/release.mjs";
import { CHECK_INTERVAL_MS, createUpdateService } from "../src/updates/service.mjs";
import { createUpdateHandler } from "../runtime/openquantum/web-updates/index.mjs";

const manifest = { name: "openquantum", version: "0.5.0", dependencies: { "@deepseek-ai/dsh": "0.1.0-rc.6" } };
const release = (version = "0.5.0") => buildUpdateManifest({ manifest: { ...manifest, version }, tag: `v${version}`, publishedAt: "2026-09-20T00:00:00Z" });
const response = (value = release()) => new Response(JSON.stringify(value));

async function fixture(t, overrides = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "oq-updates-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let clock = Date.parse("2026-09-20T01:00:00Z");
  let calls = 0;
  let next = () => response();
  const options = { currentVersion: "0.4.0", statePath: path.join(dir, "state.json"), now: () => clock, request: (...args) => { calls++; return next(...args); }, ...overrides };
  const service = await createUpdateService(options);
  t.after(() => service.dispose());
  return { service, options, advance: (ms) => { clock += ms; }, setRequest: (fn) => { next = fn; }, calls: () => calls };
}

test("compares product SemVer including prereleases, large components and build metadata", () => {
  for (const invalid of ["v0.4.0", "01.2.3", "1.2", "1.2.3-01", "1.2.3-"]) assert.equal(parseVersion(invalid), null);
  for (const [a, b] of [["0.5.0", "0.4.99"], ["1.0.0", "1.0.0-rc.10"], ["1.0.0-beta.10", "1.0.0-beta.2"], ["1.0.0-beta", "1.0.0-10"], ["999999999999999999999.0.0", "999999999999999999998.0.0"]]) {
    assert.equal(compareVersions(a, b), 1);
    assert.equal(compareVersions(b, a), -1);
  }
  assert.equal(compareVersions("1.2.3+first", "1.2.3+second"), 0);
});

test("generates deterministic OpenQuantum metadata and rejects mismatched releases", () => {
  assert.deepEqual(release(), release());
  assert.equal(release().version, "0.5.0");
  assert.equal(release().compatibility.desktop, "2.0.0");
  assert.deepEqual(release().artifacts, []);
  assert.throws(() => buildUpdateManifest({ manifest, tag: "v0.6.0", publishedAt: "2026-09-20" }), /tag/);
  assert.throws(() => release("0.5.0-beta.1"), /stable/);
  for (const patch of [{ product: "dsh-desktop" }, { schemaVersion: 2 }, { channel: "beta" }, { releaseUrl: "javascript:alert(1)" }, { upgradeUrl: "https://user:secret@example.org/" }, { artifacts: [{ kind: "installer", platform: "darwin", arch: "arm64", url: "https://example.org/app.dmg" }] }]) {
    assert.throws(() => validateRelease({ ...release(), ...patch }));
  }
});

test("fetches a bounded HTTPS release asset without credentials or identifiers", async () => {
  const requests = [];
  const result = await fetchRelease(DEFAULT_UPDATE_FEED, { request: async (url, init) => {
    requests.push([url, init]);
    return requests.length === 1 ? new Response(null, { status: 302, headers: { location: "https://cdn.example.org/manifest.json" } }) : response();
  } });
  assert.equal(result.version, "0.5.0");
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0][1].headers, { accept: "application/json" });
  assert.equal(await fetchRelease(DEFAULT_UPDATE_FEED, { request: () => new Response(null, { status: 404 }) }), null);
  let redirects = 0;
  await assert.rejects(fetchRelease(DEFAULT_UPDATE_FEED, { request: () => { redirects++; return new Response(null, { status: 302, headers: { location: "http://example.org/unsafe" } }); } }));
  assert.equal(redirects, 1, "never request an HTTP redirect");
  for (const request of [() => new Response("bad JSON"), () => new Response("x".repeat(MAX_MANIFEST_BYTES + 1)), () => new Response(null, { status: 429 }), () => response({ ...release(), version: "broken" })]) {
    await assert.rejects(fetchRelease(DEFAULT_UPDATE_FEED, { request }));
  }
});

test("coalesces checks, caches across restarts and keeps OpenQuantum versions separate", async (t) => {
  const f = await fixture(t);
  let resolve;
  f.setRequest(() => new Promise((done) => { resolve = done; }));
  const first = f.service.check({ manual: true });
  const second = f.service.check({ manual: true });
  assert.equal(f.service.snapshot().checking, true);
  resolve(response());
  assert.equal((await first).status, "available");
  assert.equal((await second).release.version, "0.5.0");
  assert.equal(f.calls(), 1);
  await f.service.check();
  await f.service.check({ manual: true });
  assert.equal(f.calls(), 1);
  await f.service.dispose();
  const restored = await createUpdateService(f.options);
  t.after(() => restored.dispose());
  assert.equal(restored.snapshot().status, "available");
  await restored.check();
  assert.equal(f.calls(), 1);
  f.advance(CHECK_INTERVAL_MS);
  f.setRequest(() => response());
  await restored.check();
  assert.equal(f.calls(), 2);
  const upgraded = await createUpdateService({ ...f.options, currentVersion: "0.5.0" });
  t.after(() => upgraded.dispose());
  assert.equal(upgraded.snapshot().status, "current");
});

test("claims each reminder once, persists skip and allows later versions", async (t) => {
  const f = await fixture(t);
  await f.service.check();
  const claims = await Promise.all([f.service.dispatch({ action: "claim" }), f.service.dispatch({ action: "claim" })]);
  assert.deepEqual(claims.map(({ claimed }) => claimed), [true, false]);
  await f.service.dispatch({ action: "later", version: "0.5.0" });
  assert.equal(f.service.snapshot().notify, false);
  f.advance(CHECK_INTERVAL_MS);
  assert.equal(f.service.snapshot().notify, true);
  await f.service.dispatch({ action: "skip", version: "0.5.0" });
  const restored = await createUpdateService(f.options);
  t.after(() => restored.dispose());
  assert.equal(restored.snapshot().notify, false);
  f.setRequest(() => response(release("0.6.0")));
  await restored.check();
  assert.equal(restored.snapshot().notify, true);
  await assert.rejects(restored.dispatch({ action: "skip", version: "0.5.0" }), /changed/);
});

test("snoozing an older version does not hide a newly published version", async (t) => {
  const f = await fixture(t);
  await f.service.check();
  await f.service.dispatch({ action: "later", version: "0.5.0" });
  f.advance(61_000);
  f.setRequest(() => response(release("0.6.0")));
  await f.service.check({ manual: true });
  assert.equal(f.service.snapshot().notify, true);
});

test("a manual result consumes its automatic reminder without hiding the available release", async (t) => {
  const f = await fixture(t);
  const result = await f.service.dispatch({ action: "check" });
  assert.equal(result.status, "available");
  assert.equal(result.notify, false);
  assert.equal((await f.service.dispatch({ action: "claim" })).claimed, false);
});

test("concurrent background snapshot and claim during manual check never steal claimed=true", async (t) => {
  const f = await fixture(t);
  let resolveFetch;
  f.setRequest(() => new Promise((resolve) => { resolveFetch = resolve; }));

  const manual = f.service.dispatch({ action: "check" });
  assert.equal(f.service.snapshot().checking, true);
  resolveFetch(response());

  // Stop inside check()'s enqueue() right after status/release update while persist() is in flight.
  for (let i = 0; i < 64 && f.service.snapshot().status !== "available"; i++) await Promise.resolve();
  const midPersist = f.service.snapshot();
  assert.equal(midPersist.status, "available");
  assert.equal(midPersist.checking, true);
  assert.equal(midPersist.notify, false, "manual check must atomically suppress notify before persist()");

  const bgClaim = f.service.dispatch({ action: "claim" });
  const [manualResult, bgClaimResult] = await Promise.all([manual, bgClaim]);
  assert.equal(bgClaimResult.claimed, false, "background poll claim must never steal a manual check reminder");
  assert.equal(manualResult.status, "available");
  assert.equal(manualResult.notify, false);
});

test("manual check coalescing onto an in-flight automatic check still suppresses background claim", async (t) => {
  const f = await fixture(t);
  let resolveFetch;
  f.setRequest(() => new Promise((resolve) => { resolveFetch = resolve; }));

  const auto = f.service.check();
  const manual = f.service.dispatch({ action: "check" });
  assert.equal(f.calls(), 1);
  resolveFetch(response());

  for (let i = 0; i < 64 && f.service.snapshot().status !== "available"; i++) await Promise.resolve();
  const midPersist = f.service.snapshot();
  assert.equal(midPersist.status, "available");
  assert.equal(midPersist.checking, true);
  assert.equal(midPersist.notify, false);

  const bgClaim = f.service.dispatch({ action: "claim" });
  const [, manualResult, bgClaimResult] = await Promise.all([auto, manual, bgClaim]);
  assert.equal(bgClaimResult.claimed, false);
  assert.equal(manualResult.notify, false);

  // Coalescing during an automatic check's in-flight persist() still preempts a queued background claim.
  const f3 = await fixture(t);
  let resolveAutoPersistFetch;
  f3.setRequest(() => new Promise((resolve) => { resolveAutoPersistFetch = resolve; }));
  const autoMid = f3.service.check();
  resolveAutoPersistFetch(response());
  for (let i = 0; i < 64 && f3.service.snapshot().status !== "available"; i++) await Promise.resolve();
  assert.equal(f3.service.snapshot().checking, true);
  const bgMidClaim = f3.service.dispatch({ action: "claim" });
  const manualMid = f3.service.dispatch({ action: "check" });
  const [, manualMidResult, bgMidClaimResult] = await Promise.all([autoMid, manualMid, bgMidClaim]);
  assert.equal(bgMidClaimResult.claimed, false);
  assert.equal(manualMidResult.notify, false);

  // A manual check during cooldown still consumes an un-notified release discovered earlier.
  const f2 = await fixture(t);
  await f2.service.check();
  assert.equal(f2.service.snapshot().notify, true);
  const cooled = await f2.service.dispatch({ action: "check" });
  assert.equal(f2.calls(), 1);
  assert.equal(cooled.notify, false);
  assert.equal((await f2.service.dispatch({ action: "claim" })).claimed, false);
});

async function loadUpdateClient({ fetchImpl }) {
  const source = await readFile(new URL("../runtime/openquantum/web-updates/client.js", import.meta.url), "utf8");
  let plugin;
  const visibilityListeners = new Set();
  const slots = new Map();
  const cleanups = [];
  const doc = {
    hidden: false,
    createElement: () => ({ dataset: {}, textContent: "", remove() {} }),
    head: { appendChild() {} },
    addEventListener(type, fn) { if (type === "visibilitychange") visibilityListeners.add(fn); },
    removeEventListener(type, fn) { if (type === "visibilitychange") visibilityListeners.delete(fn); },
  };
  runInNewContext(source, {
    AbortController,
    document: doc,
    fetch: fetchImpl,
    setInterval: () => 1,
    clearInterval: () => {},
    __ModuleLoader__: {
      load({ factory }) {
        plugin = factory((name) => {
          assert.equal(name, "react");
          return {
            Fragment: "fragment",
            createElement: (type, props, ...children) => ({ type, props, children }),
            useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
          };
        });
      },
    },
  });
  plugin.apply({
    locale: { bind: () => (key) => key, subscribe: () => () => {}, getSnapshot: () => ({ active: "en" }) },
    slots: {
      inject: (_name, register) => register(),
      register: (entry, component) => { slots.set(entry.name, component); return () => slots.delete(entry.name); },
    },
    effect: (fn) => { cleanups.push(fn()); },
  });
  const findNodes = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) findNodes(child, pred, out);
    return out;
  };
  const renderDetails = () => slots.get("settings.section")({});
  const renderFooter = () => slots.get("sidebar.footer.action")();
  const statusText = () => findNodes(renderDetails(), (n) => n.props?.role === "status")[0].children.join("");
  const versionText = () => findNodes(renderDetails(), (n) => n.props?.className === "oq-update-version")[0].children.join("");
  const checkButton = () => findNodes(renderDetails(), (n) => n.type === "button")[0];
  const isNoticeOpen = () => findNodes(renderFooter(), (n) => n.type === "aside").length > 0;
  const triggerPoll = () => Promise.all([...visibilityListeners].map((fn) => fn()));
  const dispose = () => cleanups.forEach((fn) => fn());
  return { statusText, versionText, checkButton, isNoticeOpen, triggerPoll, dispose };
}

test("web updates client rejects delayed poll responses from a retired Host instance", async (t) => {
  const snap = (overrides) => ({
    currentVersion: "0.4.0", channel: "stable", status: "available", checking: false,
    automatic: true, automaticAllowed: true, lastCheckedAt: 0, release: release("0.5.0"),
    skippedVersion: null, instanceId: "inst-1", revision: 0, desktopCheck: 0, notify: false,
    ...overrides,
  });
  const pending = [];
  const commands = [];
  const client = await loadUpdateClient({
    fetchImpl: (_url, init) => {
      const cmd = JSON.parse(init.body);
      commands.push(cmd);
      return new Promise((resolve) => pending.push({ cmd, resolve: (value) => resolve({ ok: true, json: async () => value }) }));
    },
  });
  t.after(() => client.dispose());

  // 1. Initial poll establishes inst-1 @ rev 0.
  assert.equal(pending.length, 1);
  pending.shift().resolve(snap({ instanceId: "inst-1", revision: 0 }));
  await new Promise(setImmediate);
  assert.equal(client.versionText(), "OpenQuantum 0.4.0");
  assert.equal(client.statusText(), "available");

  // 2. Start a second poll() whose response from inst-1 is delayed across a Host restart.
  const delayedPoll = client.triggerPoll();
  assert.equal(pending.length, 1);
  const stalePollReq = pending.shift();
  assert.deepEqual(stalePollReq.cmd, { action: "snapshot" });

  // 3. Host restarts as inst-2 (upgraded to 0.5.0) and manual check completes first.
  client.checkButton().props.onClick();
  assert.equal(pending.length, 1);
  const inst2Action = pending.shift();
  assert.deepEqual(inst2Action.cmd, { action: "check" });
  inst2Action.resolve(snap({ instanceId: "inst-2", revision: 0, currentVersion: "0.5.0", status: "current", desktopCheck: 0 }));
  await new Promise(setImmediate);
  assert.equal(client.versionText(), "OpenQuantum 0.5.0");
  assert.equal(client.statusText(), "current");

  // 4. Delayed poll() from retired inst-1 finally arrives with stale status, desktopCheck, and notify=true.
  stalePollReq.resolve(snap({ instanceId: "inst-1", revision: 1, currentVersion: "0.4.0", status: "available", desktopCheck: 3, notify: true }));
  await delayedPoll;
  await new Promise(setImmediate);

  assert.equal(client.versionText(), "OpenQuantum 0.5.0", "retired inst-1 must not overwrite newer inst-2 version");
  assert.equal(client.statusText(), "current", "retired inst-1 must not overwrite newer inst-2 status");
  assert.equal(client.isNoticeOpen(), false, "rejected retired poll must not open update notice");
  assert.deepEqual(commands.filter((c) => c.action === "claim"), [], "rejected retired poll must not send claim");

  // 5. Next poll on inst-2 with unchanged desktopCheck=0 confirms desktopCheck was not corrupted by inst-1.
  const freshPoll = client.triggerPoll();
  pending.shift().resolve(snap({ instanceId: "inst-2", revision: 1, currentVersion: "0.5.0", status: "current", desktopCheck: 0 }));
  await freshPoll;
  assert.equal(client.isNoticeOpen(), false);

  // 6. Fresh client: delayed initial poll from never-seen inst-1 arriving after inst-2 action is also rejected.
  const pending2 = [];
  const commands2 = [];
  const freshClient = await loadUpdateClient({
    fetchImpl: (_url, init) => {
      const cmd = JSON.parse(init.body);
      commands2.push(cmd);
      return new Promise((resolve) => pending2.push({ cmd, resolve: (value) => resolve({ ok: true, json: async () => value }) }));
    },
  });
  t.after(() => freshClient.dispose());
  const firstPoll = pending2.shift(); // seq=1 to inst-1 (delayed)
  freshClient.checkButton().props.onClick();
  const secondAction = pending2.shift(); // seq=2 to inst-2 (arrives first)
  secondAction.resolve(snap({ instanceId: "inst-2", revision: 0, currentVersion: "0.5.0", status: "current" }));
  await new Promise(setImmediate);
  assert.equal(freshClient.versionText(), "OpenQuantum 0.5.0");
  firstPoll.resolve(snap({ instanceId: "inst-1", revision: 0, currentVersion: "0.4.0", status: "available", notify: true }));
  await new Promise(setImmediate);
  assert.equal(freshClient.versionText(), "OpenQuantum 0.5.0");
  assert.equal(freshClient.statusText(), "current");
  assert.deepEqual(commands2.filter((c) => c.action === "claim"), []);

  // 7. Same instance: an earlier-started check() resolving with a higher revision still updates after a faster poll().
  freshClient.checkButton().props.onClick();
  const slowAction = pending2.shift(); // seq=3
  const quickPoll = freshClient.triggerPoll();
  const fastPollReq = pending2.shift(); // seq=4
  fastPollReq.resolve(snap({ instanceId: "inst-2", revision: 1, currentVersion: "0.5.0", status: "current", checking: true }));
  await quickPoll;
  assert.equal(freshClient.statusText(), "checking");
  slowAction.resolve(snap({ instanceId: "inst-2", revision: 2, currentVersion: "0.5.0", status: "available", checking: false, release: release("0.6.0") }));
  await new Promise(setImmediate);
  assert.equal(freshClient.statusText(), "available");
});

test("read-only state still permits discovery and a single in-memory reminder", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "oq-updates-readonly-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // A directory cannot be replaced by the state writer, independent of UID permissions.
  const service = await createUpdateService({ currentVersion: "0.4.0", statePath: dir, request: () => response() });
  t.after(() => service.dispose());
  assert.equal((await service.check()).status, "available");
  assert.equal((await service.dispatch({ action: "claim" })).claimed, true);
  assert.equal((await service.dispatch({ action: "claim" })).claimed, false);
  await assert.rejects(service.dispatch({ action: "automatic", enabled: false }));
  assert.equal(service.snapshot().automatic, true);
});

test("automatic checking can be disabled while manual checks remain usable", async (t) => {
  const f = await fixture(t, { automatic: false });
  await f.service.check();
  assert.equal(f.calls(), 0);
  await f.service.check({ manual: true });
  assert.equal(f.calls(), 1);
  assert.equal(f.service.snapshot().notify, false);
  const enabled = await createUpdateService({ ...f.options, automatic: true });
  t.after(() => enabled.dispose());
  await enabled.dispatch({ action: "automatic", enabled: false });
  f.advance(CHECK_INTERVAL_MS);
  await enabled.check();
  assert.equal(f.calls(), 1);
  await enabled.dispatch({ action: "automatic", enabled: true });
  await enabled.check();
  assert.equal(f.calls(), 2);
  assert.throws(() => enabled.dispatch({ action: "check", feedUrl: "https://attacker.invalid" }), /Invalid/);
});

test("missing releases and network failures never report a successful current-version check", async (t) => {
  const f = await fixture(t);
  f.setRequest(() => new Response(null, { status: 404 }));
  assert.equal((await f.service.check()).status, "unpublished");
  f.advance(CHECK_INTERVAL_MS);
  f.setRequest(() => response());
  await f.service.check();
  f.advance(CHECK_INTERVAL_MS);
  f.setRequest(() => { throw new Error("offline secret should not escape"); });
  const failed = await f.service.check();
  assert.equal(failed.status, "error");
  assert.equal(failed.release.version, "0.5.0");
  assert.equal(failed.notify, false);
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
  const restored = await createUpdateService(f.options);
  t.after(() => restored.dispose());
  assert.equal(restored.snapshot().status, "error");
});

test("aborts timed-out checks and pending requests when the Host unloads", async (t) => {
  const f = await fixture(t, { timeoutMs: 15 });
  let aborted = 0;
  f.setRequest((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => { aborted++; reject(signal.reason); }, { once: true });
  }));
  assert.equal((await f.service.check()).status, "error");
  assert.equal(aborted, 1);
  f.advance(CHECK_INTERVAL_MS);
  const pending = f.service.check();
  await f.service.dispose();
  await pending;
  assert.equal(aborted, 2);
});

test("recovers damaged optional state and validates preference writes", async (t) => {
  const f = await fixture(t);
  await writeFile(f.options.statePath, "{damaged");
  const restored = await createUpdateService(f.options);
  t.after(() => restored.dispose());
  assert.equal(restored.snapshot().status, "idle");
  await restored.check();
  assert.equal(restored.snapshot().status, "available");
  await assert.rejects(restored.dispatch({ action: "automatic", enabled: "yes" }), /preference/);
});

function commandRequest(body = {}, headers = {}, method = "POST") {
  return { method, headers: { host: "localhost:3000", origin: "http://localhost:3000", "sec-fetch-site": "same-origin", "content-type": "application/json", ...headers },
    async *[Symbol.asyncIterator]() { yield typeof body === "string" ? body : JSON.stringify(body); } };
}
async function invoke(handler, request) {
  const result = {};
  await handler(request, { writeHead(status, headers) { Object.assign(result, { status, headers }); }, end(body) { result.body = JSON.parse(body); } });
  return result;
}

test("bounded routes reject cross-origin, oversized and arbitrary commands before dispatch", async (t) => {
  const f = await fixture(t);
  const handler = createUpdateHandler(f.service, { requestRejection: () => undefined });
  const cases = [
    [commandRequest({}, {}, "GET"), 405], [commandRequest({}, { origin: "https://evil.example" }), 403],
    [commandRequest({}, { "sec-fetch-site": "cross-site" }), 403], [commandRequest({}, { "content-type": "text/plain" }), 415],
    [commandRequest("x".repeat(1025)), 413], [commandRequest("not JSON"), 400],
    [commandRequest({ action: "install" }), 400], [commandRequest({ action: "check", feedUrl: "https://evil.example" }), 400],
  ];
  for (const [request, status] of cases) assert.equal((await invoke(handler, request)).status, status);
  assert.equal(f.calls(), 0);
  const good = await invoke(handler, commandRequest({ action: "check" }));
  assert.equal(good.body.status, "available");
  assert.equal(good.headers["cache-control"], "no-store");
});


test("release publication reuses all CI gates and only uploads a matching stable manifest", async () => {
  const workflow = parse(await readFile(new URL("../.github/workflows/release-updates.yml", import.meta.url), "utf8"));
  const ci = parse(await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
  assert.deepEqual(workflow.on.release.types, ["published"]);
  assert.match(workflow.jobs.verify.if, /!github.event.release.prerelease/);
  assert.equal(workflow.jobs.verify.uses, "./.github/workflows/ci.yml");
  assert.ok(Object.hasOwn(ci.on, "workflow_call"));
  assert.equal(workflow.jobs["verify-sdk"].if, workflow.jobs.verify.if);
  assert.equal(workflow.jobs["verify-sdk"].uses, "./.github/workflows/sdk-checks.yml");
  assert.equal(workflow.jobs["verify-sdk"].with.targets, "tropidist,stgrape,braket");
  assert.deepEqual(workflow.jobs.publish.needs, ["verify", "verify-sdk"]);
  assert.deepEqual(Object.keys(ci.jobs), ["quality", "desktop-source-install", "container-smoke"]);
  assert.equal(workflow.permissions.contents, "read");
  assert.equal(workflow.jobs.publish.permissions.contents, "write");
});
