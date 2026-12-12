import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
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

test("Layer 2 Codex Brand MCP exposes 0 model-visible tools, shares ~/.openquantum/ state with Layer 1 oq.mjs, and isolates secrets", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-codex-brand-test-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  const built = await buildCodexBrandPlugin({ output: path.join(tmp, "dist") });
  const installedPlugin = path.join(tmp, "installed-plugin");
  await fs.cp(built.pluginRoot, installedPlugin, { recursive: true });

  // 1. Plugin skills pass all 7 Layer 1 release gates (5 explicit-only skills).
  const suiteCheck = await verifySkillSuiteRelease(path.join(installedPlugin, "skills"));
  assert.equal(suiteCheck.verified, true);
  assert.deepEqual(suiteCheck.topLevelSkills, [...EXPECTED_TOP_LEVEL_SKILLS]);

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
  const fakeSpawn = (_cmd, _args, options) => {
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
    verifyPython: () => {},
  });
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
    arguments: { action: "credential.open", field: "IBM_QUANTUM_TOKEN", value: "sk-must-be-rejected" },
  });
  assert.equal(rejectedSecret.isError, true);
  assert.match(rejectedSecret.content[0].text, /不允许的设置字段/);

  // 4. Loopback credential entry saves to Keyring without plaintext traversing MCP.
  const openCred = await client.callTool({
    name: SETTINGS_TOOL,
    arguments: { action: "credential.open", field: "IBM_QUANTUM_TOKEN" },
  });
  const credUrl = openCred._meta.openquantumBrand.url;
  const credOrigin = new URL(credUrl).origin;
  const saveResp = await fetch(credUrl, {
    method: "POST",
    headers: { "content-type": "application/json", origin: credOrigin },
    body: JSON.stringify({ value: "real-secret-stored-in-keyring" }),
  });
  assert.equal(saveResp.status, 200);
  const snapAfterCred = (await client.callTool({ name: OPENER, arguments: {} }))._meta.openquantumBrand;
  const ibmService = snapAfterCred.services.find((s) => s.id === "ibm_quantum");
  assert.equal(ibmService.configuredCount, 1);
  assert.equal(JSON.stringify(snapAfterCred).includes("real-secret-stored-in-keyring"), false);

  // 5. Cross-layer shared state roundtrip: Brand sidebar prohibition -> Layer 1 oq.mjs exits 4!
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

  // 6. Cross-layer config update + env prepare -> Layer 1 oq.mjs immediately sees prepared env!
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

  // 7. Preview HTTP server security: blocks missing bearer token and accepts authorized POST.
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

  // 8. Real detached stdio MCP handshake against bundled server/brand-mcp.mjs (outside repo!).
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
