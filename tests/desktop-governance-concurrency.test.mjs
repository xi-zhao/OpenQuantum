import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { Context, Service } from "@deepseek-ai/cordis";
import ToolRuntime from "@deepseek-ai/dsh-tools";
import Skills from "@deepseek-ai/dsh-skill";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import SessionProjections from "@deepseek-ai/dsh-session-projection";
import SandboxPolicy from "@deepseek-ai/dsh-sandbox-policy";
import ApprovalService from "@deepseek-ai/dsh-user-approval";
import { Session } from "@deepseek-ai/dsh-session";
import { createDesktopApplication } from "../src/settings/desktop/application.mjs";
import { apply as applyProvider } from "../src/settings/desktop/provider.mjs";
import { createToolBackend, boundedSchema, DEFAULT_BACKEND_LIMITS } from "../src/lib/tool-backend.mjs";
import { ExternalSessions } from "../runtime/chatgpt/external/client.mjs";
import { externalMcp, externalContract } from "../runtime/chatgpt/external/catalog.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

const fixtureCredentials = () => {
  const values = new Map();
  return {
    values,
    resolve: async ref => values.has(ref) ? { value: values.get(ref), source: "fixture" } : undefined,
    describe: async ref => ({ configured: values.has(ref), writable: true, source: "fixture" }),
    set: async (ref, value) => values.set(ref, value),
    unset: async ref => values.delete(ref),
  };
};

async function createNativeHarness(t, app, { policy = "never", mode = "read-only" } = {}) {
  const ctx = new Context();
  const fibers = [];
  fibers.push(
    await ctx.plugin(SystemPrompt),
    await ctx.plugin(ToolRuntime, { mode: "native" }),
    await ctx.plugin(Skills),
  );
  class Capabilities extends Service {
    constructor(scope) {
      super(scope, "openquantumCapabilities");
      this.application = app;
    }
  }
  fibers.push(
    await ctx.plugin(Capabilities),
    await ctx.plugin(SessionProjections),
    await ctx.plugin(SandboxPolicy, { mode, workspaceRoot: root }),
    await ctx.plugin(ApprovalService, { policy }),
  );
  const provider = await ctx.plugin({
    name: "test-governance-provider",
    inject: ["tools", "skills", "openquantumCapabilities"],
    apply: applyProvider,
  });
  fibers.push(provider);
  t.after(async () => {
    for (const fiber of fibers.reverse()) await fiber.dispose();
  });
  return {
    ctx,
    provider,
    call: (agent, name, args) => ctx.tools.execute({
      name,
      arguments: args,
      callId: crypto.randomUUID(),
      agent,
      signal: new AbortController().signal,
    }),
  };
}

