# Shared Conventions, Glossary, and Decisions

Both software systems and research projects fail silently when terminology, interfaces, notation, or assumptions drift across sessions, code, plots, and documents.

- **Maintain a shared glossary lazily and inline.** Respect existing repository glossary/ADR paths first (for example `CONTEXT.md` or `docs/architecture/ADR-*.md` if present); otherwise use `GLOSSARY.md` (general software projects) or `CONVENTIONS.md` (scientific/research projects, from `templates/CONVENTIONS.md`). Write down canonical terms, units, sign conventions, or domain boundaries the moment they settle. Keep it strictly a glossary, not a scratchpad.
- **Challenge drift immediately.** When new code, specs, or phrasing contradict the glossary or conventions, stop and resolve the conflict before proceeding.
- **Record durable decisions sparingly.** Add an entry in the repo's existing ADR directory or `decisions/0001-<slug>.md` (from `templates/DECISION.md`) only when a choice is hard to reverse, surprising without context, and reflects a genuine trade-off.
- **Enforce invariants top-down (inverted pyramid).** Whenever a requirement or recurring mistake class must hold reliably, fix it at the highest tier that can enforce it automatically (`codebase -> static analysis -> prose -> human review`):
  1. **Codebase** — make illegal states, policy violations, secret leaks, or silent fallbacks unrepresentable or fail-closed in runtime code, schemas, and types.
  2. **Static analysis** — enforce cross-file parity, lint rules, release-gate assertions, and automated regression tests so violations fail CI before merge.
  3. **Prose** — document concise, non-redundant guidance in skills, playbooks, and conventions only for judgment calls code and gates cannot decide.
  4. **Human review** — reserve human review for architecture, novel scientific claims, and edge cases not yet encoded in tiers 1–3; when review catches a repeat class of bug, promote the fix upward into tier 1 or 2.
