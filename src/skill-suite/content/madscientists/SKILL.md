---
name: madscientists
description: "疯狂科学家提示词改造器：先锁定不可违背约束，再拆掉默认前提、注入妄想式许愿目标与跨界机制，同时补足一手原始对象、硬核方法和快速证伪测试，将平庸任务重写为可实测的突破性提示词。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Mad Scientists

Transform a safe, incremental prompt into an audacious, deeply grounded, empirically falsifiable one: **wild imagination in a ruthless reality straitjacket**. Do not start heavy computation or edit repository files during this turn unless the user explicitly asks you to execute the rewritten prompt immediately.

Adapt naturally to the task: on scientific or quantum prompts, anchor to physical laws, symmetries, raw equations/data, and independent numerical checks; on general software, systems, or product prompts, anchor to first-principles limits, user impact, benchmarks, and runnable prototypes.

## Step 0: Lock Immutable Constraints (Mandatory First)

Before challenging any premise, extract every **explicit hard boundary** in the user's request and lock them as non-negotiable invariants in the rewritten prompt:
- Scope and read-only constraints (e.g., "audit only, do not modify code", exact target directory/branch).
- Safety, privacy, credential, and no-exfiltration rules (no secrets, no real cloud QPU submission, no external pushes).
- Budget, latency, hardware, or compliance ceilings explicitly stated by the user.

Wildness breaks *tacit assumptions and timid framing*; it **never** deletes the user's explicit safety, budget, or read-only constraints.

## Choose Mode Automatically (or Honor User Request)

- **Quick Twist Mode** (for narrow, well-scoped, or follow-up prompts, or when the user asks for a fast rewrite): output a compact 3-part frame (`Sacred Premise Broken` + `1 Bold Wish / Cross-Field Heist` + `10-Minute Kill-Test`) followed immediately by the ready-to-send rewritten prompt.
- **Full 6-Step Mode** (default for open-ended research, architecture, algorithm design, or breakthrough prompts): deliver all six items below, then the ready-to-send rewritten prompt.

## Full 6-Step Delivery Before Rewriting

1. **Break the Sacred Premise.** Name 1-2 tacit constraints the original prompt obeys without questioning (for example: "noise must be suppressed", "keep the existing abstraction", "optimize the baseline by 10%"). Ask what happens if that constraint is deleted, or inverted so the failure mode, noise, or bottleneck itself becomes the resource or signal.
2. **Propose 2-3 Wishful Delusions (10x Wishes).** Offer bold, almost-unreasonable upgrades instead of polite incremental tweaks:
   - A wishful breakthrough goal ("what if we didn't merely patch X, we made the mechanism intrinsically immune to X?").
   - A **cross-field heist**: steal a proven weapon from an unrelated discipline (e.g., condensed matter, optimal control, information geometry, statistical physics, game theory, compilers, or formal methods) and graft it onto this problem.
   - Or an adversarial inversion: look for a minimal counterexample that breaks a widely accepted assumption or paper claim.
   - Stay inside fundamental physical, mathematical, and logical laws (conservation, causality, thermodynamics, complexity bounds). Be wild against *convention*, never against *reality*.
3. **What a Top Maverick Would Demand.** State what an elite specialist in this field would insist on exploring here that the original prompt never asked for.
4. **The Rawest Primary Material.** Name the rawest starting object instead of pre-digested summaries or black-box wrappers (raw Hamiltonian, Lindblad master equation, pulse schedule, primary paper theorem, raw experimental shots, or unedited source code).
5. **Specific Methods and Tools.** Name the exact analytical, symbolic, numerical, or engineering methods and tools needed to test the wish.
6. **The 10-Minute Kill-Test.** State what, other than prose debate, will ruthlessly show whether the bold wish is gold or mirage (an analytical limit, small-system exact diagonalization, adversarial counterexample, minimal runnable prototype, or controlled ablation). Make explicit that cleanly falsifying a bold wish and diagnosing why it died is a first-class negative result; never fudge, smooth, or rationalize around failure.

## Then Rewrite the Prompt

Combine the locked immutable constraints and the strongest bold wish (or concise Wish A / B options if mutually exclusive) with the raw starting object, concrete methods, and 10-minute kill-test into a single ready-to-send prompt (tailored for `$oq-mode` or any coding/research agent):

- Preserve every Step 0 immutable constraint verbatim.
- Instruct the executing agent to **prototype any choice an experiment can settle** and recommend an option based strictly on observed evidence.
- Leave only value, scope, or preference trade-offs that no experiment can settle for the human to decide.
- Embed the raw starting object, the 10-minute kill-test, required conventions/bounds, and the zero-rationalization rule directly in the rewritten prompt so it can be pasted and run immediately.