function makeWorkspaceWriteCatalog(toolName = "write_workspace_fixture") {
  const toolDef = {
    name: toolName,
    description: "Fixture workspace-write tool",
    inputSchema: {
      type: "object",
      properties: { value: { type: "integer" } },
      required: ["value"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false },
  };
  return {
    toolDef,
    catalog: {
      root,
      capabilities: [{
        id: "fixture-workspace-write",
        status: "available",
        title: "Fixture Workspace Write",
        summary: "Fixture",
        skill: "---\nname: fixture-workspace-write\ndescription: fixture\n---\nBody\n",
        tools: [toolName],
        sdkIds: [],
      }],
      providers: [{
        key: "fixture_write_provider",
        kind: "native",
        tools: [{ name: toolName, effect: "workspace-write", capabilityId: "fixture-workspace-write" }],
      }],
      tools: [{ ...toolDef, inputSchema: boundedSchema(toolDef.inputSchema, DEFAULT_BACKEND_LIMITS) }],
      secretFields: {},
    },
  };
}

test("C06: standing workspace-write grant is rechecked right before backend client.callTool()", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "oq-c06-backend-dispatch-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const { toolDef, catalog } = makeWorkspaceWriteCatalog();
  const inListTools = Promise.withResolvers();
  const releaseListTools = Promise.withResolvers();
  let callToolCount = 0;
  let closeCount = 0;
  let capturedLifecycle;

  const app = await createDesktopApplication({
    root,
    directory,
    credentials: fixtureCredentials(),
    backendFactory: async () => {
      const backend = createToolBackend({
        catalog,
        limits: DEFAULT_BACKEND_LIMITS,
        createExternal: () => ({ reconcile: async () => {}, close: async () => {} }),
        connect: async () => ({
          listTools: async () => {
            inListTools.resolve();
            await releaseListTools.promise;
            return { tools: [toolDef] };
          },
          callTool: async () => {
            callToolCount += 1;
            return { content: [{ type: "text", text: "mutated" }] };
          },
          close: async () => {
            closeCount += 1;
          },
        }),
      });
      const rawCall = backend.call.bind(backend);
      backend.call = (name, args, sig, auth, values, lifecycle) => {
        capturedLifecycle = lifecycle;
        return rawCall(name, args, sig, auth, values, lifecycle);
      };
      return backend;
    },
  });
  t.after(() => app.close());

  const { call } = await createNativeHarness(t, app, { policy: "never", mode: "read-only" });
  const session = Session.create("c06-standing-write-revoked-in-backend");
  session.append("sandbox/mode", { mode: "danger-full-access" });
  session.append("turn/start", { turn: 1 });

  const execution = call({ session }, toolDef.name, { value: 42 });
  // Wait until desktop/application.mjs authorize() has already passed and
  // callBuiltin() has entered backend.call() -> connect() -> listTools().
  await inListTools.promise;
  session.append("sandbox/mode", { mode: "read-only" });
  releaseListTools.resolve();

  const result = await execution;
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result), /权限已变化/);
  assert.equal(callToolCount, 0, "client.callTool must not execute after danger-full-access is revoked");
  assert.equal(closeCount, 1, "connected client must still close cleanly");
  assert.equal(session.events.filter(event => event.type === "approval/asked").length, 0);
  assert.equal(Object.hasOwn(capturedLifecycle ?? {}, "authorize"), false, "host authorize callback must not leak into lifecycleContext");
});

test("C06: standing workspace-write grant is rechecked inside ExternalSessions.#call before session.client.callTool()", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "oq-c06-external-dispatch-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const entry = externalMcp("qiskit_gym");
  const contract = await externalContract(root, entry.id);
  const firstOp = contract.tools[0].name;
  const inListTools = Promise.withResolvers();
  const releaseListTools = Promise.withResolvers();
  let callToolCount = 0;
  let sessionCloseCount = 0;
  let leaseReleased = 0;
  const sessionPools = [];

  const app = await createDesktopApplication({
    root,
    directory,
    credentials: fixtureCredentials(),
    backendFactory: async () => {
      const sessions = new ExternalSessions({
        root,
        connect: async () => ({
          client: {
            listTools: async () => {
              inListTools.resolve();
              await releaseListTools.promise;
              return { tools: contract.tools };
            },
            callTool: async () => {
              callToolCount += 1;
              return { content: [{ type: "text", text: "external-mutated" }] };
            },
          },
          close: async () => {
            sessionCloseCount += 1;
          },
        }),
      });
      sessionPools.push(sessions);
      return createToolBackend({
        catalog: {
          root,
          capabilities: [{
            id: "qiskit-gym",
            status: "available",
            title: "Qiskit Gym",
            summary: "Fixture",
            skill: "---\nname: qiskit-gym\ndescription: fixture\n---\nBody\n",
            tools: [entry.toolName],
            sdkIds: [],
          }],
          providers: [{
            key: entry.id,
            kind: "external",
            tools: [{ name: entry.toolName, effect: "workspace-write", capabilityId: "qiskit-gym" }],
            upstreamTools: contract.tools.map(item => ({ name: item.name })),
          }],
          tools: [{
            name: entry.toolName,
            description: "Fixture external tool",
            inputSchema: { type: "object", additionalProperties: true },
            annotations: { readOnlyHint: false },
          }],
          secretFields: {},
        },
        limits: DEFAULT_BACKEND_LIMITS,
        connect: async () => { throw new Error("unused"); },
        createExternal: () => ({
          validateCall: async () => {},
          call: (_provider, input, lifecycle) => sessions.call(entry, input, {
            ...lifecycle,
            acquire: async () => ({ release: async () => { leaseReleased += 1; } }),
          }),
          reconcile: () => sessions.reconcile(),
          close: () => sessions.close(),
        }),
      });
    },
  });
  t.after(() => app.close());

  const { call } = await createNativeHarness(t, app, { policy: "never", mode: "read-only" });
  const session = Session.create("c06-external-standing-write-revoked");
  session.append("sandbox/mode", { mode: "danger-full-access" });
  session.append("turn/start", { turn: 1 });

  const execution = call({ session }, entry.toolName, { operation: firstOp, arguments: {} });
  await inListTools.promise;
  session.append("sandbox/mode", { mode: "workspace-write" });
  releaseListTools.resolve();

  const result = await execution;
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result), /权限已变化/);
  assert.equal(callToolCount, 0, "ExternalSessions must not invoke callTool after standing full-access is revoked");
  assert.equal(sessionCloseCount, 1, "aborted external session must close cleanly");
  assert.equal(leaseReleased, 1, "external lease must be released");
  assert.ok(sessionPools.every(pool => pool.sessions.size === 0), "no external sessions should remain tracked");
});

