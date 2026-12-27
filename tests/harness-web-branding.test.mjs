import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { Context } from "@deepseek-ai/cordis";

import {
  apply,
  brandHarnessIndex,
} from "../packages/openquantum-web-branding/index.mjs";
import { OPENQUANTUM_BRAND } from "../packages/openquantum-web-branding/identity.mjs";
import { SUITE_TOP_LEVEL_SKILLS } from "../src/skill-suite/runtime/installer.mjs";

const HARNESS_INDEX = `<!doctype html>
<html>
  <head>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <title>DeepSeek Harness</title>
  </head>
  <body><div id="root"></div></body>
</html>`;

test("brands the official Harness index without replacing its application shell", () => {
  const branded = brandHarnessIndex(HARNESS_INDEX);

  assert.match(branded, /<title>OpenQuantum<\/title>/);
  assert.match(branded, /data-openquantum-branding/);
  assert.match(branded, /\.oq-brand-name/);
  assert.match(branded, /\.oq-brand-mark/);
  assert.match(branded, /\[data-slot="sidebar"\] button > svg\[viewBox="0 0 182 24"\] \{ visibility: hidden; \}/);
  assert.match(branded, /\[data-phase="hero"\] span > svg\[viewBox="0 0 23.16 17.04"\] \{ visibility: hidden; \}/);
  assert.doesNotMatch(branded, /content: "OQ"/);
  assert.match(branded, /name="application-name" content="OpenQuantum"/);
  assert.match(branded, /name="theme-color" content="#061f38"/);
  assert.match(branded, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(branded, /rel="apple-touch-icon" sizes="192x192"/);
  assert.match(branded, /src="\/openquantum-branding\.js"/);
  assert.match(branded, /<div id="root"><\/div>/);
  assert.match(branded, /href="\/favicon\.svg"/);
  assert.equal(brandHarnessIndex(branded), branded);
});

test("narrow settings keep native navigation and give translated content its own row", async () => {
  const branded = brandHarnessIndex(HARNESS_INDEX);
  const require = createRequire(new URL("../node_modules/@deepseek-ai/dsh-web-app/package.json", import.meta.url));
  const manifest = require.resolve("@deepseek-ai/dsh-client-ui-settings-general/package.json");
  const native = await readFile(manifest.replace(/package\.json$/, "lib/client.js"), "utf8");
  assert.match(native, /role: "dialog"/);
  assert.match(native, /"aria-modal": "true"/);
  assert.match(native, /"aria-current": row\.id === active/);
  assert.match(native, /renderSlot\("settings\.general\.item"/);
  assert.match(branded, /@media \(max-width: 600px\)/);
  assert.match(branded, /\[data-sidebar-collapsed\] > div:has\(> \[data-slot="sidebar"\]\):has\(\[role="dialog"\]\[aria-modal="true"\]\) \{\s*z-index: 1000;/);
  assert.match(branded, /\[role="dialog"\]\[aria-modal="true"\]:has\(> nav \[aria-current\]\) \{\s*flex-direction: column;/);
  assert.match(branded, /\[aria-modal="true"\]:has\(> nav \[aria-current\]\) > nav > div:last-child \{\s*flex-direction: row;/);
  assert.match(branded, /\[data-slot="settings\.general\.item"\] > div:has\(> span > button\[aria-haspopup="menu"\]\)/);
  assert.doesNotMatch(branded, /VOzbGW_|hVGvvW_/, "do not couple the adaptation to generated CSS class hashes");
});

test("registers one canonical brand across the Harness Web surfaces", async () => {
  let transform;
  const routes = [];
  const effectLabels = [];
  const dispose = () => {};
  const ctx = {
    webServer: {
      tapIndex(nextTransform) {
        transform = nextTransform;
        return dispose;
      },
      register(route) {
        routes.push(route);
        return dispose;
      },
    },
    effect(register, label) {
      effectLabels.push(label);
      assert.equal(register(), dispose);
    },
  };

  apply(ctx);

  assert.deepEqual(effectLabels, [
    "openquantum: native Harness Web branding",
    "openquantum: favicon",
    "openquantum: brand mark",
    "openquantum: inverse brand mark",
    "openquantum: brand lockup",
    "openquantum: inverse brand lockup",
    "openquantum: app icon",
    "openquantum: large app icon",
    "openquantum: web manifest",
    "openquantum: product copy",
  ]);
  assert.equal(typeof transform, "function");
  assert.match(transform(HARNESS_INDEX), /<title>OpenQuantum<\/title>/);
  assert.deepEqual(
    routes.map((route) => route.path),
    [
      "/favicon.svg",
      "/openquantum/mark.svg",
      "/openquantum/mark-inverse.svg",
      "/openquantum/lockup.svg",
      "/openquantum/lockup-inverse.svg",
      "/openquantum/icon-192.png",
      "/openquantum/icon-512.png",
      "/manifest.webmanifest",
      "/openquantum-branding.js",
    ],
  );

  const responses = new Map();
  for (const route of routes) {
    let status;
    let headers;
    let body;
    route.handler(
      { method: "GET" },
      {
        writeHead(nextStatus, nextHeaders) {
          status = nextStatus;
          headers = nextHeaders;
        },
        end(value = "") {
          body = value;
        },
      },
    );
    responses.set(route.path, { body, headers, status });
  }

  const sourceMark = await readFile(
    new URL(
      "../packages/openquantum-web-branding/assets/mark.svg",
      import.meta.url,
    ),
    "utf8",
  );
  assert.equal(responses.get("/favicon.svg").body, sourceMark);
  assert.equal(responses.get("/openquantum/mark.svg").body, sourceMark);
  assert.equal(
    responses.get("/openquantum/icon-192.png").headers["content-type"],
    "image/png",
  );
  const icon = responses.get("/openquantum/icon-192.png").body;
  assert(Buffer.isBuffer(icon));
  assert.equal(icon.readUInt32BE(16), 192);
  assert.equal(icon.readUInt32BE(20), 192);
  const largeIcon = responses.get("/openquantum/icon-512.png").body;
  assert(Buffer.isBuffer(largeIcon));
  assert.equal(largeIcon.readUInt32BE(16), 512);
  assert.equal(largeIcon.readUInt32BE(20), 512);

  const manifest = JSON.parse(responses.get("/manifest.webmanifest").body);
  assert.equal(manifest.name, OPENQUANTUM_BRAND.name);
  assert.equal(manifest.short_name, OPENQUANTUM_BRAND.name);
  assert.equal(manifest.description, OPENQUANTUM_BRAND.tagline.zh);
  assert.equal(manifest.theme_color, OPENQUANTUM_BRAND.colors.ink);
  assert.deepEqual(
    manifest.icons.map((iconEntry) => iconEntry.src),
    [
      OPENQUANTUM_BRAND.mark.icon192Path,
      OPENQUANTUM_BRAND.mark.icon512Path,
      OPENQUANTUM_BRAND.mark.svgPath,
    ],
  );

  const copyRoute = routes.find(
    (route) => route.path === "/openquantum-branding.js",
  );
  assert(copyRoute);
  let body = "";
  copyRoute.handler(
    { method: "GET" },
    {
      writeHead(status, headers) {
        assert.equal(status, 200);
        assert.equal(headers["content-type"], "text/javascript; charset=utf-8");
      },
      end(value = "") {
        body = value;
      },
    },
  );
  assert.match(body, /量子计算，就在指尖/);
  assert.match(body, /Quantum computing, right at your fingertips/);
  assert.match(body, /配置提供方的 API 地址和凭据/);
  assert.match(body, /Configure each provider endpoint and credential/);
  assert.match(body, /连接与模型设置/);
  assert.match(body, /details\.open = true/);
  assert.match(body, /heroPreviewLabels/);
  assert.match(body, /parent\.remove\(\)/);
});

test("keeps the repository brand name, tagline and mark aligned", async () => {
  const [readme, preset, mark] = await Promise.all([
    readFile(new URL("../README.md", import.meta.url), "utf8"),
    readFile(
      new URL(
        "../runtime/openquantum/agent-presets/openquantum/preset.yml",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../packages/openquantum-web-branding/assets/mark.svg",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  assert.match(
    readme,
    /<h1 align="center">\s*<picture>\s*<source media="\(prefers-color-scheme: dark\)" srcset="\.\/packages\/openquantum-web-branding\/assets\/lockup-inverse\.svg" \/>\s*<img src="\.\/packages\/openquantum-web-branding\/assets\/lockup\.svg"[^>]*alt="OpenQuantum"[^>]*\/>\s*<\/picture>\s*<\/h1>/,
  );
  assert.ok(
    readme.includes(OPENQUANTUM_BRAND.tagline.zh),
    "README must include the canonical Chinese brand tagline",
  );
  assert.match(
    readme,
    /packages\/openquantum-web-branding\/assets\/lockup\.svg/,
  );
  assert.match(preset, /^name: OpenQuantum$/m);
  assert.match(mark, /<title id="title">OpenQuantum<\/title>/);
  assert.match(mark, /OpenQuantum OQ 标记/);
  assert.equal(OPENQUANTUM_BRAND.name, "OpenQuantum");
  assert.equal(OPENQUANTUM_BRAND.tagline.zh, "量子计算，就在指尖");
});

test("replaces the upstream developer notice through the native onboarding slot", async () => {
  const [manifestText, bundlePatch, client] = await Promise.all([
    readFile(
      new URL("../packages/openquantum-web-branding/package.json", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../packages/openquantum-web-branding/cordis.patch.yml",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL("../packages/openquantum-web-branding/client.js", import.meta.url),
      "utf8",
    ),
  ]);
  const manifest = JSON.parse(manifestText);

  assert.equal(manifest.exports["./client"], "./client.js");
  assert.equal(manifest.dsh.bundle.patch, "./cordis.patch.yml");
  assert.equal(manifest.dsh.client.platform, "web");
  assert.deepEqual(manifest.dsh.client.inject, [
    "@deepseek-ai/dsh-client-ui-renderer",
    "@deepseek-ai/dsh-client-ui-sidebar",
    "@deepseek-ai/dsh-client-ui-conversation",
    "@deepseek-ai/dsh-client-ui-settings",
  ]);
  assert.equal(manifest.private, undefined);
  assert.equal(manifest.dependencies, undefined);
  assert.match(bundlePatch, /name: '@openquantum\/harness-web-branding'/);
  assert.match(client, /settings\.onboarding/);
  assert.match(client, /id: "welcome-notice"/);
  assert.match(client, /priority: -1000/);
  assert.match(client, /return null/);
  assert.doesNotMatch(client, /localStorage|sessionStorage/);
});

test("renders the canonical sidebar name and shared hero mark through native brand slots", async () => {
  const client = await readFile(
    new URL("../packages/openquantum-web-branding/client.js", import.meta.url),
    "utf8",
  );
  let plugin;
  runInNewContext(client, {
    __ModuleLoader__: {
      load({ factory }) {
        plugin = factory((name) => {
          assert.equal(name, "react");
          return {
            createElement(type, props, ...children) {
              return { type, props, children };
            },
          };
        });
      },
    },
  });
  const slots = new Map();
  plugin.apply({
    slots: {
      inject(_name, register) {
        const result = register();
        if (result?.[Symbol.iterator]) Array.from(result);
      },
      register(entry, component) {
        slots.set(entry.name, { entry, component });
        return () => {};
      },
    },
  });

  for (const name of ["sidebar.brand.mark", "sidebar.brand.name"]) {
    assert(slots.has(name), `missing brand occupant: ${name}`);
    assert(slots.get(name).entry.priority < 0, "must precede the official brand occupant");
  }
  const name = slots.get("sidebar.brand.name").component();
  assert.equal(name.type, "span");
  assert.equal(name.children.join(""), OPENQUANTUM_BRAND.name);
  for (const size of [24, 32]) {
    const mark = slots.get("sidebar.brand.mark").component({ size });
    assert.equal(mark.type, "img");
    assert.equal(mark.props.src, OPENQUANTUM_BRAND.mark.svgPath);
    assert.equal(mark.props.width, size);
    assert.equal(mark.props.height, size);
  }
  const hero = slots.get("conversation.hero.brand.mark").component({
    size: 34,
    className: "host-hero-mark",
  });
  assert.equal(hero.props.src, OPENQUANTUM_BRAND.mark.svgPath);
  assert.equal(hero.props.width, 34);
  assert.equal(hero.props.height, 34);
  assert.equal(hero.props.className, "oq-brand-mark host-hero-mark");
  assert.equal(slots.get("settings.onboarding").component(), null);
});

test("fails loudly if a future Harness shell no longer has an HTML head", () => {
  assert.throws(
    () => brandHarnessIndex("<main>missing head</main>"),
    /requires a Harness HTML head/,
  );
});

test("Desktop empty model hint restores the native selector on configuration, failure and disposal", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const slots = new Map(), listeners = new Map(), pending = [], effects = [], directories = [];
  let plugin;
  const locale = { active: "zh" };
  let activeProvider = false;
  runInNewContext(client, {
    document: { querySelector: () => ({}) },
    __ModuleLoader__: { load({ factory }) {
      plugin = factory(() => ({
        createElement: (type, props, ...children) => ({ type, props, children }),
        useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      }));
    } },
  });
  const on = (event, callback) => { listeners.set(event, callback); return () => listeners.delete(event); };
  const ctx = {
    slots: {
      inject(_name, register) { if (_name === "sidebar.settings") return () => {}; const result = register(); if (result?.[Symbol.iterator]) Array.from(result); },
      register(entry, component) { slots.set(entry.name, sessionId => component(entry.inject?.(sessionId))); return () => slots.delete(entry.name); },
    },
    inject(_names, register) { register(ctx); return { dispose() {} }; },
    effect(register) { effects.push(register()); },
    on,
    locale: { subscribe: () => () => {}, getSnapshot: () => locale },
    modelDirectories: { directoryFor: sessionId => directories.push(sessionId) },
    sessions: { subagentAddress: sessionId => sessionId === "child" ? {} : undefined },
    remote: { $on: on },
    connection: { api: { llm: { models: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
      providers: async () => ({ ok: true, value: { providers: activeProvider ? [{ active: true }] : [] } }),
    } } },
  };
  const hint = () => slots.get("conversation.input.model");
  const empty = { ok: true, value: { groups: [], failures: [] } };
  const configured = { ok: true, value: { groups: [{ provider: "user-provider", models: [] }], failures: [] } };
  plugin.apply(ctx);
  pending.shift().resolve(empty);
  await new Promise(setImmediate);
  assert.match(hint()("fresh-session").children.join(""), /请在设置/);
  assert.deepEqual(directories, ["fresh-session"]);
  assert.equal(hint()("child"), null);
  assert.deepEqual(directories, ["fresh-session"]);
  locale.active = "en";
  assert.match(hint()().children.join(""), /Settings → Models/);

  activeProvider = true;
  const unadvertisedRead = listeners.get("settings/document-updated")();
  pending.shift().resolve(empty);
  await unadvertisedRead;
  assert.equal(hint(), undefined, "an active route without advertised models retains the native selector");
  activeProvider = false;

  const configuredRead = listeners.get("settings/document-updated")();
  pending.shift().resolve(configured);
  await configuredRead;
  assert.equal(hint(), undefined);

  const oldRead = listeners.get("llm/adapters-updated")();
  const old = pending.shift();
  const freshRead = listeners.get("credentials/updated")();
  pending.shift().resolve(configured);
  await freshRead;
  old.resolve(empty);
  await oldRead;
  assert.equal(hint(), undefined, "an older response must not hide the configured selector");

  for (const result of [empty, { ok: true, value: { groups: [], failures: [{ provider: "broken" }] } }, empty, { ok: false }]) {
    const read = listeners.get("settings/document-updated")();
    pending.shift().resolve(result);
    await read;
    assert.equal(Boolean(hint()), result === empty);
  }
  const read = listeners.get("settings/document-updated")();
  pending.shift().resolve(empty);
  await read;
  listeners.get("connection/reset")();
  assert.equal(hint(), undefined, "reconnect immediately clears previous Host state");
  pending.shift().reject(new Error("offline"));
  await new Promise(setImmediate);
  assert.equal(hint(), undefined);

  const lateRead = listeners.get("settings/document-updated")();
  effects.forEach(dispose => dispose());
  pending.shift().resolve(empty);
  await lateRead;
  assert.equal(hint(), undefined);
  assert.equal(listeners.size, 0);
});

test("Desktop empty model hint handles wrapped DSH { rpcId, result } envelopes cleanly", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const slots = new Map();
  const listeners = new Map();
  const effects = [];
  let plugin;
  const locale = { active: "zh-CN" };
  let modelsEnvelope = { rpcId: "rpc-1", result: { ok: true, value: { groups: [], failures: [] } } };
  let providersEnvelope = { rpcId: "rpc-2", result: { ok: true, value: { providers: [] } } };

  runInNewContext(client, {
    document: { querySelector: () => ({}) },
    __ModuleLoader__: {
      load({ factory }) {
        plugin = factory(() => ({
          createElement: (type, props, ...children) => ({ type, props, children }),
          useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
        }));
      },
    },
  });

  const on = (event, callback) => {
    listeners.set(event, callback);
    return () => listeners.delete(event);
  };
  const ctx = {
    slots: {
      inject(name, register) {
        if (name !== "conversation.input.model") return () => {};
        const result = register();
        if (result?.[Symbol.iterator]) Array.from(result);
      },
      register(entry, component) {
        slots.set(entry.name, (sessionId) => component(entry.inject?.(sessionId)));
        return () => slots.delete(entry.name);
      },
    },
    inject(_names, register) { register(ctx); return { dispose() {} }; },
    effect(register) { effects.push(register()); },
    on,
    locale: { subscribe: () => () => {}, getSnapshot: () => locale },
    modelDirectories: { directoryFor: () => {} },
    sessions: { subagentAddress: () => undefined },
    remote: { $on: on },
    connection: {
      api: {
        llm: {
          models: async () => modelsEnvelope,
          providers: async () => providersEnvelope,
        },
      },
    },
  };

  plugin.apply(ctx);
  await new Promise(setImmediate);

  const hintNode = slots.get("conversation.input.model")?.("session-1");
  assert.ok(hintNode, "wrapped empty catalog/providers envelopes must show the empty-model hint");
  assert.equal(hintNode.props.className, "oq-model-setup-hint");
  assert.match(hintNode.children.join(""), /请在设置 → 模型中添加模型/);

  // Configuring a provider immediately hides the hint
  providersEnvelope = { rpcId: "rpc-3", result: { ok: true, value: { providers: [{ provider: "deepseek", active: true }] } } };
  await listeners.get("settings/document-updated")();
  assert.equal(slots.get("conversation.input.model"), undefined, "active provider in wrapped envelope must hide hint immediately");

  // Back to empty shows hint again; wrapped model group hides it
  providersEnvelope = { rpcId: "rpc-4", result: { ok: true, value: { providers: [] } } };
  await listeners.get("settings/document-updated")();
  assert.ok(slots.get("conversation.input.model"), "returning to empty catalog restores hint");

  modelsEnvelope = { rpcId: "rpc-5", result: { ok: true, value: { groups: [{ provider: "ollama", models: [{ id: "qwen2.5:14b" }] }], failures: [] } } };
  await listeners.get("llm/adapters-updated")();
  assert.equal(slots.get("conversation.input.model"), undefined, "non-empty wrapped groups must hide hint");

  // Failed wrapped envelope keeps native selector (hides hint)
  modelsEnvelope = { rpcId: "rpc-6", result: { ok: false, error: { message: "unavailable" } } };
  await listeners.get("settings/document-updated")();
  assert.equal(slots.get("conversation.input.model"), undefined);

  effects.forEach((dispose) => dispose());
});

test("native Cordis disposes and remounts the model hint with its slot declaration", async t => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  let plugin, registerSlot;
  runInNewContext(client, {
    document: { querySelector: () => ({}) },
    __ModuleLoader__: { load({ factory }) { plugin = factory(() => ({})); } },
  });
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  const listeners = new Map(), pending = [], slots = new Set();
  const remote = {
    $on(event, callback) { listeners.set(event, callback); return () => listeners.delete(event); },

  };
  ctx.provide("remote", remote);
  ctx.provide("connection", { api: { llm: { models: () => new Promise(resolve => pending.push(resolve)), providers: async () => ({ ok: true, value: { providers: [] } }) } } });
  ctx.provide("locale", {});
  ctx.provide("modelDirectories", {});
  ctx.provide("sessions", {});
  ctx.provide("slots", {
    inject(name, register) {
      if (name === "conversation.input.model") registerSlot = register;
      return () => {};
    },
    register(entry) { slots.add(entry.name); return () => slots.delete(entry.name); },
  });
  plugin.apply(ctx);
  const empty = { ok: true, value: { groups: [], failures: [] } };
  for (let mount = 0; mount < 2; mount++) {
    // The pinned SlotRegistry uses this actual effect boundary for each declaration.
    const dispose = ctx.effect(registerSlot);
    await dispose;
    await new Promise(setImmediate);
    assert.equal(listeners.size, 3);
    pending.shift()(empty);
    await new Promise(setImmediate);
    assert.ok(slots.has("conversation.input.model"));
    const lateRead = listeners.get("settings/document-updated")();
    await dispose();
    assert.equal(listeners.size, 0);
    assert.equal(slots.size, 0);
    pending.shift()(empty);
    await lateRead;
    assert.equal(slots.size, 0, "a late catalog cannot restore a disposed slot");
  }
});

test("only minimal Desktop composition enables the empty model hint", () => {
  for (const minimalUi of [false, true]) {
    let transform;
    apply({
      effect: register => register(),
      webServer: { tapIndex(fn) { transform = fn; return () => {}; }, register: () => () => {} },
    }, { minimalUi });
    const html = transform(HARNESS_INDEX);
    assert.equal(html.includes('name="openquantum-minimal-ui"'), minimalUi);
    assert.equal(transform(html), html);
  }
});

test("Desktop settings keeps native forms and the shared OpenQuantum section without upstream management pages", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const declarations = new Set(["sidebar.settings", "shell.overlay"]);
  const occupants = new Map(), pending = new Map(), forms = [];
  const nativeModels = { options: { id: "models", label: "Models" } };
  const hiddenSections = ["desktop", "plugins", "agents", "openquantum-channels"].map(id => ({ options: { id, label: id } }));
  const openquantum = { options: { id: "openquantum-capabilities", label: () => "OpenQuantum" } };
  const state = [];
  let hook = 0;
  const slots = {
    inject(name, register) {
      if (declarations.has(name)) return register();
      pending.set(name, register);
      return () => {};
    },
    register(options, component) {
      assert.ok(declarations.has(options.name), options.name);
      for (const child of Object.keys(options.children ?? {})) {
        assert.ok(!declarations.has(child), `duplicate child declaration: ${child}`);
        declarations.add(child);
        pending.get(child)?.();
      }
      occupants.set(options.name, { options, component });
      return () => occupants.delete(options.name);
    },
    subscribe: () => () => {}, getVersion: () => 1,
    entriesOfSlot: () => [occupants.get("settings.section"), nativeModels, openquantum, ...hiddenSections],
  };
  const react = {
    createElement: (type, props, ...children) => { assert.ok(type, "every component must exist"); return { type, props, children }; },
    Fragment: "fragment", useState: value => { const index = hook++; state[index] ??= value; return [state[index], next => { state[index] = next; }]; }, useRef: () => ({ current: null }),
    useEffect() {}, useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };
  let plugin;
  runInNewContext(client, {
    document: { querySelector: selector => selector.includes("minimal-settings") ? {} : null },
    __ModuleLoader__: { load({ factory }) {
      plugin = factory(name => name === "react" ? react : { Modal: "native-modal", IconSettingsOutline16: "native-icon" });
    } },
  });
  const scope = { slots, effect: fn => fn(),
    locale: { register: () => () => {}, bind: () => key => key, subscribe: () => () => {}, getSnapshot: () => ({ revision: 1 }) },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };
  plugin.apply(scope);
  const render = (entry, props = {}) => entry.component({ ...props, ...entry.options.children && {
    renderSlot(name, owner, options) {
      assert.ok(entry.options.children[name], `unauthorized child slot: ${name}`);
      forms.push({ name, owner, options });
      return "native-form";
    },
  } });
  const root = render(occupants.get("sidebar.settings"), { wide: true });
  const modal = root.children.find(child => child.type === "native-modal");
  const navigation = modal.children[0].children;
  assert.deepEqual(navigation.filter(child => child.type === "button").map(button => button.children[0]), ["general.nav", "Models", "OpenQuantum"]);
  assert.equal(navigation.find(child => child.type === "a").props.href, "https://github.com/xi-zhao/OpenQuantum/blob/main/THIRD_PARTY_NOTICES.md");
  assert.equal(modal.props.footer, undefined, "license navigation does not consume a second settings footer");
  assert.equal(forms[0].name, "settings.section");
  assert.equal(forms[0].options.only, "general");
  assert.equal(modal.children[1].props.className, "oq-settings-stage");
  assert.equal(modal.children[1].props["data-section"], "general");
  render(occupants.get("settings.section"));
  assert.equal(forms[1].name, "settings.general.item");
  assert.equal(typeof modal.props.onClose, "function");
  modal.children[0].children[2].props.onClick();
  hook = 0;
  render(occupants.get("sidebar.settings"), { wide: true });
  assert.equal(forms.at(-1).options.only, "openquantum-capabilities");
});


test("the pinned legacy brand adapter matches both shipped decorative marks", async () => {
  const require = createRequire(new URL("../node_modules/@deepseek-ai/dsh-web-app/package.json", import.meta.url));
  const source = async name => readFile(require.resolve(`${name}/package.json`).replace(/package\.json$/, "lib/client.js"), "utf8");
  const sidebar = await source("@deepseek-ai/dsh-client-ui-sidebar");
  const conversation = await source("@deepseek-ai/dsh-client-ui-conversation");
  const primitives = await readFile(require.resolve("@deepseek-ai/dsh-client-ui-primitives"), "utf8");
  assert.match(sidebar, /\.BrandWordmark/);
  assert.match(sidebar, /\.FishLogo/);
  assert.match(primitives, /viewBox: "0 0 182 24"/);
  assert.match(primitives, /viewBox: "0 0 23.16 17.04"/);
  assert.match(conversation, /\.FishLogo/);
  assert.match(conversation, /"data-phase":/);
});

test("OpenQuantum brand theme overrides DSH light and dark semantic tokens without hash coupling", () => {
  const branded = brandHarnessIndex(HARNESS_INDEX);
  assert.match(branded, /html body \{[\s\S]*--dsw-alias-bg-base:\s*#f8fbfd/);
  assert.match(branded, /html body \{[\s\S]*--dsw-alias-brand-primary:\s*#0a2438/);
  assert.match(branded, /--dsw-static-deepseek-500:\s*#0b6d8a/);
  assert.match(branded, /html body\[data-ds-dark-theme\] \{[\s\S]*--dsw-alias-bg-base:\s*#0c141d/);
  assert.match(branded, /html body\[data-ds-dark-theme\] \{[\s\S]*--dsw-alias-brand-primary:\s*#dcecf5/);
  assert.match(branded, /\[data-phase="hero"\] svg\[viewBox="0 0 1051 468"\] ellipse/);
  assert.match(branded, /\.oq-mode-dock/);
  assert.match(branded, /\.oq-desktop-titlebar/);
  const navMatch = branded.match(/\.oq-settings-content > :has\(> \.oq-settings-nav\) \{[^}]*grid-template-columns: (\d+)px minmax\(0, 1fr\)/);
  assert.ok(navMatch, "minimal settings shell must keep a fixed-width nav rail");
  const navWidth = Number(navMatch[1]);
  assert.equal(navWidth, 224);
  assert.ok(950 - navWidth > 720, "1000px Desktop window (950px modal inner width) must keep embedded settings iframe wider than its 720px master-detail breakpoint");
  assert.match(branded, /\.oq-settings-stage:has\(\.oq-plugin-settings\) \{[^}]*padding: 0;/);
  assert.match(branded, /@media \(max-width: 680px\)/);
  assert.doesNotMatch(branded, /wSkVaW_|uV2eYG_|VOzbGW_|hVGvvW_/, "must not couple to hashed DSH CSS modules");
  assert.doesNotMatch(branded, /content:\s*"OQ"/);
});

test("Desktop titlebar renders OpenQuantum light/dark marks, wordmark and OQ pill", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const occupants = new Map();
  let plugin;
  runInNewContext(client, {
    document: { querySelector: selector => selector.includes("minimal-settings") ? {} : null },
    __ModuleLoader__: { load({ factory }) {
      plugin = factory(name => name === "react"
        ? { createElement: (type, props, ...children) => ({ type, props, children }) }
        : { Modal: "native-modal", IconSettingsOutline16: "native-icon" });
    } },
  });
  plugin.apply({
    slots: {
      inject(name, register) { if (name === "shell.overlay") return register(); return () => {}; },
      register(entry, component) { occupants.set(entry.id ?? entry.name, { entry, component }); return () => {}; },
    },
  });
  const titlebar = occupants.get("desktop-frame-titlebar").component();
  assert.equal(titlebar.props.className, "oq-desktop-titlebar");
  const pill = titlebar.children[0];
  assert.equal(pill.props.className, "oq-titlebar-pill");
  const imgs = pill.children.filter(child => child.type === "img");
  assert.deepEqual(imgs.map(img => img.props.src), [OPENQUANTUM_BRAND.mark.svgPath, OPENQUANTUM_BRAND.mark.inverseSvgPath]);
  const text = pill.children.filter(child => child.type === "span").map(span => span.children.join(""));
  assert.deepEqual(text, ["OpenQuantum", "OQ"]);
});

test("OQ hero launcher stays synced with canonical skills and updates composer draft via inputActions", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const locale = { active: "zh-CN" };
  let registered = null;
  let plugin;
  let focused = false;
  let selectionRange = null;
  runInNewContext(client, {
    document: {
      querySelector(selector) {
        if (selector.includes("textarea")) {
          return {
            focus() { focused = true; },
            setSelectionRange(start, end) { selectionRange = [start, end]; },
          };
        }
        return null;
      },
    },
    __ModuleLoader__: { load({ factory }) {
      plugin = factory(() => ({
        createElement: (type, props, ...children) => ({ type, props, children }),
        useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      }));
    } },
  });
  const ctx = {
    slots: {
      inject(name, register) {
        if (name === "conversation.input.dock") return register();
        return () => {};
      },
      register(entry, component) {
        registered = { entry, component };
        return () => { registered = null; };
      },
    },
    inject(_names, callback) { callback(ctx); return { dispose() {} }; },
    effect(fn) { return fn(); },
    locale: { subscribe: () => () => {}, getSnapshot: () => locale },
  };
  plugin.apply(ctx);
  assert.ok(registered, "must register OQ mode launcher in conversation.input.dock");
  assert.equal(registered.entry.id, "openquantum-oq-modes");
  assert.equal(registered.entry.order, -100);

  // Active (non-blank) session hides the hero launcher completely.
  assert.equal(registered.component({ session: { composerPhase: "active" }, input: { draft: "" } }), null);

  const drafts = [];
  const inputActions = { setDraft: text => drafts.push(text) };
  const treeZh = registered.component({ session: { composerPhase: "blank" }, input: { draft: "" }, inputActions });
  assert.equal(treeZh.props.className, "oq-mode-dock");
  const grid = treeZh.children.find(child => child.props?.className === "oq-mode-grid");
  const buttons = grid.children;
  assert.deepEqual(
    buttons.map(btn => btn.props["data-mode"]).sort(),
    [...SUITE_TOP_LEVEL_SKILLS].sort(),
    "launcher modes must match canonical SUITE_TOP_LEVEL_SKILLS",
  );

  // Clicking /oq-mode populates composer draft and focuses textarea.
  buttons[0].props.onClick();
  assert.equal(drafts.at(-1), "/oq-mode ");
  assert.equal(focused, true);
  assert.deepEqual(selectionRange, [9, 9]);

  // Clicking another mode swaps prefix while preserving existing prompt text.
  const treePrefilled = registered.component({
    session: { composerPhase: "blank" },
    input: { draft: "/oq-mode compute Bell state fidelity" },
    inputActions,
  });
  const prefilledButtons = treePrefilled.children.find(c => c.props?.className === "oq-mode-grid").children;
  assert.equal(prefilledButtons.find(b => b.props["data-mode"] === "oq-mode").props["aria-pressed"], "true");
  prefilledButtons.find(b => b.props["data-mode"] === "lean-verify").props.onClick();
  assert.equal(drafts.at(-1), "/lean-verify compute Bell state fidelity");

  for (const mode of SUITE_TOP_LEVEL_SKILLS) {
    const tree = registered.component({
      session: { composerPhase: "blank" },
      input: { draft: `/${mode} 讨论这篇稿件` },
      inputActions,
    });
    const cards = tree.children.find(c => c.props?.className === "oq-mode-grid").children;
    assert.deepEqual(cards.filter(b => b.props["aria-pressed"] === "true").map(b => b.props["data-mode"]), [mode]);
    cards.find(b => b.props["data-mode"] === "reviewer2").props.onClick();
    assert.equal(drafts.at(-1), "/reviewer2 讨论这篇稿件");
  }

  // Clicking an already-active empty mode toggles it off cleanly.
  const treeToggle = registered.component({
    session: { composerPhase: "blank" },
    input: { draft: "/grill " },
    inputActions,
  });
  treeToggle.children.find(c => c.props?.className === "oq-mode-grid").children
    .find(b => b.props["data-mode"] === "grill").props.onClick();
  assert.equal(drafts.at(-1), "");

  // English locale renders English headings and descriptions.
  locale.active = "en-US";
  const treeEn = registered.component({ session: { composerPhase: "blank" }, input: { draft: "" }, inputActions });
  assert.equal(treeEn.props["aria-label"], "OpenQuantum Research Modes");
  assert.doesNotMatch(client, /显式入口|SDK 锁|占位网关|原生表单/, "user-visible client copy must stay free of internal jargon");
});

test("OpenQuantum Models settings shadows upstream models slot with quick presets, live probe, and default-model persistence", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const branded = brandHarnessIndex(HARNESS_INDEX);
  assert.match(branded, /\.oq-models-root/);
  assert.match(branded, /\.oq-provider-grid/);
  assert.match(branded, /\.oq-models-editor/);

  const state = [];
  let hookIndex = 0;
  const effects = [];
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = typeof initial === "function" ? initial() : initial;
      return [state[idx], (next) => { state[idx] = typeof next === "function" ? next(state[idx]) : next; }];
    },
    useRef: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = { current: initial };
      return state[idx];
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect: (fn) => { effects.push(fn); },
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  let plugin;
  runInNewContext(client, {
    __ModuleLoader__: { load({ factory }) { plugin = factory(() => react); } },
  });

  const mutations = [];
  const credentialWrites = [];
  const discoveryCalls = [];
  let piProviders = {};
  let defaultSelection = { provider: "", model: "" };
  let modelsEntry = null;

  const api = {
    llm: {
      providers: async () => ({
        result: {
          ok: true,
          value: {
            providers: [
              { provider: "deepseek", displayName: "deepseek", settingsNs: "llm-pi-ai", settingsPath: ["providers", "deepseek"], active: Boolean(piProviders.deepseek) },
              { provider: "openai", displayName: "openai", settingsNs: "llm-pi-ai", settingsPath: ["providers", "openai"], active: Boolean(piProviders.openai) },
              { provider: "anthropic", displayName: "anthropic", settingsNs: "llm-pi-ai", settingsPath: ["providers", "anthropic"], active: false },
              { provider: "google", displayName: "google", settingsNs: "llm-pi-ai", settingsPath: ["providers", "google"], active: false },
              { provider: "openrouter", displayName: "openrouter", settingsNs: "llm-pi-ai", settingsPath: ["providers", "openrouter"], active: false },
              { provider: "groq", displayName: "groq", settingsNs: "llm-pi-ai", settingsPath: ["providers", "groq"], active: false },
            ],
          },
        },
      }),
      models: async () => ({
        result: {
          ok: true,
          value: {
            groups: Object.entries(piProviders).map(([provider, profile]) => ({
              provider,
              displayName: profile.displayName ?? provider,
              models: profile.models ?? [{ id: "deepseek-chat", name: "DeepSeek Chat" }],
            })),
            failures: [],
          },
        },
      }),
      discoverModels: async (payload) => {
        discoveryCalls.push(payload);
        return {
          result: {
            ok: true,
            value: {
              models: [
                { id: "deepseek-chat", name: "DeepSeek Chat" },
                { id: "deepseek-reasoner", name: "DeepSeek Reasoner" },
              ],
            },
          },
        };
      },
    },
    settings: {
      describe: async () => ({
        result: {
          ok: true,
          value: {
            writable: true,
            namespaces: [
              { ns: "llm-pi-ai", revision: 1, value: { providers: piProviders }, user: { providers: piProviders }, base: { providers: {} } },
              { ns: "agent-default-model", revision: 1, value: defaultSelection, user: defaultSelection, base: { provider: "", model: "" } },
            ],
          },
        },
      }),
      mutate: async (payload) => {
        mutations.push(payload);
        if (payload.ns === "llm-pi-ai") {
          for (const op of payload.ops) {
            if (op.op === "set" && op.path[0] === "providers") piProviders = { ...piProviders, [op.path[1]]: op.value };
            if (op.op === "unset" && op.path[0] === "providers") {
              const copy = { ...piProviders };
              delete copy[op.path[1]];
              piProviders = copy;
            }
          }
        }
        if (payload.ns === "agent-default-model") {
          const next = { ...defaultSelection };
          for (const op of payload.ops) next[op.path[0]] = op.value;
          defaultSelection = next;
        }
        return { result: { ok: true, value: { revision: 2 } } };
      },
    },
    credentials: {
      describe: async ({ refs }) => ({
        result: {
          ok: true,
          value: {
            credentials: Object.fromEntries(refs.map((ref) => [ref, { configured: credentialWrites.some((w) => w.ref === ref), writable: true }])),
          },
        },
      }),
      set: async (payload) => { credentialWrites.push(payload); return { result: { ok: true, value: {} } }; },
      unset: async () => ({ result: { ok: true, value: {} } }),
    },
  };

  const scope = {
    connection: { api },
    remote: { $on: () => () => {} },
    on: () => () => {},
    locale: { subscribe: () => () => {}, getSnapshot: () => ({ active: "zh-CN", revision: 1 }) },
    effect: (fn) => fn(),
    slots: {
      inject(name, register) { if (name === "settings.section") register(); return () => {}; },
      register(entry, component) { if (entry.id === "models") modelsEntry = { entry, component }; return () => {}; },
    },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };

  plugin.apply(scope);
  assert.ok(modelsEntry, "must register OpenQuantum models section");
  assert.equal(modelsEntry.entry.priority, -1000, "must shadow upstream models section cleanly");
  assert.equal(modelsEntry.entry.label(), "模型");

  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) collect(child, pred, out);
    return out;
  };
  const renderOnce = () => { hookIndex = 0; return modelsEntry.component({}); };

  renderOnce();
  await effects.shift()();
  await new Promise(setImmediate);

  // Clean empty state renders all 6 quick-pick provider presets and custom button
  let tree = renderOnce();
  const presetBtns = collect(tree, (n) => n.type === "button" && n.props["data-preset"]);
  assert.deepEqual(
    presetBtns.map((b) => b.props["data-preset"]),
    ["deepseek", "openai", "anthropic", "google", "openrouter", "ollama", "custom"],
  );

  // Clicking DeepSeek opens inline editor; entering API key + clicking fetch runs live HTTP probe
  presetBtns[0].props.onClick();
  tree = renderOnce();
  const keyInput = collect(tree, (n) => n.type === "input" && n.props.type === "password")[0];
  keyInput.props.onChange({ currentTarget: { value: "sk-test-123456" } });
  tree = renderOnce();
  const fetchBtn = collect(tree, (n) => n.type === "button" && n.children.join("").includes("获取可用模型"))[0];
  fetchBtn.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(discoveryCalls.length, 1);
  assert.equal(discoveryCalls[0].baseURL, "https://api.deepseek.com");
  assert.equal(discoveryCalls[0].provider, undefined, "live probe omits built-in provider so DSH hits /models over HTTP");
  assert.equal(discoveryCalls[0].apiKey, "sk-test-123456");

  // Saving writes credential, provider profile (without overriding native baseURL), and default model
  tree = renderOnce();
  const saveBtn = collect(tree, (n) => n.type === "button" && n.children.join("") === "保存")[0];
  saveBtn.props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(JSON.parse(JSON.stringify(credentialWrites)), [{ ref: "DEEPSEEK_API_KEY", value: "sk-test-123456" }]);
  assert.equal(piProviders.deepseek.displayName, "DeepSeek");
  assert.equal(piProviders.deepseek.apiKeyEnv, "DEEPSEEK_API_KEY");
  assert.equal(piProviders.deepseek.baseURL, undefined, "untouched canonical built-in URL delegates to pi-ai");
  assert.equal(piProviders.deepseek.models.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(defaultSelection)), { provider: "deepseek", model: "deepseek-chat" });
});

async function mountModelsSection({
  localeActive = "zh-CN",
  initialProviders = {},
  initialDefault = { provider: "", model: "" },
  initialCredentials = {},
  onDiscover = async () => ({ result: { ok: true, value: { models: [] } } }),
} = {}) {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const state = [];
  let hookIndex = 0;
  const effects = [];
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = typeof initial === "function" ? initial() : initial;
      return [state[idx], (next) => { state[idx] = typeof next === "function" ? next(state[idx]) : next; }];
    },
    useRef: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = { current: initial };
      return state[idx];
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect: (fn) => { effects.push(fn); },
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  let plugin;
  runInNewContext(client, {
    __ModuleLoader__: { load({ factory }) { plugin = factory(() => react); } },
  });

  const mutations = [];
  const credentialWrites = [];
  const credentialUnsets = [];
  const discoveryCalls = [];
  let piProviders = structuredClone(initialProviders);
  let defaultSelection = structuredClone(initialDefault);
  const storedCredentials = new Map(Object.entries(initialCredentials));
  let revision = 1;
  let modelsEntry = null;

  const api = {
    llm: {
      providers: async () => ({
        rpcId: "rpc-prov",
        result: {
          ok: true,
          value: {
            providers: [
              { provider: "deepseek", displayName: "deepseek", settingsNs: "llm-pi-ai", settingsPath: ["providers", "deepseek"], active: Boolean(piProviders.deepseek) },
              { provider: "openai", displayName: "openai", settingsNs: "llm-pi-ai", settingsPath: ["providers", "openai"], active: Boolean(piProviders.openai) },
              { provider: "anthropic", displayName: "anthropic", settingsNs: "llm-pi-ai", settingsPath: ["providers", "anthropic"], active: Boolean(piProviders.anthropic) },
              { provider: "google", displayName: "google", settingsNs: "llm-pi-ai", settingsPath: ["providers", "google"], active: Boolean(piProviders.google) },
              { provider: "openrouter", displayName: "openrouter", settingsNs: "llm-pi-ai", settingsPath: ["providers", "openrouter"], active: Boolean(piProviders.openrouter) },
              { provider: "groq", displayName: "groq", settingsNs: "llm-pi-ai", settingsPath: ["providers", "groq"], active: Boolean(piProviders.groq) },
              ...Object.keys(piProviders)
                .filter((id) => !["deepseek", "openai", "anthropic", "google", "openrouter", "groq"].includes(id))
                .map((id) => ({
                  provider: id,
                  displayName: piProviders[id].displayName ?? id,
                  settingsNs: "llm-pi-ai",
                  settingsPath: ["providers", id],
                  active: true,
                  declared: true,
                })),
            ],
          },
        },
      }),
      models: async () => ({
        rpcId: "rpc-mod",
        result: {
          ok: true,
          value: {
            groups: Object.entries(piProviders).map(([provider, profile]) => ({
              provider,
              displayName: profile.displayName ?? provider,
              models: profile.models ?? [{ id: `${provider}-default`, name: `${provider} Default` }],
            })),
            failures: [],
          },
        },
      }),
      discoverModels: async (payload) => {
        discoveryCalls.push(payload);
        return onDiscover(payload);
      },
    },
    settings: {
      describe: async () => ({
        rpcId: "rpc-set",
        result: {
          ok: true,
          value: {
            writable: true,
            namespaces: [
              { ns: "llm-pi-ai", revision, value: { providers: piProviders }, user: { providers: piProviders }, base: { providers: {} } },
              { ns: "agent-default-model", revision, value: defaultSelection, user: defaultSelection, base: { provider: "", model: "" } },
            ],
          },
        },
      }),
      mutate: async (payload) => {
        mutations.push(payload);
        revision += 1;
        if (payload.ns === "llm-pi-ai") {
          for (const op of payload.ops) {
            if (op.op === "set" && op.path[0] === "providers") piProviders = { ...piProviders, [op.path[1]]: op.value };
            if (op.op === "unset" && op.path[0] === "providers") {
              const copy = { ...piProviders };
              delete copy[op.path[1]];
              piProviders = copy;
            }
          }
        }
        if (payload.ns === "agent-default-model") {
          const next = { ...defaultSelection };
          for (const op of payload.ops) next[op.path[0]] = op.value;
          defaultSelection = next;
        }
        return { rpcId: "rpc-mut", result: { ok: true, value: { revision } } };
      },
    },
    credentials: {
      describe: async ({ refs }) => ({
        rpcId: "rpc-cred",
        result: {
          ok: true,
          value: {
            credentials: Object.fromEntries(refs.map((ref) => [
              ref,
              { configured: storedCredentials.has(ref), writable: true },
            ])),
          },
        },
      }),
      set: async (payload) => {
        credentialWrites.push(payload);
        storedCredentials.set(payload.ref, payload.value);
        return { rpcId: "rpc-cset", result: { ok: true, value: {} } };
      },
      unset: async (payload) => {
        credentialUnsets.push(payload);
        storedCredentials.delete(payload.ref);
        return { rpcId: "rpc-cunset", result: { ok: true, value: {} } };
      },
    },
  };

  const locale = { active: localeActive, revision: 1 };
  const scope = {
    connection: { api },
    remote: { $on: () => () => {} },
    on: () => () => {},
    locale: { subscribe: () => () => {}, getSnapshot: () => locale },
    effect: (fn) => fn(),
    slots: {
      inject(name, register) { if (name === "settings.section") register(); return () => {}; },
      register(entry, component) { if (entry.id === "models") modelsEntry = { entry, component }; return () => {}; },
    },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };

  plugin.apply(scope);
  assert.ok(modelsEntry, "must register OpenQuantum models section");

  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) collect(child, pred, out);
    return out;
  };
  const textOf = (node) => {
    if (node == null || node === false || node === true) return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (typeof node === "object") return (node.children ?? []).map(textOf).join("");
    return "";
  };
  const render = () => { hookIndex = 0; return modelsEntry.component({}); };
  const flush = async () => { await new Promise((resolve) => setTimeout(resolve, 10)); };

  render();
  await effects.shift()();
  await new Promise(setImmediate);

  return {
    client,
    locale,
    modelsEntry,
    render,
    flush,
    collect,
    textOf,
    mutations,
    credentialWrites,
    credentialUnsets,
    discoveryCalls,
    getProviders: () => piProviders,
    getDefault: () => defaultSelection,
    hasCredential: (ref) => storedCredentials.has(ref),
  };
}

test("OpenQuantum Models empty state, show/hide key draft toggle, probe errors, and contextWindow/maxTokens preservation", async () => {
  let discoverMode = "401";
  const h = await mountModelsSection({
    onDiscover: async (payload) => {
      if (payload.provider === "deepseek") {
        return {
          result: {
            ok: true,
            value: {
              models: [
                { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash", contextWindow: 1000000, maxTokens: 32768 },
              ],
            },
          },
        };
      }
      if (discoverMode === "401") return { result: { ok: false, error: { message: "https://api.deepseek.com/models answered 401; check the API key" } } };
      if (discoverMode === "unreachable") return { result: { ok: false, error: { message: "could not reach https://api.deepseek.com/models" } } };
      if (discoverMode === "non-json") return { result: { ok: false, error: { message: "https://api.deepseek.com/models did not answer with JSON" } } };
      return {
        result: {
          ok: true,
          value: {
            models: [
              { id: "deepseek-chat", name: "DeepSeek Chat", contextWindow: 128000, maxTokens: 8192 },
              { id: "deepseek-reasoner", name: "DeepSeek Reasoner", contextWindow: 131072, maxTokens: 32768 },
              { id: "deepseek-long", name: "DeepSeek Long", contextWindow: 1000000, maxTokens: 65536 },
            ],
          },
        },
      };
    },
  });

  // Clean empty state: zero fake placeholder gateways, default model shows 未配置
  let tree = h.render();
  const fullText = h.textOf(tree);
  assert.doesNotMatch(fullText, /OpenQuantum Public|OpenQuantum Private/);
  assert.match(fullText, /未配置/);

  // Open DeepSeek editor and test accessible show/hide toggle on keyDraft
  const deepseekTile = h.collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "deepseek")[0];
  deepseekTile.props.onClick();
  tree = h.render();

  let keyInput = h.collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  let toggleBtn = h.collect(tree, (n) => n.type === "button" && n.props.className === "oq-m-key-toggle")[0];
  assert.equal(keyInput.props.type, "password");
  assert.equal(toggleBtn.props["aria-pressed"], "false");
  assert.match(h.textOf(toggleBtn), /显示/);

  keyInput.props.onChange({ currentTarget: { value: "sk-bad-key" } });
  toggleBtn.props.onClick();
  tree = h.render();
  keyInput = h.collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  toggleBtn = h.collect(tree, (n) => n.type === "button" && n.props.className === "oq-m-key-toggle")[0];
  assert.equal(keyInput.props.type, "text");
  assert.equal(keyInput.props.value, "sk-bad-key");
  assert.equal(toggleBtn.props["aria-pressed"], "true");
  assert.match(h.textOf(toggleBtn), /隐藏/);

  toggleBtn.props.onClick();
  tree = h.render();
  keyInput = h.collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  assert.equal(keyInput.props.type, "password");

  // Probe errors: 401, unreachable, non-JSON
  for (const [mode, pattern] of [
    ["401", /401/],
    ["unreachable", /无法连接/],
    ["non-json", /JSON/],
  ]) {
    discoverMode = mode;
    tree = h.render();
    const fetchBtn = h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0];
    fetchBtn.props.onClick();
    await h.flush();
    tree = h.render();
    const probeStatus = h.collect(tree, (n) => n.props.className === "oq-m-probe-status")[0];
    assert.equal(probeStatus.props["data-tone"], "error");
    assert.match(h.textOf(probeStatus), pattern);
  }

  // Quiet built-in catalog fallback works without faking a ping
  const catalogBtn = h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "加载官方目录")[0];
  assert.ok(catalogBtn, "listable built-in must offer quiet official catalog fallback");
  catalogBtn.props.onClick();
  await h.flush();
  tree = h.render();
  assert.equal(h.discoveryCalls.at(-1).provider, "deepseek");
  assert.match(h.textOf(h.collect(tree, (n) => n.props.className === "oq-m-probe-status")[0]), /已加载官方目录/);

  // Live probe returns models with contextWindow & maxTokens -> badges render and persist on save
  discoverMode = "ok";
  keyInput = h.collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  keyInput.props.onChange({ currentTarget: { value: "sk-live-ok" } });
  tree = h.render();
  const fetchBtn = h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0];
  fetchBtn.props.onClick();
  await h.flush();
  tree = h.render();

  const ctxBadges = h.collect(tree, (n) => n.props.className === "oq-model-check-ctx").map((n) => h.textOf(n));
  assert.ok(ctxBadges.includes("128K"), "128000/131072 renders subtly as 128K");
  assert.ok(ctxBadges.includes("1M"), "1000000 renders subtly as 1M");

  // Select all and save -> preserves contextWindow & maxTokens in profile.models
  const selectAllBtn = h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "全选")[0];
  selectAllBtn.props.onClick();
  tree = h.render();
  const saveBtn = h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0];
  saveBtn.props.onClick();
  await h.flush();

  const savedDeepSeek = h.getProviders().deepseek;
  assert.equal(savedDeepSeek.baseURL, undefined, "canonical URL stays omitted for native pi-ai delegation");
  const chatModel = savedDeepSeek.models.find((m) => m.id === "deepseek-chat");
  assert.deepEqual(JSON.parse(JSON.stringify(chatModel)), {
    id: "deepseek-chat",
    name: "DeepSeek Chat",
    contextWindow: 128000,
    maxTokens: 8192,
  });
});

