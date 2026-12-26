#!/usr/bin/env node

import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { findSecretViolations } from "../../../.agents/skill-contracts/src/shared.mjs";
import { isMainModule } from "../../lib/cli-entrypoint.mjs";
import { findDomainEntry, findEnvSpec, loadDomainIndex, loadEnvManifest, searchDomains } from "./catalog.mjs";
import { allowlistedProbeEnv, execInEnvironment, inspectEnvironment, prepareEnvironment } from "./env-store.mjs";
import {
  boundedStdoutJson,
  canonicalJson,
  sha256Hex,
  verificationExitCode,
  verifyRunDirectoryIntegrity,
  writeExperimentRun,
  writeVerificationOutput,
} from "./evidence.mjs";
import { inspectInstalledHosts, installSkillSuite, uninstallSkillSuite } from "./installer.mjs";
import { assertNotProhibited, PolicyError, resolveRuntimePaths } from "./paths.mjs";
import { getExperiment, listExperiments } from "./registry.mjs";

const BOOLEAN_FLAGS = new Set(["offline", "list", "config", "schema", "repair", "all", "dry-run", "help"]);
const VALUE_FLAGS = new Set(["search", "limit", "input", "out", "request", "result", "verification-out", "cwd", "target", "source"]);
const MULTI_VALUE_FLAGS = new Set(["group", "host"]);
const MAX_JSON_INPUT_BYTES = 16 * 1024 * 1024;

const ALLOWED_FLAGS_BY_COMMAND = Object.freeze({
  inspect: new Set(["list", "config", "search", "limit", "schema", "group", "help"]),
  prepare: new Set(["offline", "repair", "group", "all", "help"]),
  exec: new Set(["cwd", "group", "help"]),
  run: new Set(["input", "out", "help"]),
  verify: new Set(["request", "result", "offline", "verification-out", "help"]),
  doctor: new Set(["help"]),
  install: new Set(["host", "target", "source", "dry-run", "help"]),
  uninstall: new Set(["host", "target", "dry-run", "help"]),
});

function parseFlags(args, command) {
  const allowedForCommand = ALLOWED_FLAGS_BY_COMMAND[command] ?? null;
  const positionals = [];
  const flags = {};
  let passthrough = [];
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (token === "--") {
      passthrough = args.slice(index + 1);
      break;
    }
    if (token === "-h") {
      flags.help = true;
      continue;
    }
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }
    const eqIndex = token.indexOf("=");
    const key = eqIndex >= 0 ? token.slice(2, eqIndex) : token.slice(2);
    if (!key) {
      throw new Error(`Unknown flag ${token}`);
    }
    if (BOOLEAN_FLAGS.has(key)) {
      if (eqIndex >= 0) throw new Error(`Flag --${key} does not accept a value`);
      if (allowedForCommand && !allowedForCommand.has(key)) {
        throw new Error(`Flag --${key} is not valid for command "${command}"`);
      }
      flags[key] = true;
      continue;
    }
    const isMulti = MULTI_VALUE_FLAGS.has(key);
    if (!VALUE_FLAGS.has(key) && !isMulti) {
      throw new Error(`Unknown flag --${key}`);
    }
    if (allowedForCommand && !allowedForCommand.has(key)) {
      throw new Error(`Flag --${key} is not valid for command "${command}"`);
    }
    let value;
    if (eqIndex >= 0) {
      value = token.slice(eqIndex + 1);
      if (!value) throw new Error(`Flag --${key} requires a non-empty value`);
    } else {
      const next = args[index + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`Flag --${key} requires a value`);
      }
      value = next;
      index += 1;
    }
    if (isMulti) {
      if (!Array.isArray(flags[key])) flags[key] = [];
      flags[key].push(value);
    } else {
      if (Object.hasOwn(flags, key)) throw new Error(`Duplicate flag --${key}`);
      flags[key] = value;
    }
  }
  return { positionals, flags, passthrough };
}

function resolveWorkspacePath(paths, targetPath) {
  return path.resolve(paths.workspaceRoot, targetPath);
}

