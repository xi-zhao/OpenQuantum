# Runnable Quantum Micro-Lab Structure

Use this layout under `labs/` so every hands-on concept pairs concise explanation with a tight automated physics feedback loop.

```text
labs/
└── XX.YY-<lab-slug>/
    ├── explainer/
    │   └── README.md        # Plain concept + additive diagram + link to CONVENTIONS.md & primary source
    ├── problem/
    │   ├── README.md        # Single concrete task + physical prediction prompt
    │   ├── lab.py           # Learner workspace with clear TODO markers (or request.json for oq.mjs)
    │   └── check.py         # Fast (<5s) deterministic physics assertions (red until solved)
    └── solution/
        ├── README.md        # Why the solution works & what physical trap it reveals
        └── lab.py           # Verified reference passing check.py
```

## Design Rules

- One lab tests one physical mechanism or trap (for example: global phase becoming relative phase under control, optimizer stopping before convergence, or shot variance hiding a small signal).
- `problem/check.py` must be red on the starter `problem/lab.py` and green on `solution/lab.py`.
- Assertions verify physical invariants and exact/independent references, never hardcoded string matching.
- Link every lab back to `CONVENTIONS.md` and at least one primary source in `RESOURCES.md`.
