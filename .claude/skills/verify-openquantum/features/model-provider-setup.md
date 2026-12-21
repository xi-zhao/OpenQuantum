# Model provider setup

Model provider setup lets a user configure an LLM provider from a clean first-run state with no fake default gateways, discover available models with a live connectivity check, choose which models to enable, save a default model, and verify that the selection persists across reloads.

## Sub-features

- `models-empty-state` opens the Models panel from an empty data directory showing no pre-configured placeholder providers and exposing all 7 quick-add presets immediately.
- `models-custom-discover` opens the custom OpenAI/Anthropic-compatible provider form, tests connectivity, and populates the model checklist from `/v1/models`.
- `models-save-default` saves the provider with the default-model option enabled and adds the provider card to the configured list.
- `models-switch-and-persist` changes the default model from the dropdown and confirms persistence through `/openquantum/api/default-model` and after a full page reload.

## How to get to it (user POV)

- Open Settings from the sidebar (`设置` / `Settings`), then choose `模型` (`Models`) in the Settings navigation rail.
- From an empty catalog, choose any of the 7 provider preset cards (`DeepSeek`, `OpenAI`, `Anthropic`, `Google Gemini`, `OpenRouter`, `本地 Ollama`, or `+ 添加自定义兼容站（OpenAI / Anthropic）`); once at least one provider exists, click `+ 添加提供方` first to expand the presets.
- Switch the active default model for new sessions using the `默认模型` (`Default model`) selector at the top of the Models section.

## Driving it with oq-verify.mjs

Preconditions:

- Baseline `desktop-web` instance is launched with `--with-mock-llm` and `"$OQ" doctor --run-dir "$RUN_DIR"` reports `"ok": true`.
- `$MOCK_LLM_URL` holds the `mockLlmUrl` printed by `launch` (for example `http://127.0.0.1:<port>`).
- No provider named `mock-local` exists yet.

- **Open Models panel and confirm empty state.** Open Settings and navigate to Models. Run `"$OQ" browser click --run-dir "$RUN_DIR" --selector ".oq-settings-trigger"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-settings[role="dialog"]'`, `"$OQ" browser click --run-dir "$RUN_DIR" --selector '.oq-settings-nav button[data-section="models"]'`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector ".oq-models-root"`. Capture the initial empty state with `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/model-provider-setup/before.snapshot.json"` and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/model-provider-setup/before.png"`. Observable result: zero `.oq-models-row[data-provider]` cards appear, the default-model row reads `尚未配置可用模型`, and `button[data-preset="custom"]` is immediately visible.
- **Open custom provider editor.** Choose the custom OpenAI/Anthropic-compatible preset. Run `"$OQ" browser click --run-dir "$RUN_DIR" --selector 'button[data-preset="custom"]'` and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector ".oq-models-editor"`. Observable result: the editor mounts with `提供方标识`, `API 地址`, `API 密钥`, `获取可用模型并测连`, and `保存后设为默认模型` checked by default (`true`).
- **Fill endpoint details and discover models.** Enter provider ID, base URL, and API key, then trigger discovery. Run `"$OQ" browser fill --run-dir "$RUN_DIR" --role textbox --name "提供方标识" --value "mock-local"`, `"$OQ" browser fill --run-dir "$RUN_DIR" --role textbox --name "API 地址" --value "${MOCK_LLM_URL}/v1"`, `"$OQ" browser fill --run-dir "$RUN_DIR" --role textbox --name "API 密钥" --value "sk-mock-verify"`, `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "获取可用模型并测连"`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-model-check-item[data-model-id="mock-quantum-chat"]'`. Observable result: a `[role="status"]` banner reports `连接正常 · 发现 2 个模型` and checklist items `mock-quantum-chat` and `mock-quantum-reasoner` appear pre-checked (`data-selected="true"`).
- **Save provider as default.** Click Save. Run `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "保存"` and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-models-row[data-provider="mock-local"]'`. Observable result: the editor closes and the `mock-local` provider row renders with the default badge.
- **Verify API readback and switch default model.** Read back the stored default model, then switch to the second discovered model. Run `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/default-model --body '{"action":"get"}' --out "$EVIDENCE_DIR/model-provider-setup/default-model-initial.json"`, `"$OQ" browser select --run-dir "$RUN_DIR" --role combobox --name "默认模型" --value "mock-local::mock-quantum-reasoner"`, wait briefly (`sleep 0.5`), and run `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/default-model --body '{"action":"get"}' --out "$EVIDENCE_DIR/model-provider-setup/default-model-switched.json"`. Observable result: the first readback returns `"provider": "mock-local", "model": "mock-quantum-chat"` and the second returns `"provider": "mock-local", "model": "mock-quantum-reasoner"` with a new `revision`.
- **Confirm persistence across full page reload and capture proof.** Reload Chrome, reopen Settings -> Models, and verify the stored row and default model survive. Run `"$OQ" browser reload --run-dir "$RUN_DIR"`, `"$OQ" browser click --run-dir "$RUN_DIR" --selector ".oq-settings-trigger"`, `"$OQ" browser click --run-dir "$RUN_DIR" --selector '.oq-settings-nav button[data-section="models"]'`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-models-row[data-provider="mock-local"]'`, `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/model-provider-setup/after-reload.snapshot.json"`, and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/model-provider-setup/after-reload.png"`. Observable result: `after-reload.snapshot.json` shows the `默认模型` combobox value `"mock-local::mock-quantum-reasoner"` and `after-reload.png` renders the configured `mock-local` card inside the OpenQuantum Settings dialog.

## Gotchas

- Discovered models returned by `获取可用模型并测连` start **already checked** (`data-selected="true"`). Clicking a discovered item's checkbox unchecks it rather than selecting it.
- In `--mode desktop-web` with zero configured providers, the 7 preset buttons are expanded immediately and `保存后设为默认模型` defaults to checked. In `--mode web`, `openquantum-public` and `openquantum-private` placeholder routes are present at boot, so you must click `+ 添加提供方` first and explicitly check `.oq-m-default-check input[type="checkbox"]` if you want the new provider to become default.
- Switching the `默认模型` `<select>` updates asynchronously through `/openquantum/api/default-model`. Wait briefly and verify with `api --path /openquantum/api/default-model` rather than trusting the immediate return payload of `browser select`.
- Never use real external provider API keys in verification runs; point custom providers at `--with-mock-llm` (`${MOCK_LLM_URL}/v1`).
