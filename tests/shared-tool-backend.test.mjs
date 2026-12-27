import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { stringify } from "yaml";
import { fileURLToPath } from "node:url";
import { createToolBackend, boundedSchema, DEFAULT_BACKEND_LIMITS } from "../src/lib/tool-backend.mjs";
import { ExternalSessions } from "../runtime/chatgpt/external/client.mjs";
import { externalMcp, externalContract } from "../runtime/chatgpt/external/catalog.mjs";
import { localComputeEnvironment } from "../src/lib/local-compute-policy.mjs";
import { createBackend, boundedSchema as codexSchema } from "../runtime/chatgpt/backend.mjs";
import { createDesktopBackend } from "../src/settings/desktop/backend.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

const limits = { ...DEFAULT_BACKEND_LIMITS, timeoutMs: 1234, concurrentCalls: 1 };
const tool = { name: "calculate", description: "Fixture", inputSchema: { type: "object", properties: {
  value: { type: "integer" }, execution: { type: "object", properties: {} },
}, required: ["value"], additionalProperties: false }, annotations: { readOnlyHint: true } };
const catalog = () => ({ root: "/unused", capabilities: [{ id: "fixture", skill: "source", tools: [tool.name] }],
  providers: [{ key: "fixture", kind: "native", tools: [{ name: tool.name }] }],
  tools: [{ ...tool, inputSchema: boundedSchema(tool.inputSchema, limits) }], secretFields: { fixture: ["TOKEN"] } });
const noExternal = () => ({ reconcile: async () => {}, close: async () => {} });

test("the existing schema projection entry keeps its fixed budget when used as a callback", () => {
  const [projected] = [tool.inputSchema].map(codexSchema);
  assert.equal(projected.properties.execution.properties.timeoutMs.maximum, DEFAULT_BACKEND_LIMITS.timeoutMs);
});

test("shared execution uses supplied budgets, authorization and secret fields without host files", async t => {
  let started = 0, executed = 0, closed = 0, timeout;
  const backend = createToolBackend({ catalog: catalog(), limits, createExternal: noExternal, connect: async () => {
    started++;
    return { listTools: async () => ({ tools: [tool] }),
      callTool: async (_input, _schema, options) => { executed++; timeout = options.timeout; return { content: [{ type: "text", text: "fixture-secret" }] }; },
      close: async () => { closed++; } };
  } });
  t.after(() => backend.close());
  await assert.rejects(backend.call(tool.name, { value: 1, execution: { timeoutMs: 1235 } }), /Invalid arguments/);
  await assert.rejects(backend.call(tool.name, { value: 1 }, undefined, async () => false), /停用/);
  assert.equal(started, 0);
  let checks = 0;
  await assert.rejects(backend.call(tool.name, { value: 1 }, undefined, async () => ++checks === 1), /停用/);
  assert.equal(executed, 0); assert.equal(closed, 1);
  const value = await backend.call(tool.name, { value: 1 }, undefined, async () => true, { TOKEN: "fixture-secret" });
  assert.equal(value.content[0].text, "[redacted]");
  assert.equal(value.content[0].type, "text");
  assert.equal(timeout, limits.timeoutMs);
  assert.equal(closed, 2);
});

test("shared execution masks overlapping credentials in both result representations", async t => {
  const input = catalog();
  input.secretFields.fixture = ["TOKEN", "SECOND_TOKEN"];
  const body = { status: "success", message: "credential=fixture-token-suffix", metric: 0.125 };
  const backend = createToolBackend({ catalog: input, limits, createExternal: noExternal, connect: async () => ({
    listTools: async () => ({ tools: [tool] }),
    callTool: async () => ({ content: [{ type: "text", text: JSON.stringify(body) }], structuredContent: body }),
    close: async () => {},
  }) });
  t.after(() => backend.close());
  const result = await backend.call(tool.name, { value: 1 }, undefined, async () => true,
    { TOKEN: "fixture-token", SECOND_TOKEN: "fixture-token-suffix" });
  const expected = { ...body, message: "credential=[redacted]" };
  assert.deepEqual(result.structuredContent, expected);
  assert.deepEqual(JSON.parse(result.content[0].text), expected);
});

