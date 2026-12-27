import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createHostRpcClient } from "../scripts/verify-codex-plugin-host.mjs";
import { createCdpClient } from "../scripts/lib/desktop-settings-smoke.mjs";

function fakeChildProcess() {
  const child = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const written = [];
  stdin.on("data", (chunk) => written.push(chunk.toString("utf8")));
  Object.assign(child, {
    stdin,
    stdout,
    stderr,
    exitCode: null,
    signalCode: null,
    killed: false,
    kill() {
      child.killed = true;
      if (child.exitCode === null) {
        child.exitCode = 0;
        queueMicrotask(() => child.emit("exit", 0, null));
      }
    },
  });
  return { child, written };
}

class FakeWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  CONNECTING = 0;
  OPEN = 1;
  CLOSING = 2;
  CLOSED = 3;
  readyState = FakeWebSocket.OPEN;
  sent = [];
  send(data) {
    // Matches WHATWG/Node 24 WebSocket: calling send() after CLOSED does NOT throw.
    this.sent.push(data);
  }
  close() {
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatchEvent(new Event("close"));
  }
}

test("verify-codex-plugin-host RPC clears pending on response, error, timeout, and host disconnect", async () => {
  const { child, written } = fakeChildProcess();
  const client = createHostRpcClient(child);

  const okCall = client.call("initialize", { version: "1" }, 5000);
  assert.equal(client.pending.size, 1);
  const firstReq = JSON.parse(written.at(-1));
  child.stdout.write(`${JSON.stringify({ id: firstReq.id, result: { ok: true } })}\n`);
  assert.deepEqual(await okCall, { ok: true });
  assert.equal(client.pending.size, 0);

  const errCall = client.call("bad/method", {}, 5000);
  const secondReq = JSON.parse(written.at(-1));
  child.stdout.write(`${JSON.stringify({ id: secondReq.id, error: { message: "boom" } })}\n`);
  await assert.rejects(errCall, /boom/);
  assert.equal(client.pending.size, 0);

  // Timeout must remove the timed-out entry from pending before rejecting.
  await assert.rejects(client.call("slow/method", {}, 15), /Host timeout: slow\/method/);
  assert.equal(client.pending.size, 0);

  // Child exit must immediately reject in-flight calls and latch disconnect for subsequent calls.
  const inflight = client.call("skills/list", {}, 60_000);
  assert.equal(client.pending.size, 1);
  child.exitCode = 1;
  child.emit("exit", 1, null);
  await assert.rejects(inflight, /Host exited \(1\)/);
  assert.equal(client.pending.size, 0);

  const postDisconnect = client.call("after/exit", {}, 60_000);
  await assert.rejects(postDisconnect, /Host exited \(1\)/);
  assert.equal(client.pending.size, 0);

  await client.close();
});

test("verify-codex-plugin-host RPC rejects on stdin error and non-writable stdin immediately", async () => {
  const { child } = fakeChildProcess();
  const client = createHostRpcClient(child);

  const inflight = client.call("skills/list", {}, 60_000);
  child.stdin.emit("error", new Error("EPIPE broken pipe"));
  await assert.rejects(inflight, /EPIPE broken pipe/);
  assert.equal(client.pending.size, 0);
  await assert.rejects(client.call("after/stdin-error", {}, 60_000), /EPIPE broken pipe/);
  assert.equal(client.pending.size, 0);

  await client.close();

  const second = fakeChildProcess();
  second.child.stdin.end();
  const secondClient = createHostRpcClient(second.child);
  await assert.rejects(secondClient.call("unwritable", {}, 60_000), /Host disconnected/);
  assert.equal(secondClient.pending.size, 0);
  await secondClient.close();
});

