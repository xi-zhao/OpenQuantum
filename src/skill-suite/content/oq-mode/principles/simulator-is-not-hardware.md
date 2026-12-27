# Simulator Is Not Hardware

Statevector, tensor-network, and toy-noise simulations answer mathematical questions about models, not physical QPU claims.

- Full statevector readback in a simulator does not imply efficient readout on hardware.
- A single-point circuit-level QEC memory run does not establish an error-correction threshold; threshold estimates require scanning across multiple code distances and physical error rates.
- Toy depolarizing noise models omit leakage, crosstalk, drift, and correlated errors unless explicitly modeled.