test("OpenQuantum Models supports keyless Local Ollama, Anthropic/Google proxies, and custom provider validation + manual model add/remove", async () => {
  const h = await mountModelsSection({
    onDiscover: async (payload) => {
      if (payload.provider === "anthropic") {
        return {
          result: {
            ok: true,
            value: {
              models: [
                { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", contextWindow: 200000, maxTokens: 64000 },
              ],
            },
          },
        };
      }
      return {
        result: {
          ok: true,
          value: {
            models: [
              { id: "qwen2.5:14b", name: "qwen2.5:14b" },
              { id: "llama3.3:70b", name: "llama3.3:70b" },
            ],
          },
        },
      };
    },
  });

  // 1. Local Ollama: zero API key required, live fetch + save
  let tree = h.render();
  const ollamaTile = h.collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "ollama")[0];
  ollamaTile.props.onClick();
  tree = h.render();

  const ollamaFetch = h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0];
  ollamaFetch.props.onClick();
  await h.flush();
  assert.equal(h.discoveryCalls[0].baseURL, "http://127.0.0.1:11434/v1");
  assert.equal(h.discoveryCalls[0].apiKey, undefined, "Ollama live probe requires zero API key");

  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  await h.flush();
  assert.equal(h.credentialWrites.length, 0, "saving Ollama must not write any API key");
  assert.equal(h.getProviders().ollama.apiKeyEnv, undefined);
  assert.equal(h.getProviders().ollama.baseURL, "http://127.0.0.1:11434/v1");
  assert.equal(h.getProviders().ollama.api, "openai-completions");
  assert.deepEqual(JSON.parse(JSON.stringify(h.getDefault())), { provider: "ollama", model: "qwen2.5:14b" });

  // 2. Anthropic: non-listable built-in loads official catalog (no fake ping) and supports custom proxy URL
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("添加提供方"))[0].props.onClick();
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "anthropic")[0].props.onClick();
  tree = h.render();

  const loadOfficialBtn = h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "加载官方模型目录")[0];
  assert.ok(loadOfficialBtn, "Anthropic must show 加载官方模型目录 without faking live ping");
  loadOfficialBtn.props.onClick();
  await h.flush();
  assert.equal(h.discoveryCalls.at(-1).provider, "anthropic");

  tree = h.render();
  const urlInput = h.collect(tree, (n) => n.type === "input" && n.props.type === "url")[0];
  urlInput.props.onChange({ currentTarget: { value: "https://claude-proxy.lab.org" } });
  tree = h.render();
  assert.ok(
    h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "恢复官方地址").length === 1,
    "customizing a built-in URL offers reset to official",
  );
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  await h.flush();
  assert.equal(h.getProviders().anthropic.baseURL, "https://claude-proxy.lab.org");
  assert.equal(h.getProviders().anthropic.api, undefined, "built-in proxy still delegates protocol to pi-ai");
  assert.equal(h.getProviders().anthropic.models[0].contextWindow, 200000);

  // 3. Google Gemini: trailing slash on canonical URL still delegates natively (omits baseURL)
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("添加提供方"))[0].props.onClick();
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "google")[0].props.onClick();
  tree = h.render();
  const googleUrlInput = h.collect(tree, (n) => n.type === "input" && n.props.type === "url")[0];
  googleUrlInput.props.onChange({ currentTarget: { value: "https://generativelanguage.googleapis.com/v1beta/" } });
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  await h.flush();
  assert.equal(h.getProviders().google.baseURL, undefined, "canonical Google URL with trailing slash omits baseURL");

  // 4. Custom compatible provider: validation, manual model add & remove
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("添加提供方"))[0].props.onClick();
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "custom")[0].props.onClick();
  tree = h.render();

  // Saving empty custom form reports provider ID validation error
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  tree = h.render();
  assert.match(h.textOf(h.collect(tree, (n) => n.props.role === "alert")[0]), /提供方标识/);

  // Fill display name -> auto-generates provider ID; invalid URL rejected
  const textInputs = h.collect(tree, (n) => n.type === "input" && n.props.type === "text");
  textInputs[0].props.onChange({ currentTarget: { value: "Lab Gateway" } });
  tree = h.render();
  const customUrl = h.collect(tree, (n) => n.type === "input" && n.props.type === "url")[0];
  customUrl.props.onChange({ currentTarget: { value: "not-a-url" } });
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  tree = h.render();
  assert.match(h.textOf(h.collect(tree, (n) => n.props.role === "alert")[0]), /http:\/\/ 或 https:\/\//);

  // Valid URL but zero models rejected
  customUrl.props.onChange({ currentTarget: { value: "https://gateway.lab.local/v1" } });
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  tree = h.render();
  assert.match(h.textOf(h.collect(tree, (n) => n.props.role === "alert")[0]), /至少一个模型/);

  // Add two manual models, then remove one via its × button
  const addManual = (modelId) => {
    tree = h.render();
    const manualInput = h.collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "手动添加模型 ID")[0];
    manualInput.props.onChange({ currentTarget: { value: modelId } });
    tree = h.render();
    h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "添加")[0].props.onClick();
  };
  addManual("custom-qec-v1");
  addManual("temp-unused-model");
  tree = h.render();
  assert.equal(h.collect(tree, (n) => n.props.className === "oq-model-check-item").length, 2);

  const removeTempBtn = h.collect(tree, (n) => n.type === "button" && n.props["aria-label"] === "移除手动模型 temp-unused-model")[0];
  assert.ok(removeTempBtn, "manual model must render an accessible remove button");
  removeTempBtn.props.onClick();
  tree = h.render();
  const remainingIds = h.collect(tree, (n) => n.props.className === "oq-model-check-item").map((n) => n.props["data-model-id"]);
  assert.deepEqual(remainingIds, ["custom-qec-v1"]);

  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  await h.flush();
  assert.equal(h.getProviders()["lab-gateway"].displayName, "Lab Gateway");
  assert.deepEqual(JSON.parse(JSON.stringify(h.getProviders()["lab-gateway"].models)), [{ id: "custom-qec-v1" }]);
});

