# Never Silent Fallback

When a requirement cannot be met, stop and report the exact failure instead of quietly switching methods or weakening parameters.

- Missing prepared SDK environment: stop and ask before running `oq.mjs prepare <id>`. Do not substitute a different package silently.
- Unsupported regime (measurements in unitary QCEC, non-Hermitian matrix in Hermitian solver, unsupported platform): fail closed and state what is out of scope.
- Probabilistic or `no_information` equivalence results: preserve the `warn` / inconclusive state instead of promoting it to pass.
