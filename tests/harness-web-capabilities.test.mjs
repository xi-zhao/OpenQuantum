import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { capabilityClientSource } from "../scripts/lib/build-capability-client.mjs";
import { dictionariesFor } from "../runtime/openquantum/web-locales/catalog.mjs";
import { DesktopPresetConflictError } from "../src/settings/server/desktop-preset.mjs";

import {
  apply,
  capabilityRequestBoundary,
  createCapabilitySettingsHandler,
  createDefaultModelHandler,
  createRuntimeReadinessHandler,
  dispatchDefaultModelCommand,
  dispatchMessageChannelCommand,
} from "../runtime/openquantum/web-capabilities/index.mjs";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  host: "127.0.0.1:3000",
  origin: "http://127.0.0.1:3000",
  cookie: "fixture-only",
  "sec-fetch-site": "same-origin",
};

const requestRejection = (request) => request.headers.cookie === "fixture-only" ? undefined : 401;

function request(body, overrides = {}) {
  return {
    method: "POST",
    headers: SAME_ORIGIN_HEADERS,
    ...overrides,
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body));
    },
  };
}

function response() {
  const result = { status: 0, headers: {}, body: "" };
  return {
    result,
    writeHead(status, headers) {
      result.status = status;
      result.headers = headers;
    },
    end(body = "") {
      result.body = body;
    },
  };
}

test("returns actionable Desktop conflicts while masking unknown failures", async t => {
  for (const projectSaved of [false, true]) {
    const failure = new DesktopPresetConflictError(projectSaved);
    const handler = createCapabilitySettingsHandler({ requestRejection, dispatch: async () => { throw failure; } });
    const reply = response();
    await handler(request({ action: "mcp.update" }), reply);
    assert.equal(reply.result.status, 409);
    assert.deepEqual(JSON.parse(reply.result.body), { error: failure.message, code: "DESKTOP_PRESET_CONFLICT", projectSaved });
  }
  t.mock.method(console, "error", () => {});
  const handler = createCapabilitySettingsHandler({ requestRejection, dispatch: async () => { throw new Error("private internal detail"); } });
  const reply = response();
  await handler(request({ action: "mcp.update" }), reply);
  assert.equal(reply.result.status, 500);
  assert.deepEqual(JSON.parse(reply.result.body), { error: "能力设置暂时不可用" });
});

