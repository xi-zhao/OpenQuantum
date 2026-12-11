// The fixed exporter emits qelib1 operations on one named q register.
const parameters = new Map(Object.entries({
  id: 0, x: 0, y: 0, z: 0, h: 0, s: 0, sdg: 0, t: 0, tdg: 0,
  rx: 1, ry: 1, rz: 1, u: 3, u1: 1, u2: 2, u3: 3, p: 1,
  cx: 0, cy: 0, cz: 0, ch: 0, swap: 0, crx: 1, cry: 1, crz: 1, cp: 1, rzz: 1,
}));
const twoQubit = new Set(["cx", "cy", "cz", "ch", "swap", "crx", "cry", "crz", "cp", "rzz"]);

export function parseQasm2(source) {
  const tokens = source.replace(/\/\/[^\r\n]*/g, " ")
    .match(/"[^"\r\n]*"|[a-zA-Z_][a-zA-Z_0-9]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|\S/g) ?? [];
  let cursor = 0;
  const peek = () => tokens[cursor];
  function expect(token) {
    if (tokens[cursor++] !== token) throw new Error(`Expected ${token} at QASM token ${cursor}.`);
  }
  function integer() {
    const token = tokens[cursor++];
    const value = Number(token);
    if (!/^(0|[1-9]\d*)$/.test(token) || !Number.isSafeInteger(value)) throw new Error("Expected a register size or wire index.");
    return value;
  }

  // Parse finite arithmetic on pi and decimal literals, never executable expressions.
  function atom() {
    const token = tokens[cursor++];
    if (token === "-" || token === "+") return (token === "-" ? -1 : 1) * atom();
    if (token === "(") {
      const value = angle();
      expect(")");
      return value;
    }
    if (token === "pi") return Math.PI;
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error("Invalid numeric QASM angle.");
    return value;
  }
  function product() {
    let value = atom();
    while (peek() === "*" || peek() === "/") {
      const op = tokens[cursor++];
      const factor = atom();
      value = op === "*" ? value * factor : value / factor;
    }
    return value;
  }
  function angle() {
    let value = product();
    while (peek() === "+" || peek() === "-") {
      const op = tokens[cursor++];
      const term = product();
      value = op === "+" ? value + term : value - term;
    }
    if (!Number.isFinite(value)) throw new Error("Non-finite QASM angle.");
    return value;
  }

  expect("OPENQASM");
  expect("2.0");
  expect(";");
  const hasLibrary = peek() === "include";
  if (hasLibrary) {
    expect("include");
    expect('"qelib1.inc"');
    expect(";");
  }
  expect("qreg");
  expect("q");
  expect("[");
  const numQubits = integer();
  if (numQubits < 1) throw new Error("QASM register must contain at least one wire.");
  expect("]");
  expect(";");

  function wire() {
    expect("q");
    expect("[");
    const index = integer();
    if (index >= numQubits) throw new Error(`Wire q[${index}] is outside the declared register.`);
    expect("]");
    return index;
  }
  const gates = [];
  while (cursor < tokens.length) {
    const token = tokens[cursor++];
    const builtin = token === "U" || token === "CX";
    const name = builtin ? token.toLowerCase() : token;
    if (!parameters.has(name) || (!builtin && !hasLibrary)) throw new Error(`Unsupported or undeclared QASM operation ${token}.`);
    const angles = [];
    if (peek() === "(") {
      expect("(");
      if (peek() !== ")") {
        angles.push(angle());
        while (peek() === ",") { expect(","); angles.push(angle()); }
      }
      expect(")");
    }
    if (angles.length !== parameters.get(name)) throw new Error(`Wrong number of angles for ${token}.`);
    const targets = [wire()];
    if (twoQubit.has(name)) {
      expect(",");
      targets.push(wire());
      if (targets[0] === targets[1]) throw new Error(`${token} requires distinct wires.`);
    }
    expect(";");
    gates.push({ name, angles, targets });
  }
  return { numQubits, gates };
}
