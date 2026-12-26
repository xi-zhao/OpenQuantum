---
name: scooped
description: "科研查新。判断一个想法是否已有先例，核对等价表述和最接近的原始工作，逐项说明重叠、剩余贡献和信心。核对引用表用 literature-check。仅用户显式调用时激活。"
disable-model-invocation: true
---

# Scooped

Answer “Has anyone done this, perhaps under another name?” Work from a sentence, conversation, equation, code or draft. Reply in the researcher's language. For a bibliography audit use the sibling `../literature-check/SKILL.md` instead. Resolve paths from this file.

## Find the claim that matters

Restate the strongest faithful reading. Extract the problem, insight, mechanism, regime and result yourself. Identify the one to three claims that carry the contribution. Ask only if the answer could change the verdict, such as “first proposed” versus “first demonstrated on a device”.

Set the cutoff to the requested date or today. Distinguish speculation, a concrete proposal, proof, simulation and experimental demonstration. Evidence at one stage can settle that stage alone. Use the first public version containing the relevant result. Separate later revisions. Dates cannot establish who influenced whom.

For a new search read [the search playbook](playbooks/search.md). If asked only to compare supplied works, stay within them and label the scope. The comparison below also works on its own for a reviewer evaluating a specific objection.

## Compare the strongest precedent

For each claim, give the closest work, dated version, link or file, precise passage, what it covers and the smallest remaining difference. Match assumptions and definitions before comparing numbers. Check both directions.

- To reject novelty, show where one source already does it, or derive it from a known result with the substitution and hypotheses explicit. A change of basis may hide the same method.
- To defend a difference, try to remove it. Can the earlier method be applied unchanged? Which scientific obstacle survives? Separate “A estimates drift” and “B updates a decoder” from a demonstration that the two work together without calibration. Look for a feedback or identifiability problem before crediting a new mechanism.

## Give a decision

Lead with the main verdict, high, medium or low confidence, and the decisive reason. Give different claims different verdicts when needed. Use source coverage, independent search paths and unresolved threats to justify confidence. Do not score by counting shared keywords or components.

| Verdict | Evidence needed |
| --- | --- |
| Scooped | A located precedent or direct derivation covers the core claim. |
| Incremental | The mechanism is known and the change is a straightforward transfer or extension. Say what that change buys. |
| Partially Scooped | A specific contribution is covered and a distinct, substantive part remains. Name both. |
| Likely Novel | Strong precedents and a targeted search for the remaining difference leave a substantive gap. Say so plainly. |
| Unresolved | A specific missing source, assumption or comparison could flip the decision. Name the smallest check that would settle it. |

Show the comparisons, search scope and date compactly. Close with the strongest claim the author can still defend and one sentence on research value independent of priority. Leave the decision to pursue it with the researcher.
