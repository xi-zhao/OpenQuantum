# Playbook: Variational and Quantum Algorithms

Use for VQE, QAOA, VQD, QPE, QSP/QSVT, HHL, Trotter/qDrift simulation, or quantum gradient methods.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/bound-finite-error.md`
- `principles/execution-is-not-acceptance.md`
- `principles/verify-independently.md`

## Steps

1. State the Hamiltonian or linear operator, sector/symmetry constraints, ansatz, optimizer budget, and target error metric.
2. For two-qubit real Pauli Hamming-weight=1 sector VQE benchmark:
   - Read `domains/quantum-ground-state.md`.
   - Run `node <abs-path>/scripts/oq.mjs run qgs --input request.json --out experiments/<name>`.
   - Run `node <abs-path>/scripts/oq.mjs verify qgs --request request.json --result experiments/<name>`.
   - Check BOTH `vqe.energy-accuracy` AND `vqe.converged`; never declare pass if optimizer budget exhausted before convergence.
3. For general VQE, QAOA, QSP, Trotter, or gradient tasks:
   - Inspect matching capabilities via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"` and `oq.mjs inspect <id>`; read `domainCard` when curated.
   - Run the prepared SDK script, persist parameters, convergence trace, and energy history under `experiments/<name>/`, and record provenance via `scripts/evidence.py`.
   - Independently compare against exact diagonalization (small systems), analytical gradient vs finite difference, or tighter Trotter step / higher polynomial degree.
4. Report objective value, reference gap, convergence flag, termination reason, evaluation count, and file paths.