test("registers Harness-native routes and wires credentials into capability commands", async () => {
  const routes = [];
  const labels = [];
  const described = [];
  const dispose = () => {};
  const root = {};
  apply({
    root,
    connection: { requestRejection },
    credentials: {
      async describe(ref) {
        described.push(ref);
        return { configured: false, writable: true };
      },
    },
    llm: {
      listProviders() {
        return [{ id: "openquantum-public", name: "OpenQuantum Public" }];
      },
    },
    skills: {
      snapshot() {
        throw new Error("no preset scope should be observed in this test");
      },
    },
    tools: {
      schemas() {
        throw new Error("no preset scope should be observed in this test");
      },
    },
    webServer: {
      register(route) {
        routes.push(route);
        return dispose;
      },
    },
    effect(register, label) {
      labels.push(label);
      assert.equal(register(), dispose);
    },
  });

  assert.deepEqual(labels, [
    "openquantum: capability settings API",
    "openquantum: message channel settings API",
    "openquantum: runtime readiness API",
  ]);
  assert.deepEqual(routes.map((route) => route.path), [
    "/openquantum/api/capabilities",
    "/openquantum/api/channels",
    "/openquantum/api/runtime-readiness",
  ]);

  const capabilityRoute = routes.find(
    (route) => route.path === "/openquantum/api/capabilities",
  );
  const snapshotResponse = response();
  await capabilityRoute.handler(request({ action: "snapshot" }), snapshotResponse);
  assert.equal(snapshotResponse.result.status, 200);
  const snapshot = JSON.parse(snapshotResponse.result.body);
  const server = snapshot.mcpServers.find(
    (candidate) => candidate.serverName === "qiskit_ibm_runtime",
  );
  assert.ok(server);

  const blockedResponse = response();
  await capabilityRoute.handler(
    request({
      action: "mcp.update",
      serverName: server.serverName,
      revision: snapshot.mcpRevision,
      enabled: true,
      toolCallTimeoutMs: server.toolCallTimeoutMs,
      reconnect: server.reconnect,
    }),
    blockedResponse,
  );
  assert.equal(blockedResponse.result.status, 400);
  assert.match(
    JSON.parse(blockedResponse.result.body).error,
    /请先配置必需凭据：QISKIT_IBM_TOKEN/,
  );
  assert.deepEqual(described, ["QISKIT_IBM_TOKEN"]);

  const readinessRoute = routes.find(
    (route) => route.path === "/openquantum/api/runtime-readiness",
  );
  const readinessResponse = response();
  await readinessRoute.handler(
    request({ action: "snapshot" }),
    readinessResponse,
  );
  assert.equal(readinessResponse.result.status, 200);
  const readiness = JSON.parse(readinessResponse.result.body);
  assert.equal(readiness.mode, "passive");
  assert.equal(readiness.status, "not_observed");
  assert.equal(readiness.preset.state, "not_observed");
  assert.deepEqual(readiness.checks[0].items, [
    { id: "openquantum-public", label: "OpenQuantum Public" },
  ]);

  const invalidReadinessResponse = response();
  await readinessRoute.handler(
    request({ action: "probe", endpoint: "https://example.invalid" }),
    invalidReadinessResponse,
  );
  assert.equal(invalidReadinessResponse.result.status, 400);
  assert.match(
    JSON.parse(invalidReadinessResponse.result.body).error,
    /未知运行状态命令/,
  );
});

test("adaptive Desktop settings retain navigation policy and authenticate remaining routes", async () => {
  const routes = [], transforms = [];
  apply({
    connection: { requestRejection },
    webServer: {
      register(route) { routes.push(route); return () => {}; },
      tapIndex(transform) { transforms.push(transform); return () => {}; },
    },
    effect(register) { register(); },
  }, { channels: false, adaptive: true });
  assert.deepEqual(routes.map(route => route.path), ["/openquantum/api/channels", "/openquantum/api/runtime-readiness"]);
  assert.match(transforms[0]("<html><head></head></html>"), /name="openquantum-channels" content="disabled"/);
  for (const route of routes) {
    const reply = response();
    await route.handler(request({ action: "snapshot" }, { headers: { ...SAME_ORIGIN_HEADERS, cookie: undefined } }), reply);
    assert.equal(reply.result.status, 401);
  }
});

test("message-channel dispatcher exposes a bounded CC Connect Interface", async () => {
  const snapshot = await dispatchMessageChannelCommand(process.cwd(), {
    action: "snapshot",
  });
  assert.equal(snapshot.id, "cc-connect");
  assert.equal(snapshot.version, "1.5.1-beta.1");
  assert.deepEqual(Object.keys(snapshot.commands), ["setup", "start", "web", "status"]);
  assert.equal(JSON.stringify(snapshot).includes("token"), false);
  await assert.rejects(
    dispatchMessageChannelCommand(process.cwd(), { action: "service.start" }),
    /未知消息渠道命令/,
  );
});

test("capability settings boundary rejects cross-site and non-JSON requests", () => {
  assert.deepEqual(
    capabilityRequestBoundary(
      request({}, {
        headers: { ...SAME_ORIGIN_HEADERS, "sec-fetch-site": "cross-site" },
      }),
    ),
    {
      status: 403,
      error: "Capability settings require a same-origin browser request",
    },
  );
  assert.deepEqual(
    capabilityRequestBoundary(
      request({}, {
        headers: { ...SAME_ORIGIN_HEADERS, "content-type": "text/plain" },
      }),
    ),
    {
      status: 415,
      error: "Capability settings require application/json",
    },
  );
});