async function readJsonFile(paths, filePath, label) {
  const resolved = resolveWorkspacePath(paths, filePath);
  const stat = await fs.stat(resolved);
  if (stat.size > MAX_JSON_INPUT_BYTES) {
    throw new Error(`${label} (${resolved}) exceeds ${MAX_JSON_INPUT_BYTES} byte limit`);
  }
  const raw = await fs.readFile(resolved, "utf8");
  try {
    return { value: JSON.parse(raw), raw, path: resolved };
  } catch (error) {
    throw new Error(`Invalid JSON in ${label} (${resolved}): ${error.message}`);
  }
}

async function loadFactsFromResultArg(paths, resultArg) {
  const resolved = resolveWorkspacePath(paths, resultArg);
  const stat = await fs.stat(resolved);
  if (stat.isDirectory()) {
    const factsPath = path.join(resolved, "results", "facts.json");
    const loaded = await readJsonFile(paths, factsPath, "results/facts.json");
    return { ...loaded, outDir: resolved };
  }
  const loaded = await readJsonFile(paths, resolved, "result");
  return { ...loaded, outDir: null };
}

function usageText() {
  return [
    "OpenQuantum CLI (oq)",
    "Commands:",
    "  oq inspect <id> [--schema] [--group <name>] | --list | --config | --search <query> [--limit N]",
    "  oq prepare <id> [--group <name>] [--all] [--offline] [--repair]",
    "  oq exec <sdk-id> [--cwd <dir>] [--group <name>] -- <script-or-args...>",
    "  oq run <experiment> --input <request.json> --out <dir>",
    "  oq verify <experiment> --request <request.json> --result <dir|facts.json> [--offline] [--verification-out <file>]",
    "  oq doctor",
    "  oq install [--host codex|claude|opencode|antigravity|cursor|auto|all] [--target <dir>] [--source <skills-dir>] [--dry-run]",
    "  oq uninstall [--host codex|claude|opencode|antigravity|cursor|auto|all] [--target <dir>] [--dry-run]",
  ].join("\n") + "\n";
}

function assertNoExtraPositionals(positionals, maxCount, command) {
  if (positionals.length > maxCount) {
    throw new Error(`Unexpected extra positional argument(s) for "${command}": ${positionals.slice(maxCount).join(", ")}`);
  }
}

function assertNoPassthrough(passthrough, command) {
  if (passthrough.length > 0) {
    throw new Error(`Unexpected "--" passthrough arguments for "${command}"`);
  }
}

function probeBinary(command, args, { env, spawn = spawnSync } = {}) {
  try {
    const res = spawn(command, args, {
      cwd: os.tmpdir(),
      env: allowlistedProbeEnv(env),
      encoding: "utf8",
      timeout: 2000,
      killSignal: "SIGKILL",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (res.error || res.status !== 0) {
      return { available: false, version: null };
    }
    const line = String(res.stdout || res.stderr || "").trim().split(/\r?\n/)[0] || null;
    return { available: true, version: line };
  } catch {
    return { available: false, version: null };
  }
}

function probeBinaryAsync(command, args, { env, spawn } = {}) {
  if (typeof spawn === "function") {
    return Promise.resolve(probeBinary(command, args, { env, spawn }));
  }
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        {
          cwd: os.tmpdir(),
          env: allowlistedProbeEnv(env),
          encoding: "utf8",
          timeout: 2000,
          killSignal: "SIGKILL",
          maxBuffer: 64 * 1024,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (error) {
            resolve({ available: false, version: null });
            return;
          }
          const line = String(stdout || stderr || "").trim().split(/\r?\n/)[0] || null;
          resolve({ available: true, version: line });
        },
      );
    } catch {
      resolve({ available: false, version: null });
    }
  });
}

async function probeToolchains({ env, spawn } = {}) {
  const [uv, julia, lean, lake] = await Promise.all([
    probeBinaryAsync("uv", ["--version"], { env, spawn }),
    probeBinaryAsync(env.OPENQUANTUM_JULIA || "julia", ["--version"], { env, spawn }),
    probeBinaryAsync("lean", ["--version"], { env, spawn }),
    probeBinaryAsync("lake", ["--version"], { env, spawn }),
  ]);
  return {
    node: { available: true, version: process.version },
    uv,
    julia,
    lean,
    lake,
  };
}

