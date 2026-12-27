# Playbook: Hardware Inspection and Cloud Job Preparation

Use for checking target QPU native gate sets, coupling topologies, noise models, local transpilation, or preparing structured job payloads.

## Principles to Load

- `principles/secrets-and-qpu-gate.md`
- `principles/simulator-is-not-hardware.md`
- `principles/never-silent-fallback.md`

## Steps

1. Confirm whether the user wants offline preparation/local noise modeling or real cloud hardware interaction.
2. **Hard boundary for v0**: OpenQuantum Skill Suite v0 disables direct cloud QPU job submission, cancellation, and deletion (`oq.mjs run cloud` fails closed with exit code `4`).
3. Perform all safe local preparation work:
   - Search and read the relevant backend card (`iqm`, `ionq`, `aqt`, `alicebob`, `oqc-cloud`, `pasqal`, `fieldqkit`, `superstaq`, `qctrl`, `quantuminspire`, `qdmi`) via `oq.mjs inspect --search`.
   - Transpile and validate against the target native gate set and coupling map locally.
   - Run local ideal and static/hardware-inspired noise simulations and compare resource counts (2Q gates, depth, expected error budget).
   - Generate a reviewable job payload manifest (`device`, `shots`, `circuitSha256`, `estimatedCost`) under `experiments/<name>/`.
4. Never ask for API keys or tokens in chat, never read secret files into chat, and clearly mark local simulations as non-hardware results.