test("capability handler returns only its injected project projection", async () => {
  const observed = [];
  const handler = createCapabilitySettingsHandler({
    requestRejection,
    projectRoot: "/safe/project",
    async dispatch(root, command) {
      observed.push({ root, command });
      return {
        skills: [{ name: "quantum-ground-state" }],
        mcpServers: [{ serverName: "fieldqkit" }],
        mcpCredentials: [{ ref: "QUAFU_API_TOKEN" }],
        mcpRevision: "a".repeat(64),
      };
    },
  });
  const target = response();
  await handler(request({ action: "snapshot" }), target);

  assert.equal(target.result.status, 200);
  assert.equal(target.result.headers["cache-control"], "no-store");
  assert.deepEqual(observed, [
    { root: "/safe/project", command: { action: "snapshot" } },
  ]);
  assert.deepEqual(JSON.parse(target.result.body), {
    skills: [{ name: "quantum-ground-state" }],
    mcpServers: [{ serverName: "fieldqkit" }],
    mcpCredentials: [{ ref: "QUAFU_API_TOKEN" }],
    mcpRevision: "a".repeat(64),
  });
});

test("runtime readiness handler delegates only the bounded snapshot command", async () => {
  const observed = [];
  const handler = createRuntimeReadinessHandler({
    requestRejection,
    projectRoot: "/safe/project",
    async dispatch(root, command) {
      observed.push({ root, command });
      return {
        schemaVersion: "1.0",
        mode: "passive",
        status: "not_observed",
      };
    },
  });
  const target = response();
  await handler(request({ action: "snapshot" }), target);

  assert.equal(target.result.status, 200);
  assert.deepEqual(observed, [
    { root: "/safe/project", command: { action: "snapshot" } },
  ]);
  assert.deepEqual(JSON.parse(target.result.body), {
    schemaVersion: "1.0",
    mode: "passive",
    status: "not_observed",
  });
});

