# Execution Is Not Scientific Acceptance

A zero exit code proves only that a program terminated without crashing.

- Always report four separate facts: `execution` (did it run), `claim` (what result was produced), `verification` (which independent checks passed, warned, failed, or stayed `not_checked`), and `scientificAcceptance`.
- Standalone CLI runs produce independent `observations` and keep `scientificAcceptance: "not_evaluated"`. Never forge Harness session IDs or event ranges.
- A result that meets an energy threshold while failing `vqe.converged` is NOT a passing scientific result.
