import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFile, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import WebSocket from "ws";

import { prepareOpenQuantumHarnessHome } from "../scripts/lib/prepare-harness-home.mjs";
import { harnessHttpCookie, redactHarnessLaunchTokens } from "../scripts/lib/harness-http-auth.mjs";
import {
  createCapabilitySettingsHandler,
  createDefaultModelHandler,
} from "../runtime/openquantum/web-capabilities/index.mjs";
import { createLearningHandler } from "../runtime/openquantum/web-learning/index.mjs";
import { apply as applyUpdates, createUpdateHandler } from "../runtime/openquantum/web-updates/index.mjs";
import { createDoctorHandler, resolveDoctorSkillRoot } from "../src/settings/desktop/host.mjs";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("custom handlers fail closed when Harness authentication is not supplied", async () => {
  const dispatch = () => assert.fail("unauthenticated request reached the application");
  for (const handler of [
    createCapabilitySettingsHandler({ dispatch }),
    createDefaultModelHandler({ agentDefaultModel: { currentSelection: dispatch, saveSelection: dispatch } }),
    createLearningHandler({ dispatch, openUi: dispatch }),
    createUpdateHandler({ dispatch }),
    createDoctorHandler({ root: process.cwd(), collect: dispatch }),
  ]) {
    let status;
    await handler({
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" },
      [Symbol.asyncIterator]() { assert.fail("unauthenticated request body was read"); },
    }, { writeHead(value) { status = value; }, end() {} });
    assert.equal(status, 401);
  }
});