test("default model handler validates commands, persists trimmed selections, clears cleanly, and masks internal failures", async (t) => {
  assert.throws(() => createDefaultModelHandler(), TypeError);
  assert.throws(() => createDefaultModelHandler({ agentDefaultModel: {} }), TypeError);

  let current = { provider: "legacy-provider", model: "legacy-model", reasoningEffort: "high" };
  const saved = [];
  let failSave = false;
  const agentDefaultModel = {
    currentSelection() {
      return { ...current };
    },
    async saveSelection(next) {
      if (failSave) throw new Error("disk write failed privately");
      saved.push(next);
      current = { provider: next.provider, model: next.model };
    },
  };
  const handler = createDefaultModelHandler({ requestRejection, agentDefaultModel });

  const getReply = response();
  await handler(request({ action: "get" }), getReply);
  assert.equal(getReply.result.status, 200);
  assert.equal(getReply.result.headers["cache-control"], "no-store");
  const initialBody = JSON.parse(getReply.result.body);
  assert.equal(initialBody.provider, "legacy-provider");
  assert.equal(initialBody.model, "legacy-model");
  assert.match(initialBody.revision, /^[a-f0-9]{16}$/);

  const conflictReply = response();
  await handler(request({ action: "set", provider: "openai", model: "gpt-4o", expectedRevision: "0000000000000000" }), conflictReply);
  assert.equal(conflictReply.result.status, 409);

  const setReply = response();
  await handler(request({ action: "set", provider: " openai ", model: " gpt-4o ", expectedRevision: initialBody.revision }), setReply);
  assert.equal(setReply.result.status, 200);
  assert.equal(setReply.result.headers["cache-control"], "no-store");
  assert.deepEqual(saved, [{ provider: "openai", model: "gpt-4o" }]);
  assert.deepEqual(Object.keys(saved[0]).sort(), ["model", "provider"]);
  const setBody = JSON.parse(setReply.result.body);
  assert.equal(setBody.provider, "openai");
  assert.equal(setBody.model, "gpt-4o");
  assert.match(setBody.revision, /^[a-f0-9]{16}$/);
  assert.notEqual(setBody.revision, initialBody.revision);

  const clearReply = response();
  await handler(request({ action: "set", provider: "", model: "", expectedRevision: setBody.revision }), clearReply);
  assert.equal(clearReply.result.status, 200);
  assert.deepEqual(saved[1], { provider: "", model: "" });
  const clearBody = JSON.parse(clearReply.result.body);
  assert.equal(clearBody.provider, "");
  assert.equal(clearBody.model, "");
  assert.match(clearBody.revision, /^[a-f0-9]{16}$/);

  // Catalog-backed validation rejects nonexistent providers and unlisted models while allowing clears.
  const validatedHandler = createDefaultModelHandler({
    requestRejection,
    agentDefaultModel,
    llm: {
      listProviders: () => [{ id: "openai" }],
      listModels: async (id) => (id === "openai" ? [{ id: "gpt-4o" }] : []),
    },
  });
  const missingProvReply = response();
  await validatedHandler(request({ action: "set", provider: "ghost", model: "m1" }), missingProvReply);
  assert.equal(missingProvReply.result.status, 400);
  const missingModelReply = response();
  await validatedHandler(request({ action: "set", provider: "openai", model: "nonexistent" }), missingModelReply);
  assert.equal(missingModelReply.result.status, 400);
  const validCatReply = response();
  await validatedHandler(request({ action: "set", provider: "openai", model: "gpt-4o" }), validCatReply);
  assert.equal(validCatReply.result.status, 200);
  const clearCatReply = response();
  await validatedHandler(request({ action: "set", provider: "", model: "" }), clearCatReply);
  assert.equal(clearCatReply.result.status, 200);

  for (const invalid of [
    null,
    [],
    "get",
    123,
    {},
    { action: "delete" },
    { action: "get", extra: 1 },
    { action: "set", provider: "openai" },
    { action: "set", provider: "openai", model: "" },
    { action: "set", provider: "", model: "gpt-4o" },
    { action: "set", provider: "   ", model: "   " },
    { action: "set", provider: "   ", model: "gpt-4o" },
    { action: "set", provider: 42, model: "gpt-4o" },
    { action: "set", provider: "openai", model: null },
    { action: "set", provider: "openai", model: "gpt-4o", reasoningEffort: "high" },
    { action: "set", provider: "a".repeat(257), model: "gpt-4o" },
    { action: "set", provider: "openai", model: "m".repeat(257) },
    { action: "set", provider: "open\x00ai", model: "gpt-4o" },
    { action: "set", provider: "openai", model: "gpt-4o\n" },
    { action: "set", provider: "openai", model: "gpt-4o\x7f" },
  ]) {
    const badReply = response();
    await handler(request(invalid), badReply);
    assert.equal(badReply.result.status, 400, `expected 400 for ${JSON.stringify(invalid)}`);
    assert.equal(badReply.result.headers["cache-control"], "no-store");
  }

  // Raw JSON payload with __proto__ own key must be rejected as an extra key.
  const protoReply = response();
  await handler({
    method: "POST",
    headers: SAME_ORIGIN_HEADERS,
    async *[Symbol.asyncIterator]() {
      yield Buffer.from('{"action":"get","__proto__":{"polluted":true}}');
    },
  }, protoReply);
  assert.equal(protoReply.result.status, 400);

  await assert.rejects(
    dispatchDefaultModelCommand({ action: "get" }, {}),
    /Default model service is unavailable/,
  );

  t.mock.method(console, "error", () => {});
  failSave = true;
  const errReply = response();
  await handler(request({ action: "set", provider: "openai", model: "gpt-4o" }), errReply);
  assert.equal(errReply.result.status, 500);
  assert.deepEqual(JSON.parse(errReply.result.body), { error: "默认模型设置暂时不可用" });
});

