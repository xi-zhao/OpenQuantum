# Playbook: Scientific Writing, Figure Provenance, and Peer-Review Rebuttal

Use when drafting or revising research papers, technical reports, method sections, figure captions, benchmark summaries, or point-by-point peer-review responses.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/explain-the-number.md`
- `principles/execution-is-not-acceptance.md`
- `principles/bound-finite-error.md`
- `principles/shared-conventions-and-decisions.md`

## Part A: Traceable Scientific Writing and Figures

1. **One claim, one verifiable anchor.** Every quantitative number, plot, or table entry must map directly to an executed artifact path (e.g., `experiments/<name>/results/` and `experiments/trail.tsv`). Never smooth, round away failures, or copy unverified numbers from earlier drafts.
2. **Enforce `CONVENTIONS.md` across prose, equations, and plots.** Verify every symbol, axis label, unit, and error-bar definition matches the workspace's canonical conventions.
3. **Pair every quantitative statement with bounds and scope.** State sample/shot count, uncertainty/spread, discretization parameters, and the exact regime where the claim holds (and does not hold).
4. **Cut filler and AI-style prose.** Write direct, declarative sentences. State the concrete mechanism, quantitative result, and limitation plainly; avoid inflated adjectives ("groundbreaking", "seamlessly", "proves beyond doubt") and unsupported extrapolation from toy models or small simulations to hardware advantage.
5. **Reproducible figure scripts.** Generate plots via deterministic scripts reading saved raw outputs (never manual numbers pasted into plotting code), saving both figure files and generating commands.

## Part B: Point-by-Point Peer-Review Rebuttal

1. **Classify every referee point honestly**:
   - Valid flaw in derivation, code, statistics, or overclaim -> fix the underlying analysis/text and re-run verification.
   - Missing control, sensitivity check, or ablation -> design and run the targeted experiment first (`playbooks/custom-quantum-research.md` or domain playbook), then report actual outcomes (including negative or nuanced results).
   - Misunderstanding caused by unclear prose -> tighten the manuscript text directly so future readers do not hit the same ambiguity.
2. **Structure each response cleanly**: quote the referee concern concisely -> state the exact action taken -> cite the concrete verification result or manuscript diff (section/figure/equation) -> avoid defensive tone.
