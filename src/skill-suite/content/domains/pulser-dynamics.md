# Domain Card: Neutral-Atom Rydberg Dynamics (`pulser-dynamics`)

- **SDK ID**: `pulser-dynamics` (Python; Pasqal Pulser + QuTiP)
- **Primary mode**: Native SDK scripting under `playbooks/dynamics-and-control.md` or `playbooks/custom-quantum-research.md`

## High-Value Physical Conventions and Pitfalls

1. **Units**: Pulser positions are in micrometers (`um`), durations in nanoseconds (`ns`, typically quantized to device clock multiples such as `4 ns`), Rabi frequency `Omega` and detuning `Delta` in `rad/us`, and interaction strength `C6` in `rad * um^6 / us`. Mixing `MHz` with `rad/us` introduces a `2 * pi` factor error.
2. **Cross-SDK sign and constant differences**: Both Pulser and QuEra Bloqade use the `-Delta n_i` detuning sign convention, while their drive phase sign convention differs on the `Omega` term, and their default `^87Rb` `C6` constants differ slightly in numeric value (`5420158.53 rad*um^6/us` in Pulser vs `2*pi*862690 ≈ 5420441.13 rad*um^6/us` in Bloqade, ratio `~1.000052`, not a `2*pi` offset). Always write the explicit Hamiltonian formula (`H = sum Omega/2 (cos(phi) sigma_x +/- sin(phi) sigma_y) - Delta n_i + sum_{i<j} C6 / r_{ij}^6 n_i n_j`) and print numeric `C6` in `rad * um^6 / us` before comparing outputs across SDKs.
3. **Atom ordering and bitstrings**: Record the exact register atom ID list and mapping to computational basis bitstrings (`|g> = 0, |r> = 1` vs inverted convention).
4. **Hardware clock quantization vs continuous ideal pulses**: Discretizing waveforms onto device clock grids changes pulse area and phase; compare quantized Pulser sequence output against continuous ODE evolution on small arrays (`<= 6` atoms).
5. **Solver convergence**: QuTiP ODE tolerances (`atol`, `rtol`, `nsteps`) and sampling times can hide stiffness errors; tighten tolerances by 100x on a reference check and verify norm/trace conservation.
