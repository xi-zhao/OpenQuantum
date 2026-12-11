import assert from "node:assert/strict";
import test from "node:test";
import { phaseComparison } from "../../../../src/lib/independent-quantum-math.mjs";
import { cases, checkSuite, evaluateCase } from "../evals/run-evals.mjs";
import { bundles } from "../evals/cases.mjs";
import { definition } from "../mcp/contracts.mjs";
import { parseQasm2 } from "../validators/qasm2.mjs";
import { qasmUnitary, requestUnitary } from "../validators/unitaries.mjs";
import { validateResult } from "../validators/validate-result.mjs";

for (const item of cases) test(`offline conversion observation: ${item.id}`, () => evaluateCase(item));
test("the L2 manifest binds the versioned schemas, fixed suite and observed outcomes", checkSuite);

const program = (n, body) => `OPENQASM 2.0; include "qelib1.inc"; qreg q[${n}]; ${body}`;
const observation = (bundle, id) => validateResult(bundle).observations.find(item => item.id === id);
const gate = (gate, targets, angle) => ({ gate, targets, ...(angle === undefined ? {} : { angle }) });

test("q0 is bit 0 in both complete operators for X and an asymmetric nonadjacent CX", () => {
  const gates = [gate("X", [0]), gate("CX", [0, 2])];
  const matrices = [requestUnitary(3, gates), qasmUnitary(parseQasm2(program(3, "x q[0]; cx q[0],q[2];")))];
  for (const matrix of matrices) {
    for (let col = 0; col < 8; col++) {
      const afterX = col ^ 1;
      const output = afterX & 1 ? afterX ^ 4 : afterX;
      for (let row = 0; row < 8; row++) {
        const [real, imaginary] = matrix[col * 8 + row];
        assert.equal(real, Number(row === output));
        assert.ok(Math.abs(imaginary) < 1e-15);
      }
    }
  }
});

test("trace overlaps match the analytic reversed-control and wrong-angle results", () => {
  const overlap = id => observation(bundles.get(id), "unitary.equivalence").observed.normalizedTraceOverlap;
  assert.ok(Math.abs(overlap("reversed-cx") - 1 / 4) < 1e-12);
  assert.ok(Math.abs(overlap("wrong-rotation") - Math.cos(Math.PI / 12)) < 1e-12);
  const { request, result } = bundles.get("global-phase");
  const a = requestUnitary(request.numQubits, request.gates);
  const b = qasmUnitary(parseQasm2(result.openQasm2));
  assert.ok(Math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1]) > 0.5);
  assert.ok(phaseComparison(a, b).maxError < 1e-12);
});

test("single-qubit QASM gates agree with ordered rotations and the public request gates", () => {
  const a = 0.62, b = -0.37, c = 1.1;
  const rz = angle => gate("RZ", [2], angle);
  const ry = angle => gate("RY", [2], angle);
  const checks = [
    ["id", []], ...["x", "y", "z", "h", "s", "sdg", "t", "tdg"].map(name => [name, [gate(name.toUpperCase(), [2])]]),
    ...["rx", "ry", "rz"].map(name => [name + "(0.62)", [gate(name.toUpperCase(), [2], a)]]),
    ["U(0.62,-0.37,1.1)", [rz(c), ry(a), rz(b)]], ["u3(0.62,-0.37,1.1)", [rz(c), ry(a), rz(b)]],
    ["u2(-0.37,1.1)", [rz(c), ry(Math.PI / 2), rz(b)]], ["u1(0.62)", [rz(a)]],
  ];
  for (const [name, expected] of checks) {
    const actual = qasmUnitary(parseQasm2(program(3, `${name} q[2];`)));
    assert.ok(phaseComparison(requestUnitary(3, expected), actual).maxError < 1e-12, name);
  }
});

test("controlled rotations retain their relative phase on the control, including CH, CRZ and CU1", () => {
  const a = 0.73;
  const cx = gate("CX", [2, 0]), cz = gate("CZ", [2, 0]);
  const rz = angle => gate("RZ", [0], angle), ry = angle => gate("RY", [0], angle);
  const crz = [rz(a / 2), cx, rz(-a / 2), cx];
  const checks = [
    ["cx", [cx]], ["cy", [gate("SDG", [0]), cx, gate("S", [0])]], ["cz", [cz]],
    ["ch", [ry(-Math.PI / 4), cz, ry(Math.PI / 4)]], ["crz(0.73)", crz],
    ["cu1(0.73)", [gate("RZ", [2], a / 2), rz(a / 2), cx, rz(-a / 2), cx]],
  ];
  for (const [name, expected] of checks) {
    const actual = qasmUnitary(parseQasm2(program(3, `${name} q[2],q[0];`)));
    assert.ok(phaseComparison(requestUnitary(3, expected), actual).maxError < 1e-12, name);
  }
});

