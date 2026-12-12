#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { isMainModule } from "../../lib/cli-entrypoint.mjs";
import { findDomainEntry, findEnvSpec, loadDomainIndex, searchDomains } from "./catalog.mjs";
import { inspectEnvironment, prepareEnvironment } from "./env-store.mjs";
import {
  boundedStdoutJson,
  canonicalJson,
  sha256Hex,
  verificationExitCode,
  writeExperimentRun,
  writeVerificationOutput,
} from "./evidence.mjs";
import { assertNotProhibited, PolicyError, resolveRuntimePaths } from "./paths.mjs";
import { getExperiment, listExperiments } from "./registry.mjs";

const BOOLEAN_FLAGS = new Set(["offline", "list", "help"]);
const VALUE_FLAGS = new Set(["search", "limit", "input", "out", "request", "result"]);

function parseFlags(args) {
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
    if (BOOLEAN_FLAGS.has(key)) {
      if (eqIndex >= 0) throw new Error(`Flag --${key} does not accept a value`);
      flags[key] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(key)) {
      throw new Error(`Unknown flag --${key}`);
    }
    if (eqIndex >= 0) {
      const value = token.slice(eqIndex + 1);
      if (!value) throw new Error(`Flag --${key} requires a non-empty value`);
      flags[key] = value;
      continue;
    }
    const next = args[index + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`Flag --${key} requires a value`);
    }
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
    "  oq inspect <id> | --list | --search <query>",
    "  oq prepare <id>",
    "  oq run <experiment> --input <request.json> --out <dir>",
    "  oq verify <experiment> --request <request.json> --result <dir|facts.json> [--offline]",
  ].join("\n") + "\n";
}

async function handleInspect(paths, positionals, flags, { env, platform, arch }) {
  if (flags.list) {
    const index = await loadDomainIndex(paths);
    return {
      exitCode: 0,
      payload: {
        schemaVersion: 1,
        experiments: listExperiments().map((item) => ({
          id: item.id,
          capabilityId: item.capabilityId,
          envId: item.envId,
        })),
        domainsCount: index.entries.length,
        cacheRoot: paths.cacheRoot,
      },
    };
  }
  if (flags.search) {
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
          cardPath: path.join(paths.skillRoot, entry.cardPath),
          sdkId: entry.sdkId,
          experimentId: entry.experimentId,
          hasValidator: entry.hasValidator,
        })),
      },
    };
  }
  const id = positionals[0];
  if (!id) throw new Error("inspect requires <id>, --list, or --search <query>");
  const experiment = getExperiment(id);
  const domainEntry = await findDomainEntry(paths, id);
  const envId = experiment?.envId ?? domainEntry?.sdkId ?? id;
  assertNotProhibited(paths, [id, experiment?.id, experiment?.capabilityId, domainEntry?.id, domainEntry?.sdkId]);
  const envSpec = envId ? await findEnvSpec(paths, envId) : null;
  if (!experiment && !domainEntry && !envSpec) {
    throw new Error(`Unknown capability, experiment, or SDK id: ${id}`);
  }
  const environment = await inspectEnvironment(paths, envSpec, { env, platform, arch });
  return {
    exitCode: 0,
    payload: {
      schemaVersion: 1,
      id,
      kind: experiment ? "experiment" : envSpec ? "sdk" : "domain",
      domainCard: domainEntry ? domainEntry.absoluteCardPath : null,
      domain: domainEntry ? {
        id: domainEntry.id,
        domain: domainEntry.domain,
        title: domainEntry.title,
        summary: domainEntry.summary,
        sdkId: domainEntry.sdkId,
        language: domainEntry.language,
      } : null,
      environment,
      experiment: experiment ? {
        id: experiment.id,
        capabilityId: experiment.capabilityId,
        envId: experiment.envId,
        hasIndependentValidator: true,
      } : null,
    },
  };
}

async function handlePrepare(paths, positionals, { env, platform, arch, spawn, verifyPython }) {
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
    throw new Error(`No bundled dependency lock available for "${id}". Use native SDK setup under explicit user authorization.`);
  }
  const result = await prepareEnvironment(paths, envSpec, { env, platform, arch, spawn, verifyPython });
  return { exitCode: 0, payload: result };
}

async function handleRun(paths, positionals, flags, { env, platform, arch, signal, runProcess }) {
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
  assertNotProhibited(paths, [id, experiment.id, experiment.capabilityId, experiment.envId]);
  const loaded = await readJsonFile(paths, flags.input, "input request");
  const request = experiment.normalizeRequest(loaded.value);
  const outcome = await experiment.execute({ request, paths, env, platform, arch, signal, runProcess });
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
  const verifyOutput = await experiment.verify({
    request: reqLoaded.value,
    facts: factsLoaded.value,
    paths,
    env,
    platform,
    arch,
    requestSha256: sha256Hex(canonicalJson(reqLoaded.value)),
    factsSha256: sha256Hex(canonicalJson(factsLoaded.value)),
    signal,
    offline: Boolean(flags.offline),
    runProcess,
    referenceImplementation,
    replayImplementation,
  });
  if (factsLoaded.outDir) {
    verifyOutput.observationsPath = await writeVerificationOutput({
      outDir: factsLoaded.outDir,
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
    const paths = resolveRuntimePaths({ entryUrl, skillRoot, env, cwd, homeDir });
    const { positionals, flags } = parseFlags(rest);
    if (flags.help || flags.h) {
      stdout.write(usageText());
      return 0;
    }
    let result;
    if (command === "inspect") {
      result = await handleInspect(paths, positionals, flags, { env, platform, arch });
    } else if (command === "prepare") {
      result = await handlePrepare(paths, positionals, { env, platform, arch, spawn, verifyPython });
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
    } else {
      throw new Error(`Unknown command "${command}". Expected inspect, prepare, run, or verify.`);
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