test("shared shutdown aborts the active call and waits for adapter cleanup before returning", { timeout: 10000 }, async t => {
  const entered = Promise.withResolvers(), closing = Promise.withResolvers(), release = Promise.withResolvers();
  const backend = createToolBackend({ catalog: catalog(), limits, createExternal: noExternal, connect: async () => ({
    listTools: async () => ({ tools: [tool] }),
    callTool: async (_input, _schema, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      entered.resolve();
    }),
    close: async () => { closing.resolve(); await release.promise; },
  }) });
  t.after(async () => { release.resolve(); await backend.close(); });
  const call = assert.rejects(backend.call(tool.name, { value: 1 }), /abort/i);
  await entered.promise;
  await assert.rejects(backend.call(tool.name, { value: 2 }), /繁忙/);
  let finished = false;
  const stopped = backend.close().then(() => { finished = true; });
  await closing.promise;
  assert.equal(finished, false);
  await assert.rejects(backend.call(tool.name, { value: 3 }), /已关闭/);
  release.resolve();
  await Promise.all([call, stopped]);
  assert.equal(finished, true);
});

test("a failed external shutdown still drains ordinary calls and repeated closes share the outcome", { timeout: 10000 }, async t => {
  const entered = Promise.withResolvers(), closing = Promise.withResolvers(), release = Promise.withResolvers();
  const failure = new Error("external cleanup failed");
  let closes = 0;
  const backend = createToolBackend({ catalog: catalog(), limits,
    createExternal: () => ({ close: () => { closes++; throw failure; } }),
    connect: async () => ({
      listTools: async () => ({ tools: [tool] }),
      callTool: async (_input, _schema, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }); entered.resolve();
      }),
      close: async () => { closing.resolve(); await release.promise; },
    }),
  });
  t.after(async () => { release.resolve(); await backend.close().catch(() => {}); });
  const call = assert.rejects(backend.call(tool.name, { value: 1 }), /abort/i);
  await entered.promise;
  let finished = false;
  const stopped = backend.close();
  const observed = stopped.catch(error => { finished = true; return error; });
  await closing.promise;
  assert.equal(finished, false, "shutdown cannot report failure before the other resources finish closing");
  assert.equal(backend.close(), stopped, "all callers observe the same shutdown");
  await assert.rejects(backend.call(tool.name, { value: 2 }), /已关闭/);
  release.resolve();
  await call;
  assert.equal(await observed, failure);
  assert.equal(closes, 1);
});

test("ordinary cleanup failures reach both call and shutdown without exposing credentials", { timeout: 10000 }, async t => {
  const entered = Promise.withResolvers();
  const secret = "fixture-cleanup-secret";
  const backend = createToolBackend({ catalog: catalog(), limits, createExternal: noExternal,
    connect: async () => ({
      listTools: async () => ({ tools: [tool] }),
      callTool: async (_input, _schema, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }); entered.resolve();
      }),
      close: async () => { throw new Error(`cleanup echoed ${secret}`); },
    }),
  });
  t.after(() => backend.close().catch(() => {}));
  const safeFailure = error => {
    assert.match(error.message, /回收失败/);
    assert.doesNotMatch(error.stack + JSON.stringify(error), /fixture-cleanup-secret/);
    return true;
  };
  const call = assert.rejects(backend.call(tool.name, { value: 1 }, undefined, async () => true, { TOKEN: secret }), safeFailure);
  await entered.promise;
  await Promise.all([call, assert.rejects(backend.close(), safeFailure)]);
});

test("shutdown reports independent cleanup failures together after both adapters finish", { timeout: 10000 }, async t => {
  const entered = Promise.withResolvers();
  const ordinary = new Error("ordinary cleanup failed"), external = new Error("external cleanup failed");
  const backend = createToolBackend({ catalog: catalog(), limits,
    createExternal: () => ({ close: async () => { throw external; } }),
    connect: async () => ({
      listTools: async () => ({ tools: [tool] }),
      callTool: async (_input, _schema, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }); entered.resolve();
      }),
      close: async () => { throw ordinary; },
    }),
  });
  t.after(() => backend.close().catch(() => {}));
  const call = assert.rejects(backend.call(tool.name, { value: 1 }), error => error === ordinary);
  await entered.promise;
  await Promise.all([call, assert.rejects(backend.close(), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [external, ordinary]);
    return true;
  })]);
});

test("invalid catalogs do not allocate a persistent external owner", () => {
  let owners = 0;
  const input = catalog();
  input.tools[0].inputSchema = { type: "not-a-json-schema-type" };
  assert.throws(() => createToolBackend({ catalog: input, limits, connect: async () => {},
    createExternal: () => { owners++; return noExternal(); } }));
  assert.equal(owners, 0);
});