async function handleInspect(paths, positionals, flags, { env, platform, arch }) {
  const modeCount = [flags.list, flags.config, Boolean(flags.search)].filter(Boolean).length;
  if (modeCount > 1) {
    throw new Error("inspect accepts only one of --list, --config, or --search");
  }
  if (modeCount > 0 && flags.group?.length) {
    throw new Error("Flag --group is only valid when inspecting a specific <id>");
  }
  if (modeCount > 0 && flags.schema) {
    throw new Error("Flag --schema is only valid when inspecting a specific <id>");
  }
  if (!flags.search && flags.limit !== undefined) {
    throw new Error("Flag --limit is only valid with --search");
  }
  if (flags.config) {
    assertNoExtraPositionals(positionals, 0, "inspect --config");
    return {
      exitCode: 0,
      payload: {
        schemaVersion: 1,
        configPath: paths.configPath,
        configExists: paths.configExists,
        cacheRoot: paths.cacheRoot,
        cacheSource: paths.cacheSource,
        prohibited: [...paths.prohibited].sort(),
        executionDefaults: paths.executionDefaults,
      },
    };
  }
  if (flags.list) {
    assertNoExtraPositionals(positionals, 0, "inspect --list");
    const [index, manifest] = await Promise.all([loadDomainIndex(paths), loadEnvManifest(paths)]);
    return {
      exitCode: 0,
      payload: {
        schemaVersion: 1,
        experiments: listExperiments().map((item) => ({
          id: item.id,
          capabilityId: item.capabilityId,
          envId: item.envId,
          supportsRun: typeof item.execute === "function",
          supportsVerify: typeof item.verify === "function",
        })),
        domainsCount: index.entries.length,
        bundledEnvsCount: Object.keys(manifest.environments).length,
        cacheRoot: paths.cacheRoot,
      },
    };
  }
  if (flags.search) {
    assertNoExtraPositionals(positionals, 0, "inspect --search");
    const limit = flags.limit === undefined ? 8 : Number(flags.limit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      throw new Error("--limit must be an integer between 1 and 50");
    }
    const matches = await searchDomains(paths, flags.search, limit);
    return {
      exitCode: 0,
      payload: {
        schemaVersion: 1,
        query: flags.search,
        matches: matches.map((entry) => ({
          id: entry.id,
          domain: entry.domain,
          title: entry.title,
          summary: entry.summary,
          cardPath: entry.cardPath ? path.join(paths.skillRoot, entry.cardPath) : null,
          sdkId: entry.sdkId ?? null,
          dependencyGroups: entry.dependencyGroups ?? [],
          experimentId: entry.experimentId ?? null,
          actions: entry.actions ?? null,
          prohibited: paths.prohibited.has(entry.id)
            || Boolean(entry.experimentId && paths.prohibited.has(entry.experimentId))
            || Boolean(entry.sdkId && paths.prohibited.has(entry.sdkId)),
        })),
      },
    };
  }
  assertNoExtraPositionals(positionals, 1, "inspect");
  const id = positionals[0];
  if (!id) throw new Error("inspect requires <id>, --list, --config, or --search <query>");
  const experiment = getExperiment(id);
  const domainEntry = (await findDomainEntry(paths, id))
    ?? (experiment?.capabilityId ? await findDomainEntry(paths, experiment.capabilityId) : null);
  const envId = experiment
    ? (experiment.envId ?? (typeof experiment.execute === "function" ? null : domainEntry?.sdkId ?? null))
    : (domainEntry?.sdkId ?? id);
  assertNotProhibited(paths, [id, experiment?.id, experiment?.capabilityId, domainEntry?.id, domainEntry?.sdkId]);
  const envSpec = envId ? await findEnvSpec(paths, envId) : null;
  if (!experiment && !domainEntry && !envSpec) {
    throw new Error(`Unknown capability, experiment, or SDK id: ${id}`);
  }
  const sdkMeta = envId && domainEntry?.sdkId
    ? { id: domainEntry.sdkId, language: domainEntry.language ?? "unknown" }
    : null;
  const requestedGroups = [
    ...(envSpec?.groups?.length && domainEntry?.dependencyGroups?.length ? domainEntry.dependencyGroups : []),
    ...(flags.group ?? []),
  ];
  const environment = await inspectEnvironment(paths, envSpec, { env, platform, arch, sdkMeta, groups: requestedGroups });
  const exampleAbsPath = experiment?.examplePath
    ? path.join(paths.skillRoot, experiment.examplePath)
    : null;
  const exampleResultAbsPath = experiment?.exampleResultPath
    ? path.join(paths.skillRoot, experiment.exampleResultPath)
    : null;
  return {
    exitCode: 0,
    payload: {
      schemaVersion: 1,
      id,
      kind: experiment ? "experiment" : envSpec ? "sdk" : "domain",
      domainCard: domainEntry?.absoluteCardPath ?? null,
      domain: domainEntry ? {
        id: domainEntry.id,
        domain: domainEntry.domain,
        title: domainEntry.title,
        summary: domainEntry.summary,
        sdkId: domainEntry.sdkId ?? null,
        dependencyGroups: domainEntry.dependencyGroups ?? [],
        language: domainEntry.language ?? null,
        modules: domainEntry.modules ?? [],
        actions: domainEntry.actions ?? null,
        requiresCredentials: Boolean(domainEntry.requiresCredentials),
        ...(domainEntry.licenseNote ? { licenseNote: domainEntry.licenseNote } : {}),
        ...(domainEntry.upstreamUrl ? { upstreamUrl: domainEntry.upstreamUrl } : {}),
      } : null,
      environment,
      experiment: experiment ? {
        id: experiment.id,
        capabilityId: experiment.capabilityId,
        envId: experiment.envId,
        supportsRun: typeof experiment.execute === "function",
        supportsVerify: typeof experiment.verify === "function",
        ...(experiment.envId === null && typeof experiment.execute !== "function"
          ? { verifyEnvironment: { state: "not_required", runtime: "node" } }
          : {}),
        examplePath: exampleAbsPath,
        ...(exampleResultAbsPath ? { exampleResultPath: exampleResultAbsPath } : {}),
        commands: {
          ...(typeof experiment.execute === "function"
            ? { run: `node <abs-path>/scripts/oq.mjs run ${experiment.id} --input <request.json> --out <dir>` }
            : {}),
          verify: `node <abs-path>/scripts/oq.mjs verify ${experiment.id} --request <request.json> --result <dir|facts.json>`,
        },
        ...(flags.schema ? { inputSchema: experiment.inputSchema ?? null } : {}),
      } : null,
    },
  };
}

