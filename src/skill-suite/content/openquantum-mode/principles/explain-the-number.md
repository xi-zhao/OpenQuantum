# Explain the Number

Every numerical claim in quantum research must state what it actually measures, how noisy it is, and what limits it.

- **Write the decision bar before running.** State the target threshold and noise floor upfront. Stop claiming an effect when run-to-run spread or shot variance exceeds the difference.
- **Ask "why not 2x better or exact?"** Identify the active limiter from evidence taken during the run (Hilbert truncation, bond dimension, Trotter step size, shot count `O(1/eps^2)`, optimizer budget, decoherence rate, or basis incompleteness). A guess from reading code is not a limiter.
- **Rule out alternative explanations.** Check and explicitly exclude convention flips (bit order, gate sign, `hbar`), skipped noise channels, stale cached outputs, global-phase blindness, local-minimum trapping, and subsystem trace errors.
- **Never print a bare number.** Pair every reported metric with sample/shot count (or grid/bond/order parameters), uncertainty/spread (CI or exact residual), and the identified limiter.
