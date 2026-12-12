import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

export function readUserConfig(configPath) {
  let raw;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid OpenQuantum user config JSON at ${configPath}: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`OpenQuantum user config at ${configPath} must be a JSON object`);
  }
  return parsed;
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
  const userConfig = readUserConfig(configPath);
  const rawCacheRoot = env.OPENQUANTUM_CACHE_DIR
    || (typeof userConfig.cacheDir === "string" && userConfig.cacheDir.trim() ? userConfig.cacheDir.trim() : null)
    || path.join(homeDir, ".openquantum", "cache");
  const cacheRoot = path.resolve(rawCacheRoot.startsWith("~/") ? path.join(homeDir, rawCacheRoot.slice(2)) : rawCacheRoot);
  const prohibited = new Set(
    Array.isArray(userConfig.prohibited)
      ? userConfig.prohibited.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim())
      : [],
  );
  const executionDefaults = {
    ...(Number.isSafeInteger(userConfig.computeThreads) && userConfig.computeThreads > 0 ? { threads: userConfig.computeThreads } : {}),
    ...(Number.isSafeInteger(userConfig.computeTimeoutMs) && userConfig.computeTimeoutMs >= 0 ? { timeoutMs: userConfig.computeTimeoutMs } : {}),
  };
  return Object.freeze({
    skillRoot: resolvedSkillRoot,
    assetsRoot: path.join(resolvedSkillRoot, "assets"),
    domainsRoot: path.join(resolvedSkillRoot, "domains"),
    configPath,
    cacheRoot,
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
