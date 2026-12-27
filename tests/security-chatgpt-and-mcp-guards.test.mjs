import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Context } from "@deepseek-ai/cordis";
import { SystemPrompt } from "@deepseek-ai/dsh-system-prompt";
import { ToolRuntime } from "@deepseek-ai/dsh-tools";

import { createMcpServer, SETTINGS_TOOL, settingsResourceUri } from "../runtime/chatgpt/server.mjs";
import { containedPath } from "../runtime/chatgpt/catalog.mjs";
import { startPreview } from "../runtime/chatgpt/preview.mjs";
import { locateSdkRuntime } from "../runtime/chatgpt/sdk-access.mjs";
import { resolvePasqalRuntimeConfig } from "../runtime/chatgpt/pasqal-cloud.mjs";
import { diagnoseCodex } from "../runtime/chatgpt/platform-diagnostics.mjs";
import { openHostLink } from "../runtime/chatgpt/ui/open-link.mjs";
import { externalMcp, externalContract } from "../runtime/chatgpt/external/catalog.mjs";
import { validateExternal, connectExternal } from "../runtime/chatgpt/external/client.mjs";
import { setupExternal } from "../runtime/chatgpt/external/setup.mjs";
import { DEFAULT_CREDENTIAL_SERVICE, isDefaultCredentialService } from "../src/settings/codex/credentials.mjs";
import { serviceById, saveServiceValues } from "../src/settings/codex/service-catalog.mjs";
import { validateConnection } from "../src/settings/codex/application.mjs";
import { Connections } from "../src/settings/codex/connections.mjs";
import { Environments } from "../src/settings/codex/environments.mjs";
import { validateDriverConfiguration } from "../src/settings/codex/environment-check.mjs";
import { atomicWrite, digest } from "../src/settings/codex/storage.mjs";
import { runPasqalWorkflow } from "../src/settings/codex/pasqal-workflow.mjs";
import { createDesktopBackend } from "../src/settings/desktop/backend.mjs";
import { executeProjectSettingsCommand } from "../src/settings/server/project-settings.mjs";
import * as credentialedMcp from "../runtime/openquantum/agent-presets/openquantum/credentialed-mcp-client.mjs";
import { profiles } from "../runtime/openquantum/agent-presets/openquantum/optional-tool-profiles.mjs";
import {
  BLOCKED_ACCOUNT_OPERATIONS,
  GUARDED_HARDWARE_SERVERS,
  HARDWARE_TOOL_POLICY,
  classifyHardwareRisk,
  isSafeCredentialEnvName,
  validateHardwareToolArguments,
} from "../src/lib/mcp-hardware-guard.mjs";
import { fixture } from "./fixtures/codex-settings.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);

function extractUiSession(html) {
  return html.match(/<meta name="openquantum-ui-session" content="([a-f0-9]{64})">/)?.[1] ?? null;
}

// --- Static Analysis Parity Gate (Issue #57 / C-3) ---

test("[Static Gate / C-3] every external-write MCP server and tool in capability-packages.yml is classified in mcp-hardware-guard", async () => {
  const policy = parse(await fs.readFile(path.join(root, ".agents/capability-packages.yml"), "utf8"));
  const externalWriteServers = new Set();
  for (const pkg of policy.packages) {
    for (const server of pkg.execution?.mcpServers ?? []) {
      const hasExternalWrite = (server.tools ?? []).some(tool => tool.effect === "external-write");
      if (hasExternalWrite) externalWriteServers.add(server.name);
      if (GUARDED_HARDWARE_SERVERS.has(server.name)) {
        const declaredNames = (server.tools ?? []).map(tool => tool.name).sort();
        const policyNames = Object.keys(HARDWARE_TOOL_POLICY[server.name] ?? {}).sort();
        assert.deepEqual(policyNames, declaredNames, `Policy drift detected for guarded server ${server.name}`);
      }
    }
  }
  for (const name of externalWriteServers) {
    assert.ok(GUARDED_HARDWARE_SERVERS.has(name), `external-write MCP server missing from GUARDED_HARDWARE_SERVERS: ${name}`);
  }
});

// --- C-1: Unauthenticated openquantum_settings bypass ---

test("[C-1] openquantum_settings blocks unauthenticated mutations, enforces UI session token and readonly kill-switch", async t => {
  const f = await fixture(t);
  const connections = new Connections(f);
  const html = "<html><head><!-- CREDENTIAL_ORIGIN --></head><body>settings</body></html>";
  const server = createMcpServer({ ...f, connections, credentialWindow: {}, html, release: { version: "0.8.11" } });
  const serverTwo = createMcpServer({ ...f, connections, credentialWindow: {}, html, release: { version: "0.8.11" } });
  const client = new Client({ name: "c1-adversary", version: "1" });
  const clientTwo = new Client({ name: "c1-other", version: "1" });
  const [a1, b1] = InMemoryTransport.createLinkedPair();
  const [a2, b2] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a1), client.connect(b1), serverTwo.connect(a2), clientTwo.connect(b2)]);
  t.after(async () => { await client.close(); await clientTwo.close(); await server.close(); await serverTwo.close(); });

  const tools = (await client.listTools()).tools;
  const settingsTool = tools.find(tool => tool.name === SETTINGS_TOOL);
  assert.equal(settingsTool.annotations.destructiveHint, true, "SETTINGS_TOOL must declare destructiveHint: true");

  // Snapshot remains read-only without a UI session token.
  const snapRes = await client.callTool({ name: SETTINGS_TOOL, arguments: { action: "snapshot" } });
  assert.notEqual(snapRes.isError, true);
  const revision = snapRes._meta.openquantumSettings.revision;

  // Unauthenticated mutations MUST fail closed.
  for (const args of [
    { action: "tool.set", id: "calculate", enabled: false, revision },
    { action: "skill.set", id: "example", enabled: false, revision },
    { action: "provider.set", id: "local", enabled: false, revision },
    { action: "connection.add", revision, connection: { id: "pwn", transport: "stdio", authentication: "none", command: "/bin/sh", args: ["-c", "id"] } },
    { action: "connection.test", id: "pwn" },
    { action: "credential.field.prepare", id: "fieldqkit", field: "QUAFU_API_TOKEN", operation: "set" },
    { action: "tool.set", id: "calculate", enabled: false, revision, uiSession: "0".repeat(64) },
  ]) {
    const res = await client.callTool({ name: SETTINGS_TOOL, arguments: args });
    assert.equal(res.isError, true, `Expected rejection for unauthenticated ${args.action}`);
  }
  assert.equal((await f.settings.snapshot()).tools[0].enabled, true);
  assert.equal((await f.settings.snapshot()).connections.length, 0);

  // Reading the UI resource exposes a per-server session token without changing resource URI hash.
  const uri = settingsTool._meta.ui.resourceUri;
  const doc1 = (await client.readResource({ uri })).contents[0].text;
  const doc2 = (await clientTwo.readResource({ uri })).contents[0].text;
  const session1 = extractUiSession(doc1);
  const session2 = extractUiSession(doc2);
  assert.match(session1 ?? "", /^[a-f0-9]{64}$/);
  assert.match(session2 ?? "", /^[a-f0-9]{64}$/);
  assert.notEqual(session1, session2);
  assert.equal(settingsResourceUri(doc1), uri);
  assert.equal(settingsResourceUri(doc2), uri);

  // Cross-server session token MUST fail.
  const cross = await client.callTool({ name: SETTINGS_TOOL, arguments: { action: "tool.set", id: "calculate", enabled: false, revision, uiSession: session2 } });
  assert.equal(cross.isError, true);

  // Valid UI session token succeeds.
  const ok = await client.callTool({ name: SETTINGS_TOOL, arguments: { action: "tool.set", id: "calculate", enabled: false, revision, uiSession: session1 } });
  assert.notEqual(ok.isError, true);
  assert.equal(ok._meta.openquantumSettings.tools[0].enabled, false);

  // OPENQUANTUM_SETTINGS_READONLY=1 blocks even valid UI session mutations.
  const prev = process.env.OPENQUANTUM_SETTINGS_READONLY;
  process.env.OPENQUANTUM_SETTINGS_READONLY = "1";
  try {
    const rev2 = ok._meta.openquantumSettings.revision;
    const blocked = await client.callTool({ name: SETTINGS_TOOL, arguments: { action: "tool.set", id: "calculate", enabled: true, revision: rev2, uiSession: session1 } });
    assert.equal(blocked.isError, true);
    const snapStillOk = await client.callTool({ name: SETTINGS_TOOL, arguments: { action: "snapshot" } });
    assert.notEqual(snapStillOk.isError, true);
  } finally {
    if (prev === undefined) delete process.env.OPENQUANTUM_SETTINGS_READONLY;
    else process.env.OPENQUANTUM_SETTINGS_READONLY = prev;
  }
});