async function handlePrepare(paths, positionals, flags, { env, platform, arch, spawn, verifyPython }) {
  assertNoExtraPositionals(positionals, 1, "prepare");
  const id = positionals[0];
  if (!id) throw new Error("prepare requires <id>");
  const experiment = getExperiment(id);
  const domainEntry = (await findDomainEntry(paths, id))
    ?? (experiment?.capabilityId ? await findDomainEntry(paths, experiment.capabilityId) : null);
  const envId = experiment?.envId ?? domainEntry?.sdkId ?? id;
  assertNotProhibited(paths, [id, experiment?.id, experiment?.capabilityId, domainEntry?.id, domainEntry?.sdkId]);
  if (experiment && experiment.envId === null && typeof experiment.execute === "function") {
    if (flags.all || flags.group?.length) {
      throw new Error(`SDK "${experiment.id}" does not declare optional dependency groups.`);
    }
    return {
      exitCode: 0,
      payload: {
        schemaVersion: 1,
        id: experiment.id,
        status: "not_required",
        cacheDir: null,
        interpreter: process.execPath,
        lockSha256: null,
        durationMs: 0,
      },
    };
  }
  const envSpec = await findEnvSpec(paths, envId);
  if (!envSpec) {
    throw new Error(`No bundled dependency lock available for "${id}" (state: not_bundled). Use native SDK setup under explicit user authorization.`);
  }
  const groups = flags.all
    ? (flags.group ?? [])
    : [
        ...(envSpec.groups?.length && domainEntry?.dependencyGroups?.length ? domainEntry.dependencyGroups : []),
        ...(flags.group ?? []),
      ];
  const result = await prepareEnvironment(paths, envSpec, {
    env,
    platform,
    arch,
    spawn,
    verifyPython,
    offline: Boolean(flags.offline),
    repair: Boolean(flags.repair),
    groups,
    allGroups: Boolean(flags.all),
  });
  return { exitCode: 0, payload: result };
}

