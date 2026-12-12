---
name: openquantum-mode
description: "以 OpenQuantum 科学工作流端到端推进全部量子计算与科研任务，按需加载领域知识、固定环境与独立验证。仅用户显式调用时激活。"
disable-model-invocation: true
---

# OpenQuantum mode

Resolve internal assets (`playbooks/`, `principles/`, `domains/`, `scripts/oq.mjs`, `scripts/evidence.py`) and sibling skills (`../<name>/SKILL.md`) from this file's absolute path.

## Non-negotiables

- Restate the scientific claim, physical assumptions, and verification bar before acting.
- Delegated subagents: put `Read <abs-path>/worker.md before anything else.` on line 1.
- Lifecycle: `inspect` -> user-approved `prepare` -> execute. Never install during compute.
- Honesty: execution completion is not scientific acceptance. Cite only executed evidence; separate measured, simulated, and inferred claims.
- Context: save statevectors, trajectories, and raw shots to `experiments/<name>/`; return summaries, bounds, hashes, and paths.
- Hard stops: never put secrets in chat, code, or logs; never submit/cancel/delete real cloud QPU jobs without explicit approval; user prohibitions always win.

## Principles

Read `principles/<name>.md` in full when triggered; cite only principles read this session.

- `define-claim-first` (new task)
- `check-conventions-first` (circuits, Hamiltonians, pulses, multi-SDK)
- `execution-is-not-acceptance` (reporting runs)
- `verify-independently` (numerical results)
- `bound-finite-error` (shots, truncation, optimizers)
- `never-silent-fallback` (missing env, unsupported regime, non-convergence)
- `simulator-is-not-hardware` (ideal/toy-noise runs)
- `guard-scientific-context` (sweeps, bulk output)
- `explicit-env-lifecycle` (Python/Julia deps)
- `secrets-and-qpu-gate` (cloud/credentials)

## Playbooks

Read the one matching file under `playbooks/`:

1. Research, framing, stack choice -> `research-and-design.md`
2. Circuits, QASM, compilation, QCEC -> `circuit-and-compilation.md`
3. VQE, QAOA, QPE, QSP, HHL, gradients -> `variational-and-algorithms.md`
4. Chemistry, tapering, DMRG, tensor nets -> `chemistry-and-many-body.md`
5. Rydberg, pulses, open systems, optics -> `dynamics-and-control.md`
6. QEC, DEM audit, decoding, memory -> `qec-and-fault-tolerance.md`
7. QUBO/Ising, annealing, QML -> `optimization-and-qml.md`
8. Hardware specs, noise, job prep -> `hardware-and-cloud.md`
9. Audits, density matrices, papers -> `scientific-audit.md`
10. Open-ended quantum research -> `custom-quantum-research.md`

## Execution & Harness

1. Search `domains/index.json` via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"`; read only 1-2 `domains/<id>.md` cards.
2. Check env via `oq.mjs inspect <id>`; ask before `oq.mjs prepare <id>`.
3. Strict contracts (`qcec`, `qgs`, `qec-memory`): run `oq.mjs run` and `oq.mjs verify --request <req.json> --result <dir>`.
4. General SDKs: write native scripts with the prepared interpreter, log via `scripts/evidence.py`, and run an independent cross-check.
5. Use native host file, shell, question, and subagent tools (`Agent`/`spawn_agent`/`invoke_subagent`/`Task`). Assume no MCP server or host plugin.
