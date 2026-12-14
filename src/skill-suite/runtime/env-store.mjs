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
  "UV_OFFLINE",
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

// Ownership-verified cross-platform directory mutex (works on APFS, ext4, NTFS, exFAT, FAT32).
// Competing stale-lock recovery is serialized via atomic fs.rename into a unique graveyard dir.
export async function acquirePrepareLock(lockDir, { fsOps = fs, isAlive = isProcessAlive, staleGraceMs = 5000 } = {}) {
  await fsOps.mkdir(path.dirname(lockDir), { recursive: true });
  const token = `${process.pid}-${randomBytes(8).toString("hex")}`;
  const ownerFile = path.join(lockDir, "owner.json");
  const payload = JSON.stringify({ token, pid: process.pid, createdAt: new Date().toISOString() }) + "\n";

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await fsOps.mkdir(lockDir);
      await fsOps.writeFile(ownerFile, payload, { encoding: "utf8", mode: 0o600 });
      return async () => {
        const current = await fsOps.readFile(ownerFile, "utf8").then(JSON.parse).catch(() => null);
        if (current?.token === token) {
          await fsOps.rm(lockDir, { recursive: true, force: true }).catch(() => {});
        }
      };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const existing = await fsOps.readFile(ownerFile, "utf8").then(JSON.parse).catch(() => null);
      if (existing && isAlive(existing.pid)) {
        throw new Error(`Another prepare process (pid ${existing.pid}) holds ${lockDir}; wait for it to finish and retry.`);
      }
      if (!existing) {
        const stat = await fsOps.stat(lockDir).catch(() => null);
        if (stat && (Date.now() - stat.mtimeMs) < staleGraceMs) {
          throw new Error(`Another prepare process is initializing ${lockDir}; wait a moment and retry.`);
        }
      }
      // Atomically claim the stale lock directory via rename so at most ONE process recovers it.
      const graveyard = `${lockDir}.stale.${token}`;
      try {
        await fsOps.rename(lockDir, graveyard);
      } catch (renameErr) {
        if (renameErr.code === "ENOENT" || renameErr.code === "EEXIST" || renameErr.code === "EBUSY") {
          continue;
        }
        throw renameErr;
      }
      await fsOps.rm(graveyard, { recursive: true, force: true }).catch(() => {});
    }
  }
  throw new Error(`Could not acquire prepare lock ${lockDir}`);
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

export async function inspectEnvironment(
  paths,
  envSpec,
  { env = process.env, platform = process.platform, arch = process.arch, sdkMeta = null } = {},
) {
  if (!envSpec) {
    if (sdkMeta) {
      return {
        state: "not_bundled",
        cacheDir: null,
        interpreter: null,
        lockSha256: null,
        reason: `SDK "${sdkMeta.id}" (${sdkMeta.language}) does not ship a bundled lock in this release; install explicitly in an isolated environment or via upstream setup.`,
      };
    }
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
    offline = false,
    repair = false,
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
  const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
  const baseEnv = allowlistedEnv(env);
  const effectiveOffline = Boolean(offline || env.UV_OFFLINE === "1");

  if (initial.state === "prepared" && !repair) {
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

  const lockPath = path.join(projectDir, envSpec.lockFile);
  const lockBytesBefore = await fs.readFile(lockPath);
  const actualLockSha = sha256Buffer(lockBytesBefore);
  if (actualLockSha !== envSpec.lockSha256) {
    throw new Error(`Bundled lock digest mismatch for ${envSpec.id}: expected ${envSpec.lockSha256}, got ${actualLockSha}`);
  }

  if (envSpec.language === "julia") {
    const juliaCommand = env.OPENQUANTUM_JULIA || "julia";
    const juliaVersion = envSpec.juliaVersion || "1.12.7";
    if (!/^\d+\.\d+\.\d+$/.test(juliaVersion)) {
      throw new Error(`Invalid Julia version specification for ${envSpec.id}: ${juliaVersion}`);
    }
    const modules = envSpec.modules ?? [];
    const juliaProgram = `using Pkg; VERSION == v"${juliaVersion}" || error("Use Julia ${juliaVersion} for this lock"); ${effectiveOffline ? "Pkg.offline(true); " : ""}Pkg.instantiate(;allow_autoprecomp=false); Pkg.precompile(${JSON.stringify(modules)}); ${modules.map((name) => `Base.require(Main, Symbol(${JSON.stringify(name)}))`).join("; ")}`;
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

  // Build directly in finalDir under an ownership-verified mutex so uv bakes permanent
  // finalDir shebangs into venv console scripts (bin/stim, bin/activate, etc.).
  const finalDir = initial.cacheDir;
  const checkerScript = path.join(paths.assetsRoot, "python", "check_python_install.py");
  const releaseLock = await acquirePrepareLock(`${finalDir}.lock`);
  try {
    const afterLock = await inspectEnvironment(paths, envSpec, { env, platform, arch });
    if (afterLock.state === "prepared") {
      if (!repair) {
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
      // In --repair mode, verify existing venv health first; rebuild only if damaged.
      let healthy = true;
      try {
        await verifyPython(afterLock.interpreter, { cwd: projectDir, env: baseEnv, checkerScript });
      } catch {
        healthy = false;
      }
      if (healthy) {
        return {
          schemaVersion: 1,
          id: envSpec.id,
          status: "verified_healthy",
          cacheDir: afterLock.cacheDir,
          interpreter: afterLock.interpreter,
          lockSha256: envSpec.lockSha256,
          durationMs: Date.now() - started,
        };
      }
    }

    const markerPath = path.join(finalDir, "openquantum-lock.sha256");
    await fs.rm(markerPath, { force: true });
    await fs.rm(finalDir, { recursive: true, force: true });

    const uvArgs = [
      "sync",
      "--frozen",
      "--no-dev",
      ...(effectiveOffline ? ["--offline"] : []),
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
        ...(effectiveOffline ? { UV_OFFLINE: "1" } : {}),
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
      status: repair ? "repaired" : "prepared",
      offline: effectiveOffline,
      cacheDir: ready.cacheDir,
      interpreter: ready.interpreter,
      lockSha256: envSpec.lockSha256,
      durationMs: Date.now() - started,
    };
  } finally {
    await releaseLock();
  }
}

export async function resolvePythonLaunch(paths, envSpec, scriptKey, { env = process.env, platform = process.platform, arch = process.arch } = {}) {
  const status = await inspectEnvironment(paths, envSpec, { env, platform, arch });
  if (status.state !== "prepared") {
    throw new EnvironmentNotPreparedError(
      envSpec.id,
      status.state,
      `Environment "${envSpec.id}" is ${status.state}. Ask the user for confirmation and run "oq prepare ${envSpec.id}" before executing.`,
    );
  }
  const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
  const relativeScript = envSpec.scripts?.[scriptKey];
  if (!relativeScript) {
    throw new Error(`Environment "${envSpec.id}" does not bundle script "${scriptKey}"`);
  }
  const scriptPath = path.join(projectDir, relativeScript);
  return preparedPythonLaunch({
    skillRoot: projectDir,
    args: [scriptPath],
    pythonExecutable: status.interpreter,
    lockPath: path.join(projectDir, envSpec.lockFile),
    markerPath: path.join(status.cacheDir, "openquantum-lock.sha256"),
    setupHint: `Run "oq prepare ${envSpec.id}" after user confirmation.`,
  });
}
