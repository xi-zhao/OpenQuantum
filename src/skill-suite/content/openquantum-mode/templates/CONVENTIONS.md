# Physical Conventions & Glossary

Keep this file strictly about shared symbols, units, sign conventions, and canonical terms. Do not put logs, TODOs, or implementation notes here.

## Units & Constants

- Energy / frequency: `<e.g. hbar = 1, or angular rad/us vs linear MHz>`
- Time / length: `<e.g. ns, um>`

## Qubit & Operator Conventions

- Bit ordering: `<e.g. little-endian (q0 is rightmost bit in |q_{n-1}...q_0>) or big-endian>`
- Single-qubit rotations: `<e.g. Rz(theta) = exp(-i * theta * Z / 2)>`
- Two-qubit gates: `<e.g. CNOT(control, target)>`
- Hamiltonian sign & boundary conditions: `<e.g. H = -J sum Z_i Z_{i+1} - h sum X_i, open boundary>`

## Metrics & Noise Definitions

- Error rate denominator: `<e.g. logical error per shot vs per QEC round>`
- Noise model parameters: `<e.g. depolarizing probability p_1, p_2, readout p_m>`

## Domain Terms

| Term | Canonical Meaning | Not To Be Confused With |
|---|---|---|
| `<term>` | `<exact definition>` | `<common overloaded meaning>` |
