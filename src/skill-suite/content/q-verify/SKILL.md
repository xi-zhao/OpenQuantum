---
name: q-verify
description: "对已有量子电路、代码、实验目录或论文主张执行独立科学复核与对抗式证伪审计，只将实测复现的问题列为确认缺陷，区分执行完成、独立观测与科学验收。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Quantum Verification Audit

Independently audit an existing quantum computation, circuit pair, experiment directory, or scientific claim. Never trust summaries or scores written inside the artifact under audit. Report verified findings; do not silently rewrite the artifact unless explicitly asked.

## Core Rules

1. Read `../openquantum-mode/playbooks/scientific-audit.md`, `../openquantum-mode/principles/verify-independently.md`, and `../openquantum-mode/principles/explain-the-number.md` when `openquantum-mode` is installed beside this skill. Check workspace `CONVENTIONS.md` if present.
2. Require an independent specification of the original request or claim. Never derive the reference request solely from inside the result artifact being checked.
3. For capabilities with a bundled deterministic validator (`qcec`, `qgs`, `qec-memory`), run:
   `node <abs-path-to-openquantum-mode>/scripts/oq.mjs verify <experiment> --request <original-request.json> --result <result-dir-or-facts.json>`
4. **Adversarial falsification for custom scripts, models, or paper claims**: try to break the claim with real runs, not prose guesses.
   - Verify invariants: unitarity, Hermiticity, trace 1, positive semidefiniteness, norm, and sector leakage.
   - Cross-check on a smaller exact system (`<= 8` qubits dense matrix / exact diagonalization) or closed-form limit.
   - Recompute error bars, Wilson intervals, or convergence criteria directly from raw data and rule out alternative explanations for the reported numbers.
   - Probe boundary traps: global phase inside controlled subroutines, low-budget optimizer non-convergence, zero-failure upper bounds, truncation/step sensitivity, and convention mismatches (bit order, units, phase signs).
   - **Verified-only finding bar**: list an issue under `Verified Findings` only if an executed command proves the failure; include the exact command, observed output, and expected physical behavior. Put unexecuted concerns separately under `Unverified Assumptions`.
5. Report four distinct fields clearly:
   - `execution` (whether the check ran)
   - `claim` (what the underlying artifact asserts)
   - `verification` (per-check `pass`/`fail`/`warn`/`not_checked` observations + verified counterexamples)
   - `scientificAcceptance` (remains `not_evaluated` unless backed by a full provenance-bound Acceptance Builder)
6. Never fabricate numbers or hide `not_checked`, `warn`, or `fail` observations.
