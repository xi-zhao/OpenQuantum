#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { findSecretViolations } from "../../../.agents/skill-contracts/src/shared.mjs";
import { isMainModule } from "../../lib/cli-entrypoint.mjs";
import { findDomainEntry, findEnvSpec, loadDomainIndex, searchDomains } from "./catalog.mjs";
import { inspectEnvironment, prepareEnvironment } from "./env-store.mjs";
import {
  boundedStdoutJson,
  canonicalJson,
  sha256Hex,
  verificationExitCode,
  verifyRunDirectoryIntegrity,
  writeExperimentRun,
  writeVerificationOutput,
} from "./evidence.mjs";
import { assertNotProhibited, PolicyError, resolveRuntimePaths } from "./paths.mjs";
import { getExperiment, listExperiments } from "./registry.mjs";

const BOOLEAN_FLAGS = new Set(["offline", "list", "config", "schema", "repair", "help"]);
const VALUE_FLAGS = new Set(["search", "limit", "input", "out", "request", "result", "verification-out"]);
const MAX_JSON_INPUT_BYTES = 16 * 1024 * 1024;

const ALLOWED_FLAGS_BY_COMMAND = Object.freeze({
  inspect: new Set(["list", "config", "search", "limit", "schema", "help"]),
  prepare: new Set(["offline", "repair", "help"]),
  run: new Set(["input", "out", "help"]),
  verify: new Set(["request", "result", "offline", "verification-out", "help"]),
});

function parseFlags(args, command) {
  const allowedForCommand = ALLOWED_FLAGS_BY_COMMAND[command] ?? null;
  const positionals = [];
  const flags = {};
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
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
    if (!VALUE_FLAGS.has(key)) {
      throw new Error(`Unknown flag --${key}`);
    }
    if (allowedForCommand && !allowedForCommand.has(key)) {
      throw new Error(`Flag --${key} is not valid for command "${command}"`);
    }
    if (eqIndex >= 0) {
      const value = token.slice(eqIndex + 1);
      if (!value) throw new Error(`Flag --${key} requires a non-empty value`);
      if (Object.hasOwn(flags, key)) throw new Error(`Duplicate flag --${key}`);
      flags[key] = value;
      continue;
    }
    const next = args[index + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`Flag --${key} requires a value`);
    }
    if (Object.hasOwn(flags, key)) throw new Error(`Duplicate flag --${key}`);
    flags[key] = next;
    index += 1;
  }
  return { positionals, flags };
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
    "OpenQuantum Skill Suite CLI (oq)",
    "Commands:",
    "  oq inspect <id> [--schema] | --list | --config | --search <query> [--limit N]",
    "  oq prepare <id> [--offline] [--repair]",
    "  oq run <experiment> --input <request.json> --out <dir>",
    "  oq verify <experiment> --request <request.json> --result <dir|facts.json> [--offline] [--verification-out <file>]",
  ].join("\n") + "\n";
}

function assertNoExtraPositionals(positionals, maxCount, command) {
  if (positionals.length > maxCount) {
    throw new Error(`Unexpected extra positional argument(s) for "${command}": ${positionals.slice(maxCount).join(", ")}`);
  }
}

async function handleInspect(paths, positionals, flags, { env, platform, arch }) {
  const modeCount = [flags.list, flags.config, Boolean(flags.search)].filter(Boolean).length;
  if (modeCount > 1) {
    throw new Error("inspect accepts only one of --list, --config, or --search");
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
    const index = await loadDomainIndex(paths);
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
  const domainEntry = await findDomainEntry(paths, id);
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
  const environment = await inspectEnvironment(paths, envSpec, { env, platform, arch, sdkMeta });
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
  const domainEntry = await findDomainEntry(paths, id);
  const envId = experiment?.envId ?? domainEntry?.sdkId ?? id;
  assertNotProhibited(paths, [id, experiment?.id, experiment?.capabilityId, domainEntry?.id, domainEntry?.sdkId]);
  if (experiment && experiment.envId === null) {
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
  const result = await prepareEnvironment(paths, envSpec, {
    env,
    platform,
    arch,
    spawn,
    verifyPython,
    offline: Boolean(flags.offline),
    repair: Boolean(flags.repair),
  });
  return { exitCode: 0, payload: result };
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

  // Strictly read-only by default (H2); persist only when --verification-out is explicitly passed.
  if (flags["verification-out"]) {
    verifyOutput.observationsPath = await writeVerificationOutput({
      targetPath: resolveWorkspacePath(paths, flags["verification-out"]),
      verificationOutput: verifyOutput,
    });
  }
  return { exitCode: verificationExitCode(verifyOutput), payload: verifyOutput };
}

export async function runCli(
  argv,
  {
    entryUrl = import.meta.url,
    skillRoot,
    env = process.env,
    cwd = process.cwd(),
    homeDir,
    platform = process.platform,
    arch = process.arch,
    signal,
    spawn,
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
      throw new Error(`Unknown command "${command}". Expected inspect, prepare, run, or verify.`);
    }
    const { positionals, flags } = parseFlags(rest, command);
    if (flags.help || flags.h) {
      stdout.write(usageText());
      return 0;
    }
    const paths = resolveRuntimePaths({ entryUrl, skillRoot, env, cwd, homeDir });
    let result;
    if (command === "inspect") {
      result = await handleInspect(paths, positionals, flags, { env, platform, arch });
    } else if (command === "prepare") {
      result = await handlePrepare(paths, positionals, flags, { env, platform, arch, spawn, verifyPython });
    } else if (command === "run") {
      result = await handleRun(paths, positionals, flags, { env, platform, arch, signal, runProcess });
    } else {
      result = await handleVerify(paths, positionals, flags, {
        env,
        platform,
        arch,
        signal,
        runProcess,
        referenceImplementation,
        replayImplementation,
      });
    }
    stdout.write(boundedStdoutJson(result.payload));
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
