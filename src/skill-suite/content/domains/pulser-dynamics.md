# Domain Card: Neutral-Atom Rydberg Dynamics (`pulser-dynamics`)

- **SDK ID**: `pulser-dynamics` (Python; Pasqal Pulser + QuTiP)
- **Primary mode**: Native SDK scripting under `playbooks/dynamics-and-control.md` or `playbooks/custom-quantum-research.md`

## High-Value Physical Conventions and Pitfalls

1. **Units**: Pulser positions are in micrometers (`um`), durations in nanoseconds (`ns`, typically quantized to device clock multiples such as `4 ns`), Rabi frequency `Omega` and detuning `Delta` in `rad/us`, and interaction strength `C6` in `rad * um^6 / us`. Mixing `MHz` with `rad/us` introduces a `2 * pi` factor error.
2. **Cross-SDK sign differences**: Pulser and QuEra Bloqade differ in detuning/phase sign conventions and default `C6` values (`C6 / (2*pi)` vs `C6`). Always write the explicit Hamiltonian formula (`H = sum Omega/2 sigma_x - Delta n_i + sum_{i<j} C6 / r_{ij}^6 n_i n_j`) before comparing outputs across SDKs.
3. **Atom ordering and bitstrings**: Record the exact register atom ID list and mapping to computational basis bitstrings (`|g> = 0, |r> = 1` vs inverted convention).
4. **Hardware clock quantization vs continuous ideal pulses**: Discretizing waveforms onto device clock grids changes pulse area and phase; compare quantized Pulser sequence output against continuous ODE evolution on small arrays (`<= 6` atoms).
5. **Solver convergence**: QuTiP ODE tolerances (`atol`, `rtol`, `nsteps`) and sampling times can hide stiffness errors; tighten tolerances by 100x on a reference check and verify norm/trace conservation.
