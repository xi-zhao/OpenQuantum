import { add, circuitUnitary, gateMatrix, mul, scale } from "../../../../src/lib/independent-quantum-math.mjs";

export const maxDenseQubits = 6;

function dimension(n) {
  if (!Number.isInteger(n) || n < 1 || n > maxDenseQubits) throw new Error("Width exceeds the dense unitary audit.");
  return 2 ** n;
}

export function requestUnitary(n, gates) {
  dimension(n);
  // The shared structured-circuit kernel numbers axes from the MSB.
  return circuitUnitary(n, gates.map(gate => ({
    ...gate, targets: gate.targets.map(q => n - 1 - q),
  })));
}

const phase = angle => [Math.cos(angle), Math.sin(angle)];

function u3(theta, phi, lambda) {
  const cos = Math.cos(theta / 2), sin = Math.sin(theta / 2);
  const left = phase(phi), right = phase(lambda);
  return [[cos, 0], scale(right, -sin), scale(left, sin), scale(mul(left, right), cos)];
}

function singleQubitMatrix(name, [a, b, c]) {
  switch (name) {
    case "u": case "u3": return u3(a, b, c);
    case "u2": return u3(Math.PI / 2, a, b);
    case "u1": case "p": return [[1, 0], [0, 0], [0, 0], phase(a)];
    case "id": return gateMatrix("I");
    default: return gateMatrix(name.toUpperCase(), a);
  }
}

export function qasmUnitary({ numQubits, gates }) {
  const d = dimension(numQubits);
  // Column j starts at d*j. The low n bits of the index are the output row,
  // so bit i is q[i] in every column of the evolving complete operator.
  const matrix = Array.from({ length: d * d }, (_, i) => [Number(i % d === Math.floor(i / d)), 0]);
  for (const { name, targets, angles } of gates) {
    const [first, second] = targets;
    if (name === "swap") {
      const a = 1 << first, b = 1 << second;
      for (let i = 0; i < matrix.length; i++) {
        if ((i & a) === 0 && (i & b) !== 0) {
          const j = i ^ a ^ b;
          [matrix[i], matrix[j]] = [matrix[j], matrix[i]];
        }
      }
    } else if (name === "rzz") {
      const even = phase(-angles[0] / 2), odd = phase(angles[0] / 2);
      for (let i = 0; i < matrix.length; i++) {
        const parity = ((i >> first) ^ (i >> second)) & 1;
        matrix[i] = mul(parity ? odd : even, matrix[i]);
      }
    } else {
      const controlled = second !== undefined;
      const block = singleQubitMatrix(controlled ? name.slice(1) : name, angles);
      const target = 1 << (controlled ? second : first);
      const control = controlled ? 1 << first : 0;
      for (let i = 0; i < matrix.length; i++) {
        if ((i & target) !== 0 || (i & control) !== control) continue;
        const j = i | target;
        const low = matrix[i], high = matrix[j];
        matrix[i] = add(mul(block[0], low), mul(block[1], high));
        matrix[j] = add(mul(block[2], low), mul(block[3], high));
      }
    }
  }
  return matrix;
}
