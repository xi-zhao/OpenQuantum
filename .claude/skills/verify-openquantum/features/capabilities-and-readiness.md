# Capabilities and runtime readiness

Capabilities and runtime readiness lets a user inspect local toolchains, browse OpenQuantum's quantum capability catalog and MCP server definitions, search and filter skills, and inspect passive runtime registry evidence without triggering hidden installs or external cloud calls.

## Sub-features

- `cap-cli-iframe-overview` opens `OpenQuantum CLI 设置` in `desktop-web` mode, confirms the `/openquantum/settings` iframe finishes loading, and displays local toolchains (`Node`, `uv`, `Julia`, `Lean 4`) plus default execution boundaries.
- `cap-cli-iframe-browse` switches between `总览`, `能力与 SDK`, and `服务与凭据` tabs inside the iframe and searches the capability catalog by keyword.
- `cap-api-readiness` queries `/openquantum/api/oq-doctor` and `/openquantum/api/runtime-readiness` and verifies read-only catalog and registry counts.
- `cap-web-inline-tabs` (`--mode web` only) inspects the inline 4-tab `量子组件` view (`运行状态`, `MCP`, `Skills`, `服务密钥`) and `消息渠道` (`CC Connect`).

## How to get to it (user POV)

- In `desktop-web` mode: open Settings (`设置`) -> choose `OpenQuantum CLI 设置` (`OpenQuantum CLI Settings`) -> switch among `总览` (`Overview`), `能力与 SDK`, and `服务与凭据` tabs inside the embedded settings workspace.
- In `--mode web`: open Settings (`设置`) -> choose `量子组件` (`Quantum components`) -> switch among `运行状态`, `MCP`, `Skills`, and `服务密钥`; or choose `消息渠道` (`Messaging channels`) for `CC Connect`.

## Driving it with oq-verify.mjs

Preconditions:

- Baseline `desktop-web` instance is running and `"$OQ" doctor --run-dir "$RUN_DIR"` reports `"ok": true`.

- **Open OpenQuantum CLI Settings iframe.** Open Settings and click the capabilities section. Run `"$OQ" browser click --run-dir "$RUN_DIR" --selector ".oq-settings-trigger"`, `"$OQ" browser click --run-dir "$RUN_DIR" --selector '.oq-settings-nav button[data-section="openquantum-capabilities"]'`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector '#content[aria-busy="false"]'`. Capture overview proof with `"$OQ" browser snapshot --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --out "$EVIDENCE_DIR/capabilities-and-readiness/overview.snapshot.json"` and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/capabilities-and-readiness/overview.png"`. Observable result: `总览` tab is active (`aria-selected="true"`), local toolchain versions render, and `已准备 0 / 110 个开源 SDK 环境` reflects the isolated empty cache.
- **Browse and search Capabilities & SDKs tab.** Switch to the Skills/SDK catalog tab and filter for `quantum-sdk-workbench`. Run `"$OQ" browser click --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector 'button[data-tab="skills"]'`, `"$OQ" browser wait --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector ".catalog-item"`, `"$OQ" browser fill --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector "#search" --value "quantum-sdk-workbench"`, and `"$OQ" browser click --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector ".catalog-item"`. Capture filtered proof with `"$OQ" browser snapshot --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --out "$EVIDENCE_DIR/capabilities-and-readiness/skills-filtered.snapshot.json"` and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/capabilities-and-readiness/skills-filtered.png"`. Observable result: catalog filters down to matching items and selecting the first item populates the detail pane.
- **Inspect Services & Credentials tab (read-only).** Switch to the MCP/Credentials tab. Run `"$OQ" browser click --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector 'button[data-tab="mcp"]'` and `"$OQ" browser wait --run-dir "$RUN_DIR" --frame "iframe.oq-plugin-settings" --selector ".catalog-item"`. Observable result: local and cloud service definitions and credential slots render without revealing secret values.
- **Cross-check bounded read-only APIs.** Query `/openquantum/api/oq-doctor` and `/openquantum/api/runtime-readiness`. Run `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/oq-doctor --body '{"action":"snapshot"}' --out "$EVIDENCE_DIR/capabilities-and-readiness/oq-doctor.json"` and `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/runtime-readiness --body '{"action":"snapshot"}' --out "$EVIDENCE_DIR/capabilities-and-readiness/runtime-readiness.json"`. Observable result: both return HTTP `200`; `oq-doctor` reports `catalog.capabilitiesCount > 0` and `catalog.bundledEnvsCount > 0`; `runtime-readiness` reports the three passive checks (`model-routes`, `skill-registry`, `tool-registry`) without starting any MCP Server or calling external networks.
- **Optional `--mode web` inline tabs path.** Only when launched with `--mode web`, click `--role button --name "量子组件"` then `--role tab --name "Skills"`, `--role tab --name "MCP"`, and `--role tab --name "服务密钥"`, or `--role button --name "消息渠道"`. Observable result: `Skills` shows `显示 194 / 194 项`, `MCP` shows `显示 91 / 91 项`, and `消息渠道` shows the `CC Connect` card.

## Gotchas

- Inside `iframe.oq-plugin-settings`, always target `button[data-tab="runtime" | "skills" | "mcp"]` rather than plain `[data-tab="runtime"]`: the outer root container also carries `data-tab` reflecting the active tab.
- Always pass `--frame "iframe.oq-plugin-settings"` when inspecting or clicking elements inside `OpenQuantum CLI 设置` in `desktop-web` mode.
- Before any OpenQuantum chat session has started in a fresh run, `runtime-readiness` legitimately reports `skill-registry: not_observed` and `tool-registry: not_observed` (`PRESET_NOT_MOUNTED`). Those become `observed` only after a session mounts (see [chat-session-and-turn.md](./chat-session-and-turn.md)).
- Do **not** toggle enable switches or submit registration forms in `--mode web`'s `量子组件` panel (`POST /openquantum/api/capabilities`) unless you plan to revert tracked repository files afterward; those actions persist to project settings in the repo.