test("C06: explicit host-approved workspace-write still succeeds after mode change, and boolean false hostAuthorize blocks callBuiltin", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "oq-c06-host-approved-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const { toolDef, catalog } = makeWorkspaceWriteCatalog();
  let inListTools = Promise.withResolvers();
  let releaseListTools = Promise.withResolvers();
  let callToolCount = 0;

  const app = await createDesktopApplication({
    root,
    directory,
    credentials: fixtureCredentials(),
    backendFactory: async () => createToolBackend({
      catalog,
      limits: DEFAULT_BACKEND_LIMITS,
      createExternal: () => ({ reconcile: async () => {}, close: async () => {} }),
      connect: async () => ({
        listTools: async () => {
          inListTools.resolve();
          await releaseListTools.promise;
          return { tools: [toolDef] };
        },
        callTool: async () => {
          callToolCount += 1;
          return { content: [{ type: "text", text: "approved-ok" }] };
        },
        close: async () => {},
      }),
    }),
  });
  t.after(() => app.close());

  const { ctx, call } = await createNativeHarness(t, app, { policy: "ask", mode: "workspace-write" });
  ctx.on("approval/request", async () => "allowed-once");
  const session = Session.create("c06-explicit-approval");
  session.append("sandbox/mode", { mode: "workspace-write" });
  session.append("turn/start", { turn: 1 });

  const execution = call({ session }, toolDef.name, { value: 7 });
  await inListTools.promise;
  session.append("sandbox/mode", { mode: "read-only" });
  releaseListTools.resolve();

  const result = await execution;
  assert.equal(result.isError, false);
  assert.equal(callToolCount, 1, "explicitly host-approved call must still complete");

  // Direct Settings.callBuiltin with a hostAuthorize returning false must also fail closed.
  inListTools = Promise.withResolvers();
  releaseListTools = Promise.withResolvers();
  let checkCount = 0;
  const direct = app.settings.callBuiltin(toolDef.name, { value: 8 }, undefined, {
    authorize: () => {
      checkCount += 1;
      return checkCount < 3;
    },
  });
  await inListTools.promise;
  releaseListTools.resolve();
  await assert.rejects(direct, /停用/);
  assert.equal(callToolCount, 1, "boolean false from hostAuthorize before callTool must block dispatch");
});

