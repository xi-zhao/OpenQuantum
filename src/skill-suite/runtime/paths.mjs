import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_CONFIG_KEYS = new Set([
  "schemaVersion",
  "cacheDir",
  "prohibited",
  "computeThreads",
  "computeTimeoutMs",
]);

export class PolicyError extends Error {
  constructor(message, code = "POLICY_DENIED") {
    super(message);
    this.name = "PolicyError";
    this.code = code;
    this.exitCode = 4;
  }
}

export class EnvironmentNotPreparedError extends Error {
  constructor(id, state, detail) {
    super(detail || `Environment "${id}" is ${state}. Ask the user for confirmation and run "oq prepare ${id}" first.`);
    this.name = "EnvironmentNotPreparedError";
    this.code = "ENVIRONMENT_NOT_PREPARED";
    this.envId = id;
    this.state = state;
    this.exitCode = 1;
  }
}

export function validateUserConfig(parsed, configPath) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PolicyError(`OpenQuantum user config at ${configPath} must be a JSON object`, "INVALID_CONFIG");
  }
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) {
      throw new PolicyError(`Unknown OpenQuantum config key "${key}" in ${configPath}`, "INVALID_CONFIG");
    }
  }
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) {
    throw new PolicyError(`Unsupported schemaVersion in ${configPath}: expected 1`, "INVALID_CONFIG");
  }
  if (parsed.cacheDir !== undefined) {
    if (typeof parsed.cacheDir !== "string" || !parsed.cacheDir.trim() || parsed.cacheDir.includes("\0") || parsed.cacheDir.length > 2048) {
      throw new PolicyError(`Invalid cacheDir in ${configPath}: expected non-empty path string`, "INVALID_CONFIG");
    }
    const trimmed = parsed.cacheDir.trim();
    if (!path.isAbsolute(trimmed) && !trimmed.startsWith("~/")) {
      throw new PolicyError(`Invalid cacheDir "${trimmed}" in ${configPath}: must be an absolute path or start with ~/`, "INVALID_CONFIG");
    }
  }
  if (parsed.prohibited !== undefined) {
    if (
      !Array.isArray(parsed.prohibited)
      || parsed.prohibited.some((item) => typeof item !== "string" || !item.trim())
    ) {
      throw new PolicyError(`Invalid prohibited list in ${configPath}: must be an array of non-empty strings (fail-closed)`, "INVALID_CONFIG");
    }
  }
  if (parsed.computeThreads !== undefined) {
    if (!Number.isSafeInteger(parsed.computeThreads) || parsed.computeThreads < 1 || parsed.computeThreads > 64) {
      throw new PolicyError(`Invalid computeThreads in ${configPath}: must be an integer between 1 and 64`, "INVALID_CONFIG");
    }
  }
  if (parsed.computeTimeoutMs !== undefined) {
    if (!Number.isSafeInteger(parsed.computeTimeoutMs) || parsed.computeTimeoutMs < 0 || parsed.computeTimeoutMs > 3_600_000) {
      throw new PolicyError(`Invalid computeTimeoutMs in ${configPath}: must be an integer between 0 and 3600000`, "INVALID_CONFIG");
    }
  }
  return parsed;
}

export function readUserConfig(configPath) {
  let raw;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return { exists: false, config: {} };
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new PolicyError(`Invalid OpenQuantum user config JSON at ${configPath}: ${error.message}`, "INVALID_CONFIG");
  }
  return { exists: true, config: validateUserConfig(parsed, configPath) };
}

export function resolveRuntimePaths({
  entryUrl = import.meta.url,
  skillRoot,
  env = process.env,
  cwd = process.cwd(),
  homeDir = os.homedir(),
} = {}) {
  const resolvedSkillRoot = skillRoot
    ? path.resolve(skillRoot)
    : path.resolve(path.dirname(fileURLToPath(entryUrl)), "..");
  const configPath = env.OPENQUANTUM_CONFIG_PATH
    ? path.resolve(env.OPENQUANTUM_CONFIG_PATH)
    : path.join(homeDir, ".openquantum", "config.json");
  const { exists: configExists, config: userConfig } = readUserConfig(configPath);
  const cacheSource = env.OPENQUANTUM_CACHE_DIR
    ? "env:OPENQUANTUM_CACHE_DIR"
    : userConfig.cacheDir
      ? "config:cacheDir"
      : "default";
  const rawCacheRoot = env.OPENQUANTUM_CACHE_DIR
    || (userConfig.cacheDir ? userConfig.cacheDir.trim() : null)
    || path.join(homeDir, ".openquantum", "cache");
  const cacheRoot = path.resolve(rawCacheRoot.startsWith("~/") ? path.join(homeDir, rawCacheRoot.slice(2)) : rawCacheRoot);
  const prohibited = new Set(
    (userConfig.prohibited ?? []).map((item) => item.trim()),
  );
  const executionDefaults = {
    ...(userConfig.computeThreads !== undefined ? { threads: userConfig.computeThreads } : {}),
    ...(userConfig.computeTimeoutMs !== undefined ? { timeoutMs: userConfig.computeTimeoutMs } : {}),
  };
  return Object.freeze({
    skillRoot: resolvedSkillRoot,
    assetsRoot: path.join(resolvedSkillRoot, "assets"),
    domainsRoot: path.join(resolvedSkillRoot, "domains"),
    configPath,
    configExists,
    cacheRoot,
    cacheSource,
    workspaceRoot: path.resolve(cwd),
    userConfig: Object.freeze({ ...userConfig }),
    executionDefaults: Object.freeze(executionDefaults),
    prohibited,
  });
}

export function assertNotProhibited(paths, ids) {
  for (const id of ids) {
    if (id && paths.prohibited.has(id)) {
      throw new PolicyError(`Capability "${id}" is explicitly prohibited in ${paths.configPath}. Do not bypass user prohibitions.`, "CAPABILITY_PROHIBITED");
    }
  }
}
