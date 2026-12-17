---
name: oq-mode
description: "OpenQuantum 主工作模式：面向通用工程、科研与量子计算任务，提供单主路线路由、202 项能力检索、隔离环境与独立复核 CLI（oq.mjs）。仅用户显式调用时激活。"
disable-model-invocation: true
---

# OpenQuantum Mode (`oq-mode`)

Resolve assets (`playbooks/`, `principles/`, `templates/`, `domains/`, `assets/catalog.json`, `scripts/oq.mjs`, `scripts/evidence.py`) and sibling skills (`../grill/SKILL.md`, `../lean-verify/SKILL.md`, `../literature-check/SKILL.md`, `../madscientists/SKILL.md`, `../oq-setup/SKILL.md`) from this file's absolute path.

## Non-negotiables

- State goal/claim, assumptions, and verification bar first; obey `CONTEXT.md`, `GLOSSARY.md`, or `CONVENTIONS.md` if present.
- Subagents are optional; when spawning one, put `Read <abs-path>/worker.md before anything else.` on line 1.
- Sanity first: run a <5s red-capable check before scaling; log scientific runs in `experiments/trail.tsv`.
- Envs: `inspect` -> user-approved `prepare` -> execute. Never install during compute.
- Honesty: execution is not acceptance; pair numbers with sample size, SE/interval, and observed limiter.
- Context: persist raw logs, arrays, and shots to files; return summaries, bounds, hashes, and paths.
- Hard stops: no secrets in chat/code/logs; no cloud QPU submit/cancel/delete without approval; `config.json` prohibitions win.

## Principles (Read triggered files in full; cite only read ones)

Universal:
- `define-claim-first` (new task)
- `shared-conventions-and-decisions` (glossary, ADRs, repeat bugs)
- `sanity-first-check` (before scaling)
- `explain-the-number` (metrics/observables)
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

## Playbooks (Pick 1 primary playbook; add domain card only if triggered)

Universal:
1. Grill, sharpen, handoff -> `grilling-and-planning.md`
2. Software design, TDD, review -> `engineering-and-code.md`
3. Debug bugs, perf, anomalies -> `diagnosing-anomalies.md`
4. Teach concepts, micro-labs -> `teaching-and-labs.md`

Scientific:
5. Primary literature & theory -> `literature-and-theory.md`
6. Traceable writing & rebuttal -> `scientific-writing-and-review.md`
7. Independent numerical/code audit -> `scientific-audit.md`

Quantum:
8. Stack choice & feasibility -> `research-and-design.md`
9. Circuits, QASM, compilation, QCEC -> `circuit-and-compilation.md`
10. VQE, QAOA, QPE, QSP, HHL, gradients -> `variational-and-algorithms.md`
11. Chemistry, tapering, DMRG, tensor nets -> `chemistry-and-many-body.md`
12. Rydberg, pulses, open systems, optics -> `dynamics-and-control.md`
13. QEC, DEM audit, decoding, memory -> `qec-and-fault-tolerance.md`
14. QUBO/Ising, annealing, QML -> `optimization-and-qml.md`
15. Hardware specs, noise, job prep -> `hardware-and-cloud.md`
16. Native quantum SDK research -> `custom-quantum-research.md`

## Execution & CLI (`scripts/oq.mjs`)

1. Probe/Discover: `node <abs-path>/scripts/oq.mjs doctor`, `inspect --search "<topic>"`, `inspect <id> --schema`, `inspect --config`; read `domainCard` when curated.
2. SDKs & Contracts: user-approved `oq.mjs prepare <id>` then `oq.mjs exec <sdk-id> -- <script>`. Contracts (`qgs`, `qcec`, `qec-memory`): `oq.mjs run <exp> --input <req.json> --out <dir>` and read-only `oq.mjs verify <exp> --request <req.json> --result <dir|facts.json>` (`density-matrix` runs `verify` zero-Python).
3. Lean -> `../lean-verify/SKILL.md`; citations -> `../literature-check/SKILL.md`; setup -> `../oq-setup/SKILL.md`. Assume no MCP or host plugin.
