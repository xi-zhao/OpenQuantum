# Bound Finite Error and Convergence

Every numerical quantum calculation has discretization, truncation, optimization, or sampling error.

- **Finite shots**: Report sample count `n`, failure count `k`, standard error, and Wilson 95% confidence interval (never Wald intervals at `k=0` or `k=n`). Zero failures in 1,000 shots gives an upper bound near `0.00383`, not zero error rate.
- **Truncation**: Increase Fock cutoff, MPS bond dimension, Trotter steps, or Krylov dimension to confirm convergence rather than assuming one parameter value is converged.
- **Optimizers**: Report evaluation count, termination reason, and convergence flag alongside objective value.
