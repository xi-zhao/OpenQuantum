---
name: openquantum-help
description: "了解 OpenQuantum 科研与教学工作流地图、能力范围、配置方式与提问模板。仅回答帮助与导航问题，不启动计算或安装依赖。"
disable-model-invocation: true
---

# OpenQuantum help

Route the user to the right OpenQuantum skill or scientific flow, suggest one concrete prompt they can send next, and stop without starting computation or installing dependencies.

If the message asks to execute real quantum work rather than asking how to use OpenQuantum, route to `../openquantum-mode/SKILL.md` instead.

## Five Explicit Top-Level Skills

| Skill | Use when |
|---|---|
| `openquantum-mode` | Run any end-to-end quantum task (grilling assumptions, simulations, anomaly debugging, independent research, or guided learning & micro-labs). |
| `openquantum-help` | Ask which scientific workflow fits your situation, how OpenQuantum works, or how to phrase a prompt. |
| `setup-openquantum` | Check local `node`/`uv`/`julia`, configure `~/.openquantum/config.json`, or initialize a workspace (`CONVENTIONS.md`, `decisions/`, `experiments/trail.tsv`). |
| `q-advisor` | Read-only algorithm/SDK tradeoff advice, problem sharpening, and feasibility checks before committing compute. |
| `q-verify` | Independently audit existing quantum code, circuits, result directories, or paper claims with adversarial falsification. |

## Core Scientific & Learning Flows

Choose the flow that matches where you are right now:

1. **Main Research Flow (Idea -> Verified Result)**
   - Fuzzy question or conventions -> invoke `openquantum-mode` to grill the physical assumptions, sharpen the brief, and lock notation in `CONVENTIONS.md`.
   - Before scaling -> write a <5s Physics-TDD sanity check (exact limit, symmetry, or small-system ED).
   - Compute & verify -> run `oq.mjs` or isolated native SDK scripts, log trials in `experiments/trail.tsv`, and verify independently with `q-verify`.
2. **Anomaly Debugging Flow (Wrong Energy / Broken Symmetry / Non-Convergence)**
   - Invoke `openquantum-mode` (anomaly diagnosis playbook): build a fast red-capable repro -> shrink system -> rank 3-5 falsifiable physics hypotheses -> probe one variable at a time -> lock down with a regression assertion.
3. **Guided Learning & Micro-Lab Flow (Master Concepts Without Fluency Illusion)**
   - Invoke `openquantum-mode` in your study folder: set `MISSION.md` and `CONVENTIONS.md`, learn one concept with step-by-step diagrams, practice with runnable `labs/XX.YY-*/{explainer,problem,solution}` checks, and track mastery in `learning-records/`.
   - Anytime an explanation does not land, ask for a plain-language re-pitch anchored to `CONVENTIONS.md`.

## Recommended Prompt Shape

State three things to get rigorous results fast:

1. The physical model, circuit, scientific claim, or learning goal.
2. Known conventions or constraints (units, bit ordering, noise model, budget, target SDK).
3. What verification bar or lab check should prove the answer is right.

## Quick Read-Only State Check

When relevant to setup or troubleshooting, inspect only read-only state:

- Whether `~/.openquantum/config.json` or local `CONVENTIONS.md` exists.
- Output of `node <abs-path-to-openquantum-mode>/scripts/oq.mjs inspect --list` (if `openquantum-mode` is installed beside this skill).

Never install packages or run simulations during a help turn.
