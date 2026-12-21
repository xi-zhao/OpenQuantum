# Settings and locale

Settings and locale lets a user open the OpenQuantum Settings dialog, switch between navigation sections, toggle theme appearance, dismiss nested menus with Escape without closing the dialog, and switch the UI language between Chinese and English with persistence across reloads.

## Sub-features

- `settings-dialog-open-close` opens the modal Settings shell from the sidebar and closes it cleanly via the Close button.
- `settings-theme-select` selects `浅色` / `深色` / `跟随系统` (`Light` / `Dark` / `System`) in General settings, updating `aria-pressed` and `body[data-ds-dark-theme]`.
- `settings-nested-escape` opens the Language menu, presses `Escape`, and confirms only the `[role="menu"]` closes while keeping the Settings dialog open (`desktop-web` MinimalSettings).
- `settings-locale-switch` switches the interface language from `中文` to `English` (and back), updating `document.documentElement.lang`, `document.documentElement.dataset.oqLocale`, Settings navigation labels, sidebar trigger label, and General controls across a full reload.

## How to get to it (user POV)

- Click the `设置` (`Settings`) button in the bottom-left sidebar.
- Inside Settings, choose `通用` (`通用设置` in `--mode web`; `General` in English in both modes) from the left navigation rail.
- Click the Language menu button (`中文` or `English`) to open the language dropdown menu, or click one of the three theme buttons (`浅色`, `深色`, `跟随系统` / `Light`, `Dark`, `System`).

## Driving it with oq-verify.mjs

Preconditions:

- Baseline `desktop-web` instance is running from an empty `DSH_HOME` (`lang` starts as `"zh-CN"`, `oqLocale` as `"zh"`) and `"$OQ" doctor --run-dir "$RUN_DIR"` reports `"ok": true`.

- **Open Settings on General section.** Click the Settings trigger. Run `"$OQ" browser click --run-dir "$RUN_DIR" --selector ".oq-settings-trigger"` and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-settings[role="dialog"]'`. Capture baseline Chinese state with `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/settings-and-locale/zh-before.snapshot.json"` and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/settings-and-locale/zh-before.png"`. Observable result: `zh-before.snapshot.json` reports `lang: "zh-CN"`, `oqLocale: "zh"`, `darkTheme: false`, and nav buttons `通用` (`current: "page"`), `模型`, and `OpenQuantum CLI 设置`.
- **Toggle Dark appearance and restore System theme.** Select `深色`, verify `body[data-ds-dark-theme]` and `aria-pressed="true"`, then restore `跟随系统`. Run `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "深色"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector 'body[data-ds-dark-theme]'`, `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/settings-and-locale/dark-theme.snapshot.json"`, `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/settings-and-locale/dark-theme.png"`, and `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "跟随系统"`. Observable result: `dark-theme.snapshot.json` reports `darkTheme: true` and button `深色` with `pressed: "true"`; clicking `跟随系统` restores `pressed: "true"` on `跟随系统`.
- **Verify Escape inside Language menu does not dismiss Settings.** Open the Language menu, confirm `[role="menu"]` appears, press `Escape`, and verify the menu closes while Settings stays open. Run `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "中文"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '[role="menu"]'`, `"$OQ" browser press --run-dir "$RUN_DIR" --key Escape`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '[role="menu"]' --absent`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-settings[role="dialog"]'`. Observable result: `[role="menu"]` unmounts while `.oq-settings[role="dialog"]` remains open.
- **Switch locale to English.** Open the Language menu and choose `English`. Run `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "中文"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '[role="menu"]'`, `"$OQ" browser click --run-dir "$RUN_DIR" --role menuitem --name "English"`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --role button --name "OpenQuantum CLI Settings"`. Observable result: nav buttons translate to `General`, `Models`, and `OpenQuantum CLI Settings`, and `document.documentElement.lang` and `dataset.oqLocale` both update to `"en"`.
- **Confirm English locale persists after reload and capture proof.** Reload the page and reopen Settings via its translated English trigger label. Run `"$OQ" browser reload --run-dir "$RUN_DIR"`, `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "Settings"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --role button --name "OpenQuantum CLI Settings"`, `"$OQ" browser snapshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/settings-and-locale/en-after-reload.snapshot.json"`, and `"$OQ" browser screenshot --run-dir "$RUN_DIR" --out "$EVIDENCE_DIR/settings-and-locale/en-after-reload.png"`. Observable result: `en-after-reload.snapshot.json` reports `lang: "en"`, `oqLocale: "en"`, and English nav buttons persist across reload.
- **Restore Chinese locale and close dialog.** Switch back to Chinese and close Settings. Run `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "English"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '[role="menu"]'`, `"$OQ" browser click --run-dir "$RUN_DIR" --role menuitem --name "中文"`, `"$OQ" browser wait --run-dir "$RUN_DIR" --role button --name "OpenQuantum CLI 设置"`, `"$OQ" browser click --run-dir "$RUN_DIR" --role button --name "关闭"`, and `"$OQ" browser wait --run-dir "$RUN_DIR" --selector '.oq-settings[role="dialog"]' --absent`. Observable result: dialog closes cleanly and `zh-CN` copy is restored.

## Gotchas

- The Language control is a menu button (`button[aria-haspopup="menu"]` opening `[role="menuitem"]`), **not** a native `<select>`. Use `browser click` instead of `browser select`.
- In Chinese (`desktop-web`), `document.documentElement.lang` is `"zh-CN"` while `document.documentElement.dataset.oqLocale` is `"zh"`; in English, both are `"en"`.
- In raw `--mode web` (upstream Harness Settings modal without `MinimalSettings`), pressing `Escape` while the Language menu is open closes **both** the menu and the Settings dialog, `document.documentElement.lang` stays `"zh-CN"`, and `dataset.oqLocale` is unset even when UI labels switch to English (`General`, `Models`, `Quantum components`). Verify locale changes using visible translated labels rather than `lang` / `oqLocale` in `--mode web`.
- In `desktop-web` mode, the General nav button is labeled `通用`, whereas in `--mode web` it is labeled `通用设置` (both use `General` in English).