test("apply registers /openquantum/api/default-model via ctx.inject in both Web and adaptive Desktop modes", async () => {
  for (const options of [{}, { channels: false, adaptive: true }]) {
    const routes = [];
    const labels = [];
    const injectedDeps = [];
    let current = { provider: "", model: "" };
    const webServer = {
      register(route) { routes.push(route); return () => {}; },
      tapIndex() { return () => {}; },
    };
    const effect = (register, label) => {
      labels.push(label);
      register();
    };
    apply({
      connection: { requestRejection },
      webServer,
      effect,
      inject(deps, callback) {
        injectedDeps.push(deps);
        callback({
          agentDefaultModel: {
            currentSelection: () => current,
            saveSelection: async (next) => { current = { ...next }; },
          },
          webServer,
          effect,
        });
      },
    }, options);

    assert.deepEqual(injectedDeps, [["agentDefaultModel"]]);
    assert.ok(labels.includes("openquantum: default model API"));
    const defaultModelRoute = routes.find((route) => route.path === "/openquantum/api/default-model");
    assert.ok(defaultModelRoute);
    assert.equal(defaultModelRoute.kind, "exact");

    const setReply = response();
    await defaultModelRoute.handler(request({ action: "set", provider: "anthropic", model: "claude-sonnet" }), setReply);
    assert.equal(setReply.result.status, 200);
    const body = JSON.parse(setReply.result.body);
    assert.equal(body.provider, "anthropic");
    assert.equal(body.model, "claude-sonnet");
    assert.match(body.revision, /^[a-f0-9]{16}$/);
  }
});

