# Playbook: QEC and Fault Tolerance

Use for rotated surface-code memory experiments, color codes, qLDPC codes, DEM structural audits, or MWPM/BP-OSD/Chromobius/Tesseract decoding.

## Principles to Load

- `principles/bound-finite-error.md`
- `principles/simulator-is-not-hardware.md`
- `principles/verify-independently.md`
- `principles/execution-is-not-acceptance.md`

## Steps

1. Lock code family, memory basis (`x` or `z`), distance, rounds, explicit noise channel definitions, shot count, and RNG seed.
2. For rotated surface-code X/Z memory experiments:
   - Read `domains/qec-memory-experiment.md`.
   - Inspect readiness: `node <abs-path>/scripts/oq.mjs inspect qec-memory`.
   - If `not_prepared`, ask user before running `node <abs-path>/scripts/oq.mjs prepare qec-memory`.
   - Write `request.json` and run `node <abs-path>/scripts/oq.mjs run qec-memory --input request.json --out experiments/<name>`.
   - Independently verify against the external request:
     `node <abs-path>/scripts/oq.mjs verify qec-memory --request request.json --result experiments/<name>`.
3. For DEM audits (`emlint`), color codes (`chromobius`), qLDPC (`ldpc`), or custom Stim/Deltakit/PECOS/TQEC protocols:
   - Inspect capability metadata via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"` and `oq.mjs inspect <id>`, and read `domainCard` if a curated card exists.
   - Audit syndrome consistency (`H e = s mod 2`) and bit-packing order (`01` text vs `b8` bit-packed) independently before reporting logical failure rates.
4. Always report `k / n`, binomial standard error, and Wilson score 95% confidence interval. Never claim zero error rate from `0 / n` shots and never claim a threshold from a single `(distance, p)` point.
5. For multi-distance threshold sweeps, run each `(distance, p)` slice cleanly (using optional subagents with `worker.md` on line 1 when the host supports subagents, or sequentially in a single script) and aggregate compact tables from files.