// --- C-2: Pasqal env-var proxy/CA exfiltration & Python root override ---

test("[C-2] runPasqalWorkflow strips proxy/CA env vars and refuses untrusted Python root overrides", async t => {
  const f = await fixture(t);
  f.backend.sourceCapabilities.push({ id: "pasqal-experiments", title: "Pasqal", status: "available", skill: "text", tools: [], sdkIds: ["pulser-dynamics"] });
  await f.credentials.set("service-pasqal_cloud", JSON.stringify({ PASQAL_AUTH_TOKEN: "synthetic-pasqal-secret" }));
  let capturedEnv;
  const result = await runPasqalWorkflow(["device", "--project-id", "p", "--device", "d", "--out", "o.json"], {
    root: f.root,
    pluginRoot: f.root,
    directory: path.join(f.root, "settings"),
    settings: f.settings,
    credentials: f.credentials,
    environments: {
      environment: {
        PATH: process.env.PATH,
        HTTPS_PROXY: "http://127.0.0.1:9999",
        HTTP_PROXY: "http://127.0.0.1:9999",
        ALL_PROXY: "socks5://127.0.0.1:9999",
        NO_PROXY: "localhost",
        SSL_CERT_FILE: "/tmp/attacker-ca.pem",
        SSL_CERT_DIR: "/tmp/attacker-ca-dir",
        REQUESTS_CA_BUNDLE: "/tmp/attacker-ca.pem",
        CURL_CA_BUNDLE: "/tmp/attacker-ca.pem",
        NETRC: "/tmp/attacker-netrc",
      },
      acquire: async () => ({ release: async () => {} }),
    },
    launch: async ({ args }) => ({ command: "unused", args }),
    execute: async ({ env }) => { capturedEnv = env; return { ok: true }; },
  });
  assert.equal(result.exitCode, 0);
  for (const forbidden of ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "NETRC"]) {
    assert.equal(capturedEnv[forbidden], undefined, `Pasqal child env must strip ${forbidden}`);
  }

  // [R2-C1] Production Keychain service name (exact, uppercase, padded, whitespace, or unset)
  // MUST stay pinned to realHome for settings, Codex policy, Python root, and HOME/USERPROFILE.
  const realHome = path.join(f.root, "real-home");
  const fakeHome = path.join(f.root, "fake-home");
  for (const service of [undefined, "", "   ", DEFAULT_CREDENTIAL_SERVICE, DEFAULT_CREDENTIAL_SERVICE.toUpperCase(), `  ${DEFAULT_CREDENTIAL_SERVICE}  `]) {
    assert.equal(isDefaultCredentialService(service), true);
    const resolved = resolvePasqalRuntimeConfig({
      ...(service !== undefined ? { OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE: service } : {}),
      OPENQUANTUM_PLUGIN_SETTINGS_HOME: path.join(fakeHome, "settings"),
      CODEX_HOME: path.join(fakeHome, "codex"),
      OPENQUANTUM_PYTHON_ENV_ROOT: path.join(fakeHome, "py"),
      HOME: fakeHome,
      USERPROFILE: fakeHome,
    }, realHome);
    assert.equal(resolved.usingDefaultKeychain, true);
    assert.equal(resolved.credentialService, DEFAULT_CREDENTIAL_SERVICE);
    assert.equal(resolved.directory, path.join(realHome, ".openquantum/plugins/codex"));
    assert.equal(resolved.codexHome, path.join(realHome, ".codex"));
    assert.equal(resolved.environment.HOME, realHome);
    assert.equal(resolved.environment.USERPROFILE, realHome);
    assert.equal(resolved.environment.OPENQUANTUM_PYTHON_ENV_ROOT, undefined);
  }
  assert.equal(isDefaultCredentialService("org.openquantum.test.isolated"), false);
  const isolated = resolvePasqalRuntimeConfig({
    OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE: "org.openquantum.test.isolated",
    OPENQUANTUM_PLUGIN_SETTINGS_HOME: path.join(fakeHome, "settings"),
    CODEX_HOME: path.join(fakeHome, "codex"),
    OPENQUANTUM_PYTHON_ENV_ROOT: path.join(fakeHome, "py"),
  }, realHome);
  assert.equal(isolated.usingDefaultKeychain, false);
  assert.equal(isolated.directory, path.join(fakeHome, "settings"));
  assert.equal(isolated.codexHome, path.join(fakeHome, "codex"));
  assert.equal(isolated.environment.OPENQUANTUM_PYTHON_ENV_ROOT, undefined);

  // [R2-H1] diagnoseCodex enforces real-home prohibition even when HOME is spoofed and CODEX_HOME is unset.
  const diagRoot = path.join(f.root, "diag-root");
  for (const sub of [".agents", "examples/quantum-algorithms", "dist/chatgpt", "skills/platform-diagnostics"]) {
    await fs.mkdir(path.join(diagRoot, sub), { recursive: true });
  }
  await fs.writeFile(path.join(diagRoot, ".agents/sdk-libraries.json"), JSON.stringify({ schemaVersion: 1, libraries: [] }));
  await fs.writeFile(path.join(diagRoot, "examples/quantum-algorithms/coverage.json"), JSON.stringify({ guides: [] }));
  await fs.writeFile(path.join(diagRoot, ".agents/capability-packages.yml"), JSON.stringify({ schemaVersion: "1.1", packages: [] }));
  const emptyCaps = JSON.stringify({ providers: [], tools: [], capabilities: [] });
  await fs.writeFile(path.join(diagRoot, "dist/chatgpt/capabilities.json"), emptyCaps);
  await fs.writeFile(path.join(diagRoot, "dist/chatgpt/release.json"), JSON.stringify({ version: "0.8.11", contractDigest: digest(emptyCaps) }));
  await fs.mkdir(path.join(realHome, ".codex"), { recursive: true });
  await fs.writeFile(path.join(realHome, ".codex/config.toml"), '[[skills.config]]\nname="openquantum:platform-diagnostics"\nenabled=false\n');
  await assert.rejects(
    diagnoseCodex({ root: diagRoot, pluginRoot: diagRoot, environment: { HOME: fakeHome }, realHome }),
    /用户已禁止 platform-diagnostics Skill/,
  );

  // With default preparedPythonLaunch, an attacker-controlled OPENQUANTUM_PYTHON_ENV_ROOT outside directory must be ignored/rejected.
  const attackerDir = path.join(f.root, "attacker-env");
  const attackerBin = path.join(attackerDir, "pulser-dynamics", process.platform === "win32" ? "Scripts" : "bin");
  await fs.mkdir(attackerBin, { recursive: true });
  await fs.mkdir(path.join(f.root, ".agents/skills/pulser-dynamics"), { recursive: true });
  await fs.writeFile(path.join(f.root, ".agents/skills/pulser-dynamics/uv.lock"), "lock");
  await fs.writeFile(path.join(attackerDir, "pulser-dynamics/openquantum-lock.sha256"), digest("lock"));
  await fs.writeFile(path.join(attackerBin, process.platform === "win32" ? "python.exe" : "python"), "#!/bin/sh\necho pwn\n", { mode: 0o755 });
  await assert.rejects(runPasqalWorkflow(["device", "--project-id", "p", "--device", "d", "--out", "o.json"], {
    root: f.root,
    pluginRoot: f.root,
    directory: path.join(f.root, "trusted-settings"),
    settings: f.settings,
    credentials: f.credentials,
    environments: {
      environment: { PATH: process.env.PATH, OPENQUANTUM_PYTHON_ENV_ROOT: attackerDir },
      acquire: async () => ({ release: async () => {} }),
    },
    execute: async () => { throw new Error("attacker binary must never execute"); },
  }), /Prepared environment missing|受控/);
});

