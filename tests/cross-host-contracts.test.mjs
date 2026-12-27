import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Context, Service } from "@deepseek-ai/cordis";
import ToolRuntime from "@deepseek-ai/dsh-tools";
import Skills from "@deepseek-ai/dsh-skill";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createDesktopApplication } from "../src/settings/desktop/application.mjs";
import { apply as applyDesktopProvider } from "../src/settings/desktop/provider.mjs";
import { createBackend } from "../runtime/chatgpt/backend.mjs";
import { createMcpServer } from "../runtime/chatgpt/server.mjs";
import { EXECUTE_TOOL } from "../runtime/chatgpt/agent-tools.mjs";
import { DISCOVER_TOOL } from "../src/settings/codex/preparation.mjs";
import { Settings } from "../src/settings/codex/application.mjs";
import { toolDefinitions as dshNativeQuantum } from "../runtime/openquantum/agent-presets/openquantum/native-quantum-tools.mjs";
import { toolDefinitions as dshMetriq } from "../runtime/openquantum/agent-presets/openquantum/metriq-data-tools.mjs";
import { toolDefinitions as dshPractices } from "../runtime/openquantum/agent-presets/openquantum/quantum-practices-tools.mjs";
import { validateReport } from "../.agents/skills/platform-diagnostics/validators/validate-report.mjs";
import { diagnoseCodex } from "../runtime/chatgpt/platform-diagnostics.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const productVersion = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8")).version;
const dshNativeByName = new Map([...dshNativeQuantum, ...dshMetriq, ...dshPractices].map(tool => [tool.name, tool]));
const groundStateFixture = JSON.parse(
  await fs.readFile(path.join(root, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json"), "utf8"),
);

const noopCredentials = () => ({
  resolve: async () => undefined,
  describe: async () => ({ configured: false, writable: true, source: "fixture" }),
  set: async () => {},
  unset: async () => {},
  remove: async () => {},
});

async function createDualHostHarness(t) {
  const base = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-cross-host-contracts-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));

  const desktopDir = path.join(base, "desktop");
  const app = await createDesktopApplication({ root, directory: desktopDir, credentials: noopCredentials() });
  const ctx = new Context();
  const fibers = [];
  fibers.push(await ctx.plugin(SystemPrompt), await ctx.plugin(ToolRuntime, { mode: "native" }), await ctx.plugin(Skills));
  class Capabilities extends Service { constructor(c) { super(c, "openquantumCapabilities"); this.application = app; } }
  class Approval extends Service { constructor(c) { super(c, "approval"); } async request() { return "allowed-once"; } }
  fibers.push(await ctx.plugin(Capabilities), await ctx.plugin(Approval));
  fibers.push(await ctx.plugin({ name: "desktop-cross-host-test", inject: ["tools", "skills", "openquantumCapabilities"], apply: applyDesktopProvider }));

  const codexDir = path.join(base, "codex");
  const codexHome = path.join(base, "codex-home");
  await fs.mkdir(codexHome, { recursive: true });
  const codexBackend = await createBackend({ root });
  const codexSettings = new Settings({
    backend: codexBackend,
    credentials: noopCredentials(),
    directory: codexDir,
    codexHome,
    skillRoot: path.join(root, ".agents/skills"),
  });
  const mcpServer = createMcpServer({
    backend: codexBackend,
    settings: codexSettings,
    connections: {},
    credentialWindow: null,
    html: "<html></html>",
    release: { version: productVersion },
  });
  const client = new Client({ name: "cross-host-contracts-test", version: "1.0.0" });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await mcpServer.connect(right);
  await client.connect(left);

  t.after(async () => {
    await client.close();
    await mcpServer.close();
    await codexBackend.close();
    for (const fiber of fibers.reverse()) await fiber.dispose();
    await app.close();
  });

  const agent = {};
  return {
    desktopSchemas: () => new Map(ctx.tools.schemas().map(schema => [schema.name, schema])),
    discoverCodex: (skillId, toolName) => client.callTool({ name: DISCOVER_TOOL, arguments: { skillId, toolName } }),
    callDesktop: (name, args) => ctx.tools.execute({ name, arguments: args, callId: crypto.randomUUID(), agent, signal: new AbortController().signal }),
    callCodex: (skillId, toolName, args) => client.callTool({ name: EXECUTE_TOOL, arguments: { skillId, toolName, arguments: args } }),
  };
}

