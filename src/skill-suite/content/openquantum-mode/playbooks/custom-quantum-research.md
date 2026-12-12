# Playbook: Custom Quantum Research

Fallback general playbook for novel, cross-domain, or open-ended quantum research tasks that do not fit a narrow preset experiment.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/check-conventions-first.md`
- `principles/explicit-env-lifecycle.md`
- `principles/verify-independently.md`
- `principles/guard-scientific-context.md`

## Steps

1. Read `domains/native-sdk.md` and search 1-2 relevant SDK cards via `oq.mjs inspect --search "<sdk-or-topic>"`.
2. Inspect environment status (`oq.mjs inspect <sdk-id>`). Ask the user before installing dependencies into isolated `~/.openquantum/cache/envs/` (or an explicit temporary `uv` venv for non-bundled SDKs).
3. Create an experiment folder `experiments/<name>/` containing:
   - `request.json` (model parameters, units, conventions, seed, verification criteria)
   - `program.py` or `program.jl` (clean standalone native SDK script)
4. Inside Python scripts, import `<abs-path>/scripts/evidence.py` and call `write_evidence(...)` to record package versions, argv, cwd, lock SHA-256, seed, and output file digests without embedding secrets.
5. Design and run at least one independent check in a separate script (smaller exact diagonalization, analytical limit, symmetry/unitarity invariant, or second backend).
6. For multi-point parameter sweeps, delegate slices to subagents (`worker.md` line 1), persist raw arrays to `experiments/<name>/results/`, and return only compact summary tables, convergence checks, limitations, and file paths.
