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

const ALLOWED_EXEC_ENV = Object.freeze([
  "HOME",
  "PATH",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "WINDIR",
]);

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function allowlistedEnv(env, allowlist = ALLOWED_SETUP_ENV) {
  return Object.fromEntries(
    allowlist.filter((key) => env[key]).map((key) => [key, env[key]]),
  );
}

export function allowlistedProbeEnv(env = process.env) {
  return allowlistedEnv(env, ALLOWED_EXEC_ENV);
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

export function normalizeEnvGroups(envSpec, requestedGroups = [], { all = false } = {}) {
  const supported = Array.isArray(envSpec?.groups) ? envSpec.groups : [];
  if (!supported.length) {
    if (all || (requestedGroups && requestedGroups.length > 0)) {
      throw new Error(`SDK "${envSpec?.id ?? "unknown"}" does not declare optional dependency groups.`);
    }
    return [];
  }
  const selected = new Set(all ? supported : []);
  for (const group of requestedGroups ?? []) {
    if (!supported.includes(group)) {
      throw new Error(`Unknown dependency group "${group}" for "${envSpec.id}". Valid groups: ${supported.join(", ")}`);
    }
    selected.add(group);
  }
  const implications = envSpec.groupImplications ?? {};
  let changed = true;
  while (changed) {
    changed = false;
    for (const group of [...selected]) {
      for (const implied of implications[group] ?? []) {
        if (supported.includes(implied) && !selected.has(implied)) {
          selected.add(implied);
          changed = true;
        }
      }
    }
  }
  return supported.filter((group) => selected.has(group));
}

const LOCK_CONFLICT_CODES = new Set(["EEXIST", "ENOTEMPTY", "EPERM", "EACCES", "EBUSY", "ENOTDIR"]);

// Stage-and-publish cross-platform directory mutex (works on APFS, ext4, NTFS, exFAT, FAT32).
// A live holder never publishes an empty directory: it writes owner-<token>.json inside a
// private staging dir and atomically publishes via rename(). Stale recovery unlinks only the
// specific dead owner file and uses non-recursive rmdir(), so a paused recoverer can never
// evict a newer live holder's directory or overwrite its owner metadata.
export async function acquirePrepareLock(lockDir, { fsOps = fs, isAlive = isProcessAlive, staleGraceMs = 5000 } = {}) {
  await fsOps.mkdir(path.dirname(lockDir), { recursive: true });
  const token = `${process.pid}-${randomBytes(8).toString("hex")}`;
  const ownerFileName = `owner-${token}.json`;
  const stageDir = `${lockDir}.stage.${token}`;
  const payload = JSON.stringify({ token, pid: process.pid, createdAt: new Date().toISOString() }) + "\n";

  await fsOps.mkdir(stageDir, { mode: 0o700 });
  let acquired = false;
  try {
    await fsOps.writeFile(path.join(stageDir, ownerFileName), payload, { encoding: "utf8", mode: 0o600 });

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fsOps.rename(stageDir, lockDir);
        acquired = true;
        return async () => {
          await fsOps.unlink(path.join(lockDir, ownerFileName)).catch(() => {});
          await fsOps.rmdir(lockDir).catch(() => {});
        };
      } catch (error) {
        if (!LOCK_CONFLICT_CODES.has(error?.code)) throw error;
        let entries;
        try {
          entries = await fsOps.readdir(lockDir);
        } catch (readDirErr) {
          if (readDirErr?.code === "ENOENT") continue;
          throw readDirErr;
        }
        if (entries.length === 0) {
          // Empty lockDir has no owner file; non-recursive rmdir fails atomically with
          // ENOTEMPTY if a concurrent holder publishes into lockDir first.
          await fsOps.rmdir(lockDir).catch(() => {});
          continue;
        }
        for (const name of entries) {
          const entryPath = path.join(lockDir, name);
          const existing = await fsOps.readFile(entryPath, "utf8").then(JSON.parse).catch(() => null);
          if (existing && Number.isSafeInteger(existing.pid) && isAlive(existing.pid)) {
            throw new Error(`Another prepare process (pid ${existing.pid}) holds ${lockDir}; wait for it to finish and retry.`);
          }
          if (!existing) {
            const stat = await fsOps.stat(entryPath).catch(() => null);
            if (stat && (Date.now() - stat.mtimeMs) < staleGraceMs) {
              throw new Error(`Another prepare process is initializing ${lockDir}; wait a moment and retry.`);
            }
          }
          // Unlink only this specific dead/stale filename; never touches a newer live owner-<token>.json.
          await fsOps.unlink(entryPath).catch(() => {});
        }
        await fsOps.rmdir(lockDir).catch(() => {});
      }
    }
    throw new Error(`Could not acquire prepare lock ${lockDir}`);
  } finally {
    if (!acquired) {
      await fsOps.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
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

async function readGroupsRecord(cacheDir, envSpec) {
  const recordPath = path.join(cacheDir, "openquantum-groups.json");
  const raw = await fs.readFile(recordPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (raw === null) return { valid: false, groups: [] };
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed?.schemaVersion === 1
      && parsed.lockSha256 === envSpec.lockSha256
      && Array.isArray(parsed.groups)
      && new Set(parsed.groups).size === parsed.groups.length
      && parsed.groups.every((g) => envSpec.groups.includes(g))
    ) {
      const closed = normalizeEnvGroups(envSpec, parsed.groups);
      if (closed.every((g) => parsed.groups.includes(g))) {
        return { valid: true, groups: closed };
      }
    }
  } catch {
    return { valid: false, groups: [] };
  }
  return { valid: false, groups: [] };
}

export async function inspectEnvironment(
  paths,
  envSpec,
  {
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    sdkMeta = null,
    groups = [],
  } = {},
) {
  if (!envSpec) {
    if (groups && groups.length > 0) {
      throw new Error(`SDK "${sdkMeta?.id ?? "unknown"}" does not declare optional dependency groups.`);
    }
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
  const requestedGroups = normalizeEnvGroups(envSpec, groups);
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
  const markerPath = path.join(cacheDir, "openquantum-lock.sha256");
  const actualMarker = await fs.readFile(markerPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });

  if (envSpec.language === "julia") {
    const interpreter = env.OPENQUANTUM_JULIA || "julia";
    if (actualMarker === null) {
      return { state: "not_prepared", cacheDir, interpreter, lockSha256: envSpec.lockSha256, language: "julia" };
    }
    if (actualMarker.trim() !== envSpec.lockSha256) {
      return { state: "stale", cacheDir, interpreter, lockSha256: envSpec.lockSha256, actualSha256: actualMarker.trim(), language: "julia" };
    }
    return { state: "prepared", cacheDir, interpreter, lockSha256: envSpec.lockSha256, language: "julia" };
  }

  if (actualMarker === null) {
    return {
      state: "not_prepared",
      cacheDir,
      interpreter: null,
      lockSha256: envSpec.lockSha256,
      ...(envSpec.groups?.length
        ? {
            availableGroups: [],
            supportedGroups: [...envSpec.groups],
            ...(requestedGroups.length ? { requestedGroups } : {}),
          }
        : {}),
    };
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

  if (Array.isArray(envSpec.groups) && envSpec.groups.length > 0) {
    const groupsRecord = await readGroupsRecord(cacheDir, envSpec);
    if (!groupsRecord.valid) {
      return {
        state: "stale",
        cacheDir,
        interpreter: null,
        lockSha256: envSpec.lockSha256,
        reason: "Dependency groups metadata is missing or invalid; re-prepare environment.",
        supportedGroups: [...envSpec.groups],
      };
    }
    const availableGroups = groupsRecord.groups;
    const missingGroups = requestedGroups.filter((g) => !availableGroups.includes(g));
    if (missingGroups.length > 0) {
      return {
        state: "missing_groups",
        cacheDir,
        interpreter,
        lockSha256: envSpec.lockSha256,
        availableGroups,
        requestedGroups,
        missingGroups,
        supportedGroups: [...envSpec.groups],
      };
    }
    return {
      state: "prepared",
      cacheDir,
      interpreter,
      lockSha256: envSpec.lockSha256,
      availableGroups,
      ...(requestedGroups.length ? { requestedGroups } : {}),
      supportedGroups: [...envSpec.groups],
    };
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
    groups = [],
    allGroups = false,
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
  const normalizedGroups = normalizeEnvGroups(envSpec, groups, { all: allGroups });
  const initial = await inspectEnvironment(paths, envSpec, { env, platform, arch, groups: normalizedGroups });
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
      ...(initial.availableGroups ? { groups: initial.availableGroups } : {}),
      durationMs: Date.now() - started,
    };
  }

  const lockPath = path.join(projectDir, envSpec.lockFile);
  const lockBytesBefore = await fs.readFile(lockPath);
  const actualLockSha = sha256Buffer(lockBytesBefore);
  if (actualLockSha !== envSpec.lockSha256) {
    throw new Error(`Bundled lock digest mismatch for ${envSpec.id}: expected ${envSpec.lockSha256}, got ${actualLockSha}`);
  }

  const finalDir = initial.cacheDir;
  const markerPath = path.join(finalDir, "openquantum-lock.sha256");

  if (envSpec.language === "julia") {
    const juliaCommand = env.OPENQUANTUM_JULIA || "julia";
    const juliaVersion = envSpec.juliaVersion || "1.12.7";
    if (!/^\d+\.\d+\.\d+$/.test(juliaVersion)) {
      throw new Error(`Invalid Julia version specification for ${envSpec.id}: ${juliaVersion}`);
    }
    const releaseLock = await acquirePrepareLock(`${finalDir}.lock`);
    try {
      const afterLock = await inspectEnvironment(paths, envSpec, { env, platform, arch });
      if (afterLock.state === "prepared" && !repair) {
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
      await fs.rm(markerPath, { force: true });
      await fs.mkdir(finalDir, { recursive: true });
      const modules = envSpec.modules ?? [];
      const precompileStep = modules.length > 0
        ? `Pkg.precompile(${JSON.stringify(modules)}); ${modules.map((name) => `Base.require(Main, Symbol(${JSON.stringify(name)}))`).join("; ")}`
        : "Pkg.precompile()";
      const juliaProgram = `using Pkg; VERSION == v"${juliaVersion}" || error("Use Julia ${juliaVersion} for this lock"); ${effectiveOffline ? "Pkg.offline(true); " : ""}Pkg.instantiate(;allow_autoprecomp=false); ${precompileStep}`;
      const depotPath = env.OPENQUANTUM_JULIA_DEPOT_PATH || path.join(paths.cacheRoot, "julia-depot");
      const run = await spawn(juliaCommand, ["--startup-file=no", `--project=${projectDir}`, "-e", juliaProgram], {
        cwd: projectDir,
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf8",
        timeout: 1_800_000,
        env: {
          ...baseEnv,
          JULIA_NUM_PRECOMPILE_TASKS: "2",
          JULIA_PKG_PRECOMPILE_AUTO: "0",
          JULIA_DEPOT_PATH: depotPath,
        },
      });
      if (run.error || run.status !== 0) {
        await fs.rm(markerPath, { force: true }).catch(() => {});
        throw new Error(`Julia prepare failed for ${envSpec.id}: ${run.error?.message || run.stderr || `exit ${run.status}`}`);
      }
      const lockBytesAfter = await fs.readFile(lockPath);
      if (sha256Buffer(lockBytesAfter) !== envSpec.lockSha256) {
        await fs.rm(markerPath, { force: true }).catch(() => {});
        throw new Error(`Lock file changed during prepare for ${envSpec.id}`);
      }
      const pendingMarker = `${markerPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      await fs.writeFile(pendingMarker, `${envSpec.lockSha256}\n`, "utf8");
      await fs.rename(pendingMarker, markerPath);
      return {
        schemaVersion: 1,
        id: envSpec.id,
        status: repair ? "repaired" : "prepared",
        offline: effectiveOffline,
        cacheDir: finalDir,
        interpreter: juliaCommand,
        depotPath,
        lockSha256: envSpec.lockSha256,
        durationMs: Date.now() - started,
      };
    } finally {
      await releaseLock();
    }
  }

  // Build directly in finalDir under an ownership-verified mutex so uv bakes permanent
  // finalDir shebangs into venv console scripts (bin/stim, bin/activate, etc.).
  const checkerScript = path.join(paths.assetsRoot, "python", "check_python_install.py");
  const releaseLock = await acquirePrepareLock(`${finalDir}.lock`);
  try {
    const afterLock = await inspectEnvironment(paths, envSpec, { env, platform, arch, groups: normalizedGroups });
    if (afterLock.state === "prepared") {
      if (!repair) {
        return {
          schemaVersion: 1,
          id: envSpec.id,
          status: "already_prepared",
          cacheDir: afterLock.cacheDir,
          interpreter: afterLock.interpreter,
          lockSha256: envSpec.lockSha256,
          ...(afterLock.availableGroups ? { groups: afterLock.availableGroups } : {}),
          durationMs: Date.now() - started,
        };
      }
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
          ...(afterLock.availableGroups ? { groups: afterLock.availableGroups } : {}),
          durationMs: Date.now() - started,
        };
      }
    }

    // Preserve previously installed valid groups (including when repairing an unhealthy venv)
    // and union with newly requested groups.
    const existingGroups = Array.isArray(afterLock.availableGroups) ? afterLock.availableGroups : [];
    const effectiveGroups = envSpec.groups?.length
      ? normalizeEnvGroups(envSpec, [...existingGroups, ...normalizedGroups])
      : [];

    await fs.rm(markerPath, { force: true });
    if (repair || afterLock.state !== "missing_groups") {
      await fs.rm(finalDir, { recursive: true, force: true });
    }

    const uvArgs = [
      "sync",
      "--frozen",
      "--no-dev",
      ...(effectiveOffline ? ["--offline"] : []),
      ...effectiveGroups.flatMap((group) => ["--group", group]),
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

    if (envSpec.groups?.length) {
      const groupsPath = path.join(finalDir, "openquantum-groups.json");
      const pendingGroups = `${groupsPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
      await fs.writeFile(
        pendingGroups,
        `${JSON.stringify({ schemaVersion: 1, lockSha256: envSpec.lockSha256, groups: effectiveGroups }, null, 2)}\n`,
        "utf8",
      );
      await fs.rename(pendingGroups, groupsPath);
    }

    const pendingMarker = `${markerPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(pendingMarker, `${envSpec.lockSha256}\n`, "utf8");
    await fs.rename(pendingMarker, markerPath);

    const ready = await inspectEnvironment(paths, envSpec, { env, platform, arch, groups: effectiveGroups });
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
      ...(envSpec.groups?.length ? { groups: effectiveGroups } : {}),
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
    id: envSpec.id,
    args: [scriptPath],
    environmentDir: status.cacheDir,
    lockPath: path.join(projectDir, envSpec.lockFile),
    dependencyLockSha256: envSpec.lockSha256,
    instruction: `run "oq prepare ${envSpec.id}" after user confirmation`,
  });
}

export async function execInEnvironment(
  paths,
  envSpec,
  commandArgs,
  {
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    cwd = paths.workspaceRoot,
    groups = [],
    spawn = spawnSync,
    stdio = "inherit",
  } = {},
) {
  if (!Array.isArray(commandArgs) || commandArgs.length === 0) {
    throw new Error(`exec requires command arguments after "--" (for example: oq exec ${envSpec.id} -- script.py)`);
  }
  const normalizedGroups = normalizeEnvGroups(envSpec, groups);
  const status = await inspectEnvironment(paths, envSpec, { env, platform, arch, groups: normalizedGroups });
  if (status.state === "unsupported_platform") {
    throw new PolicyError(status.reason, "UNSUPPORTED_PLATFORM");
  }
  if (status.state !== "prepared") {
    const groupHint = status.missingGroups?.length
      ? ` ${status.missingGroups.map((g) => `--group ${g}`).join(" ")}`
      : "";
    throw new EnvironmentNotPreparedError(
      envSpec.id,
      status.state,
      `Environment "${envSpec.id}" is ${status.state}. Ask the user for confirmation and run "oq prepare ${envSpec.id}${groupHint}" before executing.`,
    );
  }

  const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
  const lockPath = path.join(projectDir, envSpec.lockFile);
  const lockBytes = await fs.readFile(lockPath);
  const actualLockSha = sha256Buffer(lockBytes);
  if (actualLockSha !== envSpec.lockSha256) {
    throw new Error(`Bundled lock digest mismatch for ${envSpec.id}: expected ${envSpec.lockSha256}, got ${actualLockSha}`);
  }
  const resolvedCwd = path.resolve(cwd);
  const cwdStat = await fs.stat(resolvedCwd).catch(() => null);
  if (!cwdStat || !cwdStat.isDirectory()) {
    throw new Error(`Working directory does not exist or is not a directory: ${resolvedCwd}`);
  }

  const baseEnv = allowlistedEnv(env, ALLOWED_EXEC_ENV);
  const scriptsDir = path.join(paths.skillRoot, "scripts");
  const threadCap = paths.executionDefaults?.threads ? String(paths.executionDefaults.threads) : null;
  const execEnv = {
    ...baseEnv,
    OPENQUANTUM_SDK_ID: envSpec.id,
    OPENQUANTUM_LOCK_SHA256: envSpec.lockSha256,
    OPENQUANTUM_EVIDENCE_MODULE: path.join(scriptsDir, "evidence.py"),
    ...(threadCap
      ? {
          OMP_NUM_THREADS: threadCap,
          OPENBLAS_NUM_THREADS: threadCap,
          MKL_NUM_THREADS: threadCap,
          NUMEXPR_NUM_THREADS: threadCap,
          VECLIB_MAXIMUM_THREADS: threadCap,
        }
      : {}),
  };

  let command;
  let args;
  if (envSpec.language === "julia") {
    command = status.interpreter;
    args = ["--startup-file=no", `--project=${projectDir}`, ...commandArgs];
    execEnv.JULIA_DEPOT_PATH = env.OPENQUANTUM_JULIA_DEPOT_PATH || path.join(paths.cacheRoot, "julia-depot");
    if (threadCap) execEnv.JULIA_NUM_THREADS = threadCap;
  } else {
    command = status.interpreter;
    args = ["-B", ...commandArgs];
    execEnv.UV_PROJECT_ENVIRONMENT = status.cacheDir;
    execEnv.PYTHONPATH = scriptsDir;
    execEnv.PYTHONNOUSERSITE = "1";
  }

  const timeoutMs = paths.executionDefaults?.timeoutMs ?? 600_000;
  const run = await spawn(command, args, {
    cwd: resolvedCwd,
    env: execEnv,
    stdio,
    ...(timeoutMs > 0 ? { timeout: timeoutMs } : {}),
  });
  if (run.error) {
    throw new Error(`Failed to execute ${envSpec.id} (${command}): ${run.error.message}`);
  }
  return {
    exitCode: typeof run.status === "number" ? run.status : 1,
    stdout: run.stdout ?? null,
    stderr: run.stderr ?? null,
    interpreter: command,
    envId: envSpec.id,
  };
}
