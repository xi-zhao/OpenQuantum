# OpenQuantum verification map

This directory is the maintained source for verifying the user-facing behavior of OpenQuantum. Read this index before driving the app, then follow the matching feature file as a literal recipe.

## Baseline preconditions

- Work from a repo checkout with `node_modules` installed (`npm ci`), `dist/skills-suite` built (`npm run skill-suite:build`), and Node 24 + Chrome/Chromium available.
- Set `OQ=".claude/skills/verify-openquantum/scripts/oq-verify.mjs"`, a disposable `$RUN_DIR` (for example `/tmp/oq-verify-$RUN_ID`), and a separate durable `$EVIDENCE_DIR` outside `$RUN_DIR`.
- Launch an isolated OpenQuantum instance with `"$OQ" launch --run-dir "$RUN_DIR" --with-mock-llm` (default `--mode desktop-web`; pass `--mode web` only when explicitly verifying raw `npm run dev` Web mode).
- Read `MOCK_LLM_URL` and `WORKSPACE_DIR` from the JSON output of `launch` (never hardcode ports).
- Run `"$OQ" doctor --run-dir "$RUN_DIR"` and require `"ok": true` and `gitHead === currentHead`.
- Never drive an OpenQuantum process or user data directory that was not started by this verification run.

## Driving conventions

- Start every recipe from the baseline empty `DSH_HOME` state unless its preconditions state otherwise.
- Prefer ARIA roles and accessible names (`--role`, `--name`) or stable `data-*` attributes (`data-section`, `data-preset`, `data-provider`, `data-model-id`, `data-mode`, `data-tab`) over positional CSS selectors or coordinates.
- Treat every command as literal and keep quoted labels and flags unchanged. An empty `DSH_HOME` boots in `zh-CN`; English labels apply only after switching locale in Settings.
- Run browser actions through `"$OQ" browser`, bounded API readbacks through `"$OQ" api` (saves `{ status, ok, method, path, body }`), and standalone CLI actions through `"$OQ" cli -- <args>` (saves `{ command, openquantumHome, exitCode, stdout, stderr }` with `HOME` and config/cache isolated inside `$RUN_DIR/oq-home`).
- Keep `/openquantum/api/capabilities` and `/openquantum/api/channels` read-only (`{"action":"snapshot"}`) against a repo checkout; mutating actions on those endpoints write project or local channel files inside the repository.
- Always run `"$OQ" cleanup --run-dir "$RUN_DIR"` after finishing (even on failure) and never delete `$EVIDENCE_DIR` during cleanup.

## Proof and skip reporting

- Capture the user action and the resulting state, not only a final screenshot.
- UI proof includes both an ARIA/DOM JSON snapshot (`browser snapshot --out ...`) and a PNG screenshot (`browser screenshot --out ...`) with the OpenQuantum identity or active dialog visible.
- Stateful mutation proof includes a read-only second view (for example `browser reload` plus reopening the panel and/or `api` readback of the stored state).
- CLI proof includes the command, `exitCode`, `stdout`, and `stderr` saved with `cli --out ...`.
- Record the feature ID, mode (`desktop-web` or `web`), and entry point used alongside every artifact.
- Report any unreachable path with the attempted command and the unmet precondition. Do not claim a skipped entry point passed by substituting a different path.
- Never report Electron native window behavior, Codex MCP plugin behavior, or `scientificAcceptance: "passed"` from a verification run that did not execute those targets.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with oq-verify.mjs` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists real traps observed on the live app that can waste or invalidate a verification run.

Keep internal implementation details out of the map. Name only user paths, stable handles, required state, literal commands, and observable proof.

## Features

- [Model provider setup](./model-provider-setup.md) covers empty first-run state, adding a custom OpenAI-compatible provider, live model discovery and connectivity check, saving as default model, and persistence across reload.
- [Settings and locale](./settings-and-locale.md) covers opening and closing the Settings dialog, keyboard Escape handling inside nested menus, theme buttons, and switching UI locale between Chinese and English across navigation chrome.
- [Capabilities and runtime readiness](./capabilities-and-readiness.md) covers the embedded OpenQuantum CLI Settings iframe (`总览` / `能力与 SDK` / `服务与凭据`), `/openquantum/api/oq-doctor`, `/openquantum/api/preparation`, and `/openquantum/api/runtime-readiness`, plus the raw `--mode web` 4-tab `量子组件` and `消息渠道` panels.
- [Release updates](./release-updates.md) covers the sidebar release-updates trigger and floating notice in both `desktop-web` and `web` modes, the full `版本更新` Settings section in `--mode web`, and `/openquantum/api/updates` status and automatic-check preferences.
- [Chat session and turn](./chat-session-and-turn.md) covers selecting a disposable workspace via the in-browser directory picker, using the 9-card Research Modes dock (`/oq-mode`, `/grill`, etc.), sending a chat message, receiving a streamed reply, and observing `skill-registry` and `tool-registry` transition to `observed`.
- [OpenQuantum CLI workflow](./oq-cli-workflow.md) covers isolated `oq doctor`, searching and inspecting capabilities with `oq inspect`, executing the pure-JS two-qubit ground-state experiment via `oq run qgs`, and running independent offline verification via `oq verify qgs`.
