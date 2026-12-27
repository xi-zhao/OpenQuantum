# Check Conventions First

Most cross-SDK quantum bugs are silent convention mismatches, not syntax errors. Lock every convention in writing before executing.

- **Qubit ordering and bit formats**: Distinguish integer bit weight, printed display order, and packed binary layout. Qiskit prints computational-basis bitstrings with qubit 0 rightmost (`q_{n-1}...q_0`), whereas Cirq, PennyLane, and textbook tensor notation commonly put qubit 0 leftmost (`q_0...q_{n-1}`). Stim's `01` text format prints detector/measurement index 0 leftmost (`d_0 d_1 ...`), while its `b8` binary format packs bit 0 into the LSB of byte 0. Never compare bitstrings, statevectors, or matrices across SDKs without an explicit single-qubit basis-state check (`|10...0>` vs `|0...01>`).
- **Units**: Distinguish Hartree vs eV vs MHz vs rad/us, and ns vs us vs s.
- **Phases and signs**: Record Hamiltonian sign (`exp(-i H t)` vs `exp(+i H t)`), global vs relative phase (critical inside controlled subroutines), and neutral-atom drive phase sign + numeric `C6` value (`rad * um^6 / us`).
- **Basis and sector**: Fix basis order (`00-01-10-11` vs sector basis) and particle-number / Hamming-weight constraints explicitly.
