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
let closing = false, escalation;
function kill(signal) {
  if (!child.pid) return;
  if (process.platform === "win32") spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => child.kill());
  else try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== "ESRCH") process.exitCode = 1; }
}
function close() {
  if (closing) return;
  closing = true; kill("SIGTERM");
  escalation = setTimeout(() => kill("SIGKILL"), 1000);
}
process.stdin.pipe(child.stdin); child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
child.stdin.on("error", () => {});
process.stdin.on("end", close); process.on("SIGTERM", close); process.on("SIGINT", close);
child.once("error", () => { process.exitCode = 1; close(); });
child.once("exit", () => { kill("SIGKILL"); clearTimeout(escalation); });
child.once("close", code => { process.stdin.destroy(); process.exitCode = closing ? 0 : code || 0; });
