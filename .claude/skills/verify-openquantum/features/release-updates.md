# Release updates

Release updates lets a user inspect the installed OpenQuantum version and current update-check status from the sidebar footer in both `desktop-web` and `web` modes, toggle automatic update-check preferences via `/openquantum/api/updates` (or the full `版本更新` Settings section in `--mode web`), and dismiss the compact update notice cleanly without triggering any self-update or restart.

## Sub-features

- `updates-sidebar-notice` opens and closes the compact release-updates popover (`aside.oq-update-notice`) from the bottom-left sidebar button (`.oq-update-trigger`) showing the installed OpenQuantum version and idle status.
- `updates-api-preferences` reads `/openquantum/api/updates` (`{"action":"snapshot"}`) and persists toggling automatic update discovery (`{"action":"automatic","enabled":false|true}`) with an incremented `revision`.
- `updates-web-settings-panel` (`--mode web` only) opens the full `版本更新` (`Updates`) Settings section inside `[role="dialog"]`, displaying the version, status, `检查更新` button, and automatic-check checkbox.

## How to get to it (user POV)

- In both `desktop-web` and `--mode web`: click the `版本更新` (`Updates`) upload-arrow button in the bottom-left sidebar footer to toggle the floating notice card (`aside.oq-update-notice`), and click `×` (`关闭` / `Close`) to dismiss it.
- In `--mode web`: open Settings (`设置`) -> choose `版本更新` (`Updates`) in the Settings dialog navigation rail to open the full panel with the automatic-check toggle checkbox.

## Driving it with oq-verify.mjs

Preconditions:

- Baseline `desktop-web` instance is running from an empty `DSH_HOME` and `"$OQ" doctor --run-dir "$RUN_DIR"` reports `"ok": true`.

- **Read initial update service snapshot.** Query `/openquantum/api/updates`. Run `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/updates --body '{"action":"snapshot"}' --out "$EVIDENCE_DIR/release-updates/snapshot-before.json"`. Observable result: HTTP `200`, `body.currentVersion` matches the repo `package.json` version (for example `"0.8.11"`), `body.channel` is `"stable"`, `body.status` is `"idle"`, and `body.automatic` is `true`.
- **Open and close the sidebar release-updates notice.** Click the sidebar footer trigger and capture proof. Run `"$OQ" browser click --run-dir "$RUN_DIR" --selector ".oq-update-trigger"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector "aside.oq-update-notice"`, `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/release-updates/notice.snapshot.json"`, `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/release-updates/notice.png"`, `"$OQ" browser eval --run-dir "$RUN_DIR" --expr '({ version: document.querySelector(".oq-update-notice .oq-update-version")?.textContent?.trim(), status: document.querySelector(".oq-update-notice [role=status]")?.textContent?.trim() })'`, `"$OQ" browser click --run-dir "$RUN_DIR" --selector "aside.oq-update-notice .oq-update-close"`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector "aside.oq-update-notice" --absent`. Observable result: notice shows `OpenQuantum <version>`, status `检查是否有新的 OpenQuantum 版本。`, `检查更新` button, and closes cleanly.
- **Toggle automatic update preference and confirm persistence.** Disable and restore `automatic` via `/openquantum/api/updates` and verify readback. Run `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/updates --body '{"action":"automatic","enabled":false}' --out "$EVIDENCE_DIR/release-updates/automatic-off.json"`, `"$OQ" browser reload --run-dir "$RUN_DIR"`, `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/updates --body '{"action":"snapshot"}' --out "$EVIDENCE_DIR/release-updates/snapshot-after-reload.json"`, and `"$OQ" api --run-dir "$RUN_DIR" --path /openquantum/api/updates --body '{"action":"automatic","enabled":true}' --out "$EVIDENCE_DIR/release-updates/automatic-on.json"`. Observable result: `automatic-off.json` and `snapshot-after-reload.json` report `body.automatic === false` with `body.revision >= 1`; `automatic-on.json` restores `body.automatic === true` with a higher `body.revision`.
- **Optional `--mode web` full Settings section path.** Only when launched with `--mode web`, open Settings (`--role button --name "设置"`), click `--within '[role="dialog"]' --role button --name "版本更新"`, wait for `--within '[role="dialog"]' --selector '.oq-updates input[type="checkbox"]'`, and capture `settings-updates.snapshot.json` and `settings-updates.png`. Observable result: the full `版本更新` panel renders inside `[role="dialog"]` with the automatic-check checkbox enabled (`checked: true`).

## Gotchas

- In `--mode web`, **two** visible buttons share the accessible name `版本更新`: the sidebar footer trigger (`.oq-update-trigger`, which appears earlier in DOM order and opens the compact floating notice without the automatic-check checkbox) and the Settings navigation button inside `[role="dialog"]`. Always pass `--within '[role="dialog"]'` when selecting `版本更新` inside Settings in `--mode web`.
- In `desktop-web` mode, `MinimalSettings` filters the Settings navigation rail to `general`, `models`, and `openquantum-capabilities`; the release-updates UI is reached through `.oq-update-trigger` in the sidebar footer, while `/openquantum/api/updates` remains active.
- Clicking `检查更新` (`{"action":"check"}`) contacts the external GitHub release feed (`DEFAULT_UPDATE_FEED` unless overridden with `OPENQUANTUM_UPDATE_FEED_URL`). In offline or air-gapped runs, treat live remote release discovery as `verified-unreachable` due to external network prerequisite rather than clicking `检查更新` without a controlled feed.
