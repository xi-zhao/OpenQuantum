import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { prepareOpenQuantumHarnessHome } from "../scripts/lib/prepare-harness-home.mjs";
import { createProtectedState } from "./helpers/protected-state.mjs";
import { harnessHttpCookie, harnessSessionSnapshot, redactHarnessLaunchTokens } from "../scripts/lib/harness-http-auth.mjs";
import { preparePythonFixture } from "./helpers/prepared-python.mjs";
import {
  parseScientificToolResult,
  QUANTUM_INFORMATION_AUDIT_TOOL,
  SOLVE_AND_VALIDATE_TOOL,
} from "../runtime/openquantum/agent-presets/openquantum/scientific-result-protocol.mjs";
import {
  loadCapability,
  loadResultPackage,
  loadAcceptanceReport,
  validateResultCommitValue,
} from "../.agents/skill-contracts/index.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const realToqitoBridge = process.env.OPENQUANTUM_REAL_QIA_DELIVERY === "1";
const TRUNCATED_PROSE_FINISH_REASON = "length";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

async function runCoreReplayScenario(t, {
  capabilityId,
  toolName,
  serverId,
  callId,
  args,
  promptText,
  verifyPersisted,
  prepareEnvironment = async () => ({}),
}) {
  const root = projectRoot;
  const sandbox = await mkdtemp(path.join(await realpath(tmpdir()), `oq-${capabilityId}-harness-`));
  const privateRoot = await createProtectedState(root);
  const harnessHome = path.join(privateRoot, "dsh");
  const workspace = path.join(sandbox, "workspace");
  let child;
  let logs = "";
  let cookie;
  let stage = 0;
  let presentation;
  let readTargetPath;
  let readAfterRestart = false;
  const modelErrors = [];

  const model = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    let call;
    let finish = "stop";
    try {
      if (body.tools?.some((tool) => tool.function?.name === toolName)) {
        const replies = body.messages.filter((message) => message.role === "tool");
        if (stage === 0) {
          stage = 1;
          call = { id: callId, name: toolName, args };
        } else if (stage === 1) {
          stage = 2;
          const text = replies.find((message) => message.tool_call_id === callId)?.content;
          presentation = parseScientificToolResult(toolName, text);
          assert.equal(presentation?.acceptanceStatus, "passed", text);
          readTargetPath = await verifyPersisted({ workspace, presentation });
          finish = TRUNCATED_PROSE_FINISH_REASON;
        } else if (!replies.some((message) => message.tool_call_id === `${callId}-read`)) {
          call = { id: `${callId}-read`, name: "read", args: { file_path: readTargetPath, offset: 1, limit: 60 } };
        } else {
          assert.match(String(replies.find((message) => message.tool_call_id === `${callId}-read`).content), /passed/);
          readAfterRestart = true;
        }
      }
    } catch (error) {
      modelErrors.push(error.message);
    }
    const delta = call
      ? { role: "assistant", tool_calls: [{ index: 0, id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] }
      : { role: "assistant", content: `Controlled ${capabilityId} replay response.` };
    response.writeHead(200, { "content-type": "text/event-stream" });
    for (const choice of [{ delta, finish_reason: null }, { delta: {}, finish_reason: call ? "tool_calls" : finish }]) {
      response.write(`data: ${JSON.stringify({ id: `${capabilityId}-fixture`, object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, ...choice }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } })}\n\n`);
    }
    response.end("data: [DONE]\n\n");
  });

  t.after(async () => {
    await stop(child);
    model.closeAllConnections();
    await new Promise((resolve) => model.close(resolve));
    await rm(sandbox, { recursive: true, force: true });
    await rm(privateRoot, { recursive: true, force: true });
  });

  await mkdir(workspace);
  const prepared = await prepareEnvironment({ root, privateRoot });
  const modelPort = await listen(model);
  const reserved = createServer();
  const port = await listen(reserved);
  await new Promise((resolve) => reserved.close(resolve));

  const { presetTarget } = await prepareOpenQuantumHarnessHome({ projectRoot: root, harnessHome });
  const presetPath = path.join(presetTarget, "agent.cordis.yml");
  const preset = (await readFile(presetPath, "utf8"))
    .split(/(?=^- id: )/m)
    .filter((block) => {
      const id = block.match(/^- id: (.+)$/m)?.[1];
      return !id?.startsWith("mcp-") || (serverId && id === serverId);
    })
    .join("");
  if (serverId) {
    assert.match(preset, /scientific-mcp-client/);
    assert.equal((preset.match(/^- id: mcp-/gm) ?? []).length, 1);
  }
  await writeFile(presetPath, preset);

  const base = `http://127.0.0.1:${port}`;
  function start() {
    logs = "";
    cookie = undefined;
    child = spawn(
      process.execPath,
      [path.join(root, "node_modules/@deepseek-ai/dsh/lib/bin.js"), "web", "--host", "127.0.0.1", "--port", String(port)],
      {
        cwd: root,
        env: {
          ...process.env,
          ...prepared,
          DSH_HOME: harnessHome,
          DSH_TELEMETRY_DISABLED: "1",
          DSH_TELEMETRY_MODE: "DISABLED",
          OPENQUANTUM_DISABLE_QISKIT_MCP: "1",
          DSH_PERMISSION_MODE: "workspace-write",
          OPENQUANTUM_PUBLIC_API_KEY: "local-fixture-only",
          OPENQUANTUM_PUBLIC_BASE_URL: `http://127.0.0.1:${modelPort}/v1`,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk) => {
        logs = (logs + chunk).slice(-16000);
      });
    }
  }

  async function rpc(method, payload = {}) {
    cookie ??= await harnessHttpCookie(base, logs);
    const response = await fetch(`${base}/api/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ type: "client-request", rpcId: randomUUID(), method, payload }),
      signal: AbortSignal.timeout(10000),
    });
    const result = (await response.json()).result;
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  }

  async function waitFor(probe) {
    const deadline = Date.now() + 40000;
    let last;
    while (Date.now() < deadline) {
      try {
        const result = await probe();
        if (result) return result;
      } catch (error) {
        last = error.message;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`${last ?? "Timed out"}\n${redactHarnessLaunchTokens(logs)}`);
  }

  start();
  await waitFor(() => rpc("llm.models"));
  const sessionId = `${capabilityId}-replay-${randomUUID()}`;
  await rpc("session.create", { sessionId, cwd: workspace, agentPreset: "openquantum" });
  await rpc("session.prompt", { sessionId, mode: "queue", content: [{ type: "text", text: promptText }] });

  const first = await waitFor(async () => {
    const snapshot = await harnessSessionSnapshot(base, cookie, sessionId, 200);
    return snapshot.records.some((record) => record.event?.type === "turn/end") && snapshot;
  });

  assert.deepEqual(modelErrors, []);
  assert.ok(presentation?.resultCommit, redactHarnessLaunchTokens(logs));
  const targetBefore = await readFile(path.join(workspace, readTargetPath), "utf8");
  const events = first.records.map((record) => record.event);
  const results = events.filter((event) => event.type === "tool/result" && event.data.message.source.callId === callId);
  assert.equal(results.length, 2, JSON.stringify(events.map((event) => ({ type: event.type, dataKeys: Object.keys(event.data) }))));
  const [resultEvent, replacement] = results;
  assert.equal(resultEvent.surfaceOp, "append");
  assert.equal(parseScientificToolResult(toolName, resultEvent.data.message.content[0].content[0].text).scientificStatus, "observations_available");
  assert.deepEqual(replacement.surfaceOp, { op: "replace", start: resultEvent.seq, end: resultEvent.seq });
  assert.deepEqual(replacement.sourceEventSeqs, [resultEvent.seq]);
  assert.equal(parseScientificToolResult(toolName, replacement.data.message.content[0].content[0].text).acceptanceStatus, "passed");
  assert.ok(replacement.seq < events.find((event) => event.type === "turn/end").seq);

  const capability = await loadCapability(path.join(root, ".agents/skills", capabilityId));
  const commit = presentation.resultCommit;
  const resultPackage = loadResultPackage(path.join(workspace, commit.resultPackage.path), capability);
  const acceptanceReport = loadAcceptanceReport(path.join(workspace, commit.acceptanceReport.path), capability, resultPackage);
  assert.deepEqual(resultPackage.value.executionRef, {
    sessionId,
    eventRange: {
      from: events.find((event) => event.type === "tool/call" && event.data.callId === callId).seq,
      to: resultEvent.seq,
    },
  });
  assert.deepEqual(
    validateResultCommitValue(commit, { capability, resultPackage, acceptanceReport, artifactRoot: workspace }),
    [],
  );

  await stop(child);
  start();
  await waitFor(() => rpc("llm.models"));
  const replay = await harnessSessionSnapshot(base, cookie, sessionId, 200);
  assert.deepEqual(
    replay.records.filter((record) => record.event?.type === "tool/result"),
    first.records.filter((record) => record.event?.type === "tool/result"),
  );

  await rpc("session.prompt", {
    sessionId,
    mode: "queue",
    content: [{ type: "text", text: "Read the existing acceptance evidence without recomputing." }],
  });
  const resumed = await waitFor(async () => {
    const snapshot = await harnessSessionSnapshot(base, cookie, sessionId, 200);
    return snapshot.records.filter((record) => record.event?.type === "turn/end").length === 2 && snapshot;
  });
  assert.deepEqual(modelErrors, []);
  assert.equal(readAfterRestart, true);
  assert.equal(
    resumed.records.filter((record) => record.event?.type === "tool/call" && record.event.data.name === toolName).length,
    1,
  );
  assert.equal(await readFile(path.join(workspace, readTargetPath), "utf8"), targetBefore);
}

test("real Harness persists quantum-ground-state Acceptance and replays it after restart", {
  timeout: 120000,
}, async (t) => {
  const request = JSON.parse(
    await readFile(
      path.join(projectRoot, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json"),
      "utf8",
    ),
  );
  await runCoreReplayScenario(t, {
    capabilityId: "quantum-ground-state",
    toolName: SOLVE_AND_VALIDATE_TOOL,
    callId: "qgs-replay-call",
    args: { request },
    promptText: "Solve and validate the supplied two-qubit Pauli Hamiltonian and persist central Acceptance.",
    async verifyPersisted({ workspace, presentation }) {
      const reportPath = presentation.resultCommit.acceptanceReport.path;
      const report = JSON.parse(await readFile(path.join(workspace, reportPath), "utf8"));
      assert.equal(report.status, "passed");
      assert.equal(presentation.resultCommit.artifacts.length, 6);
      return reportPath;
    },
  });
});

test("real confined Harness persists quantum-information-audit Acceptance and replays readable report after restart", {
  timeout: 120000,
  skip: process.platform === "win32" && !realToqitoBridge ? "The protocol fixture uses a POSIX shebang" : false,
}, async (t) => {
  const bellRequest = {
    matrixReal: [
      [0.5, 0, 0, 0.5],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0.5, 0, 0, 0.5],
    ],
    subsystemDimensions: [2, 2],
    transposeSubsystems: [0],
  };
  await runCoreReplayScenario(t, {
    capabilityId: "quantum-information-audit",
    toolName: QUANTUM_INFORMATION_AUDIT_TOOL,
    serverId: "mcp-quantum-information-audit",
    callId: "qia-replay-call",
    args: bellRequest,
    promptText: "Audit the supplied Bell-state density matrix and save its scientific report.",
    async prepareEnvironment({ root, privateRoot }) {
      if (realToqitoBridge) return {};
      const executable = path.join(privateRoot, "fixture-toqito-python");
      await writeFile(
        executable,
        `#!${process.execPath}
let input = "";
process.stdin.on("data", chunk => { input += chunk; });
process.stdin.on("end", () => {
  const envelope = JSON.parse(input);
  if (envelope.action !== "audit") throw new Error("Unexpected bridge action");
  process.stdout.write(JSON.stringify({
    schemaVersion: "1.0",
    packageVersion: "1.3.1",
    requestDigest: "5cb4cce15ac7bc324fdaf943ac669e6510c8c6614390d106519837cf0793f6ba",
    state: {
      dimension: 4,
      trace: { real: 1, imag: 0 },
      hermiticityResidual: 0,
      hermitianPartMinimumEigenvalue: 0,
      purity: { real: 1, imag: 0 },
      numericalRank: 1,
      toqitoDensity: true,
    },
    partialTranspose: {
      subsystems: [0],
      trace: { real: 1, imag: 0 },
      hermiticityResidual: 0,
      eigenvalues: [-0.5, 0.5, 0.5, 0.5],
      minimumEigenvalue: -0.5,
      negativity: 0.5,
    },
  }));
});
`,
      );
      await chmod(executable, 0o755);
      return preparePythonFixture({ root, sandbox: privateRoot, id: "quantum-information-audit", executable });
    },
    async verifyPersisted({ workspace, presentation }) {
      const reportPath = presentation.details.find((item) => item.label === "可读验收报告")?.value;
      assert.ok(reportPath, "Expected readable report detail");
      assert.match(await readFile(path.join(workspace, reportPath), "utf8"), /中央验收状态：`passed`/);
      assert.equal(presentation.resultCommit.artifacts.length, 2);
      return reportPath;
    },
  });
});