test("shared native scientific Tools expose consistent contracts, return identical results, and reject invalid inputs with matching semantics across hosts", { timeout: 60000 }, async t => {
  const { desktopSchemas, discoverCodex, callDesktop, callCodex } = await createDualHostHarness(t);
  const desktopSchemaByName = desktopSchemas();

  const cases = [
    {
      skillId: "qmclaw-workbench",
      toolName: "list_qmclaw_experiments",
      validArgs: {},
      invalidArgs: { unexpected: true },
      dshErrorPattern: /accepts no arguments/i,
      hostErrorPattern: /Invalid arguments|合同|additional|unexpected/i,
      structured: true,
    },
    {
      skillId: "qmclaw-workbench",
      toolName: "simulate_qmclaw_experiment",
      validArgs: { experiment: "rabi", qubits: ["Q0"], seed: 31, points: 16, shots: 16 },
      invalidArgs: { experiment: "rabi", qubits: ["Q0"], points: 15 },
      dshErrorPattern: /points must be an integer at least 16/i,
      hostErrorPattern: /Invalid arguments|合同|points|minimum/i,
      structured: true,
    },
    {
      skillId: "quantum-ground-state",
      toolName: "solve_and_validate_ground_state",
      validArgs: { request: groundStateFixture },
      invalidArgs: { request: groundStateFixture, outputPath: "/tmp/forbidden.json" },
      dshErrorPattern: /arguments must contain exactly: request/i,
      hostErrorPattern: /Invalid arguments|合同|additional|outputPath|request/i,
      structured: true,
    },
    {
      skillId: "quantum-practices",
      toolName: "quantum_practices",
      validArgs: { action: "list", limit: 3 },
      invalidArgs: { action: "unknown_action" },
      dshErrorPattern: /action|invalid|unsupported/i,
      hostErrorPattern: /Invalid arguments|合同|allowed values|enum|action/i,
      structured: false,
    },
    {
      skillId: "metriq-data",
      toolName: "metriq_benchmarks",
      validArgs: { action: "list", limit: 3 },
      invalidArgs: { action: "invalid_action" },
      dshErrorPattern: /action|invalid|unsupported/i,
      hostErrorPattern: /Invalid arguments|合同|allowed values|enum|action/i,
      structured: false,
    },
  ];

  for (const item of cases) {
    const dshTool = dshNativeByName.get(item.toolName);
    assert.ok(dshTool, `DSH native provider must expose ${item.toolName}`);

    const desktopSchema = desktopSchemaByName.get(item.toolName)?.parameters;
    const codexDiscovered = (await discoverCodex(item.skillId, item.toolName)).structuredContent;
    const codexSchema = codexDiscovered?.tool?.inputSchema;
    assert.ok(desktopSchema && codexSchema, `${item.toolName} must expose input schemas on both hosts`);
    assert.equal(desktopSchema.type, "object");
    assert.equal(codexSchema.type, "object");
    assert.equal(desktopSchema.additionalProperties, false);
    assert.equal(codexSchema.additionalProperties, false);
    assert.deepEqual(Object.keys(desktopSchema.properties ?? {}).sort(), Object.keys(dshTool.parameters.properties ?? {}).sort());
    assert.deepEqual(Object.keys(codexSchema.properties ?? {}).sort(), Object.keys(dshTool.parameters.properties ?? {}).sort());
    assert.deepEqual([...(desktopSchema.required ?? [])].sort(), [...(dshTool.parameters.required ?? [])].sort());
    assert.deepEqual([...(codexSchema.required ?? [])].sort(), [...(dshTool.parameters.required ?? [])].sort());

    const dshRaw = await dshTool.execute(item.validArgs);
    const dshRendered = dshTool.output.render(item.validArgs, dshRaw);
    const desktopRes = await callDesktop(item.toolName, item.validArgs);
    const codexRes = await callCodex(item.skillId, item.toolName, item.validArgs);

    assert.equal(desktopRes.isError, false, `${item.toolName} failed on Desktop: ${JSON.stringify(desktopRes)}`);
    assert.notEqual(codexRes.isError, true, `${item.toolName} failed on Codex: ${JSON.stringify(codexRes)}`);

    if (item.structured) {
      assert.deepEqual(desktopRes.value.structuredContent, dshRaw, `${item.toolName} Desktop structuredContent diverged from DSH`);
      assert.deepEqual(codexRes.structuredContent, dshRaw, `${item.toolName} Codex structuredContent diverged from DSH`);
      assert.deepEqual(desktopRes.value.content, dshRendered, `${item.toolName} Desktop text diverged from DSH`);
      assert.deepEqual(codexRes.content, dshRendered, `${item.toolName} Codex text diverged from DSH`);
    } else {
      assert.deepEqual(desktopRes.value.content, dshRendered, `${item.toolName} Desktop content diverged from DSH`);
      assert.deepEqual(codexRes.content, dshRendered, `${item.toolName} Codex content diverged from DSH`);
    }

    if (item.toolName === "solve_and_validate_ground_state") {
      const provenance = codexRes.structuredContent.validation.observations.find(obs => obs.id === "provenance.complete");
      assert.equal(provenance.status, "not_checked");
      assert.equal("acceptance" in codexRes.structuredContent.validation, false);
    }

    await assert.rejects(() => dshTool.execute(item.invalidArgs), item.dshErrorPattern, `${item.toolName} DSH must reject invalid input`);
    const desktopErr = await callDesktop(item.toolName, item.invalidArgs);
    const codexErr = await callCodex(item.skillId, item.toolName, item.invalidArgs);
    assert.equal(desktopErr.isError, true, `${item.toolName} Desktop must reject invalid input`);
    assert.equal(codexErr.isError, true, `${item.toolName} Codex must reject invalid input`);
    assert.equal(codexErr.structuredContent, undefined);
    assert.match(JSON.stringify(desktopErr), item.hostErrorPattern);
    assert.match(codexErr.content?.[0]?.text ?? "", item.hostErrorPattern);
  }
});

