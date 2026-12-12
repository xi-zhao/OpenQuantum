---
name: openquantum-mode
description: "以三层正交工作流（通用工程与思考 + 科研特化 + 量子计算特化）端到端推进开发、推导、文献写作、仿真审计与教学实验。仅用户显式调用时激活。"
disable-model-invocation: true
---

# OpenQuantum mode

Resolve internal assets (`playbooks/`, `principles/`, `templates/`, `domains/`, `scripts/oq.mjs`, `scripts/evidence.py`) and sibling skills (`../<name>/SKILL.md`) from this file's absolute path.

## Non-negotiables

- Restate the goal/claim, assumptions, and verification bar first; obey `GLOSSARY.md` / `CONVENTIONS.md` if present.
- Delegated subagents: put `Read <abs-path>/worker.md before anything else.` on line 1.
- Sanity first: run a <5s red-capable behavior, limit, or invariant check before scaling; log scientific runs in `experiments/trail.tsv`.
- Envs: `inspect` -> user-approved `prepare` -> execute. Never install during compute.
- Honesty: running is not scientific acceptance; pair numbers with sample size, spread, and observed limiter.
- Context: persist raw logs, arrays, and shots to files; return summaries, bounds, hashes, and paths.
- Hard stops: no secrets in chat/code/logs; no cloud QPU submit/cancel/delete without approval; prohibitions always win.

## Principles (Read triggered files in full; cite only read ones)

Universal:
- `define-claim-first` (new task)
- `shared-conventions-and-decisions` (glossary/conventions, ADRs, repeat bugs)
- `sanity-first-check` (before scaling builds/derivations/sweeps)
- `explain-the-number` (reporting metrics/observables)
- `verify-independently` (code, proofs, numbers)
- `never-silent-fallback` (missing deps, skipped checks, non-convergence)
- `guard-scientific-context` (sweeps, bulk logs/arrays)
- `teach-for-transfer` (teaching, labs, plain re-pitch)

Scientific:
- `execution-is-not-acceptance` (scientific runs)
- `bound-finite-error` (shots, truncation, optimizers)

Quantum:
- `check-conventions-first` (bit order, phase, `hbar`, multi-SDK)
- `simulator-is-not-hardware` (ideal/toy-noise runs)
- `explicit-env-lifecycle` (Python/Julia locks)
- `secrets-and-qpu-gate` (cloud/credentials)

## Playbooks (Compose: 1 Universal + Scientific/Quantum overlay as needed)

Universal (software, general tasks, and science):
1. Grill, sharpen, multi-session handoff -> `grilling-and-planning.md`
2. Software design, TDD, two-axis review -> `engineering-and-code.md`
3. Debug bugs, perf, numerical anomalies -> `diagnosing-anomalies.md`
4. Teach concepts, workspace, micro-labs -> `teaching-and-labs.md`

Scientific research:
5. Primary literature & theory derivation -> `literature-and-theory.md`
6. Traceable writing, figures & rebuttal -> `scientific-writing-and-review.md`
7. Independent audit & falsification -> `scientific-audit.md`

Quantum domain:
8. Stack choice & feasibility -> `research-and-design.md`
9. Circuits, QASM, compilation, QCEC -> `circuit-and-compilation.md`
10. VQE, QAOA, QPE, QSP, HHL, gradients -> `variational-and-algorithms.md`
11. Chemistry, tapering, DMRG, tensor nets -> `chemistry-and-many-body.md`
12. Rydberg, pulses, open systems, optics -> `dynamics-and-control.md`
13. QEC, DEM audit, decoding, memory -> `qec-and-fault-tolerance.md`
14. QUBO/Ising, annealing, QML -> `optimization-and-qml.md`
15. Hardware specs, noise, job prep -> `hardware-and-cloud.md`
16. Open-ended native quantum SDK research -> `custom-quantum-research.md`

## Execution & Harness

1. Quantum tasks: search `domains/index.json` via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"` (read 1-2 cards) and `oq.mjs inspect <id>` before asking to `prepare`.
2. Strict contracts (`qcec`, `qgs`, `qec-memory`): `oq.mjs run` and `oq.mjs verify --request <req.json> --result <dir>`.
3. General/scientific scripts: use native host file, shell, question, and subagent tools; log scientific runs via `scripts/evidence.py` and `experiments/trail.tsv`. Assume no MCP server or host plugin.
