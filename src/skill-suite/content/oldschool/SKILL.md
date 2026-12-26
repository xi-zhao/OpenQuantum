---
name: oldschool
description: "对照同领域早期好论文给文章和图去 AI 味。选范文、改科学表述，按原始数据重绘图表或重建示意图，保留作者的证据与风格。仅用户显式调用时激活。"
disable-model-invocation: true
---

# Oldschool

Edit the requested passage or figure using an actual exemplar. Keep the author's scientific position and the manuscript language unless asked to translate. Explain changes in the user's language. For critique only, suggest changes without editing files.

## Choose the reference before editing

1. Start with the author's chosen paper, project style notes or sample. Otherwise use public topic terms to find a few strong papers first published before 2022. Match field and research type, then audience, venue and the specific job (e.g. explaining a mechanism versus reporting a measurement). Keep private material local unless sharing is authorized.
2. Read the relevant pages. For figures inspect the rendered page at its intended scale. Choose the most useful example for each task. Writing and figures can have different exemplars. Identify the paper, version, page or figure and the technique worth borrowing. Say what would mislead here.
3. With no usable exemplar, ask for a sample or offer an explicitly unreferenced edit. Plain text supports prose work only. Never claim to have inspected an unseen layout. Use structure and editorial decisions, without transplanting distinctive sentences, facts or graphical assets.

## Do the requested work

- For a passage, paper or caption, read [Edit prose](playbooks/prose.md).
- For data plots or diagrams, read [Redraw figures](playbooks/figures.md).
- For both, reconcile terminology, captions, units, panel letters and claim strength against the final rendered figures.

Deliver the revision or figure first, then the reference, key changes and outstanding checks. Stop at the requested scope. If the author asks to reuse the style, update existing project notes or save the relevant parts as `writing-style.md`, `figure-style.md` or `paper.mplstyle`. Include source locators, transferable choices and exceptions. Link to third-party sources. A one-off edit needs no style folder.