test("real Harness cookies protect settings and preparation from a different working directory", { timeout: 60_000 }, async (t) => {
  const projectRoot = fileURLToPath(new URL("..", import.meta.url));
  const sandbox = await mkdtemp(path.join(await realpath(tmpdir()), "oq-route-auth-"));
  const harnessHome = path.join(sandbox, "dsh");
  let child;
  let logs = "";
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      await exited;
      clearTimeout(timer);
    }
    await rm(sandbox, { recursive: true, force: true });
  });
  await prepareOpenQuantumHarnessHome({ projectRoot, harnessHome });
  // Use the real Desktop capability Host inside an isolated Web Host. This
  // exercises its Application and credential channel without launching Electron,
  // creating a Session, installing an SDK or starting an MCP/Model request.
  await appendFile(path.join(harnessHome, "cordis.patch.yml"), `
- insert:
    - id: openquantum-capability-host
      name: '@openquantum/harness-capability-host'
      inject: [credentials, webServer, connection]
`);
  // All update state is temporary; no check is requested and fallback is loopback.
  const updateState = path.join(harnessHome, "updates/openquantum.json");
  await mkdir(path.dirname(updateState), { recursive: true });
  await writeFile(updateState, JSON.stringify({ schemaVersion: 1, automatic: false, lastCheckedAt: Date.now(), lastCheckStatus: "unpublished" }));
  await writeFile(path.join(harnessHome, "settings.yaml"), "agent-default-model:\n  provider: legacy-provider\n  model: legacy-model\n  reasoningEffort: high\n");
  const reserved = createServer();
  reserved.listen(0, "127.0.0.1");
  await once(reserved, "listening");
  const port = reserved.address().port;
  await new Promise((resolve) => reserved.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [path.join(projectRoot, "node_modules/@deepseek-ai/dsh/lib/bin.js"), "web", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: sandbox,
    env: {
      ...process.env, DSH_HOME: harnessHome, DSH_TELEMETRY_DISABLED: "1", DSH_TELEMETRY_MODE: "DISABLED",
      OPENQUANTUM_LEARNING_DIR: path.join(sandbox, "classrooms"),
      OPENQUANTUM_DISABLE_QISKIT_MCP: "1", OPENQUANTUM_UPDATE_CHECK: "0",
      OPENQUANTUM_UPDATE_FEED_URL: "https://127.0.0.1:1/fixture",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk) => { logs = (logs + chunk).slice(-30_000); };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  const diagnostics = () => redactHarnessLaunchTokens(logs);
  let cookie;
  const deadline = Date.now() + 40_000;
  while (!cookie && Date.now() < deadline) {
    if (child.exitCode !== null) assert.fail(`Harness exited during startup: ${diagnostics()}`);
    try { cookie = await harnessHttpCookie(base, logs); } catch { await delay(100); }
  }
  assert.ok(cookie, `Harness did not start: ${diagnostics()}`);
  const invalidCookie = cookie.replace(/=[^;]*/g, "=invalid");
  // Cover the transport itself, including static files and the native downlink.
  for (const route of ["/", "/plugins/modules/client.js", "/api/llm.models", "/openquantum/settings"]) {
    const response = await fetch(`${base}${route}`);
    assert.equal(response.status, 401, route);
    await response.arrayBuffer();
  }
  const upgradeStatus = headers => new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace("http:", "ws:")}/api/events.mux`, { headers, handshakeTimeout: 3000 });
    socket.once("open", () => { socket.close(); resolve(101); });
    socket.once("unexpected-response", (_request, response) => { response.resume(); socket.terminate(); resolve(response.statusCode); });
    socket.once("error", reject);
  });
  assert.equal(await upgradeStatus({}), 401);
  assert.equal(await upgradeStatus({ cookie: "invalid" }), 401);
  assert.equal(await upgradeStatus({ cookie, origin: "https://foreign.example" }), 403);
  assert.equal(await upgradeStatus({ cookie, origin: base }), 101);

  const endpoints = [
    ["/openquantum/api/capabilities", { action: "snapshot" }],
    ["/openquantum/api/channels", { action: "snapshot" }],
    ["/openquantum/api/runtime-readiness", { action: "snapshot" }],
    ["/openquantum/api/default-model", { action: "get" }],
    ["/openquantum/api/learning", { action: "list" }],
    ["/openquantum/api/updates", { action: "snapshot" }],
    ["/openquantum/api/preparation", { action: "snapshot" }],
    ["/openquantum/api/preparation", { action: "credential.field.prepare", id: "pasqal_cloud", field: "PASQAL_AUTH_TOKEN", operation: "set" }],
    ["/openquantum/api/oq-doctor", { action: "snapshot" }],
  ];
  const request = (endpoint, command, headers = {}) => fetch(`${base}${endpoint}`, {
    method: "POST", headers: { "content-type": "application/json", origin: base, ...headers },
    body: JSON.stringify(command), signal: AbortSignal.timeout(5000),
  });
  for (const [endpoint, command] of endpoints) {
    for (const headers of [{}, { cookie: invalidCookie }]) {
      const response = await request(endpoint, command, headers);
      assert.equal(response.status, 401, `${endpoint}: ${diagnostics()}`);
      await response.arrayBuffer();
    }
    const response = await request(endpoint, command, { cookie });
    assert.equal(response.status, 200, `${endpoint} ${command.action}: ${response.status === 200 ? "" : await response.clone().text()}\n${diagnostics()}`);
    const result = await response.json();
    if (command.action === "credential.field.prepare") {
      assert.equal(typeof result.nonce, "string");
      assert.equal(result.algorithm, "RSA-OAEP-256");
      assert.equal(result.encryption, "A256GCM");
      assert.equal(result.publicKey.kty, "RSA");
      assert.equal(result.publicKey.d, undefined, "only the public encryption key crosses the route");
    }
    if (endpoint === "/openquantum/api/default-model") {
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(result.provider, "legacy-provider");
      assert.equal(result.model, "legacy-model");
      assert.match(result.revision, /^[a-f0-9]{16}$/);
    }
    if (endpoint === "/openquantum/api/oq-doctor") {
      assert.equal(result.schemaVersion, 1);
      assert.equal(result.toolchains.node.available, true);
      assert.equal(typeof result.toolchains.uv.available, "boolean");
      assert.equal(typeof result.toolchains.julia.available, "boolean");
      assert.equal(typeof result.toolchains.lean.available, "boolean");
      assert.equal(typeof result.config.cacheRoot, "string");
    }
    const foreign = await request(endpoint, command, { cookie, origin: "https://foreign.example" });
    assert.equal(foreign.status, 403, endpoint);
    await foreign.arrayBuffer();
  }
  // The attack's write path must reject before registration; use a deliberately
  // invalid command so even a regression cannot change the project fixture.
  for (const action of ["mcp.register", "mcp.update"]) {
    const rejected = await request(endpoints[0][0], { action });
    assert.equal(rejected.status, 401);
    await rejected.arrayBuffer();
  }
  for (const headers of [{}, { cookie: invalidCookie }]) {
    const rejected = await fetch(`${base}/openquantum/api/preparation`, {
      method: "POST", headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ action: "snapshot" }), signal: AbortSignal.timeout(5000),
    });
    assert.equal(rejected.status, 401);
    await rejected.arrayBuffer();
  }
  const forwarded = await fetch(`${base}/openquantum/api/preparation`, {
    method: "POST", headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ action: "snapshot" }), signal: AbortSignal.timeout(5000),
  });
  assert.equal(forwarded.status, 200, diagnostics());
  assert.ok(Array.isArray((await forwarded.json()).services));
  const badDoctor = await request("/openquantum/api/oq-doctor", { action: "mutate" }, { cookie });
  assert.equal(badDoctor.status, 400, diagnostics());
  await badDoctor.arrayBuffer();

  // Verify bounded default-model writes, validation, clearing, and CSRF/auth protection.
  const unauthSet = await request("/openquantum/api/default-model", { action: "set", provider: "attacker", model: "evil" });
  assert.equal(unauthSet.status, 401, diagnostics());
  await unauthSet.arrayBuffer();
  const foreignSet = await request("/openquantum/api/default-model", { action: "set", provider: "attacker", model: "evil" }, { cookie, origin: "https://foreign.example" });
  assert.equal(foreignSet.status, 403, diagnostics());
  await foreignSet.arrayBuffer();
  for (const invalidCommand of [
    null,
    [],
    "get",
    { action: "unknown" },
    { action: "get", extra: true },
    { action: "set", provider: "openai", model: "" },
    { action: "set", provider: "", model: "gpt-4o" },
    { action: "set", provider: "   ", model: "   " },
    { action: "set", provider: "openai", model: "gpt-4o", reasoningEffort: "high" },
    { action: "set", provider: "openai\n", model: "gpt-4o" },
    { action: "set", provider: "p".repeat(257), model: "gpt-4o" },
  ]) {
    const invalidRes = await request("/openquantum/api/default-model", invalidCommand, { cookie });
    assert.equal(invalidRes.status, 400, `${JSON.stringify(invalidCommand)}: ${diagnostics()}`);
    assert.equal(invalidRes.headers.get("cache-control"), "no-store");
    await invalidRes.arrayBuffer();
  }
  const unknownProviderRes = await request("/openquantum/api/default-model", { action: "set", provider: "nonexistent-provider", model: "fake-model" }, { cookie });
  assert.equal(unknownProviderRes.status, 400, diagnostics());
  await unknownProviderRes.arrayBuffer();
  const unknownModelRes = await request("/openquantum/api/default-model", { action: "set", provider: "openquantum-public", model: "unlisted-model" }, { cookie });
  assert.equal(unknownModelRes.status, 400, diagnostics());
  await unknownModelRes.arrayBuffer();
  const staleRevRes = await request("/openquantum/api/default-model", { action: "set", provider: "openquantum-public", model: "kimi-k2.7-code", expectedRevision: "0000000000000000" }, { cookie });
  assert.equal(staleRevRes.status, 409, diagnostics());
  await staleRevRes.arrayBuffer();
  const setRes = await request("/openquantum/api/default-model", { action: "set", provider: "openquantum-public", model: "kimi-k2.7-code" }, { cookie });
  assert.equal(setRes.status, 200, diagnostics());
  assert.equal(setRes.headers.get("cache-control"), "no-store");
  const setBody = await setRes.json();
  assert.equal(setBody.provider, "openquantum-public");
  assert.equal(setBody.model, "kimi-k2.7-code");
  assert.match(setBody.revision, /^[a-f0-9]{16}$/);
  const getAfterSet = await request("/openquantum/api/default-model", { action: "get" }, { cookie });
  assert.equal(getAfterSet.status, 200, diagnostics());
  assert.deepEqual(await getAfterSet.json(), setBody);
  const persistedSettings = await readFile(path.join(harnessHome, "settings.yaml"), "utf8");
  assert.match(persistedSettings, /agent-default-model:/);
  assert.match(persistedSettings, /provider:\s*openquantum-public/);
  assert.match(persistedSettings, /model:\s*kimi-k2\.7-code/);
  assert.doesNotMatch(persistedSettings, /reasoningEffort:/);
  const clearRes = await request("/openquantum/api/default-model", { action: "set", provider: "", model: "", expectedRevision: setBody.revision }, { cookie });
  assert.equal(clearRes.status, 200, diagnostics());
  const clearBody = await clearRes.json();
  assert.equal(clearBody.provider, "");
  assert.equal(clearBody.model, "");
  assert.match(clearBody.revision, /^[a-f0-9]{16}$/);
  const getAfterClear = await request("/openquantum/api/default-model", { action: "get" }, { cookie });
  assert.equal(getAfterClear.status, 200, diagnostics());
  assert.deepEqual(await getAfterClear.json(), clearBody);
  const forwardedDefaultModel = await fetch(`${base}/openquantum/api/default-model`, {
    method: "POST", headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ action: "get" }), signal: AbortSignal.timeout(5000),
  });
  assert.equal(forwardedDefaultModel.status, 200, diagnostics());
  assert.deepEqual(await forwardedDefaultModel.json(), clearBody);

  const state = JSON.parse(await readFile(updateState, "utf8"));
  assert.equal(state.automatic, false);
});

test("OpenQuantum update registration leaves the original Desktop update route untouched", async (t) => {
  const home = await mkdtemp(path.join(await realpath(tmpdir()), "oq-update-route-"));
  const previous = { DSH_HOME: process.env.DSH_HOME, OPENQUANTUM_UPDATE_CHECK: process.env.OPENQUANTUM_UPDATE_CHECK };
  process.env.DSH_HOME = home;
  process.env.OPENQUANTUM_UPDATE_CHECK = "0";
  let pending, dispose;
  t.after(async () => {
    await dispose?.();
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(home, { recursive: true, force: true });
  });
  const routes = [];
  applyUpdates({
    connection: { requestRejection: () => undefined },
    webServer: { register(route) { routes.push(route.path); return () => {}; } },
    effect(callback) { pending = callback(); },
  });
  dispose = await pending;
  assert.deepEqual(routes, ["/openquantum/api/updates"]);
});

test("doctor handler resolves OPENQUANTUM_SKILL_SUITE_DIR and coalesces concurrent probes", async () => {
  const root = "/tmp/oq-root";
  assert.equal(resolveDoctorSkillRoot(root, {}), path.join(root, "dist/skills-suite/skills/oq-mode"));
  assert.equal(resolveDoctorSkillRoot(root, { OPENQUANTUM_SKILL_SUITE_DIR: "custom/skills" }), path.resolve(root, "custom/skills/oq-mode"));
  assert.equal(resolveDoctorSkillRoot(root, { OPENQUANTUM_SKILL_SUITE_DIR: "/abs/suite/oq-mode" }), path.resolve("/abs/suite/oq-mode"));
  assert.equal(resolveDoctorSkillRoot(root, { OPENQUANTUM_SKILL_SUITE_DIR: "bad\x00dir" }), path.join(root, "dist/skills-suite/skills/oq-mode"));

  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const seenRoots = [];
  const handler = createDoctorHandler({
    root,
    requestRejection: () => undefined,
    env: { OPENQUANTUM_SKILL_SUITE_DIR: "custom/skills" },
    collect: async ({ skillRoot }) => {
      calls += 1;
      seenRoots.push(skillRoot);
      await gate;
      return {
        schemaVersion: 1,
        platform: "darwin-arm64",
        toolchains: { node: { available: true, version: "v24.14.1" } },
        config: { cacheRoot: "/tmp/cache", cacheSource: "default", configExists: false },
        catalog: { capabilitiesCount: 202, bundledEnvsCount: 110, preparedEnvsCount: 1 },
      };
    },
  });
  const makeReq = () => ({
    method: "POST",
    headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: "snapshot" })); },
  });
  const makeRes = () => {
    const out = {};
    return {
      out,
      writeHead(status) { out.status = status; },
      end(body) { out.body = JSON.parse(body); },
    };
  };
  const r1 = makeRes();
  const r2 = makeRes();
  const p1 = handler(makeReq(), r1);
  const p2 = handler(makeReq(), r2);
  release();
  await Promise.all([p1, p2]);
  assert.equal(calls, 1, "concurrent doctor requests must share one in-flight probe");
  assert.deepEqual(seenRoots, [path.resolve(root, "custom/skills/oq-mode")]);
  assert.equal(r1.out.status, 200);
  assert.equal(r2.out.status, 200);
  assert.equal(r1.out.body.catalog.capabilitiesCount, 202);
});
