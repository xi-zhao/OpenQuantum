---
name: literature-check
description: "参照 Google citation-checker 四阶段流程审计科研文稿与参考文献：核验引用真实存在性、按需获取全文 PDF/原文、逐条比对正文主张是否被原文蕴含，并输出结构化审计报告。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Literature Check

Audit scientific manuscripts, drafts, reviews, or reference lists for **citation existence** and **claim-to-fulltext entailment**, modeled on Google's 4-stage `citation-checker` protocol. Never fabricate DOIs, arXiv IDs, authors, quotes, or verification verdicts from parametric memory.

## Host Adaptation (Antigravity vs Cross-Host Portable)

1. **Inside Antigravity (when Google's `citation-checker` skill and `ANTIGRAVITY_LS_ADDRESS` are available)**:
   - Delegate directly to Google's `citation-checker` skill (`check_existence.py` -> `paper-finder` -> `check_claims_against_fulltext_pdf.py` -> `citation-check-viewer` `load_audit`), preserving its exact artifact schemas and viewer integration.
2. **Outside Antigravity (Codex, Claude Code, Cursor, terminal, or any host without `ANTIGRAVITY_LS_ADDRESS`)**:
   - Do **not** invoke Antigravity-only internal LS scripts. Execute the identical 4-stage protocol below using standard local Python/Node HTTP clients (`CrossRef`, `OpenAlex`, `arXiv`, `Europe PMC`), PDF/text parsers, and host web search.
   - Use optional `OPENALEX_API_KEY` and `USER_EMAIL` (polite pool) strictly from environment variables or a gitignored `.env` configured via `../oq-setup/SKILL.md`. Never hardcode or print keys.

## Four-Stage Citation Audit Protocol

Create a dedicated output directory (for example `citations-audit/<manuscript-slug>/`) and persist every stage's structured JSON artifacts.

### Stage 1: Extract References & Claims, Verify Existence

1. **Parse the input** (PDF, Markdown, LaTeX, BibTeX, or plain text) into `extraction.json`:
   - Assign stable IDs `ref-1`, `ref-2`, ... to every bibliography entry with extracted `title`, `authors`, `year`, `venue`, `doi`, `arxiv_id`, `url`.
   - Extract every in-text citation claim linked to `reference_ids`, recording verbatim citing sentence(s) and marking each attributed point with:
     - `directly_verifiable` (`true`/`false`): concrete empirical, mathematical, methodological, or historical assertion attributable to the cited work.
     - `unambiguously_attributed` (`true`/`false`): clearly attributed to that specific citation rather than a vague multi-paper umbrella mention.
2. **Verify bibliographic existence** against authoritative metadata APIs (CrossRef `/works`, OpenAlex `/works`, arXiv API) into `verification.json`:
   - `EXACT_MATCH`: title, authors, year, and identifier match authoritative records.
   - `MINOR_INCONSISTENCY`: real work with small metadata drift (e.g., preprint vs published year, minor author/title formatting mismatch).
   - `MAJOR_INCONSISTENCY`: serious mismatch in authors, title, venue, year, or DOI pointing to a different paper.
   - `NOT_FOUND`: no matching record found across APIs.
   - `SKIPPED`: non-paper sources (software repositories, datasets, web pages, blogs, standards).
3. **Targeted web search escalation**: run web search **only** for references still marked `MAJOR_INCONSISTENCY`, `NOT_FOUND`, or `SKIPPED`, and update `verification.json` with verified URLs and mismatch evidence.
4. **Entailment-Check Gate**: inspect `extraction.json`. If **zero** references have at least one claim with both `directly_verifiable: true` and `unambiguously_attributed: true` (for example, a standalone bibliography list), **skip Stage 2 and Stage 3** and proceed directly to Stage 4.

### Stage 2: Retrieve Full Text (Claim-Grounding Filter)

1. By default, download full text **only** for verified papers (`EXACT_MATCH` or `MINOR_INCONSISTENCY`) that have at least one checkable claim from the Stage 1 gate.
2. Query open-access sources strictly using **verified identifiers from Stage 1** (`doi`, `arxiv_id`, `openalex_id`, `pmcid`) — never guessed identifiers from memory:
   - arXiv PDF/TeX (`https://arxiv.org/pdf/<arxiv_id>.pdf`), Europe PMC / PMC OA full text, OpenAlex `best_oa_location`, or direct publisher OA PDF.
   - **Hard stop**: never attempt to bypass paywalls, CAPTCHAs, anti-bot gates, or access controls. If no legal open-access full text is retrievable, record `fulltext_source: null`, `fulltext_status: "unavailable_paywalled_or_missing"`, and move on.
3. Save retrieved files as `ref-N.pdf` / `ref-N.md` and record `fulltext_source` (`arxiv`, `pmc`, `openalex`, `publisher`, `web_search`, or `null`) and `fulltext_url` in `verification.json`.

### Stage 3: Fact-Check Claims Against Full Text

For every reference with checkable claims and retrieved full text, read the relevant full-text sections (never rely solely on the abstract when full text is available) and record verdicts in `fact_check.json`:
- `ENTAILED`: the full text directly supports the exact claim, numbers, scope, and qualifiers.
- `PARTIALLY_SUPPORTED`: core direction matches, but numbers, conditions, caveats, or scope were overstated or altered in the manuscript.
- `CONTRADICTED`: the cited paper states the opposite, reports incompatible numbers, or explicitly rejects the claimed conclusion.
- `UNSUPPORTED_BY_TEXT`: the checked full text does not contain the claimed result or metric.
- `FULLTEXT_UNAVAILABLE`: existence verified, but full text could not be retrieved to check entailment (never conflate with `ENTAILED`!).

Every non-unavailable verdict MUST cite **verbatim evidence quotes** plus page/section/equation/table location from `ref-N`.

### Stage 4: Structured Audit Report

Deliver a concise report (plus paths to `extraction.json`, `verification.json`, and `fact_check.json` if Stage 3 ran) containing:
1. Summary counts: total references, existence breakdown (`EXACT_MATCH` / `MINOR` / `MAJOR` / `NOT_FOUND` / `SKIPPED`), full-text coverage, and claim entailment breakdown.
2. **Critical findings first**: fabricated/mismatched citations (`MAJOR_INCONSISTENCY` / `NOT_FOUND`) and `CONTRADICTED` / `UNSUPPORTED_BY_TEXT` claims with side-by-side citing sentence vs verbatim source evidence.
3. Explicit **Limitations & Unchecked Coverage**: list every `FULLTEXT_UNAVAILABLE` or paywalled citation separately so unverified claims are never mistaken for cleared claims.
