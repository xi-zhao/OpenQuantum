# Shared Conventions and Scientific Decisions

Quantum projects fail silently when notation, units, or approximations drift between conversation, code, plots, and papers.

- **Maintain `CONVENTIONS.md` lazily and inline.** The moment a workspace settles a physical symbol, unit system (`hbar = 1` vs SI, `MHz` vs `rad/us`), qubit ordering (LSB vs MSB), gate phase (`Rz(theta) = exp(-i theta Z / 2)`), or error denominator (per-round vs per-shot), write it into `CONVENTIONS.md` immediately. Keep it strictly a glossary of conventions, not a scratchpad.
- **Challenge drift immediately.** If new code or user phrasing contradicts `CONVENTIONS.md`, stop and surface the conflict before computing.
- **Record modeling trade-offs sparingly in `decisions/`.** Create `decisions/0001-<slug>.md` only when a scientific choice is hard to reverse, surprising without context, and reflects a genuine modeling trade-off.
- **Encode recurring mistakes in structure.** When the same convention or numerical bug happens twice, prevent it at the highest level that works: structure/assertion -> automated check -> test -> prose rule last.
