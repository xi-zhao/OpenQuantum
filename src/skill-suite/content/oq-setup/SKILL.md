---
name: oq-setup
description: "检查本机量子与形式化工具链、配置 ~/.openquantum/config.json，安全引导外部 API/量子云/文献服务令牌，并可选初始化科研工作区规范。仅在用户显式调用时激活。"
disable-model-invocation: true
---

# OpenQuantum Setup (`oq-setup`)

Inspect local prerequisites, manage non-secret `~/.openquantum/config.json`, safely guide configuration of external API/service tokens (literature APIs, quantum cloud vendors, proxies), and optionally scaffold research/learning discipline files. Do **not** install heavy Python, Julia, or Lean toolchains during setup unless the user explicitly asks to prepare a specific environment.

## Step 1: Read-Only Local Toolchain, Host & Config Probe

Run a single non-blocking read-only probe via the host shell (assuming `oq-mode` is installed beside this skill):
- `node <abs-path-to-oq-mode>/scripts/oq.mjs doctor`
  Reports platform, Node (>= 24), `uv`, `julia`, `lean`, `lake` availability/versions, effective `~/.openquantum/config.json`, 202-capability catalog, bundled/prepared SDK counts, and Skill Suite installation state across Codex, Claude Code, OpenCode, Antigravity, and Cursor.
- Check presence (set vs unset ONLY — **never print secret values**) of relevant external env vars the user cares about (e.g., `OPENALEX_API_KEY`, `USER_EMAIL`, `SEMANTIC_SCHOLAR_API_KEY`, `IBM_QUANTUM_TOKEN`, `IONQ_API_KEY`, `PASQAL_PROJECT_ID`, `IQM_TOKEN`).
- Check existing workspace convention files (`CONTEXT.md`, `GLOSSARY.md`, `CONVENTIONS.md`, `decisions/`, `experiments/trail.tsv`).

## Step 2: Cross-Host Skill Suite Installation (Optional)

When the user wants to install, refresh, or remove the 6-skill suite across supported coding agents (Codex, Claude Code, OpenCode, Antigravity, Cursor):
- Preview first with `--dry-run`, then run after user confirmation:
  `node <abs-path-to-oq-mode>/scripts/oq.mjs install --host codex|claude|opencode|antigravity|cursor|all`
- Custom directory target: add `--target <dir>`.
- Clean removal (deletes only OpenQuantum skills, leaving third-party skills intact):
  `node <abs-path-to-oq-mode>/scripts/oq.mjs uninstall --host codex|claude|opencode|antigravity|cursor|all`
- The installer refuses symbolic links, prunes retired OpenQuantum skill directories, and preserves third-party skills.

## Step 3: Configure Non-Secret Preferences (`~/.openquantum/config.json`)

Confirm the user's preferences before writing:
- Cache directory (`cacheDir`, default `~/.openquantum/cache`, overridable via `OPENQUANTUM_CACHE_DIR`).
- Explicitly prohibited capabilities or SDK IDs (`prohibited: []`, enforced fail-closed by `oq.mjs`).
- Default compute thread cap (`computeThreads`, positive integer) and timeout (`computeTimeoutMs`, integer in `[1000, 3600000]`).

Write `~/.openquantum/config.json` atomically with **only non-secret fields**:

```json
{
  "schemaVersion": 1,
  "cacheDir": "~/.openquantum/cache",
  "prohibited": [],
  "computeThreads": 2,
  "computeTimeoutMs": 180000
}
```

## Step 4: Safe External Link & API Token Configuration

When the user wants to configure tokens for external links or services (literature APIs for `literature-check`, quantum cloud metadata/hardware APIs, or institutional endpoints):

1. **Strict Zero-Leak Rule**:
   - **NEVER** store API keys, tokens, cookies, or passwords in `~/.openquantum/config.json`, `CONVENTIONS.md`, `decisions/`, `experiments/`, or any git-tracked file.
   - **NEVER** echo, log, or paste raw secret values in chat replies, command outputs, or error reports. Check only presence (`set` / `unset`) and redacted last-4 hints only if the user explicitly checks local storage themselves.
2. **Choose the safest storage mechanism for the user's OS & workflow**:
   - **Option A — Shell environment (`~/.zshrc` / `~/.bashrc` or dedicated `~/.openquantum/env.sh` with `chmod 600`)**: recommended for cross-project keys such as `OPENALEX_API_KEY`, `USER_EMAIL` (polite pool for CrossRef/OpenAlex), or `SEMANTIC_SCHOLAR_API_KEY`.
   - **Option B — OS Keychain / Keyring**:
     - macOS: `security add-generic-password -a "$USER" -s "openquantum:<service>" -w` (prompts interactively without putting the secret in shell history or `argv`).
     - Linux: `secret-tool store --label="OpenQuantum <service>" service openquantum key <ENV_NAME>`.
   - **Option C — Project-local `.env` (strictly gitignored)**:
     - Verify `git check-ignore -q .env` succeeds (or add `.env` to `.gitignore` first with user approval) and set `chmod 600 .env` **before** storing any secret.
   - Prefer having the user enter secrets interactively in their own terminal rather than pasting raw tokens into chat transcripts whenever possible.
3. **Clarify cloud QPU safety gate**: configuring a vendor token does **not** auto-enable real cloud QPU job submission; `oq.mjs` keeps cloud submission disabled in v0, and any real hardware submit/cancel/delete always requires explicit per-action user authorization.

## Step 5: Optional Workspace Scaffolding & Readback Verification

1. Only if the user asks to scaffold discipline files in a project/study folder (and respecting any existing `CONTEXT.md` or ADR structure):
   - Research workspace: `CONVENTIONS.md`, `decisions/`, `experiments/trail.tsv` (from `../oq-mode/templates/`).
   - Learning workspace: `MISSION.md`, `RESOURCES.md`, `CONVENTIONS.md`, `learning-records/`, `lessons/`, `labs/`, `NOTES.md`.
2. **Mandatory readback verification**: run:
   - `node <abs-path-to-oq-mode>/scripts/oq.mjs doctor`
   Confirm exit code `0`, toolchain versions, effective `cacheRoot`, `prohibited` list, `executionDefaults`, catalog count (`202` capabilities), bundled/prepared SDK counts, and host installation status. Report exact versions, non-secret paths, and env-var presence (`set`/`unset` only).