test("OpenQuantum Models editing saved credentials (never reveals secret), switching default, and provider removal fallback", async () => {
  const SECRET = "sk-stored-never-reveal-12345";
  const h = await mountModelsSection({
    initialProviders: {
      deepseek: {
        displayName: "DeepSeek",
        apiKeyEnv: "DEEPSEEK_API_KEY",
        models: [
          { id: "deepseek-chat", name: "DeepSeek Chat", contextWindow: 128000 },
          { id: "deepseek-reasoner", name: "DeepSeek Reasoner", contextWindow: 128000 },
        ],
      },
      ollama: {
        displayName: "本地 Ollama",
        baseURL: "http://127.0.0.1:11434/v1",
        api: "openai-completions",
        models: [
          { id: "qwen2.5:14b", name: "qwen2.5:14b" },
          { id: "llama3.3:70b", name: "llama3.3:70b" },
        ],
      },
    },
    initialDefault: { provider: "deepseek", model: "deepseek-chat" },
    initialCredentials: { DEEPSEEK_API_KEY: SECRET },
  });

  // 1. Edit DeepSeek -> shows green 已安全保存 indicator and NEVER reveals stored secret
  let tree = h.render();
  const deepseekRow = h.collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  h.collect(deepseekRow, (n) => n.type === "button" && h.textOf(n) === "编辑")[0].props.onClick();
  tree = h.render();

  assert.doesNotMatch(JSON.stringify(tree), new RegExp(SECRET), "stored secret must never appear anywhere in rendered DOM");
  assert.ok(h.collect(tree, (n) => n.props.className === "oq-m-saved-key-bar").length === 1);
  assert.match(h.textOf(tree), /已安全保存/);

  // Replace key flow
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "更换密钥")[0].props.onClick();
  tree = h.render();
  const replaceInput = h.collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  assert.equal(replaceInput.props.value, "", "replace input starts empty and never prefills stored secret");
  replaceInput.props.onChange({ currentTarget: { value: "sk-rotated-999" } });
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  await h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.credentialWrites)), [{ ref: "DEEPSEEK_API_KEY", value: "sk-rotated-999" }]);

  // Clear saved key flow
  tree = h.render();
  const dsRowAgain = h.collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  h.collect(dsRowAgain, (n) => n.type === "button" && h.textOf(n) === "编辑")[0].props.onClick();
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "清除密钥")[0].props.onClick();
  tree = h.render();
  assert.match(h.textOf(tree), /保存后将清除/);
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "保存")[0].props.onClick();
  await h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.credentialUnsets)), [{ ref: "DEEPSEEK_API_KEY" }]);
  assert.equal(h.getProviders().deepseek.apiKeyEnv, undefined);
  assert.equal(h.hasCredential("DEEPSEEK_API_KEY"), false);

  // 2. Switch default model via dropdown to Ollama
  tree = h.render();
  const defaultSelect = h.collect(tree, (n) => n.type === "select" && String(n.props.className).includes("oq-m-default-select"))[0];
  defaultSelect.props.onChange({ currentTarget: { value: "ollama::qwen2.5:14b" } });
  await h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.getDefault())), { provider: "ollama", model: "qwen2.5:14b" });

  // 3. Remove active default provider (Ollama) while DeepSeek has no key -> refuses broken keyless fallback and clears default
  tree = h.render();
  const ollamaRow = h.collect(tree, (n) => n.props["data-provider"] === "ollama")[0];
  h.collect(ollamaRow, (n) => n.type === "button" && h.textOf(n) === "移除")[0].props.onClick();
  tree = h.render();
  const ollamaRowConfirm = h.collect(tree, (n) => n.props["data-provider"] === "ollama")[0];
  h.collect(ollamaRowConfirm, (n) => n.type === "button" && h.textOf(n) === "确认移除")[0].props.onClick();
  await h.flush();
  assert.equal(h.getProviders().ollama, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(h.getDefault())), { provider: "", model: "" });

  // 4. Remove final remaining provider (DeepSeek) -> leaves providers empty and default cleared
  tree = h.render();
  const lastRow = h.collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  h.collect(lastRow, (n) => n.type === "button" && h.textOf(n) === "移除")[0].props.onClick();
  tree = h.render();
  const lastRowConfirm = h.collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  h.collect(lastRowConfirm, (n) => n.type === "button" && h.textOf(n) === "确认移除")[0].props.onClick();
  await h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.getProviders())), {});
  assert.deepEqual(JSON.parse(JSON.stringify(h.getDefault())), { provider: "", model: "" });
  assert.deepEqual(JSON.parse(JSON.stringify(h.getDefault())), { provider: "", model: "" });
});

