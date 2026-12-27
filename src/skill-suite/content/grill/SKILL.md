---
name: grill
description: "逐轮拷问工程设计与科研建模的边界、假设与取舍：先自主查证代码与事实，再一轮提出全部前沿问题，并同步沉淀术语表与架构/建模决策。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Grill

Interrogate an underspecified software design, architecture change, or scientific modeling plan until every hidden premise, edge case, convention, and verification criterion is explicit. Do not edit implementation code or launch heavy computation during grilling unless the user explicitly asks to proceed into execution.

## Core Discipline

1. **Facts are the agent's job, never the user's.** Before asking a single question, inspect existing files, tests, git history, `CONTEXT.md` / `GLOSSARY.md` / `CONVENTIONS.md`, existing ADRs, or `node <abs-path-to-oq-mode>/scripts/oq.mjs inspect --search "<topic>"` (when `oq-mode` is installed beside this skill). Never ask the user to recite facts already present in the workspace.
2. **Map unresolved choices as a decision tree.** Separate independent top-level choices (the current frontier) from downstream choices that depend on earlier answers.
3. **Ask the entire frontier in one round.**
   - Present every currently answerable decision in one concise numbered round (`Q1`, `Q2`, ...).
   - Provide a concrete **recommended default** for each question, worded so replying `"yes"` (or `"all defaults"`) accepts your recommendations cleanly.
   - Wait for answers before advancing to dependent branches. If the host offers a structured multi-question UI, use it; otherwise use numbered items in chat.
4. **Scientific & quantum overlay (apply when the task involves modeling, theory, or experiments):**
   - Explicitly settle the **target observable or claim**, **decision bar & noise floor**, **system size / regime**, **units, bit order, and sign conventions**, and **independent verification anchor** (analytical limit, small-system exact reference, cross-backend replay, or formal Lean check).
   - Challenge soft goals ("make it faster", "check if it converges") until they become concrete pass/fail predicates.
5. **Persist settled agreements inline without creating duplicate files:**
   - Respect existing repository conventions first (e.g., update existing `CONTEXT.md` or `docs/architecture/ADR-*.md` if present; otherwise create `GLOSSARY.md` or `CONVENTIONS.md` and `decisions/0001-<slug>.md` using templates from `../oq-mode/templates/` when installed).
   - Record only settled terms/conventions in the glossary and only genuinely hard-to-reverse trade-offs in decision records.
6. **Exit cleanly into execution.** When no material ambiguity remains, deliver a compact signed-off brief containing: locked scope, immutable constraints, settled conventions, explicit open risks, and the first <5s sanity-check / verification command ready to hand to `oq-mode`.