test("desktop-settings-smoke CDP client rejects pending on close and rejects post-disconnect calls immediately", async () => {
  const socket = new FakeWebSocket();
  const client = createCdpClient(socket, { timeoutMs: 25 });

  const ok = client.command("Page.bringToFront");
  const req1 = JSON.parse(socket.sent.at(-1));
  socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ id: req1.id, result: { brought: true } }) }));
  assert.deepEqual(await ok, { brought: true });
  assert.equal(client.pending.size, 0);

  await assert.rejects(client.command("Runtime.slow"), /Desktop settings probe timed out: Runtime\.slow/);
  assert.equal(client.pending.size, 0);

  const inflight = client.command("Runtime.evaluate", { expression: "1+1" });
  assert.equal(client.pending.size, 1);
  const sentCountBeforeClose = socket.sent.length;
  socket.close();
  await assert.rejects(inflight, /Desktop renderer disconnected/);
  assert.equal(client.pending.size, 0);

  // Calling command() after WebSocket close must reject immediately without calling send() or hanging.
  await assert.rejects(client.command("Runtime.afterClose"), /Desktop renderer disconnected/);
  assert.equal(client.pending.size, 0);
  assert.equal(socket.sent.length, sentCountBeforeClose);

  // Even if readyState is already CLOSED before a close event fires, command() rejects immediately.
  const closedSocket = new FakeWebSocket();
  closedSocket.readyState = FakeWebSocket.CLOSED;
  const closedClient = createCdpClient(closedSocket, { timeoutMs: 60_000 });
  await assert.rejects(closedClient.command("Page.reload"), /Desktop renderer disconnected/);
  assert.equal(closedClient.pending.size, 0);
  assert.equal(closedSocket.sent.length, 0);
});

const siteMainPath = new URL("../site/main.mjs", import.meta.url);
const siteMainSource = await readFile(siteMainPath, "utf8");

function runSiteMain({ initialReduceMotion = false } = {}) {
  let now = 0;
  let nextTimerId = 1;
  const timers = new Map();
  const clearedTimerIds = [];
  const observers = [];
  const animations = [];
  const reduceListeners = [];

  const fakeSetTimeout = (fn, delayMs) => {
    const id = nextTimerId++;
    timers.set(id, { id, fn, fireAt: now + delayMs });
    return id;
  };
  const fakeClearTimeout = (id) => {
    clearedTimerIds.push(id);
    timers.delete(id);
  };
  const advanceTime = (ms) => {
    const target = now + ms;
    while (true) {
      let next = null;
      for (const timer of timers.values()) {
        if (timer.fireAt <= target && (!next || timer.fireAt < next.fireAt)) next = timer;
      }
      if (!next) break;
      now = next.fireAt;
      timers.delete(next.id);
      next.fn();
    }
    now = target;
  };

  function makeElement(initial = {}) {
    const listeners = new Map();
    return {
      hidden: false,
      textContent: "",
      dataset: {},
      style: {},
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      async trigger(type, event = {}) {
        for (const fn of listeners.get(type) ?? []) await fn(event);
      },
      setAttribute() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      animate(frames, options) {
        let resolveFinished;
        let rejectFinished;
        const finished = new Promise((resolve, reject) => {
          resolveFinished = resolve;
          rejectFinished = reject;
        });
        const anim = {
          frames,
          options,
          cancelled: false,
          finished,
          cancel() {
            this.cancelled = true;
            rejectFinished(new Error("cancelled"));
          },
          finish() {
            resolveFinished();
          },
        };
        animations.push(anim);
        return anim;
      },
      ...initial,
    };
  }

  const copySource = makeElement({ textContent: "npm run skill-suite:install -- --host all" });
  const copyButton = makeElement({ textContent: "Copy", dataset: { copy: "cli-install-cmd" }, hidden: true });
  const statusEl = makeElement({ textContent: "" });
  const heroImg = makeElement();
  const heroField = makeElement({ querySelector: (selector) => (selector === "img" ? heroImg : null) });
  const hero = makeElement({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) });
  const entranceCard = makeElement();

  const reduceMotionQuery = {
    matches: initialReduceMotion,
    addEventListener(type, fn) { if (type === "change") reduceListeners.push(fn); },
  };
  const triggerReduceMotion = (matches) => {
    reduceMotionQuery.matches = matches;
    for (const fn of reduceListeners) fn({ matches });
  };

  class FakeIntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.observed = new Set();
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() {
      this.disconnected = true;
      this.observed.clear();
    }
  }

  const fakeWindow = {
    IntersectionObserver: FakeIntersectionObserver,
    matchMedia(query) {
      if (query === "(prefers-reduced-motion: reduce)") return reduceMotionQuery;
      return { matches: false, addEventListener() {} };
    },
  };
  const fakeDocument = {
    documentElement: { lang: "en" },
    getElementById(id) { return id === "cli-install-cmd" ? copySource : null; },
    querySelector(selector) {
      if (selector === "#case-status") return statusEl;
      if (selector === ".hero-field") return heroField;
      if (selector === ".hero") return hero;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === "[data-copy]") return [copyButton];
      if (selector.includes(".hero h1")) return [entranceCard];
      return [];
    },
    addEventListener() {},
    createRange() { return { selectNodeContents() {} }; },
  };

  const context = vm.createContext({
    document: fakeDocument,
    window: fakeWindow,
    navigator: { clipboard: { async writeText() {} } },
    IntersectionObserver: FakeIntersectionObserver,
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    WeakMap,
    Set,
    Math,
  });
  new vm.Script(siteMainSource, { filename: "site/main.mjs" }).runInContext(context);

  return {
    copyButton,
    statusEl,
    heroField,
    entranceCard,
    observers,
    animations,
    clearedTimerIds,
    advanceTime,
    triggerReduceMotion,
  };
}