async function handleExec(paths, positionals, flags, passthrough, { env, platform, arch, spawn, stdio = "inherit" }) {
  assertNoExtraPositionals(positionals, 1, "exec");
  const id = positionals[0];
  if (!id) throw new Error('exec requires <sdk-id> -- <script-or-args...>');
  if (passthrough.length === 0) {
    throw new Error(`exec requires command arguments after "--" (for example: oq exec ${id} -- script.py)`);
  }
  const argSecrets = findSecretViolations(passthrough, "$.exec.args");
  if (argSecrets.length > 0) {
    throw new PolicyError(`Refusing to execute with probable credential in command arguments: ${argSecrets.join("; ")}`, "CREDENTIAL_LEAK_BLOCKED");
  }
  const experiment = getExperiment(id);
  const domainEntry = (await findDomainEntry(paths, id))
    ?? (experiment?.capabilityId ? await findDomainEntry(paths, experiment.capabilityId) : null);
  const envId = experiment?.envId ?? domainEntry?.sdkId ?? id;
  assertNotProhibited(paths, [id, experiment?.id, experiment?.capabilityId, domainEntry?.id, domainEntry?.sdkId]);
  const envSpec = await findEnvSpec(paths, envId);
  if (!envSpec) {
    throw new Error(`No bundled environment lock available for "${id}" (state: not_bundled).`);
  }
  const groups = [
    ...(envSpec.groups?.length && domainEntry?.dependencyGroups?.length ? domainEntry.dependencyGroups : []),
    ...(flags.group ?? []),
  ];
  const execCwd = flags.cwd ? resolveWorkspacePath(paths, flags.cwd) : paths.workspaceRoot;
  const result = await execInEnvironment(paths, envSpec, passthrough, {
    env,
    platform,
    arch,
    cwd: execCwd,
    groups,
    spawn,
    stdio,
  });
  return { exitCode: result.exitCode, payload: null };
}

async function handleRun(paths, positionals, flags, { env, platform, arch, signal, runProcess }) {
  assertNoExtraPositionals(positionals, 1, "run");
  const id = positionals[0];
  if (!id) throw new Error("run requires <experiment> --input <request.json> --out <dir>");
  if (!flags.input || !flags.out) throw new Error("run requires both --input <request.json> and --out <dir>");
  if (["cloud", "submit", "qpu"].includes(id) || /(?:^|-)cloud$/.test(id)) {
    throw new PolicyError("Real cloud QPU submission is disabled in OpenQuantum Skill Suite v0.", "CLOUD_SUBMISSION_DISABLED");
  }
  const experiment = getExperiment(id);
  if (!experiment) {
    throw new Error(`Unknown deterministic experiment "${id}". Available: ${listExperiments().map((item) => item.id).join(", ")}`);
  }
  if (typeof experiment.execute !== "function") {
    throw new Error(`Experiment "${experiment.id}" supports independent verification only ("oq verify ${experiment.id}"); it does not bundle a compute backend.`);
  }
  assertNotProhibited(paths, [id, experiment.id, experiment.capabilityId, experiment.envId]);
  const loaded = await readJsonFile(paths, flags.input, "input request");
  const reqSecrets = findSecretViolations(loaded.value, "$.request");
  if (reqSecrets.length > 0) {
    throw new PolicyError(`Refusing to persist probable credential in input request: ${reqSecrets.join("; ")}`, "CREDENTIAL_LEAK_BLOCKED");
  }
  const request = experiment.normalizeRequest(loaded.value);
  const outcome = await experiment.execute({ request, paths, env, platform, arch, signal, runProcess });
  const factSecrets = findSecretViolations(outcome.facts, "$.facts");
  if (factSecrets.length > 0) {
    throw new PolicyError(`Refusing to persist probable credential in experiment facts: ${factSecrets.join("; ")}`, "CREDENTIAL_LEAK_BLOCKED");
  }
  const summary = await writeExperimentRun({
    outDir: resolveWorkspacePath(paths, flags.out),
    experimentId: experiment.id,
    request,
    environment: outcome.environment,
    facts: outcome.facts,
    summary: outcome.summary,
  });
  return { exitCode: 0, payload: summary };
}

