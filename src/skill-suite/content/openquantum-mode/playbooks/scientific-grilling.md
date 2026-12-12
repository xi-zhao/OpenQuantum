# Playbook: Scientific Grilling and Problem Sharpening

Use before writing heavy simulation code whenever physical assumptions, model boundaries, conventions, or verification criteria are still fuzzy.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/check-conventions-first.md`
- `principles/explain-the-number.md`

## Part A: Sharpen a Vague Research Question (When Needed)

Before grilling details on a broad or underspecified prompt, answer four questions explicitly:

1. What would a top specialist in this subfield demand that the prompt has not yet asked for?
2. What is the rawest primary physical object or primary source to start from (Hamiltonian, noise channel, circuit QASM, primary paper, or dataset) instead of a pre-digested summary?
3. Which specific numerical method, SDK, and error bound fits this exact regime?
4. What independent check (other than the agent or user eyeballing the output) will prove the result is physically right?

Then propose a sharpened one-paragraph research brief and proceed to the design tree.

## Part B: Frontier-Round Scientific Grilling

Map unresolved modeling choices as a **decision tree**:

1. **Facts are the agent's job, never the user's.** Look up codebase files, existing `CONVENTIONS.md`, SDK capabilities via `oq.mjs inspect --search`, and primary documentation yourself before asking anything.
2. **Ask the entire frontier in one round.** Include every decision whose prerequisites are already settled. Number each question (`Q1`, `Q2`, ...), give a concrete recommended default worded so `"yes"` accepts it, and wait before advancing to dependent branches.
3. **Cover the load-bearing physical branches**:
   - Target physical observable and decision threshold / noise floor.
   - Exact model definition (Hamiltonian terms, boundary conditions, Hilbert truncation, noise model).
   - Conventions (units, bit ordering, gate phase definitions, error-rate denominator).
   - Independent verification anchor (analytical limit, small-system ED, cross-backend replay, or statistical interval).
4. **Write agreements down immediately**:
   - Update or create `CONVENTIONS.md` (from `templates/CONVENTIONS.md`) inline as each convention settles.
   - Record hard-to-reverse modeling trade-offs in `decisions/0001-<slug>.md` (from `templates/DECISION.md`).
5. **Stop when the frontier is empty.** Restate the settled physical brief, conventions, and verification bar in plain language and ask for confirmation before running heavy computation.
