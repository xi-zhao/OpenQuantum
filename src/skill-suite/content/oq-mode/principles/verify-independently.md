# Verify Independently

Do not trust a solver to certify itself. Self-checks built with the same code path inherit the same bit-order, phase, or noise bugs.

- Prefer a second independent implementation (for example, Qiskit dense unitary check against MQT QCEC), a closed-form analytical limit, or exact diagonalization on a smaller system size.
- Always pass an external original request file to `oq.mjs verify --request <file> --result <dir>`. Never take the request solely from inside the result artifact being checked.
- Check physical invariants independently: Hermiticity, unitarity, trace 1, positive semidefiniteness, variational lower bound, and zero-noise invariance.
