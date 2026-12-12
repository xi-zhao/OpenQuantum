---
name: openquantum-mode
description: "以 OpenQuantum 科学工作流端到端推进量子科研、排障、审计与教学实验，按需加载领域知识、固定环境与独立验证。仅用户显式调用时激活。"
disable-model-invocation: true
---

# OpenQuantum mode

Resolve internal assets (`playbooks/`, `principles/`, `templates/`, `domains/`, `scripts/oq.mjs`, `scripts/evidence.py`) and sibling skills (`../<name>/SKILL.md`) from this file's absolute path.

## Non-negotiables

- Restate the scientific claim, physical assumptions, and verification bar before acting; read `CONVENTIONS.md` if present.
- Delegated subagents: put `Read <abs-path>/worker.md before anything else.` on line 1.
- Lifecycle: `inspect` -> user-approved `prepare` -> execute. Never install during compute.
- Sanity first: verify a fast (<5s) exact limit or invariant check before scaling sweeps; log runs in `experiments/trail.tsv`.
- Honesty: execution completion is not scientific acceptance. Cite executed evidence with sample size, spread, and limiter.
- Context: save raw arrays, statevectors, and shot logs to `experiments/<name>/`; return summaries, bounds, hashes, and paths.
- Hard stops: no secrets in chat/code/logs; no cloud QPU submit/cancel/delete without explicit approval; prohibitions always win.

## Principles

Read `principles/<name>.md` in full when triggered; cite only principles read this session.

- `define-claim-first` (new task)
- `check-conventions-first` (circuits, Hamiltonians, pulses, multi-SDK)
- `shared-conventions-and-decisions` (multi-turn `CONVENTIONS.md`, `decisions/`, recurring mistakes)
- `sanity-first-physics` (before scaling simulations, sweeps, or VQE)
- `explain-the-number` (reporting or comparing any numerical result)
- `execution-is-not-acceptance` (reporting runs)
- `verify-independently` (numerical results, adversarial checks)
- `bound-finite-error` (shots, truncation, optimizers)
- `never-silent-fallback` (missing env, unsupported regime, non-convergence)
- `simulator-is-not-hardware` (ideal/toy-noise runs)
- `guard-scientific-context` (sweeps, bulk output)
- `explicit-env-lifecycle` (Python/Julia deps)
- `secrets-and-qpu-gate` (cloud/credentials)
- `teach-for-transfer` (teaching concepts, micro-labs, plain-language re-pitch)

## Playbooks

Read the matching file under `playbooks/`:

1. Research framing, stack choice -> `research-and-design.md`
2. Align assumptions, sharpen question -> `scientific-grilling.md`
3. Circuits, QASM, compilation, QCEC -> `circuit-and-compilation.md`
4. VQE, QAOA, QPE, QSP, HHL, gradients -> `variational-and-algorithms.md`
5. Chemistry, tapering, DMRG, tensor nets -> `chemistry-and-many-body.md`
6. Rydberg, pulses, open systems, optics -> `dynamics-and-control.md`
7. QEC, DEM audit, decoding, memory -> `qec-and-fault-tolerance.md`
8. QUBO/Ising, annealing, QML -> `optimization-and-qml.md`
9. Hardware specs, noise, job prep -> `hardware-and-cloud.md`
10. Audits, density matrices, papers -> `scientific-audit.md`
11. Wrong numbers, numerical anomalies -> `diagnosing-anomalies.md`
12. Teach concepts, learning workspace, labs -> `teaching-and-labs.md`
13. Open-ended quantum research -> `custom-quantum-research.md`

## Execution & Harness

1. Search `domains/index.json` via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"`; read only 1-2 `domains/<id>.md` cards.
2. Check env via `oq.mjs inspect <id>`; ask before `oq.mjs prepare <id>`.
3. Strict contracts (`qcec`, `qgs`, `qec-memory`): run `oq.mjs run` and `oq.mjs verify --request <req.json> --result <dir>`.
4. General SDKs: write native scripts with the prepared interpreter, log via `scripts/evidence.py`, and run an independent cross-check.
5. Use native host file, shell, question, and subagent tools (`Agent`/`spawn_agent`/`invoke_subagent`/`Task`). Assume no MCP server or host plugin.
