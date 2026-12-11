import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { parse } from "yaml";
import { readCapabilities } from "../runtime/chatgpt/catalog.mjs";
import { externalContract } from "../runtime/chatgpt/external/catalog.mjs";
import { connectProvider } from "../runtime/chatgpt/provider-connection.mjs";
import { webMcpExclusions, webMcpPreset } from "../scripts/lib/web-mcp-profile.mjs";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const preset = await fs.readFile(path.join(root, "runtime/openquantum/agent-presets/openquantum/agent.cordis.yml"), "utf8");
const pilot = ["deepquantum_local", "mindquantum_local", "pyquil_local", "qcompute_local",
  "qibo_local", "qutrunk_local", "spinqit_local", "tensorcircuit_local"];
const rows = source => parse(source, { customTags: [{ tag: "tag:yaml.org,2002:js", resolve: expression => expression }] });
const activeServers = entries => entries.filter(row => row.config?.serverName && row.disabled !== true).map(row => row.config.serverName);
const compact = rows(webMcpPreset(preset, webMcpExclusions("compact")));
const full = rows(preset);

test("Web compact removes precisely eight registrations, retains L3 and primary providers, and full restores the source bytes", () => {
  assert.equal(webMcpPreset(preset, webMcpExclusions()), preset);
  assert.equal(webMcpPreset(preset, webMcpExclusions("full")), preset);
  assert.deepEqual(compact, full.filter(row => !pilot.includes(row.config?.serverName)));
  const active = activeServers(compact);
  assert.deepEqual(activeServers(full).filter(server => !active.includes(server)).sort(), pilot);
  for (const name of ["qcec_local", "hamiltonian_local", "toqito_audit", "qec_local", "pyzx_local", "symmer_local",
    "paulie_local", "graphix_local", "qpanda_qubo", "ldpc_local", "pennylane_local", "qiskit", "qiskit_docs", "braket_local", "mqt_ddsim_local"]) {
    assert.ok(active.includes(name), name);
  }
  assert.ok(compact.some(row => row.name === "./native-quantum-tools.mjs"), "native two-qubit ground-state provider");
  assert.deepEqual(rows(webMcpPreset(preset, webMcpExclusions("compact", "qibo_local, pyquil_local"))),
    full.filter(row => !pilot.includes(row.config?.serverName) || ["qibo_local", "pyquil_local"].includes(row.config.serverName)));
  assert.throws(() => webMcpExclusions("typo"), /WEB_MCP_PROFILE/);
  assert.throws(() => webMcpExclusions("compact", "qibo_loca"), /qibo_loca/);
});

test("Web Home switches from compact to full and all pilot capabilities remain available in Codex", async t => {
  const harnessHome = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-web-mcp-"));
  t.after(() => fs.rm(harnessHome, { recursive: true, force: true }));
  const projected = async (profile, include = "") => {
    await run(process.execPath, ["scripts/run-harness.mjs", "--dump-config"], { cwd: root,
      env: { ...process.env, DSH_HOME: harnessHome, OPENQUANTUM_WEB_MCP_PROFILE: profile, OPENQUANTUM_WEB_MCP_INCLUDE: include } });
    return fs.readFile(path.join(harnessHome, ".agent-presets/openquantum/agent.cordis.yml"), "utf8");
  };
  assert.deepEqual(rows(await projected("compact")), compact);
  const capabilities = await readCapabilities(root);
  for (const name of pilot) {
    const owner = capabilities.find(item => item.mcp.some(server => server.name === name));
    assert.equal(owner?.status, "available", name);
    assert.equal(owner.mcp.find(server => server.name === name).activation, "always", name);
  }
  const withQibo = activeServers(rows(await projected("compact", "qibo_local")));
  assert.deepEqual(withQibo, activeServers(full).filter(name => name === "qibo_local" || !pilot.includes(name)));
  assert.equal(await projected("full"), preset);
});

test("offline Web MCP tools/list measures input-schema bytes for both profiles", async t => {
  const servers = new Map((await readCapabilities(root)).flatMap(item => item.mcp.map(server => [server.name, server])));
  const enabled = new Set(activeServers(compact));
  const total = { connections: 0, tools: 0, schemaBytes: 0 };
  const kept = { ...total };
  for (const name of activeServers(full)) {
    const server = servers.get(name);
    // Use the pinned upstream tools/list for the two Qiskit servers. Local
    // Node MCPs expose their original Web schemas without preparing Python.
    let tools;
    if (server.external) {
      ({ tools } = await externalContract(root, name));
    } else {
      const client = await connectProvider({ key: name, kind: "mcp", entrypoint: server.entrypoint }, root);
      try { ({ tools } = await client.listTools()); } finally { await client.close(); }
    }
    assert.deepEqual(tools.map(tool => tool.name).sort(), (server.upstreamTools ?? server.tools).map(tool => tool.name).sort(), name);
    const schemaBytes = tools.reduce((sum, tool) => sum + Buffer.byteLength(JSON.stringify(tool.inputSchema)), 0);
    for (const counts of enabled.has(name) ? [total, kept] : [total]) {
      counts.connections++;
      counts.tools += tools.length;
      counts.schemaBytes += schemaBytes;
    }
  }
  assert.deepEqual([total.connections, kept.connections, total.tools, kept.tools], [66, 58, 78, 70]);
  assert.ok(kept.schemaBytes > 0 && total.schemaBytes > kept.schemaBytes);
  t.diagnostic(`Web MCP full=${JSON.stringify(total)}, compact=${JSON.stringify(kept)}, input-schema reduction=${total.schemaBytes - kept.schemaBytes} UTF-8 bytes`);
});