test("Codex and Desktop retain identical catalogs while Desktop native execution stays in-process", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "oq shared backend "));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const directory of [".agents", "examples/quantum-algorithms", "src/capabilities", "dist/chatgpt"]) {
    await fs.mkdir(path.join(root, directory), { recursive: true });
  }
  await fs.writeFile(path.join(root, ".agents/sdk-libraries.json"), JSON.stringify({ schemaVersion: 1, libraries: [] }));
  await fs.writeFile(path.join(root, "examples/quantum-algorithms/coverage.json"), JSON.stringify({ guides: [] }));
  await fs.writeFile(path.join(root, ".agents/capability-packages.yml"), stringify({ schemaVersion: "1.1", packages: [
    { id: "fixture", execution: { nativeTools: [{ name: "calculate", effect: "read-only", providerPlugin: "./quantum-practices-tools.mjs" }] } },
  ] }));
  await fs.writeFile(path.join(root, "src/capabilities/quantum-practices-tools.mjs"), `export const toolDefinitions = [{
    name: "calculate", description: "Fixture", parameters: { type: "object", properties: {}, additionalProperties: false },
    output: { schema: { type: "object", properties: { pid: { type: "integer" } } }, render: (_args, value) => [{ type: "text", text: String(value.pid) }] },
    execute: async () => ({ pid: process.pid }),
  }];`);
  // Native Desktop calls must succeed even when there is no executable for a
  // stdio launch. Codex must still use its stdio adapter and fail that launch.
  const nodeExecutable = path.join(root, "unavailable-node");
  const built = await createDesktopBackend({ root, nodeExecutable, discover: true });
  t.after(() => built.close());
  const bytes = JSON.stringify({ providers: built.providers, tools: built.tools, capabilities: built.capabilities });
  await fs.writeFile(path.join(root, "dist/chatgpt/capabilities.json"), bytes);
  await fs.writeFile(path.join(root, "dist/chatgpt/release.json"), JSON.stringify({ contractDigest: createHash("sha256").update(bytes).digest("hex") }));
  const desktop = await createDesktopBackend({ root, nodeExecutable });
  const codex = await createBackend({ root, nodeExecutable });
  t.after(async () => { await desktop.close(); await codex.close(); });
  assert.deepEqual(desktop.tools, codex.tools);
  assert.deepEqual(desktop.providers, codex.providers);
  assert.deepEqual(desktop.capabilities, codex.capabilities);
  assert.equal((await desktop.call("calculate", {})).structuredContent.pid, process.pid);
  await assert.rejects(codex.call("calculate", {}), /ENOENT|closed/i);
});

