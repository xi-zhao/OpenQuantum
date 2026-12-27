import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_SERVERS = new Set([
  "qiskit",
  "qiskit_docs",
  "qiskit_ibm_runtime",
  "qiskit_ibm_transpiler",
  "qiskit_gym",
  "quantum_hardware",
  "qpanda_runtime",
]);
const PYTHON_EXECUTABLE = /^(?:python(?:\d+(?:\.\d+)*)?|pypy(?:\d+(?:\.\d+)*)?)(?:\.exe)?$/i;
const STRIPPED_ENV = /^(?:NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_REPL_EXTERNAL_MODULE|LD_.*|DYLD_.*|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PYTHONINSPECT|BASH_ENV|ENV|SHELLOPTS|BASHOPTS|PERL5OPT|RUBYOPT|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS)$/i;

function canonical(target) {
  try { return realpathSync(target); } catch { return path.resolve(target); }
}

// StdioClientTransport owns this small launcher; it owns the upstream process
// group, including Gym training/TensorBoard descendants. Closing the connection
// never leaves a calculation running after its environment lease is released.
const [python, ...args] = process.argv.slice(2);
const expectedLaunch = canonical(fileURLToPath(new URL("./launch.py", import.meta.url)));
if (
  typeof python !== "string"
  || !path.isAbsolute(python)
  || python.includes("\0")
  || !PYTHON_EXECUTABLE.test(path.basename(python))
  || !PYTHON_EXECUTABLE.test(path.basename(canonical(python)))
  || args.length !== 5
  || args[0] !== "-B"
  || typeof args[1] !== "string"
  || canonical(args[1]) !== expectedLaunch
  || !ALLOWED_SERVERS.has(args[2])
) {
  process.stderr.write("Refused unapproved external MCP launch arguments\n");
  process.exit(1);
}

const sanitizedEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !STRIPPED_ENV.test(key)),
);
const child = spawn(python, args, { env: sanitizedEnv, cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
let closing = false;
let exited = false;
let spawnFailed = false;
let cleanupFailed = false;
let cleanupFailure;
let closed = false;
let winCleanupStarted = false;
let escalation;
const cleanupTasks = [];

function closeOwnedPipes() {
  child.stdin.destroy();
  child.stdout.destroy();
  child.stderr.destroy();
}

function runWindowsTaskkill() {
  if (winCleanupStarted || exited || !child.pid) return;
  winCleanupStarted = true;
  cleanupTasks.push(new Promise((resolve) => {
    let settled = false;
    const finish = (failed) => {
      if (settled) return;
      settled = true;
      clearTimeout(taskkillTimeout);
      if (failed) {
        cleanupFailed = true;
        process.exitCode = 1;
        if (!exited) {
          try { child.kill("SIGKILL"); } catch { /* Already exited. */ }
        }
        closeOwnedPipes();
      }
      resolve();
    };
    const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    const taskkillTimeout = setTimeout(() => {
      try { killer.kill("SIGKILL"); } catch { /* Already exited. */ }
      finish(true);
    }, 5000);
    killer.once("error", () => finish(true));
    killer.once("close", (code, signal) => finish(code !== 0 || signal !== null));
  }));
}

function kill(signal) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    runWindowsTaskkill();
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") {
      if (!cleanupFailure || cleanupFailure.code === "EPERM") cleanupFailure = error;
      cleanupFailed = true;
      process.exitCode = 1;
    }
  }
}

function close() {
  if (closing) return;
  closing = true;
  if (closed || spawnFailed || !child.pid) return;
  if (process.platform === "win32") {
    if (exited) {
      if (!winCleanupStarted) {
        cleanupFailed = true;
        process.exitCode = 1;
        closeOwnedPipes();
      }
      return;
    }
    runWindowsTaskkill();
    return;
  }
  kill("SIGTERM");
  if (!exited) {
    escalation = setTimeout(() => {
      escalation = undefined;
      kill("SIGKILL");
    }, 1000);
  }
}

process.stdin.pipe(child.stdin); child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
child.stdin.on("error", () => {});
child.stdin.on("close", () => { if (!closed) process.stdin.resume(); });
process.stdin.on("end", close); process.on("SIGTERM", close); process.on("SIGINT", close);
child.once("error", () => {
  spawnFailed = true;
  process.exitCode = 1;
  clearTimeout(escalation);
  escalation = undefined;
  close();
});
child.once("exit", () => {
  exited = true;
  clearTimeout(escalation);
  escalation = undefined;
  if (process.platform !== "win32") kill("SIGKILL");
});
child.once("close", async (code, signal) => {
  closed = true;
  clearTimeout(escalation);
  escalation = undefined;
  process.stdin.removeListener("end", close);
  process.stdin.destroy();
  process.removeListener("SIGTERM", close);
  process.removeListener("SIGINT", close);
  if (cleanupTasks.length > 0) await Promise.all(cleanupTasks);
  if (process.platform !== "win32" && cleanupFailure?.code === "EPERM" && child.pid) {
    try {
      process.kill(-child.pid, 0);
    } catch (error) {
      if (error.code === "ESRCH") {
        cleanupFailure = undefined;
        cleanupFailed = false;
      }
    }
  }
  if (spawnFailed || cleanupFailed) {
    process.exitCode = 1;
  } else if (closing) {
    process.exitCode = 0;
  } else {
    process.exitCode = code ?? (signal ? 1 : 0);
  }
});
