import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { assertInstalledPythonFiles } from "../../lib/installed-python.mjs";
import { preparedPythonLaunch } from "../../lib/prepared-python.mjs";
import { EnvironmentNotPreparedError, PolicyError } from "./paths.mjs";

const ALLOWED_SETUP_ENV = Object.freeze([
  "HOME",
  "PATH",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE",
  "UV_CACHE_DIR",
  "UV_PYTHON_INSTALL_DIR",
  "UV_CONCURRENT_DOWNLOADS",
  "UV_HTTP_TIMEOUT",
  "UV_HTTP_RETRIES",
  "UV_LINK_MODE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "WINDIR",
]);

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function allowlistedEnv(env) {
  return Object.fromEntries(
    ALLOWED_SETUP_ENV.filter((key) => env[key]).map((key) => [key, env[key]]),
  );
}

function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

async function acquirePrepareLock(lockFile) {
  await fs.mkdir(path.dirname(lockFile), { recursive: true });
  const payload = JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }) + "\n";
  const tempLock = `${lockFile}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tempLock, payload, { encoding: "utf8", mode: 0o600 });
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await fs.link(tempLock, lockFile);
        return async () => {
          await fs.rm(lockFile, { force: true }).catch(() => {});
        };
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const existing = await fs.readFile(lockFile, "utf8").then(JSON.parse).catch(() => null);
        if (existing && isProcessAlive(existing.pid)) {
          throw new Error(`Another prepare process (pid ${existing.pid}) holds ${lockFile}; wait for it to finish and retry.`);
        }
        await fs.rm(lockFile, { force: true }).catch(() => {});
      }
    }
    throw new Error(`Could not acquire prepare lock ${lockFile}`);
  } finally {
    await fs.rm(tempLock, { force: true }).catch(() => {});
  }
}

export function platformKey(platform = process.platform, arch = process.arch) {
  return `${platform}-${arch}`;
}

export function envCacheDir(paths, envSpec, { platform = process.platform, arch = process.arch } = {}) {
  const runtimeTag = envSpec.language === "julia"
    ? `jl${envSpec.juliaVersion || "default"}`
    : `py${envSpec.pythonVersion || "3.12"}`;
  const digestPrefix = String(envSpec.lockSha256).slice(0, 16);
  return path.join(paths.cacheRoot, "envs", envSpec.id, `${platform}-${arch}-${runtimeTag}-${digestPrefix}`);
}

export function pythonExecutableFor(cacheDir, platform = process.platform) {
  return path.join(cacheDir, platform === "win32" ? "Scripts/python.exe" : "bin/python");
}

export async function inspectEnvironment(paths, envSpec, { env = process.env, platform = process.platform, arch = process.arch } = {}) {
  if (!envSpec) {
    return { state: "not_required", cacheDir: null, interpreter: null, lockSha256: null };
  }
  const currentPlatform = platformKey(platform, arch);
  if (Array.isArray(envSpec.platforms) && envSpec.platforms.length && !envSpec.platforms.includes(currentPlatform)) {
    return {
      state: "unsupported_platform",
      cacheDir: null,
      interpreter: null,
      lockSha256: envSpec.lockSha256,
      reason: `SDK "${envSpec.id}" supports [${envSpec.platforms.join(", ")}], not ${currentPlatform}.`,
    };
  }
  const cacheDir = envCacheDir(paths, envSpec, { platform, arch });
  if (envSpec.language === "julia") {
    return {
      state: "requires_julia_check",
      cacheDir,
      interpreter: env.OPENQUANTUM_JULIA || "julia",
      lockSha256: envSpec.lockSha256,
    };
  }
  const markerPath = path.join(cacheDir, "openquantum-lock.sha256");
  const actualMarker = await fs.readFile(markerPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (actualMarker === null) {
    return { state: "not_prepared", cacheDir, interpreter: null, lockSha256: envSpec.lockSha256 };
  }
  const trimmed = actualMarker.trim();
  if (trimmed !== envSpec.lockSha256) {
    return { state: "stale", cacheDir, interpreter: null, lockSha256: envSpec.lockSha256, actualSha256: trimmed };
  }
  const interpreter = pythonExecutableFor(cacheDir, platform);
  try {
    await fs.access(interpreter, platform === "win32" ? constants.F_OK : constants.X_OK);
  } catch (error) {
    if (["ENOENT", "EACCES"].includes(error.code)) {
      return { state: "not_prepared", cacheDir, interpreter: null, lockSha256: envSpec.lockSha256 };
    }
    throw error;
  }
  return { state: "prepared", cacheDir, interpreter, lockSha256: envSpec.lockSha256 };
}

export async function prepareEnvironment(
  paths,
  envSpec,
  {
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    spawn = spawnSync,
    verifyPython = assertInstalledPythonFiles,
  } = {},
) {
  if (!envSpec) {
    return {
      schemaVersion: 1,
      id: null,
      status: "not_required",
      cacheDir: null,
      interpreter: null,
      lockSha256: null,
      durationMs: 0,
    };
  }
  const started = Date.now();
  const initial = await inspectEnvironment(paths, envSpec, { env, platform, arch });
  if (initial.state === "unsupported_platform") {
    throw new PolicyError(initial.reason, "UNSUPPORTED_PLATFORM");
  }
  if (initial.state === "prepared") {
    return {
      schemaVersion: 1,
      id: envSpec.id,
      status: "already_prepared",
      cacheDir: initial.cacheDir,
      interpreter: initial.interpreter,
      lockSha256: envSpec.lockSha256,
      durationMs: Date.now() - started,
    };
  }
  const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
  const lockPath = path.join(projectDir, envSpec.lockFile);
  const lockBytesBefore = await fs.readFile(lockPath);
  const actualLockSha = sha256Buffer(lockBytesBefore);
  if (actualLockSha !== envSpec.lockSha256) {
    throw new Error(`Bundled lock digest mismatch for ${envSpec.id}: expected ${envSpec.lockSha256}, got ${actualLockSha}`);
  }
  const baseEnv = allowlistedEnv(env);

  if (envSpec.language === "julia") {
    const juliaCommand = env.OPENQUANTUM_JULIA || "julia";
    const juliaVersion = envSpec.juliaVersion || "1.12.7";
    if (!/^\d+\.\d+\.\d+$/.test(juliaVersion)) {
      throw new Error(`Invalid Julia version specification for ${envSpec.id}: ${juliaVersion}`);
    }
    const modules = envSpec.modules ?? [];
    const juliaProgram = `using Pkg; VERSION == v"${juliaVersion}" || error("Use Julia ${juliaVersion} for this lock"); Pkg.instantiate(;allow_autoprecomp=false); Pkg.precompile(${JSON.stringify(modules)}); ${modules.map((name) => `Base.require(Main, Symbol(${JSON.stringify(name)}))`).join("; ")}`;
    const run = await spawn(juliaCommand, ["--startup-file=no", `--project=${projectDir}`, "-e", juliaProgram], {
      cwd: projectDir,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 1_800_000,
      env: {
        ...baseEnv,
        JULIA_NUM_PRECOMPILE_TASKS: "2",
        JULIA_PKG_PRECOMPILE_AUTO: "0",
        ...(env.OPENQUANTUM_JULIA_DEPOT_PATH ? { JULIA_DEPOT_PATH: env.OPENQUANTUM_JULIA_DEPOT_PATH } : {}),
      },
    });
    if (run.error || run.status !== 0) {
      throw new Error(`Julia prepare failed for ${envSpec.id}: ${run.error?.message || run.stderr || `exit ${run.status}`}`);
    }
    return {
      schemaVersion: 1,
      id: envSpec.id,
      status: "prepared",
      cacheDir: initial.cacheDir,
      interpreter: juliaCommand,
      lockSha256: envSpec.lockSha256,
      durationMs: Date.now() - started,
    };
  }

  // Build directly in finalDir under an exclusive lock so uv bakes permanent
  // finalDir shebangs into venv console scripts (bin/stim, bin/activate, etc.).
  const finalDir = initial.cacheDir;
  const releaseLock = await acquirePrepareLock(`${finalDir}.lock`);
  try {
    const afterLock = await inspectEnvironment(paths, envSpec, { env, platform, arch });
    if (afterLock.state === "prepared") {
      return {
        schemaVersion: 1,
        id: envSpec.id,
        status: "already_prepared",
        cacheDir: afterLock.cacheDir,
        interpreter: afterLock.interpreter,
        lockSha256: envSpec.lockSha256,
        durationMs: Date.now() - started,
      };
    }
    const markerPath = path.join(finalDir, "openquantum-lock.sha256");
    await fs.rm(markerPath, { force: true });
    await fs.rm(finalDir, { recursive: true, force: true });

    const uvArgs = [
      "sync",
      "--frozen",
      "--no-dev",
      "--project",
      projectDir,
      "--python",
      envSpec.pythonVersion || "3.12",
    ];
    const run = await spawn("uv", uvArgs, {
      cwd: projectDir,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 1_800_000,
      env: {
        ...baseEnv,
        UV_PROJECT_ENVIRONMENT: finalDir,
        CARGO_HOME: env.OPENQUANTUM_CARGO_HOME || path.join(paths.cacheRoot, "cargo-cache"),
      },
    });
    if (run.error || run.status !== 0) {
      await fs.rm(finalDir, { recursive: true, force: true }).catch(() => {});
      throw new Error(`uv sync failed for ${envSpec.id}: ${run.error?.message || run.stderr || run.stdout || `exit ${run.status}`}`);
    }
    const lockBytesAfter = await fs.readFile(lockPath);
    if (sha256Buffer(lockBytesAfter) !== envSpec.lockSha256) {
      await fs.rm(finalDir, { recursive: true, force: true }).catch(() => {});
      throw new Error(`Lock file changed during prepare for ${envSpec.id}`);
    }
    const finalPython = pythonExecutableFor(finalDir, platform);
    await fs.access(finalPython, platform === "win32" ? constants.F_OK : constants.X_OK);
    const checkerScript = path.join(paths.assetsRoot, "python", "check_python_install.py");
    await verifyPython(finalPython, { cwd: projectDir, env: baseEnv, checkerScript });

    const pendingMarker = `${markerPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(pendingMarker, `${envSpec.lockSha256}\n`, "utf8");
    await fs.rename(pendingMarker, markerPath);

    const ready = await inspectEnvironment(paths, envSpec, { env, platform, arch });
    if (ready.state !== "prepared") {
      throw new Error(`Prepared environment verification failed for ${envSpec.id}: state=${ready.state}`);
    }
    return {
      schemaVersion: 1,
      id: envSpec.id,
      status: "prepared",
      cacheDir: ready.cacheDir,
      interpreter: ready.interpreter,
      lockSha256: envSpec.lockSha256,
      durationMs: Date.now() - started,
    };
  } finally {
    await releaseLock();
  }
}

export async function resolvePythonLaunch(
  paths,
  envSpec,
  scriptKey,
  { env = process.env, platform = process.platform, arch = process.arch } = {},
) {
  const status = await inspectEnvironment(paths, envSpec, { env, platform, arch });
  if (status.state === "unsupported_platform") {
    throw new PolicyError(status.reason, "UNSUPPORTED_PLATFORM");
  }
  if (status.state !== "prepared") {
    throw new EnvironmentNotPreparedError(envSpec.id, status.state);
  }
  const relativeScript = envSpec.scripts?.[scriptKey];
  if (!relativeScript) {
    throw new Error(`Environment "${envSpec.id}" does not declare script "${scriptKey}"`);
  }
  const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
  const lockPath = path.join(projectDir, envSpec.lockFile);
  const scriptPath = path.join(projectDir, relativeScript);
  return preparedPythonLaunch({
    id: envSpec.id,
    environmentDir: status.cacheDir,
    lockPath,
    dependencyLockSha256: envSpec.lockSha256,
    args: [scriptPath],
    instruction: `run "oq prepare ${envSpec.id}"`,
  });
}
