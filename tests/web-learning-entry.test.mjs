import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

import { apply as applyWebLearning } from "../runtime/openquantum/web-learning/index.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const HARNESS_INDEX = "<!doctype html><html><head><title>OpenQuantum</title></head><body></body></html>";

test("web-learning hides the retired sidebar entry by default while keeping API route intact", () => {
  for (const showEntry of [false, true]) {
    let transform = null;
    const routes = [];
    const ctx = {
      webServer: {
        tapIndex(fn) { transform = fn; return () => {}; },
        register(route) { routes.push(route.path); return () => {}; },
      },
      connection: { requestRejection: () => undefined },
      llm: {},
      agentDefaultModel: { currentSelection: () => null },
      attachments: {},
      effect(fn) { return fn(); },
    };

    applyWebLearning(ctx, { showEntry });
    assert.deepEqual(routes, ["/openquantum/api/learning"]);
    if (showEntry) {
      assert.equal(transform, null);
    } else {
      assert.equal(typeof transform, "function");
      const html = transform(HARNESS_INDEX);
      assert.match(html, /<meta name="openquantum-learning-entry" content="hidden" \/>/);
      assert.equal(transform(html), html, "index transform must be idempotent");
    }
  }
});

test("web-learning client skips sidebar.footer.action when hidden meta marker is present", async () => {
  const result = await build({
    absWorkingDir: root,
    entryPoints: ["runtime/openquantum/web-learning/client.jsx"],
    bundle: true,
    platform: "browser",
    format: "cjs",
    write: false,
    jsx: "transform",
    external: ["react"],
    loader: { ".css": "text" },
    logLevel: "silent",
  });
  const code = result.outputFiles[0].text;
  const loadClient = (hidden) => {
    const moduleObj = { exports: {} };
    runInNewContext(code, {
      module: moduleObj,
      exports: moduleObj.exports,
      require: (id) => {
        assert.equal(id, "react");
        return { createElement: () => null, Fragment: "fragment", useEffect() {}, useRef: () => ({}), useState: (v) => [v, () => {}] };
      },
      document: {
        querySelector: (selector) => hidden && selector.includes("openquantum-learning-entry") ? {} : null,
      },
    });
    return moduleObj.exports;
  };

  for (const hidden of [true, false]) {
    const plugin = loadClient(hidden);
    const registered = [];
    plugin.apply({
      locale: { bind: () => (key) => key },
      slots: {
        inject(_slot, register) { register(); },
        register(entry) { registered.push(entry); return () => {}; },
      },
    });
    assert.equal(registered.length, hidden ? 0 : 1);
  }
});
