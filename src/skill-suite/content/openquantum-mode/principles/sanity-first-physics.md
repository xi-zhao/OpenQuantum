# Sanity-First Physics (Physics-TDD)

Never launch an expensive sweep, long variational optimization, or multi-round QEC run before a fast, deterministic physics check proves your model and code can catch errors.

- **Build a red-capable check first (< 5 seconds).** Write a tiny runnable check that fails on broken physics and passes only when invariants hold.
- **Anchor on exact limits.** Verify at least one closed-form or exact regime before scaling up: zero-coupling / free limit, small-system exact diagonalization (`<= 6-8` qubits), unitarity (`U†U = I`), Hermiticity (`H = H†`), trace preservation (`Tr(rho) = 1`), and symmetry conservation (`[H, N] = 0`).
- **Prove the check can fail.** Verify the check actually flags a deliberate sign flip, bit-order swap, or missing term; a test that always passes proves nothing.
- **Scale only after green.** Once the minimal physics check passes deterministically, scale to the target regime and log the run.
