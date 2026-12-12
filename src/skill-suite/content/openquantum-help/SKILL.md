---
name: openquantum-help
description: "了解 OpenQuantum 三层正交工作流地图（通用工程与思考、科研特化、量子计算特化）、能力范围、配置方式与提问模板。仅回答帮助与导航问题，不启动计算或安装依赖。"
disable-model-invocation: true
---

# OpenQuantum help

Route the user to the right OpenQuantum skill or workflow layer, suggest one concrete prompt they can send next, and stop without starting computation or installing dependencies.

If the message asks to execute real work rather than asking how to use OpenQuantum, route to `../openquantum-mode/SKILL.md` instead.

## Six Explicit Top-Level Skills

| Skill | Use when |
|---|---|
| `openquantum-mode` | End-to-end work across three composable layers: universal software/thinking workflows, general scientific research (literature, theory, writing, audit, labs), and deep quantum computing domains. |
| `madscientists` | Transform a safe or vague prompt into an audacious, wishful-thinking breakthrough prompt anchored to primary material, prototypes, and a ruthless 10-minute kill-test (works for both research and general tasks). |
| `openquantum-help` | Ask which workflow fits your situation, how OpenQuantum works, or how to phrase a prompt. |
| `setup-openquantum` | Check local `node`/`uv`/`julia`, configure `~/.openquantum/config.json`, or initialize workspace conventions (`CONVENTIONS.md`, `decisions/`, `experiments/trail.tsv`). |
| `q-advisor` | Read-only quantum algorithm/SDK tradeoff advice, problem sharpening, and feasibility checks before committing compute. |
| `q-verify` | Independently audit existing quantum code, circuits, result directories, or quantum claims with adversarial falsification. |

## Three Composable Workflow Layers Inside `openquantum-mode`

1. **Universal Layer (Works for Daily Coding, General Tasks, and Science)**
   - Align & plan: frontier grilling, prompt sharpening, `GLOSSARY.md`/`CONVENTIONS.md`, and cross-session `HANDOFF.md`.
   - Build & review: deep modules, vertical red-green TDD slices, and two-axis diff review.
   - Debug & teach: 6-phase anomaly/bug diagnosis, stateful learning workspaces, step-by-step diagrams, and runnable micro-labs.
2. **Scientific Research Overlay (Adds Scientific Rigor Across Any Subfield)**
   - Literature & theory: primary-source tracing, dimensional/limit checks, and independent symbolic/numerical spot-checks.
   - Writing & rebuttal: figure/table provenance back to raw outputs and `experiments/trail.tsv`, plain prose, and evidence-backed referee responses.
   - Adversarial audit: only executed repros count as verified defects; every number carries sample size, spread, and limiter.
3. **Quantum Domain Overlay (Adds 194 Domain Cards + `oq.mjs` + Locked Envs)**
   - Pair any universal/scientific workflow with one quantum playbook (circuits/QCEC, VQE/QAOA, chemistry/DMRG, pulses/open systems, QEC, optimization/QML, hardware, or native SDK research).

## Recommended Prompt Shape

State three things to get rigorous results fast:

1. The task, system, physical claim, or learning goal.
2. Known constraints or conventions (interfaces, units, bit ordering, noise model, budget, target stack).
3. What verification check should prove the answer is right.

## Quick Read-Only State Check

When relevant to setup or troubleshooting, inspect only read-only state:

- Whether `~/.openquantum/config.json`, `GLOSSARY.md`, or `CONVENTIONS.md` exists.
- Output of `node <abs-path-to-openquantum-mode>/scripts/oq.mjs inspect --list` (if `openquantum-mode` is installed beside this skill).

Never install packages or run simulations during a help turn.