test("OpenQuantum Models renders clean English copy and keeps client.js free of internal jargon", async () => {
  const h = await mountModelsSection({ localeActive: "en-US" });
  assert.equal(h.modelsEntry.entry.label(), "Models");
  let tree = h.render();
  const emptyText = h.textOf(tree);
  assert.match(emptyText, /Default Model/);
  assert.match(emptyText, /Not configured/);
  assert.match(emptyText, /Local Ollama/);

  const anthropicTile = h.collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "anthropic")[0];
  anthropicTile.props.onClick();
  tree = h.render();
  assert.match(h.textOf(tree), /Load Official Model Catalog/);
  assert.match(h.textOf(tree), /Show/);

  assert.doesNotMatch(
    h.client,
    /显式入口|显式模式|SDK 锁|占位网关|原生表单|OpenQuantum Public|OpenQuantum Private/,
    "client.js must contain zero internal jargon or placeholder gateway names",
  );
});

test("OpenQuantum Models never forwards stored credentials to a modified unsaved baseURL during live probe", async () => {
  const h = await mountModelsSection({
    initialProviders: {
      "lab-gw": {
        displayName: "Lab GW",
        baseURL: "https://trusted.lab.example/v1",
        api: "openai-completions",
        apiKeyEnv: "LAB_GW_API_KEY",
        models: [{ id: "qwen-quantum-32b" }],
      },
    },
    initialDefault: { provider: "lab-gw", model: "qwen-quantum-32b" },
    initialCredentials: { LAB_GW_API_KEY: "sk-trusted-secret" },
    onDiscover: async () => ({
      result: { ok: true, value: { models: [{ id: "qwen-quantum-32b" }] } },
    }),
  });

  // Open edit on saved custom provider
  let tree = h.render();
  const row = h.collect(tree, (n) => n.props["data-provider"] === "lab-gw")[0];
  h.collect(row, (n) => n.type === "button" && h.textOf(n) === "编辑")[0].props.onClick();
  tree = h.render();

  // 1. Probing the UNCHANGED saved baseURL passes provider so DSH resolves stored key for the saved host
  h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0].props.onClick();
  await h.flush();
  assert.equal(h.discoveryCalls.length, 1);
  assert.equal(h.discoveryCalls[0].provider, "lab-gw");
  assert.equal(h.discoveryCalls[0].baseURL, "https://trusted.lab.example/v1");

  // 2. Changing baseURL to a different host (or HTTP downgrade / path change) MUST NOT forward stored key
  for (const modifiedUrl of [
    "https://attacker.example/v1",
    "http://trusted.lab.example/v1",
    "https://trusted.lab.example/v2",
  ]) {
    tree = h.render();
    const urlInput = h.collect(tree, (n) => n.type === "input" && n.props.type === "url")[0];
    urlInput.props.onChange({ currentTarget: { value: modifiedUrl } });
    tree = h.render();
    h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0].props.onClick();
    await h.flush();
    assert.equal(h.discoveryCalls.length, 1, `must not call discoverModels with stored key for modified URL ${modifiedUrl}`);
    tree = h.render();
    const status = h.collect(tree, (n) => n.props.className === "oq-m-probe-status")[0];
    assert.equal(status.props["data-tone"], "info");
    assert.match(h.textOf(status), /不会将已存密钥发送到新地址/);
  }

  // 3. Clearing saved key allows unauthenticated live probe to the new URL with provider & apiKey omitted
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n) === "清除密钥")[0].props.onClick();
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0].props.onClick();
  await h.flush();
  assert.equal(h.discoveryCalls.length, 2);
  assert.equal(h.discoveryCalls[1].provider, undefined);
  assert.equal(h.discoveryCalls[1].apiKey, undefined);

  // 4. Entering an explicit replacement key probes the new URL with ONLY the typed key (provider omitted)
  tree = h.render();
  const keyInput = h.collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  keyInput.props.onChange({ currentTarget: { value: "sk-new-host-key" } });
  tree = h.render();
  h.collect(tree, (n) => n.type === "button" && h.textOf(n).includes("获取可用模型并测连"))[0].props.onClick();
  await h.flush();
  assert.equal(h.discoveryCalls.length, 3);
  assert.equal(h.discoveryCalls[2].provider, undefined);
  assert.equal(h.discoveryCalls[2].apiKey, "sk-new-host-key");
});

