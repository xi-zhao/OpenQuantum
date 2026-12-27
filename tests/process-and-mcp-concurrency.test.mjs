import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { runSetupCommand } from "../src/lib/setup-process.mjs";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const externalProcessMjs = path.join(root, "runtime/chatgpt/external/process.mjs");
const externalLaunchPy = path.join(root, "runtime/chatgpt/external/launch.py");
const qdmiServerMjs = path.join(root, ".agents/skills/qdmi-device/mcp/server.mjs");
const setupProcessUrl = pathToFileURL(path.join(root, "src/lib/setup-process.mjs")).href;

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

function forceKill(pid) {
  if (!pid) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch { /* Already exited. */ }
}

async function waitFor(read, message, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await read();
      if (value) return value;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await delay(20);
  }
  assert.fail(message);
}

async function createFakePython(directory, body) {
  const file = path.join(directory, "python3");
  await writeFile(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
  await chmod(file, 0o755);
  return file;
}

async function createFakeTaskkill(binDir, logFile, { delayMs = 0, exitCode = 0, killPid = false, doneFile = null } = {}) {
  await mkdir(binDir, { recursive: true });
  const script = path.join(binDir, "taskkill");
  const code = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(args) + "\\n");
const pidIndex = args.indexOf("/PID");
const pid = pidIndex >= 0 ? Number(args[pidIndex + 1]) : 0;
if (${JSON.stringify(killPid)} && pid > 0) {
  try { process.kill(pid, "SIGKILL"); } catch {}
}
const finish = () => {
  if (${JSON.stringify(doneFile)}) fs.writeFileSync(${JSON.stringify(doneFile)}, "done");
  process.exit(${Number(exitCode)});
};
if (${Number(delayMs)} > 0) setTimeout(finish, ${Number(delayMs)});
else finish();
`;
  await writeFile(script, code, { mode: 0o755 });
  await chmod(script, 0o755);
  return script;
}

function validQdmiWorkerSource({ pidsLog, activePidFile, holdMs = 0, spawnDescendant = false }) {
  return `#!${process.execPath}
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const pidsLog = ${JSON.stringify(pidsLog)};
const activePidFile = ${JSON.stringify(activePidFile)};
if (pidsLog) fs.appendFileSync(pidsLog, String(process.pid) + "\\n");
let descendantPid = null;
if (${JSON.stringify(spawnDescendant)}) {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"] });
  descendantPid = child.pid;
}
if (activePidFile) fs.writeFileSync(activePidFile, JSON.stringify({ worker: process.pid, descendant: descendantPid }));
let text = "";
process.stdin.on("data", chunk => { text += chunk; });
process.stdin.on("end", () => {
  const request = JSON.parse(text);
  const respond = () => {
    const out = {
      schemaVersion: "1.0",
      source: request.source,
      input: request.input,
      inputSha256: request.inputSha256,
      dependencyLockSha256: request.dependencyLockSha256,
      result: {
        driverKind: "example",
        driverSha256: "0".repeat(64),
        configurationSha256: "0".repeat(64),
        interfaceVersion: "1.3.3",
        queriedAt: new Date().toISOString(),
        hardwareVerified: false,
        devices: [],
        jobsSubmitted: 0,
      },
      scientificValidation: "not_evaluated",
      limitations: ["Concurrency regression fixture only"],
    };
    process.stdout.write(JSON.stringify(out));
  };
  if (${Number(holdMs)} < 0) {
    setInterval(() => {}, 1000);
    return;
  }
  if (${Number(holdMs)} > 0) setTimeout(respond, ${Number(holdMs)});
  else respond();
});
`;
}

// ---------------------------------------------------------------------------
// C03-1: runtime/chatgpt/external/process.mjs
// ---------------------------------------------------------------------------

test("[C03-1] external/process.mjs exits non-zero promptly on spawn ENOENT without 1s timer hang", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "oq-c03-1-enoent-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const missingPython = path.join(dir, "missing", "python3");

  for (const closeStdinEarly of [false, true]) {
    await t.test(closeStdinEarly ? "with immediate stdin end" : "with open stdin", async () => {
      const startedAt = Date.now();
      const child = spawn(
        process.execPath,
        [externalProcessMjs, missingPython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
        { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
      );
      if (closeStdinEarly) child.stdin.end();
      const [code, signal] = await once(child, "close");
      const elapsed = Date.now() - startedAt;
      assert.equal(signal, null);
      assert.equal(code, 1, "spawn ENOENT must preserve exit code 1");
      assert.ok(elapsed < 800, `expected prompt exit without 1s escalation timer hang, took ${elapsed}ms`);
    });
  }
});

test("[C03-1] external/process.mjs preserves non-ESRCH POSIX kill errors instead of overwriting exitCode to 0", { skip: process.platform === "win32" }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "oq-c03-1-killerr-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const fakePython = await createFakePython(dir, `
    process.stdout.write("ready\\n");
    process.stdin.resume();
    process.stdin.on("end", () => process.exit(0));
    if (process.env.EXIT_IMMEDIATELY === "1") process.exit(0);
  `);
  const preload = path.join(dir, "mock-kill-eacces.mjs");
  await writeFile(preload, `
    const realKill = process.kill.bind(process);
    process.kill = (pid, sig) => {
      if (typeof pid === "number" && pid < 0) {
        const err = new Error("mocked EACCES on group kill");
        err.code = "EACCES";
        throw err;
      }
      return realKill(pid, sig);
    };
  `);

  await t.test("kill error during normal exit is preserved as exit code 1", async () => {
    const child = spawn(
      process.execPath,
      ["--import", preload, externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, env: { ...process.env, EXIT_IMMEDIATELY: "1" }, stdio: ["pipe", "pipe", "pipe"] },
    );
    const [code] = await once(child, "close");
    assert.equal(code, 1);
  });

  await t.test("kill error during stdin-end close is preserved as exit code 1", async () => {
    const child = spawn(
      process.execPath,
      ["--import", preload, externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
    );
    await once(child.stdout, "data");
    child.stdin.end();
    const [code] = await once(child, "close");
    assert.equal(code, 1);
  });
});

// ---------------------------------------------------------------------------
// C03-2: runtime/chatgpt/external/process.mjs & src/lib/setup-process.mjs
// ---------------------------------------------------------------------------

test("[C03-2] external/process.mjs cleanly reaps POSIX descendants on exit and on stdin-end escalation", { skip: process.platform === "win32", timeout: 10000 }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "oq-c03-2-ext-posix-"));
  const trackedPids = new Set();
  t.after(async () => {
    for (const pid of trackedPids) forceKill(pid);
    await rm(dir, { recursive: true, force: true });
  });

  await t.test("reaps inherited-pipe descendant when direct child exits", async () => {
    const pidFile = path.join(dir, "exit-pids.json");
    const fakePython = await createFakePython(dir, `
      const { spawn } = require("node:child_process");
      const fs = require("node:fs");
      const desc = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"] });
      fs.writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ parent: process.pid, desc: desc.pid }));
      process.exit(0);
    `);
    const launcher = spawn(
      process.execPath,
      [externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
    );
    const closed = once(launcher, "close");
    const pids = await waitFor(async () => JSON.parse(await readFile(pidFile, "utf8")), "pid file not written");
    trackedPids.add(pids.parent);
    trackedPids.add(pids.desc);
    const [code] = await closed;
    assert.equal(code, 0);
    await waitFor(() => !isRunning(pids.desc), "descendant survived POSIX exit cleanup");
  });

  await t.test("escalates SIGTERM to SIGKILL on stdin end for stubborn descendant", async () => {
    const pidFile = path.join(dir, "esc-pids.json");
    const fakePython = await createFakePython(dir, `
      const { spawn } = require("node:child_process");
      const fs = require("node:fs");
      process.on("SIGTERM", () => {});
      const desc = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"] });
      fs.writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ parent: process.pid, desc: desc.pid }));
      setInterval(() => {}, 1000);
    `);
    const launcher = spawn(
      process.execPath,
      [externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
    );
    const closed = once(launcher, "close");
    const pids = await waitFor(async () => JSON.parse(await readFile(pidFile, "utf8")), "pid file not written");
    trackedPids.add(pids.parent);
    trackedPids.add(pids.desc);
    launcher.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0);
    await waitFor(() => !isRunning(pids.parent) && !isRunning(pids.desc), "stubborn process tree survived escalation");
  });
});

test("[C03-2] external/process.mjs enforces Windows taskkill guard, await-on-close, and failure propagation", { skip: process.platform === "win32", timeout: 10000 }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "oq-c03-2-ext-win-"));
  const trackedPids = new Set();
  t.after(async () => {
    for (const pid of trackedPids) forceKill(pid);
    await rm(dir, { recursive: true, force: true });
  });

  const winPreload = path.join(dir, "force-win32.mjs");
  await writeFile(winPreload, `Object.defineProperty(process, "platform", { value: "win32" });\n`);

  await t.test("never invokes taskkill on normal Windows child exit", async () => {
    const binDir = path.join(dir, "bin-normal");
    const logFile = path.join(dir, "taskkill-normal.log");
    await createFakeTaskkill(binDir, logFile, { exitCode: 0 });
    const fakePython = await createFakePython(dir, `process.exit(0);`);
    const launcher = spawn(
      process.execPath,
      ["--import", winPreload, externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }, stdio: ["pipe", "pipe", "pipe"] },
    );
    const [code] = await once(launcher, "close");
    assert.equal(code, 0);
    await assert.rejects(readFile(logFile, "utf8"), { code: "ENOENT" });
  });

  await t.test("never taskkills an exited PID when stdin closes with inherited-pipe descendant; exits 1", async () => {
    const binDir = path.join(dir, "bin-exited");
    const logFile = path.join(dir, "taskkill-exited.log");
    const pidFile = path.join(dir, "win-exited-pids.json");
    await createFakeTaskkill(binDir, logFile, { exitCode: 0 });
    const fakePython = await createFakePython(dir, `
      const { spawn } = require("node:child_process");
      const fs = require("node:fs");
      const desc = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"] });
      fs.writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ parent: process.pid, desc: desc.pid }));
      process.exit(0);
    `);
    const launcher = spawn(
      process.execPath,
      ["--import", winPreload, externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }, stdio: ["pipe", "pipe", "pipe"] },
    );
    const closed = once(launcher, "close");
    const pids = await waitFor(async () => JSON.parse(await readFile(pidFile, "utf8")), "pid file not written");
    trackedPids.add(pids.parent);
    trackedPids.add(pids.desc);
    await waitFor(() => !isRunning(pids.parent), "direct child did not exit");
    assert.ok(isRunning(pids.desc));
    launcher.stdin.end();
    const [code] = await closed;
    assert.equal(code, 1, "unconfirmable post-exit Windows cleanup must exit 1");
    await assert.rejects(readFile(logFile, "utf8"), { code: "ENOENT" });
  });

  await t.test("awaits in-flight Windows taskkill before exiting on close", async () => {
    const binDir = path.join(dir, "bin-await");
    const logFile = path.join(dir, "taskkill-await.log");
    const doneFile = path.join(dir, "taskkill-await.done");
    const pidFile = path.join(dir, "win-await-pid.txt");
    await createFakeTaskkill(binDir, logFile, { delayMs: 250, exitCode: 0, killPid: true, doneFile });
    const fakePython = await createFakePython(dir, `
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      setInterval(() => {}, 1000);
    `);
    const launcher = spawn(
      process.execPath,
      ["--import", winPreload, externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }, stdio: ["pipe", "pipe", "pipe"] },
    );
    const closed = once(launcher, "close");
    const pid = Number(await waitFor(() => readFile(pidFile, "utf8"), "child did not start"));
    trackedPids.add(pid);
    launcher.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0);
    assert.equal(await readFile(doneFile, "utf8"), "done", "launcher must not exit before taskkill finishes");
  });

  await t.test("propagates non-zero Windows taskkill exit as exit code 1", async () => {
    const binDir = path.join(dir, "bin-fail");
    const logFile = path.join(dir, "taskkill-fail.log");
    const pidFile = path.join(dir, "win-fail-pid.txt");
    await createFakeTaskkill(binDir, logFile, { delayMs: 50, exitCode: 128, killPid: false });
    const fakePython = await createFakePython(dir, `
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      setInterval(() => {}, 1000);
    `);
    const launcher = spawn(
      process.execPath,
      ["--import", winPreload, externalProcessMjs, fakePython, "-B", externalLaunchPy, "qiskit", "qiskit_mcp_server.server", dir],
      { cwd: dir, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }, stdio: ["pipe", "pipe", "pipe"] },
    );
    const closed = once(launcher, "close");
    const pid = Number(await waitFor(() => readFile(pidFile, "utf8"), "child did not start"));
    trackedPids.add(pid);
    launcher.stdin.end();
    const [code] = await closed;
    assert.equal(code, 1, "failed taskkill must set exitCode 1");
    await waitFor(() => !isRunning(pid), "fallback child.kill did not terminate child");
  });
});

test("[C03-2] setup-process.mjs enforces Windows taskkill guard, await-on-close, and AggregateError propagation", { skip: process.platform === "win32", timeout: 10000 }, async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "oq-c03-2-setup-win-"));
  const trackedPids = new Set();
  t.after(async () => {
    for (const pid of trackedPids) forceKill(pid);
    await rm(dir, { recursive: true, force: true });
  });

  await t.test("refuses taskkill after root exits with inherited pipe and rejects with AggregateError", async () => {
    const pidFile = path.join(dir, "setup-exited-pids.json");
    const childCode = `
      const { spawn } = require("node:child_process");
      const fs = require("node:fs");
      const desc = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"] });
      fs.writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ parent: process.pid, desc: desc.pid }));
      process.exit(0);
    `;
    const controller = new AbortController();
    const pending = runSetupCommand(
      process.execPath,
      ["-e", childCode],
      { cwd: dir, capture: true, signal: controller.signal, timeoutMs: 5000 },
      { platform: "win32" },
    );
    const rejected = assert.rejects(pending, (error) => {
      assert.ok(error instanceof AggregateError);
      assert.match(error.message, /descendant termination could not be confirmed/);
      assert.match(error.errors[0].message, /cancelled/);
      return true;
    });
    const pids = await waitFor(async () => JSON.parse(await readFile(pidFile, "utf8")), "setup child did not start");
    trackedPids.add(pids.parent);
    trackedPids.add(pids.desc);
    await waitFor(() => !isRunning(pids.parent), "direct setup child did not exit");
    assert.ok(isRunning(pids.desc));
    controller.abort();
    await rejected;
  });

  await t.test("awaits in-flight Windows taskkill before settling on abort", async () => {
    const binDir = path.join(dir, "setup-bin-await");
    const logFile = path.join(dir, "setup-taskkill-await.log");
    const doneFile = path.join(dir, "setup-taskkill-await.done");
    const pidFile = path.join(dir, "setup-await-pid.txt");
    await createFakeTaskkill(binDir, logFile, { delayMs: 250, exitCode: 0, killPid: true, doneFile });
    const runner = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
        import assert from "node:assert/strict";
        import { readFile } from "node:fs/promises";
        import { setTimeout as delay } from "node:timers/promises";
        import { runSetupCommand } from ${JSON.stringify(setupProcessUrl)};
        const controller = new AbortController();
        const pending = runSetupCommand(
          process.execPath,
          ["-e", ${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`)}],
          { cwd: ${JSON.stringify(dir)}, capture: true, signal: controller.signal, timeoutMs: 5000 },
          { platform: "win32" },
        );
        while (true) {
          try { if (await readFile(${JSON.stringify(pidFile)}, "utf8")) break; } catch {}
          await delay(20);
        }
        controller.abort();
        await assert.rejects(pending, /SDK setup cancelled/);
        assert.equal(await readFile(${JSON.stringify(doneFile)}, "utf8"), "done");
        `,
      ],
      { cwd: dir, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    runner.stderr.on("data", chunk => { stderr += chunk; });
    const [code] = await once(runner, "close");
    assert.equal(code, 0, stderr);
  });

  await t.test("propagates Windows taskkill failure via AggregateError and falls back to child.kill", async () => {
    const binDir = path.join(dir, "setup-bin-fail");
    const logFile = path.join(dir, "setup-taskkill-fail.log");
    const pidFile = path.join(dir, "setup-fail-pid.txt");
    await createFakeTaskkill(binDir, logFile, { delayMs: 50, exitCode: 1, killPid: false });
    const runner = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
        import assert from "node:assert/strict";
        import { readFile } from "node:fs/promises";
        import { setTimeout as delay } from "node:timers/promises";
        import { runSetupCommand } from ${JSON.stringify(setupProcessUrl)};
        const controller = new AbortController();
        const pending = runSetupCommand(
          process.execPath,
          ["-e", ${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`)}],
          { cwd: ${JSON.stringify(dir)}, capture: true, signal: controller.signal, timeoutMs: 5000 },
          { platform: "win32" },
        );
        let pid;
        while (!pid) {
          try { pid = Number(await readFile(${JSON.stringify(pidFile)}, "utf8")); } catch {}
          await delay(20);
        }
        controller.abort();
        await assert.rejects(pending, error => {
          assert.ok(error instanceof AggregateError);
          assert.match(error.message, /SDK setup cleanup failed/);
          assert.match(error.message, /Failed to stop the SDK setup process tree/);
          assert.match(error.errors[0].message, /SDK setup cancelled/);
          return true;
        });
        const deadline = Date.now() + 2000;
        while (Date.now() < deadline) {
          try { process.kill(pid, 0); await delay(20); } catch (e) { if (e.code === "ESRCH") break; throw e; }
        }
        assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
        `,
      ],
      { cwd: dir, env: { ...process.env, PATH: `${binDir}:${process.env.PATH}` }, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    runner.stderr.on("data", chunk => { stderr += chunk; });
    const [code] = await once(runner, "close");
    assert.equal(code, 0, stderr);
  });
});

// ---------------------------------------------------------------------------
// C04-1 & C04-2: .agents/skills/qdmi-device/mcp/server.mjs
// ---------------------------------------------------------------------------

function createJsonRpcReader(stream) {
  let buffer = "";
  const queue = [];
  const waiters = [];
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (waiters.length > 0) waiters.shift()(msg);
      else queue.push(msg);
    }
  });
  return async (timeoutMs = 5000) => {
    if (queue.length > 0) return queue.shift();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(onMsg);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error("Timed out waiting for JSON-RPC response"));
      }, timeoutMs);
      const onMsg = (msg) => {
        clearTimeout(timer);
        resolve(msg);
      };
      waiters.push(onMsg);
    });
  };
}

function sendRpc(stream, msg) {
  stream.write(`${JSON.stringify(msg)}\n`);
}

test("[C04-1] qdmi-device/mcp/server.mjs rejects concurrent calls strictly at 1 slot before await access()", { skip: process.platform === "win32", timeout: 10000 }, async (t) => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), "oq-c04-1-qdmi-"));
  const pidsLog = path.join(sandbox, "spawned-pids.log");
  const driverConfig = path.join(sandbox, "driver.json");
  const pythonDir = path.join(sandbox, "python-envs/qdmi-device/bin");
  const pythonExe = path.join(pythonDir, "python");
  await mkdir(pythonDir, { recursive: true });
  await writeFile(pythonExe, validQdmiWorkerSource({ pidsLog, activePidFile: null, holdMs: 350 }), { mode: 0o755 });
  await chmod(pythonExe, 0o755);

  const server = spawn(process.execPath, [qdmiServerMjs], {
    cwd: root,
    env: {
      ...process.env,
      OPENQUANTUM_PYTHON_ENV_ROOT: path.join(sandbox, "python-envs"),
      OPENQUANTUM_QDMI_CONFIG: driverConfig,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(async () => {
    if (!server.killed) server.kill("SIGKILL");
    await rm(sandbox, { recursive: true, force: true });
  });

  const nextMsg = createJsonRpcReader(server.stdout);
  sendRpc(server.stdin, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
  });
  const initResp = await nextMsg();
  assert.equal(initResp.id, 1);
  sendRpc(server.stdin, { jsonrpc: "2.0", method: "notifications/initialized" });

  // 1) Failed access() (missing driverConfig) must still release the pre-reserved slot.
  sendRpc(server.stdin, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "inspect_qdmi_devices", arguments: {} } });
  const missingResp = await nextMsg();
  assert.equal(missingResp.id, 2);
  assert.equal(missingResp.result.isError, true);
  assert.match(missingResp.result.content[0].text, /not configured/);

  // 2) Write driverConfig, then fire two concurrent tools/call requests back-to-back in a single write.
  await writeFile(driverConfig, "{}");
  server.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "inspect_qdmi_devices", arguments: {} } })}\n` +
    `${JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "inspect_qdmi_devices", arguments: {} } })}\n`,
  );
  const first = await nextMsg();
  const second = await nextMsg();
  const byId = new Map([[first.id, first.result], [second.id, second.result]]);

  // Request 4 must be rejected synchronously as busy before Request 3 finishes fs.access()!
  assert.equal(byId.get(4).isError, true);
  assert.match(byId.get(4).content[0].text, /QDMI query is busy/);
  assert.notEqual(byId.get(3).isError, true);

  const spawnedPids = (await readFile(pidsLog, "utf8")).trim().split("\n").filter(Boolean);
  assert.equal(spawnedPids.length, 1, `expected strictly 1 worker spawn, got ${spawnedPids.length}`);

  // 3) After completion, the slot is released so a subsequent sequential call succeeds.
  sendRpc(server.stdin, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "inspect_qdmi_devices", arguments: {} } });
  const third = await nextMsg();
  assert.equal(third.id, 5);
  assert.notEqual(third.result.isError, true);

  server.stdin.end();
  await once(server, "close");
});

