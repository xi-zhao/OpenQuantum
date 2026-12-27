---
name: verify-openquantum
description: "Drive OpenQuantum end to end (Web/Desktop Workbench browser UI via headless Chrome CDP, bounded /openquantum/api/* endpoints, and the standalone oq CLI) from an empty disposable data directory, capture durable proof artifacts, and clean up only started processes. Reach for this skill whenever verifying OpenQuantum user-facing features, settings, model setup, capabilities, chat turns, or CLI workflows before committing or shipping."
---

# Verify OpenQuantum

This skill drives a real, isolated OpenQuantum instance from an empty data directory using the self-contained helper script [oq-verify.mjs](scripts/oq-verify.mjs) (Node 24 built-ins + headless Chrome DevTools Protocol, zero extra npm packages). Read [features/README.md](features/README.md) first to pick the exact user journey you are verifying.

## Surfaces covered (and boundaries)

- **Primary surface (default `--mode desktop-web`):** OpenQuantum's shipped Desktop Workbench composition (`MinimalSettings`, empty first-run model catalog with untouched example gateways pruned, on-demand `openquantum` Agent Preset, `/openquantum/settings` iframe "OpenQuantum CLI 设置", Research Modes dock, and bounded `/openquantum/api/*` endpoints) served on an isolated local DeepSeek Harness Web Host and driven through headless Chrome.
- **Raw Web dev surface (`--mode web`):** `node scripts/run-harness.mjs` unmodified (same path as `npm run dev`), exposing the upstream Settings modal, inline 4-tab `量子组件`, `消息渠道` (`CC Connect`), and static `openquantum-public`/`openquantum-private` routes.
- **Standalone CLI surface (`oq-verify.mjs cli`):** `node bin/oq.mjs` backed by `dist/skills-suite/skills/oq-mode`, isolated from `~/.openquantum/` via `OPENQUANTUM_CONFIG_PATH` and `OPENQUANTUM_CACHE_DIR`.
- **Unverified stand-in boundaries (not covered by this skill):** Native Electron window chrome, macOS/Windows tray menu, OS keychain/desktop installer packaging (`npm run desktop`, `scripts/smoke-installed-desktop.mjs`), the Codex MCP plugin host (`runtime/chatgpt/main.mjs`, `npm run codex:probe`), the static marketing homepage (`site/`, `npm run homepage:build`), and real remote quantum cloud hardware submissions. Any proof run here must state that Electron native shell and cloud hardware were not checked.

## Launch

Ensure dependencies and the skill suite are built once in the repo checkout (`npm ci` and `npm run skill-suite:build`; if `node` in PATH is older than Node 24, prepend the Node 24 binary directory). `launch --mode desktop-web` automatically builds `dist/desktop` and `dist/skills-suite` if missing, prepares a fresh disposable `DSH_HOME`, prunes untouched example model routes, switches the isolated `openquantum` preset to on-demand capability loading, and forces Harness's shipped in-browser directory picker (`SSH_TTY=oq-verify-browse`) so workspace selection never pops an OS Finder modal.

Choose a disposable run directory `$RUN_DIR` and a **separate** durable evidence directory `$EVIDENCE_DIR` outside `$RUN_DIR`:

```bash
OQ=".claude/skills/verify-openquantum/scripts/oq-verify.mjs"
RUN_ID="run-$(date +%Y%m%d-%H%M%S)-$$"
RUN_DIR="/tmp/oq-verify-${RUN_ID}"
EVIDENCE_DIR="/tmp/oq-verify-evidence-${RUN_ID}"
mkdir -p "$EVIDENCE_DIR"

# Default on-demand Desktop-Web workbench + local mock OpenAI-compatible LLM server
"$OQ" launch --run-dir "$RUN_DIR" --with-mock-llm
```

To verify the raw `npm run dev` Web composition instead, pass `--mode web`:

```bash
"$OQ" launch --run-dir "$RUN_DIR" --mode web --with-mock-llm
```

Readiness criteria enforced by `launch` before returning exit code `0`:

1. Optional local mock LLM answers `GET /health` with HTTP `200` (only when `--with-mock-llm` is passed).
2. Harness prints `dsh web: http://127.0.0.1:<port>/?token=...` (the token is redacted in `$RUN_DIR/logs/harness.log` and never printed to stdout).
3. Launch URL exchanges for an `HttpOnly; SameSite=Strict` `dsh-auth-*` cookie via HTTP `303`.
4. `POST /openquantum/api/runtime-readiness` returns HTTP `200`.
5. Headless Chrome connects over CDP, completes the auth redirect so `location.search === ""`, and mounts the OpenQuantum composer/settings shell.

Isolation notes:

- Two runs can execute side by side: each run allocates free loopback ports for Harness, Chrome CDP, and the optional mock LLM, owns isolated `$RUN_DIR/dsh`, `$RUN_DIR/oq-home`, `$RUN_DIR/workspace`, and `$RUN_DIR/chrome-profile`, starts headless Chrome with `--lang=zh-CN` for a deterministic Chinese baseline across OS locales, prunes untouched example model routes in `--mode desktop-web` independently of any local `<repo>/.env`, and strips inherited `OPENQUANTUM_UPDATE_CHECK` so release-updates checks see default update-service behavior.
- On macOS, `/tmp` is a symlink to `/private/tmp`, and `prepareOpenQuantumHarnessHome` refuses symlink ancestors via `assertNoLinks`. `oq-verify.mjs` canonicalizes `--run-dir` automatically via `realpathSync`, so `--run-dir /tmp/...` works safely on both macOS and Linux.
- Never drive an OpenQuantum instance started outside this verification run. Always run **Cleanup** after both passing and failing runs so no processes or ports are stranded.

## Doctor

Run this single read-only check right after `launch` and before trusting any failure:

```bash
"$OQ" doctor --run-dir "$RUN_DIR"
```

`doctor` exits `0` with `"ok": true` only when every check passes:

- `harnessAlive`: recorded Harness PID is alive.
- `chromeAlive`: recorded Chrome PID is alive.
- `mockLlmHealthy`: `true` (when `--with-mock-llm` was enabled) or `"not_configured"`.
- `unauthRejected`: unauthenticated `GET /` returns HTTP `401`.
- `indexHealthy`: cookie-authenticated `GET /` returns HTTP `200` containing `"OpenQuantum"`.
- `readinessApiHealthy`: `POST /openquantum/api/runtime-readiness` returns HTTP `200` with a `checks` array.
- `browserReady`: CDP page is on the expected origin with `search === ""` and the workbench UI mounted.
- `cliSuiteBuilt`: `dist/skills-suite/release.json` matches `package.json` version, `dist/skills-suite/skills/oq-mode/assets/catalog.json` exists, and every shipped top-level skill `SKILL.md` is built.

Also check `gitHead === currentHead` in `doctor`'s JSON output so you never verify a stale build after editing source files.

## Drive

Follow the feature recipes in [features/README.md](features/README.md). Each recipe uses literal `oq-verify.mjs` calls with stable handles observed from the live app:

- **Browser actions (`$OQ browser <action> --run-dir "$RUN_DIR"`):**
  - `click`, `fill`, `select`, `wait` accept `--role <role> --name "<accessible name>"`, `--selector "<css>"`, or `--text "<substring>"`, plus optional `--within "<css>"` (scope search inside a container such as `[role="dialog"]`), `--frame "iframe.oq-plugin-settings"` (act inside the embedded OpenQuantum CLI Settings iframe), and `--timeout-ms <ms>`. Elements inside `[inert]` subtrees are automatically ignored.
  - `wait --absent` waits until a dialog, spinner, or element disappears.
  - `press --key <Escape|Enter|Tab|PageDown|PageUp|ArrowDown|ArrowUp>` dispatches real CDP keyboard events.
  - `reload` reloads the page and waits until the workbench shell re-mounts.
  - `snapshot --out <file.json>` captures `lang`, `oqLocale`, `darkTheme`, visible dialogs, headings, nav buttons/tabs, buttons (including `pressed` and `mode`), inputs/textareas (including textarea `value` and `readOnly`), statuses, and alerts (supports `--frame`).
  - `screenshot --out <file.png>` captures a PNG screenshot (`--full-page` optional).
  - `eval --expr '<js>'` reads DOM facts for assertions (never use `eval` to mutate app state instead of user clicks/typing).
- **Authenticated readback API (`$OQ api --run-dir "$RUN_DIR"`):**
  - Sends same-origin, cookie-authenticated requests to `/openquantum/api/default-model`, `/openquantum/api/runtime-readiness`, `/openquantum/api/oq-doctor`, `/openquantum/api/preparation`, `/openquantum/api/updates`, `/openquantum/api/capabilities`, or `/openquantum/api/channels`, saving responses wrapped as `{ status, ok, method, path, body }`.
  - Keep `/openquantum/api/capabilities` and `/openquantum/api/channels` read-only (`{"action":"snapshot"}`) against a live repo checkout; mutating actions on those endpoints write tracked or local config files in the repository.