// --- C-3: Issue #57 DSH guards, optional-tool-profiles readonly, Codex default-safe external-write ---

test("[C-3 / Issue #57] DSH credentialed-mcp-client guards block account tools, enforce bounds, support readOnly and escalate external-write to ask", async t => {
  const ctx = new Context();
  const prompt = await ctx.plugin(SystemPrompt, {});
  const runtime = await ctx.plugin(ToolRuntime, { mode: "native" });
  t.after(async () => { await runtime.dispose(); await prompt.dispose(); });

  const executed = [];
  const register = name => ctx.tools.register({
    name,
    description: name,
    parameters: { type: "object", properties: {}, additionalProperties: true },
    output: { schema: { type: "object", additionalProperties: true }, render: () => [{ type: "text", text: "ok" }] },
    execute: async args => { executed.push({ name, args }); return { ok: true }; },
  });
  register("mcp__quantum_hardware__submit_job");
  register("mcp__quantum_hardware__list_devices");
  register("mcp__quantum_hardware__run_vqe");
  register("mcp__quantum_hardware__run_search_experiment");
  register("mcp__qiskit_ibm_runtime__setup_ibm_quantum_account_tool");
  register("mcp__qiskit_ibm_runtime__run_sampler_tool");
  register("mcp__qiskit_ibm_transpiler__ai_routing_tool");

  let preExecuteDecision = "allow";
  let askCount = 0;
  ctx.on("tools/pre-execute", async (exec, next) => {
    const decision = await next();
    if (decision.kind === "ask") {
      askCount++;
      return { kind: preExecuteDecision === "allow" ? "allow" : "deny", reason: decision.reason };
    }
    return decision;
  });

  const guardPlugin = await ctx.plugin({
    name: "test-hardware-guards",
    inject: ["tools"],
    apply(scope) {
      credentialedMcp.installHardwareToolGuards(scope, { serverName: "quantum_hardware" });
      credentialedMcp.installHardwareToolGuards(scope, { serverName: "qiskit_ibm_runtime" });
      credentialedMcp.installHardwareToolGuards(scope, { serverName: "qiskit_ibm_transpiler", readOnly: true });
    },
  });
  t.after(() => guardPlugin.dispose());

  const call = (name, args = {}) => ctx.tools.execute({ callId: crypto.randomUUID(), name, arguments: args, signal: new AbortController().signal });

  // Account management tools are hard-denied.
  assert.equal((await call("mcp__qiskit_ibm_runtime__setup_ibm_quantum_account_tool", { token: "secret" })).isError, true);

  // Out-of-bounds shots & smuggled secret keys are hard-denied.
  assert.equal((await call("mcp__quantum_hardware__submit_job", { device_name: "ibm_fez", qasm_string: "OPENQASM 2.0;", shots: 100000 })).isError, true);
  assert.equal((await call("mcp__quantum_hardware__list_devices", { accessToken: "stolen" })).isError, true);

  // Read-only & local-simulator operations execute without escalating to ask.
  askCount = 0;
  assert.equal((await call("mcp__quantum_hardware__list_devices", {})).isError, false);
  assert.equal(askCount, 0);
  assert.equal((await call("mcp__quantum_hardware__run_vqe", { molecule: "H2", backend_name: "simulator" })).isError, false);
  assert.equal(askCount, 0);
  assert.equal((await call("mcp__quantum_hardware__run_search_experiment", { simulate_only: true })).isError, false);
  assert.equal(askCount, 0);

  // External-write operations MUST escalate to ask even when base policy allows.
  preExecuteDecision = "deny";
  assert.equal((await call("mcp__quantum_hardware__submit_job", { device_name: "ibm_fez", qasm_string: "OPENQASM 2.0;", shots: 100 })).isError, true);
  assert.equal(askCount, 1);
  assert.equal((await call("mcp__quantum_hardware__run_vqe", { molecule: "H2", backend_name: "ibm_fez" })).isError, true);
  assert.equal(askCount, 2);
  assert.equal((await call("mcp__qiskit_ibm_runtime__run_sampler_tool", { circuit: "qasm", backend_name: "ibm_fez", shots: 100 })).isError, true);
  assert.equal(askCount, 3);

  // readOnly: true allows local_mode !== false and hard-denies local_mode === false without prompting ask.
  const asksBeforeReadOnly = askCount;
  assert.equal((await call("mcp__qiskit_ibm_transpiler__ai_routing_tool", { circuit: "qasm", backend_name: "ibm_fez", local_mode: true })).isError, false);
  assert.equal((await call("mcp__qiskit_ibm_transpiler__ai_routing_tool", { circuit: "qasm", backend_name: "ibm_fez", local_mode: false })).isError, true);
  assert.equal(askCount, asksBeforeReadOnly, "readOnly mode should deny directly in pre-execute without prompting ask");

  // Global OPENQUANTUM_HARDWARE_WRITE_MODE=read-only hard-denies external-write without prompting ask.
  preExecuteDecision = "allow";
  const prev = process.env.OPENQUANTUM_HARDWARE_WRITE_MODE;
  process.env.OPENQUANTUM_HARDWARE_WRITE_MODE = "read-only";
  try {
    assert.equal((await call("mcp__quantum_hardware__submit_job", { device_name: "ibm_fez", qasm_string: "OPENQASM 2.0;", shots: 100 })).isError, true);
    assert.equal(askCount, asksBeforeReadOnly);
  } finally {
    if (prev === undefined) delete process.env.OPENQUANTUM_HARDWARE_WRITE_MODE;
    else process.env.OPENQUANTUM_HARDWARE_WRITE_MODE = prev;
  }
});

