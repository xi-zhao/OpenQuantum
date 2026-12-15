import { preparePythonFixture } from "../../../../tests/helpers/prepared-python.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { readDeclaredMcpToolContract } from "../../../../scripts/lib/capability-tool-contract.mjs";
import { runEvals } from "../evals/run-evals.mjs";

const skillRoot = fileURLToPath(new URL("..", import.meta.url));
const projectRoot = path.resolve(skillRoot, "../../..");
const serverPath = path.join(skillRoot, "mcp", "server.mjs");
const declaredToolContract = readDeclaredMcpToolContract({
  projectRoot,
  capabilityId: "quantum-circuit-verification",
  serverName: "qcec_local",
});
let client;
let transport;
let temporary;

const qasmH = `OPENQASM 2.0;
include "qelib1.inc";
qreg q[1];
h q[0];
`;
const qasmX = `OPENQASM 2.0;
include "qelib1.inc";
qreg q[1];
x q[0];
`;

before(async () => {
  temporary = await mkdtemp(path.join(os.tmpdir(), "openquantum-qcec-test-"));
  const uvPath = path.join(temporary, "uv");
  await writeFile(
    uvPath,
    `#!/usr/bin/env node
const {createHash}=await import("node:crypto");
const chunks=[];
for await (const chunk of process.stdin) chunks.push(chunk);
const envelope=JSON.parse(Buffer.concat(chunks).toString("utf8"));
if (envelope.action !== "verify") throw new Error("Unexpected bridge action");
  const sha=(value)=>createHash("sha256").update(value).digest("hex");
  const equivalence=envelope.circuitA.includes("rz(0.5)") && envelope.circuitB.includes("rz(0.5)") && envelope.circuitA !== envelope.circuitB
    ? "equivalent_up_to_phase"
    : envelope.circuitA.includes("z q[0];") && envelope.circuitB.includes("rz(pi) q[0];")
      ? "equivalent_up_to_global_phase"
      : envelope.circuitA.includes("t q[0];") && envelope.circuitB.includes("tdg q[0];")
        ? "probably_equivalent"
        : envelope.circuitA===envelope.circuitB?"equivalent":"not_equivalent";
  process.stdout.write(JSON.stringify({schemaVersion:"1.0",packageVersion:"3.10.0",inputDigests:{circuitA:sha(envelope.circuitA),circuitB:sha(envelope.circuitB)},equivalence,statistics:{preprocessingSeconds:0.001,checkSeconds:0.002,performedSimulations:equivalence==="equivalent"?0:1,performedInstantiations:0,checkers:[{checker:"fake-boundary",equivalence,runtimeSeconds:0.002}]},timeoutSeconds:10}));
`,
  );
  await chmod(uvPath, 0o755);
  const prepared = await preparePythonFixture({ root: projectRoot, sandbox: temporary, id: "quantum-circuit-verification", executable: uvPath });
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd: projectRoot,
    env: {
      ...process.env,
      ...prepared,
      PATH: `${temporary}${path.delimiter}${process.env.PATH ?? ""}`,
    },
  });
  client = new Client(
    { name: "openquantum-qcec-test", version: "1.0.0" },
    { capabilities: {} },
  );
  await client.connect(transport);
});

after(async () => {
  await client?.close();
  await rm(temporary, { recursive: true, force: true });
});

test("QCEC MCP exposes only its bounded equivalence action", async () => {
  const tools = (await client.listTools()).tools;
  assert.deepEqual(
    tools.map((tool) => tool.name),
    declaredToolContract.map((tool) => tool.name),
  );
  assert.ok(declaredToolContract.every((tool) => tool.effect === "workspace-write"));
  assert.ok(
    declaredToolContract.every(
      (tool) => tool.effectEvidence === "mcp-annotations",
    ),
  );
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint === false));
  assert.ok(tools.every((tool) => tool.annotations.openWorldHint === true));
  assert.ok(tools.every((tool) => !tool.annotations.destructiveHint));
});

test("retired runtime inspection is absent and fails closed", async () => {
  const tools = (await client.listTools()).tools;
  assert.equal(tools.some((tool) => tool.name === "inspect_qcec_runtime"), false);
  const result = await client.callTool({ name: "inspect_qcec_runtime", arguments: {} });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Unknown tool/);
});

test("equivalent unitary circuits produce observations without final acceptance", async () => {
  const result = await client.callTool({
    name: "verify_circuit_equivalence",
    arguments: { circuitAOpenQasm2: qasmH, circuitBOpenQasm2: qasmH },
  });
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.result.equivalence, "equivalent");
  assert.equal(result.structuredContent.packageVersion, "3.10.0");
  assert.equal(result.structuredContent.result.timeoutSeconds, 10);
  const statuses = Object.fromEntries(
    result.structuredContent.validation.observations.map((item) => [item.id, item.status]),
  );
  assert.deepEqual(statuses, {
    "inputs.digest": "pass",
    "qcec.conclusive": "pass",
    "circuits.equivalent": "pass",
    "provenance.complete": "not_checked",
  });
  assert.equal(result.structuredContent.scientificValidation, "observations_available");
});

