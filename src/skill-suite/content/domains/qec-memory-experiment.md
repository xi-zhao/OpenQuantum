# Domain Card: Rotated Surface-Code Memory (`qec-memory`)

- **Experiment ID**: `qec-memory` (`qec-memory-experiment`)
- **Pinned stack**: Stim + PyMatching
- **CLI**: `oq.mjs inspect qec-memory` -> `oq.mjs prepare qec-memory` -> `oq.mjs run qec-memory --input req.json --out dir` -> `oq.mjs verify qec-memory --request req.json --result dir`

## Scope and Input Contract

- Generates `surface_code:rotated_memory_x` or `_z` for odd `distance >= 3`, `rounds >= 1`, `shots >= 1`, uniform circuit-level `physicalErrorRate` in `[0, 1]`, and explicit integer `seed` in `[0, 2^32 - 1]`.
- Uniform error rate is applied to all four channels: `after_clifford_depolarization`, `before_round_data_depolarization`, `before_measure_flip_probability`, and `after_reset_flip_probability`.
- Independent validator recounts packed base64 `failureBits` (including tail padding bits), recomputes point estimate, binomial SE, and Wilson score 95% confidence interval (`z = 1.959963984540054`, approximate score interval distinct from exact Clopper-Pearson), verifies binary64 request digest, and independently replays circuit, DEM, and seed via `replay.py`.

## High-Value Pitfalls

1. **Zero logical errors is NOT zero error rate**: At `k = 0, n = 1000`, the Wilson score 95% confidence interval is `[0, 0.00382676]`. Never report "0% logical error rate" without the Wilson score upper bound, and never use a Wald interval (which collapses to `[0, 0]`).
2. **Single point is NOT a threshold**: One `(distance, p)` point cannot prove being below threshold; threshold claims require multi-distance scans (`d = 3, 5, 7, ...`) across `p`.
3. **Anti-self-attestation**: Always pass `--request <original-request.json>` to `oq.mjs verify`; verifying against parameters extracted from inside `facts.json` cannot catch a forged seed.
4. **Same-library replay limit**: Replaying Stim + PyMatching against pinned Stim + PyMatching proves reproducibility and catches dropped noise channels or tampered statistics, not upstream library correctness.