test("site/main.mjs repeated copy click clears stale timer instead of truncating feedback", async () => {
  const harness = runSiteMain({ initialReduceMotion: false });
  assert.equal(harness.copyButton.hidden, false);

  await harness.copyButton.trigger("click");
  assert.equal(harness.copyButton.dataset.state, "done");
  assert.equal(harness.copyButton.textContent, "Copied");

  // Second click 1200ms later cancels timer #1 and arms timer #2 for 2400ms (t=3600ms).
  harness.advanceTime(1200);
  await harness.copyButton.trigger("click");
  assert.equal(harness.clearedTimerIds.length, 1, "second click must clear previous timer");
  assert.equal(harness.copyButton.dataset.state, "done");
  assert.equal(harness.copyButton.textContent, "Copied");

  // At t=2400ms (when stale timer #1 would have fired), feedback must still be active.
  harness.advanceTime(1200);
  assert.equal(harness.copyButton.dataset.state, "done");
  assert.equal(harness.copyButton.textContent, "Copied");

  // At t=3600ms (2400ms after click #2), feedback resets cleanly.
  harness.advanceTime(1200);
  assert.equal(harness.copyButton.dataset.state, undefined);
  assert.equal(harness.copyButton.textContent, "Copy");
});

test("site/main.mjs disconnects IntersectionObserver and cancels animations when reduceMotion turns on", () => {
  const harness = runSiteMain({ initialReduceMotion: false });
  assert.equal(harness.observers.length, 1);
  assert.equal(harness.observers[0].disconnected, false);
  assert.equal(harness.observers[0].observed.has(harness.entranceCard), true);
  assert.equal(harness.animations.length, 1, "hero image starts infinite animation when motion allowed");
  harness.heroField.style.transform = "translate3d(4px, 2px, 0)";

  harness.triggerReduceMotion(true);
  assert.equal(harness.observers[0].disconnected, true, "enabling reduceMotion must disconnect observer");
  assert.equal(harness.animations[0].cancelled, true, "enabling reduceMotion must cancel active animations");
  assert.equal(harness.heroField.style.transform, "");

  // Turning reduceMotion back off intentionally does not rebuild the observer.
  harness.triggerReduceMotion(false);
  assert.equal(harness.observers.length, 1);

  // Loading with reduceMotion initially true creates no observer and starts no animation.
  const reduced = runSiteMain({ initialReduceMotion: true });
  assert.equal(reduced.observers.length, 0);
  assert.equal(reduced.animations.length, 0);
  reduced.triggerReduceMotion(false);
  assert.equal(reduced.observers.length, 0);
});