test("non-equivalence remains a scientific observation rather than a tool error", async () => {
  const result = await client.callTool({
    name: "verify_circuit_equivalence",
    arguments: { circuitAOpenQasm2: qasmH, circuitBOpenQasm2: qasmX },
  });
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent.result.equivalence, "not_equivalent");
  const statuses = Object.fromEntries(
    result.structuredContent.validation.observations.map((item) => [item.id, item.status]),
  );
  assert.deepEqual(statuses, {
    "inputs.digest": "pass",
    "qcec.conclusive": "pass",
    "circuits.equivalent": "fail",
    "provenance.complete": "not_checked",
  });
});

test("global-phase, relative-phase and probabilistic classifications emit profile-aligned observations", async () => {
  const cases = [
    {
      name: "equivalent_up_to_global_phase",
      circuitA: qasmH.replace("h q[0];", "z q[0];"),
      circuitB: qasmH.replace("h q[0];", "rz(pi) q[0];"),
      expected: {
        "inputs.digest": "pass",
        "qcec.conclusive": "pass",
        "circuits.equivalent": "pass",
        "provenance.complete": "not_checked",
      },
    },
    {
      name: "equivalent_up_to_phase",
      circuitA: qasmH.replace("h q[0];", "rz(0.5) q[0];"),
      circuitB: qasmH.replace("h q[0];", "rz(0.5) q[0];\n"),
      expected: {
        "inputs.digest": "pass",
        "qcec.conclusive": "warn",
        "circuits.equivalent": "warn",
        "provenance.complete": "not_checked",
      },
    },
    {
      name: "probably_equivalent",
      circuitA: qasmH.replace("h q[0];", "t q[0];"),
      circuitB: qasmH.replace("h q[0];", "tdg q[0];"),
      expected: {
        "inputs.digest": "pass",
        "qcec.conclusive": "warn",
        "circuits.equivalent": "not_checked",
        "provenance.complete": "not_checked",
      },
    },
  ];
  for (const scenario of cases) {
    const result = await client.callTool({
      name: "verify_circuit_equivalence",
      arguments: {
        circuitAOpenQasm2: scenario.circuitA,
        circuitBOpenQasm2: scenario.circuitB,
      },
    });
    assert.equal(result.isError, undefined, scenario.name);
    assert.equal(result.structuredContent.result.equivalence, scenario.name);
    const statuses = Object.fromEntries(
      result.structuredContent.validation.observations.map((item) => [item.id, item.status]),
    );
    assert.deepEqual(statuses, scenario.expected, scenario.name);
  }
});

test("controlled validator boundary eval suite passes", () => {
  const report = runEvals();
  assert.equal(report.status, "passed");
  assert.equal(report.cases, 10);
  assert.equal(report.scientificAcceptance, "not_evaluated");
});

test("dynamic circuits, arbitrary includes and mismatched qubit counts fail before Python", async () => {
  const invalid = [
    qasmH.replace("h q[0];", "creg c[1];\nmeasure q[0] -> c[0];"),
    qasmH.replace('include "qelib1.inc";', 'include "../secret.inc";'),
    qasmH.replace("qreg q[1];", "qreg q[17];"),
    qasmH.replace("qreg q[1];", "qreg q[0];"),
    qasmH.replace("qreg q[1];", "qreg q[1+1];"),
    qasmH.replace("qreg q[1];", "qreg q[1]; qreg q[1];"),
    qasmH + "// /*\ncreg c[1]; measure q[0] -> c[0];\n// */",
    qasmH + "// /*\nqreg extra[17];\n// */",
  ];
  for (const circuit of invalid) {
    const result = await client.callTool({
      name: "verify_circuit_equivalence",
      arguments: { circuitAOpenQasm2: circuit, circuitBOpenQasm2: qasmH },
    });
    assert.equal(result.isError, true);
  }
});

test("execution preserves large and spaced circuit inputs beyond the scientific audit scope", async () => {
  for (const source of [
    'OPENQASM 2.0; include "qelib1.inc"; qreg q[1]; qreg extra [ 17 ]; h extra[16];',
    qasmH + "x q[0]; ".repeat(600),
    qasmH + "// " + "a".repeat(65536),
  ]) {
    const result = await client.callTool({ name: "verify_circuit_equivalence",
      arguments: { circuitAOpenQasm2: source, circuitBOpenQasm2: source } });
    assert.notEqual(result.isError, true);
    assert.equal(result.structuredContent.result.equivalence, "equivalent");
    assert.equal(result.structuredContent.inputs.circuitA.bytes, Buffer.byteLength(source));
    if (source.includes("extra")) assert.equal(result.structuredContent.inputs.circuitA.qubits, 18);
    assert.equal(result.structuredContent.scientificValidation, "observations_available");
  }
});

test("bridge environment is allowlisted and has no cloud credentials", async () => {
  const source = await readFile(serverPath, "utf8");
  assert.doesNotMatch(source, /env:\s*process\.env/);
  assert.match(source, /BRIDGE_ENVIRONMENT_NAMES/);
  assert.match(source, /UV_PROJECT_ENVIRONMENT/);
  assert.doesNotMatch(source, /QISKIT_IBM_TOKEN|AWS_SECRET|IONQ_API_KEY/);
});