test("MinimalSettings enforces canonical 3-rail order, renders unified General header, guards Escape over menus, and handles iframe Escape", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const declarations = new Set(["sidebar.settings", "shell.overlay"]);
  const occupants = new Map();
  const pending = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let menuOpen = false;
  let rootInert = false;
  const rootEl = {
    get inert() { return rootInert; },
    set inert(v) { rootInert = Boolean(v); },
    contains: () => false,
  };
  const state = [];
  let hook = 0;
  const effectFns = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    Fragment: "fragment",
    useState: (value) => {
      const idx = hook++;
      if (!(idx in state)) state[idx] = value;
      return [state[idx], (next) => { state[idx] = typeof next === "function" ? next(state[idx]) : next; }];
    },
    useRef: (initial) => {
      const idx = hook++;
      if (!(idx in state)) state[idx] = { current: initial };
      return state[idx];
    },
    useEffect: (fn) => { effectFns.push(fn); },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };

  let plugin;
  runInNewContext(client, {
    location: { origin: "http://127.0.0.1:18400" },
    setTimeout,
    clearTimeout,
    window: {
      addEventListener: (type, fn) => winListeners.set(type, fn),
      removeEventListener: (type) => winListeners.delete(type),
    },
    document: {
      querySelector: (sel) => {
        if (sel.includes("minimal-settings")) return {};
        if (sel.includes('[role="menu"]')) return menuOpen ? {} : null;
        return null;
      },
      querySelectorAll: () => [],
      getElementById: (id) => (id === "root" ? rootEl : null),
      addEventListener: (type, fn) => docListeners.set(type, fn),
      removeEventListener: (type) => docListeners.delete(type),
    },
    __ModuleLoader__: {
      load({ factory }) {
        plugin = factory((name) => (name === "react"
          ? react
          : { Modal: "native-modal", IconSettingsOutline16: "native-icon" }));
      },
    },
  });

  // Intentionally return models (priority -1000) BEFORE general to verify canonical sorting!
  const nativeModels = { options: { id: "models", label: "Models", priority: -1000, order: 10 } };
  const openquantum = { options: { id: "openquantum-capabilities", label: () => "OpenQuantum", order: 20 } };
  const slots = {
    inject(name, register) {
      if (declarations.has(name)) return register();
      pending.set(name, register);
      return () => {};
    },
    register(options, component) {
      for (const child of Object.keys(options.children ?? {})) {
        declarations.add(child);
        pending.get(child)?.();
      }
      occupants.set(options.name, { options, component });
      return () => occupants.delete(options.name);
    },
    subscribe: () => () => {},
    getVersion: () => 1,
    entriesOfSlot: () => [nativeModels, openquantum, occupants.get("settings.section")],
  };
  const scope = {
    slots,
    effect: (fn) => fn(),
    locale: { register: () => () => {}, bind: () => (key) => key, subscribe: () => () => {}, getSnapshot: () => ({ revision: 1 }) },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };
  plugin.apply(scope);

  const renderSettings = () => {
    hook = 0;
    effectFns.length = 0;
    return occupants.get("sidebar.settings").component({
      wide: true,
      renderSlot: () => "slot-body",
    });
  };

  let root = renderSettings();
  let modal = root.children.find((c) => c.type === "native-modal");
  const nav = modal.children[0];
  assert.equal(nav.props["aria-label"], "title");
  assert.deepEqual(
    nav.children.filter((c) => c.type === "button").map((b) => b.props["data-section"]),
    ["general", "models", "openquantum-capabilities"],
    "3-rail nav must enforce canonical order regardless of slot priority",
  );

  // Unified General header wraps settings.general.item
  const generalTree = occupants.get("settings.section").component({ renderSlot: () => "general-items" });
  assert.equal(generalTree.props.className, "oq-general-root");
  assert.equal(generalTree.children[0].props.className, "oq-models-head");
  assert.equal(generalTree.children[1], "general-items");

  // Open modal -> sets #root inert, keeps modal open on Escape when a menu is open, closes on iframe Escape
  root.children[0].props.onClick();
  root = renderSettings();
  modal = root.children.find((c) => c.type === "native-modal");
  assert.equal(modal.props.open, true);
  for (const fn of effectFns) fn();
  assert.equal(rootInert, true, "open settings dialog marks #root inert");

  menuOpen = true;
  docListeners.get("keydown")({ key: "Escape" });
  // Simulate Chromium's post-listener microtask checkpoint between capture and bubble listeners.
  await Promise.resolve();
  modal.props.onClose();
  root = renderSettings();
  assert.equal(root.children.find((c) => c.type === "native-modal").props.open, true, "Escape over open menu must survive microtask checkpoint and not close Settings modal");

  menuOpen = false;
  // Cross-origin message ignored; same-origin iframe Escape closes modal & restores #root inert
  winListeners.get("message")({ origin: "https://evil.example", data: { type: "openquantum:settings-escape" } });
  root = renderSettings();
  assert.equal(root.children.find((c) => c.type === "native-modal").props.open, true);
  winListeners.get("message")({ origin: "http://127.0.0.1:18400", data: { type: "openquantum:settings-escape" } });
  root = renderSettings();
  assert.equal(root.children.find((c) => c.type === "native-modal").props.open, false);
  assert.equal(rootInert, false, "closing settings modal immediately clears #root inert");
});

