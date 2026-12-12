---
name: q-verify
description: "对已有量子电路、代码、实验目录或论文主张执行独立科学复核与反篡改检查，区分执行完成、独立观测与科学验收。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Quantum Verification Audit

Independently audit an existing quantum computation, circuit pair, experiment directory, or scientific claim. Never trust summaries or scores written inside the artifact under audit.

## Core Rules

1. Read `../openquantum-mode/playbooks/scientific-audit.md` and `../openquantum-mode/principles/verify-independently.md` when `openquantum-mode` is installed beside this skill.
2. Require an independent specification of the original request or claim. Never derive the reference request solely from inside the result artifact being checked.
3. For capabilities with a bundled deterministic validator (`qcec`, `qgs`, `qec-memory`), run:
   `node <abs-path-to-openquantum-mode>/scripts/oq.mjs verify <experiment> --request <original-request.json> --result <result-dir-or-facts.json>`
4. For custom scripts or non-bundled domains, build an independent check that does not share the solver's implementation assumptions:
   - Check unitarity, Hermiticity, trace, positive semidefiniteness, norm, and sector leakage.
   - Cross-check on a smaller exact system (`<= 8` qubits dense matrix / exact diagonalization) or closed-form limit.
   - Recompute error bars, Wilson intervals, or convergence criteria directly from raw data.
   - Check boundary traps: global phase inside controlled subroutines, low-budget optimizer non-convergence, zero-failure upper bounds, and convention mismatches (bit order, units, phase signs).
5. Report four distinct fields clearly:
   - `execution` (whether the check ran)
   - `claim` (what the underlying artifact asserts)
   - `verification` (per-check pass/fail/warn/not_checked observations)
   - `scientificAcceptance` (remains `not_evaluated` unless backed by a full provenance-bound Acceptance Builder)
6. Never fabricate numbers or hide `not_checked`, `warn`, or `fail` observations.
