# Domain Card: Native SDK Research Workflow (`native-sdk`)

Use whenever a quantum problem needs full Python or Julia SDK APIs beyond the narrow preset experiments (`qcec`, `qgs`, `qec-memory`).

## Standard Native Workflow

1. Check if the target SDK has a bundled lock in `oq.mjs inspect <sdk-id>`:
   - If bundled and `not_prepared`, ask the user before running `oq.mjs prepare <sdk-id>`.
   - If not bundled in v0, ask explicit user confirmation before creating an isolated `uv venv` inside `~/.openquantum/cache/custom/<name>` with exact pinned package versions. Never pollute the user's project virtualenv.
2. Organize every custom run in `experiments/<name>/`:
   - `request.json` — model parameters, units, conventions, seed, and verification bar.
   - `program.py` (or `program.jl`) — clean, reproducible script using the prepared interpreter.
   - `results/` — raw arrays, trajectories, JSON metrics.
   - `evidence/evidence.json` — written via `<abs-path>/scripts/evidence.py` (`write_evidence(...)`).
3. Never pass credentials or API keys in `argv`, script source, or filenames.
4. Always run at least one independent check in a separate verification script:
   - Small-system exact diagonalization (`<= 10` qubits) or analytical limit.
   - Physical invariants (Hermiticity, unitarity, `Tr(rho) = 1`, positivity, conservation laws).
   - Convergence sweep (tighter step size, higher cutoff, larger bond dimension, or larger shot budget).
5. Keep `scientificAcceptance: "not_evaluated"` in reports and state exact limitations explicitly.
