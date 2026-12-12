---
name: openquantum-help
description: "了解 OpenQuantum Skill 套件的能力范围、配置方式、工作流选择与提问示例。仅回答帮助问题，不启动计算或安装依赖。"
disable-model-invocation: true
---

# OpenQuantum help

Answer the user's question about using OpenQuantum, suggest a concrete prompt they can send, and stop without starting computation or installing dependencies.

If the message asks to execute real quantum work rather than asking how to use OpenQuantum, route to `../openquantum-mode/SKILL.md` instead.

## Available Top-Level Skills

| Skill | Use when |
|---|---|
| `openquantum-mode` | Run any end-to-end quantum task (design, circuits, VQE, chemistry, dynamics, QEC, optimization, native SDK research, or audits). |
| `openquantum-help` | Ask what OpenQuantum covers, how to configure it, or how to phrase a task prompt. |
| `setup-openquantum` | Configure `~/.openquantum/config.json` (cache path, prohibitions, compute limits) and check local `node`, `uv`, `python`, and `julia`. |
| `q-advisor` | Compare quantum algorithms, SDKs, or hardware approaches without running computation. |
| `q-verify` | Independently audit existing quantum code, circuits, result directories, or paper claims. |

## Recommended Prompt Shape

Give the user a prompt that states three things:

1. The physical model, circuit, or scientific claim to evaluate.
2. Required conventions or constraints (units, qubit ordering, noise model, budget, target SDK).
3. What verification bar is required (analytical reference, exact small-system diagonalization, cross-backend replay, or statistical interval).

## Quick State Check

When relevant to setup or troubleshooting, check only read-only state:

- Whether `~/.openquantum/config.json` exists.
- Output of `node <abs-path-to-openquantum-mode>/scripts/oq.mjs inspect --list` (if `openquantum-mode` is installed beside this skill).

Never install packages or run scientific simulations during a help turn.
