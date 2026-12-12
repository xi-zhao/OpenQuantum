---
name: setup-openquantum
description: "检查本机量子计算工具链、配置 ~/.openquantum/config.json，并可选初始化科研/学习工作区规范（CONVENTIONS.md、decisions/、实验轨迹与防错检查）。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Setup OpenQuantum

Inspect local prerequisites, write or update `~/.openquantum/config.json` with the user's explicit choices, and optionally initialize a local scientific research or learning workspace. Do not install heavy Python or Julia quantum SDKs during setup unless the user explicitly asks to prepare a specific SDK.

## Steps

1. Run read-only environment probes via the host shell:
   - `node --version` (requires Node >= 24)
   - `uv --version` (required to prepare locked Python SDK environments)
   - `julia --version` (optional, only for Julia quantum SDKs)
   - Check if `~/.openquantum/config.json` already exists and read its current fields.
   - Check if the current working directory already contains `CONVENTIONS.md`, `MISSION.md`, `decisions/`, or `experiments/trail.tsv`.
2. Ask the user to confirm preferences (using the host's structured question tool if available, or numbered options in chat):
   - Cache directory (default `~/.openquantum/cache`, overridable via `OPENQUANTUM_CACHE_DIR`).
   - Any explicitly prohibited capabilities or SDK IDs (`prohibited: []`).
   - Default compute thread cap (`computeThreads`, optional) and timeout preference (`computeTimeoutMs`).
   - Whether to scaffold workspace discipline files in the current directory (skip if not inside a project/study folder):
     - Research workspace: `CONVENTIONS.md`, `decisions/`, `experiments/trail.tsv` (from `../openquantum-mode/templates/`).
     - Learning workspace: `MISSION.md`, `RESOURCES.md`, `CONVENTIONS.md`, `learning-records/`, `lessons/`, `labs/`, `NOTES.md`.
3. Write `~/.openquantum/config.json` atomically with only non-secret configuration fields:

```json
{
  "schemaVersion": 1,
  "cacheDir": "~/.openquantum/cache",
  "prohibited": [],
  "computeThreads": 2,
  "computeTimeoutMs": 180000
}
```

4. Never store API keys, tokens, or passwords in `~/.openquantum/config.json` or any workspace file.
5. **Recurring-mistake hardening (optional, when user asks to prevent repeat errors)**: review recent commits, failed runs, or `experiments/trail.tsv`, group mistakes that occurred twice, and encode fixes at the highest level that works (workspace convention/structure -> automated physics assertion -> test -> prose rule last).
6. Verify readback by running `node <abs-path-to-openquantum-mode>/scripts/oq.mjs inspect --list` if `openquantum-mode` is installed beside this skill, and report exact versions, paths, and any scaffolded files.
