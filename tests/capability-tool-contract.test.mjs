import assert from "node:assert/strict";
import { globSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  readDeclaredMcpToolContract,
  readDeclaredNativeToolContracts,
  readDefaultCapabilityContractChecks,
} from "../scripts/lib/capability-tool-contract.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

test("MCP contract reader returns policy-owned Tool effects and evidence", () => {
  assert.deepEqual(
    readDeclaredMcpToolContract({
      projectRoot,
      capabilityId: "fieldqkit-hardware",
      serverName: "fieldqkit",
    }),
    [
      { name: "inspect_fieldqkit_setup", effect: "read-only", effectEvidence: "mcp-annotations" },
      { name: "discover_fieldqkit_backends", effect: "workspace-write", effectEvidence: "mcp-annotations" },
    ],
  );
});

test("MCP contract reader fails closed for undeclared capabilities and servers", () => {
  assert.throws(
    () =>
      readDeclaredMcpToolContract({
        projectRoot,
        capabilityId: "missing-capability",
        serverName: "missing_server",
      }),
    /must declare capability missing-capability exactly once/,
  );
  assert.throws(
    () =>
      readDeclaredMcpToolContract({
        projectRoot,
        capabilityId: "fieldqkit-hardware",
        serverName: "missing_server",
      }),
    /must declare MCP server missing_server exactly once/,
  );
});

test("reviewed-source contracts carry their repository evidence reference", () => {
  const contracts = readDeclaredMcpToolContract({
    projectRoot,
    capabilityId: "qiskit-circuit-workbench",
    serverName: "qiskit",
  });

  assert.ok(
    contracts.every(
      (contract) =>
        contract.effectEvidence === "reviewed-source" &&
        contract.effectEvidenceRef ===
          "docs/integrations/QISKIT_MCP_EFFECT_REVIEW.md",
    ),
  );
});

test("native Tool contract reader returns Provider, activation and effect", () => {
  assert.deepEqual(
    readDeclaredNativeToolContracts({
      projectRoot,
      capabilityId: "platform-diagnostics",
    }),
    [
      {
        name: "bash",
        providerPlugin: "@deepseek-ai/dsh-tool-bash",
        activation: "conditional",
        contractCheck: "tests/harness-native-quantum.test.mjs",
        effect: "external-write",
        effectEvidence: "conservative-provider",
      },
      {
        name: "pwsh",
        providerPlugin: "@deepseek-ai/dsh-tool-pwsh",
        activation: "conditional",
        contractCheck: "tests/harness-native-quantum.test.mjs",
        effect: "external-write",
        effectEvidence: "conservative-provider",
      },
    ],
  );
});

test("in-process quantum capabilities use the shared native Tool Provider", () => {
  assert.deepEqual(
    readDeclaredNativeToolContracts({
      projectRoot,
      capabilityId: "quantum-ground-state",
    }),
    [
      {
        name: "solve_and_validate_ground_state",
        providerPlugin: "./native-quantum-tools.mjs",
        activation: "always",
        contractCheck: "tests/native-quantum-tools.test.mjs",
        effect: "workspace-write",
        effectEvidence: "conservative-provider",
      },
    ],
  );
});

test("default contract checks are derived from package MCP and native Tool policy", () => {
  assert.deepEqual(readDefaultCapabilityContractChecks({ projectRoot }), [
    ".agents/skills/fatqat-workbench/test/mcp.test.mjs",
    ".agents/skills/fieldqkit-hardware/test/mcp.test.mjs",
    ".agents/skills/qec-memory-experiment/test/mcp.test.mjs",
    ".agents/skills/qmclaw-workbench/test/tool-provider.test.mjs",
    ".agents/skills/qpanda-qubo/test/mcp.test.mjs",
    ".agents/skills/quantum-circuit-verification/test/mcp.test.mjs",
    ".agents/skills/quantum-information-audit/test/mcp.test.mjs",
    ".agents/skills/tyxonq-workbench/test/mcp.test.mjs",
    "tests/bloqade-contracts.test.mjs",
    "tests/candidate-tools-contracts.test.mjs",
    "tests/flagquantum-contracts.test.mjs",
    "tests/hamiltonian-contracts.test.mjs",
    "tests/harness-native-quantum.test.mjs",
    "tests/interop-contracts.test.mjs",
    "tests/metriq-data.test.mjs",
    "tests/mitiq-contracts.test.mjs",
    "tests/native-quantum-tools.test.mjs",
    "tests/pairinteraction-contracts.test.mjs",
    "tests/paper-tools-contracts.test.mjs",
    "tests/quantum-learning.test.mjs",
    "tests/quantum-practices.test.mjs",
    "tests/sdk-cloud-contracts.test.mjs",
    "tests/sdk-compilers-contracts.test.mjs",
    "tests/sdk-devices-contracts.test.mjs",
    "tests/sdk-differentiable-contracts.test.mjs",
    "tests/sdk-expansion-circuits-contracts.test.mjs",
    "tests/sdk-expansion-cloud-control-contracts.test.mjs",
    "tests/sdk-expansion-io-contracts.test.mjs",
    "tests/sdk-expansion-resources-contracts.test.mjs",
    "tests/sdk-gaps-cloud-contracts.test.mjs",
    "tests/sdk-gaps-control-contracts.test.mjs",
    "tests/sdk-gaps-domestic-contracts.test.mjs",
    "tests/sdk-gaps-simulation-contracts.test.mjs",
    "tests/unitary-next-contracts.test.mjs",
    "tests/unitary-tools-contracts.test.mjs",
  ]);
});

test("top-level suite and remaining policy contracts cover the full test union exactly once", () => {
  const topLevel = globSync("tests/*.test.mjs", { cwd: projectRoot }).map(file => file.split(path.sep).join("/"));
  const all = readDefaultCapabilityContractChecks({ projectRoot });
  const remaining = readDefaultCapabilityContractChecks({ projectRoot, excludeTopLevel: true });
  const combined = [...topLevel, ...remaining];
  assert.deepEqual(new Set(combined), new Set([...topLevel, ...all]));
  assert.equal(combined.length, new Set(combined).size);
});
