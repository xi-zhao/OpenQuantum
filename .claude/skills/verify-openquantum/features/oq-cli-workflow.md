# OpenQuantum CLI workflow

OpenQuantum CLI workflow lets a user run standalone `oq` commands from the terminal to check local toolchains and catalog integrity, discover quantum capabilities and strict input schemas, run a deterministic local two-qubit ground-state calculation (`qgs`), and execute independent offline verification with explicit scientific-acceptance boundaries.

## Sub-features

- `cli-doctor` reports platform, local toolchains, isolated config/cache paths, catalog counts, and host skill installation status.
- `cli-inspect` searches the capability catalog (`oq inspect --search`) and prints strict input schema and fixture paths (`oq inspect <id> --schema`).
- `cli-run-qgs` executes the pure-JavaScript two-qubit sector VQE ground-state calculation on the shipped protocol fixture and writes checksummed evidence artifacts (`request.json`, `environment.json`, `results/facts.json`, `evidence/checksums.sha256`, `summary.json`).
- `cli-verify-qgs` runs independent rational-arithmetic and trace-replay verification offline (`oq verify qgs --offline`) and explicitly reports `scientificAcceptance: "not_evaluated"` for standalone CLI runs.

## How to get to it (user POV)

- Run `oq doctor`, `oq inspect --search <query>`, `oq inspect <id> --schema`, `oq run qgs --input <request.json> --out <dir>`, and `oq verify qgs --request <request.json> --result <dir> --offline` in a terminal (in a repo checkout, invoked via `node bin/oq.mjs` or `"$OQ" cli --run-dir "$RUN_DIR" -- ...`).

## Driving it with oq-verify.mjs

Preconditions:

- `dist/skills-suite/skills/oq-mode/assets/catalog.json` is built (`npm run skill-suite:build`).
- `$RUN_DIR` and `$EVIDENCE_DIR` are set (this feature can run alongside a live workbench instance or standalone after creating `$RUN_DIR`, because `oq-verify.mjs cli` does not require a running web server).

- **Run isolated CLI doctor.** Check toolchains and isolated config paths. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/doctor.json" -- doctor`. Observable result: receipt `exitCode === 0`, and parsed `JSON.parse(stdout)` reports `config.configPath` inside canonicalized `$RUN_DIR/oq-home/config.json`, `config.cacheSource === "env:OPENQUANTUM_CACHE_DIR"`, `catalog.capabilitiesCount >= 200`, and `catalog.experiments` including `"qgs"`.
- **Search and inspect a capability.** Search for `ground-state` and inspect the schema for `quantum-ground-state`. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/search.json" -- inspect --search ground-state` and `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/inspect-schema.json" -- inspect quantum-ground-state --schema`. Observable result: both exit `0`; `search.json` parsed `stdout` includes `matches[]` entry `quantum-ground-state` with `experimentId: "qgs"` and `actions.prepare: "not_required"`; `inspect-schema.json` parsed `stdout` exposes `experiment.examplePath` ending in `assets/examples/qgs-normal.json` and `experiment.inputSchema`.
- **Run deterministic QGS calculation.** Execute `oq run qgs` using the shipped protocol fixture into a fresh scratch output folder inside `$RUN_DIR`. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/run-qgs.json" -- run qgs --input dist/skills-suite/skills/oq-mode/assets/examples/qgs-normal.json --out "$RUN_DIR/qgs-out"`. Observable result: exit `0`, parsed `stdout` reports `execution: "completed"`, `summary.converged: true`, `summary.absoluteErrorHartree < 1e-12`, and `scientificAcceptance: "not_evaluated"`; all 5 files (`request.json`, `environment.json`, `results/facts.json`, `evidence/checksums.sha256`, `summary.json`) exist under `$RUN_DIR/qgs-out`.
- **Run independent offline verification.** Verify the generated artifacts offline and save the raw verification report in `$EVIDENCE_DIR`. Run `"$OQ" cli --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/oq-cli-workflow/verify-qgs.json" -- verify qgs --request dist/skills-suite/skills/oq-mode/assets/examples/qgs-normal.json --result "$RUN_DIR/qgs-out" --offline --verification-out "$EVIDENCE_DIR/oq-cli-workflow/qgs-verification-report.json"`. Observable result: exit `0`, parsed `stdout` (and raw `qgs-verification-report.json`) report `verification.status: "all_checked_passed"`, `verification.independentReferenceUsed: true`, `directory.integrity` observation `pass`, `provenance.complete` observation `not_checked`, and `scientificAcceptance: "not_evaluated"` with `acceptanceNote` explaining that Harness Result Package provenance is not evaluated in standalone CLI mode.

## Gotchas

- `oq-verify.mjs cli --out <file>` writes a receipt envelope `{ command, openquantumHome, exitCode, stdout, stderr }` where the CLI's JSON payload is a string in `.stdout`, whereas `oq verify --verification-out <file>` writes raw JSON directly. On macOS, `/tmp/...` is canonicalized to `/private/tmp/...`, so `config.configPath` starts with `/private/tmp/...`.
- `oq` isolates `config.json` and cache state via `OPENQUANTUM_CONFIG_PATH` and `OPENQUANTUM_CACHE_DIR` (not `OPENQUANTUM_HOME`), and `oq doctor` scans host skill folders under `HOME`. Always invoke `oq` through `"$OQ" cli --run-dir "$RUN_DIR" -- ...` so `HOME`, `OPENQUANTUM_CONFIG_PATH`, and `OPENQUANTUM_CACHE_DIR` are all isolated inside `$RUN_DIR/oq-home`.
- `oq run --out` fails closed (`exitCode: 1`) if prior run artifacts (`results/facts.json`, `evidence/observations.json`, or `summary.json`) already exist inside `--out`, and `oq verify --verification-out` fails closed (`exitCode: 1`) if the target path already exists; use a fresh output path for every run.
- `oq inspect` takes a positional `<id>` (`oq inspect quantum-ground-state --schema`); there is no `--detail` flag.
- `oq run qgs` enforces a strict JSON schema (`schemaVersion`, `requestId`, `claim`, `system`, `hamiltonian`, `method`, `acceptanceProfile`) and rejects ad-hoc payloads. Use `dist/skills-suite/skills/oq-mode/assets/examples/qgs-normal.json` or construct inputs matching `oq inspect quantum-ground-state --schema`.
- Exit codes carry semantic meaning: `0` passed, `1` runtime/CLI error, `2` verification failures (`has_failures`), `3` incomplete/warning or missing independent reference (for example `oq verify qcec --offline` or `oq verify qec-memory --offline`, unlike pure-JS `qgs`), and `4` policy/config error.
- Never report `oq verify qgs` passing as `scientificAcceptance: "passed"`. Standalone CLI verification emits independent observations only (`all_checked_passed`) while `scientificAcceptance` stays `not_evaluated`.
