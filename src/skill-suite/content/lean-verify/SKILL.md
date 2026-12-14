---
name: lean-verify
description: "基于固定 Lean 4.35.0、mathlib 与 physlib（含 QuantumInfo）的形式化证明与公理审计：编写具名定理、检查内核编译并强制执行 #print axioms 排查 sorryAx 与非内核信任边界。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Lean Verify

Formalize mathematical, quantum-information, or physics propositions in **Lean 4** using OpenQuantum's pinned `Lean 4.35.0` + `mathlib` + `physlib` (`QuantumInfo`) template, verify kernel compilation, and audit every delivered theorem's axiom footprint with `#print axioms`.

Resolve bundled Lean template files (`assets/lean/lean-toolchain`, `assets/lean/lakefile.toml`, `assets/lean/lake-manifest.json`, `assets/lean/OpenQuantumProofs.lean`) from this file's absolute path.

## Scope & Honest Boundary

- **Use `lean-verify` for**: formalizing definitions, proving mathematical/quantum-information/Pauli-algebra theorems, checking hidden hypotheses in derivations, and auditing existing `.lean` proofs for `sorry`, `admit`, or extra axioms.
- **Do NOT use `lean-verify` for**: numerical simulations, QGS/QCEC/QEC/density-matrix empirical checks, or hardware benchmarking. Route numerical and deterministic verification to `../oq-mode/SKILL.md` (`scripts/oq.mjs verify`).
- **Truth boundary**: Lean kernel acceptance proves logical derivation from the *written formal definitions and assumptions only*. It does **not** prove that those definitions match physical reality, validate numerical floating-point code, or confer scientific acceptance (`scientificAcceptance` stays `"not_evaluated"`).

## Pinned Environment & Explicit Preparation

The bundled template in `assets/lean/` pins a tested compatible group:
- **Lean / Lake**: `v4.35.0` (`lean-toolchain`)
- **mathlib**: commit `56a005855ea17e0b0958f73ec801ae140b0a1679`
- **physlib** (includes merged PhysLean & Lean-QuantumInfo; excludes `PhyslibAlpha` by default): commit `6fd50cbcfafb503e4b96435e49bedb0e220f09e2`

Rules for environment setup:
1. Check existing local `lean --version` and `lake --version` read-only first. Never mutate global `elan` defaults, editor configs, or unrelated user Lean projects.
2. Preparing `mathlib` / `physlib` cache downloads **several GiB** of precompiled `.olean` artifacts. Always check available disk space and ask explicit user confirmation before initializing a dedicated project directory (for example under `~/.openquantum/cache/lean-verify/` or a user-chosen path) and copying `assets/lean/*` into it.
3. Keep `lean-toolchain`, `lakefile.toml`, and `lake-manifest.json` upgraded as a single compatible group; never mix commits or fetch caches from mismatched commits.
4. Build only the needed import closure explicitly (`lake exe cache get <module>` followed by `lake --no-cache build <module>`); never claim the entire `Mathlib`, `Physlib`, or `QuantumInfo` library was compiled.

## Formal Verification Workflow

1. **Lock exact statement & assumptions first.** Write down the exact mathematical target, domain, units/normalization, finiteness/dimension hypotheses, and boundary conditions. Inspect definitions in the pinned `mathlib` / `physlib` source before writing proofs. If an extra hypothesis is needed to make a theorem true, present the trade-off to the user — never silently weaken the goal so the proof compiles.
2. **Test imports on a minimal lemma first.** Write a small named `theorem` in a workspace `.lean` file to verify notation and imports before scaling.
3. **Compile and keep verbatim diagnostics.** Run pinned `lean` / `lake env lean <file.lean>` on the saved file and keep exact stdout/stderr. A deliberately negated or false statement must fail compilation. Exit code `0` is **not** enough if warnings report `declaration uses 'sorry'`.
4. **Mandatory `#print axioms` audit.** For EVERY delivered theorem `<name>`, append or run `#print axioms <name>` and inspect all transitive axioms:
   - **Flag & fail completion** if `sorryAx`, any custom `axiom`, `Lean.ofReduceBool`, `Lean.trustCompiler`, or unproven assumptions appear.
   - **Report explicitly** even standard Lean classical axioms (`propext`, `Classical.choice`, `Quot.sound`).
   - Never use `sorry`, `admit`, `native_decide` (without explicit trust-boundary disclosure), or ad-hoc axioms and then claim the proof is complete.
5. **Deliver a traceable proof report** containing:
   - Saved `.lean` file path and exact theorem signature(s).
   - Exact command run, Lean version, and pinned `mathlib`/`physlib` commits.
   - Complete `#print axioms` output per theorem.
   - Explicit separation of: `environment status`, `file compilation`, `theorem proof & axiom audit`, and `scientificAcceptance: "not_evaluated"`.
