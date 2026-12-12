# Conventions & Domain Glossary

Keep this file strictly about shared canonical terms, interfaces, notation, units, and sign conventions. Do not put logs, TODOs, or implementation scratchpad notes here.

## Domain Terms (All Projects)

| Term | Canonical Meaning | Not To Be Confused With |
|---|---|---|
| `<term>` | `<exact meaning>` | `<common overloaded meaning>` |

## Scientific & Quantitative Conventions (Add Only When Applicable)

- Units & constants: `<e.g. hbar = 1, or SI / angular rad/us vs linear MHz>`
- Coordinates, signs & boundary conditions: `<e.g. metric signature, open vs periodic boundary>`
- Metric denominators & error bars: `<e.g. per-shot vs per-round error rate, 95% Wilson CI>`

## Quantum-Specific Conventions (Add Only for Quantum Tasks)

- Bit ordering: `<e.g. little-endian (q0 is rightmost bit) vs big-endian>`
- Gate phases: `<e.g. Rz(theta) = exp(-i * theta * Z / 2), CNOT(control, target)>`
