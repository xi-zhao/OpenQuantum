globalThis.__ModuleLoader__.load({
  id: "@openquantum/harness-web-branding",
  factory: (require) => {
    const pluginModule = { exports: {} };
    const React = require("react");
    const h = React.createElement;

    const OQ_MODES = Object.freeze([
      {
        id: "oq-mode",
        accent: "cyan",
        zh: { label: "科研总入口", desc: "端到端量子建模、仿真与可追溯验收" },
        en: { label: "Research Hub", desc: "End-to-end quantum modeling, simulation & verification" },
      },
      {
        id: "grill",
        accent: "navy",
        zh: { label: "方案审问", desc: "写代码或跑实验前先拷问假设与边界" },
        en: { label: "Stress-Test", desc: "Interrogate assumptions and boundaries before building" },
      },
      {
        id: "madscientists",
        accent: "violet",
        zh: { label: "疯狂科学家", desc: "高维重构问题与大胆科学直觉探索" },
        en: { label: "Mad Scientists", desc: "High-leverage reframing and bold scientific ideation" },
      },
      {
        id: "lean-verify",
        accent: "cyan",
        zh: { label: "Lean 4 证明", desc: "数学与物理命题的 Lean 4 形式化机检" },
        en: { label: "Lean 4 Proof", desc: "Machine-checked formal verification in Lean 4" },
      },
      {
        id: "literature-check",
        accent: "navy",
        zh: { label: "引用核查", desc: "核对参考文献和正文引用的原文依据" },
        en: { label: "Citations", desc: "Check references and the claims they support" },
      },
      {
        id: "scooped",
        accent: "violet",
        zh: { label: "科研查新", desc: "查找最接近的先例，判断想法还新在哪里" },
        en: { label: "Novelty", desc: "Find prior work and see what is still new" },
      },
      {
        id: "oldschool",
        accent: "cyan",
        zh: { label: "改稿与重绘", desc: "对照同领域的早期好论文改文字、重画图" },
        en: { label: "Prose & Figures", desc: "Edit text and redraw figures using a reference paper" },
      },
      {
        id: "reviewer2",
        accent: "navy",
        zh: { label: "二号审稿人", desc: "模拟同行评审，逐轮答辩和复审" },
        en: { label: "Reviewer 2", desc: "Debate review comments and revisit revisions" },
      },
      {
        id: "oq-setup",
        accent: "violet",
        zh: { label: "环境与凭据", desc: "检查工具链、122 个开源量子 SDK 与外部密钥" },
        en: { label: "Setup & SDKs", desc: "Inspect toolchains, 122 open quantum SDKs and credentials" },
      },
    ]);

    const OQ_MODE_PREFIX = new RegExp(`^/(${OQ_MODES.map(mode => mode.id).join("|")})(?:\\s+|$)`);

    function activeOqMode(draft) {
      const match = String(draft ?? "").trimStart().match(OQ_MODE_PREFIX);
      return match ? match[1] : null;
    }

    function nextModeDraft(currentDraft, modeId) {
      const raw = String(currentDraft ?? "");
      const trimmedStart = raw.trimStart();
      if (trimmedStart.trim() === `/${modeId}`) return "";
      const match = trimmedStart.match(OQ_MODE_PREFIX);
      if (match) {
        const rest = trimmedStart.slice(match[0].length);
        return rest ? `/${modeId} ${rest}` : `/${modeId} `;
      }
      return trimmedStart ? `/${modeId} ${trimmedStart}` : `/${modeId} `;
    }

    function scheduleMicrotask(fn) {
      if (typeof globalThis.queueMicrotask === "function") globalThis.queueMicrotask(fn);
      else Promise.resolve().then(fn);
    }

    function scheduleFocus(fn) {
      if (typeof globalThis.requestAnimationFrame === "function") globalThis.requestAnimationFrame(fn);
      else scheduleMicrotask(fn);
    }

    function focusComposerAtEnd(position) {
      const textarea = globalThis.document?.querySelector?.('[data-composer-seat] textarea:not(:disabled)');
      if (!textarea || typeof textarea.focus !== "function") return;
      textarea.focus();
      if (typeof textarea.setSelectionRange === "function") {
        const place = () => {
          try { textarea.setSelectionRange(position, position); } catch { /* ignore detached selection */ }
        };
        if (typeof globalThis.requestAnimationFrame === "function") globalThis.requestAnimationFrame(place);
        else place();
      }
    }

    function OpenQuantumBrandMark({ size, className }) {
      return h("img", {
        className: ["oq-brand-mark", className].filter(Boolean).join(" "),
        src: "/openquantum/mark.svg",
        alt: "",
        width: size,
        height: size,
      });
    }

    function OpenQuantumBrandName() {
      return h("span", { className: "oq-brand-name" }, "OpenQuantum");
    }

    function SuppressUpstreamDeveloperNotice() {
      return null;
    }

    function rpcResult(response) {
      return response && typeof response === "object" && "result" in response
        ? response.result
        : response;
    }

    function showModelSetupHint(ctx) {
      ctx.slots.inject("conversation.input.model", () => {
        const fiber = ctx.inject(["connection", "remote", "locale", "modelDirectories", "sessions"], (scope) => {
          function ModelSetupHint({ available }) {
            const locale = React.useSyncExternalStore(
              (notify) => scope.locale.subscribe(notify),
              () => scope.locale.getSnapshot(),
            );
            return available ? h("span", { className: "oq-model-setup-hint", style: { fontSize: 13, opacity: 0.65 } },
              String(locale?.active ?? "").toLowerCase().startsWith("zh")
                ? "请在设置 → 模型中添加模型"
                : "Add a model in Settings → Models",
            ) : null;
          }
          scope.effect(() => {
            let generation = 0;
            let disposed = false;
            let removeHint;
            const hide = () => {
              removeHint?.();
              removeHint = undefined;
            };
            const refresh = async () => {
              const request = ++generation;
              try {
                const [rawModels, rawProviders] = await Promise.all([
                  scope.connection.api.llm.models({}), scope.connection.api.llm.providers({}),
                ]);
                if (disposed || request !== generation) return;
                const response = rpcResult(rawModels);
                const providers = rpcResult(rawProviders);
                const catalog = response?.ok && providers?.ok ? response.value : null;
                // A failed catalog or an existing provider retains the native
                // selector and its diagnostics. Never rewrite Session history.
                const empty = catalog?.groups?.length === 0 && catalog?.failures?.length === 0 &&
                  !(providers.value?.providers ?? []).some(provider => provider.active);
                if (empty) {
                  removeHint ??= scope.slots.register(
                    {
                      name: "conversation.input.model", priority: -1000,
                      inject: (sessionId) => {
                        const available = scope.sessions.subagentAddress(sessionId) === undefined;
                        // Retain the native per-session composer block even when
                        // this hint is mounted before the original selector.
                        if (available) scope.modelDirectories.directoryFor(sessionId);
                        return { available };
                      },
                    }, ModelSetupHint,
                  );
                } else hide();
              } catch {
                if (!disposed && request === generation) hide();
              }
            };
            const stop = [
              scope.remote.$on("llm/adapters-updated", refresh),
              scope.remote.$on("settings/document-updated", refresh),
              scope.remote.$on("credentials/updated", refresh),
              scope.on("connection/reset", () => { hide(); void refresh(); }),
            ];
            void refresh();
            return () => {
              disposed = true;
              stop.forEach((dispose) => dispose());
              hide();
            };
          }, "openquantum: empty model catalog hint");
        });
        return () => fiber.dispose();
      });
    }

    function OpenQuantumDesktopTitlebar() {
      return h("div", { className: "oq-desktop-titlebar" },
        h("span", { className: "oq-titlebar-pill" },
          h("img", { className: "oq-titlebar-mark oq-titlebar-mark-light", src: "/openquantum/mark.svg", alt: "", width: 16, height: 16 }),
          h("img", { className: "oq-titlebar-mark oq-titlebar-mark-dark", src: "/openquantum/mark-inverse.svg", alt: "", width: 16, height: 16 }),
          h("span", { className: "oq-titlebar-wordmark" }, "OpenQuantum"),
          h("span", { className: "oq-titlebar-badge", "aria-hidden": "true" }, "OQ"),
        ),
      );
    }

    function installOqModeLauncher(ctx) {
      if (typeof ctx.inject !== "function") return;
      ctx.slots.inject("conversation.input.dock", () => {
        const fiber = ctx.inject(["locale"], (scope) => {
          function OqModeLauncher({ session, input, useSession, useInput, inputActions }) {
            const localeSnapshot = React.useSyncExternalStore(
              (notify) => scope.locale.subscribe(notify),
              () => scope.locale.getSnapshot(),
            );
            const livePhase = typeof useSession === "function" ? useSession((s) => s?.composerPhase) : undefined;
            const composerPhase = livePhase ?? session?.composerPhase;
            const liveDraft = typeof useInput === "function" ? useInput((s) => s?.draft) : undefined;
            const draft = String(liveDraft ?? input?.draft ?? "");
            if (composerPhase !== "blank") return null;
            const zh = String(localeSnapshot?.active ?? "").toLowerCase().startsWith("zh");
            const activeMode = activeOqMode(draft);
            return h("section", {
              className: "oq-mode-dock",
              "aria-label": zh ? "OpenQuantum 科研模式" : "OpenQuantum Research Modes",
            },
              h("div", { className: "oq-mode-dock-head" },
                h("span", { className: "oq-mode-dock-title" },
                  zh ? "选择科研模式开始" : "Start with a Research Mode",
                ),
                h("span", { className: "oq-mode-dock-pill" },
                  zh ? `${OQ_MODES.length} 个科研模式 · 122 个开源量子 SDK` : `${OQ_MODES.length} Research Modes · 122 Open Quantum SDKs`,
                ),
              ),
              h("div", { className: "oq-mode-grid" },
                ...OQ_MODES.map((mode) => {
                  const copy = zh ? mode.zh : mode.en;
                  const active = activeMode === mode.id;
                  return h("button", {
                    key: mode.id,
                    type: "button",
                    className: "oq-mode-card",
                    "data-mode": mode.id,
                    "data-accent": mode.accent,
                    "aria-pressed": active ? "true" : "false",
                    onClick: () => {
                      const nextDraft = nextModeDraft(draft, mode.id);
                      inputActions?.setDraft?.(nextDraft);
                      focusComposerAtEnd(nextDraft.length);
                    },
                  },
                    h("span", { className: "oq-mode-card-head" },
                      h("span", { className: "oq-mode-cmd" },
                        h("span", { className: "oq-mode-dot", "aria-hidden": "true" }),
                        `/${mode.id}`,
                      ),
                      h("span", { className: "oq-mode-label" }, copy.label),
                    ),
                    h("span", { className: "oq-mode-desc" }, copy.desc),
                  );
                }),
              ),
            );
          }
          scope.effect(() => scope.slots.register({
            name: "conversation.input.dock",
            id: "openquantum-oq-modes",
            order: -100,
          }, OqModeLauncher), "openquantum: OQ mode quick launcher");
        });
        return () => fiber.dispose();
      });
    }

    // Own only the settings navigator. The Desktop composition disables the
    // upstream navigator so these child slots have exactly one lifetime owner.
    // Forms, credentials, preferences and their write paths remain native.
    function installMinimalSettings(ctx) {
      ctx.slots.inject("sidebar.settings", () => {
        const fiber = ctx.inject(["locale", "connection"], (scope) => {
          const { Modal, IconSettingsOutline16 } = require("@deepseek-ai/dsh-client-ui-primitives");
          scope.effect(() => scope.locale.register("settings", {
            zh: { trigger: "设置", title: "设置", close: "关闭", "general.nav": "通用",
              "general.sub": "配置默认会话行为、界面语言与主题外观。",
              "connection.error": "连接异常", "connection.retry": "立即重连", "connection.connecting": "自动重连中",
              "connection.reconnect": "连接异常，点击立即重连", "connection.restart": "连接中断，正在自动重试，点击立即重连" },
            en: { trigger: "Settings", title: "Settings", close: "Close", "general.nav": "General",
              "general.sub": "Configure default session behavior, language, and appearance.",
              "connection.error": "Disconnected", "connection.retry": "Reconnect now", "connection.connecting": "Reconnecting",
              "connection.reconnect": "Disconnected, reconnect now", "connection.restart": "Reconnecting automatically, reconnect now" },
          }), "OpenQuantum settings chrome");
          const t = scope.locale.bind("settings");
          const SETTINGS_NAV_ORDER = ["general", "models", "openquantum-capabilities"];
          function MinimalSettings({ wide, renderSlot }) {
            const [open, setOpen] = React.useState(false);
            const [selected, select] = React.useState("general");
            const trigger = React.useRef(null);
            const navigation = React.useRef(null);
            const suppressEscapeClose = React.useRef(false);
            const rootInertApplied = React.useRef(false);
            const rootPrevInert = React.useRef(false);
            const restoreRootInert = () => {
              const rootEl = globalThis.document?.getElementById?.("root");
              if (rootEl && rootInertApplied.current) {
                rootEl.inert = rootPrevInert.current;
                rootInertApplied.current = false;
              }
            };
            const forceCloseRef = React.useRef(null);
            forceCloseRef.current = () => {
              restoreRootInert();
              setOpen(false);
              trigger.current?.focus?.();
            };
            const closeRef = React.useRef(null);
            closeRef.current ??= () => {
              if (suppressEscapeClose.current) {
                suppressEscapeClose.current = false;
                return;
              }
              forceCloseRef.current();
            };
            const close = closeRef.current;
            React.useEffect(() => {
              if (!open) return undefined;
              const doc = globalThis.document;
              const rootEl = doc?.getElementById?.("root");
              if (rootEl && (!navigation.current || !rootEl.contains?.(navigation.current))) {
                rootPrevInert.current = Boolean(rootEl.inert);
                rootEl.inert = true;
                rootInertApplied.current = true;
              }
              const nav = navigation.current;
              const target = nav?.querySelector?.('button[aria-current="page"]') ?? nav?.querySelector?.("button");
              target?.focus?.();
              return () => {
                restoreRootInert();
              };
            }, [open]);
            React.useEffect(() => {
              if (!open) return undefined;
              const doc = globalThis.document;
              const win = globalThis.window;
              let suppressTimer;
              const clearSuppressTimer = () => {
                if (suppressTimer !== undefined) {
                  globalThis.clearTimeout?.(suppressTimer);
                  suppressTimer = undefined;
                }
              };
              const onKeyDownCapture = (event) => {
                if (event.key === "Escape") {
                  const hasMenu = Boolean(doc?.querySelector?.('[role="menu"], [aria-haspopup="menu"][aria-expanded="true"]'));
                  const dialogs = doc?.querySelectorAll?.('[role="dialog"]');
                  const hasNestedDialog = Boolean(dialogs && dialogs.length > 1);
                  if (hasMenu || hasNestedDialog) {
                    suppressEscapeClose.current = true;
                    clearSuppressTimer();
                    // Macrotask (not microtask): Chromium runs a microtask checkpoint between
                    // capture and bubble listeners during native user-initiated keydown dispatch.
                    if (typeof globalThis.setTimeout === "function") {
                      suppressTimer = globalThis.setTimeout(() => {
                        suppressTimer = undefined;
                        suppressEscapeClose.current = false;
                      }, 0);
                    }
                  }
                  return;
                }
                if (event.key === "Tab") {
                  if (doc?.querySelector?.('[role="menu"]')) return;
                  const dialogs = doc?.querySelectorAll?.('[role="dialog"]');
                  if (dialogs && dialogs.length > 1) return;
                  const dialog = navigation.current?.closest?.('[role="dialog"]') ?? doc?.querySelector?.('.oq-settings[role="dialog"]');
                  if (!dialog?.querySelectorAll) return;
                  const candidates = Array.from(dialog.querySelectorAll(
                    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), iframe, [tabindex]:not([tabindex="-1"])',
                  )).filter((el) => el.offsetParent !== null || el === doc.activeElement);
                  if (candidates.length === 0) return;
                  const first = candidates[0];
                  const last = candidates[candidates.length - 1];
                  const activeEl = doc.activeElement;
                  if (event.shiftKey) {
                    if (activeEl === first || !dialog.contains(activeEl)) {
                      event.preventDefault();
                      last.focus?.();
                    }
                  } else if (activeEl === last || !dialog.contains(activeEl)) {
                    event.preventDefault();
                    first.focus?.();
                  }
                }
              };
              const onMessage = (event) => {
                if (event.origin !== globalThis.location?.origin) return;
                const frame = doc?.querySelector?.("iframe.oq-plugin-settings");
                if (frame?.contentWindow && event.source && event.source !== frame.contentWindow) return;
                if (event.data?.type === "openquantum:settings-escape") forceCloseRef.current();
              };
              doc?.addEventListener?.("keydown", onKeyDownCapture, true);
              win?.addEventListener?.("message", onMessage);
              return () => {
                clearSuppressTimer();
                suppressEscapeClose.current = false;
                doc?.removeEventListener?.("keydown", onKeyDownCapture, true);
                win?.removeEventListener?.("message", onMessage);
              };
            }, [open]);
            React.useEffect(() => {
              const syncLocaleAttr = () => {
                const activeLocale = String(scope.locale.getSnapshot()?.active ?? "").trim();
                const rootEl = globalThis.document?.documentElement;
                if (rootEl && activeLocale) {
                  if (rootEl.dataset) rootEl.dataset.oqLocale = activeLocale;
                  rootEl.lang = activeLocale.toLowerCase().startsWith("zh") ? "zh-CN" : activeLocale;
                }
              };
              syncLocaleAttr();
              return scope.locale.subscribe(syncLocaleAttr);
            }, []);
            React.useSyncExternalStore(
              (notify) => {
                const stopSlots = scope.slots.subscribe("settings.section", notify);
                const stopLocale = scope.locale.subscribe(notify);
                return () => { stopSlots(); stopLocale(); };
              },
              () => `${scope.slots.getVersion("settings.section")}:${scope.locale.getSnapshot().revision}`,
            );
            const sections = scope.slots.entriesOfSlot("settings.section")
              .filter(entry => SETTINGS_NAV_ORDER.includes(entry.options.id))
              .sort((a, b) => SETTINGS_NAV_ORDER.indexOf(a.options.id) - SETTINGS_NAV_ORDER.indexOf(b.options.id))
              .map(entry => ({ id: entry.options.id, label: typeof entry.options.label === "function"
                ? entry.options.label() : entry.options.label }));
            const active = sections.some(section => section.id === selected) ? selected : sections[0]?.id;
            const onNavKeyDown = (event) => {
              const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End"];
              if (!keys.includes(event.key) || sections.length === 0) return;
              const buttons = Array.from(navigation.current?.querySelectorAll?.(":scope > button") ?? []);
              const currentIndex = buttons.indexOf(event.target);
              if (currentIndex < 0) return;
              let nextIndex = currentIndex;
              if (event.key === "ArrowDown" || event.key === "ArrowRight") nextIndex = (currentIndex + 1) % sections.length;
              else if (event.key === "ArrowUp" || event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + sections.length) % sections.length;
              else if (event.key === "Home") nextIndex = 0;
              else if (event.key === "End") nextIndex = sections.length - 1;
              if (nextIndex === currentIndex) return;
              event.preventDefault();
              const nextSection = sections[nextIndex];
              if (nextSection) select(nextSection.id);
              buttons[nextIndex]?.focus?.();
            };
            return h(React.Fragment, null,
              h("button", { className: "oq-settings-trigger", ref: trigger, type: "button",
                "aria-label": t("trigger"), "aria-haspopup": "dialog", "aria-expanded": open, onClick: () => setOpen(true) },
                h(IconSettingsOutline16, { size: 20 }), wide && t("trigger")),
              h(Modal, { open, onClose: close, title: t("title"), closeLabel: t("close"),
                className: "oq-settings", contentClassName: "oq-settings-content",
              },
                h("nav", { className: "oq-settings-nav", ref: navigation, "aria-label": t("title"), onKeyDown: onNavKeyDown }, ...sections.map(section => h("button", { key: section.id, type: "button",
                  "data-section": section.id,
                  "aria-current": section.id === active ? "page" : undefined, onClick: () => select(section.id) }, section.label)),
                  h("a", { className: "oq-settings-license", href: "https://github.com/xi-zhao/OpenQuantum/blob/main/THIRD_PARTY_NOTICES.md", target: "_blank", rel: "noreferrer" }, "OpenQuantum · MIT")),
                h("div", { className: "oq-settings-stage", "data-section": active ?? "" },
                  active && renderSlot("settings.section", { close }, { only: active }),
                ),
              ),
            );
          }
          scope.slots.register({ name: "sidebar.settings", priority: -1000,
            children: {
              "settings.section": { kind: "list", scope: "root" },
              "settings.action": { kind: "list", scope: "root" },
              "settings.onboarding": { kind: "list", scope: "root" },
            },
          }, MinimalSettings);
          scope.slots.inject("settings.section", () => scope.slots.register({
            name: "settings.section", id: "general", order: 0, label: () => t("general.nav"),
            children: { "settings.general.item": { kind: "list", scope: "root" } },
          }, ({ renderSlot }) => h("div", { className: "oq-general-root" },
            h("header", { className: "oq-models-head" },
              h("h2", null, t("general.nav")),
              h("p", { className: "oq-models-sub" }, t("general.sub")),
            ),
            renderSlot("settings.general.item", {}),
          )));
        });
        return () => fiber.dispose();
      });
      // Preserve native window geometry and traffic lights without its developer menu.
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({
        name: "shell.overlay", id: "desktop-frame-titlebar", priority: -1000,
      }, OpenQuantumDesktopTitlebar));
    }

    const LEGAL_API_KEY = /^[\x21-\x7E]+$/;
    const ENV_LINE = /^[A-Z][A-Z0-9_]*=[^=]/;
    const PROVIDER_ID_RE = /^[a-z][a-z0-9-]*$/;

    const MODEL_PRESETS = Object.freeze([
      {
        id: "deepseek",
        name: "DeepSeek",
        hostHint: "api.deepseek.com",
        baseURL: "https://api.deepseek.com",
        protocol: "openai-completions",
        builtin: true,
        liveList: true,
        requiresKey: true,
      },
      {
        id: "openai",
        name: "OpenAI",
        hostHint: "api.openai.com/v1",
        baseURL: "https://api.openai.com/v1",
        protocol: "openai-completions",
        builtin: true,
        liveList: true,
        requiresKey: true,
      },
      {
        id: "anthropic",
        name: "Anthropic",
        hostHint: "api.anthropic.com",
        baseURL: "https://api.anthropic.com",
        protocol: "anthropic-messages",
        builtin: true,
        liveList: false,
        requiresKey: true,
      },
      {
        id: "google",
        name: "Google Gemini",
        hostHint: "generativelanguage.googleapis.com",
        baseURL: "https://generativelanguage.googleapis.com/v1beta",
        protocol: null,
        builtin: true,
        liveList: false,
        requiresKey: true,
      },
      {
        id: "openrouter",
        name: "OpenRouter",
        hostHint: "openrouter.ai/api/v1",
        baseURL: "https://openrouter.ai/api/v1",
        protocol: "openai-completions",
        builtin: true,
        liveList: true,
        requiresKey: true,
      },
      {
        id: "ollama",
        name: "本地 Ollama",
        nameEn: "Local Ollama",
        hostHint: "127.0.0.1:11434/v1",
        baseURL: "http://127.0.0.1:11434/v1",
        protocol: "openai-completions",
        builtin: false,
        liveList: true,
        requiresKey: false,
      },
    ]);

    const MODEL_PRESET_MAP = new Map(MODEL_PRESETS.map((preset) => [preset.id, preset]));

    function EyeIcon({ visible }) {
      return h("svg", {
        width: 14,
        height: 14,
        viewBox: "0 0 16 16",
        fill: "none",
        "aria-hidden": "true",
      },
        h("path", {
          d: "M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4S1.5 8 1.5 8Z",
          stroke: "currentColor",
          strokeWidth: "1.35",
          strokeLinecap: "round",
          strokeLinejoin: "round",
        }),
        h("circle", {
          cx: "8",
          cy: "8",
          r: "1.9",
          stroke: "currentColor",
          strokeWidth: "1.35",
        }),
        visible && h("path", {
          d: "M2.5 13.5 13.5 2.5",
          stroke: "currentColor",
          strokeWidth: "1.35",
          strokeLinecap: "round",
        }),
      );
    }

    function deriveKeyRef(providerId) {
      return `${String(providerId).toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_API_KEY`;
    }

    function slugifyProviderId(label) {
      const base = String(label ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      if (!base) return "";
      return /^[a-z]/.test(base) ? base : `custom-${base}`;
    }

    function canonicalUrlMatch(url, canonical) {
      if (!url || !canonical) return false;
      const a = url.trim().replace(/\/+$/, "");
      const b = canonical.trim().replace(/\/+$/, "");
      if (a === b) return true;
      try {
        const ua = new URL(a);
        const ub = new URL(b);
        if (ua.username || ua.password || ub.username || ub.password) return false;
        return ua.origin === ub.origin
          && ua.pathname.replace(/\/+$/, "") === ub.pathname.replace(/\/+$/, "")
          && ua.search === ub.search
          && ua.hash === ub.hash;
      } catch {
        return false;
      }
    }

    function positiveInt(value) {
      return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
    }

    function formatTokenCount(value) {
      const n = positiveInt(value);
      if (n === undefined) return "";
      if (n >= 1_000_000) {
        const m = Math.round((n / 1_000_000) * 10) / 10;
        return `${m}M`;
      }
      if (n >= 1000) {
        if (n % 1024 === 0 && n % 1000 !== 0) return `${n / 1024}K`;
        return `${Math.round(n / 1000)}K`;
      }
      return String(n);
    }

    function validateApiKeyInput(raw, zh) {
      if (!raw) return null;
      const trimmed = raw.trim();
      if (!trimmed) return zh ? "API 密钥不能只包含空格" : "API key cannot be blank whitespace";
      const quoted = trimmed.length > 1 && ["\"", "'", "`"].includes(trimmed[0]) && trimmed.endsWith(trimmed[0]);
      if (ENV_LINE.test(trimmed) || quoted || !LEGAL_API_KEY.test(trimmed)) {
        return zh
          ? "请输入纯 API 密钥，不要包含引号、空格或 KEY=value 前缀"
          : "Enter only the raw API key without quotes, spaces, or KEY=value prefix";
      }
      return null;
    }

    function sanitizeErrorText(raw) {
      let text = String(raw ?? "").replace(/[\r\n\t]+/g, " ").trim();
      if (!text) return "";
      text = text.replace(/\b(https?:\/\/)([^\s/@]+@)/gi, "$1");
      text = text.replace(/\b(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1");
      text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]");
      text = text.replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,})\b/g, "[redacted]");
      text = text.replace(/\b((?:api[_-]?key|token|secret|password)\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]");
      text = text.replace(/(?:\/(?:Users|home|private|var|tmp|etc|Volumes)\/[^\s,;:'")]+|[A-Za-z]:\\[^\s,;:'")]+)/g, "[path]");
      text = text.replace(/\s{2,}/g, " ").trim();
      return text.length > 220 ? `${text.slice(0, 217)}…` : text;
    }

    function parseHttpUrlStrict(trimmed) {
      if (typeof globalThis.URL === "function") {
        const parsed = new globalThis.URL(trimmed);
        return {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          username: parsed.username,
          password: parsed.password,
          search: parsed.search,
          hash: parsed.hash,
        };
      }
      const match = trimmed.match(/^(https?:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i);
      if (!match) throw new TypeError("Invalid URL");
      const authority = match[2] || "";
      const atIdx = authority.lastIndexOf("@");
      const hasUserinfo = atIdx >= 0;
      const hostPort = hasUserinfo ? authority.slice(atIdx + 1) : authority;
      const hostname = hostPort.startsWith("[")
        ? hostPort.slice(0, hostPort.indexOf("]") + 1)
        : hostPort.split(":")[0];
      return {
        protocol: match[1].toLowerCase(),
        hostname,
        username: hasUserinfo ? authority.slice(0, atIdx) : "",
        password: "",
        search: match[4] || "",
        hash: match[5] || "",
      };
    }

    function validateModelBaseUrl(rawUrl, zh, { required = false } = {}) {
      const trimmed = String(rawUrl ?? "").trim();
      if (!trimmed) {
        return required
          ? (zh ? "请填写以 http:// 或 https:// 开头的 API 地址" : "Enter an API URL starting with http:// or https://")
          : null;
      }
      if (!/^https?:\/\//i.test(trimmed)) {
        return zh ? "API 地址需以 http:// 或 https:// 开头" : "API URL must start with http:// or https://";
      }
      let parsed;
      try {
        parsed = parseHttpUrlStrict(trimmed);
      } catch {
        return zh ? "API 地址格式无效，请输入完整的基础 URL（如 https://api.example.com/v1）" : "Invalid API URL; enter a valid base URL (e.g. https://api.example.com/v1)";
      }
      if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
        return zh ? "API 地址缺少有效主机名" : "API URL must include a valid hostname";
      }
      if (parsed.username || parsed.password) {
        return zh ? "API 地址不能包含内嵌账号或密码，请将密钥填入下方 API 密钥栏" : "API URL must not include embedded credentials; enter keys in the API Key field below";
      }
      if (parsed.search || parsed.hash) {
        return zh ? "API 地址不能包含查询参数（?）或锚点（#），请只填写基础地址" : "API URL must not include query parameters (?) or fragments (#); enter the base URL only";
      }
      const suffixHint = detectEndpointSuffix(trimmed);
      if (suffixHint) {
        return zh
          ? `API 地址应填写基础地址（如 ${suffixHint.suggested}），请去掉末尾的 ${suffixHint.suffix}`
          : `API Base URL should not include ${suffixHint.suffix}; use ${suffixHint.suggested} instead`;
      }
      return null;
    }

    function effectiveSavedBaseUrl(providerId, piValueProviders) {
      const profile = piValueProviders?.[providerId];
      if (typeof profile?.baseURL === "string" && profile.baseURL.trim()) {
        return profile.baseURL.trim();
      }
      return MODEL_PRESET_MAP.get(providerId)?.baseURL || "";
    }

    function endpointChangedWithSavedKey(editor, piValueProviders) {
      if (!editor || editor.mode !== "edit" || !editor.hasSavedKey || editor.clearSavedKey || editor.keyDraft.trim()) {
        return false;
      }
      const savedUrl = effectiveSavedBaseUrl(editor.providerId, piValueProviders);
      const presetUrl = editor.isBuiltin ? (MODEL_PRESET_MAP.get(editor.providerId)?.baseURL || "") : "";
      const nextUrl = editor.baseURL.trim() || presetUrl;
      if (!savedUrl && !nextUrl) return false;
      if (!savedUrl || !nextUrl) return true;
      return !canonicalUrlMatch(nextUrl, savedUrl);
    }

    function isKeyRefShared(piValueProviders, excludeProviderId, keyRef) {
      if (!keyRef) return false;
      for (const [id, profile] of Object.entries(piValueProviders ?? {})) {
        if (id !== excludeProviderId && profile?.apiKeyEnv === keyRef) return true;
      }
      return false;
    }

    const KEYLESS_LOCAL_AUTH_PLACEHOLDERS = Object.freeze({
      ollama: "Bearer ollama",
      custom: "Bearer local-no-key",
    });
    const KEYLESS_AUTH_VALUES = new Set(Object.values(KEYLESS_LOCAL_AUTH_PLACEHOLDERS));

    const NON_BEARER_BUILTIN_PROVIDERS = new Set([
      "amazon-bedrock",
      "google-vertex",
      "azure-openai-responses",
    ]);

    const PROVIDER_ACRONYMS = Object.freeze({
      ai: "AI",
      api: "API",
      aws: "AWS",
      glm: "GLM",
      groq: "Groq",
      llm: "LLM",
      openai: "OpenAI",
      openrouter: "OpenRouter",
      vllm: "vLLM",
      xai: "xAI",
    });

    function formatProviderDisplayName(rawName, id) {
      const value = String(rawName || id || "").trim();
      if (!value) return "";
      if (value !== id && /[A-Z\u4e00-\u9fff]/.test(value)) return value;
      return value
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => PROVIDER_ACRONYMS[part.toLowerCase()] ?? (part.charAt(0).toUpperCase() + part.slice(1)))
        .join(" ");
    }

    function slugifyFromUrl(rawUrl) {
      const parsed = parseHttpUrlStrict(String(rawUrl ?? "").trim());
      if (!parsed?.hostname) return "";
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1") {
        return parsed.port ? slugifyProviderId(`local-${parsed.port}`) : "local-llm";
      }
      return slugifyProviderId(host.replace(/\./g, "-"));
    }

    function groupProviderId(group) {
      if (typeof group?.id === "string" && group.id) return group.id;
      if (typeof group?.provider === "string" && group.provider) return group.provider;
      return "";
    }

    function applyKeylessAuthHeader(profile, { routeId, isCustom, hasApiKey }) {
      const existingHeaders = profile.headers && typeof profile.headers === "object" && !Array.isArray(profile.headers)
        ? { ...profile.headers }
        : null;
      const authKey = existingHeaders
        ? Object.keys(existingHeaders).find((key) => key.toLowerCase() === "authorization")
        : null;
      const authValue = authKey ? String(existingHeaders[authKey] ?? "").trim() : "";
      if (!hasApiKey && (routeId === "ollama" || isCustom)) {
        if (!authKey || !authValue) {
          const nextHeaders = existingHeaders ?? {};
          nextHeaders[authKey || "Authorization"] = routeId === "ollama"
            ? KEYLESS_LOCAL_AUTH_PLACEHOLDERS.ollama
            : KEYLESS_LOCAL_AUTH_PLACEHOLDERS.custom;
          profile.headers = nextHeaders;
        }
      } else if (existingHeaders && authKey && KEYLESS_AUTH_VALUES.has(authValue)) {
        delete existingHeaders[authKey];
        if (Object.keys(existingHeaders).length > 0) profile.headers = existingHeaders;
        else delete profile.headers;
      }
    }

    function formatProbeError(message, zh) {
      const text = String(message ?? "");
      if (/\b401\b/.test(text)) {
        return zh ? "认证失败（401），请检查 API 密钥是否正确" : "Authentication failed (401); check the API key";
      }
      if (/\b403\b/.test(text)) {
        return zh ? "访问被拒绝（403），请检查 API 密钥权限" : "Access denied (403); check API key permissions";
      }
      if (/check the API key|INVALID_CREDENTIAL/i.test(text)) {
        return zh ? "认证失败，请检查 API 密钥或访问权限" : "Authentication failed; check the API key";
      }
      if (/could not reach|ECONNREFUSED|ENOTFOUND|fetch failed|timed?\s*out/i.test(text)) {
        return zh ? "无法连接到该 API 地址，请检查服务状态、网络或地址拼写" : "Could not reach this API endpoint; check service status, network, or URL";
      }
      if (/did not answer with JSON|no "data" array/i.test(text)) {
        return zh ? "接口未返回标准模型列表 JSON，可改用下方手动添加模型 ID" : "Endpoint did not return a standard JSON model list; add model IDs manually below";
      }
      const statusMatch = text.match(/answered\s+(\d{3})/i);
      if (statusMatch) {
        return zh
          ? `接口返回 HTTP ${statusMatch[1]}，请检查 API 地址或改用手动添加模型 ID`
          : `Endpoint returned HTTP ${statusMatch[1]}; check the API URL or add model IDs manually`;
      }
      return sanitizeErrorText(text) || (zh ? "检测失败，请检查地址与密钥" : "Probe failed; check URL and key");
    }

    function normalizeModels(list) {
      const byId = new Map();
      for (const item of list ?? []) {
        const id = typeof item === "string" ? item.trim() : String(item?.id ?? "").trim();
        if (!id) continue;
        const rawName = typeof item === "object" && item?.name && String(item.name).trim()
          ? String(item.name).trim()
          : id;
        const contextWindow = typeof item === "object" ? positiveInt(item?.contextWindow) : undefined;
        const maxTokens = typeof item === "object" ? positiveInt(item?.maxTokens) : undefined;
        const manual = typeof item === "object" && item?.manual === true;
        const prev = byId.get(id);
        if (!prev) {
          byId.set(id, {
            id,
            name: rawName,
            ...(contextWindow !== undefined ? { contextWindow } : {}),
            ...(maxTokens !== undefined ? { maxTokens } : {}),
            ...(manual ? { manual: true } : {}),
          });
        } else {
          const nextName = rawName !== id ? rawName : prev.name;
          const nextContext = contextWindow ?? prev.contextWindow;
          const nextMax = maxTokens ?? prev.maxTokens;
          const nextManual = prev.manual && manual;
          byId.set(id, {
            id,
            name: nextName,
            ...(nextContext !== undefined ? { contextWindow: nextContext } : {}),
            ...(nextMax !== undefined ? { maxTokens: nextMax } : {}),
            ...(nextManual ? { manual: true } : {}),
          });
        }
      }
      return [...byId.values()];
    }

    const ENDPOINT_SUFFIX_RE = /\/(?:chat\/completions|completions|responses|messages|models)\/?$/i;

    function detectEndpointSuffix(rawUrl) {
      const trimmed = String(rawUrl ?? "").trim();
      const match = trimmed.match(ENDPOINT_SUFFIX_RE);
      if (!match) return null;
      const stripped = trimmed.slice(0, match.index).replace(/\/+$/, "");
      return /^https?:\/\/[^/]+/i.test(stripped) ? { suffix: match[0], suggested: stripped } : null;
    }

    function formatModelCount(count, zh) {
      return zh ? `${count} 个模型` : `${count} ${count === 1 ? "model" : "models"}`;
    }

    function isSettingsConflictError(message, code) {
      return code === "SETTINGS_CONFLICT"
        || code === "settings-conflict"
        || /SETTINGS_CONFLICT|changed since it was read|expectedRevision/i.test(String(message ?? ""));
    }

    function formatMutationError(resOrError, fallback, zh) {
      const code = typeof resOrError === "object" && resOrError !== null
        ? (resOrError.code ?? resOrError.error?.code)
        : undefined;
      const raw = resOrError instanceof Error
        ? resOrError.message
        : (typeof resOrError === "object" && resOrError !== null
          ? (resOrError.message ?? resOrError.error?.message)
          : String(resOrError ?? ""));
      if (isSettingsConflictError(raw, code)) {
        return zh
          ? "配置已被更新，已刷新最新状态，请确认后再重试"
          : "Settings changed since they were loaded. Refreshed the latest state — please retry";
      }
      if (/needs an api/i.test(raw)) {
        return zh
          ? "该内置提供方包含多种协议，无法推断自定义模型 ID 的协议；请从官方目录选择，或通过「自定义兼容站」添加"
          : "This built-in provider spans multiple protocols and cannot infer one for a custom model ID; pick from its official catalog or add a Custom Compatible Endpoint";
      }
      return sanitizeErrorText(raw) || fallback;
    }

    function enrichModels(primary, supplemental) {
      const extraById = new Map(normalizeModels(supplemental).map((m) => [m.id, m]));
      return normalizeModels(primary).map((m) => {
        const extra = extraById.get(m.id);
        if (!extra) return m;
        const nextContext = m.contextWindow ?? extra.contextWindow;
        const nextMax = m.maxTokens ?? extra.maxTokens;
        return {
          ...m,
          name: m.name !== m.id ? m.name : extra.name,
          ...(nextContext !== undefined ? { contextWindow: nextContext } : {}),
          ...(nextMax !== undefined ? { maxTokens: nextMax } : {}),
        };
      });
    }

    function installOpenQuantumModelsSection(ctx) {
      if (typeof ctx.inject !== "function") return;
      ctx.slots.inject("settings.section", () => {
        const fiber = ctx.inject(["connection", "remote", "locale"], (scope) => {
          const api = scope.connection?.api;
          if (!api?.llm?.providers || !api?.settings?.describe || !api?.settings?.mutate || !api?.credentials?.describe) {
            return;
          }

          function OpenQuantumModelsSection() {
            const localeSnapshot = React.useSyncExternalStore(
              (notify) => scope.locale.subscribe(notify),
              () => scope.locale.getSnapshot(),
            );
            const zh = String(localeSnapshot?.active ?? "").toLowerCase().startsWith("zh");

            const [loading, setLoading] = React.useState(true);
            const [loadError, setLoadError] = React.useState(null);
            const [writable, setWritable] = React.useState(true);
            const [piNs, setPiNs] = React.useState(null);
            const [defaultNs, setDefaultNs] = React.useState(null);
            const [hostDefault, setHostDefault] = React.useState(null);
            const [providerRows, setProviderRows] = React.useState([]);
            const [modelGroups, setModelGroups] = React.useState([]);
            const [credentials, setCredentials] = React.useState({});
            const [statusBanner, setStatusBanner] = React.useState(null);
            const [showAddGrid, setShowAddGrid] = React.useState(false);
            const [confirmRemoveId, setConfirmRemoveId] = React.useState(null);
            const [savingDefault, setSavingDefault] = React.useState(false);

            // Editor state
            const [editor, setEditor] = React.useState(null);
            const [manualModelInput, setManualModelInput] = React.useState("");
            const [modelSearch, setModelSearch] = React.useState("");
            const [probeState, setProbeState] = React.useState({ busy: false, tone: null, message: "" });
            const [saveBusy, setSaveBusy] = React.useState(false);
            const [editorError, setEditorError] = React.useState(null);

            const loadSeq = React.useRef(0);
            const probeSeq = React.useRef(0);
            const editorOpenSeq = React.useRef(0);
            const escapeStateRef = React.useRef(null);
            const rootRef = React.useRef(null);
            const editorRef = React.useRef(null);
            const editorErrorRef = React.useRef(null);
            const returnFocusSelectorRef = React.useRef(null);
            const prevConfirmRemoveIdRef = React.useRef(null);

            const loadAll = React.useCallback(async (quiet = false) => {
              const reqId = ++loadSeq.current;
              if (!quiet) setLoading(true);
              setLoadError(null);
              try {
                const readDefaultModel = async () => {
                  if (typeof globalThis.fetch === "function") {
                    try {
                      const response = await globalThis.fetch("/openquantum/api/default-model", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ action: "get" }),
                      });
                      if (response.ok) {
                        const body = await response.json().catch(() => null);
                        if (body && typeof body.provider === "string") {
                          return {
                            provider: body.provider,
                            model: String(body.model ?? ""),
                            ...(typeof body.revision === "string" ? { revision: body.revision } : {}),
                          };
                        }
                      }
                    } catch {
                      // Fall through to host.describe
                    }
                  }
                  if (typeof api.host?.describe === "function") {
                    try {
                      const hostRes = rpcResult(await api.host.describe({}));
                      if (hostRes?.ok && typeof hostRes.value?.provider === "string") {
                        return { provider: hostRes.value.provider, model: String(hostRes.value.model ?? "") };
                      }
                    } catch {
                      // Fall through to defaultNs
                    }
                  }
                  return null;
                };
                const [provRaw, modRaw, setRaw, resolvedDefault] = await Promise.all([
                  api.llm.providers({}),
                  api.llm.models({}),
                  api.settings.describe({}),
                  readDefaultModel(),
                ]);
                if (reqId !== loadSeq.current) return;
                const provRes = rpcResult(provRaw);
                const modRes = rpcResult(modRaw);
                const setRes = rpcResult(setRaw);
                if (!provRes?.ok) throw new Error(provRes?.error?.message || (zh ? "无法读取模型提供方列表" : "Failed to load providers"));
                if (!setRes?.ok) throw new Error(setRes?.error?.message || (zh ? "无法读取模型配置" : "Failed to load model settings"));

                const namespaces = new Map((setRes.value.namespaces ?? []).map((ns) => [ns.ns, ns]));
                const pi = namespaces.get("llm-pi-ai") ?? null;
                const def = namespaces.get("agent-default-model") ?? null;
                const providersList = provRes.value.providers ?? [];
                const piProfiles = pi?.value?.providers ?? {};
                const refs = [...new Set(
                  Object.values(piProfiles)
                    .map((profile) => profile?.apiKeyEnv)
                    .filter((ref) => typeof ref === "string" && ref.length > 0),
                )];
                let credMap = {};
                if (refs.length > 0) {
                  const credRes = rpcResult(await api.credentials.describe({ refs }));
                  if (reqId !== loadSeq.current) return;
                  if (credRes?.ok) credMap = credRes.value.credentials ?? {};
                }
                setWritable(setRes.value.writable !== false);
                setPiNs(pi);
                setDefaultNs(def);
                if (resolvedDefault) setHostDefault(resolvedDefault);
                setProviderRows(providersList);
                setModelGroups(modRes?.ok ? (modRes.value.groups ?? []) : []);
                setCredentials(credMap);
              } catch (error) {
                if (reqId !== loadSeq.current) return;
                setLoadError(sanitizeErrorText(error instanceof Error ? error.message : String(error)) || (zh ? "无法读取模型配置" : "Failed to load model settings"));
              } finally {
                if (reqId === loadSeq.current) setLoading(false);
              }
            }, [zh]);

            React.useEffect(() => {
              void loadAll(false);
              const refresh = () => { void loadAll(true); };
              const disposers = [
                scope.remote?.$on?.("settings/document-updated", refresh),
                scope.remote?.$on?.("credentials/updated", refresh),
                scope.remote?.$on?.("llm/adapters-updated", refresh),
                scope.on?.("connection/reset", refresh),
              ].filter((fn) => typeof fn === "function");
              return () => { disposers.forEach((dispose) => dispose()); };
            }, [loadAll]);

            React.useEffect(() => {
              const doc = globalThis.document;
              if (!doc?.addEventListener) return undefined;
              const onKeyDownCapture = (event) => {
                if (event.key !== "Escape") return;
                if (doc.querySelector?.('[role="menu"], [aria-haspopup="menu"][aria-expanded="true"]')) return;
                const dialogs = doc.querySelectorAll?.('[role="dialog"]');
                if (dialogs && dialogs.length > 1) return;
                const current = escapeStateRef.current;
                if (!current) return;
                if (current.modelSearch) {
                  event.preventDefault();
                  event.stopImmediatePropagation?.();
                  setModelSearch("");
                  return;
                }
                if (current.confirmRemoveId) {
                  event.preventDefault();
                  event.stopImmediatePropagation?.();
                  setConfirmRemoveId(null);
                  return;
                }
                if (current.editor) {
                  event.preventDefault();
                  event.stopImmediatePropagation?.();
                  current.closeEditor();
                }
              };
              doc.addEventListener("keydown", onKeyDownCapture, true);
              return () => { doc.removeEventListener("keydown", onKeyDownCapture, true); };
            }, []);

            const editorOpenId = editor?.openSeq ?? 0;
            React.useEffect(() => {
              if (!editorError) return undefined;
              scheduleFocus(() => {
                editorErrorRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
              });
              return undefined;
            }, [editorError]);

            React.useEffect(() => {
              if (!editorOpenId) return undefined;
              scheduleFocus(() => {
                const container = editorRef.current;
                if (!container?.querySelector) return;
                const target = container.querySelector(
                  '.oq-models-form-grid input:not([readonly]):not(:disabled), .oq-models-form-grid select:not(:disabled), .oq-models-form-grid button:not(:disabled)',
                );
                target?.focus?.();
              });
              return undefined;
            }, [editorOpenId]);

            React.useEffect(() => {
              const prevId = prevConfirmRemoveIdRef.current;
              prevConfirmRemoveIdRef.current = confirmRemoveId;
              if (confirmRemoveId) {
                scheduleFocus(() => {
                  if (editorRef.current) return;
                  rootRef.current?.querySelector?.(`[data-confirm-cancel="${confirmRemoveId}"]`)?.focus?.();
                });
              } else if (prevId && !editor) {
                scheduleFocus(() => {
                  if (editorRef.current) return;
                  rootRef.current?.querySelector?.(`[data-provider="${prevId}"] button[data-action="remove"]`)?.focus?.();
                });
              }
            }, [confirmRemoveId, editor]);

            const piValueProviders = piNs?.value?.providers ?? {};
            const piUserProviders = piNs?.user?.providers ?? {};
            const piBaseProviders = piNs?.base?.providers ?? {};

            const builtinIds = React.useMemo(() => {
              const set = new Set();
              for (const row of providerRows) {
                if (row.settingsNs === "llm-pi-ai" && row.declared !== true) set.add(row.provider);
              }
              return set;
            }, [providerRows]);

            const configuredProviders = React.useMemo(() => {
              const list = [];
              for (const [id, profile] of Object.entries(piValueProviders)) {
                const row = providerRows.find((r) => r.provider === id);
                const preset = MODEL_PRESET_MAP.get(id);
                const group = modelGroups.find((g) => groupProviderId(g) === id);
                const keyEnv = typeof profile?.apiKeyEnv === "string" && profile.apiKeyEnv ? profile.apiKeyEnv : null;
                const cred = keyEnv ? credentials[keyEnv] : null;
                const removable = Object.hasOwn(piUserProviders, id) && !Object.hasOwn(piBaseProviders, id);
                const isBuiltin = builtinIds.has(id);
                const requiresKey = preset ? preset.requiresKey : isBuiltin;
                const advertisedModels = group?.models?.length
                  ? enrichModels(group.models, profile?.models ?? [])
                  : normalizeModels(profile?.models ?? []);
                list.push({
                  id,
                  displayName: profile?.displayName || (preset ? (zh ? preset.name : (preset.nameEn ?? preset.name)) : (row?.displayName || id)),
                  baseURL: profile?.baseURL || preset?.baseURL || "",
                  api: profile?.api || preset?.protocol || null,
                  keyEnv,
                  requiresKey,
                  credConfigured: cred?.configured === true,
                  credWritable: cred?.writable !== false,
                  builtin: isBuiltin,
                  removable,
                  modelCount: advertisedModels.length,
                  models: advertisedModels,
                  rawProfile: profile,
                });
              }
              return list;
            }, [piValueProviders, piUserProviders, piBaseProviders, providerRows, modelGroups, credentials, builtinIds, zh]);

            const defaultProvider = String(hostDefault?.provider ?? defaultNs?.value?.provider ?? "");
            const defaultModel = String(hostDefault?.model ?? defaultNs?.value?.model ?? "");

            const selectableGroups = React.useMemo(() => {
              const out = [];
              for (const item of configuredProviders) {
                if (item.models.length > 0) {
                  out.push({ provider: item.id, displayName: item.displayName, models: item.models });
                }
              }
              return out;
            }, [configuredProviders]);

            const currentDefaultKey = defaultProvider && defaultModel ? `${defaultProvider}::${defaultModel}` : "";
            const hasDefaultInList = selectableGroups.some(
              (group) => group.provider === defaultProvider && group.models.some((m) => m.id === defaultModel),
            );

            const moreBuiltins = React.useMemo(() => {
              return providerRows
                .filter((row) =>
                  row.settingsNs === "llm-pi-ai"
                  && row.declared !== true
                  && !MODEL_PRESET_MAP.has(row.provider)
                  && !Object.hasOwn(piValueProviders, row.provider),
                )
                .sort((a, b) => a.provider.localeCompare(b.provider));
            }, [providerRows, piValueProviders]);

            const resetEditorTransient = () => {
              probeSeq.current += 1;
              setStatusBanner(null);
              setEditorError(null);
              setConfirmRemoveId(null);
              setProbeState({ busy: false, tone: null, message: "" });
              setManualModelInput("");
              setModelSearch("");
            };

            const closeEditor = (restoreFocus = true) => {
              probeSeq.current += 1;
              setEditor(null);
              setEditorError(null);
              setProbeState({ busy: false, tone: null, message: "" });
              if (restoreFocus) {
                const selector = returnFocusSelectorRef.current;
                returnFocusSelectorRef.current = null;
                scheduleFocus(() => {
                  const root = rootRef.current;
                  if (!root?.querySelector) return;
                  const target = (selector && root.querySelector(selector))
                    ?? root.querySelector("button:not(:disabled), select:not(:disabled)");
                  target?.focus?.();
                });
              } else {
                returnFocusSelectorRef.current = null;
              }
            };

            escapeStateRef.current = { editor, confirmRemoveId, modelSearch, closeEditor };

            const persistDefaultModel = async (nextProvider, nextModel) => {
              if (typeof globalThis.fetch === "function") {
                const payload = {
                  action: "set",
                  provider: nextProvider,
                  model: nextModel,
                  ...(hostDefault?.revision ? { expectedRevision: hostDefault.revision } : {}),
                };
                const response = await globalThis.fetch("/openquantum/api/default-model", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(payload),
                });
                const body = await response.json().catch(() => null);
                if (!response.ok) {
                  const err = new Error(sanitizeErrorText(body?.error) || (zh ? "更新默认模型失败" : "Failed to update default model"));
                  if (response.status === 409) err.code = "SETTINGS_CONFLICT";
                  throw err;
                }
                const saved = {
                  provider: String(body?.provider ?? nextProvider),
                  model: String(body?.model ?? nextModel),
                  ...(typeof body?.revision === "string" ? { revision: body.revision } : {}),
                };
                setHostDefault(saved);
                return saved;
              }
              const defRes = rpcResult(await api.settings.mutate({
                ns: "agent-default-model",
                ops: [
                  { op: "set", path: ["provider"], value: nextProvider },
                  { op: "set", path: ["model"], value: nextModel },
                  { op: "unset", path: ["reasoningEffort"] },
                ],
                ...(defaultNs?.revision !== undefined ? { expectedRevision: defaultNs.revision } : {}),
              }));
              if (!defRes?.ok) {
                throw new Error(formatMutationError(defRes, zh ? "更新默认模型失败" : "Failed to update default model", zh));
              }
              setHostDefault({ provider: nextProvider, model: nextModel });
              return { provider: nextProvider, model: nextModel };
            };

            const openEditorForPreset = (preset) => {
              if (saveBusy || savingDefault) return;
              resetEditorTransient();
              returnFocusSelectorRef.current = `[data-preset="${preset.id}"], [data-provider="${preset.id}"] button[data-action="edit"]`;
              const existing = configuredProviders.find((item) => item.id === preset.id);
              const existingUser = piUserProviders[preset.id];
              const isBuiltin = preset.builtin && builtinIds.has(preset.id);
              const hasExplicitModels = Array.isArray(existingUser?.models) && existingUser.models.length > 0;
              const existingModels = hasExplicitModels
                ? enrichModels(existingUser.models, existing?.models ?? [])
                : (isBuiltin ? [] : normalizeModels(existing?.models ?? []));
              const hasDefault = Boolean(defaultProvider && defaultModel);
              const effectiveKeyRef = existing?.keyEnv || (preset.requiresKey ? deriveKeyRef(preset.id) : null);
              const effectiveCred = effectiveKeyRef ? credentials[effectiveKeyRef] : null;
              setEditor({
                openSeq: ++editorOpenSeq.current,
                mode: existing ? "edit" : "create",
                isCustom: !preset.builtin && preset.id !== "ollama",
                isBuiltin,
                liveList: preset.liveList,
                providerId: preset.id,
                idTouched: true,
                displayName: existing?.displayName || (zh ? preset.name : (preset.nameEn ?? preset.name)),
                baseURL: existing?.baseURL || preset.baseURL || "",
                protocol: existingUser?.api || preset.protocol || "openai-completions",
                keyEnv: existing?.keyEnv || null,
                hasSavedKey: existing ? existing.credConfigured === true : effectiveCred?.configured === true,
                credWritable: existing ? existing.credWritable !== false : effectiveCred?.writable !== false,
                replacingKey: false,
                showKeyDraft: false,
                keyDraft: "",
                clearSavedKey: false,
                discoveredBaseURL: null,
                catalogModelCount: existing?.modelCount ?? 0,
                candidates: existingModels,
                selectedIds: new Set(existingModels.map((m) => m.id)),
                setAsDefault: existing ? defaultProvider === preset.id : !hasDefault,
              });
            };

            const openEditorForCustom = () => {
              if (saveBusy || savingDefault) return;
              resetEditorTransient();
              returnFocusSelectorRef.current = '[data-preset="custom"]';
              const hasDefault = Boolean(defaultProvider && defaultModel);
              setEditor({
                openSeq: ++editorOpenSeq.current,
                mode: "create",
                isCustom: true,
                isBuiltin: false,
                liveList: true,
                providerId: "",
                idTouched: false,
                displayName: "",
                baseURL: "",
                protocol: "openai-completions",
                keyEnv: null,
                hasSavedKey: false,
                credWritable: true,
                replacingKey: false,
                showKeyDraft: false,
                keyDraft: "",
                clearSavedKey: false,
                discoveredBaseURL: null,
                catalogModelCount: 0,
                candidates: [],
                selectedIds: new Set(),
                setAsDefault: !hasDefault,
              });
            };

            const openEditorForOtherBuiltin = (providerId) => {
              if (!providerId || saveBusy || savingDefault) return;
              const row = providerRows.find((r) => r.provider === providerId);
              openEditorForPreset({
                id: providerId,
                name: formatProviderDisplayName(row?.displayName, providerId),
                baseURL: "",
                protocol: "openai-completions",
                builtin: true,
                liveList: false,
                requiresKey: !NON_BEARER_BUILTIN_PROVIDERS.has(providerId),
              });
              returnFocusSelectorRef.current = ".oq-m-more-select";
            };

            const openEditorForExisting = (item) => {
              if (saveBusy || savingDefault) return;
              resetEditorTransient();
              returnFocusSelectorRef.current = `[data-provider="${item.id}"] button[data-action="edit"]`;
              const preset = MODEL_PRESET_MAP.get(item.id);
              const existingUser = piUserProviders[item.id];
              const hasExplicitModels = Array.isArray(existingUser?.models) && existingUser.models.length > 0;
              const initialModels = hasExplicitModels
                ? enrichModels(existingUser.models, item.models ?? [])
                : (item.builtin ? [] : normalizeModels(item.models ?? []));
              setEditor({
                openSeq: ++editorOpenSeq.current,
                mode: "edit",
                isCustom: !item.builtin && item.id !== "ollama",
                isBuiltin: item.builtin,
                liveList: preset ? preset.liveList : (!item.builtin || item.api === "openai-completions" || item.api === "openai-responses"),
                providerId: item.id,
                idTouched: true,
                displayName: item.displayName,
                baseURL: item.baseURL,
                protocol: existingUser?.api || item.api || "openai-completions",
                keyEnv: item.keyEnv,
                hasSavedKey: item.credConfigured,
                credWritable: item.credWritable,
                replacingKey: false,
                showKeyDraft: false,
                keyDraft: "",
                clearSavedKey: false,
                discoveredBaseURL: null,
                catalogModelCount: item.modelCount,
                candidates: initialModels,
                selectedIds: new Set(initialModels.map((m) => m.id)),
                setAsDefault: defaultProvider === item.id,
              });
            };

            const runDiscover = async (forceCatalog = false) => {
              if (!editor || probeState.busy) return;
              setEditorError(null);
              const protocol = editor.protocol || "openai-completions";
              const protocolListable = ["openai-completions", "openai-responses"].includes(protocol);
              const supportsLive = editor.isCustom ? protocolListable : (editor.liveList && protocolListable);
              const useCatalog = forceCatalog || (!supportsLive && editor.isBuiltin);

              if (!useCatalog) {
                if (!supportsLive) {
                  setProbeState({
                    busy: false,
                    tone: "info",
                    message: zh
                      ? "该协议不提供自动模型列表，请在下方手动添加模型 ID"
                      : "This protocol does not expose a model list; add model IDs manually below",
                  });
                  return;
                }
                const keyErr = validateApiKeyInput(editor.keyDraft, zh);
                if (keyErr) {
                  setEditorError(keyErr);
                  return;
                }
                const urlErr = validateModelBaseUrl(editor.baseURL, zh, { required: true });
                if (urlErr) {
                  setEditorError(urlErr);
                  return;
                }
                const trimmedUrl = editor.baseURL.trim();
                const keyTrimmed = editor.keyDraft.trim();
                if (editor.isBuiltin && editor.hasSavedKey && !editor.clearSavedKey && !keyTrimmed) {
                  setProbeState({
                    busy: false,
                    tone: "info",
                    message: editor.replacingKey
                      ? (zh
                        ? "请在上方输入 API 密钥后再实时测连，或点击「加载官方目录」"
                        : "Enter an API key above to test live, or load the official catalog")
                      : (zh
                        ? "已存密钥保存在本机凭据库中，无法直接用于实时测连；点击「更换密钥」重新输入后可测连，或点击「加载官方目录」"
                        : "Saved key stays in the credential store and cannot be echoed for live probing; click Replace Key to test live, or load the official catalog"),
                  });
                  return;
                }
                const savedBaseURL = effectiveSavedBaseUrl(editor.providerId, piValueProviders);
                const sameSavedEndpoint = Boolean(savedBaseURL && canonicalUrlMatch(trimmedUrl, savedBaseURL));
                if (!editor.isBuiltin && editor.mode === "edit" && editor.hasSavedKey && !editor.clearSavedKey && !keyTrimmed && !sameSavedEndpoint) {
                  setProbeState({
                    busy: false,
                    tone: "info",
                    message: editor.replacingKey
                      ? (zh
                        ? "API 地址已修改，请在上方输入新地址对应的密钥后再测连，或先清除密钥以无密钥测连"
                        : "API URL changed; enter the key for this endpoint above to test live, or clear the saved key to probe without auth")
                      : (zh
                        ? "API 地址已修改，系统不会将已存密钥发送到新地址；请点击「更换密钥」输入密钥后再测连，或先「清除密钥」以无密钥测连"
                        : "API URL changed; stored credentials are never sent to a different endpoint. Click Replace Key to enter a key, or Clear Key to probe without auth"),
                  });
                  return;
                }
              }

              const reqId = ++probeSeq.current;
              setProbeState({
                busy: true,
                tone: "working",
                message: useCatalog
                  ? (zh ? "正在加载官方模型目录…" : "Loading official model catalog…")
                  : (zh ? "正在连接并获取可用模型…" : "Connecting and fetching models…"),
              });
              const startedAt = Date.now();
              try {
                const trimmedUrl = editor.baseURL.trim();
                const keyTrimmed = editor.keyDraft.trim();
                const savedBaseURL = effectiveSavedBaseUrl(editor.providerId, piValueProviders);
                const sameSavedEndpoint = Boolean(savedBaseURL && canonicalUrlMatch(trimmedUrl, savedBaseURL));
                const endpointChanged = Boolean(!useCatalog && editor.mode === "edit" && savedBaseURL && trimmedUrl && !sameSavedEndpoint);
                const payload = useCatalog
                  ? {
                    settingsNs: "llm-pi-ai",
                    provider: editor.providerId,
                  }
                  : {
                    settingsNs: "llm-pi-ai",
                    ...(!editor.isBuiltin && editor.mode === "edit" && editor.providerId && !editor.clearSavedKey && !keyTrimmed && sameSavedEndpoint
                      ? { provider: editor.providerId }
                      : {}),
                    baseURL: trimmedUrl,
                    api: protocol,
                    ...(keyTrimmed ? { apiKey: keyTrimmed } : {}),
                  };
                const res = rpcResult(await api.llm.discoverModels(payload));
                if (reqId !== probeSeq.current) return;
                const elapsed = Math.max(1, Date.now() - startedAt);
                if (!res?.ok) {
                  setProbeState({
                    busy: false,
                    tone: "error",
                    message: formatProbeError(res?.error?.message, zh),
                  });
                  return;
                }
                const found = normalizeModels(res.value.models ?? []);
                if (found.length === 0) {
                  setProbeState({
                    busy: false,
                    tone: "info",
                    message: useCatalog
                      ? (zh ? "官方目录未返回可用模型，可在下方手动添加模型 ID" : "Official catalog returned no models; add model IDs manually below")
                      : (zh ? `已连接（${elapsed} ms），但接口未返回模型列表，可手动添加模型 ID` : `Connected (${elapsed} ms), but no models were listed; add model IDs manually`),
                  });
                  return;
                }
                const largeCatalog = found.length > 8;
                setEditor((prev) => {
                  if (!prev) return prev;
                  const foundIds = new Set(found.map((item) => item.id));
                  const replaceStale = !useCatalog && (
                    endpointChanged
                    || Boolean(prev.discoveredBaseURL && trimmedUrl && !canonicalUrlMatch(trimmedUrl, prev.discoveredBaseURL))
                  );
                  const manualCandidates = prev.candidates.filter((item) => item.manual);
                  const manualIds = new Set(manualCandidates.map((item) => item.id));
                  const merged = replaceStale
                    ? normalizeModels([...manualCandidates, ...found])
                    : normalizeModels([...prev.candidates, ...found]);
                  const nextSelected = replaceStale
                    ? new Set([...prev.selectedIds].filter((id) => foundIds.has(id) || manualIds.has(id)))
                    : new Set(prev.selectedIds);
                  if (nextSelected.size === 0 && !largeCatalog) {
                    for (const item of found) nextSelected.add(item.id);
                  }
                  return {
                    ...prev,
                    candidates: merged,
                    selectedIds: nextSelected,
                    discoveredBaseURL: useCatalog ? prev.discoveredBaseURL : trimmedUrl,
                  };
                });
                const countText = formatModelCount(found.length, zh);
                setProbeState({
                  busy: false,
                  tone: "ok",
                  message: useCatalog
                    ? (largeCatalog
                      ? (zh ? `已加载官方目录（${countText}）· 可搜索勾选指定模型，或直接保存使用全部模型` : `Loaded official catalog (${countText}) · filter to pick models, or save directly for all`)
                      : (zh ? `已加载官方目录（${countText}）` : `Loaded official catalog (${countText})`))
                    : (largeCatalog
                      ? (zh ? `连接正常 · 发现 ${countText}（${elapsed} ms）· 请搜索并勾选需要启用的模型` : `Connected · ${countText} (${elapsed} ms) · filter and select models to enable`)
                      : (zh ? `连接正常 · 发现 ${countText}（${elapsed} ms）` : `Connected · ${countText} (${elapsed} ms)`)),
                });
              } catch (error) {
                if (reqId !== probeSeq.current) return;
                setProbeState({
                  busy: false,
                  tone: "error",
                  message: formatProbeError(error instanceof Error ? error.message : String(error), zh),
                });
              }
            };

            const addManualModel = () => {
              const id = manualModelInput.trim();
              if (!id || !editor) return;
              setEditor((prev) => {
                if (!prev) return prev;
                const alreadyExists = prev.candidates.some((m) => m.id === id);
                const merged = alreadyExists
                  ? prev.candidates
                  : normalizeModels([...prev.candidates, { id, name: id, manual: true }]);
                const nextSelected = new Set(prev.selectedIds);
                nextSelected.add(id);
                return { ...prev, candidates: merged, selectedIds: nextSelected };
              });
              if (modelSearch.trim() && !id.toLowerCase().includes(modelSearch.trim().toLowerCase())) {
                setModelSearch("");
              }
              setManualModelInput("");
              setEditorError(null);
            };

            const removeManualModel = (modelId) => {
              setEditor((prev) => {
                if (!prev) return prev;
                const nextSelected = new Set(prev.selectedIds);
                nextSelected.delete(modelId);
                return {
                  ...prev,
                  candidates: prev.candidates.filter((m) => m.id !== modelId),
                  selectedIds: nextSelected,
                };
              });
            };

            const toggleModelSelection = (modelId) => {
              setEditor((prev) => {
                if (!prev) return prev;
                const next = new Set(prev.selectedIds);
                if (next.has(modelId)) next.delete(modelId);
                else next.add(modelId);
                return { ...prev, selectedIds: next };
              });
            };

            const saveEditor = async () => {
              if (!editor || saveBusy || savingDefault || !writable) return;
              setEditorError(null);
              const routeId = editor.providerId.trim();
              if (!routeId || !PROVIDER_ID_RE.test(routeId)) {
                setEditorError(zh ? "提供方标识需以小写字母开头，仅支持小写字母、数字和短横线" : "Provider ID must start with a lowercase letter and use a-z, 0-9, or -");
                return;
              }
              if (editor.mode === "create" && Object.hasOwn(piValueProviders, routeId)) {
                setEditorError(zh ? `提供方标识「${routeId}」已存在，请直接编辑或更换标识` : `Provider ID "${routeId}" already exists`);
                return;
              }
              if (editor.mode === "create" && !editor.isBuiltin && builtinIds.has(routeId)) {
                setEditorError(zh
                  ? `「${routeId}」是内置提供方标识，请换用其他标识，或直接从上方选择该内置提供方`
                  : `"${routeId}" is a built-in provider ID; choose a different ID or configure the built-in provider directly`);
                return;
              }
              const trimmedUrl = editor.baseURL.trim();
              const urlErr = validateModelBaseUrl(trimmedUrl, zh, { required: !editor.isBuiltin });
              if (urlErr) {
                setEditorError(urlErr);
                return;
              }
              const keyErr = validateApiKeyInput(editor.keyDraft, zh);
              if (keyErr) {
                setEditorError(keyErr);
                return;
              }
              if (endpointChangedWithSavedKey(editor, piValueProviders)) {
                setEditorError(zh
                  ? "API 地址已修改，为避免将已存密钥发送到新地址，请点击「更换密钥」输入新地址密钥，或先「清除密钥」后再保存"
                  : "API URL changed; to avoid sending stored credentials to a different endpoint, click Replace Key to enter a key or Clear Key before saving");
                return;
              }
              const chosenModels = editor.candidates.filter((m) => editor.selectedIds.has(m.id));
              if (!editor.isBuiltin && chosenModels.length === 0) {
                setEditorError(zh ? "请先获取并勾选至少一个模型，或手动添加模型 ID" : "Select or add at least one model before saving");
                return;
              }
              const keyTrimmed = editor.keyDraft.trim();
              const keyRef = editor.keyEnv || deriveKeyRef(routeId);

              const hasExistingUserProfile = Boolean(piUserProviders[routeId] && typeof piUserProviders[routeId] === "object");
              const existingUserProfile = hasExistingUserProfile
                ? { ...piUserProviders[routeId] }
                : {};
              const profile = { ...existingUserProfile };
              const displayName = editor.displayName.trim();
              if (displayName) profile.displayName = displayName;
              else delete profile.displayName;
              const presetForRoute = MODEL_PRESET_MAP.get(routeId);
              if (editor.isBuiltin) {
                if (trimmedUrl && (!presetForRoute || !canonicalUrlMatch(trimmedUrl, presetForRoute.baseURL))) {
                  profile.baseURL = trimmedUrl;
                } else {
                  delete profile.baseURL;
                }
              } else {
                profile.baseURL = trimmedUrl;
              }

              if (!editor.isBuiltin) {
                profile.api = editor.protocol || "openai-completions";
              } else if (existingUserProfile.api) {
                profile.api = existingUserProfile.api;
              } else {
                delete profile.api;
              }

              if (keyTrimmed || (editor.hasSavedKey && !editor.clearSavedKey)) {
                profile.apiKeyEnv = keyRef;
              } else if (editor.clearSavedKey) {
                delete profile.apiKeyEnv;
              }
              applyKeylessAuthHeader(profile, {
                routeId,
                isCustom: editor.isCustom,
                hasApiKey: Boolean(profile.apiKeyEnv),
              });

              if (chosenModels.length > 0) {
                const existingById = new Map(
                  (Array.isArray(existingUserProfile.models) ? existingUserProfile.models : [])
                    .filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string")
                    .map((entry) => [entry.id, entry]),
                );
                profile.models = chosenModels.map((m) => {
                  const prevEntry = existingById.get(m.id);
                  const entry = prevEntry ? { ...prevEntry, id: m.id } : { id: m.id };
                  if (m.name && m.name !== m.id) entry.name = m.name;
                  else if (!prevEntry?.name) delete entry.name;
                  if (m.contextWindow !== undefined) entry.contextWindow = m.contextWindow;
                  if (m.maxTokens !== undefined) entry.maxTokens = m.maxTokens;
                  return entry;
                });
                delete profile.modelOverrides;
              } else if (editor.isBuiltin) {
                delete profile.models;
              }

              setSaveBusy(true);
              let providerSaved = false;
              const postSaveWarnings = [];
              try {
                // Fail closed BEFORE mutating llm-pi-ai if the credential store is read-only.
                if (keyTrimmed) {
                  let credWritable = editor.credWritable !== false && credentials[keyRef]?.writable !== false;
                  if (credWritable && !Object.hasOwn(credentials, keyRef) && typeof api.credentials?.describe === "function") {
                    const preflightCred = rpcResult(await api.credentials.describe({ refs: [keyRef] }));
                    if (preflightCred?.ok && preflightCred.value?.credentials?.[keyRef]?.writable === false) {
                      credWritable = false;
                      setCredentials((prev) => ({ ...prev, ...preflightCred.value.credentials }));
                      setEditor((prev) => (prev ? { ...prev, credWritable: false } : prev));
                    }
                  }
                  if (!credWritable) {
                    throw new Error(zh
                      ? `本机凭据库当前只读或不可用，无法保存 API 密钥（${keyRef}）；未保存该提供方配置`
                      : `Credential store is read-only or unavailable for ${keyRef}; provider configuration was not saved`);
                  }
                }

                // Mutate provider settings BEFORE writing/clearing credentials so a conflict
                // or schema rejection never overwrites or wipes a stored API key.
                const mutateRes = rpcResult(await api.settings.mutate({
                  ns: "llm-pi-ai",
                  ops: [{ op: "set", path: ["providers", routeId], value: profile }],
                  ...(piNs?.revision !== undefined ? { expectedRevision: piNs.revision } : {}),
                }));
                if (!mutateRes?.ok) {
                  if (isSettingsConflictError(mutateRes?.error?.message, mutateRes?.error?.code)) {
                    await loadAll(true);
                  }
                  throw new Error(formatMutationError(mutateRes, zh ? "保存模型提供方失败" : "Failed to save provider", zh));
                }
                providerSaved = true;

                if (keyTrimmed) {
                  const setCredRes = rpcResult(await api.credentials.set({ ref: keyRef, value: keyTrimmed }));
                  if (!setCredRes?.ok) {
                    const credErrText = sanitizeErrorText(setCredRes?.error?.message) || (zh ? "保存 API 密钥失败" : "failed to save API key");
                    const rollbackOp = hasExistingUserProfile
                      ? { op: "set", path: ["providers", routeId], value: existingUserProfile }
                      : { op: "unset", path: ["providers", routeId] };
                    const rollbackRes = rpcResult(await api.settings.mutate({
                      ns: "llm-pi-ai",
                      ops: [rollbackOp],
                      ...(mutateRes.value?.revision !== undefined ? { expectedRevision: mutateRes.value.revision } : {}),
                    }));
                    providerSaved = !rollbackRes?.ok;
                    await loadAll(true);
                    throw new Error(rollbackRes?.ok
                      ? (zh
                        ? `保存 API 密钥失败（${credErrText}），已撤销提供方配置写入`
                        : `Failed to save API key (${credErrText}); reverted provider route changes`)
                      : (zh
                        ? `保存 API 密钥失败（${credErrText}），且未能自动回滚提供方配置，请检查后重试`
                        : `Failed to save API key (${credErrText}) and could not revert provider route; please review and retry`));
                  }
                }
                if (editor.clearSavedKey && editor.keyEnv && !keyTrimmed) {
                  if (editor.credWritable && !isKeyRefShared(piValueProviders, routeId, editor.keyEnv)) {
                    const unsetRes = rpcResult(await api.credentials.unset({ ref: editor.keyEnv }));
                    if (!unsetRes?.ok) {
                      postSaveWarnings.push(sanitizeErrorText(unsetRes?.error?.message) || (zh ? "清除已存密钥失败" : "failed to clear saved key"));
                    }
                  }
                }

                // Update default model if requested, or repair if the current default model was unchecked
                const keepsCurrentDefault = defaultProvider === routeId
                  && (chosenModels.length === 0 || chosenModels.some((m) => m.id === defaultModel));
                const needsDefaultRepair = defaultProvider === routeId
                  && chosenModels.length > 0
                  && !chosenModels.some((m) => m.id === defaultModel);

                if ((editor.setAsDefault && !keepsCurrentDefault) || needsDefaultRepair) {
                  let targetModelId = chosenModels[0]?.id || "";
                  if (!targetModelId) {
                    const freshMod = rpcResult(await api.llm.models({}));
                    const group = freshMod?.ok ? (freshMod.value.groups ?? []).find((g) => groupProviderId(g) === routeId) : null;
                    targetModelId = group?.models?.[0]?.id || "";
                  }
                  if (targetModelId) {
                    try {
                      await persistDefaultModel(routeId, targetModelId);
                    } catch (defaultErr) {
                      postSaveWarnings.push(formatMutationError(defaultErr, zh ? "更新默认模型失败" : "failed to update default model", zh));
                    }
                  }
                }

                closeEditor();
                setShowAddGrid(false);
                if (postSaveWarnings.length > 0) {
                  setStatusBanner({
                    tone: "error",
                    text: zh
                      ? `已保存「${displayName || routeId}」，但部分后续步骤失败：${postSaveWarnings.join("；")}`
                      : `Saved "${displayName || routeId}", with warnings: ${postSaveWarnings.join("; ")}`,
                  });
                } else {
                  setStatusBanner({
                    tone: "ok",
                    text: zh ? `已保存「${displayName || routeId}」配置` : `Saved "${displayName || routeId}"`,
                  });
                }
                await loadAll(true);
              } catch (error) {
                const safeErr = formatMutationError(error, zh ? "保存模型提供方失败" : "Failed to save provider", zh);
                if (providerSaved) {
                  closeEditor();
                  setShowAddGrid(false);
                  setStatusBanner({
                    tone: "error",
                    text: safeErr,
                  });
                  await loadAll(true);
                } else {
                  setEditorError(safeErr);
                }
              } finally {
                setSaveBusy(false);
              }
            };

            const handleDefaultModelChange = async (value) => {
              if (!value || !writable || savingDefault || saveBusy) return;
              const sep = value.indexOf("::");
              if (sep <= 0) return;
              const nextProvider = value.slice(0, sep);
              const nextModel = value.slice(sep + 2);
              setSavingDefault(true);
              setStatusBanner(null);
              try {
                await persistDefaultModel(nextProvider, nextModel);
                setStatusBanner({ tone: "ok", text: zh ? `默认模型已切换为 ${nextModel}` : `Default model set to ${nextModel}` });
                await loadAll(true);
              } catch (error) {
                setStatusBanner({ tone: "error", text: formatMutationError(error, zh ? "更新默认模型失败" : "Failed to update default model", zh) });
                await loadAll(true);
              } finally {
                setSavingDefault(false);
              }
            };

            const removeProvider = async (item) => {
              if (!writable || saveBusy || savingDefault) return;
              setSaveBusy(true);
              setStatusBanner(null);
              const previousDefaultProvider = defaultProvider;
              const previousDefaultModel = defaultModel;
              let defaultSwitched = false;
              let fallbackModelName = "";
              let clearedDefault = false;
              try {
                // Switch/clear the active default model BEFORE unsetting the provider so a default-model
                // write failure never leaves a dangling server-side reference to a deleted provider.
                if (previousDefaultProvider === item.id) {
                  const isProviderReady = (providerItem) => !(providerItem.requiresKey || providerItem.keyEnv) || providerItem.credConfigured;
                  const remaining = configuredProviders.filter((p) => p.id !== item.id && p.models.length > 0);
                  const preferred = remaining.find(isProviderReady) ?? null;
                  let fallbackProvider = preferred ? preferred.id : "";
                  let fallbackModel = preferred ? preferred.models[0].id : "";
                  if (!fallbackProvider) {
                    const configuredById = new Map(configuredProviders.map((p) => [p.id, p]));
                    const freshMod = rpcResult(await api.llm.models({}));
                    const freshGroup = freshMod?.ok
                      ? (freshMod.value.groups ?? []).find((g) => {
                        const gid = groupProviderId(g);
                        if (!gid || gid === item.id || !(g.models?.length > 0)) return false;
                        const match = configuredById.get(gid);
                        return match ? isProviderReady(match) : true;
                      })
                      : null;
                    if (freshGroup) {
                      fallbackProvider = groupProviderId(freshGroup);
                      fallbackModel = freshGroup.models[0].id;
                    }
                  }
                  fallbackModelName = fallbackModel;
                  clearedDefault = !fallbackProvider;
                  try {
                    await persistDefaultModel(fallbackProvider, fallbackModel);
                    defaultSwitched = true;
                  } catch (defaultErr) {
                    await loadAll(true);
                    const detail = formatMutationError(defaultErr, zh ? "默认模型未同步更新" : "default model could not be updated", zh);
                    throw new Error(zh
                      ? `移除「${item.displayName}」已中止：${detail}，现有提供方未被删除`
                      : `Removal of "${item.displayName}" aborted: ${detail}; provider was kept unchanged`);
                  }
                }

                const res = rpcResult(await api.settings.mutate({
                  ns: "llm-pi-ai",
                  ops: [{ op: "unset", path: ["providers", item.id] }],
                  ...(piNs?.revision !== undefined ? { expectedRevision: piNs.revision } : {}),
                }));
                if (!res?.ok) {
                  if (defaultSwitched) {
                    await persistDefaultModel(previousDefaultProvider, previousDefaultModel).catch(() => {});
                  }
                  await loadAll(true);
                  throw new Error(formatMutationError(res, zh ? "移除失败" : "Failed to remove provider", zh));
                }
                const warnings = [];
                if (
                  item.keyEnv
                  && item.keyEnv === deriveKeyRef(item.id)
                  && item.credConfigured
                  && item.credWritable
                  && !isKeyRefShared(piValueProviders, item.id, item.keyEnv)
                ) {
                  const unsetRes = rpcResult(await api.credentials.unset({ ref: item.keyEnv }));
                  if (!unsetRes?.ok) {
                    warnings.push(sanitizeErrorText(unsetRes?.error?.message) || (zh ? "清除密钥失败" : "failed to clear key"));
                  }
                }
                setConfirmRemoveId(null);
                if (editor?.providerId === item.id) closeEditor(false);
                if (warnings.length > 0) {
                  setStatusBanner({
                    tone: "error",
                    text: zh
                      ? `已移除「${item.displayName}」，但后续清理出现提示：${warnings.join("；")}`
                      : `Removed "${item.displayName}", with warnings: ${warnings.join("; ")}`,
                  });
                } else {
                  setStatusBanner({
                    tone: "ok",
                    text: fallbackModelName
                      ? (zh ? `已移除「${item.displayName}」，默认模型已切换为 ${fallbackModelName}` : `Removed "${item.displayName}"; default model switched to ${fallbackModelName}`)
                      : clearedDefault
                        ? (zh ? `已移除「${item.displayName}」，暂无可用凭据的提供方，已清空默认模型` : `Removed "${item.displayName}"; no ready provider remains, so default model was cleared`)
                        : (zh ? `已移除「${item.displayName}」` : `Removed "${item.displayName}"`),
                  });
                }
                await loadAll(true);
              } catch (error) {
                setConfirmRemoveId(null);
                setStatusBanner({ tone: "error", text: formatMutationError(error, zh ? "移除失败" : "Failed to remove provider", zh) });
              } finally {
                setSaveBusy(false);
              }
            };

            const filteredCandidates = React.useMemo(() => {
              if (!editor) return [];
              const q = modelSearch.trim().toLowerCase();
              if (!q) return editor.candidates;
              return editor.candidates.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
            }, [editor, modelSearch]);

            if (loading) {
              return h("div", { className: "oq-models-root", ref: rootRef },
                h("div", { className: "oq-models-head" },
                  h("h2", null, zh ? "模型" : "Models"),
                  h("p", { className: "oq-models-sub" }, zh ? "正在读取模型与默认配置…" : "Loading model configuration…"),
                ),
              );
            }

            if (loadError) {
              return h("div", { className: "oq-models-root", ref: rootRef },
                h("div", { className: "oq-models-head" }, h("h2", null, zh ? "模型" : "Models")),
                h("div", { className: "oq-models-banner", "data-tone": "error", role: "alert" }, loadError),
                h("button", { type: "button", className: "oq-m-btn", onClick: () => { void loadAll(false); } }, zh ? "重试" : "Retry"),
              );
            }

            const busy = saveBusy || savingDefault;
            const shouldShowPicker = !editor && (configuredProviders.length === 0 || showAddGrid);
            const editorProtocol = editor?.protocol || "openai-completions";
            const editorProtocolListable = ["openai-completions", "openai-responses"].includes(editorProtocol);
            const editorSupportsLive = editor ? (editor.isCustom ? editorProtocolListable : (editor.liveList && editorProtocolListable)) : false;
            const editorPreset = editor ? MODEL_PRESET_MAP.get(editor.providerId) : null;
            const urlCustomized = Boolean(
              editor?.isBuiltin
              && editorPreset?.baseURL
              && editor.baseURL.trim()
              && !canonicalUrlMatch(editor.baseURL, editorPreset.baseURL),
            );
            const urlSuffixHint = editor ? detectEndpointSuffix(editor.baseURL) : null;
            const urlNeedsKeyAction = editor ? endpointChangedWithSavedKey(editor, piValueProviders) : false;
            const customIdTrimmed = editor?.isCustom ? editor.providerId.trim() : "";
            const customIdEmptyFromName = Boolean(
              editor?.isCustom
              && editor.mode === "create"
              && editor.displayName.trim()
              && !customIdTrimmed,
            );
            const customIdInvalid = Boolean(
              editor?.isCustom
              && customIdTrimmed
              && !PROVIDER_ID_RE.test(customIdTrimmed),
            );
            const customIdBuiltinCollision = Boolean(
              editor?.isCustom
              && editor.mode === "create"
              && customIdTrimmed
              && builtinIds.has(customIdTrimmed),
            );
            const showingSavedKeySummary = Boolean(editor?.hasSavedKey && !editor.replacingKey && !editor.clearSavedKey);
            const isSearching = Boolean(modelSearch.trim());
            const hiddenSelectedCount = editor && isSearching
              ? [...editor.selectedIds].filter((id) => !filteredCandidates.some((m) => m.id === id)).length
              : 0;

            return h("div", { className: "oq-models-root", ref: rootRef },
              h("div", { className: "oq-models-head" },
                h("h2", null, zh ? "模型" : "Models"),
                h("p", { className: "oq-models-sub" },
                  zh ? "选择模型提供方并填入 API 密钥，获取模型并测试连通性后即可设为默认模型。" : "Add a model provider, fetch available models, and pick your default model.",
                ),
              ),
              !writable && h("div", { className: "oq-models-banner", "data-tone": "info" },
                zh ? "当前配置处于只读模式，无法修改。" : "Model settings are read-only in this session.",
              ),
              statusBanner && h("div", { className: "oq-models-banner", "data-tone": statusBanner.tone, role: "status" }, statusBanner.text),

              // 1. Default Model Bar
              h("section", { className: "oq-models-section" },
                h("h3", { className: "oq-models-label" }, zh ? "默认模型" : "Default Model"),
                h("div", { className: "oq-models-group" },
                  h("div", { className: "oq-models-row" },
                    h("div", { className: "oq-models-row-copy" },
                      h("strong", null, zh ? "新会话默认使用的模型" : "Default model for new sessions"),
                      h("span", null, selectableGroups.length > 0
                        ? (zh ? "切换后立即对新建会话生效" : "Applies immediately to new conversations")
                        : (zh ? "尚未配置可用模型，请先添加下方任一提供方" : "Add a provider below to enable a default model")),
                    ),
                    selectableGroups.length > 0
                      ? h("select", {
                        className: "oq-m-select oq-m-default-select",
                        "aria-label": zh ? "默认模型" : "Default model",
                        value: hasDefaultInList ? currentDefaultKey : "",
                        disabled: !writable || busy,
                        onChange: (event) => { void handleDefaultModelChange(event.currentTarget.value); },
                      },
                        !hasDefaultInList && h("option", { value: "" }, zh ? "请选择默认模型…" : "Select default model…"),
                        ...selectableGroups.map((group) => h("optgroup", { key: group.provider, label: group.displayName },
                          ...group.models.map((m) => h("option", { key: `${group.provider}::${m.id}`, value: `${group.provider}::${m.id}` },
                            m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id,
                          )),
                        )),
                      )
                      : h("span", { className: "oq-m-pill", "data-tone": "muted" }, zh ? "未配置" : "Not configured"),
                  ),
                ),
              ),

              // 2. Configured Providers List
              configuredProviders.length > 0 && h("section", { className: "oq-models-section" },
                h("div", { className: "oq-models-section-head" },
                  h("h3", { className: "oq-models-label" }, zh ? "已配置的提供方" : "Configured Providers"),
                  !editor && writable && h("button", {
                    type: "button",
                    className: "oq-m-link-btn",
                    disabled: busy,
                    onClick: () => setShowAddGrid((v) => !v),
                  }, showAddGrid ? (zh ? "收起添加" : "Hide providers") : (zh ? "+ 添加提供方" : "+ Add provider")),
                ),
                h("div", { className: "oq-models-group" },
                  ...configuredProviders.map((item) => {
                    const needsKey = item.requiresKey || Boolean(item.keyEnv);
                    const ready = needsKey ? item.credConfigured : true;
                    const isDefault = defaultProvider === item.id;
                    const preset = MODEL_PRESET_MAP.get(item.id);
                    const endpointLabel = item.rawProfile?.baseURL
                      || (preset ? preset.hostHint : (item.baseURL || (item.builtin ? (zh ? "官方默认地址" : "Official endpoint") : "")));
                    const subtitleParts = [
                      endpointLabel,
                      needsKey
                        ? (item.credConfigured ? (zh ? "已安全保存" : "Key saved") : (zh ? "未设密钥" : "Key missing"))
                        : (zh ? "无需密钥" : "No key required"),
                      item.modelCount > 0 ? formatModelCount(item.modelCount, zh) : null,
                    ].filter(Boolean);
                    return h("div", { key: item.id, className: "oq-models-row", "data-provider": item.id },
                      h("div", { className: "oq-models-row-copy" },
                        h("div", { className: "oq-models-name-line" },
                          h("span", { className: "oq-m-dot", "data-state": ready ? "ready" : "missing", "aria-hidden": "true" }),
                          h("strong", null, item.displayName),
                          isDefault && h("span", { className: "oq-m-pill", "data-tone": "ok" }, zh ? "默认" : "Default"),
                        ),
                        h("span", { className: "oq-models-meta" }, subtitleParts.join(" · ")),
                      ),
                      confirmRemoveId === item.id
                        ? h("div", { key: "confirm", className: "oq-models-actions" },
                          h("button", { key: "confirm-remove", type: "button", className: "oq-m-btn oq-m-btn-danger", disabled: busy, onClick: () => { void removeProvider(item); } }, zh ? "确认移除" : "Confirm"),
                          h("button", { key: "cancel-remove", type: "button", className: "oq-m-btn", "data-confirm-cancel": item.id, disabled: busy, onClick: () => setConfirmRemoveId(null) }, zh ? "取消" : "Cancel"),
                        )
                        : h("div", { key: "actions", className: "oq-models-actions" },
                          h("button", { key: "edit", type: "button", className: "oq-m-btn", "data-action": "edit", disabled: busy, onClick: () => openEditorForExisting(item) }, zh ? "编辑" : "Edit"),
                          item.removable && writable && h("button", {
                            key: "remove",
                            type: "button",
                            className: "oq-m-btn oq-m-btn-danger-ghost",
                            "data-action": "remove",
                            disabled: busy,
                            onClick: () => setConfirmRemoveId(item.id),
                          }, zh ? "移除" : "Remove"),
                        ),
                    );
                  }),
                ),
              ),

              // 3. Quick-Pick Provider Grid (empty state or "+ 添加提供方")
              shouldShowPicker && h("section", { className: "oq-models-section" },
                h("h3", { className: "oq-models-label" },
                  configuredProviders.length === 0
                    ? (zh ? "选择常见提供方开始" : "Choose a Provider to Get Started")
                    : (zh ? "添加模型提供方" : "Add a Model Provider"),
                ),
                h("div", { className: "oq-models-picker-card" },
                  h("div", { className: "oq-provider-grid" },
                    ...MODEL_PRESETS.map((preset) => {
                      const exists = configuredProviders.some((p) => p.id === preset.id);
                      return h("button", {
                        key: preset.id,
                        type: "button",
                        className: "oq-provider-tile",
                        "data-preset": preset.id,
                        disabled: !writable || busy,
                        onClick: () => openEditorForPreset(preset),
                      },
                        h("div", { className: "oq-provider-tile-head" },
                          h("strong", null, zh ? preset.name : (preset.nameEn ?? preset.name)),
                          exists && h("span", { className: "oq-m-pill", "data-tone": "ok" }, zh ? "已添加" : "Added"),
                        ),
                        h("span", { className: "oq-provider-tile-hint" }, preset.hostHint),
                      );
                    }),
                  ),
                  h("div", { className: "oq-provider-more-bar" },
                    h("button", {
                      type: "button",
                      className: "oq-m-btn",
                      "data-preset": "custom",
                      disabled: !writable || busy,
                      onClick: openEditorForCustom,
                    }, zh ? "+ 添加自定义兼容站（OpenAI / Anthropic）" : "+ Custom Compatible Endpoint"),
                    moreBuiltins.length > 0 && h("select", {
                      className: "oq-m-select oq-m-more-select",
                      "aria-label": zh ? "更多内置提供方" : "More built-in providers",
                      value: "",
                      disabled: !writable || busy,
                      onChange: (event) => openEditorForOtherBuiltin(event.currentTarget.value),
                    },
                      h("option", { value: "" }, zh ? `更多提供方（${moreBuiltins.length}）` : `More providers (${moreBuiltins.length})`),
                      ...moreBuiltins.map((row) => h("option", { key: row.provider, value: row.provider }, formatProviderDisplayName(row.displayName, row.provider))),
                    ),
                  ),
                ),
              ),

              // 4. Inline Provider Editor (URL + Key + Live Probe/Fetch + Model Checklist + Default)
              editor && h("section", { className: "oq-models-editor", ref: editorRef, "aria-label": zh ? "配置模型提供方" : "Configure Provider" },
                h("div", { className: "oq-models-editor-head" },
                  h("strong", null, editor.mode === "edit"
                    ? (zh ? `编辑 ${editor.displayName || editor.providerId}` : `Edit ${editor.displayName || editor.providerId}`)
                    : editor.isCustom
                      ? (zh ? "添加自定义兼容站" : "Add Custom Provider")
                      : (zh ? `配置 ${editor.displayName}` : `Configure ${editor.displayName}`)),
                  h("button", { type: "button", className: "oq-m-link-btn", disabled: busy, onClick: () => closeEditor(true) }, zh ? "取消" : "Cancel"),
                ),
                editorError && h("div", { className: "oq-models-banner", ref: editorErrorRef, "data-tone": "error", role: "alert" }, editorError),

                h("div", { className: "oq-models-form-grid" },
                  editor.isCustom && h("label", { className: "oq-m-field" },
                    h("span", null, zh ? "显示名称" : "Display Name"),
                    h("input", {
                      className: "oq-m-input",
                      type: "text",
                      placeholder: zh ? "例如：实验室代理 / vLLM" : "e.g. Lab Proxy / vLLM",
                      value: editor.displayName,
                      onChange: (event) => {
                        const displayName = event.currentTarget.value;
                        setEditor((prev) => prev ? {
                          ...prev,
                          displayName,
                          ...(prev.mode === "create" && !prev.idTouched ? { providerId: slugifyProviderId(displayName) } : {}),
                        } : prev);
                      },
                    }),
                  ),
                  editor.isCustom && h("div", { className: "oq-m-field" },
                    h("div", { className: "oq-m-field-label-row" },
                      h("span", null, zh ? "提供方标识" : "Provider ID"),
                      editor.mode === "create" && h("span", { className: "oq-m-field-opt" }, zh ? "必填" : "Required"),
                    ),
                    h("input", {
                      className: "oq-m-input oq-m-mono",
                      type: "text",
                      "aria-label": zh ? "提供方标识" : "Provider ID",
                      placeholder: "lab-proxy",
                      readOnly: editor.mode === "edit",
                      value: editor.providerId,
                      onChange: (event) => {
                        const providerId = event.currentTarget.value;
                        setEditor((prev) => prev ? { ...prev, providerId, idTouched: true } : prev);
                      },
                    }),
                    customIdEmptyFromName && h("div", { className: "oq-m-field-hint", "data-tone": "warn" },
                      zh ? "请手动填写英文标识（小写字母开头，支持数字和短横线，如 lab-proxy）" : "Enter a lowercase ASCII ID (a-z, 0-9, -, e.g. lab-proxy)",
                    ),
                    customIdInvalid && h("div", { className: "oq-m-field-hint", "data-tone": "warn" },
                      zh ? "仅支持小写字母开头及小写字母、数字、短横线" : "Must start with a lowercase letter and use a-z, 0-9, or -",
                    ),
                    customIdBuiltinCollision && h("div", { className: "oq-m-field-hint", "data-tone": "warn" },
                      zh ? `「${customIdTrimmed}」是内置提供方标识，请更换其他标识` : `"${customIdTrimmed}" is reserved for a built-in provider; choose another ID`,
                    ),
                  ),
                  editor.isCustom && h("label", { className: "oq-m-field oq-m-field-wide" },
                    h("span", null, zh ? "接口协议" : "API Protocol"),
                    h("select", {
                      className: "oq-m-select",
                      value: editor.protocol,
                      onChange: (event) => {
                        const protocol = event.currentTarget.value;
                        setEditor((prev) => prev ? { ...prev, protocol } : prev);
                      },
                    },
                      h("option", { value: "openai-completions" }, "OpenAI Chat Completions"),
                      h("option", { value: "openai-responses" }, "OpenAI Responses"),
                      h("option", { value: "anthropic-messages" }, "Anthropic Messages"),
                    ),
                  ),
                  h("div", { className: "oq-m-field oq-m-field-wide" },
                    h("div", { className: "oq-m-field-label-row" },
                      h("span", null, zh ? "API 地址" : "API Base URL"),
                      h("div", { className: "oq-m-field-label-actions" },
                        urlCustomized && h("button", {
                          type: "button",
                          className: "oq-m-link-btn",
                          onClick: () => setEditor((prev) => prev ? { ...prev, baseURL: editorPreset.baseURL } : prev),
                        }, zh ? "恢复官方地址" : "Reset to official"),
                        editor.isBuiltin && !urlCustomized && h("span", { className: "oq-m-field-opt" },
                          zh ? "支持自定义代理" : "Proxy URL supported",
                        ),
                        !editor.isBuiltin && h("span", { className: "oq-m-field-opt" },
                          zh ? "填写基础地址（如 .../v1）" : "Base URL only (e.g. .../v1)",
                        ),
                      ),
                    ),
                    h("input", {
                      className: "oq-m-input oq-m-mono",
                      type: "url",
                      "aria-label": zh ? "API 地址" : "API Base URL",
                      placeholder: editorPreset?.baseURL || (editor.isBuiltin
                        ? (zh ? "留空使用官方默认地址，或填入代理地址" : "Leave blank for official URL, or enter proxy URL")
                        : "https://api.example.com/v1"),
                      value: editor.baseURL,
                      onChange: (event) => {
                        const baseURL = event.currentTarget.value;
                        setEditor((prev) => {
                          if (!prev) return prev;
                          const autoId = prev.isCustom && prev.mode === "create" && !prev.idTouched && !prev.displayName.trim()
                            ? slugifyFromUrl(baseURL)
                            : null;
                          return {
                            ...prev,
                            baseURL,
                            ...(autoId ? { providerId: autoId } : {}),
                          };
                        });
                      },
                    }),
                    urlSuffixHint && h("div", { className: "oq-m-field-hint", "data-tone": "warn" },
                      h("span", null, zh
                        ? `无需包含末尾的 ${urlSuffixHint.suffix}`
                        : `Do not include the trailing ${urlSuffixHint.suffix}`),
                      h("button", {
                        type: "button",
                        className: "oq-m-link-btn",
                        onClick: () => {
                          setEditor((prev) => prev ? { ...prev, baseURL: urlSuffixHint.suggested } : prev);
                          setEditorError(null);
                        },
                      }, zh ? `改为 ${urlSuffixHint.suggested}` : `Use ${urlSuffixHint.suggested}`),
                    ),
                    !urlSuffixHint && urlNeedsKeyAction && !editorError && h("div", { className: "oq-m-field-hint", "data-tone": "warn" },
                      h("span", null, zh
                        ? "地址已修改，系统不会复用旧密钥；保存前请更换密钥或先清除已存密钥"
                        : "URL changed; stored keys are not reused across endpoints. Replace or clear the saved key before saving"),
                    ),
                  ),
                  h("div", { className: "oq-m-field oq-m-field-wide" },
                    h("div", { className: "oq-m-field-label-row" },
                      h("span", null, zh ? "API 密钥" : "API Key"),
                      h("div", { className: "oq-m-field-label-actions" },
                        editor.hasSavedKey && !editor.clearSavedKey && h("span", { className: "oq-m-pill", "data-tone": "ok" },
                          zh ? "已安全保存" : "Saved securely",
                        ),
                        editor.hasSavedKey && editor.clearSavedKey && h("span", { className: "oq-m-pill", "data-tone": "warn" },
                          zh ? "保存后将清除" : "Will be cleared on save",
                        ),
                        editor.hasSavedKey && editor.clearSavedKey && h("button", {
                          type: "button",
                          className: "oq-m-link-btn",
                          onClick: () => setEditor((prev) => prev ? { ...prev, clearSavedKey: false, replacingKey: false, keyDraft: "", showKeyDraft: false } : prev),
                        }, zh ? "撤销清除" : "Undo"),
                        editor.hasSavedKey && editor.replacingKey && h("button", {
                          type: "button",
                          className: "oq-m-link-btn",
                          onClick: () => setEditor((prev) => prev ? { ...prev, replacingKey: false, keyDraft: "", showKeyDraft: false } : prev),
                        }, zh ? "保留原密钥" : "Keep saved key"),
                        !editor.hasSavedKey && (editor.providerId === "ollama" || editor.isCustom || NON_BEARER_BUILTIN_PROVIDERS.has(editor.providerId)) && h("span", { className: "oq-m-field-opt" },
                          zh ? "可选" : "Optional",
                        ),
                        !editor.credWritable && h("span", { className: "oq-m-pill", "data-tone": "warn" },
                          zh ? "凭据库只读" : "Store read-only",
                        ),
                      ),
                    ),
                    showingSavedKeySummary
                      ? h("div", { className: "oq-m-saved-key-bar" },
                        h("div", { className: "oq-m-saved-key-copy" },
                          h("span", { className: "oq-m-dot", "data-state": "ready", "aria-hidden": "true" }),
                          h("span", null, zh ? "已安全保存在本机凭据库，不会回显明文" : "Stored securely on this device; never displayed in plain text"),
                        ),
                        h("div", { className: "oq-models-actions" },
                          editor.credWritable && h("button", {
                            type: "button",
                            className: "oq-m-btn",
                            onClick: () => setEditor((prev) => prev ? { ...prev, replacingKey: true, clearSavedKey: false, keyDraft: "", showKeyDraft: false } : prev),
                          }, zh ? "更换密钥" : "Replace Key"),
                          editor.credWritable && h("button", {
                            type: "button",
                            className: "oq-m-btn oq-m-btn-danger-ghost",
                            onClick: () => setEditor((prev) => prev ? { ...prev, clearSavedKey: true, replacingKey: false, keyDraft: "", showKeyDraft: false } : prev),
                          }, zh ? "清除密钥" : "Clear Key"),
                        ),
                      )
                      : h("div", { className: "oq-m-key-input-wrap" },
                        h("input", {
                          className: "oq-m-input oq-m-key-input",
                          type: editor.showKeyDraft ? "text" : "password",
                          "aria-label": zh ? "API 密钥" : "API Key",
                          autoComplete: "off",
                          spellCheck: false,
                          disabled: !editor.credWritable,
                          placeholder: !editor.credWritable
                            ? (zh ? "本机凭据库当前只读，无法在此写入新密钥" : "Credential store is read-only; cannot save a new key here")
                            : editor.hasSavedKey && editor.replacingKey
                              ? (zh ? "输入新的 API 密钥以覆盖已存密钥" : "Enter a new API key to replace the saved one")
                              : editor.hasSavedKey && editor.clearSavedKey
                                ? (zh ? "留空将在保存后清除密钥，或直接输入新密钥" : "Leave blank to clear on save, or enter a new key")
                                : NON_BEARER_BUILTIN_PROVIDERS.has(editor.providerId)
                                  ? (zh ? "如使用 AWS / 云平台环境变量或本机凭据链可留空" : "Leave blank if using cloud SDK / environment credentials")
                                  : editor.providerId === "ollama" || editor.isCustom
                                    ? (zh ? "本地服务可留空，需要鉴权时填入 API 密钥" : "Optional for local servers, or enter API key")
                                    : (zh ? "输入 API 密钥（仅保存于本机凭据库，不写入配置文件）" : "Enter API key (stored securely on this device)"),
                          value: editor.keyDraft,
                          onChange: (event) => {
                            const keyDraft = event.currentTarget.value;
                            setEditor((prev) => prev ? {
                              ...prev,
                              keyDraft,
                              ...(keyDraft ? { clearSavedKey: false } : {}),
                            } : prev);
                          },
                        }),
                        h("button", {
                          type: "button",
                          className: "oq-m-key-toggle",
                          "aria-label": editor.showKeyDraft
                            ? (zh ? "隐藏输入的 API 密钥" : "Hide entered API key")
                            : (zh ? "显示输入的 API 密钥" : "Show entered API key"),
                          "aria-pressed": editor.showKeyDraft ? "true" : "false",
                          onClick: () => setEditor((prev) => prev ? { ...prev, showKeyDraft: !prev.showKeyDraft } : prev),
                        },
                          h(EyeIcon, { visible: editor.showKeyDraft }),
                          h("span", null, editor.showKeyDraft ? (zh ? "隐藏" : "Hide") : (zh ? "显示" : "Show")),
                        ),
                      ),
                  ),
                ),

                // Fetch models & connectivity check bar
                h("div", { className: "oq-models-probe-bar" },
                  editorSupportsLive
                    ? h("button", {
                      type: "button",
                      className: "oq-m-btn",
                      disabled: probeState.busy || busy,
                      onClick: () => { void runDiscover(false); },
                    }, probeState.busy
                      ? (zh ? "正在检测并获取…" : "Fetching…")
                      : (zh ? "获取可用模型并测连" : "Fetch Models & Test"))
                    : editor.isBuiltin
                      ? h("button", {
                        type: "button",
                        className: "oq-m-btn",
                        disabled: probeState.busy || busy,
                        onClick: () => { void runDiscover(true); },
                      }, probeState.busy
                        ? (zh ? "正在加载目录…" : "Loading catalog…")
                        : (zh ? "加载官方模型目录" : "Load Official Model Catalog"))
                      : h("span", { className: "oq-m-probe-hint" },
                        zh ? "Anthropic 协议不提供自动模型列表，请在下方手动添加模型 ID" : "Anthropic protocol has no listing endpoint; add model IDs manually below",
                      ),
                  editorSupportsLive && editor.isBuiltin && h("button", {
                    type: "button",
                    className: "oq-m-link-btn",
                    disabled: probeState.busy || busy,
                    onClick: () => { void runDiscover(true); },
                  }, zh ? "加载官方目录" : "Load official catalog"),
                  probeState.message && h("span", {
                    className: "oq-m-probe-status",
                    "data-tone": probeState.tone || "info",
                    role: "status",
                  }, probeState.message),
                ),

                // Model checklist + manual model ID
                h("div", { className: "oq-models-catalog-box" },
                  h("div", { className: "oq-models-catalog-head" },
                    h("span", { className: "oq-models-catalog-title" },
                      editor.isBuiltin && editor.selectedIds.size === 0
                        ? (zh
                          ? (editor.catalogModelCount > 0 ? `可用模型（全部官方模型 · ${editor.catalogModelCount}）` : "可用模型（保存后使用全部官方模型）")
                          : (editor.catalogModelCount > 0 ? `Models (all ${editor.catalogModelCount} official)` : "Models (all official on save)"))
                        : (zh ? `可用模型（已选 ${editor.selectedIds.size}）` : `Models (${editor.selectedIds.size} selected)`),
                    ),
                    editor.candidates.length > 0 && h("div", { className: "oq-models-catalog-tools" },
                      h("button", {
                        type: "button",
                        className: "oq-m-link-btn",
                        onClick: () => setEditor((prev) => {
                          if (!prev) return prev;
                          const next = new Set(prev.selectedIds);
                          for (const item of filteredCandidates) next.add(item.id);
                          return { ...prev, selectedIds: next };
                        }),
                      }, isSearching ? (zh ? "全选筛选" : "Select filtered") : (zh ? "全选" : "Select all")),
                      h("button", {
                        type: "button",
                        className: "oq-m-link-btn",
                        onClick: () => setEditor((prev) => {
                          if (!prev) return prev;
                          if (!isSearching) return { ...prev, selectedIds: new Set() };
                          const next = new Set(prev.selectedIds);
                          for (const item of filteredCandidates) next.delete(item.id);
                          return { ...prev, selectedIds: next };
                        }),
                      }, isSearching ? (zh ? "取消筛选" : "Unselect filtered") : (zh ? "清空" : "Clear")),
                      isSearching && hiddenSelectedCount > 0 && h("button", {
                        type: "button",
                        className: "oq-m-link-btn",
                        onClick: () => setEditor((prev) => prev ? { ...prev, selectedIds: new Set() } : prev),
                      }, zh ? "清空全部" : "Clear all"),
                    ),
                  ),
                  editor.candidates.length > 6 && h("input", {
                    className: "oq-m-input oq-m-search",
                    type: "search",
                    "aria-label": zh ? "筛选模型" : "Filter models",
                    placeholder: zh ? "筛选模型名称或 ID…" : "Filter models…",
                    value: modelSearch,
                    onChange: (event) => setModelSearch(event.currentTarget.value),
                  }),
                  filteredCandidates.length > 0
                    ? h("div", { className: "oq-models-checklist" },
                      ...filteredCandidates.map((m) => {
                        const selected = editor.selectedIds.has(m.id);
                        const ctxBadge = formatTokenCount(m.contextWindow);
                        const maxBadge = formatTokenCount(m.maxTokens);
                        const ctxTitle = ctxBadge
                          ? (maxBadge
                            ? (zh ? `上下文 ${ctxBadge} · 最大输出 ${maxBadge}` : `Context ${ctxBadge} · Max output ${maxBadge}`)
                            : (zh ? `上下文 ${ctxBadge}` : `Context ${ctxBadge}`))
                          : undefined;
                        return h("div", {
                          key: m.id,
                          className: "oq-model-check-item",
                          "data-selected": selected ? "true" : "false",
                          "data-model-id": m.id,
                        },
                          h("label", { className: "oq-model-check-label" },
                            h("input", {
                              type: "checkbox",
                              checked: selected,
                              onChange: () => toggleModelSelection(m.id),
                            }),
                            h("span", { className: "oq-model-check-main" },
                              h("span", { className: "oq-model-check-id", title: m.id }, m.id),
                              m.name && m.name !== m.id && h("span", { className: "oq-model-check-name", title: m.name }, m.name),
                            ),
                            (ctxBadge || m.manual) && h("span", { className: "oq-model-check-meta" },
                              ctxBadge && h("span", { className: "oq-model-check-ctx", title: ctxTitle }, ctxBadge),
                              m.manual && h("span", { className: "oq-model-check-tag" }, zh ? "手动" : "Custom"),
                            ),
                          ),
                          m.manual && h("button", {
                            type: "button",
                            className: "oq-model-check-remove",
                            "aria-label": zh ? `移除手动模型 ${m.id}` : `Remove manual model ${m.id}`,
                            onClick: () => removeManualModel(m.id),
                          }, "×"),
                        );
                      }),
                    )
                    : h("p", { className: "oq-models-empty-hint" },
                      editor.candidates.length > 0 && isSearching
                        ? (zh ? `未找到匹配「${modelSearch.trim()}」的模型，可在下方直接手动添加` : `No models match "${modelSearch.trim()}"; add it manually below`)
                        : editor.isBuiltin
                          ? (editor.mode === "edit" && editor.catalogModelCount > 0
                            ? (zh
                              ? `当前已启用全部官方模型（共 ${editor.catalogModelCount} 个）。直接保存将保持全部启用；如需仅保留部分模型，可点击上方按钮筛选勾选。`
                              : `All ${editor.catalogModelCount} official models are currently enabled. Save directly to keep all, or load the catalog above to pick a subset.`)
                            : (zh
                              ? (editorSupportsLive
                                ? "点击上方按钮获取并勾选指定模型，或直接保存以启用该提供方的全部官方模型。"
                                : "点击上方「加载官方模型目录」勾选指定模型，或直接保存以启用该提供方的全部官方模型。")
                              : (editorSupportsLive
                                ? "Fetch models above to pick a subset, or save directly to use all official models."
                                : "Load the official model catalog above to pick a subset, or save directly to use all official models.")))
                          : editorSupportsLive
                            ? (zh ? "点击上方「获取可用模型并测连」，或在下方直接输入模型 ID。" : "Fetch available models above, or enter a model ID below.")
                            : (zh ? "请在下方直接输入模型 ID 并点击「添加」。" : "Enter a model ID below and click Add."),
                    ),
                  h("div", { className: "oq-models-manual-row" },
                    h("input", {
                      className: "oq-m-input oq-m-mono",
                      type: "text",
                      "aria-label": zh ? "手动添加模型 ID" : "Add model ID manually",
                      placeholder: zh ? "手动添加模型 ID（如 deepseek-reasoner、qwen2.5:14b）" : "Add model ID manually (e.g. deepseek-reasoner)",
                      value: manualModelInput,
                      onChange: (event) => setManualModelInput(event.currentTarget.value),
                      onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); addManualModel(); } },
                    }),
                    h("button", { type: "button", className: "oq-m-btn", disabled: !manualModelInput.trim(), onClick: addManualModel }, zh ? "添加" : "Add"),
                  ),
                ),

                // Footer save actions
                h("div", { className: "oq-models-editor-foot" },
                  h("label", { className: "oq-m-default-check" },
                    h("input", {
                      type: "checkbox",
                      checked: editor.setAsDefault,
                      onChange: (event) => {
                        const checked = event.currentTarget.checked;
                        setEditor((prev) => prev ? { ...prev, setAsDefault: checked } : prev);
                      },
                    }),
                    h("span", null, zh ? "保存后设为默认模型" : "Set as default model after saving"),
                  ),
                  h("div", { className: "oq-models-actions" },
                    h("button", { type: "button", className: "oq-m-btn", disabled: busy, onClick: () => closeEditor(true) }, zh ? "取消" : "Cancel"),
                    h("button", { type: "button", className: "oq-m-btn oq-m-btn-primary", disabled: busy || !writable, onClick: () => { void saveEditor(); } },
                      saveBusy ? (zh ? "保存中…" : "Saving…") : (zh ? "保存" : "Save")),
                  ),
                ),
              ),
            );
          }

          scope.effect(() => scope.slots.register({
            name: "settings.section",
            id: "models",
            order: 10,
            priority: -1000,
            label: () => String(scope.locale.getSnapshot()?.active ?? "").toLowerCase().startsWith("zh") ? "模型" : "Models",
          }, OpenQuantumModelsSection), "openquantum: models settings section");
        });
        return () => fiber.dispose();
      });
    }

    const inject = ["slots"];

    function apply(ctx) {
      if (globalThis.document?.querySelector('meta[name="openquantum-minimal-ui"][content="true"]')) {
        showModelSetupHint(ctx);
      }
      if (globalThis.document?.querySelector('meta[name="openquantum-minimal-settings"][content="true"]')) {
        installMinimalSettings(ctx);
      }
      installOpenQuantumModelsSection(ctx);
      installOqModeLauncher(ctx);
      ctx.slots.inject("sidebar.brand.mark", () =>
        ctx.slots.inject("sidebar.brand.name", function* () {
          yield ctx.slots.register(
            { name: "sidebar.brand.mark", priority: -1000 },
            OpenQuantumBrandMark,
          );
          yield ctx.slots.register(
            { name: "sidebar.brand.name", priority: -1000 },
            OpenQuantumBrandName,
          );
        }),
      );
      ctx.slots.inject("conversation.hero.brand.mark", () =>
        ctx.slots.register(
          { name: "conversation.hero.brand.mark", priority: -1000 },
          OpenQuantumBrandMark,
        ),
      );
      ctx.slots.inject("settings.onboarding", () =>
        ctx.slots.register(
          {
            name: "settings.onboarding",
            id: "welcome-notice",
            order: -1000,
            priority: -1000,
          },
          SuppressUpstreamDeveloperNotice,
        ),
      );
    }

    pluginModule.exports.apply = apply;
    pluginModule.exports.inject = inject;
    return pluginModule.exports;
  },
});