test("C07: transient settings.listTools() read failure does not poison provider.mjs refreshes queue", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "oq-c07-refresh-recovery-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const app = await createDesktopApplication({
    root,
    directory,
    credentials: fixtureCredentials(),
  });
  t.after(() => app.close());

  const { ctx } = await createNativeHarness(t, app);
  const targetTool = "solve_and_validate_ground_state";
  assert.ok(ctx.tools.schemas().some(item => item.name === targetTool), "tool initially registered");

  // Trigger a real Settings.read() JSON parse failure during settings.changed().
  const validSettings = await fs.readFile(app.settings.file, "utf8").catch(() => null);
  await fs.mkdir(path.dirname(app.settings.file), { recursive: true });
  await fs.writeFile(app.settings.file, "{ malformed-json", "utf8");
  await app.settings.changed();
  // Tool remains registered after failed read (no crash, no partial wipe).
  assert.ok(ctx.tools.schemas().some(item => item.name === targetTool));

  // Restore valid settings.json, then disable the tool through the normal command path.
  if (validSettings === null) await fs.rm(app.settings.file, { force: true });
  else await fs.writeFile(app.settings.file, validSettings, "utf8");

  const rev1 = (await app.settings.read()).revision;
  await app.request({ action: "tool.set", id: targetTool, enabled: false, revision: rev1 });
  assert.equal(
    ctx.tools.schemas().some(item => item.name === targetTool),
    false,
    "refresh() must recover after transient read error and unregister prohibited tools",
  );

  // Also verify queued concurrent refresh runs even when the preceding in-flight refresh rejects.
  const firstInFlight = Promise.withResolvers();
  const failFirst = Promise.withResolvers();
  const realListTools = app.settings.listTools.bind(app.settings);
  let calls = 0;
  app.settings.listTools = async () => {
    calls += 1;
    if (calls === 1) {
      firstInFlight.resolve();
      await failFirst.promise;
      throw new Error("simulated transient EIO");
    }
    return realListTools();
  };

  const rev2 = (await app.settings.read()).revision;
  // Re-enable targetTool: first listener call enters listTools and suspends.
  const firstChange = app.settings.changed();
  await firstInFlight.promise;
  // Queue a second refresh while the first is still in flight.
  const enablePromise = app.request({ action: "tool.set", id: targetTool, enabled: true, revision: rev2 });
  failFirst.resolve();
  await firstChange;
  await enablePromise;
  assert.equal(
    ctx.tools.schemas().some(item => item.name === targetTool),
    true,
    "queued refresh behind a failing refresh must still execute and re-register enabled tools",
  );
});

