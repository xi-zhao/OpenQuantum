# Domain Card: Quantum Circuit Equivalence (`qcec`)

- **Experiment ID**: `qcec` (`quantum-circuit-verification`)
- **Pinned stack**: MQT QCEC `3.10.0` (primary classifier) + Qiskit `2.5.2` (independent dense unitary reference up to 8 qubits)
- **CLI**: `oq.mjs inspect qcec` -> `oq.mjs prepare qcec` -> `oq.mjs run qcec --input req.json --out dir` -> `oq.mjs verify qcec --request req.json --result dir`

## Scope and Input Contract

- Unitary OpenQASM 2.0 only (`circuitAOpenQasm2`, `circuitBOpenQasm2`), equal total qubit count.
- Measurements, `reset`, `creg`, `if`, `opaque`, and includes other than `qelib1.inc` are rejected fail-closed before Python starts.
- Scientific audit scope caps at `<= 16` qubits, `<= 65,536` bytes, `<= 512` statements; independent Qiskit dense matrix replay runs up to `<= 8` qubits (`tolerance = 1e-9`, negative margin `1e-8`).

## High-Value Pitfalls

1. **Global phase trap inside controlled subroutines**: `X; Z;` and `Z; X;` satisfy `XZ = -ZX` (`equivalent_up_to_global_phase`). Standalone circuits produce identical measurement statistics, but controlling both blocks converts `-1` into an observable relative phase (`|<psi_A|psi_B>| = 0` on `|+>|0>`). Always state standalone vs controlled-subroutine validity separately.
2. **Inconclusive verdicts**: `equivalent_up_to_phase`, `probably_equivalent`, `probably_not_equivalent`, and `no_information` emit `warn` on `qcec.conclusive` and must NEVER be promoted to equivalence claims.
3. **Claim vs verification**: When two circuits are `not_equivalent` and the Qiskit dense check confirms `globalPhaseResidual > 1e-8`, `claim.verdict` is `not_equivalent` while `verification.status` is `all_checked_passed` (exit `0`).
