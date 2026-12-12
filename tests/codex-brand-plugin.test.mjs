import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

import { buildCodexBrandPlugin } from "../scripts/build-codex-brand-plugin.mjs";
import { createCredentialEntryServer } from "../runtime/codex-brand/credential-entry.mjs";
import { startBrandPreview } from "../runtime/codex-brand/preview.mjs";
import { createBrandMcpServer, OPENER, SETTINGS_TOOL } from "../runtime/codex-brand/server.mjs";
import { createBrandState } from "../runtime/codex-brand/state.mjs";
import { resolveRuntimePaths } from "../src/skill-suite/runtime/paths.mjs";
import { EXPECTED_TOP_LEVEL_SKILLS, verifySkillSuiteRelease } from "../src/skill-suite/packager/verify-release.mjs";

function makeMemoryKeyring() {
  const store = new Map();
  return {
    available: true,
    async describe(ref) { return { configured: store.has(ref), available: true }; },
    async set(ref, value) { store.set(ref, value); },
    async remove(ref) { store.delete(ref); },
    _store: store,
  };
}

function makeFakeDom({ hash, fetchImpl, windowOpenImpl = () => null }) {
  class FakeNode {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.attributes = new Map();
      this.children = [];
      this.dataset = {};
      this.listeners = new Map();
      this.className = "";
      this.textContent = "";
      this.value = "";
      this.disabled = false;
      this.selected = false;
      this.validity = { badInput: false };
      this.classList = {
        toggle: (name, force) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          if (force) set.add(name);
          else set.delete(name);
          this.className = [...set].join(" ");
        },
      };
    }
    setAttribute(k, v) {
      if (k === "disabled") this.disabled = true;
      this.attributes.set(k, String(v));
    }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    dispatch(type, event = {}) {
      for (const fn of this.listeners.get(type) ?? []) {
        fn({ target: this, preventDefault() {}, ...event });
      }
    }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    findAll(pred, out = []) {
      if (pred(this)) out.push(this);
      for (const child of this.children) {
        if (child instanceof FakeNode) child.findAll(pred, out);
      }
      return out;
    }
  }

  const appRoot = new FakeNode("div");
  appRoot.setAttribute("id", "app");
  const content = new FakeNode("main");
  content.setAttribute("id", "content");
  const notice = new FakeNode("div");
  notice.setAttribute("id", "notice");
  const refresh = new FakeNode("button");
  refresh.setAttribute("id", "refresh");
  const githubLink = new FakeNode("a");
  githubLink.setAttribute("id", "github-link");
  const navButtons = ["overview", "capabilities", "policy"].map((tab) => {
    const btn = new FakeNode("button");
    btn.dataset.tab = tab;
    return btn;
  });

  const byId = new Map([
    ["#app", appRoot],
    ["#content", content],
    ["#notice", notice],
    ["#refresh", refresh],
    ["#github-link", githubLink],
  ]);

  const doc = {
    createElement: (tag) => new FakeNode(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    querySelector: (sel) => byId.get(sel) ?? null,
    querySelectorAll: (sel) => (sel === "nav button" ? navButtons : []),
  };

  const loc = { hostname: "127.0.0.1", pathname: "/", hash };
  const win = {
    location: loc,
    history: { replaceState: (_s, _t, url) => { loc.hash = ""; loc.pathname = url; } },
    open: windowOpenImpl,
    document: doc,
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: fetchImpl,
    setTimeout,
    clearTimeout,
    URL,
    console,
  };
  win.window = win;
  win.parent = win;
  return { win, doc, content, notice, navButtons, refresh };
}

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("Layer 2 Codex Brand MCP exposes 0 model-visible tools, shares ~/.openquantum/ state with Layer 1 oq.mjs, and isolates secrets", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-codex-brand-test-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  const built = await buildCodexBrandPlugin({ output: path.join(tmp, "dist") });
  const installedPlugin = path.join(tmp, "installed-plugin");
  await fs.cp(built.pluginRoot, installedPlugin, { recursive: true });

  // 1. Plugin skills pass all 7 Layer 1 release gates (5 explicit-only skills) and notices cover oq.mjs packages (incl. yaml).
  const suiteCheck = await verifySkillSuiteRelease(path.join(installedPlugin, "skills"));
  assert.equal(suiteCheck.verified, true);
  assert.deepEqual(suiteCheck.topLevelSkills, [...EXPECTED_TOP_LEVEL_SKILLS]);
  assert.ok(built.release.bundledPackages.includes("yaml"), "Root release.json must include yaml bundled in oq.mjs");
  const rootNotices = await fs.readFile(path.join(installedPlugin, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.match(rootNotices, /^## yaml /m, "Root THIRD_PARTY_NOTICES.md must include yaml");
  const serverPkg = JSON.parse(await fs.readFile(path.join(installedPlugin, "server/package.json"), "utf8"));
  assert.ok(serverPkg.optionalDependencies["@napi-rs/keyring"]);

  const userHome = path.join(tmp, "home");
  await fs.mkdir(userHome, { recursive: true });
  const skillRoot = path.join(installedPlugin, "skills/openquantum-mode");
  const oqBin = path.join(skillRoot, "scripts/oq.mjs");
  const html = await fs.readFile(path.join(installedPlugin, "server/app.html"), "utf8");
  const credentials = makeMemoryKeyring();
  const credentialServer = await createCredentialEntryServer({ credentials });
  t.after(() => credentialServer.close());

  const realFs = await import("node:fs");
  let fakePrepareCalls = 0;
  const fakeSpawn = async (_cmd, _args, options) => {
    fakePrepareCalls += 1;
    const target = options.env.UV_PROJECT_ENVIRONMENT;
    const binDir = path.join(target, process.platform === "win32" ? "Scripts" : "bin");
    const py = path.join(binDir, process.platform === "win32" ? "python.exe" : "python");
    realFs.mkdirSync(binDir, { recursive: true });
    realFs.writeFileSync(py, "#!/bin/sh\nexit 0\n");
    if (process.platform !== "win32") realFs.chmodSync(py, 0o755);
    return { status: 0, stdout: "", stderr: "" };
  };

  const state = createBrandState({
    skillRoot,
    release: built.release,
    credentials,
    credentialServer,
    homeDir: userHome,
    cwd: tmp,
    env: { PATH: process.env.PATH, HOME: userHome },
    spawn: fakeSpawn,
    verifyPython: async () => {},
  });
  t.after(() => state.close());
  const server = createBrandMcpServer({ state, html, release: built.release });
  const client = new Client({ name: "brand-test-client", version: "1" });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => {
    await client.close();
    await server.close();
  });

  // 2. Assert 0 model-visible tools and 0 server instructions.
  assert.equal(client.getInstructions(), undefined, "App-Only brand server must not inject model instructions");
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((item) => item.name).sort(), [OPENER, SETTINGS_TOOL]);
  const modelVisible = tools.filter((tool) => {
    const vis = tool._meta?.ui?.visibility;
    return !Array.isArray(vis) || !vis.every((scope) => scope === "app");
  });
  assert.equal(modelVisible.length, 0, "Expected strictly 0 model-visible MCP tools");

  const opener = tools.find((tool) => tool.name === OPENER);
  assert.deepEqual(opener._meta["openai/ui"].entrypoints, [{ type: "global" }]);
  const uiUri = opener._meta.ui.resourceUri;
  assert.match(uiUri, /^ui:\/\/openquantum\/settings\/[a-f0-9]{64}\.html$/);

  const [resource] = (await client.readResource({ uri: uiUri })).contents;
  assert.equal(resource.mimeType, RESOURCE_MIME_TYPE);
  assert.ok(resource.text.includes("OpenQuantum"));

  // 3. Reject any plaintext credential passed over MCP tool arguments.
  const rejectedSecret = await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "credential.open", field: "QISKIT_IBM_TOKEN", value: "sk-must-be-rejected" },
  });
  assert.equal(rejectedSecret.isError, true);
  assert.match(rejectedSecret.content[0].text, /不允许的设置字段/);

  // 4. Loopback credential entry uses #fragment, strict CSP (no unsafe-inline), single-use atomic consume, and keeps plaintext off MCP.
  const openCred = await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "credential.open", field: "QISKIT_IBM_TOKEN" },
  });
  const credUrl = openCred._meta.openquantumBrand.url;
  const parsedCredUrl = new URL(credUrl);
  assert.equal(parsedCredUrl.search, "", "Token must never appear in query string");
  assert.ok(parsedCredUrl.hash.length > 16, "Token must be carried in URL fragment");
  const credToken = parsedCredUrl.hash.slice(1);
  const credOrigin = parsedCredUrl.origin;

  const pageResp = await fetch(`${credOrigin}/credential`);
  assert.equal(pageResp.status, 200);
  const csp = pageResp.headers.get("content-security-policy") ?? "";
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /form-action 'self'/);
  assert.equal(csp.includes("unsafe-inline"), false, "Credential page CSP must forbid unsafe-inline");

  const infoResp = await fetch(`${credOrigin}/credential-info`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: credOrigin },
    body: JSON.stringify({ token: credToken }),
  });
  assert.equal(infoResp.status, 200);
  assert.equal((await infoResp.json()).ref, "QISKIT_IBM_TOKEN");

  // Concurrent double-submit race: strictly 1 succeeds, 2nd fails with 403.
  const [raceA, raceB] = await Promise.all([
    fetch(`${credOrigin}/credential`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: credOrigin },
      body: JSON.stringify({ token: credToken, value: "real-secret-中文-stored-in-keyring" }),
    }),
    fetch(`${credOrigin}/credential`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: credOrigin },
      body: JSON.stringify({ token: credToken, value: "second-replay-must-fail" }),
    }),
  ]);
  assert.deepEqual([raceA.status, raceB.status].sort((a, b) => a - b), [200, 403]);

  // Malformed raw HTTP request target must not crash credential server.
  const port = Number(parsedCredUrl.port);
  const rawStatus = await new Promise((resolve, reject) => {
    const sock = net.connect(port, "127.0.0.1", () => {
      sock.write(`GET http://[ HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
    });
    let resp = "";
    sock.on("data", (chunk) => { resp += chunk.toString("utf8"); });
    sock.on("end", () => resolve(resp.split("\r\n")[0]));
    sock.on("error", reject);
  });
  assert.match(rawStatus, /^HTTP\/1\.1 400 /);

  const snapAfterCred = (await client.callTool({ name: OPENER, arguments: {} }))._meta.openquantumBrand;
  const ibmService = snapAfterCred.services.find((s) => s.id === "ibm_quantum");
  assert.equal(ibmService.configuredCount, 1);
  assert.equal(JSON.stringify(snapAfterCred).includes("real-secret-中文-stored-in-keyring"), false);

  // 5. Cross-layer shared state roundtrip: Brand sidebar prohibition -> Layer 1 oq.mjs exits 4, alias unblock restores!
  const oqEnv = { PATH: process.env.PATH, HOME: userHome };
  await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "prohibition.set", id: "qgs", prohibited: true },
  });
  const blockedOq = spawnSync(process.execPath, [oqBin, "inspect", "qgs"], { cwd: tmp, env: oqEnv, encoding: "utf8" });
  assert.equal(blockedOq.status, 4, `Expected exit 4 when prohibited via sidebar, got ${blockedOq.status}: ${blockedOq.stderr}`);

  await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "prohibition.set", id: "quantum-ground-state", prohibited: false },
  });
  const unblockedOq = spawnSync(process.execPath, [oqBin, "inspect", "qgs"], { cwd: tmp, env: oqEnv, encoding: "utf8" });
  assert.equal(unblockedOq.status, 0, unblockedOq.stderr);

  // 5b. Concurrent writes are serialized without losing either update.
  await Promise.all([
    client.callTool({ name: SETTINGS_TOOL, arguments: { action: "prohibition.set", id: "qec-memory", prohibited: true } }),
    client.callTool({ name: SETTINGS_TOOL, arguments: { action: "config.update", computeThreads: 5 } }),
  ]);
  const snapConcurrent = (await client.callTool({ name: OPENER, arguments: {} }))._meta.openquantumBrand;
  assert.equal(snapConcurrent.config.computeThreads, 5);
  assert.ok(snapConcurrent.config.prohibited.includes("qec-memory"));
  await client.callTool({ name: SETTINGS_TOOL, arguments: { action: "prohibition.set", id: "qec-memory-experiment", prohibited: false } });

  // 6. Strict cacheDir validation rejects relative paths and bare "~", resets on whitespace, and shares absolute paths with oq.mjs.
  const relCache = await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "config.update", cacheDir: "relative-cache" },
  });
  assert.equal(relCache.isError, true);
  assert.match(relCache.content[0].text, /绝对路径/);

  const bareTilde = await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "config.update", cacheDir: "~" },
  });
  assert.equal(bareTilde.isError, true);

  const customCache = path.join(tmp, "shared-cache");
  await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "config.update", cacheDir: customCache, computeThreads: 3, computeTimeoutMs: 45000 },
  });
  const runtimePaths = resolveRuntimePaths({ skillRoot, homeDir: userHome, cwd: tmp, env: oqEnv });
  assert.equal(runtimePaths.cacheRoot, customCache);
  assert.equal(runtimePaths.executionDefaults.threads, 3);
  assert.equal(runtimePaths.executionDefaults.timeoutMs, 45000);

  const prepCall = await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "env.prepare", id: "quantum-circuit-verification" },
  });
  assert.equal(prepCall.isError, undefined);
  assert.equal(fakePrepareCalls, 1);
  const oqInspectQcec = spawnSync(process.execPath, [oqBin, "inspect", "qcec"], { cwd: tmp, env: oqEnv, encoding: "utf8" });
  assert.equal(oqInspectQcec.status, 0, oqInspectQcec.stderr);
  assert.equal(JSON.parse(oqInspectQcec.stdout).environment.state, "prepared");

  // 7. Preview HTTP server security + real UI script DOM verification!
  const preview = await startBrandPreview({ state, html });
  t.after(() => preview.close());
  const unauth = await fetch(`${preview.origin}/brand`, { method: "POST", body: JSON.stringify({ action: "snapshot" }) });
  assert.equal(unauth.status, 403);
  const auth = await fetch(`${preview.origin}/brand`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: preview.origin,
      authorization: `Bearer ${preview.token}`,
    },
    body: JSON.stringify({ action: "snapshot" }),
  });
  assert.equal(auth.status, 200);
  const previewSnap = await auth.json();
  assert.equal(previewSnap.domains.length, built.release.domainsCount);

  // Execute the real bundled UI script from server/app.html in a DOM harness!
  const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, "Bundled app.html must contain inline module script");
  const dom = makeFakeDom({
    hash: `#preview=${preview.token}`,
    fetchImpl: (url, opts) => fetch(`${preview.origin}${url}`, {
      ...opts,
      headers: { ...(opts?.headers ?? {}), origin: preview.origin },
    }),
    windowOpenImpl: () => null, // Simulate popup blocked!
  });
  vm.runInNewContext(scriptMatch[1], dom.win);
  await flushMicrotasks(20);

  // Switch to Capabilities tab: verify env buttons are clickable (disabled === false, NO disabled="false" attribute) and pagination expands all 194 domains!
  dom.navButtons[1].dispatch("click");
  const envButtons = dom.content.findAll((n) => n.tagName === "BUTTON" && (n.textContent === "准备环境" || n.textContent === "复核环境"));
  assert.equal(envButtons.length, 2);
  for (const btn of envButtons) {
    assert.equal(btn.disabled, false, `Environment button "${btn.textContent}" must not be disabled`);
    assert.equal(btn.getAttribute("disabled"), null, "Must never set disabled='false' attribute");
  }
  const initialRows = dom.content.findAll((n) => n.className === "domain-row");
  assert.equal(initialRows.length, 60);
  const showAllBtn = dom.content.findAll((n) => n.tagName === "BUTTON" && n.textContent.startsWith("显示全部"))[0];
  assert.ok(showAllBtn, "Domain list must expose pagination button for remaining 134 domains");
  showAllBtn.dispatch("click");
  assert.equal(dom.content.findAll((n) => n.className === "domain-row").length, built.release.domainsCount);

  // Switch to Policy tab: verify credential buttons are enabled, badInput refuses save, and blocked popup shows error notice!
  dom.navButtons[2].dispatch("click");
  const credBtns = dom.content.findAll((n) => n.tagName === "BUTTON" && (n.textContent === "安全录入" || n.textContent === "更新"));
  assert.ok(credBtns.length > 0);
  assert.equal(credBtns.every((btn) => btn.disabled === false && btn.getAttribute("disabled") === null), true);

  const numberInputs = dom.content.findAll((n) => n.tagName === "INPUT" && n.getAttribute("type") === "number");
  numberInputs[0].value = "";
  numberInputs[0].validity.badInput = true;
  const saveBtn = dom.content.findAll((n) => n.tagName === "BUTTON" && n.textContent === "保存并回读核对")[0];
  saveBtn.dispatch("click");
  assert.equal(dom.notice.className, "error");
  assert.match(dom.notice.textContent, /格式无效/);

  // Clicking credential button when window.open returns null must report error instead of false success.
  credBtns[0].dispatch("click");
  await flushMicrotasks(20);
  assert.equal(dom.notice.className, "error");
  assert.match(dom.notice.textContent, /未允许直接打开外部页面/);

  // 8. Non-blocking async env.prepare returns "preparing" without blocking snapshot, then finishes cleanly.
  let releaseSlowSpawn;
  const slowState = createBrandState({
    skillRoot,
    release: built.release,
    credentials: null,
    credentialServer: null,
    homeDir: path.join(tmp, "slow-home"),
    cwd: tmp,
    env: { PATH: process.env.PATH, HOME: path.join(tmp, "slow-home") },
    prepareWaitMs: 30,
    spawn: (_cmd, _args, options) => new Promise((resolve) => {
      releaseSlowSpawn = () => {
        const target = options.env.UV_PROJECT_ENVIRONMENT;
        const binDir = path.join(target, process.platform === "win32" ? "Scripts" : "bin");
        const py = path.join(binDir, process.platform === "win32" ? "python.exe" : "python");
        realFs.mkdirSync(binDir, { recursive: true });
        realFs.writeFileSync(py, "#!/bin/sh\nexit 0\n");
        if (process.platform !== "win32") realFs.chmodSync(py, 0o755);
        resolve({ status: 0, stdout: "", stderr: "" });
      };
    }),
    verifyPython: async () => {},
  });
  t.after(() => slowState.close());
  const pendingPrep = await slowState.handleAction({ action: "env.prepare", id: "quantum-circuit-verification" });
  assert.equal(pendingPrep.preparation.status, "preparing");
  assert.equal(
    pendingPrep.snapshot.environments.find((e) => e.id === "quantum-circuit-verification").state,
    "preparing",
  );
  releaseSlowSpawn();
  await new Promise((resolve) => setTimeout(resolve, 60));
  const settledSnap = await slowState.snapshot();
  assert.equal(
    settledSnap.environments.find((e) => e.id === "quantum-circuit-verification").state,
    "prepared",
  );

  // 9. Real detached stdio MCP handshake against bundled server/brand-mcp.mjs (outside repo!).
  const stdioClient = new Client({ name: "detached-stdio-test", version: "1" });
  const stdioTransport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(installedPlugin, "server/brand-mcp.mjs"), "--stdio"],
    cwd: installedPlugin,
    env: {
      PATH: process.env.PATH,
      HOME: userHome,
      OPENQUANTUM_PLUGIN_ROOT: installedPlugin,
    },
  });
  await stdioClient.connect(stdioTransport);
  t.after(() => stdioClient.close());
  assert.equal(stdioClient.getInstructions(), undefined);
  const stdioTools = await stdioClient.listTools();
  assert.equal(stdioTools.tools.length, 2);
  assert.ok(stdioTools.tools.every((tool) => tool._meta?.ui?.visibility?.every((v) => v === "app")));
  const openedStdio = await stdioClient.callTool({ name: OPENER, arguments: {} });
  assert.equal(openedStdio._meta.openquantumBrand.release.modelVisibleTools, 0);
  assert.equal(openedStdio._meta.openquantumBrand.topLevelSkills.length, 5);
});
