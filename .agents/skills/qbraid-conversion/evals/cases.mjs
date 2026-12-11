import forward from "./fixtures/qiskit-to-cirq.json" with { type: "json" };
import reverse from "./fixtures/cirq-to-qiskit.json" with { type: "json" };
import skipped from "./fixtures/skip.json" with { type: "json" };
import sevenQubits from "./fixtures/seven-qubits.json" with { type: "json" };

const withResult = changes => ({ request: forward.request, result: { ...forward.result, ...changes } });
const qasm = forward.result.openQasm2;
const withQasm = openQasm2 => withResult({ openQasm2 });
const missingExport = withResult({});
delete missingExport.result.openQasm2;

export const bundles = new Map([
  ["qiskit-to-cirq", forward],
  ["cirq-to-qiskit", reverse],
  ["global-phase", withQasm(qasm + "\nx q[2]; y q[2]; z q[2];")],
  ["reversed-cx", withQasm(qasm.replace("cx q[0],q[1]", "cx q[1],q[0]"))],
  ["dropped-idle-wire", withQasm(qasm.replace("qreg q[3]", "qreg q[2]").replace("u3(0,0,0) q[2];", ""))],
  ["wrong-rotation", withQasm(qasm.replace("pi/3", "pi/6"))],
  ["false-equivalence-flag", withResult({ independentEquivalent: false })],
  ["inflated-deviation", withResult({ maxUnitaryDeviation: 0.1 })],
  ["underreported-deviation", withQasm(qasm + "\nu1(2e-9) q[2];")],
  ["intermediate-sdk-maximum", withResult({ maxUnitaryDeviation: 9e-9 })],
  ["reversed-direction", withResult({ direction: reverse.result.direction, conversionPath: reverse.result.conversionPath })],
  ["wrong-path", withResult({ conversionPath: ["qiskit", "qasm3", "cirq"] })],
  ["missing-terminator", withQasm(qasm.slice(0, -1))],
  ["leading-zero-integer", withQasm(qasm.replace("u3(0,0,0)", "u3(00,0,0)"))],
  ["undeclared-phase-gate", withQasm(qasm.replace("u3(0,0,0)", "p(0)"))],
  ["bare-cr-comment-swallows-cx", withQasm(qasm.replace("cx q[0],q[1];", "// note\rcx q[0],q[1];"))],
  ["bom-prefix", withQasm(`\uFEFF${qasm}`)],
  ["nbsp-whitespace", withQasm(qasm.replace("cx q[0],q[1];", "cx\u00A0q[0],q[1];"))],
  ["missing-export", missingExport],
  ["unsupported-gate", withQasm(qasm + "\nunknown q[0];")],
  ["measurement", withQasm(qasm + "\nmeasure q[0] -> c[0];")],
  ["skip", skipped],
  ["skip-with-claim", { request: skipped.request, result: { ...skipped.result, independentEquivalent: true } }],
  ["seven-qubits", sevenQubits],
  ["omitted-auto-reference", withResult({
    reference: { ...skipped.result.reference, mode: "auto" }, independentEquivalent: null, maxUnitaryDeviation: null,
  })],
]);
