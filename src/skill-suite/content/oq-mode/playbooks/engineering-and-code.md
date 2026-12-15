# Playbook: Software Engineering, Code Design, and Review

Use for general software features, refactoring, tooling, libraries, or scientific codebase engineering where clean seams, fast test feedback, and low entropy matter.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/sanity-first-check.md`
- `principles/verify-independently.md`
- `principles/never-silent-fallback.md`

## Steps

1. **Align intent and vocabulary.** Read existing `GLOSSARY.md` / `CONVENTIONS.md`, ADRs, and git status before editing. Run `playbooks/grilling-and-planning.md` if requirements or seams are ambiguous.
2. **Design deep modules at clean seams.** Prefer small, stable interfaces hiding real complexity behind them; isolate I/O, host adapters, and external dependencies at explicit boundaries so core logic stays testable without mocks of internals.
3. **Drive vertical Red-Green slices (TDD).**
   - Pick one concrete behavior at the real public seam.
   - Write a minimal failing test first and run it to confirm red (never trust a test you have not seen fail on the bug or missing feature).
   - Implement the simplest clean code to turn it green; refactor only while green.
   - Repeat one vertical slice at a time instead of writing unverified batches.
4. **Two-axis diff review before concluding.** Audit the diff from base commit through working tree along two independent axes:
   - **Correctness & Spec**: does every requirement and edge case hold under real execution?
   - **Architecture & Standards**: are module boundaries clean, errors explicit, secrets absent, and repo conventions respected?
   - Report only verified findings backed by concrete file/line evidence or executed repros.
5. **Prevent recurring mistakes structurally.** If the same bug class appeared twice, upgrade the safeguard at the highest level that works (architecture/types -> lint/CI check -> behavior test -> prose rule last).
6. **Scientific code overlay (when code computes scientific results).** Add at least one physics/math invariant check (exact limit, conservation law, or small-system reference) and preserve raw outputs + provenance rather than relying solely on unit mocks.