test("platform-diagnostics enforces manifest capability version 1.0.0 rather than product release version", { timeout: 60000 }, async t => {
  const readyFixture = JSON.parse(
    await fs.readFile(path.join(root, ".agents/skills/platform-diagnostics/evals/fixtures/ready-report.json"), "utf8"),
  );
  assert.deepEqual(validateReport(readyFixture), []);
  const wrongVersion = { ...readyFixture, capability: { ...readyFixture.capability, version: productVersion } };
  const errors = validateReport(wrongVersion);
  assert.ok(errors.some(msg => /manifest version "1\.0\.0"/.test(msg)), `Expected manifest version error, got: ${errors.join("; ")}`);

  const tmp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-diag-version-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const codexHome = path.join(tmp, "codex-home");
  const settingsHome = path.join(tmp, "settings-home");
  await fs.mkdir(codexHome, { recursive: true });
  await fs.mkdir(settingsHome, { recursive: true });
  const report = await diagnoseCodex({
    root,
    pluginRoot: root,
    environment: { ...process.env, CODEX_HOME: codexHome, OPENQUANTUM_PLUGIN_SETTINGS_HOME: settingsHome },
  });
  assert.equal(report.capability.id, "platform-diagnostics");
  assert.equal(report.capability.version, "1.0.0");
  assert.deepEqual(validateReport(report), []);
  const pkgCheck = report.checks.find(check => check.id === "codex.package");
  assert.ok(pkgCheck.evidence[0].includes(productVersion));
});