test("shared execution makes execution optional, preserves scientific arguments, applies default worker threads, and uses host-neutral budget errors", async t => {
  const seen = [];
  const budgeted = {
    name: "compute_threads",
    description: "Fixture",
    inputSchema: {
      type: "object",
      properties: {
        value: { type: "integer" },
        execution: { type: "object", additionalProperties: false, properties: {} },
      },
      required: ["value", "execution"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  };
  const plain = {
    name: "plain_lookup",
    description: "Fixture",
    inputSchema: { type: "object", properties: { key: { type: "string" } }, required: ["key"], additionalProperties: false },
    annotations: { readOnlyHint: true },
  };
  const budgetLimits = { ...DEFAULT_BACKEND_LIMITS, maxOutputBytes: 128, threads: 2 };
  const projectedBudgeted = boundedSchema(budgeted.inputSchema, budgetLimits);
  assert.deepEqual(projectedBudgeted.required, ["value"]);
  const inputCatalog = {
    root: "/unused",
    capabilities: [{ id: "fixture", skill: "source", tools: [budgeted.name, plain.name] }],
    providers: [{ key: "fixture", kind: "native", tools: [{ name: budgeted.name }, { name: plain.name }] }],
    tools: [
      { ...budgeted, inputSchema: projectedBudgeted },
      { ...plain, inputSchema: boundedSchema(plain.inputSchema, budgetLimits) },
    ],
    secretFields: {},
  };
  let oversized = false;
  let connects = 0;
  const backend = createToolBackend({
    catalog: inputCatalog,
    limits: budgetLimits,
    createExternal: noExternal,
    connect: async () => {
      connects++;
      return {
        listTools: async () => ({ tools: [budgeted, plain] }),
        callTool: async params => {
          seen.push(params);
          return { content: [{ type: "text", text: oversized ? "x".repeat(256) : "ok" }] };
        },
        close: async () => {},
      };
    },
  });
  t.after(() => backend.close());

  await backend.validateCall(budgeted.name, { value: 1 });
  await backend.call(budgeted.name, { value: 1 });
  await backend.call(budgeted.name, { value: 2, execution: {} });
  await backend.call(budgeted.name, { value: 3, execution: { threads: 2 } });
  await backend.call(plain.name, { key: "alpha" });
  assert.deepEqual(seen, [
    { name: budgeted.name, arguments: { value: 1 } },
    { name: budgeted.name, arguments: { value: 2, execution: {} } },
    { name: budgeted.name, arguments: { value: 3, execution: { threads: 2 } } },
    { name: plain.name, arguments: { key: "alpha" } },
  ]);

  const previousThreads = process.env.OPENQUANTUM_COMPUTE_THREADS;
  process.env.OPENQUANTUM_COMPUTE_THREADS = "1";
  try {
    assert.equal(localComputeEnvironment({}).OMP_NUM_THREADS, "1");
    assert.equal(localComputeEnvironment({}, {}).OPENBLAS_NUM_THREADS, "1");
    assert.equal(localComputeEnvironment({}, { threads: 2 }).OMP_NUM_THREADS, "2");
  } finally {
    if (previousThreads === undefined) delete process.env.OPENQUANTUM_COMPUTE_THREADS;
    else process.env.OPENQUANTUM_COMPUTE_THREADS = previousThreads;
  }

  const beforeReject = connects;
  await assert.rejects(backend.call(budgeted.name, { value: 4, execution: { threads: 3 } }), /Invalid arguments/);
  await assert.rejects(backend.call(budgeted.name, { value: 5, execution: { threads: 0 } }), /Invalid arguments/);
  assert.equal(connects, beforeReject, "out-of-bounds thread counts must fail before connecting");

  oversized = true;
  await assert.rejects(
    backend.call(budgeted.name, { value: 6 }),
    error => /configured result budget/.test(error.message) && !/ChatGPT/.test(error.message),
  );
});

test("all 8 upstream required-execution Tools accept omitted execution in both Desktop and Codex backends", async t => {
  const [desktop, codex] = await Promise.all([
    createDesktopBackend({ root: projectRoot }),
    createBackend({ root: projectRoot }),
  ]);
  t.after(async () => {
    await desktop.close();
    await codex.close();
  });
  const cases = [
    ["knit_qcut_circuit", { numQubits: 2, gates: [{ gate: "H", targets: [0] }, { gate: "CX", targets: [0, 1] }], observables: ["ZZ"], strategy: "explicit", gateCuts: [1], partitions: 2, shots: 32, maxBatchSize: 8, seed: 7, referenceMode: "skip" }],
    ["optimize_compact_circuit", { numQubits: 2, gates: [{ gate: "H", targets: [0] }, { gate: "H", targets: [0] }], searchDepth: 1, objective: "gate_count", referenceMode: "skip" }],
    ["solve_openqarp_vqd", { numQubits: 1, terms: [{ pauli: "Z", coefficient: 1 }], states: 1, layers: 1, maxIterations: 5, seed: 7, referenceMode: "skip" }],
    ["fit_cqlib_angle_kernel", { trainX: [[0], [1]], trainY: [0, 1], testX: [[0]], testY: [0], regularization: 1 }],
    ["sample_clifft_qec", { stimCircuit: "H 0\nM 0\n", shots: 8, seed: 7 }],
    ["convert_qbraid_circuit", { numQubits: 1, gates: [{ gate: "H", targets: [0] }], direction: "qiskit-to-cirq", referenceMode: "skip" }],
    ["inspect_qdmi_devices", { maxDevices: 1, maxPropertyBytes: 1024 }],
    ["simulate_tjm_dynamics", { numQubits: 2, coupling: 0.5, field: 0.2, dampingRate: 0.1, duration: 0.5, steps: 2, trajectories: 2, maxBondDimension: 4, seed: 7, referenceMode: "skip" }],
  ];
  for (const [name, args] of cases) {
    for (const [label, backend] of [["desktop", desktop], ["codex", codex]]) {
      const schema = backend.tools.find(item => item.name === name)?.inputSchema;
      assert.ok(schema, `${label}: missing tool ${name}`);
      assert.equal(schema.required?.includes("execution") ?? false, false, `${label}: ${name} must not require execution`);
      await backend.validateCall(name, args);
      await backend.validateCall(name, { ...args, execution: {} });
      await backend.validateCall(name, { ...args, execution: { threads: 2 } });
      await assert.rejects(backend.validateCall(name, { ...args, execution: { threads: 3 } }), /合同/);
    }
  }
});

test("backend.close() prevents a queued credential read from acquiring a new external lease", async t => {
  const entry = externalMcp("qiskit_gym");
  const contract = await externalContract(projectRoot, entry.id);
  const firstOp = contract.tools[0].name;
  const readGate = Promise.withResolvers(), started = Promise.withResolvers();
  let acquires = 0;
  const sessions = new ExternalSessions({
    root: projectRoot,
    connect: async () => { throw new Error("should not connect after close"); },
  });
  const backend = createToolBackend({
    catalog: {
      root: projectRoot,
      capabilities: [],
      providers: [{ key: "qiskit_gym", kind: "external", tools: [{ name: "qiskit_gym_tool" }] }],
      tools: [{ name: "qiskit_gym_tool", inputSchema: { type: "object", additionalProperties: true } }],
      secretFields: {},
    },
    limits: DEFAULT_BACKEND_LIMITS,
    connect: async () => { throw new Error("unused"); },
    createExternal: () => ({
      validateCall: async () => {},
      call: (_provider, input, lifecycle) => sessions.call(entry, input, lifecycle),
      reconcile: () => sessions.reconcile(),
      close: () => sessions.close(),
    }),
  });
  t.after(() => backend.close().catch(() => {}));

  const call = backend.call(
    "qiskit_gym_tool",
    { operation: firstOp, arguments: {} },
    undefined,
    async () => true,
    {},
    {
      values: () => { started.resolve(); return readGate.promise; },
      acquire: async () => { acquires++; return { release: async () => {} }; },
    },
  );
  await started.promise;
  // Resolve readGate on the same tick right before backend.close() so its
  // continuation queues ahead of any microtask-deferred external.close().
  readGate.resolve({});
  const closing = backend.close();
  await assert.rejects(call);
  await closing;
  assert.equal(acquires, 0, "backend.close() must prevent queued credential reads from invoking acquire()");
  assert.equal(sessions.sessions.size, 0);
});

test("backend.close() synchronously snapshots failing external cleanup already in closing set", async t => {
  const entry = externalMcp("qiskit_gym");
  const contract = await externalContract(projectRoot, entry.id);
  const firstOp = contract.tools[0].name;
  const inTool = Promise.withResolvers(), releaseGate = Promise.withResolvers(), releasing = Promise.withResolvers();
  const sessions = new ExternalSessions({
    root: projectRoot,
    connect: async () => ({
      client: {
        listTools: async () => ({ tools: contract.tools }),
        callTool: async (_req, _schema, { signal }) => new Promise((_resolve, reject) => {
          inTool.resolve();
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
      },
      close: async () => { throw new Error("subprocess kill EPERM"); },
    }),
  });
  const backend = createToolBackend({
    catalog: {
      root: projectRoot,
      capabilities: [],
      providers: [{ key: "qiskit_gym", kind: "external", tools: [{ name: "qiskit_gym_tool" }] }],
      tools: [{ name: "qiskit_gym_tool", inputSchema: { type: "object", additionalProperties: true } }],
      secretFields: {},
    },
    limits: DEFAULT_BACKEND_LIMITS,
    connect: async () => { throw new Error("unused"); },
    createExternal: () => ({
      validateCall: async () => {},
      call: (_provider, input, lifecycle) => sessions.call(entry, input, lifecycle),
      reconcile: () => sessions.reconcile(),
      close: () => sessions.close(),
    }),
  });
  t.after(() => backend.close().catch(() => {}));

  const ac = new AbortController();
  const call = backend.call(
    "qiskit_gym_tool",
    { operation: firstOp, arguments: {} },
    ac.signal,
    async () => true,
    {},
    {
      values: async () => ({}),
      acquire: async () => ({
        release: () => { releasing.resolve(); return releaseGate.promise; },
      }),
    },
  );
  await inTool.promise;
  ac.abort(new Error("caller cancel"));
  await releasing.promise;
  releaseGate.resolve();
  // Advance one microtask: session.closing is still in sessions.closing, with
  // its .finally deletion queued on the next microtask.
  await Promise.resolve();
  assert.equal(sessions.closing.size, 1);
  await assert.rejects(backend.close(), /MCP 连接回收失败/);
  await assert.rejects(call);
});