test("client plugin contributes the native settings section and uses Harness credentials", async () => {
  const [manifest, client] = await Promise.all([
    readFile(
      new URL(
        "../runtime/openquantum/web-capabilities/package.json",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../runtime/openquantum/web-capabilities/client.js",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);
  const pkg = JSON.parse(manifest);

  assert.equal(pkg.exports["./client"], "./client.js");
  assert.equal(pkg.exports["./package.json"], "./package.json");
  assert.equal(pkg.dsh.client.platform, "web");
  assert.match(client, /settings\.section/);
  assert.match(client, /openquantum-capabilities/);
  assert.match(client, /openquantum-channels/);
  assert.match(client, /\/openquantum\/api\/runtime-readiness/);
  assert.match(client, /COMPONENT_TABS\.map/);
  assert.match(client, /React\.useState\("runtime"\)/);
  const shared = await readFile(new URL("../src/settings/component-view.mjs", import.meta.url), "utf8");
  assert.match(shared, /当前运行状态/);
  assert.doesNotMatch(client, /if \(!snapshot\) return/);
  assert.match(client, /if \(tab === "runtime" \|\| snapshot !== null\) return undefined/);
  assert.doesNotMatch(client, /状态依据：\$\{check\.reasonCodes/);
  assert.match(client, /不会启动 MCP Server、执行 Tool、调用模型、访问量子云或读取凭据/);
  assert.match(shared, /Tool 已注册不等于 MCP Server 此刻在线/);
  assert.match(client, /均为 not_checked/);
  assert.match(client, /\/openquantum\/api\/channels/);
  assert.match(client, /消息平台/);
  assert.match(client, /CC Connect/);
  assert.match(client, /DeepSeek Harness/);
  assert.match(client, /channel\.commands\.start/);
  assert.match(client, /connection\.api\.credentials\.set/);
  assert.match(client, /connection\.api\.credentials\.unset/);
  assert.doesNotMatch(client, /remote\.credentials/);
  assert.match(client, /已有值不会回显/);
  assert.match(client, /requiredByEnabled/);
  assert.match(shared, /Harness MCP Client 独立连接和启停 Server/);
  assert.match(shared, /不执行 Tool、启动 MCP Server 或读取凭据/);
  assert.match(client, /不代表 Server 已运行或 Tool 已进入 Registry/);
  assert.match(client, /连接配置启用/);
  assert.match(client, /配置变更需重启后生效/);
  assert.match(client, /添加现有 Skill/);
  assert.match(client, /\.agents\/skills\/<skill-name>\/SKILL\.md/);
  assert.match(client, /设置中心只管理发现后的加载策略，不在表单里创作 Skill/);
  assert.match(client, /允许 Agent 自动加载/);
  assert.doesNotMatch(client, /Agent 可用/);
  assert.doesNotMatch(client, /skill\.create|Skill 指令（Markdown）/);
  assert.match(client, /注册已有 MCP Server/);
  assert.match(client, /不会下载、安装或创建 MCP Server/);
  assert.match(client, /此入口仅支持无需认证的 HTTP\(S\) 服务；URL 不得包含用户名、密码、查询参数或 # 片段。/);
  assert.match(client, /\.oq-cap-credential\{display:flex;flex-direction:column;gap:12px\}/);
  assert.doesNotMatch(client, /\.oq-cap-credential\{[^}]*grid-template-columns/);
  assert.doesNotMatch(client, /HARNESS EXTENSIONS|className: "oq-cap-hero"/);
  assert.doesNotMatch(client, /localStorage|sessionStorage/);
});

test("capability settings bind the pinned native credential API without requiring newer Remote services", async () => {
  const source = await capabilityClientSource(fileURLToPath(new URL("..", import.meta.url)));
  let plugin;
  runInNewContext(source, {
    __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => ({ createElement() {} })); } },
  });
  assert.ok(plugin.inject.includes("connection"));
  assert.ok(!plugin.inject.some(name => name.startsWith("remote.")));
  const registrations = [];
  const calls = [];
  const metadata = { TEST_REF: { configured: true, writable: true } };
  const credentials = {
    async describe({ refs }) { calls.push(["describe", refs]); return { ok: true, value: { credentials: metadata } }; },
    async set({ ref, value }) { calls.push(["set", ref, value]); return { ok: true, value: undefined }; },
    async unset({ ref }) { calls.push(["unset", ref]); return { ok: false, error: { message: "reference is in use" } }; },
  };
  plugin.apply({
    effect: (register) => register(),
    locale: { register: () => () => {}, bind: () => (key) => key },
    get: () => ({ isLoopback: true, api: { credentials } }),
    slots: {
      inject: (name, register) => register(),
      register: (entry) => { registrations.push(entry); return () => {}; },
    },
  });
  const props = registrations.find((entry) => entry.id === "openquantum-capabilities").inject();
  assert.equal(props.loopback, true);
  assert.equal(await props.credentialOperations.describe(["TEST_REF"]), metadata);
  assert.equal(await props.credentialOperations.set("TEST_REF", "test-fixture-only"), undefined);
  await assert.rejects(props.credentialOperations.unset("TEST_REF"), /reference is in use/);
  assert.deepEqual(calls, [["describe", ["TEST_REF"]], ["set", "TEST_REF", "test-fixture-only"], ["unset", "TEST_REF"]]);
});

test("MCP settings form saves a user timeout and reflects the persisted value", async () => {
  const source = await capabilityClientSource(fileURLToPath(new URL("..", import.meta.url)));
  const server = { serverName: "tenpy_local", enabled: true, toolCallTimeoutMs: 195000, reconnect: { enabled: true }, requiredCredentialRefs: [] };
  const snapshot = { mcpServers: [server], mcpCredentials: [], skills: [], mcpRevision: "before" };
  const state = [snapshot, null, {}, "mcp"];
  let slot = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const index = slot++;
      if (!Object.hasOwn(state, index)) state[index] = initial;
      return [state[index], next => { state[index] = next; }];
    },
    useCallback: callback => callback,
    useEffect() {},
  };
  let plugin, render, conflict = false;
  const partialSaveMessage = new DesktopPresetConflictError(true).message;
  const commands = [];
  runInNewContext(source, {
    __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => react); } },
    fetch: async (url, options) => {
      assert.equal(url, "/openquantum/api/capabilities");
      const command = JSON.parse(options.body);
      commands.push(command);
      if (conflict && command.action === "mcp.update") {
        return { ok: false, json: async () => ({ error: partialSaveMessage, code: "DESKTOP_PRESET_CONFLICT", projectSaved: true }) };
      }
      if (command.action === "snapshot") {
        return { ok: true, json: async () => ({ ...snapshot, mcpRevision: "partially-saved", mcpServers: [{ ...server, toolCallTimeoutMs: 7200000 }] }) };
      }
      return { ok: true, json: async () => ({ ...snapshot, mcpRevision: "after", mcpServers: [{ ...server, toolCallTimeoutMs: command.toolCallTimeoutMs }] }) };
    },
  });
  plugin.apply({
    effect: register => register(), locale: { register: () => () => {}, bind: () => key => key },
    get: () => ({ isLoopback: true }), remote: { credentials: {} },
    slots: { inject: (_name, register) => register(), register: (entry, component) => { if (entry.id === "openquantum-capabilities") render = component; return () => {}; } },
  });
  const flatten = node => node && typeof node === "object" ? [node, ...node.children.flatMap(flatten)] : [];
  const tree = (loopback = true) => { slot = 0; return flatten(render({ loopback, credentialOperations: {} })); };
  const nodes = tree();
  const input = nodes.find(node => node.props.name === "toolCallTimeoutMs");
  assert.equal(input.props.defaultValue, 195000);
  const form = nodes.find(node => node.type === "form" && flatten(node).includes(input));
  let prevented = false;
  const event = { preventDefault() { prevented = true; }, currentTarget: { reportValidity: () => true, elements: { namedItem: () => ({ value: "3600000" }) } } };
  await form.props.onSubmit(event);
  assert.equal(prevented, true);
  assert.deepEqual(commands, [{ action: "mcp.update", serverName: "tenpy_local", revision: "before", enabled: true, toolCallTimeoutMs: 3600000, reconnect: server.reconnect }]);
  assert.equal(tree().find(node => node.props.name === "toolCallTimeoutMs").props.defaultValue, 3600000);
  assert.equal(tree(false).find(node => node.props.name === "toolCallTimeoutMs").props.disabled, true);
  event.currentTarget.reportValidity = () => false;
  await form.props.onSubmit(event);
  assert.equal(commands.length, 1);
  conflict = true;
  event.currentTarget.reportValidity = () => true;
  event.currentTarget.elements.namedItem = () => ({ value: "7200000" });
  await tree().find(node => node.type === "form").props.onSubmit(event);
  assert.equal(commands[1].revision, "after");
  assert.deepEqual(commands[2], { action: "snapshot" });
  assert.equal(tree().find(node => node.props.name === "toolCallTimeoutMs").props.defaultValue, 7200000);
  assert.ok(tree().some(node => node.props.className === "oq-cap-error" && node.children.includes(partialSaveMessage)));
  assert.ok(!tree().some(node => node.props.className === "oq-cap-notice"));
});

