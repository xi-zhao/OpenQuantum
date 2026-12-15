# Playbook: Diagnosing Bugs, Performance Regressions, and Scientific Anomalies

Use when code breaks, tests flake, performance regresses, or a simulation/derivation gives wrong energies, broken symmetries, non-converging optimization, unexpected error rates, or cross-backend mismatches. Skip a phase only when explicitly justified.

## Principles to Load

- `principles/sanity-first-check.md`
- `principles/explain-the-number.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/never-silent-fallback.md`

## Phase 1: Build a Tight Red-Capable Loop

Never theorize from staring at code or equations before a runnable failure loop exists.

1. Construct **one deterministic command** (fixed seed, seconds not minutes) that drives the real failing code path and asserts the exact reported symptom (test failure, latency threshold, broken invariant, energy below exact ED bound, or cross-backend mismatch).
2. Tighten the loop until it runs fast and deterministically; for flaky or statistical bugs, fix RNG seeds or raise trial counts until reproduction is reliable.
3. Redact secrets before quoting any captured logs or traces.

## Phase 2: Reproduce and Minimise

1. Run the Phase 1 command and capture the exact observed value vs expected behavior or physical bound.
2. Shrink inputs one dimension at a time (fewer callers/config flags for software; fewer qubits, 1 Trotter step, zero noise, single term, or smaller cutoff for science) while re-running after each cut.
3. Stop shrinking only when every remaining piece is load-bearing (removing any one makes the failure vanish).

## Phase 3: Rank 3-5 Falsifiable Hypotheses (When Root Cause Is Ambiguous)

If the Phase 1-2 repro already proves the exact defect directly (for example, a clear stack trace, deterministic schema/contract mismatch, or failing single-line assertion), skip straight to Phase 5 without inventing theatrical hypotheses.

Otherwise, generate 3-5 distinct hypotheses before testing any of them. Each must state an explicit prediction:

> "If `<X>` is the cause, then changing `<Y>` will eliminate the failure (or changing `<Z>` will amplify it predictably)."

For scientific tasks, rank standard root classes explicitly: convention mismatch (units, bit order, gate signs), discretization/truncation/Trotter step, optimizer local trap or gradient sign error, global phase under control, dropped noise channel, or stale cached outputs. Show the ranked list to the user before probing when interactive.

## Phase 4: Single-Variable Probes

1. Change **one variable at a time** mapped to a specific Phase 3 prediction.
2. Prefer debugger/REPL inspection, timing profiles, analytical limits, small exact matrices (`<= 8` qubits), or differential checks against a second implementation over dumping huge logs.
3. Tag any temporary debug output with `[OQ-DEBUG]` so cleanup is a single grep.

## Phase 5: Fix and Lock Down with a Regression Check

1. Convert the minimised repro into a permanent test or physics assertion at the real seam before applying the fix; watch it fail (red).
2. Apply the root fix; watch it pass (green).
3. Re-run the full original (un-minimised) scenario and confirm the failure is gone with full bounds/metrics.

## Phase 6: Cleanup and Structural Prevention

1. Remove all `[OQ-DEBUG]` prints and throwaway scripts.
2. Record root cause, evidence, and verdict in `experiments/trail.tsv` (for research runs) or commit/handoff notes (for software tasks).
3. If this mistake class has occurred before, update `GLOSSARY.md` / `CONVENTIONS.md` and encode a structural check or assertion so future work cannot silently repeat it.
