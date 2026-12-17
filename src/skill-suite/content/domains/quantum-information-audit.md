# Domain Card: Multipartite Density-Matrix Audit (`density-matrix`)

- **Experiment ID**: `density-matrix` (`quantum-information-audit`, `toqito`)
- **Verifier Runtime**: Pure Node.js (zero Python dependencies; `oq.mjs verify density-matrix` works without installing `toqito`)
- **Compute Runtime**: Bundled Python `toqito` lock (`oq.mjs prepare quantum-information-audit` -> `oq.mjs exec quantum-information-audit -- <script.py>`) or any equivalent user computation
- **CLI**: `oq.mjs inspect density-matrix --schema` -> `oq.mjs verify density-matrix --request req.json --result facts.json`

## Scope and Input Contract

- Audits a supplied multipartite complex density matrix (`matrixReal`, optional `matrixImag`), `subsystemDimensions` (at least 2 subsystems with dimension `>= 2`), and a non-empty proper subset `transposeSubsystems` (0-indexed).
- Independent JS verifier recomputes `requestDigest` (`binary64-v1` or canonical JSON), Hermiticity residual, trace, Hermitian-part minimum eigenvalue, purity `Tr(rho^2)`, numerical rank, partial-transpose complete spectrum via Jacobi eigensolver, and negativity.
- Structural tolerance is `1e-10`; replay tolerance against submitted facts is `1e-9`.

## High-Value Pitfalls

1. **PPT is necessary but not sufficient above `2x2` and `2x3`**: Zero negativity (`PPT`) proves separability only for `2x2` and `2x3` bipartitions. In higher dimensions (`3x3`, `2x4`, multipartite), bound entangled states have `negativity = 0` yet remain entangled.
2. **Bipartition dependence**: Negativity depends on the chosen `transposeSubsystems` cut. Always specify subsystem ordering (`0`-indexed) and dimensions explicitly.
3. **Hermiticity before spectrum**: An asymmetric numeric matrix can hide non-physical drift if you only inspect the real part of eigenvalues; always check `hermiticityResidual <= 1e-10` alongside `minimumEigenvalue >= -1e-10` and `|Tr(rho) - 1| <= 1e-10`.
4. **Separate from tomography**: Auditing a supplied matrix verifies mathematical consistency of that matrix and analysis artifact, not experimental state tomography or hardware fidelity.
