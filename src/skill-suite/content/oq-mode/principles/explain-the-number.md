# Explain the Number

Every quantitative claim (benchmark latency, test metric, simulation observable, statistical rate, or paper table entry) must state what it actually measures, how noisy it is, and what limits it.

- **Write the decision bar before running.** State the target threshold and noise floor upfront. Compare observed differences against the **standard error of the difference** (accounting for sample size, pairing, and autocorrelation), not raw sample variance; distinguish statistical significance, practical effect size, and numerical error budget.
- **Ask "why not 2x better or exact?"** Identify the active limiter from evidence taken during the run (CPU/IO hotspot, cache miss, bond dimension, Trotter step, shot count `O(1/eps^2)`, optimizer budget, or basis truncation). A guess from reading code is not a limiter.
- **Rule out alternative explanations.** Explicitly check and exclude convention flips, skipped code paths or noise channels, stale cached artifacts, warm-up bias, wrong denominator, or un-converged runs.
- **Never print a bare number.** Pair every reported metric with sample/run count (or discretization parameters), uncertainty/SE (or confidence interval), and the observed limiter.
