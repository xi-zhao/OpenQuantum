# Playbook: Optimization and Quantum Machine Learning

Use for QUBO/Ising formulations, simulated/quantum annealing (Ocean, OpenJij, Kaiwu, QPanda, Qcover), quantum kernels, QSVM, or differentiable QML (PennyLane, TensorCircuit, MindQuantum, DeepQuantum, sQUlearn, Qiskit ML).

## Principles to Load

- `principles/define-claim-first.md`
- `principles/bound-finite-error.md`
- `principles/verify-independently.md`

## Steps

1. Lock the mathematical objective, variable domain (`{0, 1}` QUBO vs `{-1, +1}` Ising), linear constraint penalty weights, dataset split, and evaluation metric.
2. Inspect matching capabilities via `node <abs-path>/scripts/oq.mjs inspect --search "<topic>"` and `oq.mjs inspect <id>`; read `domainCard` when curated.
3. For QUBO/Ising optimization:
   - Verify QUBO-to-Ising energy equivalence up to the exact constant offset.
   - Check constraint satisfaction separately from penalized objective value; weak penalties can yield infeasible lowest-energy states.
   - On small instances (`<= 16` variables), compare heuristic/QAOA/annealing samples against exact classical enumeration.
4. For quantum kernels and QML:
   - Report training and held-out test metrics separately; never present training accuracy as generalization.
   - Verify analytic gradients against central finite differences on a small parameter vector before launching long training loops.
5. Persist datasets, seed, parameters, and `evidence.py` records under `experiments/<name>/`.
