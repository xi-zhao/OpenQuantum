import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export function createCdpClient(socket, { timeoutMs = 15_000 } = {}) {
  const pending = new Map();
  let nextId = 0;
  let closedError = null;
  const openState = socket.OPEN ?? WebSocket.OPEN;
  const connectingState = socket.CONNECTING ?? WebSocket.CONNECTING;
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data), request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id); clearTimeout(request.timer);
    if (message.error || message.result?.exceptionDetails) request.reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
    else request.resolve(message.result);
  });
  const fail = (error = new Error("Desktop renderer disconnected")) => {
    closedError ??= error instanceof Error ? error : new Error("Desktop renderer disconnected");
    for (const [id, request] of pending) {
      clearTimeout(request.timer);
      pending.delete(id);
      request.reject(closedError);
    }
  };
  socket.addEventListener("error", () => fail());
  socket.addEventListener("close", () => fail());
  const command = (method, params = {}) => {
    if (closedError) return Promise.reject(closedError);
    if (socket.readyState !== openState) {
      if (socket.readyState === connectingState) return Promise.reject(new Error("Desktop renderer is not connected"));
      fail();
      return Promise.reject(closedError);
    }
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Desktop settings probe timed out: ${method}`)); }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        fail(error);
      }
    });
  };
  return { command, fail, pending };
}

/** Exercise the shipped settings iframe with Chromium input, not synthetic DOM wheel events. */
export async function verifyDesktopSettingsScrolling(port) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3_000) })).json();
  const target = targets.find(entry => entry.type === "page" && /^https?:/.test(entry.url));
  assert.ok(target, "Desktop renderer must be available");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const { command, fail } = createCdpClient(socket);
  const evaluate = async expression => (await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const inside = expression => evaluate(`(() => { const frame = document.querySelector("iframe.oq-plugin-settings"); const doc = frame.contentDocument; return (${expression}); })()`);
  async function waitFor(expression, message = "Desktop settings did not finish rendering") {
    for (let attempt = 0; attempt < 80; attempt++) { if (await evaluate(expression)) return; await delay(100); }
    throw new Error(message);
  }
  async function wheel(selector, scrollSelector, deltaY = 420) {
    const point = await inside(`(() => { const area = doc.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); const host = frame.getBoundingClientRect(); return {x: host.x + area.x + 12, y: host.y + Math.max(0, area.y) + 12}; })()`);
    const scrolling = `doc.querySelector(${JSON.stringify(scrollSelector)})`;
    const before = await inside(`${scrolling}.scrollTop`);
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await command("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY });
    await waitFor(`document.querySelector("iframe.oq-plugin-settings") && (() => { const doc = document.querySelector("iframe.oq-plugin-settings").contentDocument; return ${scrolling}.scrollTop > ${before}; })()`, `Wheel over ${selector} must scroll ${scrollSelector} from ${before}`);
    // Finish the gesture before resetting positions or changing focus.
    await delay(500);
    const after = await inside(`${scrolling}.scrollTop`);
    assert.ok(after > before, `Wheel over ${selector} must scroll ${scrollSelector} (${before} -> ${after})`);
    return { before, after };
  }
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Desktop renderer connection timed out")), 3_000);
      socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Desktop renderer connection failed")); }, { once: true });
    });
    await command("Page.bringToFront");
    await evaluate('document.querySelector(".oq-settings-trigger").click()');
    await waitFor('Boolean(document.querySelector(\'.oq-settings-nav button[data-section="openquantum-capabilities"]\'))');
    await evaluate('document.querySelector(\'.oq-settings-nav button[data-section="openquantum-capabilities"]\').click()');
    await waitFor('document.querySelector("iframe.oq-plugin-settings")?.contentDocument?.querySelector("#content")?.getAttribute("aria-busy") === "false"');
    const doctor = await inside(`fetch("/openquantum/api/oq-doctor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "snapshot" }) }).then(async r => ({ status: r.status, body: await r.json() }))`);
    assert.equal(doctor.status, 200, "Installed Desktop /openquantum/api/oq-doctor must succeed");
    assert.ok(doctor.body?.catalog?.capabilitiesCount > 0 && doctor.body?.catalog?.bundledEnvsCount > 0, `Installed Desktop doctor must resolve bundled Skill Suite catalog: ${JSON.stringify(doctor.body)}`);
    const results = [];
    for (const size of [{ width: 1280, height: 808 }, { width: 1000, height: 540 }, { width: 600, height: 700 }]) {
      await command("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false });
      await inside('(() => { doc.querySelector("[data-tab=runtime]").click(); doc.querySelector("[data-tab=skills]").click(); doc.scrollingElement.scrollTop = 0; return true; })()');
      const catalogWheel = await wheel("#toolbar", ".catalog-pane");
      await inside('(() => { const pane = doc.querySelector(".catalog-pane"); pane.scrollTop = 0; frame.focus(); pane.focus({ preventScroll: true }); return true; })()');
      await command("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "PageDown", code: "PageDown", windowsVirtualKeyCode: 34, ...(process.platform === "darwin" ? { nativeVirtualKeyCode: 121 } : {}) });
      await command("Input.dispatchKeyEvent", { type: "keyUp", key: "PageDown", code: "PageDown", windowsVirtualKeyCode: 34, ...(process.platform === "darwin" ? { nativeVirtualKeyCode: 121 } : {}) });
      await waitFor('document.querySelector("iframe.oq-plugin-settings").contentDocument.querySelector(".catalog-pane").scrollTop > 0', "PageDown must scroll the focused catalog");
      await delay(300);
      const keyboard = await inside('({top: doc.querySelector(".catalog-pane").scrollTop, active: doc.activeElement.className, focused: doc.hasFocus(), hostActive: document.activeElement.className})');
      assert.ok(keyboard.top > 0, `Keyboard PageDown must scroll the focused catalog: ${JSON.stringify(keyboard)}`);
      const remembered = await inside('(() => { const pane = doc.querySelector(".catalog-pane"); const before = pane.scrollTop; doc.querySelector(".catalog-item").click(); return before; })()');
      if (size.width <= 720) await inside('doc.querySelector(".back-to-list").click()');
      assert.equal(await inside('doc.querySelector(".catalog-pane").scrollTop'), remembered, "Selecting a row and returning retains catalog position");
      await inside('(() => { const input = doc.querySelector("#search"); input.value = "quantum-sdk-workbench"; input.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true })); doc.querySelector(".catalog-item").click(); for (const detail of doc.querySelectorAll(".detail-pane details")) detail.open = true; doc.querySelector(".detail-pane").scrollTop = 0; doc.scrollingElement.scrollTop = 0; return true; })()');
      const detailWheel = await wheel(".detail-pane", ".detail-pane");
      await wheel(".detail-pane", ".detail-pane", 100_000);
      const bottom = await inside('(() => { const pane = doc.querySelector(".detail-pane"); return pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1; })()');
      assert.ok(bottom, "Wheel input must reach the last detail controls");
      const geometry = await inside('({viewport: frame.clientHeight, pane: doc.querySelector(".detail-pane").clientHeight, document: doc.scrollingElement.scrollHeight, app: doc.querySelector("#app").offsetHeight})');
      assert.ok(geometry.pane >= geometry.viewport * .6, "Catalog and detail must occupy most of the settings workspace");
      assert.ok(geometry.document <= geometry.app + 1, "Hidden form labels must not create blank document overflow");
      assert.ok(geometry.document <= geometry.viewport + 1, "Settings must fit the host without clipping pane bottoms");
      assert.ok(await inside('(() => { const rect = doc.querySelector("footer").getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= frame.clientHeight + 1; })()'), "The complete footer must remain inside the host viewport");
      results.push({ ...size, geometry, catalogWheel, keyboardPageDown: true, catalogPositionRetained: true, detailWheel, detailBottomReachable: bottom, footerVisible: true });
      await inside('(() => { const input = doc.querySelector("#search"); input.value = ""; input.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true })); return true; })()');
    }
    return results;
  } finally {
    if (socket.readyState === WebSocket.OPEN) await command("Emulation.clearDeviceMetricsOverride").catch(() => {});
    socket.close(); fail();
  }
}
