# Playbook: Scientific Audit and Adversarial Verification

Use when auditing existing code, circuits, saved results, density matrices, or paper claims to test whether an apparently valid result actually holds. For Lean 4 formal proofs route to `../lean-verify/SKILL.md`; for bibliography and claim-to-fulltext audits route to `../literature-check/SKILL.md`.

## Principles to Load

- `principles/verify-independently.md`
- `principles/execution-is-not-acceptance.md`
- `principles/explain-the-number.md`
- `principles/check-conventions-first.md`
- `principles/bound-finite-error.md`

## Steps

1. Inventory every claim being made and separate raw inputs, code, raw computational facts, and author-written conclusions. Ignore author conclusions until raw facts are rechecked.
2. Obtain an independent copy of the original request or physical specification (and `CONTEXT.md` / `CONVENTIONS.md` if present). Never treat parameters embedded inside a result file as proof of the original request.
3. Run deterministic read-only validators when applicable:
   - `node <abs-path>/scripts/oq.mjs verify qcec --request <req.json> --result <dir|facts.json>`
   - `node <abs-path>/scripts/oq.mjs verify qgs --request <req.json> --result <dir|facts.json>`
   - `node <abs-path>/scripts/oq.mjs verify qec-memory --request <req.json> --result <dir|facts.json>`
   - `node <abs-path>/scripts/oq.mjs verify density-matrix --request <req.json> --result <facts.json>` (zero Python)
4. **Adversarial falsification** (for custom scripts, non-bundled domains, or paper claims): try to break the claim with rigorous evidence, not hand-waving prose.
   - Check invariants: Hermiticity, unitarity, trace 1, positive semidefiniteness, norm conservation, and sector leakage.
   - Recompute error bars / Wilson score intervals from raw per-shot or per-iteration data and ask what else the reported number could be measuring (`explain-the-number`).
   - Probe targeted traps: global phase inside controlled blocks, low-budget non-convergence despite low energy, bit-order inversion, cutoff/Trotter sensitivity, or dropped noise channels.
   - **Classify findings cleanly by evidence tier**:
     - `Executed Repro`: failed command, observed output, and expected bound.
     - `Deterministic Code/Contract Contradiction`: exact file/line contradiction against an explicit schema, invariant, or formula.
     - `Analytical Proof`: closed-form mathematical counterexample or theorem violation.
     - `Unverified Assumptions`: limitations or unexecuted paths never mixed into verified findings.
5. Produce a four-part audit verdict: `execution`, `claim`, `verification` (each check marked `pass`, `fail`, `warn`, or `not_checked`), and `scientificAcceptance` (`not_evaluated` unless derived by a provenance-complete Acceptance Builder).
6. Provide the minimal reproducible counterexample or recomputation script for every failed check.
