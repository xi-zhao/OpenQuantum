# Sanity-First Verification (Red-Green Before Scaling)

Never launch an expensive build, wide refactor, heavy simulation sweep, or multi-round optimization before a fast (< 5 seconds), deterministic check proves your setup can actually catch errors.

- **Software & engineering tasks.** Write or run a failing behavior test at the real interface seam first (red), implement the minimal vertical slice, and verify green before expanding.
- **Theory & derivation tasks.** Check dimensional consistency, special cases, symmetry constraints, and asymptotic limits on every key expression before building downstream proofs.
- **Numerical & scientific tasks.** Verify at least one closed-form or exact anchor (zero-coupling limit, small-system exact diagonalization, synthetic ground-truth data, unitarity, Hermiticity, trace, or conservation law) before scaling up.
- **Prove the check can fail.** Confirm the check flags a deliberate bug, sign flip, or broken invariant; a check that always passes proves nothing.