- **Isolated `oq` CLI (`$OQ cli --run-dir "$RUN_DIR" [--out <file.json>] -- <args...>`):**
  - Runs `node bin/oq.mjs <args...>` with `HOME`, `USERPROFILE`, `OPENQUANTUM_HOME`, `OPENQUANTUM_CONFIG_PATH`, and `OPENQUANTUM_CACHE_DIR` isolated inside `$RUN_DIR/oq-home` (and clears any inherited `OPENQUANTUM_SKILL_SUITE_ROOT` so the current repo's `dist/skills-suite` is always tested), saving `--out` wrapped as `{ command, openquantumHome, exitCode, stdout, stderr }`.

Observed stable handles across the live app:

- Settings trigger (`desktop-web`): `.oq-settings-trigger` (`--role button --name "设置"` / `"Settings"`).
- Settings dialog (`desktop-web`): `.oq-settings[role="dialog"]`; nav buttons `.oq-settings-nav button[data-section="general" | "models" | "openquantum-capabilities"]`.
- Settings dialog (`web` mode): `[role="dialog"]`; nav buttons scoped with `--within '[role="dialog"]'` (`通用设置`, `模型`, `量子组件`, `消息渠道`, `版本更新`, `Agent 预设`).
- Release updates: sidebar trigger `.oq-update-trigger`, compact notice `aside.oq-update-notice` (close button `.oq-update-close`), and in `--mode web` Settings panel `.oq-updates` (with automatic-check checkbox).
- Models editor: `button[data-preset="deepseek" | "openai" | "anthropic" | "google" | "openrouter" | "ollama" | "custom"]`, `select.oq-m-more-select`, `.oq-models-editor`, inputs by ARIA label (`提供方标识`, `API 地址`, `API 密钥`, `手动添加模型 ID`), `.oq-model-check-item[data-model-id="<id>"]`, `.oq-m-default-check input[type="checkbox"]`, `.oq-models-row[data-provider="<id>"]`, and default model `<select>` (`--role combobox --name "默认模型"`).
- OpenQuantum CLI Settings iframe (`desktop-web`): `--frame "iframe.oq-plugin-settings"`, ready when `#content[aria-busy="false"]` (plus `.oq-toolchain-dot[data-state="checking"]` absent for Overview), tabs `button[data-tab="runtime" | "skills" | "mcp"]`, search `#search`, rows `.catalog-list[data-tab="skills" | "mcp"] .catalog-item`.
- Workspace & chat: `--role button --name "选择工作区"`, in-browser directory picker dialog (`编辑路径`, `[role="dialog"] input:not([type="checkbox"])`, `打开`), Research Modes dock `.oq-mode-dock` and 9 cards `.oq-mode-card[data-mode="oq-mode" | "grill" | "madscientists" | "lean-verify" | "literature-check" | "scooped" | "oldschool" | "reviewer2" | "oq-setup"]`, composer `[data-composer-seat] textarea`, send button `--role button --name "发送消息"`.

## Evidence

Save every proof artifact under `$EVIDENCE_DIR/<feature-id>/` (**outside** `$RUN_DIR`) so cleanup never deletes it.

Proof standards:

1. **Real user path only:** Drive clicks, typing, selects, keyboard keys, or real `oq` CLI invocations. Never mutate internal stores, YAML files, or test-only endpoints to fabricate a pass.
2. **Action and resulting state:** Capture before/after snapshots or screenshots, not only a final screen. Every UI proof must include both a JSON ARIA/DOM snapshot (`browser snapshot --out ...`) and a PNG screenshot (`browser screenshot --out ...`) with the OpenQuantum identity or dialog visible.
3. **Second-view persistence verification:** Every stateful mutation (saving a provider, switching default model, changing locale) must be confirmed from a second view such as `browser reload` plus reopening the dialog and/or a read-only `api` readback.
4. **CLI proof:** Save full JSON receipts via `cli --out <file.json>` (captures exact command, `openquantumHome`, `exitCode`, `stdout`, and `stderr`). For `oq run` / `oq verify`, preserve the distinction between `execution: "completed"` / `verification.status: "all_checked_passed"` and `scientificAcceptance: "not_evaluated"`.
5. **Mocks only at external boundaries:** `--with-mock-llm` stands in only for an external OpenAI-compatible HTTP model server (`/v1/models`, `/v1/chat/completions`). Never mock Harness auth, settings storage, or scientific validators.
6. **Secret hygiene:** Never print or store raw `?token=...` URLs, `dsh-auth-*` cookies, or real API keys in evidence files or reports.

## Cleanup

Always tear down after verification (including after failures):

```bash
"$OQ" cleanup --run-dir "$RUN_DIR"
```

`cleanup` sends `SIGTERM` (then `SIGKILL` fallback) strictly to the process groups of the PIDs recorded in `$RUN_DIR/state.json` (`chromePid`, `harnessPid`, `mockLlmPid`), verifies every PID reports `alive: false`, and deletes `$RUN_DIR` only after verifying it looks like an `oq-verify` directory. Never run `pkill node` or `pkill chrome`.

Confirm evidence survived teardown:

```bash
test ! -e "$RUN_DIR" && ls -la "$EVIDENCE_DIR"
```

## Helpers

- [scripts/oq-verify.mjs](scripts/oq-verify.mjs) (`chmod +x`, Node 24 ESM, zero external dependencies):
  - `launch --run-dir DIR [--mode desktop-web|web] [--port 0] [--with-mock-llm] [--mock-reply TEXT] [--timeout-ms 45000]`
  - `doctor --run-dir DIR`
  - `browser <click|fill|select|press|wait|reload|snapshot|screenshot|eval> --run-dir DIR [--within CSS] [--frame SELECTOR] [--role ROLE --name NAME | --selector CSS | --text TEXT] [--value VAL] [--key KEY] [--absent] [--out FILE] [--full-page] [--timeout-ms MS]`
  - `api --run-dir DIR --path /openquantum/api/... [--method POST] [--body JSON] [--out FILE]`
  - `cli --run-dir DIR [--out FILE] -- <oq args...>`
  - `cleanup --run-dir DIR`
- Feature map index: [features/README.md](features/README.md) (6 mapped user journeys).
