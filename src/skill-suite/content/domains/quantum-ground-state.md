# Domain Card: Two-Qubit Sector Ground State (`qgs`)

- **Experiment ID**: `qgs` (`quantum-ground-state`)
- **Runtime**: Pure Node.js (zero Python dependencies; `prepare` is `not_required`)
- **CLI**: `oq.mjs run qgs --input req.json --out dir` -> `oq.mjs verify qgs --request req.json --result dir`

## Scope and Input Contract

- Solves and independently verifies a supplied two-qubit real Pauli Hamiltonian in the fixed `hamming-weight = 1` sector (`{|01>, |10>}`) using noiseless statevector VQE (`two-qubit-single-excitation-givens` ansatz + `coarse-grid-golden-refine` optimizer).
- Qubit order is `left-to-right-msb`; basis order is `00-01-10-11`; coefficient unit is `hartree`.
- Independent validator reconstructs the Hamiltonian matrix, verifies Hermiticity and zero sector leakage, solves the exact `2x2` eigenproblem analytically, replays the ansatz statevector and optimizer trace, and checks variational bound, energy accuracy (`1.6 mHa`), and convergence.

## High-Value Pitfalls

1. **Good energy does not imply convergence**: A low optimizer evaluation budget (for example `maxEvaluations: 32`) can hit `< 0.4 mHa` error (`vqe.energy-accuracy = pass`) while exhausting budget before bracket refinement (`vqe.converged = fail`, exit code `2`). Always report both checks.
2. **Narrow benchmark scope**: Do NOT advertise `qgs` as general molecular VQE, excited-state solver, noisy VQE, or `> 2` qubit chemistry. Route larger VQE/chemistry tasks to native SDK scripts (`pennylane`, `qiskit`, `pyscf`, `tenpy`).
3. **External request integrity**: Always verify against the original caller `request.json`; mutating a coefficient in the external request triggers `hamiltonian.canonical = fail`.
