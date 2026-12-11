// Match Qiskit's pinned qasm2.loads() standard qelib1.inc scope on one q register.
const builtinParameters = new Map([["U", 3], ["CX", 0]]);
const libraryParameters = new Map(Object.entries({
  id: 0, x: 0, y: 0, z: 0, h: 0, s: 0, sdg: 0, t: 0, tdg: 0,
  rx: 1, ry: 1, rz: 1, u1: 1, u2: 2, u3: 3,
  cx: 0, cy: 0, cz: 0, ch: 0, crz: 1, cu1: 1,
}));
const twoQubit = new Set(["cx", "cy", "cz", "ch", "crz", "cu1"]);
const numericLiteral = /^(?:0|[1-9]\d*|(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)$/;
// Match Qiskit's OpenQASM 2 lexer: only space/tab/CR/LF whitespace, LF-terminated comments, ASCII outside comments.
const tokenPattern = /([ \t\r\n]+)|(\/\/[^\n]*)|("(?:[\x20-\x21\x23-\x7e]*)")|([a-zA-Z_][a-zA-Z_0-9]*)|((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([;,[\]()+\-*/])/y;

function tokenizeQasm2(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    tokenPattern.lastIndex = index;
    const match = tokenPattern.exec(source);
    if (!match) throw new Error(`Unexpected QASM token near offset ${index}.`);
    index = tokenPattern.lastIndex;
    if (match[1] || match[2]) continue;
    tokens.push(match[0]);
  }
  return tokens;
}

export function parseQasm2(source) {
  const tokens = tokenizeQasm2(source);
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

  // Parse finite arithmetic on pi and OpenQASM 2 numeric literals (no leading-zero integers).
  function atom() {
    const token = tokens[cursor++];
    if (token === "-" || token === "+") return (token === "-" ? -1 : 1) * atom();
    if (token === "(") {
      const value = angle();
      expect(")");
      return value;
    }
    if (token === "pi") return Math.PI;
    if (typeof token !== "string" || !numericLiteral.test(token)) throw new Error("Invalid numeric QASM angle.");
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
    const builtin = builtinParameters.has(token);
    const paramCount = builtin ? builtinParameters.get(token) : (hasLibrary ? libraryParameters.get(token) : undefined);
    if (paramCount === undefined) throw new Error(`Unsupported or undeclared QASM operation ${token}.`);
    const name = builtin ? token.toLowerCase() : token;
    const angles = [];
    if (peek() === "(") {
      expect("(");
      if (peek() !== ")") {
        angles.push(angle());
        while (peek() === ",") { expect(","); angles.push(angle()); }
      }
      expect(")");
    }
    if (angles.length !== paramCount) throw new Error(`Wrong number of angles for ${token}.`);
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