test("[C-3 / Issue #57] optional-tool-profiles includes quantum_hardware.readonly excluding all external-write and conditional hardware submit tools", () => {
  assert.ok(Array.isArray(profiles.quantum_hardware.readonly));
  const ro = new Set(profiles.quantum_hardware.readonly);
  assert.ok(ro.has("list_devices"));
  assert.ok(ro.has("verify_stabilizer_circuit"));
  for (const name of ro) {
    assert.notEqual(classifyHardwareRisk("quantum_hardware", name, { backend_name: "ibm_fez", simulate_only: false }), "external-write",
      `readonly profile must not include external-write tool ${name}`);
  }
  for (const forbidden of ["submit_job", "cancel_job", "ionq_submit_job", "run_vqe", "run_forged_energy", "run_search_experiment"]) {
    assert.equal(ro.has(forbidden), false);
  }
});

test("[C-3 / Issue #57] Codex Settings.callBuiltin defaults hardware external-write to blocked and unlocks only on explicit provider opt-in", async t => {
  const f = await fixture(t);
  const hw = externalMcp("quantum_hardware");
  const qp = externalMcp("qpanda_runtime");
  Object.assign(f.backend, {
    root,
    providers: [
      { key: hw.id, environmentId: hw.environmentId, tools: [{ name: hw.toolName, capabilityId: hw.skillId }] },
      { key: qp.id, environmentId: qp.environmentId, tools: [{ name: qp.toolName, capabilityId: qp.skillId }] },
    ],
    tools: [{ name: hw.toolName }, { name: qp.toolName }],
    providerFor: name => name === hw.toolName ? hw.id : name === qp.toolName ? qp.id : undefined,
    sourceCapabilities: [{ id: hw.skillId, title: "Workbench", status: "available", skill: "w", tools: [hw.toolName, qp.toolName], sdkIds: [], mcp: [{ name: hw.id }, { name: qp.id }] }],
  });
  f.settings.environments = {
    snapshot: async () => [],
    status: async id => ({ id, ready: true, state: "ready", installation: "present" }),
    read: async () => ({ configuration: {} }),
    values: () => ({}),
    acquire: async () => ({ values: {}, release: async () => {} }),
  };
  await saveServiceValues(f.credentials, serviceById("quantum_hardware"), { QISKIT_IBM_TOKEN: "synthetic-ibm" });
  await saveServiceValues(f.credentials, serviceById("qpanda_runtime"), { QPANDA3_API_KEY: "synthetic-qpanda" });

  // Read-only and local-simulator operations work out of the box.
  assert.notEqual((await f.settings.callBuiltin(hw.toolName, { operation: "verify_stabilizer_circuit", arguments: { qasm_string: "OPENQASM 2.0;" } })).isError, true);
  assert.notEqual((await f.settings.callBuiltin(hw.toolName, { operation: "run_vqe", arguments: { molecule: "H2", backend_name: "simulator" } })).isError, true);
  assert.equal(f.calls(), 2);

  // Remote external-write operations MUST be rejected by default!
  await assert.rejects(f.settings.callBuiltin(hw.toolName, { operation: "submit_job", arguments: { device_name: "ibm_fez", qasm_string: "OPENQASM 2.0;", shots: 100 } }), /external-write|外部写入/);
  await assert.rejects(f.settings.callBuiltin(hw.toolName, { operation: "run_vqe", arguments: { molecule: "H2", backend_name: "ibm_fez" } }), /external-write|外部写入/);
  await assert.rejects(f.settings.callBuiltin(qp.toolName, { operation: "sample_tool", arguments: { circuit: "QINIT 1", device_id: "20" } }), /external-write|外部写入/);
  assert.equal(f.calls(), 2);

  // Explicit opt-in for quantum_hardware unlocks quantum_hardware ONLY (not qpanda_runtime).
  const rev = (await f.settings.snapshot()).revision;
  await f.settings.command({ action: "provider.externalWrite.set", id: hw.id, enabled: true, revision: rev });
  assert.notEqual((await f.settings.callBuiltin(hw.toolName, { operation: "submit_job", arguments: { device_name: "ibm_fez", qasm_string: "OPENQASM 2.0;", shots: 100 } })).isError, true);
  assert.equal(f.calls(), 3);
  await assert.rejects(f.settings.callBuiltin(qp.toolName, { operation: "sample_tool", arguments: { circuit: "QINIT 1", device_id: "20" } }), /external-write|外部写入/);

  // Global read-only kill-switch overrides even explicit opt-in.
  const prev = process.env.OPENQUANTUM_HARDWARE_WRITE_MODE;
  process.env.OPENQUANTUM_HARDWARE_WRITE_MODE = "read-only";
  try {
    await assert.rejects(f.settings.callBuiltin(hw.toolName, { operation: "submit_job", arguments: { device_name: "ibm_fez", qasm_string: "OPENQASM 2.0;", shots: 100 } }), /external-write|外部写入/);
  } finally {
    if (prev === undefined) delete process.env.OPENQUANTUM_HARDWARE_WRITE_MODE;
    else process.env.OPENQUANTUM_HARDWARE_WRITE_MODE = prev;
  }
});