test("[C04-2] qdmi-device/mcp/server.mjs aborts active worker and descendant immediately on stdin EOF", { skip: process.platform === "win32", timeout: 10000 }, async (t) => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), "oq-c04-2-qdmi-eof-"));
  const activePidFile = path.join(sandbox, "active-pids.json");
  const driverConfig = path.join(sandbox, "driver.json");
  const pythonDir = path.join(sandbox, "python-envs/qdmi-device/bin");
  const pythonExe = path.join(pythonDir, "python");
  await mkdir(pythonDir, { recursive: true });
  await writeFile(driverConfig, "{}");
  await writeFile(pythonExe, validQdmiWorkerSource({ pidsLog: null, activePidFile, holdMs: -1, spawnDescendant: true }), { mode: 0o755 });
  await chmod(pythonExe, 0o755);

  const trackedPids = new Set();
  const server = spawn(process.execPath, [qdmiServerMjs], {
    cwd: root,
    env: {
      ...process.env,
      OPENQUANTUM_PYTHON_ENV_ROOT: path.join(sandbox, "python-envs"),
      OPENQUANTUM_QDMI_CONFIG: driverConfig,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(async () => {
    for (const pid of trackedPids) forceKill(pid);
    if (!server.killed) server.kill("SIGKILL");
    await rm(sandbox, { recursive: true, force: true });
  });

  const nextMsg = createJsonRpcReader(server.stdout);
  sendRpc(server.stdin, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
  });
  await nextMsg();
  sendRpc(server.stdin, { jsonrpc: "2.0", method: "notifications/initialized" });
  sendRpc(server.stdin, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "inspect_qdmi_devices", arguments: {} } });

  const pids = await waitFor(async () => JSON.parse(await readFile(activePidFile, "utf8")), "QDMI worker did not start");
  trackedPids.add(pids.worker);
  trackedPids.add(pids.descendant);
  assert.ok(isRunning(pids.worker));
  assert.ok(isRunning(pids.descendant));

  const closedAt = Date.now();
  server.stdin.end();
  await waitFor(() => !isRunning(pids.worker) && !isRunning(pids.descendant), "QDMI worker or descendant survived stdin EOF", 3000);
  const elapsed = Date.now() - closedAt;
  assert.ok(elapsed < 2000, `expected immediate worker abort on stdin EOF, took ${elapsed}ms`);
});
