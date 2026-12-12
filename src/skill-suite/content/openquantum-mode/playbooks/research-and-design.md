# Playbook: Research and Design

Use for theory framing, algorithm comparison, SDK/hardware selection, or feasibility reviews before running heavy computation.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/simulator-is-not-hardware.md`

## Steps

1. Restate the scientific question, target observable, physical system size, and accuracy goal.
2. Search domain references read-only:
   `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"`
   Read only the 1-3 matching cards in `domains/<id>.md`.
3. Identify the binding bottleneck (Hilbert space `2^n`, density matrix `4^n`, bond dimension, shot count `O(1/eps^2)`, Trotter error, or native gate depth).
4. Compare 2-3 viable methods or SDKs in a compact tradeoff table covering expressiveness, verification path, platform requirements, and limitations.
5. State what can be proved locally vs what requires hardware or larger classical resources.
6. Deliver a concrete experimental plan with exact request schema or script outline and an independent verification predicate.
