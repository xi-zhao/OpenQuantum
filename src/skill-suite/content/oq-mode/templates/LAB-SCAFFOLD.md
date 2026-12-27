# Runnable Micro-Lab Structure

Use this layout under `labs/` so every hands-on concept (software engineering, math/theory, or quantum physics) pairs concise explanation with a tight automated feedback loop.

```text
labs/
└── XX.YY-<lab-slug>/
    ├── explainer/
    │   └── README.md        # Plain concept + additive diagram + link to CONVENTIONS.md & primary source
    ├── problem/
    │   ├── README.md        # Single concrete task + prediction prompt before running
    │   ├── lab.<ext>        # Learner workspace with clear TODO markers (e.g. lab.py, lab.mjs, or request.json)
    │   └── check.<ext>      # Fast (<5s) deterministic behavior or physics assertions (red until solved)
    └── solution/
        ├── README.md        # Why the solution works & what common trap it reveals
        └── lab.<ext>        # Verified reference passing check.<ext>
```

## Design Rules

- One lab tests one concrete mechanism or trap (e.g., interface boundary bug, numerical discretization drift, global phase under control, or low-budget non-convergence).
- `problem/check.<ext>` must be red on the starter `problem/lab.<ext>` and green on `solution/lab.<ext>`.
- Assertions verify real behavior, mathematical invariants, or independent references rather than brittle string matching.
- Link every lab back to `GLOSSARY.md` / `CONVENTIONS.md` and at least one primary source in `RESOURCES.md`.