async function handleVerify(paths, positionals, flags, { env, platform, arch, signal, runProcess, referenceImplementation, replayImplementation }) {
  assertNoExtraPositionals(positionals, 1, "verify");
  const id = positionals[0];
  if (!id) throw new Error("verify requires <experiment> --request <request.json> --result <dir|facts.json>");
  if (!flags.request || !flags.result) {
    throw new Error("verify requires an independent --request <request.json> and --result <dir|facts.json>");
  }
  const experiment = getExperiment(id);
  if (!experiment) {
    throw new Error(`Unknown deterministic experiment "${id}". Available: ${listExperiments().map((item) => item.id).join(", ")}`);
  }
  assertNotProhibited(paths, [id, experiment.id, experiment.capabilityId, experiment.envId]);
  const reqLoaded = await readJsonFile(paths, flags.request, "independent request");
  const factsLoaded = await loadFactsFromResultArg(paths, flags.result);
  const requestSha256 = sha256Hex(canonicalJson(reqLoaded.value));
  const factsSha256 = sha256Hex(canonicalJson(factsLoaded.value));

  const verifyOutput = await experiment.verify({
    request: reqLoaded.value,
    facts: factsLoaded.value,
    paths,
    env,
    platform,
    arch,
    requestSha256,
    factsSha256,
    signal,
    offline: Boolean(flags.offline),
    runProcess,
    referenceImplementation,
    replayImplementation,
  });

  if (factsLoaded.outDir) {
    const integrity = await verifyRunDirectoryIntegrity({
      outDir: factsLoaded.outDir,
      experimentId: experiment.id,
      externalRequestSha256: requestSha256,
      factsSha256,
    });
    verifyOutput.verification.observations.unshift(integrity);
    if (integrity.status === "fail") {
      verifyOutput.verification.status = "has_failures";
    }
  }

  if (flags["verification-out"]) {
    verifyOutput.observationsPath = await writeVerificationOutput({
      targetPath: resolveWorkspacePath(paths, flags["verification-out"]),
      verificationOutput: verifyOutput,
    });
  }
  return { exitCode: verificationExitCode(verifyOutput), payload: verifyOutput };
}

