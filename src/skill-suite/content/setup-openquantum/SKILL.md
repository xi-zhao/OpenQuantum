---
name: setup-openquantum
description: "检查本机量子计算工具链并初始化 ~/.openquantum/config.json（缓存目录、禁用列表与资源预算）。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# Setup OpenQuantum

Inspect local prerequisites and write or update `~/.openquantum/config.json` with the user's explicit choices. Do not install heavy Python or Julia quantum SDKs during setup unless the user explicitly asks to prepare a specific SDK.

## Steps

1. Run read-only environment probes via the host shell:
   - `node --version` (requires Node >= 24)
   - `uv --version` (required to prepare locked Python SDK environments)
   - `julia --version` (optional, only for Julia quantum SDKs)
   - Check if `~/.openquantum/config.json` already exists and read its current fields.
2. Ask the user to confirm preferences (using the host's structured question tool if available, or numbered options in chat):
   - Cache directory (default `~/.openquantum/cache`, overridable via `OPENQUANTUM_CACHE_DIR`).
   - Any explicitly prohibited capabilities or SDK IDs (`prohibited: []`).
   - Default compute thread cap (`OPENQUANTUM_COMPUTE_THREADS`, optional) and timeout preference.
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
5. Verify readback by running `node <abs-path-to-openquantum-mode>/scripts/oq.mjs inspect --list` if `openquantum-mode` is installed beside this skill, and report exact versions and paths found.