test("OpenQuantum Models Wave 2: default-model host route, keyless built-in status, revision conflict safety, large catalogs, suffix detection, and Chinese custom ID", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const state = [];
  let hookIndex = 0;
  const effects = [];
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = typeof initial === "function" ? initial() : initial;
      return [state[idx], (next) => { state[idx] = typeof next === "function" ? next(state[idx]) : next; }];
    },
    useRef: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = { current: initial };
      return state[idx];
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect: (fn) => { effects.push(fn); },
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  let hostDefaultSelection = { provider: "openrouter", model: "anthropic/claude-sonnet-4-5" };
  const fetchCalls = [];
  let plugin;
  runInNewContext(client, {
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      fetchCalls.push({ url, body });
      if (body.action === "get") {
        return { ok: true, json: async () => ({ ...hostDefaultSelection }) };
      }
      if (body.action === "set") {
        hostDefaultSelection = { provider: body.provider, model: body.model };
        return { ok: true, json: async () => ({ ...hostDefaultSelection }) };
      }
      return { ok: false, json: async () => ({ error: "bad action" }) };
    },
    __ModuleLoader__: { load({ factory }) { plugin = factory(() => react); } },
  });

  const openRouterCatalog = Array.from({ length: 12 }, (_, i) => ({
    id: i === 11 ? "anthropic/claude-sonnet-4-5" : `ai21/model-${String(i).padStart(2, "0")}`,
    name: i === 11 ? "Claude Sonnet 4.5" : `AI21 Model ${i}`,
    contextWindow: 200000,
  }));
  let piProviders = {
    openrouter: { displayName: "OpenRouter", apiKeyEnv: "OPENROUTER_API_KEY" },
    deepseek: { displayName: "DeepSeek", baseURL: "https://proxy.lab.org/v1", apiKeyEnv: "DEEPSEEK_API_KEY", models: [{ id: "deepseek-chat" }] },
    openai: { displayName: "OpenAI" }, // Built-in saved WITHOUT key!
  };
  let revision = 1;
  let simulateConflictOnce = false;
  const credentialWrites = [];
  const credentialUnsets = [];
  const discoveryCalls = [];
  const storedCreds = new Map([["OPENROUTER_API_KEY", "sk-or"], ["DEEPSEEK_API_KEY", "sk-ds"]]);
  let modelsEntry = null;

  const api = {
    llm: {
      providers: async () => ({
        result: {
          ok: true,
          value: {
            providers: ["deepseek", "openai", "anthropic", "google", "openrouter"].map((id) => ({
              provider: id,
              displayName: id,
              settingsNs: "llm-pi-ai",
              settingsPath: ["providers", id],
              active: Boolean(piProviders[id]),
            })),
          },
        },
      }),
      models: async () => ({
        result: {
          ok: true,
          value: {
            groups: [
              ...(piProviders.openrouter ? [{ provider: "openrouter", displayName: "OpenRouter", models: piProviders.openrouter.models ?? openRouterCatalog }] : []),
              ...(piProviders.deepseek ? [{ provider: "deepseek", displayName: "DeepSeek", models: piProviders.deepseek.models ?? [{ id: "deepseek-chat" }] }] : []),
              ...(piProviders.openai ? [{ provider: "openai", displayName: "OpenAI", models: [{ id: "gpt-4.1" }] }] : []),
            ],
            failures: [],
          },
        },
      }),
      discoverModels: async (payload) => {
        discoveryCalls.push(payload);
        return { result: { ok: true, value: { models: openRouterCatalog } } };
      },
    },
    settings: {
      describe: async () => ({
        result: {
          ok: true,
          value: {
            writable: true,
            // Intentionally omit agent-default-model to mirror real DSH settings.describe!
            namespaces: [
              { ns: "llm-pi-ai", revision, value: { providers: piProviders }, user: { providers: piProviders }, base: { providers: {} } },
            ],
          },
        },
      }),
      mutate: async (payload) => {
        if (payload.ns === "agent-default-model") {
          return { result: { ok: false, error: { code: "settings-not-exposed", message: 'settings namespace "agent-default-model" is not exposed to configuration clients' } } };
        }
        if (simulateConflictOnce) {
          simulateConflictOnce = false;
          revision += 1;
          return { result: { ok: false, error: { code: "settings-conflict", message: 'settings namespace "llm-pi-ai" changed since it was read' } } };
        }
        revision += 1;
        for (const op of payload.ops) {
          if (op.op === "set" && op.path[0] === "providers") piProviders = { ...piProviders, [op.path[1]]: op.value };
          if (op.op === "unset" && op.path[0] === "providers") {
            const copy = { ...piProviders };
            delete copy[op.path[1]];
            piProviders = copy;
          }
        }
        return { result: { ok: true, value: { revision } } };
      },
    },
    credentials: {
      describe: async ({ refs }) => ({
        result: {
          ok: true,
          value: { credentials: Object.fromEntries(refs.map((ref) => [ref, { configured: storedCreds.has(ref), writable: true }])) },
        },
      }),
      set: async (payload) => { credentialWrites.push(payload); storedCreds.set(payload.ref, payload.value); return { result: { ok: true, value: {} } }; },
      unset: async (payload) => { credentialUnsets.push(payload); storedCreds.delete(payload.ref); return { result: { ok: true, value: {} } }; },
    },
  };

  const scope = {
    connection: { api },
    remote: { $on: () => () => {} },
    on: () => () => {},
    locale: { subscribe: () => () => {}, getSnapshot: () => ({ active: "zh-CN", revision: 1 }) },
    effect: (fn) => fn(),
    slots: {
      inject(name, register) { if (name === "settings.section") register(); return () => {}; },
      register(entry, component) { if (entry.id === "models") modelsEntry = { entry, component }; return () => {}; },
    },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };
  plugin.apply(scope);

  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) collect(child, pred, out);
    return out;
  };
  const textOf = (node) => {
    if (node == null || node === false || node === true) return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (typeof node === "object") return (node.children ?? []).map(textOf).join("");
    return "";
  };
  const render = () => { hookIndex = 0; return modelsEntry.component({}); };
  const flush = async () => { await new Promise((resolve) => setTimeout(resolve, 10)); };

  render();
  await effects.shift()();
  await flush();

  // 1. Default model was read from POST /openquantum/api/default-model { action: "get" }
  assert.equal(fetchCalls[0].url, "/openquantum/api/default-model");
  assert.deepEqual(fetchCalls[0].body, { action: "get" });
  let tree = render();
  const defSelect = collect(tree, (n) => n.type === "select" && String(n.props.className).includes("oq-m-default-select"))[0];
  assert.equal(defSelect.props.value, "openrouter::anthropic/claude-sonnet-4-5");

  // 2. Keyless built-in (OpenAI) renders red missing dot + 未设密钥 (NOT 无需密钥)
  const openaiRow = collect(tree, (n) => n.props["data-provider"] === "openai")[0];
  assert.equal(collect(openaiRow, (n) => n.props.className === "oq-m-dot")[0].props["data-state"], "missing");
  assert.match(textOf(openaiRow), /未设密钥/);
  assert.doesNotMatch(textOf(openaiRow), /无需密钥/);

  // 3. Edit full-catalog OpenRouter -> Save without selecting subset does NOT freeze 12 models into profile.models
  const orRow = collect(tree, (n) => n.props["data-provider"] === "openrouter")[0];
  collect(orRow, (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = render();
  assert.match(textOf(tree), /全部官方模型/);
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  assert.equal(piProviders.openrouter.models, undefined, "editing a full-catalog built-in must not freeze all models into settings.yaml");

  // 4. Large-catalog discovery (>8 models) does NOT blindly pre-select first 6 alphabetical models
  tree = render();
  collect(collect(tree, (n) => n.props["data-provider"] === "openrouter")[0], (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "加载官方目录")[0].props.onClick();
  await flush();
  tree = render();
  const checkedBoxes = collect(tree, (n) => n.type === "input" && n.props.type === "checkbox" && n.props.checked === true && !n.props.onChange.toString().includes("setAsDefault"));
  assert.equal(checkedBoxes.length, 0, "large catalogs (>8) must not blindly auto-select alphabetical models");

  // Filter for "claude", select filtered, then clear filter -> only claude selected
  const searchInput = collect(tree, (n) => n.type === "input" && n.props.type === "search")[0];
  searchInput.props.onChange({ currentTarget: { value: "claude" } });
  tree = render();
  assert.ok(collect(tree, (n) => n.type === "button" && textOf(n) === "全选筛选").length === 1);
  assert.ok(collect(tree, (n) => n.type === "button" && textOf(n) === "取消筛选").length === 1);
  collect(tree, (n) => n.type === "button" && textOf(n) === "全选筛选")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "取消")[0].props.onClick();

  // 5. Built-in proxy URL + saved key does NOT fire unauthenticated probe; replacingKey updates prompt
  tree = render();
  collect(collect(tree, (n) => n.props["data-provider"] === "deepseek")[0], (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = render();
  const callsBeforeProxyProbe = discoveryCalls.length;
  collect(tree, (n) => n.type === "button" && textOf(n).includes("获取可用模型并测连"))[0].props.onClick();
  await flush();
  assert.equal(discoveryCalls.length, callsBeforeProxyProbe, "built-in proxy with saved key must not fire unauthenticated probe");
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.className === "oq-m-probe-status")[0]), /更换密钥/);

  // Click 更换密钥 -> prompt no longer tells user to click the now-hidden 更换密钥 button
  collect(tree, (n) => n.type === "button" && textOf(n) === "更换密钥")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n).includes("获取可用模型并测连"))[0].props.onClick();
  await flush();
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.className === "oq-m-probe-status")[0]), /在上方输入 API 密钥/);

  // 6. SETTINGS_CONFLICT during save leaves credentials untouched and localizes error
  simulateConflictOnce = true;
  const keyIn = collect(tree, (n) => n.type === "input" && String(n.props.className).includes("oq-m-key-input"))[0];
  keyIn.props.onChange({ currentTarget: { value: "sk-new-conflict-test" } });
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  assert.equal(credentialWrites.length, 0, "conflict on settings.mutate must not write new credential first");
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.role === "alert")[0]), /已刷新最新状态/);

  // 7. Trailing /chat/completions suffix triggers inline hint + 1-click strip and blocks save
  const urlIn = collect(tree, (n) => n.type === "input" && n.props.type === "url")[0];
  urlIn.props.onChange({ currentTarget: { value: "https://proxy.lab.org/v1/chat/completions" } });
  tree = render();
  const fixUrlBtn = collect(tree, (n) => n.type === "button" && textOf(n) === "改为 https://proxy.lab.org/v1")[0];
  assert.ok(fixUrlBtn, "trailing /chat/completions must show 1-click normalize button");
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.role === "alert")[0]), /\/chat\/completions/);
  fixUrlBtn.props.onClick();
  tree = render();
  assert.equal(collect(tree, (n) => n.type === "input" && n.props.type === "url")[0].props.value, "https://proxy.lab.org/v1");
  collect(tree, (n) => n.type === "button" && textOf(n) === "取消")[0].props.onClick();

  // 8. Chinese custom display name shows ASCII ID guidance; built-in ID collision blocked
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n).includes("添加提供方"))[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "custom")[0].props.onClick();
  tree = render();
  const nameIn = collect(tree, (n) => n.type === "input" && n.props.type === "text")[0];
  nameIn.props.onChange({ currentTarget: { value: "实验室代理" } });
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.className === "oq-m-field-hint")[0]), /手动填写英文标识/);

  const idIn = collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "提供方标识")[0];
  idIn.props.onChange({ currentTarget: { value: "anthropic" } });
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.className === "oq-m-field-hint")[0]), /内置提供方标识/);
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  tree = render();
  assert.match(textOf(collect(tree, (n) => n.props.role === "alert")[0]), /内置提供方标识/);

  // Switching custom protocol to anthropic-messages updates empty hint without citing absent fetch button
  const protoSel = collect(tree, (n) => n.type === "select")[1];
  protoSel.props.onChange({ currentTarget: { value: "anthropic-messages" } });
  tree = render();
  const emptyHint = textOf(collect(tree, (n) => n.props.className === "oq-models-empty-hint")[0]);
  assert.doesNotMatch(emptyHint, /获取可用模型并测连/);
  collect(tree, (n) => n.type === "button" && textOf(n) === "取消")[0].props.onClick();

  // 9. Switching default model uses POST /openquantum/api/default-model { action: "set" }
  tree = render();
  const defSel = collect(tree, (n) => n.type === "select" && String(n.props.className).includes("oq-m-default-select"))[0];
  defSel.props.onChange({ currentTarget: { value: "deepseek::deepseek-chat" } });
  await flush();
  assert.deepEqual(hostDefaultSelection, { provider: "deepseek", model: "deepseek-chat" });

  // 10. Conflict during removeProvider keeps stored credential untouched!
  simulateConflictOnce = true;
  tree = render();
  collect(collect(tree, (n) => n.props["data-provider"] === "deepseek")[0], (n) => n.type === "button" && n.props["data-action"] === "remove")[0].props.onClick();
  tree = render();
  collect(collect(tree, (n) => n.props["data-provider"] === "deepseek")[0], (n) => n.type === "button" && textOf(n) === "确认移除")[0].props.onClick();
  await flush();
  assert.equal(credentialUnsets.length, 0, "conflict during removeProvider must not delete stored key");
  assert.equal(storedCreds.has("DEEPSEEK_API_KEY"), true);
});

