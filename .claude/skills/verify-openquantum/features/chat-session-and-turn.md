# Chat session and turn

Chat session and turn lets a user pick an isolated workspace directory in the browser, start a new OpenQuantum Agent session, select one of the six Research Mode shortcuts, submit a prompt, receive a streamed assistant reply, and confirm that the OpenQuantum Agent Preset mounted its Skills and Tools into the runtime registries.

## Sub-features

- `chat-select-workspace` opens the in-browser directory picker from the blank composer, navigates to the disposable `$WORKSPACE_DIR`, and binds it to the new session.
- `chat-research-modes-dock` renders the 6-card Research Modes dock (`/oq-mode`, `/grill`, `/madscientists`, `/lean-verify`, `/literature-check`, `/oq-setup`) once a workspace is attached and inserts the chosen slash-mode prefix into the composer.
- `chat-send-and-stream` submits a user prompt and renders the streamed assistant reply from the configured provider.
- `chat-runtime-observed` confirms via `/openquantum/api/runtime-readiness` that the `openquantum` preset mounted (`generationCount: 1`) and both `skill-registry` and `tool-registry` transitioned from `not_observed` to `observed`.

## How to get to it (user POV)

- On the home screen, click `选择工作区` in the composer bar (on an empty `DSH_HOME`, this opens the directory picker directly and attaches the chosen directory to the session; if a workspace already exists, it opens a dropdown menu listing existing workspaces plus `添加工作区…`).
- Alternatively, click `添加工作区` in the left sidebar to register a workspace first, then choose it from `选择工作区`.
- Once the session initializes, click any Research Mode card in the dock above the composer or type directly into the composer textarea (`描述你想要构建的内容`) and click `发送消息`.

## Driving it with oq-verify.mjs

Preconditions:

- Baseline `desktop-web` instance is launched with `--with-mock-llm`, `"$OQ" doctor --run-dir "$RUN_DIR"` reports `"ok": true`, and `$WORKSPACE_DIR` is the disposable `workspaceDir` returned by `launch`.
- A working default model pointing at `${MOCK_LLM_URL}/v1` has already been saved (complete [model-provider-setup.md](./model-provider-setup.md) first and close the Settings dialog).

- **Pick disposable workspace via in-browser directory picker.** Click `选择工作区`, edit the path, and confirm `打开`. Run `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "选择工作区"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --role dialog`, `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "编辑路径"`, `"$OQ" browser fill --run-dir "$RUN_DIR" --selector '[role="dialog"] input' --value "$WORKSPACE_DIR"`, `"$OQ" browser press --run-dir "$RUN_DIR" --key Enter`, `sleep 0.4`, `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "打开"`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --role dialog --absent`. Observable result: the directory picker closes and the `openquantum` Agent Preset initializes for `$WORKSPACE_DIR`.
- **Confirm Research Modes dock and composer unlock.** Wait for the Research Modes dock and click the `/grill` card. Run `"$OQ" browser wait --run-dir "$RUN_DIR" --selector ".oq-mode-dock" --timeout-ms 20000`, `"$OQ" browser click --run-dir "$RUN_DIR" --selector '.oq-mode-card[data-mode="grill"]'`, and capture pre-send state with `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/chat-session-and-turn/mode-dock.snapshot.json"` and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/chat-session-and-turn/mode-dock.png"`. Observable result: the composer textarea is writable (`readOnly: false`), contains `"/grill "`, and `.oq-mode-card[data-mode="grill"]` reports `aria-pressed="true"`.
- **Send a user prompt and wait for streamed reply.** Fill a test prompt and click Send. Run `"$OQ" browser fill --run-dir "$RUN_DIR" --selector '[data-composer-seat] textarea' --value "Hello OpenQuantum live chat verification"`, `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "发送消息"`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --text "OPENQUANTUM_MOCK_LLM_OK" --timeout-ms 25000`. Capture conversation proof with `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/chat-session-and-turn/turn-complete.snapshot.json"` and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/chat-session-and-turn/turn-complete.png"`. Observable result: both the user message and the streamed mock reply `OPENQUANTUM_MOCK_LLM_OK` appear in the conversation thread.
- **Verify runtime registries observed the active OpenQuantum preset.** Query runtime readiness after the turn completes. Run `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/runtime-readiness --body '{"action":"snapshot"}' --out "$EVIDENCE_DIR/chat-session-and-turn/runtime-readiness-after-turn.json"`. Observable result: `status` is `"observed"`, `preset` is `{ "id": "openquantum", "state": "observed", "generationCount": 1 }`, `model-routes` is `observed` (`itemCount >= 1`), `skill-registry` is `observed` (`itemCount >= 190`), and `tool-registry` is `observed` (`itemCount > 0`).

## Gotchas

- Before a workspace is selected, the composer textarea has `readOnly: true` (`placeholder: "选择一个工作区开始"`) and `发送消息` is disabled. Attempting to `browser fill` before picking a workspace times out.
- Adding a workspace via sidebar `添加工作区` registers it in the sidebar without binding it to the current blank session; you must then click `选择工作区` and choose `menuitem "workspace"`. Clicking `选择工作区` directly on a blank run picks and binds it in one step.
- In raw `--mode web` without first running optional Python MCP setups (`npm run capability:qiskit:setup`), creating an `openquantum` session fails with `SessionCreateError: agent-preset-invalid` because `mcp-qiskit` and `mcp-qiskit-docs` mount eagerly with `failOnStartupError: true`. Use the default `--mode desktop-web` for clean-room end-to-end chat verification, and report `--mode web` chat as blocked by unmet precondition if those optional Python environments are absent.
- Never launch Harness without `SSH_TTY` set when automating workspace selection on macOS: `@deepseek-ai/dsh-host-directory-picker-auto` otherwise invokes `osascript choose folder`, hanging headless automation and popping a native Finder dialog on screen. `oq-verify.mjs launch` sets `SSH_TTY=oq-verify-browse` automatically.