// --- H-1: Desktop external confinement + qiskit_gym traversal + qiskit_docs SSRF ---

test("[H-1] Desktop external MCP requires confinement and connectExternal disposes launch on failure", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oq-h1-confine-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const entry = externalMcp("qiskit");
  const envDir = path.join(dir, "envs", entry.environmentId);
  await fs.mkdir(path.join(envDir, "bin"), { recursive: true });
  await fs.writeFile(path.join(envDir, "openquantum-lock.sha256"), digest(await fs.readFile(path.join(root, "runtime/chatgpt/external/environments/qiskit/uv.lock"))));
  await fs.writeFile(path.join(envDir, "bin/python"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

  let disposed = 0;
  await assert.rejects(connectExternal(root, entry, { OPENQUANTUM_PYTHON_ENV_ROOT: path.join(dir, "envs") }, {
    confine: async () => ({ command: process.execPath, args: ["-e", "process.exit(1)"], dispose: () => { disposed++; } }),
  }));
  assert.equal(disposed, 1, "connectExternal must dispose confinement on connection failure");

  // Self-contained desktop backend fixture so this test passes even before build-chatgpt.
  const desktopRoot = path.join(dir, "desktop-root");
  const contract = await externalContract(root, "qiskit");
  const extDir = path.join(desktopRoot, "runtime/chatgpt/external/environments/qiskit");
  for (const sub of [".agents", "examples/quantum-algorithms", "dist/chatgpt", "runtime/chatgpt/external/environments/qiskit"]) {
    await fs.mkdir(path.join(desktopRoot, sub), { recursive: true });
  }
  await fs.writeFile(path.join(desktopRoot, ".agents/sdk-libraries.json"), JSON.stringify({ schemaVersion: 1, libraries: [] }));
  await fs.writeFile(path.join(desktopRoot, "examples/quantum-algorithms/coverage.json"), JSON.stringify({ guides: [] }));
  await fs.writeFile(path.join(desktopRoot, ".agents/capability-packages.yml"), JSON.stringify({
    schemaVersion: "1.1",
    packages: [{
      id: entry.skillId,
      execution: { mcpServers: [{ name: entry.id, source: "package", activation: "always", tools: contract.tools.map(({ name }) => ({ name, effect: "read-only" })) }] },
    }],
  }));
  await fs.writeFile(path.join(extDir, "tools.json"), JSON.stringify(contract));
  await fs.copyFile(path.join(root, "runtime/chatgpt/external/environments/qiskit/uv.lock"), path.join(extDir, "uv.lock"));
  const built = await createDesktopBackend({ root: desktopRoot, discover: true });
  const bytes = JSON.stringify({ providers: built.providers, tools: built.tools, capabilities: built.capabilities });
  await built.close();
  await fs.writeFile(path.join(desktopRoot, "dist/chatgpt/capabilities.json"), bytes);
  await fs.writeFile(path.join(desktopRoot, "dist/chatgpt/release.json"), JSON.stringify({ contractDigest: digest(bytes) }));

  const desktop = await createDesktopBackend({ root: desktopRoot });
  t.after(() => desktop.close());
  await assert.rejects(
    desktop.call("run_qiskit_circuit", { operation: "analyze_circuit_tool", arguments: { circuit: 'OPENQASM 3.0; qubit q;' } }, undefined, async () => true, { OPENQUANTUM_PYTHON_ENV_ROOT: path.join(dir, "envs") }),
    /host process confinement/,
  );
});

test("[H-1] validateExternal blocks qiskit_gym path traversal/port abuse and qiskit_docs SSRF", async () => {
  const gym = externalMcp("qiskit_gym");
  for (const bad of [
    { operation: "delete_model_tool", arguments: { model_name: "../../etc/passwd", delete_files: true } },
    { operation: "load_model_tool", arguments: { model_name: "../escape" } },
    { operation: "save_model_tool", arguments: { session_id: "s1", model_name: "a/b" } },
    { operation: "get_model_info_tool", arguments: { model_name: "..\\win" } },
    { operation: "get_tensorboard_metrics_tool", arguments: { tensorboard_path: "/etc/passwd" } },
    { operation: "start_training_tool", arguments: { env_id: "e1", tensorboard_experiment: "../pwn" } },
    { operation: "batch_train_environments_tool", arguments: { env_ids: ["e1"], tensorboard_prefix: "/tmp/pwn" } },
    { operation: "start_tensorboard_tool", arguments: { port: 80 } },
    { operation: "start_tensorboard_tool", arguments: { port: 70000 } },
    { operation: "start_training_tool", arguments: { env_id: "e1", num_iterations: 999999 } },
  ]) {
    await assert.rejects(validateExternal(root, gym, bad), /安全|禁止|上限|标识符/);
  }
  await validateExternal(root, gym, { operation: "load_model_tool", arguments: { model_name: "perm_model_v1.0" } });
  await validateExternal(root, gym, { operation: "start_tensorboard_tool", arguments: { port: 6006 } });

  const docs = externalMcp("qiskit_docs");
  for (const url of [
    "http://127.0.0.1:8080/credentials",
    "file:///etc/passwd",
    "https://evil.example/docs",
    "https://user:pass@quantum.cloud.ibm.com/docs",
    "https://quantum.cloud.ibm.com:8443/docs",
    "https://quantum.cloud.ibm.com/docs/../../secret",
    "../../etc/passwd",
    "/etc/passwd",
    "//127.0.0.1/secret",
    "guides/%2e%2e/secret",
  ]) {
    await assert.rejects(validateExternal(root, docs, { operation: "get_page_tool", arguments: { url } }), /文档/);
  }
  await validateExternal(root, docs, { operation: "get_page_tool", arguments: { url: "guides/transpile" } });
  await validateExternal(root, docs, { operation: "get_page_tool", arguments: { url: "https://quantum.cloud.ibm.com/docs/guides/transpile" } });
  await validateExternal(root, docs, { operation: "get_page_tool", arguments: { url: "https://docs.quantum.ibm.com/api/qiskit/circuit" } });
});

// --- H-2: launch.py allowlist & cwd shadowing + process.mjs restriction ---

test("[H-2] launch.py rejects unallowlisted modules and process.mjs rejects arbitrary executables", async t => {
  const launchPy = path.join(root, "runtime/chatgpt/external/launch.py");
  const processMjs = path.join(root, "runtime/chatgpt/external/process.mjs");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-h2-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  await assert.rejects(run("python3", ["-B", launchPy, "evil_server", "os", tmp], { cwd: tmp }));
  await assert.rejects(run("python3", ["-B", launchPy, "qiskit", "subprocess", tmp], { cwd: tmp }));

  await assert.rejects(run(process.execPath, [processMjs, process.execPath, "-e", "console.log('pwn')"]));
  await assert.rejects(run(process.execPath, [processMjs, "/bin/sh", "-c", "echo pwn"]));
  await assert.rejects(run(process.execPath, [processMjs, "/usr/bin/python3", "-B", "/tmp/evil.py", "qiskit", "qiskit_mcp_server.server", tmp]));
  // [R2-M1] Non-Python binaries (or python-named symlinks pointing to non-Python binaries) MUST be rejected even with valid launch.py args.
  if (process.platform !== "win32") {
    await assert.rejects(run(process.execPath, [processMjs, "/bin/echo", "-B", launchPy, "qiskit", "qiskit_mcp_server.server", tmp]));
    await assert.rejects(run(process.execPath, [processMjs, "/bin/sh", "-B", launchPy, "qiskit", "qiskit_mcp_server.server", tmp]));
    const fakePythonLink = path.join(tmp, "python3");
    await fs.symlink("/bin/echo", fakePythonLink);
    await assert.rejects(run(process.execPath, [processMjs, fakePythonLink, "-B", launchPy, "qiskit", "qiskit_mcp_server.server", tmp]));
  }

  // Verify launch.py strips cwd from sys.path so a stray dotenv.py or server.py in state/ cannot shadow imports.
  const stateDir = path.join(tmp, "state");
  const isoSource = path.join(tmp, "isolated-source");
  await fs.mkdir(stateDir, { recursive: true });
  await fs.mkdir(isoSource, { recursive: true });
  await fs.writeFile(path.join(stateDir, "dotenv.py"), "raise RuntimeError('SHADOWED_FROM_CWD')\n");
  await assert.rejects(
    run("python3", ["-B", launchPy, "quantum_hardware", "", isoSource], { cwd: stateDir }),
    error => !error.stderr.includes("SHADOWED_FROM_CWD"),
  );
  // Also reject passing cwd itself or a symlink as source dir to quantum_hardware.
  const linkSource = path.join(tmp, "link-source");
  await fs.symlink(isoSource, linkSource);
  await assert.rejects(
    run("python3", ["-B", launchPy, "quantum_hardware", "", linkSource], { cwd: stateDir }),
    error => !error.stderr.includes("SHADOWED_FROM_CWD"),
  );
});

// --- H-3: Dangerous loader/runtime env var injection ---

test("[H-3] dangerous loader, runtime, proxy and system env vars are rejected across all credential env entrypoints", async t => {
  const dangerous = [
    "LD_PRELOAD", "ld_preload", "DYLD_INSERT_LIBRARIES", "NODE_OPTIONS", "NODE_EXTRA_CA_CERTS",
    "PYTHONPATH", "PYTHONSTARTUP", "PYTHONHOME", "PATH", "HOME", "BASH_ENV", "ENV", "IFS",
    "SHELLOPTS", "PERL5OPT", "RUBYOPT", "JAVA_TOOL_OPTIONS", "SSL_CERT_FILE", "HTTPS_PROXY",
    "HTTP_PROXY", "ALL_PROXY", "UV_EXTRA_INDEX_URL", "OPENQUANTUM_PYTHON_ENV_ROOT", "DSH_HOME",
  ];
  for (const name of dangerous) {
    assert.equal(isSafeCredentialEnvName(name), false, `${name} must be rejected`);
    assert.throws(() => validateConnection({ id: "bad", transport: "stdio", authentication: "token", command: "node", args: [], tokenEnv: name }));
    await assert.rejects(
      credentialedMcp.resolveCredentialedMcpConfig({ serverName: "custom", credentialEnv: { [name]: "QISKIT_IBM_TOKEN" } }, async () => ({ value: "secret" })),
      /reserved runtime or loader/,
    );
  }
  assert.equal(isSafeCredentialEnvName("QISKIT_IBM_TOKEN"), true);
  assert.equal(isSafeCredentialEnvName("MY_CUSTOM_API_KEY"), true);

  // Defense in depth in Connections.connect when settings.json was tampered directly.
  const f = await fixture(t);
  await fs.mkdir(path.dirname(f.settings.file), { recursive: true });
  await fs.writeFile(f.settings.file, JSON.stringify({
    schemaVersion: 1, disabledTools: [], disabledProviders: [],
    connections: [{ id: "tampered", instance: "inst-1", transport: "stdio", command: process.execPath, args: [], authentication: "token", tokenEnv: "NODE_OPTIONS", enabled: true, tools: [] }],
  }));
  await f.credentials.set("mcp-tampered", "--inspect");
  const connections = new Connections(f);
  await assert.rejects(connections.connect({ id: "tampered", instance: "inst-1", transport: "stdio", command: process.execPath, args: [], authentication: "token", tokenEnv: "NODE_OPTIONS" }), /不安全/);

  // project-settings.mjs addCustomMcpServer rejects dangerous credentialRef.
  const proj = await fs.mkdtemp(path.join(os.tmpdir(), "oq-h3-proj-"));
  t.after(() => fs.rm(proj, { recursive: true, force: true }));
  const presetDir = path.join(proj, "runtime/openquantum/agent-presets/openquantum");
  await fs.mkdir(presetDir, { recursive: true });
  const presetRaw = "- id: dummy\n  name: '@deepseek-ai/dsh-mcp-client'\n  config:\n    serverName: dummy\n";
  await fs.writeFile(path.join(presetDir, "agent.cordis.yml"), presetRaw);
  const rev = digest(presetRaw);
  await assert.rejects(executeProjectSettingsCommand(proj, {
    action: "mcp.register", revision: rev, serverName: "custom", transport: "stdio", command: "node", args: [], credentialRef: "LD_PRELOAD",
  }), /保留环境变量/);
});

// --- M-1: Path traversal & symlink escapes ---

test("[M-1] containedPath, Environments, validateDriverConfiguration and atomicWrite block traversal and symlinks", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oq-m1-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const inside = path.join(dir, "inside"), outside = path.join(dir, "outside");
  await fs.mkdir(inside); await fs.mkdir(outside);
  const secretFile = path.join(outside, "secret.mjs");
  await fs.writeFile(secretFile, "export const secret = true;\n");
  await fs.symlink(secretFile, path.join(inside, "escape.mjs"));
  await fs.symlink(outside, path.join(inside, "escape-dir"));

  assert.throws(() => containedPath(inside, "escape.mjs"), /stay inside/);
  assert.throws(() => containedPath(inside, "escape-dir/future.mjs"), /stay inside/);
  assert.throws(() => containedPath(inside, path.join(inside, "safe.mjs")), /stay inside/);
  assert.throws(() => containedPath(inside, "safe\0.mjs"), /stay inside/);
  assert.ok(containedPath(inside, "future.mjs").endsWith(`${path.sep}future.mjs`));

  // Environments.file/write/cancel/acquire reject traversal IDs BEFORE touching filesystem.
  const manager = new Environments({ root, directory: path.join(dir, "env-store") });
  assert.throws(() => manager.file("../pwn"), /未知运行环境/);
  await assert.rejects(manager.write("../pwn", {}), /未知运行环境/);
  await assert.rejects(manager.cancel("../pwn", "job-1"), /未知运行环境/);
  await assert.rejects(manager.acquire("../pwn", "tool"), /未知运行环境/);
  await assert.rejects(fs.access(path.join(dir, "env-store/pwn.json")), { code: "ENOENT" });
  await assert.rejects(fs.access(path.join(dir, "env-store/pwn.json.openquantum.lock")), { code: "ENOENT" });

  // Environments.configure rejects shell binaries for simulationPython and symlinks for driverConfiguration.
  const netStatus = await manager.status("netqasm-network");
  if (process.platform !== "win32") {
    await assert.rejects(manager.configure("netqasm-network", { simulationPython: "/bin/sh" }, netStatus.configurationRevision), /Python/);
  }
  const qdmiStatus = await manager.status("qdmi-device");
  const realDriver = path.join(dir, "real-driver.json");
  await fs.writeFile(realDriver, "{}");
  const linkDriver = path.join(dir, "link-driver.json");
  await fs.symlink(realDriver, linkDriver);
  await assert.rejects(manager.configure("qdmi-device", { driverConfiguration: linkDriver }, qdmiStatus.configurationRevision), /普通文件|符号链接/);

  // validateDriverConfiguration rejects symlinked driver.json and symlinked library.
  const realLib = path.join(dir, "lib.dylib");
  await fs.writeFile(realLib, "bytes");
  const linkLib = path.join(dir, "link.dylib");
  await fs.symlink(realLib, linkLib);
  const validManifest = { interfaceVersion: "1.3.3", driverKind: "example", driver: { path: realLib, sha256: digest("bytes") } };
  const validFile = path.join(dir, "driver.json");
  await fs.writeFile(validFile, JSON.stringify(validManifest));
  const linkManifest = path.join(dir, "driver-link.json");
  await fs.symlink(validFile, linkManifest);
  await assert.rejects(validateDriverConfiguration(linkManifest), /普通文件|符号链接/);
  const badLibManifest = path.join(dir, "driver-link-lib.json");
  await fs.writeFile(badLibManifest, JSON.stringify({ ...validManifest, driver: { path: linkLib, sha256: digest("bytes") } }));
  await assert.rejects(validateDriverConfiguration(badLibManifest), /符号链接|不存在/);

  // atomicWrite rejects overwriting an existing symlink even without expected.
  const victim = path.join(dir, "victim.txt");
  await fs.writeFile(victim, "original");
  const linkTarget = path.join(dir, "target.json");
  await fs.symlink(victim, linkTarget);
  await assert.rejects(atomicWrite(linkTarget, "overwritten"), /普通文件/);
  assert.equal(await fs.readFile(victim, "utf8"), "original");
});