test("component status distinguishes first setup from errors and keeps diagnostics available", async () => {
  const source = await capabilityClientSource(fileURLToPath(new URL("..", import.meta.url)));
  const dictionary = dictionariesFor("zh")["settings.openquantumCapabilities"];
  let plugin, render, snapshot, cursor = 0;
  const react = {
    createElement(type, props, ...children) {
      if (typeof type === "function") return type(props);
      return { type, props: props ?? {}, children: children.flat(Infinity) };
    },
    useState(initial) { return [cursor++ === 1 ? snapshot : initial, () => {}]; },
    useCallback: callback => callback,
    useEffect() {},
  };
  runInNewContext(source, {
    __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => react); } },
  });
  plugin.apply({
    locale: {
      getSnapshot: () => ({ active: "zh" }),
      bind: () => (key, values = {}) => (dictionary[key] ?? key).replace(/\{(\w+)\}/g, (_match, id) => String(values[id])),
    },
    get: () => ({ isLoopback: true }), remote: { credentials: {} },
    slots: { inject: (_name, register) => register(), register: (entry, component) => {
      if (entry.id === "openquantum-capabilities") render = component;
      return () => {};
    } },
  });
  const initial = {
    status: "partial", observedAt: "2026-10-12T10:00:00Z",
    preset: { id: "openquantum", state: "not_observed", generationCount: 0 },
    checks: [
      { id: "model-routes", state: "incomplete", reasonCodes: ["NO_MODEL_ROUTES_OBSERVED"], itemCount: 0, items: [] },
      ...["skill-registry", "tool-registry"].map(id => ({ id, state: "not_observed", reasonCodes: ["PRESET_NOT_MOUNTED"], itemCount: 0, items: [] })),
    ],
  };
  const nodes = (node) => node && typeof node === "object" ? [node, ...node.children.flatMap(nodes)] : [];
  const text = (node, collapsed = true) => typeof node === "string" ? node : node && typeof node === "object"
    ? (collapsed && node.type === "details" ? node.children.slice(0, 1) : node.children).map(child => text(child, collapsed)).join(" ") : "";
  const show = value => { snapshot = value; cursor = 0; return render({ loopback: true, credentialOperations: {} }); };
  let tree = show(initial);
  assert.match(text(tree), /先添加模型/);
  assert.match(text(tree), /等待会话启动/);
  assert.doesNotMatch(text(tree), /需要检查|Registry|scope|generation|NO_MODEL/);
  assert.match(text(tree, false), /NO_MODEL_ROUTES_OBSERVED/);
  assert.match(text(tree, false), /连接尚未测试/);
  assert.equal(nodes(tree).filter(node => node.props["data-tone"] === "attention").length, 0);
  assert.equal(nodes(tree).find(node => node.type === "details").props.open, undefined);

  const failure = structuredClone(initial);
  failure.checks[1] = { ...failure.checks[1], state: "failed", reasonCodes: ["SKILL_REGISTRY_TIMEOUT"] };
  tree = show(failure);
  assert.match(text(tree), /部分组件需要检查/);
  assert.match(text(tree), /读取失败/);
  assert.match(text(tree), /读取超时/);
  assert.equal(nodes(tree).filter(node => node.props["data-tone"] === "attention").length, 1);

  const mounted = structuredClone(initial);
  mounted.preset = { ...mounted.preset, state: "multiple_generations", generationCount: 2 };
  tree = show(mounted);
  assert.match(text(tree), /部分组件需要检查/);
  const loaded = structuredClone(initial);
  loaded.status = "observed";
  loaded.preset = { ...loaded.preset, state: "observed", generationCount: 1 };
  loaded.checks = loaded.checks.map(check => ({ ...check, state: "observed", reasonCodes: [], itemCount: 1, items: [{ id: "test-entry" }] }));
  tree = show(loaded);
  assert.match(text(tree), /组件已加载/);
  assert.match(text(tree), /实际使用时确认/);
  assert.doesNotMatch(text(tree), /已连接|科学验收通过/);
});

