# Playbook: Research and Design

Use for theory framing, algorithm comparison, SDK/hardware selection, or feasibility reviews before running heavy computation.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/explain-the-number.md`
- `principles/simulator-is-not-hardware.md`

## Steps

1. Restate the scientific question, target observable, physical system size, and decision/accuracy bar. If premises or conventions are still fuzzy, run `playbooks/grilling-and-planning.md` first before committing to a plan.
2. Search capability catalog read-only:
   `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"` and `oq.mjs inspect <id>`.
   Read `domainCard` when curated and inspect `actions` / `dependencyGroups` before recommending setup.
3. Identify the binding bottleneck (Hilbert space `2^n`, density matrix `4^n`, bond dimension, shot count `O(1/eps^2)`, Trotter error, or native gate depth).
4. Compare 2-3 viable methods or SDKs in a compact tradeoff table covering expressiveness, verification path, platform requirements, and limitations.
5. State what can be proved locally vs what requires hardware or larger classical resources, and record settled conventions in `CONVENTIONS.md` and genuine modeling trade-offs in `decisions/`.
6. Deliver a concrete experimental plan with exact request schema or script outline, a <5s Physics-TDD sanity check, and an independent verification predicate.