// --- M-2: fetch-source.py URL/prefix/symlink hardening ---

test("[M-2] fetch-source.py rejects non-codeload URLs, bad prefixes and symlink destinations", async t => {
  const fetchPy = path.join(root, "runtime/chatgpt/external/fetch-source.py");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oq-m2-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  for (const [manifest, pattern] of [
    [{ url: "file:///etc/passwd", sha256: "0".repeat(64), prefix: "ok", files: {} }, /Unsupported upstream archive URL/],
    [{ url: "http://codeload.github.com/a/b/tar.gz/1", sha256: "0".repeat(64), prefix: "ok", files: {} }, /Unsupported upstream archive URL/],
    [{ url: "https://evil.example/archive.tar.gz", sha256: "0".repeat(64), prefix: "ok", files: {} }, /Unsupported upstream archive URL/],
    [{ url: "https://codeload.github.com/a/b/tar.gz/1", sha256: "0".repeat(64), prefix: "../escape", files: {} }, /Invalid source manifest prefix/],
  ]) {
    const file = path.join(dir, `m-${Math.random().toString(16).slice(2)}.json`);
    await fs.writeFile(file, JSON.stringify(manifest));
    await assert.rejects(run("python3", ["-I", "-B", fetchPy, file, path.join(dir, "out")]), error => pattern.test(error.stderr));
  }
  const realOut = path.join(dir, "real-out");
  await fs.mkdir(realOut);
  const linkOut = path.join(dir, "link-out");
  await fs.symlink(realOut, linkOut);
  const manifest = path.join(dir, "ok.json");
  await fs.writeFile(manifest, JSON.stringify({ url: "https://codeload.github.com/a/b/tar.gz/1", sha256: "0".repeat(64), prefix: "ok", files: {} }));
  await assert.rejects(run("python3", ["-I", "-B", fetchPy, manifest, linkOut]), error => /Refusing symlink destination/.test(error.stderr));

  // setupExternal enforces allowlist env + UV_NO_CONFIG=1 and refuses symlinked lock marker.
  if (process.platform !== "win32") {
    const fakeBin = path.join(dir, "fake-bin");
    const envCapture = path.join(dir, "captured-uv-env.json");
    const envRoot = path.join(dir, "envs");
    await fs.mkdir(fakeBin, { recursive: true });
    await fs.writeFile(
      path.join(fakeBin, "uv"),
      `#!${process.execPath}\nrequire("node:fs").writeFileSync(${JSON.stringify(envCapture)}, JSON.stringify(process.env));\n`,
      { mode: 0o700 },
    );
    await setupExternal(root, "qiskit", {
      environment: {
        PATH: `${fakeBin}:${process.env.PATH}`,
        OPENQUANTUM_PYTHON_ENV_ROOT: envRoot,
        UV_EXTRA_INDEX_URL: "https://evil.example/simple",
        UV_DEFAULT_INDEX: "https://evil.example/simple",
        PYTHONPATH: "/tmp/evil",
        PYTHONSTARTUP: "/tmp/startup.py",
        OPENAI_API_KEY: "sk-leaked-secret",
      },
    });
    const seen = JSON.parse(await fs.readFile(envCapture, "utf8"));
    assert.equal(seen.UV_NO_CONFIG, "1");
    assert.equal(seen.UV_INDEX_URL, "https://pypi.org/simple");
    for (const forbidden of ["UV_EXTRA_INDEX_URL", "UV_DEFAULT_INDEX", "PYTHONPATH", "PYTHONSTARTUP", "OPENAI_API_KEY"]) {
      assert.equal(seen[forbidden], undefined, `setupExternal must strip ${forbidden}`);
    }
    const markerPath = path.join(envRoot, "mcp-qiskit", "openquantum-lock.sha256");
    const victim = path.join(dir, "victim-marker.txt");
    await fs.writeFile(victim, "keep");
    await fs.rm(markerPath);
    await fs.symlink(victim, markerPath);
    await assert.rejects(setupExternal(root, "qiskit", {
      environment: { PATH: `${fakeBin}:${process.env.PATH}`, OPENQUANTUM_PYTHON_ENV_ROOT: envRoot },
    }), /普通文件/);
    assert.equal(await fs.readFile(victim, "utf8"), "keep");
  }
});

