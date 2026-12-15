import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildPlugin } from "../scripts/build-codex-plugin.mjs";
import { readSdkLibraries } from "../src/lib/sdk-access.mjs";
import { readCapabilities, providerGroups } from "../runtime/chatgpt/catalog.mjs";
import { Settings } from "../src/settings/codex/application.mjs";
import { locateSdkRuntime } from "../runtime/chatgpt/sdk-access.mjs";
import { installedMcpServer } from "../scripts/install-codex-plugin.mjs";
import { localModuleFiles } from "./helpers/module-graph.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);

test("SDK access survives archive, split installation and cached Skill relocation without enabling optional MCP", { timeout: 180000 }, async t => {
  const directory = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq sdk package "));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const { pluginRoot } = await buildPlugin({ root, output: path.join(directory, "build") });
  const server = path.join(pluginRoot, "server");
  for (const file of await localModuleFiles(root, ["src/lib/local-json-process.mjs"])) {
    assert.deepEqual(await fs.readFile(path.join(server, file)), await fs.readFile(path.join(root, file)), `Missing or stale shared dependency: ${file}`);
  }
  assert.equal(await locateSdkRuntime(pluginRoot), server);
  for (const entry of await readSdkLibraries(root)) {
    const project = entry.id === "quantum-algorithms" ? "examples/quantum-algorithms" : `.agents/skills/${entry.id}`;
    await fs.access(path.join(server, project, entry.nativeProject?.lock ?? (entry.language === "lean" ? "lake-manifest.json" : entry.language === "julia" ? "Manifest.toml" : "uv.lock")));
  }
  for (const file of ["scripts/setup-sdk.mjs", "scripts/setup-native-sdk.mjs", "scripts/setup-lean-sdk.mjs", "src/lib/sdk-lean.mjs", "scripts/setup-paper-tools.mjs", "scripts/setup-open-algorithm-examples.mjs", "scripts/setup-qdmi.mjs", "scripts/sdk-access.mjs", "src/lib/sdk-source.mjs", "src/lib/sdk_bootstrap.py", "src/lib/installed-python.mjs", "src/lib/check_python_install.py", ".agents/skills/qpanda-qubo/scripts/setup-native.mjs", "examples/quantum-algorithms/run.py"]) await fs.access(path.join(server, file));
  for (const name of ["native-example.py", "verify-positive.py"]) {
    const file = path.join(".agents/skills/quantum-metal-layout/references", name);
    assert.deepEqual(await fs.readFile(path.join(server, file)), await fs.readFile(path.join(root, file)), file);
  }
  // Test a real installed filesystem layout; no installer runs on the user's account.
  const runtime = path.join(directory, "installed runtime");
  await fs.rename(server, runtime);
  await fs.symlink(path.join(root, "node_modules"), path.join(runtime, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  await fs.writeFile(path.join(pluginRoot, "mcp.json"), JSON.stringify({ mcpServers: { openquantum: installedMcpServer(runtime, path.dirname(process.execPath)) } }));
  const cached = path.join(directory, "host cache", "openquantum");
  await fs.cp(pluginRoot, cached, { recursive: true });
  assert.equal(await locateSdkRuntime(cached), runtime);
  const script = path.join(cached, "skills/tenpy-ground-state/scripts/sdk-access.mjs");
  assert.deepEqual(await fs.readFile(path.join(path.dirname(script), "cli-entrypoint.mjs")),
    await fs.readFile(path.join(root, "src/lib/cli-entrypoint.mjs")));
  const environment = { ...process.env, OPENQUANTUM_PLUGIN_SETTINGS_HOME: path.join(directory, "isolated settings") };
  await t.test("relocated numerical MCP services and independent Validators retain their runtime schemas", async () => {
    const cases = [
      ["qec-memory-experiment", "noisy.json", "validateExperiment", ["run_qec_memory_experiment"]],
      ["hamiltonian-simulation", "trotter-2.json", "validateSimulation", ["simulate_hamiltonian"]],
      ["qpanda-qubo", "model.json", "validateQubo", ["solve_qpanda_qubo", "model_and_solve_qpanda_qubo"]],
      ["ldpc-decoding", "parity.json", "validateDecoding", ["decode_ldpc_syndromes"]],
      ["pyzx-optimization", "default.json", "validateResult", ["optimize_pyzx_circuit"]],
      ["symmer-tapering", "default.json", "validateResult", ["taper_symmer_hamiltonian"]],
      ["paulie-algebra", "default.json", "validateResult", ["analyze_paulie_algebra"]],
      ["graphix-mbqc", "default.json", "validateResult", ["simulate_graphix_pattern"]],
    ];
    for (const [id, fixture, validator, names] of cases) {
      const relative = path.join(".agents/skills", id);
      const source = path.join(root, relative), installed = path.join(runtime, relative);
      for (const filename of (await fs.readdir(path.join(source, "artifacts"))).filter(file => file.endsWith(".schema.json"))) {
        assert.deepEqual(await fs.readFile(path.join(installed, "artifacts", filename)),
          await fs.readFile(path.join(source, "artifacts", filename)), `${id}: runtime schema ${filename}`);
      }
      await assert.rejects(fs.access(path.join(installed, "evals/fixtures", fixture)), { code: "ENOENT" });
      const module = await import(pathToFileURL(path.join(installed, "validators/validate-result.mjs")));
      const validation = module[validator](JSON.parse(await fs.readFile(path.join(source, "evals/fixtures", fixture), "utf8")));
      assert.deepEqual(validation.observations.filter(item => item.status === "fail"), [], id);
      assert.equal(validation.observations.find(item => item.id === "provenance.complete").status, "not_checked");
      if ([
        "qec-memory-experiment",
        "hamiltonian-simulation",
        "qpanda-qubo",
        "ldpc-decoding",
        "pyzx-optimization",
        "symmer-tapering",
        "paulie-algebra",
        "graphix-mbqc",
      ].includes(id)) {
        const materialized = await import(pathToFileURL(path.join(installed, "validators/validate-materialized.mjs")));
        const report = await import(pathToFileURL(path.join(installed, "core/render-report.mjs")));
        assert.equal(typeof materialized.validateMaterializedResult, "function");
        assert.equal(typeof report.renderReport, "function");
      }
      for (const file of (await fs.readdir(path.join(source, "validators"))).filter(f => /\.(?:mjs|py)$/.test(f))) {
        assert.deepEqual(await fs.readFile(path.join(installed, "validators", file)), await fs.readFile(path.join(source, "validators", file)));
      }
      const client = new Client({ name: "relocated-numerical-contract", version: "1.0.0" });
      const transport = new StdioClientTransport({ command: process.execPath,
        args: [path.join(installed, "mcp/server.mjs")], cwd: runtime, env: environment, stderr: "pipe" });
      let stderr = "";
      transport.stderr.on("data", bytes => { stderr += bytes; });
      try {
        await client.connect(transport, { timeout: 10000 });
        const listed = await client.listTools();
        assert.deepEqual(listed.tools.map(tool => tool.name).sort(), [...names].sort(), id);
      } catch (error) {
        t.diagnostic(stderr);
        throw error;
      } finally { await client.close(); }
    }
  });
  const { stdout } = await run(process.execPath, [script, "inspect", "tenpy-ground-state"], { cwd: directory, env: environment });
  const result = JSON.parse(stdout);
  assert.equal(result.project, path.join(runtime, ".agents/skills/tenpy-ground-state"));
  assert.equal(result.setup.tool, "prepare_openquantum_skill");
  assert.equal(result.setup.sdkId, "tenpy-ground-state");
  assert.equal(result.run.command, path.join(environment.OPENQUANTUM_PLUGIN_SETTINGS_HOME, "environments/python/tenpy-ground-state", process.platform === "win32" ? "Scripts/python.exe" : "bin/python"));
  assert.equal(result.dashboard.state, "not_installed");
  assert.equal(result.environmentState, "not_prepared");
  const caseAlias = path.join(path.dirname(cached), "OpenQuantum");
  try { await fs.realpath(caseAlias); }
  catch (error) {
    assert.equal(error.code, "ENOENT");
    await fs.symlink(cached, caseAlias, process.platform === "win32" ? "junction" : "dir");
  }
  const aliasedScript = path.join(caseAlias, "skills/tenpy-ground-state/scripts/sdk-access.mjs");
  const aliased = JSON.parse((await run(process.execPath, ["--preserve-symlinks-main", aliasedScript, "inspect", "tenpy-ground-state"], { cwd: directory, env: environment })).stdout);
  assert.equal(aliased.project, result.project);
  assert.equal(aliased.environmentState, "not_prepared");
  const discovery = JSON.parse((await run(process.execPath, [path.join(cached, "skills/quantum-sdk-workbench/scripts/sdk-access.mjs"), "list"], { env: environment })).stdout);
  assert.ok(discovery.some(entry => entry.id === "quantum-algorithms"));
  assert.ok(discovery.some(entry => entry.id === "netqasm-network"));
  assert.ok(discovery.some(entry => entry.id === "ppvm-simulation"));
  await fs.access(path.join(runtime, ".agents/skills/ppvm-simulation/references/native-example.py"));
  const ppvmDomain = await fs.readFile(path.join(cached, "skills/ppvm-simulation/references/domain.md"), "utf8");
  assert.match(ppvmDomain, /https:\/\/github\.com\/xi-zhao\/OpenQuantum\/blob\/[0-9a-f]{40}\/\.agents\/skills\/ppvm-simulation\/references\/native-example\.py/);
  const pasqalScript = path.join(cached, "skills/pasqal-experiments/scripts/pasqal-cloud.mjs");
  await fs.access(pasqalScript);
  const pasqalSkill = await fs.readFile(path.join(cached, "skills/pasqal-experiments/SKILL.md"), "utf8");
  assert.match(pasqalSkill, /scripts\/pasqal-cloud.mjs/);
  for (const args of [["prepare"], ["-c", "arbitrary.py"], ["cancel", "--receipt", "receipt.json"]]) {
    await assert.rejects(run(process.execPath, [pasqalScript, ...args], { cwd: directory, env: { ...environment,
      CODEX_HOME: path.join(directory, "isolated codex"), OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE: "org.openquantum.invalid-never-read" } }), error => {
      assert.match(error.stderr, /仅支持|必要参数或明确确认/);
      assert.doesNotMatch(error.stderr, /ERR_MODULE_NOT_FOUND|系统凭据库|arbitrary.py/);
      return true;
    });
  }
  const pluginCapabilities = await readCapabilities(runtime);
  const optionalIds = ["fieldqkit-hardware", "oqc-cloud", "classiq-synthesis", "netqasm-network"];
  for (const id of optionalIds) {
    const capability = pluginCapabilities.find(entry => entry.id === id);
    assert.equal(capability.status, "available", id);
    assert.equal(capability.optIn, true, id);
    await fs.access(path.join(cached, "skills", id, "SKILL.md"));
  }
  const providers = providerGroups(pluginCapabilities);
  const { tools } = JSON.parse(await fs.readFile(path.join(runtime, "dist/chatgpt/capabilities.json"), "utf8"));
  const settings = new Settings({
    backend: { sourceCapabilities: pluginCapabilities, providers, tools,
      providerFor: name => providers.find(provider => provider.tools.some(tool => tool.name === name))?.key },
    credentials: { resolve: async () => null, describe: async () => ({ configured: false }) },
    directory: path.join(directory, "isolated settings"), codexHome: path.join(directory, "isolated codex"), skillRoot: path.join(cached, "skills"),
  });
  const snapshot = await settings.snapshot();
  const listed = await settings.listTools();
  for (const id of optionalIds) {
    const capability = pluginCapabilities.find(entry => entry.id === id);
    const provider = providers.find(provider => provider.key === capability.mcp[0].name);
    assert.equal(provider.defaultEnabled, false, id);
    assert.equal(snapshot.providers.find(item => item.id === provider.key).enabled, true, id);
    for (const name of capability.tools) {
      assert.equal(snapshot.tools.find(tool => tool.id === name).enabled, true, name);
      assert.ok(listed.some(tool => tool.name === name), name);
    }
  }
  const algorithms = pluginCapabilities.find(entry => entry.id === "quantum-algorithms");
  assert.equal(algorithms.status, "available");
  assert.equal(algorithms.hostTools.length, 2);
  assert.deepEqual(algorithms.tools, []); // Host execution is not a new MCP Tool.
  const workbench = await fs.readFile(path.join(cached, "skills/quantum-sdk-workbench/SKILL.md"), "utf8");
  assert.match(workbench, /原生 SDK/);
  await fs.access(path.join(cached, "skills/netqasm-network/SKILL.md"));
  // Exercise the relocated bundle over real stdio. Observing spawn in this
  // process distinguishes a static catalog from eager provider handshakes.
  const trace = path.join(directory, "provider-starts.jsonl");
  const preload = path.join(directory, "trace-spawn.mjs");
  await fs.writeFile(preload, `import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const spawn = cp.spawn;
cp.spawn = function(command, args, options) {
  fs.appendFileSync(${JSON.stringify(trace)}, JSON.stringify({ command, args }) + '\\n');
  return spawn.call(this, command, args, options);
};
syncBuiltinESMExports();\n`);
  const transport = new StdioClientTransport({
    command: process.execPath, args: ["--import", preload, path.join(runtime, "runtime/chatgpt/main.mjs"), "--stdio"], cwd: directory,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      CODEX_HOME: path.join(directory, "stdio codex"), OPENQUANTUM_PLUGIN_ROOT: cached,
      OPENQUANTUM_PLUGIN_SETTINGS_HOME: path.join(directory, "stdio settings"),
      OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE: `org.openquantum.test.${randomUUID()}` }, stderr: "pipe",
  });
  let stderr = "";
  transport.stderr.on("data", bytes => { stderr += bytes; });
  const client = new Client({ name: "on-demand-package-test", version: "1.0.0" });
  const started = performance.now();
  try {
    await client.connect(transport, { timeout: 15000 });
    const listed = await client.listTools();
    assert.ok(listed.tools.some(tool => tool.name === "execute_openquantum_tool"));
    await assert.rejects(fs.access(trace), { code: "ENOENT" });
    t.diagnostic(`Relocated MCP handshake and tools/list: ${Math.round(performance.now() - started)} ms; zero provider processes`);
    const reference = await client.callTool({ name: "execute_openquantum_tool", arguments: { skillId: "quantum-practices", toolName: "quantum_practices", arguments: { action: "search", query: "QFT", limit: 1 } } });
    assert.notEqual(reference.isError, true, JSON.stringify(reference));
    assert.match(JSON.stringify(reference.content), /QFT|Fourier/i);
    const starts = (await fs.readFile(trace, "utf8")).trim().split("\n").map(JSON.parse);
    assert.equal(starts.length, 1);
    assert.equal(starts[0].args.at(-1), "native:./quantum-practices-tools.mjs");
    await assert.rejects(fs.access(path.join(runtime, "examples/quantum-algorithms/.venv")), { code: "ENOENT" });
    assert.equal((await locateSdkRuntime(cached)), runtime);
  } catch (error) {
    t.diagnostic(stderr);
    throw error;
  } finally { await client.close(); }
});
