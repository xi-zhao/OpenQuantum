import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";
import { auditCapabilityPackages } from "../scripts/lib/capability-package-audit.mjs";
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

test("every L2 and L3 offline eval runner is referenced by default CI tests", async () => {
  const report = await auditCapabilityPackages({ projectRoot });
  assert.equal(report.status, "pass", report.issues.join("\n"));
  const pkgJson = JSON.parse(
    fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"),
  );
  const testP1 = pkgJson.scripts["test:p1"] ?? "";
  assert.ok(testP1.includes("tests/*.test.mjs"), "test:p1 must execute tests/*.test.mjs");
  assert.ok(
    testP1.includes("npm run capability:contracts:test"),
    "test:p1 must execute capability:contracts:test",
  );
  assert.ok(
    testP1.includes("npm run capability:quantum-ground-state:test"),
    "test:p1 must execute capability:quantum-ground-state:test",
  );
  const defaultChecks = new Set(readDefaultCapabilityContractChecks({ projectRoot }));
  const defaultTestFiles = new Set([
    ...defaultChecks,
    ...fs
      .readdirSync(path.join(projectRoot, "tests"))
      .filter((name) => name.endsWith(".test.mjs"))
      .map((name) => `tests/${name}`),
    ...fs
      .readdirSync(path.join(projectRoot, ".agents/skills/quantum-ground-state/test"))
      .filter((name) => name.endsWith(".test.mjs"))
      .map((name) => `.agents/skills/quantum-ground-state/test/${name}`),
  ]);
  const collectReachable = (entryFiles) => {
    const visited = new Set();
    const queue = [...entryFiles];
    while (queue.length > 0) {
      const relative = queue.shift();
      if (visited.has(relative)) continue;
      const absolute = path.join(projectRoot, relative);
      if (!fs.existsSync(absolute)) continue;
      visited.add(relative);
      const source = fs.readFileSync(absolute, "utf8");
      for (const match of source.matchAll(
        /(?:import(?:\s+|\(\s*)|\bfrom\s+)["'](\.[^"']+\.mjs)["']/g,
      )) {
        const resolved = path.relative(
          projectRoot,
          path.resolve(path.dirname(absolute), match[1]),
        ).split(path.sep).join("/");
        if (!visited.has(resolved)) queue.push(resolved);
      }
    }
    return visited;
  };
  const reachable = collectReachable(defaultTestFiles);
  const directScriptTargets = new Set();
  for (const scriptName of ["capability:diagnostics:test"]) {
    if (testP1.includes(`npm run ${scriptName}`)) {
      const scriptBody = pkgJson.scripts[scriptName] ?? "";
      for (const match of scriptBody.matchAll(/\.agents\/skills\/[^\s]+\/evals\/run-evals\.mjs/g)) {
        directScriptTargets.add(match[0]);
      }
    }
  }
  const policyPackages = parse(
    fs.readFileSync(path.join(projectRoot, ".agents/capability-packages.yml"), "utf8"),
  ).packages;
  const declaredL2L3 = policyPackages
    .filter((entry) => entry.level === "L2" || entry.level === "L3")
    .map((entry) => entry.id)
    .sort();
  const l2l3 = report.packages.filter((entry) => entry.level === "L2" || entry.level === "L3");
  assert.ok(l2l3.length > 0);
  assert.deepEqual(
    l2l3.map((entry) => entry.id).sort(),
    declaredL2L3,
  );
  for (const capability of l2l3) {
    const evalRunner = `.agents/skills/${capability.id}/evals/run-evals.mjs`;
    assert.ok(
      reachable.has(evalRunner) || directScriptTargets.has(evalRunner),
      `${capability.id} (${capability.level}) offline eval runner ${evalRunner} is not executed by default CI (test:p1)`,
    );
  }
});
