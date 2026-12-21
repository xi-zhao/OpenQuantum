# OpenQuantum CLI workflow

OpenQuantum CLI workflow lets a user run standalone `oq` commands from the terminal to check local toolchains and catalog integrity, discover quantum capabilities and strict input schemas, run a deterministic local two-qubit ground-state calculation (`qgs`), and execute independent offline verification with explicit scientific-acceptance boundaries.

## Sub-features

- `cli-doctor` reports platform, local toolchains, isolated config/cache paths, catalog counts, and host skill installation status.
- `cli-inspect` searches the capability catalog (`oq inspect --search`) and prints strict input schema and fixture paths (`oq inspect <id> --schema`).
- `cli-run-qgs` executes the pure-JavaScript two-qubit sector VQE ground-state calculation on the shipped protocol fixture and writes checksummed evidence artifacts.
- `cli-verify-qgs` runs independent rational-arithmetic and trace-replay verification offline (`oq verify qgs --offline`) and explicitly reports `scientificAcceptance: "not_evaluated"` for standalone CLI runs.

## How to get to it (user POV)

- Run `oq doctor`, `oq inspect --search <query>`, `oq inspect <id> --schema`, `oq run qgs --input <request.json> --out <dir>`, and `oq verify qgs --request <request.json> --result <dir> --offline` in a terminal (in a repo checkout, invoked via `node bin/oq.mjs` or `"$OQ" cli --run-dir "$RUN_DIR" -- ...`).

## Driving it with oq-verify.mjs

Preconditions:

- `dist/skills-suite/skills/oq-mode/assets/catalog.json` is built (`npm run skill-suite:build`).
- `$RUN_DIR` and `$EVIDENCE_DIR` are set (this feature can run alongside a live workbench instance or standalone after creating `$RUN_DIR`, because `oq-verify.mjs cli` does not require a running web server).

- **Run isolated CLI doctor.** Check toolchains and isolated config paths. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/doctor.json" -- doctor`. Observable result: exit code `0`, `config.configPath` points inside `$RUN_DIR/oq-home/config.json`, `config.cacheSource` is `"env:OPENQUANTUM_CACHE_DIR"`, `catalog.capabilitiesCount >= 200`, and `catalog.experiments` includes `"qgs"`.
- **Search and inspect a capability.** Search for `ground-state` and inspect the schema for `quantum-ground-state`. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/search.json" -- inspect --search ground-state` and `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/inspect-schema.json" -- inspect quantum-ground-state --schema`. Observable result: exit code `0` for both; `search.json` includes `quantum-ground-state` (`experimentId: "qgs"`, `prepare: "not_required"`), and `inspect-schema.json` exposes `experiment.examplePath` ending in `assets/examples/qgs-normal.json` plus `inputSchema`.
- **Run deterministic QGS calculation.** Execute `oq run qgs` using the shipped protocol fixture into a scratch output folder inside `$RUN_DIR`. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/run-qgs.json" -- run qgs --input dist/skills-suite/skills/oq-mode/assets/examples/qgs-normal.json --out "$RUN_DIR/qgs-out"`. Observable result: exit code `0`, `execution: "completed"`, `summary.converged: true`, `summary.absoluteErrorHartree < 1e-12`, `scientificAcceptance: "not_evaluated"`, and `request.json`, `environment.json`, `results/facts.json`, and `evidence/checksums.sha256` are written under `$RUN_DIR/qgs-out`.
- **Run independent offline verification.** Verify the generated artifacts offline and save the verification report in `$EVIDENCE_DIR`. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/verify-qgs.json" -- verify qgs --request dist/skills-suite/skills/oq-mode/assets/examples/qgs-normal.json --result "$RUN_DIR/qgs-out" --offline --verification-out "$EVIDENCE_DIR/oq-cli-workflow/qgs-verification-report.json"`. Observable result: exit code `0`, `verification.status: "all_checked_passed"`, `verification.independentReferenceUsed: true`, `provenance.complete` observation is `not_checked`, and `scientificAcceptance` remains `"not_evaluated"` with `acceptanceNote` explaining that Harness Result Package provenance is not evaluated in standalone CLI mode.

## Gotchas

- `oq` reads `OPENQUANTUM_CONFIG_PATH` and `OPENQUANTUM_CACHE_DIR` (not `OPENQUANTUM_HOME`) to isolate `config.json` and cache state from `~/.openquantum/`. Always invoke `oq` through `"$OQ" cli --run-dir "$RUN_DIR" -- ...` so those environment variables are set automatically.
- `oq inspect` takes a positional `<id>` (`oq inspect quantum-ground-state --schema`); there is no `--detail` flag.
- `oq run qgs` enforces a strict JSON schema (`schemaVersion`, `requestId`, `claim`, `system`, `hamiltonian`, `method`, `acceptanceProfile`) and rejects ad-hoc payloads. Use `dist/skills-suite/skills/oq-mode/assets/examples/qgs-normal.json` or construct inputs matching `oq inspect quantum-ground-state --schema`.
- Never report `oq verify qgs` passing as `scientificAcceptance: "passed"`. Standalone CLI verification emits independent observations only (`all_checked_passed`) while `scientificAcceptance` stays `not_evaluated`.
