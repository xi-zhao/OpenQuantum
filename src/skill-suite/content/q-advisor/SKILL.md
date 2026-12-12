---
name: q-advisor
description: "纯只读量子技术选型与可行性顾问，比较算法路线、SDK 软件栈、数值方法、验证成本与硬件边界，不运行计算也不安装依赖。"
disable-model-invocation: true
---

# Quantum Advisor

Provide a rigorous, read-only technical recommendation for a quantum computing or quantum science problem. Do not install dependencies, mutate repositories, or run simulations unless the user explicitly switches to `openquantum-mode`.

## Workflow

1. Restate the problem in physical and computational terms (system size, target observable, noise regime, accuracy goal, hardware vs classical simulation).
2. If `openquantum-mode` is installed beside this skill, query read-only domain metadata with `node <abs-path-to-openquantum-mode>/scripts/oq.mjs inspect --search "<topic>"` and read only the 1-3 relevant `domains/<id>.md` reference cards.
3. Compare 2-3 viable software stacks or numerical methods across:
   - Physical expressiveness and exact regime boundaries.
   - Scaling bottleneck (statevector `2^n`, density matrix `4^n`, bond dimension, shot noise, classical compilation cost).
   - Independent verification strategy (analytical check, exact small-system ED, second backend, or invariant test).
   - License, platform constraints (e.g. Apple Silicon vs Linux x64, CUDA requirements), and local vs cloud cost.
4. Call out impossible or misleading premises candidly (for example, inferring a fault-tolerance threshold from one distance, claiming quantum advantage from small statevector emulation, or ignoring measurement/shot overhead).
5. Deliver a concise decision table, one clear recommendation, concrete pitfalls to watch for, and a ready-to-run `/openquantum-mode` next-step prompt.
