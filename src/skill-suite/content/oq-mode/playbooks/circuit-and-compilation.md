# Playbook: Circuit and Compilation

Use for circuit construction, transpilation, gate routing, OpenQASM/QPY conversion, equivalence checking, or fault-tolerant resource estimation.

## Principles to Load

- `principles/check-conventions-first.md`
- `principles/verify-independently.md`
- `principles/never-silent-fallback.md`

## Steps

1. Lock qubit ordering (LSB vs MSB), OpenQASM version (2.0 vs 3.0), native gate set, coupling map, and whether global phase matters (especially for controlled subroutines).
2. For unitary OpenQASM 2 equivalence checking:
   - Read `domains/quantum-circuit-verification.md`.
   - Inspect readiness: `node <abs-path>/scripts/oq.mjs inspect qcec`.
   - If `not_prepared`, ask user before running `node <abs-path>/scripts/oq.mjs prepare qcec`.
   - Write `request.json` and run `node <abs-path>/scripts/oq.mjs run qcec --input request.json --out experiments/<name>`.
   - Independently verify with `node <abs-path>/scripts/oq.mjs verify qcec --request request.json --result experiments/<name>`.
   - If classification is `equivalent_up_to_global_phase`, explicitly test whether the circuit is used inside a controlled block (where global phase becomes observable relative phase).
3. For general compilation, routing, ZX rewriting, or resource estimation (Qiskit, pytket, PyZX, MQT QMAP, Qualtran, QDK QRE):
   - Search and inspect matching capabilities via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"` and `oq.mjs inspect <id>`; read `domainCard` when curated.
   - Run compilation with the prepared SDK interpreter and save before/after QASM + gate counts under `experiments/<name>/`.
   - Independently check semantic equivalence on `<= 8` qubits via dense unitary comparison (or QCEC) before claiming the compiled circuit preserves semantics.
4. Report gate counts, depth, coupling/routing overhead, phase status, verification observations, and exact artifact paths.