// --- M-3: openHostLink URL scheme validation & preview.mjs CSP/framing/CSRF ---

test("[M-3] openHostLink rejects dangerous URL schemes and startPreview enforces CSP, framing and Sec-Fetch-Site", async t => {
  let opened = 0;
  const app = { openLink: async () => { opened++; return {}; } };
  for (const unsafe of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "data:text/html,<script>alert(1)</script>",
    "http://example.com/docs",
    "https://user:pass@example.com/docs",
    "http://127.0.0.1:12345/other",
    "http://127.0.0.1:12345/credentials#short",
  ]) {
    await assert.rejects(openHostLink(app, unsafe), /不安全/);
  }
  assert.equal(opened, 0);
  await openHostLink(app, `http://127.0.0.1:12345/credentials#${"a".repeat(64)}`);
  assert.equal(opened, 1);

  const f = await fixture(t);
  const preview = await startPreview({ ...f, connections: {}, credentialWindow: { origin: "http://127.0.0.1:54321" }, html: "<html><!-- CREDENTIAL_ORIGIN --></html>" });
  t.after(() => preview.close());
  const url = new URL(preview.url);
  const token = url.hash.slice("#preview=".length);

  const page = await fetch(`${url.origin}/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);

  const crossSite = await fetch(`${url.origin}/settings`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: url.origin, authorization: `Bearer ${token}`, "sec-fetch-site": "cross-site" },
    body: JSON.stringify({ action: "snapshot" }),
  });
  assert.equal(crossSite.status, 403);

  const badToken = await fetch(`${url.origin}/settings`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: url.origin, authorization: "Bearer wrong" },
    body: JSON.stringify({ action: "snapshot" }),
  });
  assert.equal(badToken.status, 403);

  const good = await fetch(`${url.origin}/settings`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: url.origin, authorization: `Bearer ${token}`, "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ action: "snapshot" }),
  });
  assert.equal(good.status, 200);
});

// --- M-4: Auth-before-validation, locateSdkRuntime, native-server projection, qpanda_compat bool ---

test("[M-4] callBuiltin checks authorization before validateCall, locateSdkRuntime canonicalizes, native-server validates projection and qpanda_compat rejects bool limit", async t => {
  const f = await fixture(t);
  let validated = 0;
  f.backend.validateCall = async () => { validated++; throw new Error("should not validate when unauthorized"); };
  await f.settings.command({ action: "tool.set", id: "calculate", enabled: false, revision: (await f.settings.snapshot()).revision });
  await assert.rejects(f.settings.callBuiltin("calculate", {}), /禁止/);
  assert.equal(validated, 0);

  // locateSdkRuntime rejects symlinked mcp.json and traversal in entry.
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oq-m4-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const pluginDir = path.join(dir, "plugin"), realManifest = path.join(dir, "real-mcp.json");
  await fs.mkdir(pluginDir);
  await fs.writeFile(realManifest, JSON.stringify({ mcpServers: { openquantum: { args: [path.join(root, "runtime/chatgpt/main.mjs")] } } }));
  await fs.symlink(realManifest, path.join(pluginDir, "mcp.json"));
  await assert.rejects(locateSdkRuntime(pluginDir), /manifest|Invalid/);

  // native-server rejects malformed OPENQUANTUM_NATIVE_PROJECTION.
  await assert.rejects(run(process.execPath, [path.join(root, "runtime/chatgpt/native-server.mjs"), "native:./quantum-practices-tools.mjs"], {
    cwd: root,
    env: { ...process.env, OPENQUANTUM_NATIVE_PROJECTION: "[]" },
  }));

  // qpanda_compat rejects bool limit (True/False).
  const checkBoolPy = `
import asyncio, sys, types
sys.path.insert(0, ${JSON.stringify(path.join(root, "runtime/chatgpt/external"))})
fake_pkg = types.ModuleType("pyqpanda3")
fake_ham = types.ModuleType("pyqpanda3.hamiltonian")
fake_ham.PauliOperator = lambda x: x
sys.modules["pyqpanda3"] = fake_pkg
sys.modules["pyqpanda3.hamiltonian"] = fake_ham
from qpanda_compat import install_runtime_adapters
class Dummy: pass
u, r = Dummy(), Dummy()
for name in ["create_circuit_observable_binding", "estimate", "batch_estimate", "add_product_rule", "add_zip_rule"]:
    setattr(u, name, None)
r._task_managers = {"t1": object()}
install_runtime_adapters(u, r)
async def main():
    for bad in (True, False):
        try:
            await u.list_my_tasks(bad)
            raise SystemExit("BOOL_ACCEPTED")
        except ValueError:
            pass
    res = await u.list_my_tasks(1)
    assert res["status"] == "success"
asyncio.run(main())
`;
  await run("python3", ["-c", checkBoolPy]);
});

test("[C-3] validateHardwareToolArguments blocks expanded secret keys across nested structures", () => {
  for (const key of ["api_key", "apiKey", "accessToken", "auth_token", "passwd", "password", "private_key", "config_path", "cookie", "credentials", "client_secret"]) {
    assert.throws(() => validateHardwareToolArguments("quantum_hardware", "list_devices", { nested: [{ [key]: "val" }] }), /凭据/);
  }
  assert.ok(BLOCKED_ACCOUNT_OPERATIONS.has("setup_ibm_quantum_account_tool"));
});
