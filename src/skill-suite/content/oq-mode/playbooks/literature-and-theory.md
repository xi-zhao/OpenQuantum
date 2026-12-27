# Playbook: Literature Synthesis and Theory Derivation

Use when surveying scientific papers, verifying equations or theorems, deriving new analytical expressions, or checking whether a theoretical claim actually holds under stated assumptions.

## Principles to Load

- `principles/define-claim-first.md`
- `principles/shared-conventions-and-decisions.md`
- `principles/sanity-first-check.md`
- `principles/verify-independently.md`
- `principles/never-silent-fallback.md`

## Part A: Primary-Source Literature Synthesis

1. **Follow every claim to its primary source.** Prefer original papers, preprints, textbooks, official specs, or codebases over secondary blog summaries. Never fabricate citations, arXiv IDs, theorem numbers, or experimental figures from memory; mark unverified references explicitly as `unverified`.
2. **Harmonize notation into `CONVENTIONS.md`.** When comparing multiple papers, build a side-by-side mapping of differing definitions (sign conventions, factor of 2 or `hbar`, normalization, boundary conditions, error denominators) before comparing numbers or claims.
3. **Extract load-bearing assumptions.** For every key theorem or empirical headline, record:
   - Exact regime and hypotheses required (e.g., locality, Markovianity, weak coupling, asymptotic limit, noise model).
   - What breaks when each assumption is relaxed.
   - Whether claims are proved analytically, shown numerically on small sizes, or measured on hardware.

## Part B: Theory Derivation and Symbolic / Numerical Sanity Verification

Never trust a multi-step symbolic derivation on sight alone.

1. **State assumptions and target identity upfront** in `CONVENTIONS.md` notation.
2. **Check every key intermediate step against independent sanity tests**:
   - **Dimensional and scaling analysis**: check units and scaling with system size `N`, coupling `g`, time `t`, or temperature `T`.
   - **Special cases and limits**: plug in zero coupling, single-particle / 2-level limit, commuting limit, or classical limit to verify recovery of known closed forms.
   - **Symmetry and structural invariants**: Hermiticity, unitarity, trace, positivity, gauge/permutation symmetry, and conservation laws.
   - **Independent computational spot-check**: verify symbolic algebra with a short Python (`sympy` / `numpy`) random-parameter numerical check on small dimensions (`N = 2..6`), recording the exact check script and maximum residual.
3. **Log dead ends and scope boundaries.** Save verified derivations and failed proof attempts cleanly (and log key checks in `experiments/trail.tsv`) so downstream simulation or writing never re-derives broken assumptions.
