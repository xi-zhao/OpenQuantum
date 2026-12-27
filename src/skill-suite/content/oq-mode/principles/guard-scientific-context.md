# Guard the Scientific Context Window

Large quantum outputs degrade model reasoning if dumped directly into chat.

- Persist statevectors, density matrices, Stim circuits, DEMs, shot bitarrays, and parameter-sweep tables under `experiments/<name>/`.
- Keep stdout and chat replies to compact metrics, error bounds, verification statuses, SHA-256 digests, and exact file paths.
- For multi-point sweeps or multi-backend cross-checks, delegate to subagents with line 1 `Read <abs-path>/worker.md before anything else.` and pass file paths instead of inlining bulk data.
