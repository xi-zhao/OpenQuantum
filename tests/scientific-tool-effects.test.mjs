import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { auditCapabilityPackages } from "../scripts/lib/capability-package-audit.mjs";
import { scientificResultAdapter } from "../runtime/openquantum/agent-presets/openquantum/scientific-result-adapters.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

test("Tool effects include evidence writes performed by the composed Host hook", async () => {
  const report = await auditCapabilityPackages({ projectRoot });
  assert.equal(report.status, "pass", report.issues.join("\n"));
  const materializingTools = [];
  const l3Capabilities = new Set(
    report.packages.filter((pkg) => pkg.level === "L3").map((pkg) => pkg.id),
  );
  const materializedCapabilities = new Set();
  for (const capability of report.packages) {
    const tools = [
      ...capability.execution.nativeTools,
      ...capability.execution.mcpServers.flatMap((server) =>
        server.tools.map((tool) => ({
          ...tool,
          name: `mcp__${server.name}__${tool.name}`,
        })),
      ),
    ];
    let capabilityHasMaterializer = false;
    for (const tool of tools) {
      const adapter = scientificResultAdapter(tool.name);
      if (typeof adapter?.materialize !== "function") continue;
      capabilityHasMaterializer = true;
      materializedCapabilities.add(capability.id);
      materializingTools.push(tool.name);
      assert.equal(
        capability.level,
        "L3",
        `${tool.name} has a registered scientific Materializer and must belong to an L3 capability`,
      );
      assert.equal(
        adapter.descriptor.capabilityId,
        capability.id,
        `${tool.name} adapter capabilityId must match its owning capability`,
      );
      assert.ok(
        ["workspace-write", "external-write"].includes(tool.effect),
        `${tool.name} writes evidence after execution; its complete call cannot be read-only`,
      );
    }
    if (capability.level === "L3") {
      assert.equal(
        capabilityHasMaterializer,
        true,
        `L3 capability ${capability.id} must register at least one materializing scientific adapter`,
      );
    }
  }
  assert.deepEqual([...materializedCapabilities].sort(), [...l3Capabilities].sort());
  assert.ok(materializingTools.includes("solve_and_validate_ground_state"));
  assert.ok(materializingTools.includes("mcp__toqito_audit__audit_density_matrix"));
  assert.ok(materializingTools.includes("mcp__qcec_local__verify_circuit_equivalence"));
  assert.ok(materializingTools.includes("mcp__qec_local__run_qec_memory_experiment"));
  assert.ok(materializingTools.includes("mcp__hamiltonian_local__simulate_hamiltonian"));
  for (const name of [
    "mcp__qpanda_qubo__solve_qpanda_qubo",
    "mcp__qpanda_qubo__model_and_solve_qpanda_qubo",
    "mcp__ldpc_local__decode_ldpc_syndromes",
    "mcp__pyzx_local__optimize_pyzx_circuit",
    "mcp__symmer_local__taper_symmer_hamiltonian",
    "mcp__paulie_local__analyze_paulie_algebra",
    "mcp__graphix_local__simulate_graphix_pattern",
  ]) assert.ok(materializingTools.includes(name));
  assert.equal(materializingTools.length, 12);
});

test("package MCP readOnlyHint annotations match policy effects except reviewed-source overrides", async () => {
  const catalogPath = path.join(projectRoot, "dist/chatgpt/capabilities.json");
  assert.ok(
    fs.existsSync(catalogPath),
    "Bundled catalog dist/chatgpt/capabilities.json is required; run node scripts/build-chatgpt.mjs first",
  );
  const report = await auditCapabilityPackages({ projectRoot });
  assert.equal(report.status, "pass", report.issues.join("\n"));
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const bundledByName = new Map(catalog.tools.map((tool) => [tool.name, tool]));
  const expectedPackageTools = [];
  const verifiedAnnotationTools = [];
  const verifiedReviewedTools = [];
  for (const capability of report.packages) {
    for (const server of capability.execution.mcpServers) {
      if (server.source !== "package") continue;
      for (const tool of server.tools) {
        const key = `${capability.id}/${server.name}/${tool.name}`;
        expectedPackageTools.push(key);
        const bundled = bundledByName.get(tool.name);
        assert.ok(bundled, `Missing bundled catalog entry for package MCP tool ${key}`);
        if (server.effectEvidence === "reviewed-source") {
          assert.ok(
            typeof server.effectEvidenceRef === "string" && server.effectEvidenceRef.length > 0,
            `${capability.id}/${server.name} reviewed-source override requires effectEvidenceRef`,
          );
          verifiedReviewedTools.push(key);
          continue;
        }
        assert.equal(server.effectEvidence, "mcp-annotations", key);
        assert.equal(
          bundled.annotations?.readOnlyHint,
          tool.effect === "read-only",
          `${key}: readOnlyHint (${String(bundled.annotations?.readOnlyHint)}) must match policy effect (${tool.effect})`,
        );
        verifiedAnnotationTools.push(key);
      }
    }
  }
  assert.ok(expectedPackageTools.length > 0, "Expected package MCP tools in capability policy");
  assert.ok(verifiedAnnotationTools.length > 0, "Expected mcp-annotations tools in capability policy");
  assert.deepEqual(
    [...verifiedAnnotationTools, ...verifiedReviewedTools].sort(),
    [...expectedPackageTools].sort(),
  );
});
