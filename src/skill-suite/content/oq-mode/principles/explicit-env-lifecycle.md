# Explicit Environment Lifecycle

Discovery, preparation, and execution are three separate phases.

1. **Inspect (read-only)**: check `oq.mjs inspect <id>` without downloading, installing, or starting services.
2. **Prepare (explicit write/download)**: ask the user before running `oq.mjs prepare <id>`, which installs pinned dependencies into isolated `~/.openquantum/cache/envs/` without mutating the user's project environment.
3. **Execute (compute only)**: run only against already-prepared environments; never trigger `pip install`, `uv sync`, or `Pkg.add` silently inside computation scripts.