export async function collectDoctorReport({
  skillRoot,
  env = process.env,
  cwd = process.cwd(),
  homeDir = os.homedir(),
  platform = process.platform,
  arch = process.arch,
  spawn,
} = {}) {
  const paths = resolveRuntimePaths({ entryUrl: import.meta.url, skillRoot, env, cwd, homeDir });
  const toolchainsPromise = probeToolchains({ env, spawn });
  let catalog = null;
  try {
    const [index, manifest] = await Promise.all([
      loadDomainIndex(paths),
      loadEnvManifest(paths),
    ]);
    const envSpecs = Object.values(manifest.environments);
    const statuses = await Promise.all(
      envSpecs.map((spec) => inspectEnvironment(paths, spec, { env, platform, arch })),
    );
    const preparedCount = statuses.filter((status) => status.state === "prepared").length;
    catalog = {
      capabilitiesCount: index.entries.length,
      bundledEnvsCount: envSpecs.length,
      preparedEnvsCount: preparedCount,
      experiments: listExperiments().map((item) => item.id),
    };
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const toolchains = await toolchainsPromise;
  return {
    schemaVersion: 1,
    platform: `${platform}-${arch}`,
    toolchains,
    config: {
      configPath: paths.configPath,
      configExists: paths.configExists,
      cacheRoot: paths.cacheRoot,
      cacheSource: paths.cacheSource,
      prohibited: [...paths.prohibited].sort(),
      executionDefaults: paths.executionDefaults,
    },
    catalog,
  };
}

async function handleDoctor(paths, positionals, { env, homeDir, platform, arch, spawn }) {
  assertNoExtraPositionals(positionals, 0, "doctor");
  const [index, manifest, installedHosts, toolchains] = await Promise.all([
    loadDomainIndex(paths),
    loadEnvManifest(paths),
    inspectInstalledHosts({ homeDir }),
    probeToolchains({ env, spawn }),
  ]);
  const envSpecs = Object.values(manifest.environments);
  const statuses = await Promise.all(
    envSpecs.map((spec) => inspectEnvironment(paths, spec, { env, platform, arch })),
  );
  const preparedCount = statuses.filter((status) => status.state === "prepared").length;
  return {
    exitCode: 0,
    payload: {
      schemaVersion: 1,
      platform: `${platform}-${arch}`,
      toolchains,
      config: {
        configPath: paths.configPath,
        configExists: paths.configExists,
        cacheRoot: paths.cacheRoot,
        cacheSource: paths.cacheSource,
        prohibited: [...paths.prohibited].sort(),
        executionDefaults: paths.executionDefaults,
      },
      catalog: {
        capabilitiesCount: index.entries.length,
        bundledEnvsCount: envSpecs.length,
        preparedEnvsCount: preparedCount,
        experiments: listExperiments().map((item) => item.id),
      },
      hosts: installedHosts,
    },
  };
}

async function handleInstall(paths, positionals, flags, { homeDir }) {
  assertNoExtraPositionals(positionals, 0, "install");
  const sourceSkillsRoot = flags.source
    ? resolveWorkspacePath(paths, flags.source)
    : path.dirname(paths.skillRoot);
  const payload = await installSkillSuite({
    sourceSkillsRoot,
    hosts: flags.host ?? [],
    targetDir: flags.target ? resolveWorkspacePath(paths, flags.target) : null,
    homeDir,
    dryRun: Boolean(flags["dry-run"]),
  });
  return { exitCode: 0, payload };
}

async function handleUninstall(paths, positionals, flags, { homeDir }) {
  assertNoExtraPositionals(positionals, 0, "uninstall");
  const payload = await uninstallSkillSuite({
    hosts: flags.host ?? [],
    targetDir: flags.target ? resolveWorkspacePath(paths, flags.target) : null,
    homeDir,
    dryRun: Boolean(flags["dry-run"]),
  });
  return { exitCode: 0, payload };
}

export async function runCli(
  argv,
  {
    entryUrl = import.meta.url,
    skillRoot,
    env = process.env,
    cwd = process.cwd(),
    homeDir = os.homedir(),
    platform = process.platform,
    arch = process.arch,
    signal,
    spawn,
    stdio = "inherit",
    verifyPython,
    runProcess,
    referenceImplementation,
    replayImplementation,
    stdout = process.stdout,
    stderr = process.stderr,
  } = {},
) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h" || command === "help") {
    stdout.write(usageText());
    return 0;
  }
  try {
    if (!Object.hasOwn(ALLOWED_FLAGS_BY_COMMAND, command)) {
      throw new Error(`Unknown command "${command}". Expected inspect, prepare, exec, run, verify, doctor, install, or uninstall.`);
    }
    const { positionals, flags, passthrough } = parseFlags(rest, command);
    if (flags.help || flags.h) {
      stdout.write(usageText());
      return 0;
    }
    if (command !== "exec") {
      assertNoPassthrough(passthrough, command);
    }
    const paths = resolveRuntimePaths({ entryUrl, skillRoot, env, cwd, homeDir });
    let result;
    if (command === "inspect") {
      result = await handleInspect(paths, positionals, flags, { env, platform, arch });
    } else if (command === "prepare") {
      result = await handlePrepare(paths, positionals, flags, { env, platform, arch, spawn, verifyPython });
    } else if (command === "exec") {
      result = await handleExec(paths, positionals, flags, passthrough, { env, platform, arch, spawn, stdio });
    } else if (command === "run") {
      result = await handleRun(paths, positionals, flags, { env, platform, arch, signal, runProcess });
    } else if (command === "verify") {
      result = await handleVerify(paths, positionals, flags, {
        env,
        platform,
        arch,
        signal,
        runProcess,
        referenceImplementation,
        replayImplementation,
      });
    } else if (command === "doctor") {
      result = await handleDoctor(paths, positionals, { env, homeDir, platform, arch, spawn });
    } else if (command === "install") {
      result = await handleInstall(paths, positionals, flags, { homeDir });
    } else {
      result = await handleUninstall(paths, positionals, flags, { homeDir });
    }
    if (result.payload !== null) {
      stdout.write(boundedStdoutJson(result.payload));
    }
    return result.exitCode;
  } catch (error) {
    const exitCode = Number.isInteger(error?.exitCode) ? error.exitCode : 1;
    const payload = {
      schemaVersion: 1,
      error: error instanceof Error ? error.message : String(error),
      code: error?.code ?? "CLI_ERROR",
      exitCode,
    };
    stderr.write(`${JSON.stringify(payload)}\n`);
    return exitCode;
  }
}

if (isMainModule(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
