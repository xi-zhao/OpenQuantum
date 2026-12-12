# Playbook: Grilling, Sharpening, and Multi-Session Planning

Use before heavy coding, architecture changes, or scientific experiments whenever goals, assumptions, interfaces, or verification criteria are still fuzzy, or when a large effort spans multiple sessions.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/explain-the-number.md`

## Part A: Sharpen a Vague Prompt (When Needed)

Before grilling details on an underspecified request, state four things clearly:

1. What a top practitioner or specialist in this field would demand that the prompt has not asked for.
2. The rawest primary material to start from (source code, real error log, primary paper, Hamiltonian, or raw dataset) instead of a pre-digested summary.
3. The concrete method, seam, or tool that fits this exact scope.
4. What independent check (other than eyeballing output) will prove the result is right.

Propose a tightened one-paragraph brief before entering the decision tree.

## Part B: Frontier-Round Grilling

Map unresolved choices as a **decision tree**:

1. **Facts are the agent's job, never the user's.** Inspect codebase files, `GLOSSARY.md` / `CONVENTIONS.md`, existing tests, SDK cards (`oq.mjs inspect --search`), or primary docs yourself before asking anything.
2. **Ask the entire frontier in one round.** Ask every decision whose prerequisites are already settled. Number each question (`Q1`, `Q2`, ...) with a recommended default worded so `"yes"` accepts it, then wait before advancing to dependent branches.
3. **Record agreements inline**:
   - Update `GLOSSARY.md` or `CONVENTIONS.md` (from `templates/CONVENTIONS.md`) as soon as a term, interface, unit, or sign settles.
   - Write hard-to-reverse trade-offs to `decisions/0001-<slug>.md` (from `templates/DECISION.md`).
4. **Scientific overlay (apply when the task is scientific)**: explicitly settle target observable, decision threshold / noise floor, physical model boundaries, units/signs, and independent verification anchor (analytical limit, small-system exact reference, or cross-backend replay).

## Part C: Multi-Session Breakdown and Handoff

When an effort exceeds one clean context window:

1. Split the settled plan into vertical, independently verifiable milestones (tracer-bullet slices with explicit dependencies) rather than horizontal half-built layers.
2. At phase boundaries (or when handing off to a new session/colleague), write a compact `HANDOFF.md` (from `templates/HANDOFF.md`) capturing settled facts, dead ends not to repeat, open decisions, and the exact next verification command.