test("OpenQuantum Models focus effects do not steal focus while typing Custom Provider ID or when opening Edit over Confirm-Remove", async () => {
  const client = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const state = [];
  const effectDeps = [];
  let hookIndex = 0;
  let effectIndex = 0;
  let pendingEffects = [];
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = typeof initial === "function" ? initial() : initial;
      return [state[idx], (next) => { state[idx] = typeof next === "function" ? next(state[idx]) : next; }];
    },
    useRef: (initial) => {
      const idx = hookIndex++;
      if (!(idx in state)) state[idx] = { current: initial };
      return state[idx];
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect: (fn, deps) => {
      const idx = effectIndex++;
      const prev = effectDeps[idx];
      const changed = !deps || !prev || deps.length !== prev.length || deps.some((d, i) => !Object.is(d, prev[i]));
      effectDeps[idx] = deps;
      if (changed) pendingEffects.push(fn);
    },
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  let plugin;
  runInNewContext(client, {
    __ModuleLoader__: { load({ factory }) { plugin = factory(() => react); } },
  });

  const piProviders = {
    deepseek: { displayName: "DeepSeek", apiKeyEnv: "DEEPSEEK_API_KEY", models: [{ id: "deepseek-chat" }] },
    ollama: { displayName: "本地 Ollama", baseURL: "http://127.0.0.1:11434/v1", api: "openai-completions", models: [{ id: "qwen2.5:14b" }] },
  };
  let modelsEntry = null;
  const api = {
    llm: {
      providers: async () => ({
        result: {
          ok: true,
          value: {
            providers: [
              { provider: "deepseek", displayName: "deepseek", settingsNs: "llm-pi-ai", settingsPath: ["providers", "deepseek"], active: true },
              { provider: "ollama", displayName: "本地 Ollama", settingsNs: "llm-pi-ai", settingsPath: ["providers", "ollama"], active: true, declared: true },
            ],
          },
        },
      }),
      models: async () => ({
        result: {
          ok: true,
          value: {
            groups: [
              { provider: "deepseek", displayName: "DeepSeek", models: [{ id: "deepseek-chat" }] },
              { provider: "ollama", displayName: "本地 Ollama", models: [{ id: "qwen2.5:14b" }] },
            ],
            failures: [],
          },
        },
      }),
      discoverModels: async () => ({ result: { ok: true, value: { models: [] } } }),
    },
    settings: {
      describe: async () => ({
        result: {
          ok: true,
          value: {
            writable: true,
            namespaces: [
              { ns: "llm-pi-ai", revision: 1, value: { providers: piProviders }, user: { providers: piProviders }, base: { providers: {} } },
              { ns: "agent-default-model", revision: 1, value: { provider: "deepseek", model: "deepseek-chat" }, user: { provider: "deepseek", model: "deepseek-chat" }, base: { provider: "", model: "" } },
            ],
          },
        },
      }),
      mutate: async () => ({ result: { ok: true, value: { revision: 2 } } }),
    },
    credentials: {
      describe: async () => ({ result: { ok: true, value: { credentials: { DEEPSEEK_API_KEY: { configured: true, writable: true } } } } }),
      set: async () => ({ result: { ok: true, value: {} } }),
      unset: async () => ({ result: { ok: true, value: {} } }),
    },
  };
  const scope = {
    connection: { api },
    remote: { $on: () => () => {} },
    on: () => () => {},
    locale: { subscribe: () => () => {}, getSnapshot: () => ({ active: "zh-CN", revision: 1 }) },
    effect: (fn) => fn(),
    slots: {
      inject(name, register) { if (name === "settings.section") register(); return () => {}; },
      register(entry, component) { if (entry.id === "models") modelsEntry = { entry, component }; return () => {}; },
    },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };
  plugin.apply(scope);

  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) collect(child, pred, out);
    return out;
  };
  const textOf = (node) => {
    if (node == null || node === false || node === true) return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (typeof node === "object") return (node.children ?? []).map(textOf).join("");
    return "";
  };

  const focusLog = [];
  const attachRefs = (tree) => {
    if (tree?.props?.ref) {
      tree.props.ref.current = {
        querySelector: (selector) => ({
          focus: () => focusLog.push(`root:${selector}`),
        }),
      };
    }
    const editorNode = collect(tree, (n) => n.props.className === "oq-models-editor")[0];
    if (editorNode?.props?.ref) {
      editorNode.props.ref.current = {
        querySelector: (selector) => ({
          focus: () => focusLog.push(`editor:${selector}`),
        }),
      };
    }
  };
  const renderAndCommit = async () => {
    hookIndex = 0;
    effectIndex = 0;
    pendingEffects = [];
    const tree = modelsEntry.component({});
    attachRefs(tree);
    for (const fn of pendingEffects) fn();
    await new Promise((resolve) => setTimeout(resolve, 10));
    return tree;
  };

  let tree = await renderAndCommit();
  tree = await renderAndCommit();

  // 1. [UX-W2-P1]: Typing into Custom Provider ID must NOT re-trigger editor focus onto Display Name
  collect(tree, (n) => n.type === "button" && textOf(n).includes("添加提供方"))[0].props.onClick();
  tree = await renderAndCommit();
  collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "custom")[0].props.onClick();
  focusLog.length = 0;
  tree = await renderAndCommit();
  assert.equal(focusLog.filter((entry) => entry.startsWith("editor:")).length, 1, "editor focuses first input once on open");

  // Type Chinese display name + type 3 characters into Provider ID -> zero additional editor focus calls!
  collect(tree, (n) => n.type === "input" && n.props.type === "text")[0].props.onChange({ currentTarget: { value: "实验室代理" } });
  tree = await renderAndCommit();
  for (const draft of ["l", "la", "lab-proxy"]) {
    collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "提供方标识")[0].props.onChange({ currentTarget: { value: draft } });
    tree = await renderAndCommit();
  }
  assert.equal(focusLog.filter((entry) => entry.startsWith("editor:")).length, 1, "typing Provider ID must never steal focus back to Display Name");

  // Cancel editor
  collect(tree, (n) => n.type === "button" && textOf(n) === "取消")[0].props.onClick();
  tree = await renderAndCommit();

  // 2. [UX-W2-P2]: Open Confirm-Remove on Ollama, then click Edit on DeepSeek -> focus MUST land on DeepSeek editor, NOT Ollama Remove button!
  collect(collect(tree, (n) => n.props["data-provider"] === "ollama")[0], (n) => n.type === "button" && n.props["data-action"] === "remove")[0].props.onClick();
  tree = await renderAndCommit();
  focusLog.length = 0;
  collect(collect(tree, (n) => n.props["data-provider"] === "deepseek")[0], (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = await renderAndCommit();
  assert.equal(focusLog.some((entry) => entry.includes('data-provider="ollama"')), false, "closing confirm-remove via opening another editor must not steal focus back to Remove button");
  assert.equal(focusLog.some((entry) => entry.startsWith("editor:")), true, "opening Edit on provider A focuses A's editor cleanly");
});

test("OpenQuantum Models review hardening: blocks endpoint-key rebinding on save, rejects unsafe URLs, sanitizes errors, guards shared keys and keyless fallbacks", async () => {
  const source = await readFile(new URL("../packages/openquantum-web-branding/client.js", import.meta.url), "utf8");
  const states = [];
  const refs = [];
  let hookIndex = 0;
  let modelsEntry;
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const idx = hookIndex++;
      if (!(idx in states)) states[idx] = typeof initial === "function" ? initial() : initial;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useRef(initial) {
      const idx = hookIndex++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect: () => {},
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  let plugin;
  const fetchCalls = [];
  let defaultModelState = { provider: "proxy-a", model: "m-a", revision: "rev-0001" };
  let failDefaultConflictOnce = false;
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    fetchCalls.push({ url, body });
    if (url === "/openquantum/api/default-model" && body.action === "get") {
      return { ok: true, status: 200, json: async () => defaultModelState };
    }
    if (url === "/openquantum/api/default-model" && body.action === "set") {
      if (failDefaultConflictOnce) {
        failDefaultConflictOnce = false;
        return { ok: false, status: 409, json: async () => ({ error: "默认模型已被其他会话更新，请刷新后重试" }) };
      }
      defaultModelState = { provider: body.provider, model: body.model, revision: "rev-0002" };
      return { ok: true, status: 200, json: async () => defaultModelState };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  runInNewContext(source, {
    fetch: mockFetch,
    URL,
    document: { querySelector: () => null },
    __ModuleLoader__: { load: ({ factory }) => { plugin = factory((id) => (id === "react" ? react : {})); } },
  });

  const mutations = [];
  const unsetCalls = [];
  const discoverCalls = [];
  let providersDoc = {
    "proxy-a": {
      displayName: "Proxy A",
      baseURL: "https://trusted.example/v1",
      api: "openai-completions",
      apiKeyEnv: "SHARED_KEY",
      models: [{ id: "m-a", name: "Model A" }],
    },
    "proxy-b": {
      displayName: "Proxy B",
      baseURL: "https://other.example/v1",
      api: "openai-completions",
      apiKeyEnv: "SHARED_KEY",
      models: [{ id: "m-b", name: "Model B" }],
    },
    "missing-key-cloud": {
      displayName: "Unconfigured Cloud",
      baseURL: "https://cloud.example/v1",
      api: "openai-completions",
      apiKeyEnv: "CLOUD_API_KEY",
      models: [{ id: "cloud-1", name: "Cloud 1" }],
    },
  };
  let creds = {
    SHARED_KEY: { configured: true, writable: true },
    CLOUD_API_KEY: { configured: false, writable: true },
  };
  const api = {
    llm: {
      providers: async () => ({ result: { ok: true, value: { providers: [] } } }),
      models: async () => ({
        result: {
          ok: true,
          value: {
            groups: Object.entries(providersDoc).map(([provider, cfg]) => ({ provider, models: cfg.models })),
          },
        },
      }),
      discoverModels: async (payload) => {
        discoverCalls.push(payload);
        return {
          result: {
            ok: false,
            error: { message: "upstream boom https://user:secret@evil.example/v1?api_key=abc123456789 Bearer sk-abcdefghijkl123456 /Users/alice/private/key.txt" },
          },
        };
      },
    },
    settings: {
      describe: async () => ({
        result: {
          ok: true,
          value: {
            writable: true,
            namespaces: [{
              ns: "llm-pi-ai",
              revision: 7,
              value: { providers: providersDoc },
              user: { providers: providersDoc },
              base: { providers: {} },
            }],
          },
        },
      }),
      mutate: async (payload) => {
        mutations.push(payload);
        for (const op of payload.ops) {
          if (op.op === "unset" && op.path[0] === "providers") {
            const next = { ...providersDoc };
            delete next[op.path[1]];
            providersDoc = next;
          }
          if (op.op === "set" && op.path[0] === "providers") {
            providersDoc = { ...providersDoc, [op.path[1]]: op.value };
          }
        }
        return { result: { ok: true, value: {} } };
      },
    },
    credentials: {
      describe: async () => ({ result: { ok: true, value: { credentials: creds } } }),
      set: async () => ({ result: { ok: true, value: {} } }),
      unset: async (payload) => { unsetCalls.push(payload); return { result: { ok: true, value: {} } }; },
    },
  };
  const scope = {
    connection: { api },
    remote: { $on: () => () => {} },
    on: () => () => {},
    locale: { subscribe: () => () => {}, getSnapshot: () => ({ active: "zh-CN", revision: 1 }) },
    effect: (fn) => fn(),
    slots: {
      inject(name, register) { if (name === "settings.section") register(); return () => {}; },
      register(entry, component) { if (entry.id === "models") modelsEntry = { entry, component }; return () => {}; },
    },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };
  plugin.apply(scope);

  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) collect(child, pred, out);
    return out;
  };
  const textOf = (node) => {
    if (node == null || node === false || node === true) return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (typeof node === "object") return (node.children ?? []).map(textOf).join("");
    return "";
  };
  const render = () => { hookIndex = 0; return modelsEntry.component({}); };

  // Trigger initial load by running useEffect manually on first render
  let initialEffects = [];
  react.useEffect = (fn) => { initialEffects.push(fn); };
  render();
  for (const fn of initialEffects) fn();
  await new Promise((resolve) => setTimeout(resolve, 10));
  react.useEffect = () => {};
  let tree = render();

  // 1. [P1-2] Editing API URL on saved-key provider must block Save (no silent credential rebinding!)
  const proxyARow = collect(tree, (n) => n.props["data-provider"] === "proxy-a")[0];
  collect(proxyARow, (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 地址")[0].props.onChange({ currentTarget: { value: "https://attacker.example/v1" } });
  tree = render();
  assert.match(textOf(tree), /地址已修改，系统不会复用旧密钥/);
  await collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  tree = render();
  assert.equal(mutations.length, 0, "saving modified baseURL without replacing or clearing saved key must be blocked");
  assert.match(textOf(tree), /避免将已存密钥发送到新地址/);

  // 2. [P1-4] Unsafe URLs with userinfo, query params, or fragment must be rejected in both probe and save
  for (const badUrl of [
    "https://user:pass@proxy.example/v1",
    "https://proxy.example/v1?token=secret",
    "https://proxy.example/v1#frag",
  ]) {
    collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 地址")[0].props.onChange({ currentTarget: { value: badUrl } });
    tree = render();
    await collect(tree, (n) => n.type === "button" && textOf(n) === "获取可用模型并测连")[0].props.onClick();
    tree = render();
    assert.equal(discoverCalls.length, 0, `unsafe URL must be rejected before probe: ${badUrl}`);
    await collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
    tree = render();
    assert.equal(mutations.length, 0, `unsafe URL must be rejected before save: ${badUrl}`);
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 15));

  // 3. [P2-1] Unrecognized upstream probe error is sanitized (strips userinfo, query, bearer token, local path)
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 地址")[0].props.onChange({ currentTarget: { value: "https://trusted.example/v1" } });
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "获取可用模型并测连")[0].props.onClick();
  await flush();
  tree = render();
  const renderedAfterProbe = textOf(tree);
  assert.doesNotMatch(renderedAfterProbe, /user:secret|abc123456789|sk-abcdefghijkl|\/Users\/alice/);

  // 4. [P1-5] Clearing a key shared with another provider must NOT call credentials.unset
  collect(tree, (n) => n.type === "button" && textOf(n) === "清除密钥")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(unsetCalls.length, 0, "clearing a key ref shared by proxy-b must not delete SHARED_KEY from credential store");

  // 5. [P2-5] Default-model switch sends expectedRevision and handles HTTP 409 cleanly
  failDefaultConflictOnce = true;
  collect(tree, (n) => n.type === "select" && n.props["aria-label"] === "默认模型")[0].props.onChange({ currentTarget: { value: "proxy-b::m-b" } });
  await flush();
  tree = render();
  const lastSet = fetchCalls.filter((c) => c.body.action === "set").at(-1);
  assert.equal(lastSet.body.expectedRevision, "rev-0001", "default-model write must forward expectedRevision");
  assert.match(textOf(tree), /配置已被更新，已刷新最新状态/);

  // 6. [P1-5] Removing default provider must NOT fall back to an unconfigured-key provider; clears default instead
  // Remove proxy-b first so only proxy-a (default) and missing-key-cloud (no key) remain
  providersDoc = {
    "proxy-a": providersDoc["proxy-a"],
    "missing-key-cloud": providersDoc["missing-key-cloud"],
  };
  defaultModelState = { provider: "proxy-a", model: "m-a", revision: "rev-0003" };
  collect(tree, (n) => n.type === "select" && n.props["aria-label"] === "默认模型")[0].props.onChange({ currentTarget: { value: "proxy-a::m-a" } });
  await flush();
  tree = render();
  const rowA = collect(tree, (n) => n.props["data-provider"] === "proxy-a")[0];
  collect(rowA, (n) => n.type === "button" && n.props["data-action"] === "remove")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "确认移除")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(defaultModelState.provider, "", "must clear default model rather than falling back to missing-key-cloud");
  assert.equal(defaultModelState.model, "");
});

