# Playbook: Scientific Audit and Verification

Use when auditing existing code, circuits, saved results, density matrices, or paper claims to test whether an apparently valid result actually holds.

## Principles to Load

- `principles/verify-independently.md`
- `principles/execution-is-not-acceptance.md`
- `principles/check-conventions-first.md`
- `principles/bound-finite-error.md`

## Steps

1. Inventory every claim being made and separate raw inputs, code, raw computational facts, and author-written conclusions. Ignore author conclusions until raw facts are rechecked.
2. Obtain an independent copy of the original request or physical specification. Never treat parameters embedded inside a result file as proof of the original request.
3. Run deterministic validators when applicable:
   - `node <abs-path>/scripts/oq.mjs verify qcec --request <req.json> --result <dir|facts.json>`
   - `node <abs-path>/scripts/oq.mjs verify qgs --request <req.json> --result <dir|facts.json>`
   - `node <abs-path>/scripts/oq.mjs verify qec-memory --request <req.json> --result <dir|facts.json>`
4. Run independent mathematical and physical checks for custom artifacts:
   - Hermiticity, unitarity, trace 1, positive semidefiniteness, norm conservation, and sector leakage.
   - Recompute error bars / Wilson intervals from raw per-shot or per-iteration data.
   - Test targeted failure modes: global phase inside controlled blocks, low-budget non-convergence despite good energy, bit-order inversion, or dropped noise channels.
5. Produce a four-part audit verdict: `execution`, `claim`, `verification` (each check marked `pass`, `fail`, `warn`, or `not_checked`), and `scientificAcceptance` (`not_evaluated` unless derived by a provenance-complete Acceptance Builder).
6. Call out every assumption that could not be verified and provide the minimal concrete counterexample or recomputation script.
