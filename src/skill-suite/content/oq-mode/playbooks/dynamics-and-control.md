# Playbook: Dynamics, Pulses, Neutral Atoms, and Photonics

Use for Rydberg atom arrays (Pulser, Bloqade, PairInteraction), superconducting pulse control (Qblox, LabOne Q, QUA, Qililab, FatQat, QMClaw), open quantum systems (Dynamiqs, OQuPy, TJM), or photonic/CV circuits (Perceval, Lightworks, MrMustard, Piquasso).

## Principles to Load

- `principles/check-conventions-first.md`
- `principles/bound-finite-error.md`
- `principles/simulator-is-not-hardware.md`

## Steps

1. Lock every physical unit and convention before coding:
   - Time (`ns` vs `us`), frequency/Rabi (`rad/us` vs `MHz`), distance (`um`), interaction `C6` sign and value, detuning sign, atom/mode ordering, and Fock cutoff.
2. Search and open the exact SDK pitfall card (for example `domains/pulser-dynamics.md`) via `oq.mjs inspect --search`.
3. Distinguish clearly between:
   - Offline waveform / instrument scheduling (Qblox, LabOne Q, QUA, Qililab) — checks signal buffers, NOT quantum dynamics.
   - Closed or open quantum state evolution (Pulser, Bloqade, Dynamiqs, OQuPy, QuTiP).
   - Lossless Fock/Gaussian photonics (Perceval, Lightworks, MrMustard).
4. Verify numerical stability:
   - Check trace/norm preservation (`Tr(rho) = 1`, positivity, unitarity) across time steps.
   - Tighten ODE tolerance, Trotter step, memory cutoff, or Fock truncation and confirm observable stability.
   - For small systems (`<= 6` atoms/modes), verify one reference point against an independent dense matrix or Lindblad solver.
5. Save full trajectories and probability arrays to `experiments/<name>/` and report compact observables, units, convergence deltas, and paths.
