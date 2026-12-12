# Check Conventions First

Most cross-SDK quantum bugs are silent convention mismatches, not syntax errors. Lock every convention in writing before executing.

- **Qubit ordering**: Qiskit and Stim use LSB-first bitstrings; Cirq, PennyLane, and textbook notation often use MSB-first. Never compare bitstrings or matrices across SDKs without an explicit bit-reversal check.
- **Units**: Distinguish Hartree vs eV vs MHz vs rad/us, and ns vs us vs s.
- **Phases and signs**: Record Hamiltonian sign (`exp(-i H t)` vs `exp(+i H t)`), global vs relative phase (critical inside controlled subroutines), and Rydberg `C6` / detuning sign conventions.
- **Basis and sector**: Fix basis order (`00-01-10-11` vs sector basis) and particle-number / Hamming-weight constraints explicitly.