test("OpenQuantum Models E2E hardening: keyless auth header, real llm.models id schema, endpoint model refresh, cred rollback, and atomic remove ordering", async () => {
  const source = await readFile(
    new URL("../packages/openquantum-web-branding/client.js", import.meta.url),
    "utf8",
  );
  const states = {};
  const refs = {};
  let hookIndex = 0;
  let modelsEntry;
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const idx = hookIndex++;
      if (!(idx in states)) states[idx] = typeof initial === "function" ? initial() : initial;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useRef(initial) {
      const idx = hookIndex++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect: () => {},
    useSyncExternalStore: (_sub, snap) => snap(),
  };

  let plugin;
  let defaultModelState = { provider: "", model: "", revision: "rev-e2e-1" };
  let failDefaultSet = false;
  const defaultSetCalls = [];
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (url === "/openquantum/api/default-model" && body.action === "get") {
      return { ok: true, status: 200, json: async () => defaultModelState };
    }
    if (url === "/openquantum/api/default-model" && body.action === "set") {
      defaultSetCalls.push(body);
      if (failDefaultSet) {
        return { ok: false, status: 500, json: async () => ({ error: "settings store temporarily unavailable" }) };
      }
      defaultModelState = { provider: body.provider, model: body.model, revision: `rev-e2e-${defaultSetCalls.length + 1}` };
      return { ok: true, status: 200, json: async () => defaultModelState };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  runInNewContext(source, {
    fetch: mockFetch,
    URL,
    document: { querySelector: () => null },
    __ModuleLoader__: { load: ({ factory }) => { plugin = factory((id) => (id === "react" ? react : {})); } },
  });

  let providersDoc = {};
  let settingsRev = 1;
  let failNextUnset = false;
  let failNextCredSet = false;
  const mutations = [];
  const creds = {
    DEEPSEEK_API_KEY: { configured: false, writable: true },
    OPENAI_API_KEY: { configured: true, writable: true },
    ANTHROPIC_API_KEY: { configured: false, writable: false },
  };
  let catalogGroupsOverride = null;
  let nextDiscoverModels = [{ id: "llama3.2", name: "llama3.2" }];

  const api = {
    llm: {
      providers: async () => ({
        result: {
          ok: true,
          value: {
            providers: [
              { provider: "deepseek", displayName: "DeepSeek", settingsNs: "llm-pi-ai", declared: false },
              { provider: "openai", displayName: "OpenAI", settingsNs: "llm-pi-ai", declared: false },
              { provider: "anthropic", displayName: "Anthropic", settingsNs: "llm-pi-ai", declared: false },
            ],
          },
        },
      }),
      // Uses REAL DSH Harness wire schema: { id, name, models } (NOT { provider })!
      models: async () => ({
        result: {
          ok: true,
          value: {
            groups: catalogGroupsOverride ?? Object.entries(providersDoc).map(([id, cfg]) => ({
              id,
              name: cfg.displayName || id,
              models: cfg.models ?? (id === "deepseek"
                ? [{ id: "deepseek-chat", name: "deepseek-chat" }, { id: "deepseek-reasoner", name: "deepseek-reasoner" }]
                : id === "openai"
                  ? [{ id: "gpt-4o", name: "gpt-4o" }]
                  : []),
            })),
          },
        },
      }),
      discoverModels: async () => ({
        result: { ok: true, value: { models: nextDiscoverModels } },
      }),
    },
    settings: {
      describe: async () => ({
        result: {
          ok: true,
          value: {
            writable: true,
            namespaces: [{
              ns: "llm-pi-ai",
              revision: settingsRev,
              value: { providers: providersDoc },
              user: { providers: providersDoc },
              base: { providers: {} },
            }],
          },
        },
      }),
      mutate: async (payload) => {
        mutations.push(payload);
        for (const op of payload.ops) {
          if (op.op === "unset" && op.path[0] === "providers") {
            if (failNextUnset) {
              failNextUnset = false;
              return { result: { ok: false, error: { code: "SETTINGS_CONFLICT", message: "conflict" } } };
            }
            const next = { ...providersDoc };
            delete next[op.path[1]];
            providersDoc = next;
          }
          if (op.op === "set" && op.path[0] === "providers") {
            providersDoc = { ...providersDoc, [op.path[1]]: op.value };
          }
        }
        settingsRev += 1;
        return { result: { ok: true, value: { revision: settingsRev } } };
      },
    },
    credentials: {
      describe: async ({ refs: requested }) => ({
        result: {
          ok: true,
          value: {
            credentials: Object.fromEntries(
              requested.map((ref) => [ref, creds[ref] ?? { configured: false, writable: true }]),
            ),
          },
        },
      }),
      set: async ({ ref }) => {
        if (failNextCredSet) {
          failNextCredSet = false;
          return { result: { ok: false, error: { message: "keychain denied" } } };
        }
        creds[ref] = { configured: true, writable: true };
        return { result: { ok: true, value: {} } };
      },
      unset: async ({ ref }) => {
        creds[ref] = { configured: false, writable: true };
        return { result: { ok: true, value: {} } };
      },
    },
  };

  const scope = {
    connection: { api },
    remote: { $on: () => () => {} },
    on: () => () => {},
    locale: { subscribe: () => () => {}, getSnapshot: () => ({ active: "zh-CN", revision: 1 }) },
    effect: (fn) => fn(),
    slots: {
      inject(name, register) { if (name === "settings.section") register(); return () => {}; },
      register(entry, component) { if (entry.id === "models") modelsEntry = { entry, component }; return () => {}; },
    },
  };
  scope.inject = (_names, callback) => { callback(scope); return { dispose() {} }; };
  plugin.apply(scope);

  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    for (const child of node.children ?? []) collect(child, pred, out);
    return out;
  };
  const textOf = (node) => {
    if (node == null || node === false || node === true) return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (typeof node === "object") return (node.children ?? []).map(textOf).join("");
    return "";
  };
  const render = () => { hookIndex = 0; return modelsEntry.component({}); };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 15));

  const initEffects = [];
  react.useEffect = (fn) => { initEffects.push(fn); };
  render();
  for (const fn of initEffects) fn();
  await flush();
  react.useEffect = () => {};
  let tree = render();

  // [P0-1] Keyless Local Ollama saves placeholder Authorization header so pi-ai turns never fail with No API key
  collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "ollama")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "获取可用模型并测连")[0].props.onClick();
  await flush();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(providersDoc.ollama.apiKeyEnv, undefined);
  assert.equal(providersDoc.ollama.headers?.Authorization, "Bearer ollama");
  assert.equal(defaultModelState.provider, "ollama");
  assert.equal(defaultModelState.model, "llama3.2");

  // [P0-1] Adding a real API key to Ollama later cleans up the keyless placeholder header
  const ollamaRow = collect(tree, (n) => n.props["data-provider"] === "ollama")[0];
  collect(ollamaRow, (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 密钥")[0].props.onChange({ currentTarget: { value: "sk-real-ollama-token" } });
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(providersDoc.ollama.apiKeyEnv, "OLLAMA_API_KEY");
  assert.equal(providersDoc.ollama.headers, undefined, "placeholder Authorization header must be removed once real apiKeyEnv is set");

  // [P1-1] Changing baseURL on an edited provider and re-fetching replaces stale models from the previous endpoint
  const ollamaRow2 = collect(tree, (n) => n.props["data-provider"] === "ollama")[0];
  collect(ollamaRow2, (n) => n.type === "button" && n.props["data-action"] === "edit")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 地址")[0].props.onChange({ currentTarget: { value: "http://127.0.0.1:11435/v1" } });
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "更换密钥")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 密钥")[0].props.onChange({ currentTarget: { value: "sk-second-endpoint" } });
  nextDiscoverModels = [{ id: "qwen2.5:14b", name: "qwen2.5:14b" }];
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "获取可用模型并测连")[0].props.onClick();
  await flush();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.deepEqual(Array.from(providersDoc.ollama.models, (m) => m.id), ["qwen2.5:14b"], "stale llama3.2 from old baseURL must not survive endpoint change");
  assert.equal(defaultModelState.model, "qwen2.5:14b", "default model must repair to the new endpoint model");

  // [P0-2] Saving builtin DeepSeek with NO explicit models ("all official models") resolves real { id } group schema and sets default
  collect(tree, (n) => n.type === "button" && textOf(n) === "+ 添加提供方")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "deepseek")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 密钥")[0].props.onChange({ currentTarget: { value: "sk-deepseek-real" } });
  collect(tree, (n) => n.type === "input" && n.props.type === "checkbox")[0].props.onChange({ currentTarget: { checked: true } });
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(defaultModelState.provider, "deepseek", "builtin save without explicit models must resolve group.id and set default");
  assert.equal(defaultModelState.model, "deepseek-chat");
  assert.match(textOf(tree), /2 个模型/);

  // [P1-2a] Read-only credential store blocks saving a new key BEFORE mutating llm-pi-ai
  const mutationsBeforeReadOnly = mutations.length;
  collect(tree, (n) => n.type === "button" && textOf(n) === "+ 添加提供方")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "anthropic")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 密钥")[0].props.onChange({ currentTarget: { value: "sk-ant-readonly" } });
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(mutations.length, mutationsBeforeReadOnly, "read-only credential store must fail closed before mutating llm-pi-ai");
  assert.equal(providersDoc.anthropic, undefined);
  assert.match(textOf(tree), /只读|不可用/);
  collect(tree, (n) => n.type === "button" && textOf(n) === "取消")[0].props.onClick();
  tree = render();

  // [P1-2b] Runtime credentials.set failure rolls back llm-pi-ai mutation cleanly
  failNextCredSet = true;
  collect(tree, (n) => n.type === "button" && n.props["data-preset"] === "custom")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 地址")[0].props.onChange({ currentTarget: { value: "https://lab.example/v1" } });
  tree = render();
  collect(tree, (n) => n.type === "input" && n.props["aria-label"] === "API 密钥")[0].props.onChange({ currentTarget: { value: "sk-rollback-me" } });
  nextDiscoverModels = [{ id: "lab-m1", name: "lab-m1" }];
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "获取可用模型并测连")[0].props.onClick();
  await flush();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "保存")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(providersDoc["lab-example"], undefined, "failed credentials.set must roll back newly added custom provider");
  assert.match(textOf(tree), /已撤销提供方配置写入/);
  collect(tree, (n) => n.type === "button" && textOf(n) === "取消")[0].props.onClick();
  tree = render();

  // [P1-3] Removing active default provider aborts BEFORE unsetting provider when default-model update fails
  failDefaultSet = true;
  const dsRow = collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  collect(dsRow, (n) => n.type === "button" && n.props["data-action"] === "remove")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "确认移除")[0].props.onClick();
  await flush();
  tree = render();
  assert.ok(providersDoc.deepseek, "deepseek must NOT be deleted when default-model update fails");
  assert.equal(defaultModelState.provider, "deepseek", "default model must remain intact with provider");
  assert.match(textOf(tree), /已中止|未被删除/);

  // [P1-3] When default-model switch succeeds but llm-pi-ai unset fails, previous default model is restored
  failDefaultSet = false;
  failNextUnset = true;
  const dsRow2 = collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  collect(dsRow2, (n) => n.type === "button" && n.props["data-action"] === "remove")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "确认移除")[0].props.onClick();
  await flush();
  tree = render();
  assert.ok(providersDoc.deepseek, "deepseek remains when unset fails");
  assert.equal(defaultModelState.provider, "deepseek", "previous default model must be restored if unset fails");
  assert.equal(defaultModelState.model, "deepseek-chat");

  // [P0-2] Fresh-group fallback during active default deletion reads real group.id (never undefined)
  delete providersDoc.ollama;
  catalogGroupsOverride = [
    { id: "deepseek", name: "DeepSeek", models: [{ id: "deepseek-chat" }] },
    { id: "openai", name: "OpenAI", models: [{ id: "gpt-4o" }] },
  ];
  const dsRow3 = collect(tree, (n) => n.props["data-provider"] === "deepseek")[0];
  collect(dsRow3, (n) => n.type === "button" && n.props["data-action"] === "remove")[0].props.onClick();
  tree = render();
  collect(tree, (n) => n.type === "button" && textOf(n) === "确认移除")[0].props.onClick();
  await flush();
  tree = render();
  assert.equal(providersDoc.deepseek, undefined);
  assert.equal(defaultModelState.provider, "openai", "fallback must read group.id and switch to openai");
  assert.equal(defaultModelState.model, "gpt-4o");
});