test("on-demand settings section registers OpenQuantum CLI Settings label and iframe title by locale", async () => {
  const source = await capabilityClientSource(fileURLToPath(new URL("..", import.meta.url)));
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
  };
  let plugin, active = "zh-CN", notifyLocale = null;
  const entries = new Map();
  const docEl = { dataset: {} };
  runInNewContext(source, {
    document: {
      documentElement: docEl,
      querySelector: (selector) => (selector === 'meta[name="openquantum-on-demand"]' || selector.startsWith("style[data-plugin-css=") ? {} : null),
    },
    __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => react); } },
  });
  plugin.apply({
    locale: {
      getSnapshot: () => ({ active }),
      subscribe: (cb) => { notifyLocale = cb; return () => { notifyLocale = null; }; },
      bind: () => (key) => key,
    },
    get: () => ({ isLoopback: true, api: { credentials: {} } }),
    slots: {
      inject: (_name, register) => register(),
      register: (entry, component) => { entries.set(entry.id, { entry, component }); return () => {}; },
    },
  });
  const section = entries.get("openquantum-capabilities");
  assert.ok(section);
  assert.equal(docEl.dataset.oqLocale, "zh-CN");
  assert.equal(section.entry.label(), "OpenQuantum CLI 设置");
  assert.equal(section.component().props.title, "OpenQuantum CLI 设置");
  active = "en-US";
  notifyLocale?.();
  assert.equal(docEl.dataset.oqLocale, "en-US");
  assert.equal(section.entry.label(), "OpenQuantum CLI Settings");
  assert.equal(section.component().props.title, "OpenQuantum CLI Settings");
});
