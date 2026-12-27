import { isMainModule } from "../../../src/lib/cli-entrypoint.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { externalMcp, externalProject } from "./catalog.mjs";
import { pythonEnvironmentRoot } from "../../../src/lib/prepared-python.mjs";
import { runSetupCommand } from "../../../src/lib/setup-process.mjs";
import { atomicWrite, digest } from "../../../src/settings/codex/storage.mjs";

const ALLOWED_SETUP_ENV = [
  "PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR",
  "SSL_CERT_FILE", "SSL_CERT_DIR", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "UV_CACHE_DIR", "UV_PYTHON_INSTALL_DIR", "UV_LINK_MODE",
];

function safeSetupEnv(source = process.env) {
  return Object.fromEntries(ALLOWED_SETUP_ENV.filter(key => source[key]).map(key => [key, source[key]]));
}

export function externalPaths(root, id, environment = process.env) {
  const entry = externalMcp(id), project = externalProject(root, id);
  const directory = pythonEnvironmentRoot(root, entry.environmentId, environment);
  return { entry, project, directory, python: path.join(directory, process.platform === "win32" ? "Scripts/python.exe" : "bin/python"), marker: path.join(directory, "openquantum-lock.sha256") };
}
export async function setupExternal(root, id, { environment = process.env, signal, onOutput } = {}) {
  const paths = externalPaths(root, id, environment);
  const lock = await fs.readFile(path.join(paths.project, "uv.lock"));
  const baseEnv = safeSetupEnv(environment);
  await runSetupCommand("uv", ["sync", "--frozen", "--no-dev", "--python", "3.12", "--project", paths.project], {
    cwd: root,
    env: { ...baseEnv, UV_NO_CONFIG: "1", UV_PROJECT_ENVIRONMENT: paths.directory, UV_INDEX_URL: "https://pypi.org/simple" },
    signal, onOutput, capture: true,
  });
  if (paths.entry.id === "quantum_hardware") {
    await runSetupCommand(paths.python, ["-I", "-B", path.join(root, "runtime/chatgpt/external/fetch-source.py"), path.join(paths.project, "source.json"), path.join(paths.directory, "source")], {
      cwd: root, env: { ...baseEnv, PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1" }, signal, onOutput, capture: true,
    });
  }
  await atomicWrite(paths.marker, digest(lock) + "\n");
}
if (isMainModule(import.meta.url)) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  await setupExternal(root, process.argv[2]);
}
