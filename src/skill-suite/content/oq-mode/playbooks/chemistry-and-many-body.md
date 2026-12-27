# Playbook: Chemistry and Many-Body Physics

Use for fermion-to-qubit mapping (JW/BK), symmetry tapering, DMRG, tensor networks, SQD, or molecular excited states and response properties.

## Principles to Load

- `principles/check-conventions-first.md`
- `principles/bound-finite-error.md`
- `principles/verify-independently.md`

## Steps

1. Lock molecular geometry or lattice model, basis set, active space, spin/particle sector, boundary conditions (open vs periodic), and energy units (Hartree vs eV).
2. Search relevant SDK cards (`openfermion`, `pyscf`, `symmer`, `tenpy`, `sqd`, `slowquant`, `quimb`, `qdk-chemistry`) with `oq.mjs inspect --search` and read only the 1-2 needed cards.
3. Inspect and explicitly prepare the chosen locked SDK environment before executing scripts.
4. For tensor-network or tapered calculations:
   - Check symmetry commutation and sector projection explicitly.
   - Sweep bond dimension `chi` (or subspace size) at least twice to quantify truncation error.
   - Cross-check energy and particle number against exact diagonalization or FCI on a reduced system size.
5. Persist Hamiltonian manifests, convergence sweeps, and `evidence.py` provenance under `experiments/<name>/`.
6. Report energy, truncation/active-space caveats, independent reference difference, and artifact paths.