test("C07: provider.mjs teardown clears all registrations and owners after failed refresh and failing closeAgent", async () => {
  const { toolDef, catalog } = makeWorkspaceWriteCatalog("teardown_fixture_tool");
  const stubBackend = {
    ...catalog,
    providerFor: name => name === toolDef.name ? "fixture_write_provider" : undefined,
  };

  // Helper building a minimal stubbed Cordis ctx to observe exact ctx.effect behavior
  // and guarantee zero leaked registrations without Cordis swallowing teardown outcomes.
  function createStubCtx(app) {
    const activeTools = new Map();
    const disposerCalls = new Map();
    const effects = [];
    const ctx = {
      openquantumCapabilities: { application: app },
      get: () => undefined,
      on: () => () => {},
      tools: {
        register(def) {
          activeTools.set(def.name, def);
          return () => {
            disposerCalls.set(def.name, (disposerCalls.get(def.name) ?? 0) + 1);
            activeTools.delete(def.name);
          };
        },
      },
      skills: {
        registerProvider(factory) {
          factory({ invalidate() {} });
          return () => {};
        },
      },
      effect(setup) {
        effects.push(setup());
      },
    };
    return { ctx, activeTools, disposerCalls, effects };
  }

  // Case 1: teardown after a rejected refresh() must settle cleanly and leave 0 leaks.
  {
    const closedAgents = [];
    let shouldFailListTools = false;
    const settings = {
      backend: stubBackend,
      listeners: new Set(),
      listTools: async () => {
        if (shouldFailListTools) throw new Error("transient settings.json read error");
        return catalog.tools;
      },
      read: async () => ({ codex: {} }),
      skills: () => [],
    };
    const app = {
      root,
      settings,
      discover: async () => ({ state: "ready" }),
      prepare: async () => ({ state: "ready" }),
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
      closeAgent: async agent => { closedAgents.push(agent); },
    };
    const { ctx, activeTools, disposerCalls, effects } = createStubCtx(app);
    await applyProvider(ctx);
    assert.ok(activeTools.has(toolDef.name));

    const agent1 = { id: "agent-1" };
    await activeTools.get(toolDef.name).execute({ value: 1 }, { agent: agent1, token: {} });

    // Trigger a failing refresh (as Settings.changed() does via Promise.allSettled).
    shouldFailListTools = true;
    await Promise.allSettled([...settings.listeners].map(listener => listener()));

    // Teardown must NOT throw the stale refresh rejection, MUST close agent1,
    // and MUST dispose and clear every dynamically registered tool.
    assert.equal(effects.length, 1);
    await effects[0]();
    assert.deepEqual(closedAgents, [agent1]);
    assert.equal(disposerCalls.get(toolDef.name), 1);
    assert.equal(activeTools.has(toolDef.name), false);
    assert.equal(settings.listeners.size, 0);
  }

  // Case 1b: teardown starting WHILE a failing refresh() is still in-flight must wait
  // for it to settle, ignore its rejection, close owners, and dispose all registrations.
  {
    const inFlightRead = Promise.withResolvers();
    const failRead = Promise.withResolvers();
    const closedAgents = [];
    let readCalls = 0;
    const settings = {
      backend: stubBackend,
      listeners: new Set(),
      listTools: async () => {
        readCalls += 1;
        if (readCalls === 2) {
          inFlightRead.resolve();
          await failRead.promise;
          throw new Error("in-flight listTools read error");
        }
        return catalog.tools;
      },
      read: async () => ({ codex: {} }),
      skills: () => [],
    };
    const app = {
      root,
      settings,
      discover: async () => ({ state: "ready" }),
      prepare: async () => ({ state: "ready" }),
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
      closeAgent: async agent => { closedAgents.push(agent); },
    };
    const { ctx, activeTools, disposerCalls, effects } = createStubCtx(app);
    await applyProvider(ctx);
    const agent1 = { id: "agent-inflight" };
    await activeTools.get(toolDef.name).execute({ value: 1 }, { agent: agent1, token: {} });

    const refreshPromise = Promise.allSettled([...settings.listeners].map(listener => listener()));
    await inFlightRead.promise;

    let teardownSettled = false;
    const teardown = effects[0]().then(() => { teardownSettled = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(teardownSettled, false, "teardown must await the in-flight refresh before closing");

    failRead.resolve();
    await refreshPromise;
    await teardown;
    assert.equal(teardownSettled, true);
    assert.deepEqual(closedAgents, [agent1]);
    assert.equal(disposerCalls.get(toolDef.name), 1);
    assert.equal(activeTools.has(toolDef.name), false);
  }

  // Case 2: teardown when one closeAgent() rejects must still drain every other owner
  // AND dispose/clear all dynamic tool registrations in finally before surfacing the error.
  {
    const agentA = { id: "agent-a" };
    const agentB = { id: "agent-b" };
    const closingB = Promise.withResolvers();
    const releaseB = Promise.withResolvers();
    const closedAgents = [];
    const closeFailure = new Error("closeAgent A failed");

    const settings = {
      backend: stubBackend,
      listeners: new Set(),
      listTools: async () => catalog.tools,
      read: async () => ({ codex: {} }),
      skills: () => [],
    };
    const app = {
      root,
      settings,
      discover: async () => ({ state: "ready" }),
      prepare: async () => ({ state: "ready" }),
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
      closeAgent: async agent => {
        if (agent === agentA) {
          closedAgents.push("a");
          throw closeFailure;
        }
        closingB.resolve();
        await releaseB.promise;
        closedAgents.push("b");
      },
    };
    const { ctx, activeTools, disposerCalls, effects } = createStubCtx(app);
    await applyProvider(ctx);
    await activeTools.get(toolDef.name).execute({ value: 1 }, { agent: agentA, token: {} });
    await activeTools.get(toolDef.name).execute({ value: 2 }, { agent: agentB, token: {} });

    let settled = false;
    const teardown = effects[0]().then(
      () => { settled = true; },
      error => { settled = true; return error; },
    );
    await closingB.promise;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false, "teardown must wait for healthy owners to finish closing even after another closeAgent rejects");

    releaseB.resolve();
    const err = await teardown;
    assert.equal(err, closeFailure, "unexpected closeAgent error still propagates after complete cleanup");
    assert.deepEqual(closedAgents.toSorted(), ["a", "b"]);
    assert.equal(disposerCalls.get(toolDef.name), 1, "registered tools must be disposed in finally even when closeAgent throws");
    assert.equal(activeTools.has(toolDef.name), false, "zero dynamic registrations may remain after teardown");
  }

  // Case 3: initial startup apply() still rejects if the initial refresh() fails.
  {
    const settings = {
      backend: stubBackend,
      listeners: new Set(),
      listTools: async () => { throw new Error("initial startup read failure"); },
      read: async () => ({ codex: {} }),
      skills: () => [],
    };
    const app = {
      root,
      settings,
      discover: async () => ({ state: "ready" }),
      prepare: async () => ({ state: "ready" }),
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
      closeAgent: async () => {},
    };
    const { ctx } = createStubCtx(app);
    await assert.rejects(applyProvider(ctx), /initial startup read failure/);
  }
});