test("the parser preserves wire indices, token boundaries, angle precedence and built-in U/CX syntax", () => {
  const parsed = parseQasm2('OPENQASM 2.0; // comment\r\nqreg q[3]; U(-(pi/2 + 1e-2)*2, +.5, 2.) q [ 2 ]; CX q[2],q[0];');
  assert.deepEqual(parsed.gates[0], { name: "u", angles: [-(Math.PI / 2 + 0.01) * 2, 0.5, 2], targets: [2] });
  assert.deepEqual(parsed.gates[1], { name: "cx", angles: [], targets: [2, 0] });
  assert.equal(parseQasm2(program(2, "u3(0,0.0,00.5) q[0]; u1(00e2) q[1];")).gates.length, 2);
  for (const statement of [
    "x q[3];", "cx q[1],q[1];", "cx q[0];", "h q[0],q[1];", "xq[0];", "h r[0];", "x q[-1];",
    "u3(00,0,0) q[0];", "u3(01,0,0) q[0];", "p(0) q[0];", "u(0,0,0) q[0];",
    "cp(0) q[0],q[1];", "swap q[0],q[1];", "crx(0.5) q[0],q[1];", "cry(0.5) q[0],q[1];", "rzz(0.5) q[0],q[1];",
    "rz(1 2) q[0];", "rz(1e -2) q[0];", "rz(p i) q[0];", "rz(1/0) q[0];", "u3(1,2) q[0];",
    "rz(pi*) q[0];", "rz((pi) q[0];", "x q[0]", "reset q[0];", "creg c[2];", "if(c==1) x q[0];",
    'include "other.inc";', "qreg r[2];", "qreg q[3];", "gate f a { x a; }", "CX q[0],q[1]; garbage",
  ]) assert.throws(() => parseQasm2(program(3, statement)), undefined, statement);
  for (const source of [
    "", "OPENQASM 3.0;", "OPENQASM 2.0; qreg q[0];", "OPENQASM 2.0; qreg q[2]; h q[0];",
    `\uFEFF${program(2, "x q[0];")}`, program(2, "x\u00A0q[0];"), program(2, "x\x0bq[0];"), program(2, "x\x0cq[0];"),
  ]) {
    assert.throws(() => parseQasm2(source), undefined, source);
  }
  assert.equal(parseQasm2('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\n// 中文注释\ncx q[0],q[1];\n').gates.length, 1);
  assert.equal(parseQasm2('OPENQASM 2.0;\r\ninclude "qelib1.inc";\r\nqreg q[2];\r\n// 中文注释\r\ncx q[0],q[1];\r\n').gates.length, 1);
  assert.equal(parseQasm2('OPENQASM 2.0;\rinclude "qelib1.inc";\rqreg q[2];\rcx q[0],q[1];').gates.length, 1);
  assert.equal(parseQasm2('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\n// note\rcx q[0],q[1];\n').gates.length, 0);
  const swallowed = observation(bundles.get("bare-cr-comment-swallows-cx"), "unitary.equivalence");
  assert.equal(swallowed.status, "fail");
  assert.ok(Math.abs(swallowed.observed.normalizedTraceOverlap - 0.5) < 1e-12);
});

test("the dense bound includes six qubits, supports long gate lists and preserves structural checks above it", () => {
  const forward = bundles.get("qiskit-to-cirq");
  function simple(n, requestGates = [], qasm = "") {
    return { request: { ...forward.request, numQubits: n, gates: requestGates },
      result: { ...forward.result, numQubits: n, openQasm2: program(n, qasm) } };
  }
  const six = observation(simple(6), "unitary.equivalence");
  assert.equal(six.status, "pass");
  assert.deepEqual(six.observed, { dimension: 64, normalizedTraceOverlap: 1, maxPhaseAdjustedDiff: 0 });
  const x = gate("X", [0]);
  assert.equal(observation(simple(1, Array(514).fill(x), "id q[0];".repeat(2049)), "unitary.equivalence").status, "pass");
  const nine = simple(9);
  nine.result.reference = { ...nine.result.reference, status: "not_run", reason: "Outside auto SDK reference budget." };
  nine.result.independentEquivalent = null;
  nine.result.maxUnitaryDeviation = null;
  for (const bound of [simple(7), nine]) {
    const validation = validateResult(bound);
    const equivalence = validation.observations.find(o => o.id === "unitary.equivalence");
    assert.equal(equivalence.status, "not_checked");
    assert.match(equivalence.detail, /6 qubits/);
    assert.equal(validation.observations.find(o => o.id === "wires.preserved").status, "pass");
  }
});

test("defaults bind to the tool contract and malformed requests become failed observations", () => {
  const forward = bundles.get("qiskit-to-cirq");
  const userInput = { gates: [], numQubits: 2 };
  const result = { ...forward.result, numQubits: 2, openQasm2: program(2, "") };
  const normalized = definition.normalize(definition.tool.name, userInput);
  assert.deepEqual(validateResult({ request: userInput, result }), validateResult({ request: normalized, result }));
  assert.equal(Object.hasOwn(userInput, "referenceMode"), false);
  for (const request of [undefined, {}, { gates: [gate("RX", [0])] }, { gates: [gate("H", [2])] },
    { gates: [gate("CX", [0])] }, { gates: [gate("X", [0], 1)] }, { gates: [gate("H", [0]), { gate: "MEASURE", targets: [0] }] }]) {
    assert.equal(observation({ request, result }, "request.schema").status, "fail");
    assert.equal(observation({ request, result }, "unitary.equivalence").status, "not_checked");
  }
});

test("the MCP output contract distinguishes bridge facts from L2 observations", () => {
  const { request: input, result } = bundles.get("cirq-to-qiskit");
  const raw = {
    schemaVersion: "1.0", source: definition.source, input, result,
    inputSha256: "0".repeat(64), dependencyLockSha256: "1".repeat(64),
    limitations: ["Contract fixture."], scientificValidation: "not_evaluated",
  };
  assert.ok(definition.validateBridgeOutput(raw));
  assert.equal(definition.validateOutput(raw), false);
  const output = { ...raw, scientificValidation: "observations_available", validation: validateResult({ request: input, result }) };
  assert.ok(definition.validateOutput(output));
  assert.equal(definition.validateOutput({ ...output, scientificValidation: "passed" }), false);
  assert.equal(definition.validateOutput({ ...output, validation: { ...output.validation, acceptance: "passed" } }), false);
});
