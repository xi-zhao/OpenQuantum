# Playbook: Diagnosing Numerical and Physical Anomalies

Use when a simulation gives wrong energies, broken symmetries, non-converging optimization, unexpected error rates, diverging dynamics, or cross-backend mismatches. Skip a phase only when explicitly justified.

## Principles to Load

- `principles/sanity-first-physics.md`
- `principles/explain-the-number.md`
- `principles/check-conventions-first.md`
- `principles/never-silent-fallback.md`

## Phase 1: Build a Tight Red-Capable Loop

Never theorize from staring at code before a runnable failure loop exists.

1. Construct **one deterministic command** (fixed seed, seconds not minutes) that drives the real physics code path and fails specifically on the reported anomaly (for example: non-unitary operator, energy below exact ED lower bound, symmetry violation, or cross-backend probability mismatch).
2. Tighten the loop until it runs in seconds and asserts the exact physical symptom rather than "did not crash".
3. If the anomaly is statistical (shot noise / Monte Carlo), fix RNG seeds or raise trial counts until the failure reproduces reliably.

## Phase 2: Reproduce and Minimise

1. Run the Phase 1 command and capture the exact observed value vs expected physical bound.
2. Shrink the system one dimension at a time (fewer qubits, 1 Trotter step, 1 gate layer, zero noise, single Hamiltonian term, smaller cutoff) while re-running the loop after each cut.
3. Stop shrinking only when every remaining term is load-bearing (removing any one makes the anomaly vanish).

## Phase 3: Rank 3-5 Falsifiable Hypotheses

Generate 3-5 distinct physical or numerical hypotheses before testing any of them. Each hypothesis must state an explicit prediction:

> "If `<X>` is the cause, then changing `<Y>` will eliminate the anomaly (or changing `<Z>` will amplify it predictably)."

Common quantum root classes to rank explicitly: convention mismatch (bit order, `Rz` factor `1/2`, `hbar`), truncation/Trotter/step discretization, optimizer local trap or gradient sign error, global phase promoted to relative phase under control, dropped/misplaced noise channel, or stale cached file. Show the ranked list to the user before probing when interactive.

## Phase 4: Single-Variable Probes

1. Change **one variable at a time** mapped to a specific Phase 3 prediction.
2. Prefer exact analytical limits, small dense matrices (`<= 8` qubits), or differential runs against a second backend over dumping huge logs.
3. Tag any temporary debug print with `[OQ-DEBUG]` so cleanup is a single grep.

## Phase 5: Fix and Lock Down with a Physics Regression Check

1. Convert the minimised repro into a permanent deterministic physics assertion before applying the fix; watch it fail (red).
2. Apply the root fix; watch the assertion pass (green).
3. Re-run the full original (un-minimised) scenario and confirm the anomaly is gone with full uncertainty bounds.

## Phase 6: Cleanup and Structural Prevention

1. Remove all `[OQ-DEBUG]` prints and throwaway scripts.
2. Append the root cause, evidence, and verdict to `experiments/trail.tsv` (using `templates/TRAIL.tsv`).
3. If this mistake class has happened before, record the convention in `CONVENTIONS.md` and encode an automated assertion so future runs cannot silently repeat it.
