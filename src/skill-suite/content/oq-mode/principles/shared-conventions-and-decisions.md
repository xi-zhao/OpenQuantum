# Shared Conventions, Glossary, and Decisions

Both software systems and research projects fail silently when terminology, interfaces, notation, or assumptions drift across sessions, code, plots, and documents.

- **Maintain a shared glossary lazily and inline.** Respect existing repository glossary/ADR paths first (for example `CONTEXT.md` or `docs/architecture/ADR-*.md` if present); otherwise use `GLOSSARY.md` (general software projects) or `CONVENTIONS.md` (scientific/research projects, from `templates/CONVENTIONS.md`). Write down canonical terms, units, sign conventions, or domain boundaries the moment they settle. Keep it strictly a glossary, not a scratchpad.
- **Challenge drift immediately.** When new code, specs, or phrasing contradict the glossary or conventions, stop and resolve the conflict before proceeding.
- **Record durable decisions sparingly.** Add an entry in the repo's existing ADR directory or `decisions/0001-<slug>.md` (from `templates/DECISION.md`) only when a choice is hard to reverse, surprising without context, and reflects a genuine trade-off.
- **Encode recurring mistakes in structure.** Once the same mistake class happens twice, fix it at the highest level that works: architecture/types -> automated lint or physics assertion -> regression test -> prose rule last.
