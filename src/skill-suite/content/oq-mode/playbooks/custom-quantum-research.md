# Playbook: Custom Quantum Research

Fallback general playbook for novel, cross-domain, or open-ended quantum research tasks that do not fit a narrow preset experiment.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/sanity-first-check.md`
- `principles/explain-the-number.md`
- `principles/explicit-env-lifecycle.md`
- `principles/verify-independently.md`
- `principles/guard-scientific-context.md`

## Steps

1. Align assumptions and conventions first (run `playbooks/grilling-and-planning.md` if fuzzy) and record settled notation/units in `CONVENTIONS.md`.
2. Read `domains/native-sdk.md` and search 1-2 relevant SDK cards via `oq.mjs inspect --search "<sdk-or-topic>"`.
3. Inspect environment status (`oq.mjs inspect <sdk-id>`). Ask the user before installing dependencies into isolated `~/.openquantum/cache/envs/` (or an explicit temporary `uv` venv for non-bundled SDKs).
4. Create an experiment folder `experiments/<name>/` containing:
   - `request.json` (model parameters, units, conventions, seed, decision threshold, verification criteria)
   - `sanity_check.py` (or `.jl`): <5s Physics-TDD check verifying exact limit, symmetry, or small-system ED before scaling up
   - `program.py` or `program.jl` (clean standalone native SDK script)
5. Inside Python scripts, import `<abs-path>/scripts/evidence.py` and call `write_evidence(...)` to record package versions, argv, cwd, lock SHA-256, seed, and output file digests without embedding secrets.
6. Run `sanity_check` first; only after it passes, run `program`, log each hypothesis/change/metric/verdict as a single append-only row in `experiments/trail.tsv` (from `templates/TRAIL.tsv`), and run at least one independent verification script (smaller exact diagonalization, analytical limit, symmetry/unitarity invariant, or second backend).
7. For multi-point parameter sweeps, delegate slices to subagents (`worker.md` line 1), persist raw arrays to `experiments/<name>/results/`, and return only compact summary tables with sample sizes, error bounds, identified limiters, and file paths.
