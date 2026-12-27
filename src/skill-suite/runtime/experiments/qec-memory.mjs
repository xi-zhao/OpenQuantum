import { createHash } from "node:crypto";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import requestSchema from "../../../../.agents/skills/qec-memory-experiment/inputs/request.schema.json" with { type: "json" };
import resultSchema from "../../../../.agents/skills/qec-memory-experiment/artifacts/qec-memory-result.schema.json" with { type: "json" };
import { validateJsonWithSchema } from "../../../../.agents/skill-contracts/src/shared.mjs";
import { localComputeEnvironment, localComputeProcessOptions } from "../../../lib/local-compute-policy.mjs";
import { runLocalJsonProcess } from "../../../lib/local-json-process.mjs";
import { findEnvSpec } from "../catalog.mjs";
import { inspectEnvironment, resolvePythonLaunch } from "../env-store.mjs";
import { buildVerifyOutput } from "../evidence.mjs";

const MAX_ERROR_RATE = 1;
const MAX_SEED = 2 ** 32 - 1;
const TOLERANCE = 1e-15;

export function experimentDigest(request) {
  const p = Buffer.alloc(8);
  p.writeDoubleBE(request.physicalErrorRate === 0 ? 0 : request.physicalErrorRate);
  return createHash("sha256")
    .update(JSON.stringify([
      request.basis,
      String(request.distance),
      String(request.rounds),
      String(request.shots),
      p.toString("hex"),
      String(request.seed),
    ]))
    .digest("hex");
}

export function statistics(errors, shots) {
  const rate = errors / shots;
  const z = 1.959963984540054;
  const denominator = shots + z * z;
  const center = (errors + z * z / 2) / denominator;
  const radius = z * Math.sqrt(errors * (shots - errors) / shots + z * z / 4) / denominator;
  return {
    logicalErrorRate: rate,
    standardError: Math.sqrt(rate * (1 - rate) / shots),
    wilson95: {
      low: errors === 0 ? 0 : Math.max(0, center - radius),
      high: errors === shots ? 1 : Math.min(1, center + radius),
    },
  };
}

const ALLOWED_ENV = Object.freeze([
  "HOME",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "PATH",
  "REQUESTS_CA_BUNDLE",
  "SSL_CERT_DIR",
  "SSL_CERT_FILE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "UV_CACHE_DIR",
  "UV_PYTHON_INSTALL_DIR",
  "WINDIR",
]);

const LIMITATIONS = Object.freeze([
  "The uniform circuit-level error rate is applied to Clifford depolarization, round data depolarization, measurement flips, and reset flips.",
  "One finite-shot memory experiment cannot establish an error-correction threshold or compare hardware platforms.",
  "Exact seed replay is scoped to the same pinned packages, machine, Stim implementation, and single-batch sampling convention.",
]);

const digest = (value) => createHash("sha256").update(value).digest("hex");
const observe = (id, status, detail) => ({ id, status, detail });
const checked = (id, condition, detail) => observe(id, condition ? "pass" : "fail", detail);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sanitizedEnv(env = process.env) {
  return Object.fromEntries(ALLOWED_ENV.filter((name) => env[name]).map((name) => [name, env[name]]));
}

export function normalizeQecRequest(value) {
  const allowed = new Set(["basis", "distance", "rounds", "shots", "physicalErrorRate", "seed"]);
  if (!isRecord(value) || Object.keys(value).some((key) => !allowed.has(key))) {
    throw new TypeError("QEC memory experiment request is invalid");
  }
  if (!new Set(["x", "z"]).has(value.basis)) {
    throw new TypeError("basis must be x or z");
  }
  if (!Number.isSafeInteger(value.distance) || value.distance < 3 || value.distance % 2 === 0) {
    throw new TypeError("distance must be an odd integer >= 3");
  }
  if (!Number.isSafeInteger(value.rounds) || value.rounds < 1) {
    throw new TypeError("rounds must be a positive integer");
  }
  if (!Number.isSafeInteger(value.shots) || value.shots < 1) {
    throw new TypeError("shots must be a positive integer");
  }
  if (typeof value.physicalErrorRate !== "number" || !Number.isFinite(value.physicalErrorRate) || value.physicalErrorRate < 0 || value.physicalErrorRate > MAX_ERROR_RATE) {
    throw new TypeError(`physicalErrorRate must be between 0 and ${MAX_ERROR_RATE}`);
  }
  if (!Number.isSafeInteger(value.seed) || value.seed < 0 || value.seed > MAX_SEED) {
    throw new TypeError(`seed must be an integer between 0 and ${MAX_SEED}`);
  }
  return {
    basis: value.basis,
    distance: value.distance,
    rounds: value.rounds,
    shots: value.shots,
    physicalErrorRate: Object.is(value.physicalErrorRate, -0) ? 0 : value.physicalErrorRate,
    seed: value.seed,
  };
}

export function validateQecExperiment({ request, facts, reference }) {
  const observations = [];
  const emit = (id, condition, detail) => observations.push(checked(id, condition, detail));
  const inputIssues = validateJsonWithSchema(request, requestSchema);
  emit("request.scope", inputIssues.length === 0, inputIssues.join("; ") || "Bounded rotated-surface-code memory request.");
  const artifactIssues = validateJsonWithSchema(facts, resultSchema);
  emit("artifact.schema", artifactIssues.length === 0, artifactIssues.join("; ") || "Structured result matches the declared schema.");
  if (inputIssues.length === 0 && artifactIssues.length === 0) {
    const normalizedRequest = { ...request, physicalErrorRate: request.physicalErrorRate === 0 ? 0 : request.physicalErrorRate };
    const { result, sampling } = facts;
    emit(
      "experiment.digest",
      facts.requestDigestVersion === "qec-binary64-v1"
        && facts.experimentDigest === experimentDigest(normalizedRequest)
        && isDeepStrictEqual(facts.experiment, normalizedRequest),
      "Input binding is recomputed with the declared binary64 digest.",
    );
    emit("experiment.seed-recorded", facts.experiment.seed === normalizedRequest.seed, "The artifact records the requested seed.");
    emit("experiment.task", facts.codeTask === `surface_code:rotated_memory_${normalizedRequest.basis}`, "Generated task agrees with the memory basis.");
    const bits = Buffer.from(sampling.failureBits, "base64");
    const padding = normalizedRequest.shots % 8;
    const packed = bits.length === Math.ceil(normalizedRequest.shots / 8)
      && bits.toString("base64") === sampling.failureBits
      && (padding === 0 || bits.at(-1) >> padding === 0);
    let failures = 0;
    for (const byte of bits) {
      for (let offset = 0; offset < 8; offset++) failures += (byte >> offset) & 1;
    }
    const countsMatch = packed && result.shots === normalizedRequest.shots && sampling.batchShots === normalizedRequest.shots
      && result.logicalErrors === failures && result.successfulShots === normalizedRequest.shots - failures;
    emit("counts.replayed", countsMatch, "Failures are independently counted from the packed per-shot record, including length and padding checks.");
    const expected = statistics(failures, normalizedRequest.shots);
    const close = (left, right) => Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) <= TOLERANCE;
    emit("logical-error-rate.replayed", countsMatch && close(result.logicalErrorRate, expected.logicalErrorRate), "Point estimate is failures / shots, tolerance 1e-15.");
    emit("standard-error.replayed", countsMatch && close(result.standardError, expected.standardError), "Binomial standard error is independently recomputed, tolerance 1e-15.");
    emit(
      "uncertainty.replayed",
      countsMatch && close(result.wilson95.low, expected.wilson95.low) && close(result.wilson95.high, expected.wilson95.high),
      "Wilson score 95% interval, z=1.959963984540054, tolerance 1e-15; not a Wald interval.",
    );
    for (const key of ["circuit", "detectorModel"]) {
      emit(`${key}.digest`, digest(facts[key].text) === facts[key].sha256, "SHA-256 is recomputed from the serialized scientific artifact.");
      observations.push(
        reference === undefined
          ? observe(`${key}.replayed`, "not_checked", "Requires independently regenerated Stim circuit and DEM.")
          : checked(
            `${key}.replayed`,
            Object.entries(reference[key] ?? {}).length > 0
              && ["sha256", "detectors", "observables", ...(key === "circuit" ? ["qubits"] : [])].every(
                (field) => facts[key][field] === reference[key]?.[field],
              ),
            "Regenerated from the original basis, distance, rounds and all four declared noise channels; no Tool code imported.",
          ),
      );
    }
    if (reference === undefined) {
      observations.push(observe("seed.replayed", "not_checked", "Requires the prepared Stim/PyMatching environment and the same machine/build/batch convention."));
    } else {
      const compatible = isDeepStrictEqual(reference.packages, facts.packages)
        && isDeepStrictEqual(reference.sampling?.runtime, sampling.runtime);
      observations.push(
        compatible
          ? checked(
            "seed.replayed",
            isDeepStrictEqual(reference.sampling, sampling)
              && reference.shots === normalizedRequest.shots
              && reference.logicalErrors === failures,
            "Fresh reference process regenerated, sampled and decoded the request; sample hashes and per-shot failures match.",
          )
          : observe("seed.replayed", "not_checked", "Package versions, machine or Stim implementation differ; exact replay is outside this recorded scope."),
      );
    }
    observations.push(
      normalizedRequest.physicalErrorRate === 0
        ? checked("zero-noise.invariant", countsMatch && failures === 0, "The noiseless memory experiment must have no logical failures.")
        : observe("zero-noise.invariant", "not_checked", "Not applicable to a nonzero noise experiment."),
    );
  }
  observations.push(observe("provenance.complete", "not_checked", "Execution does not bind Session events or materialize a Result Package; no Acceptance is derived."));
  return { schemaVersion: "1.0", observations };
}

const REPLAY_ENV = Object.freeze(["HOME", "PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "WINDIR"]);

function replayEnv(env = process.env) {
  return Object.fromEntries(REPLAY_ENV.filter((name) => env[name]).map((name) => [name, env[name]]));
}

export const qecMemoryExperiment = Object.freeze({
  id: "qec-memory",
  aliases: ["qec-memory-experiment"],
  capabilityId: "qec-memory-experiment",
  envId: "qec-memory-experiment",
  examplePath: "assets/examples/qec-zero-noise.json",
  inputSchema: requestSchema,

  normalizeRequest: normalizeQecRequest,

  async execute({ request, paths, env = process.env, platform = process.platform, arch = process.arch, signal, runProcess = runLocalJsonProcess }) {
    const normalized = normalizeQecRequest(request);
    const envSpec = await findEnvSpec(paths, "qec-memory-experiment");
    if (!envSpec) throw new Error("Missing bundled environment specification for qec-memory-experiment");
    const launch = await resolvePythonLaunch(paths, envSpec, "bridge", { env, platform, arch });
    const envStatus = await inspectEnvironment(paths, envSpec, { env, platform, arch });
    const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
    const facts = await runProcess({
      ...launch,
      cwd: projectDir,
      env: localComputeEnvironment({
        ...sanitizedEnv(env),
        UV_PROJECT_ENVIRONMENT: envStatus.cacheDir,
      }, paths.executionDefaults),
      input: { action: "experiment", request: normalized },
      signal,
      ...localComputeProcessOptions(paths.executionDefaults),
      label: "Stim/PyMatching runtime",
    });
    return {
      facts,
      environment: {
        runtime: "python",
        interpreter: envStatus.interpreter,
        cacheDir: envStatus.cacheDir,
        lockSha256: envSpec.lockSha256,
        packages: facts.packages,
        platform,
        arch,
      },
      summary: {
        codeTask: facts.codeTask,
        distance: normalized.distance,
        rounds: normalized.rounds,
        shots: facts.result.shots,
        physicalErrorRate: normalized.physicalErrorRate,
        logicalErrors: facts.result.logicalErrors,
        logicalErrorRate: facts.result.logicalErrorRate,
        standardError: facts.result.standardError,
        wilson95: facts.result.wilson95,
        experimentDigest: facts.experimentDigest,
      },
    };
  },

  async verify({
    request,
    facts,
    paths,
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    requestSha256,
    factsSha256,
    signal,
    offline = false,
    runProcess = runLocalJsonProcess,
    replayImplementation,
  }) {
    let reference;
    let replayUnavailableReason = null;
    const requestIssues = validateJsonWithSchema(request, requestSchema);
    if (requestIssues.length > 0) {
      replayUnavailableReason = "invalid_request";
    } else if (replayImplementation) {
      reference = await replayImplementation(request, signal);
    } else if (offline) {
      replayUnavailableReason = "offline_mode";
    } else {
      const envSpec = await findEnvSpec(paths, "qec-memory-experiment");
      if (!envSpec) {
        replayUnavailableReason = "missing_env_manifest";
      } else {
        const envStatus = await inspectEnvironment(paths, envSpec, { env, platform, arch });
        if (envStatus.state !== "prepared") {
          replayUnavailableReason = `environment_${envStatus.state}`;
        } else {
          try {
            const launch = await resolvePythonLaunch(paths, envSpec, "replay", { env, platform, arch });
            const cwd = path.join(paths.assetsRoot, envSpec.projectDir);
            reference = await runProcess({
              ...launch,
              cwd,
              env: localComputeEnvironment(replayEnv(env), paths.executionDefaults),
              input: request,
              signal,
              ...localComputeProcessOptions(paths.executionDefaults),
              label: "Independent QEC replay",
            });
          } catch (error) {
            if (signal?.aborted) throw error;
            replayUnavailableReason = error.message;
          }
        }
      }
    }
    const validation = validateQecExperiment({ request, facts, reference });
    if (replayUnavailableReason) {
      validation.observations.push(observe("replay.available", "not_checked", replayUnavailableReason));
    }
    const logicalErrors = facts?.result?.logicalErrors;
    const verdict = typeof logicalErrors !== "number"
      ? "unknown"
      : logicalErrors === 0
        ? "zero_observed_logical_errors"
        : "nonzero_observed_logical_errors";
    const requiredChecks = [
      "request.scope",
      "artifact.schema",
      "experiment.digest",
      "experiment.seed-recorded",
      "experiment.task",
      "counts.replayed",
      "logical-error-rate.replayed",
      "standard-error.replayed",
      "uncertainty.replayed",
      "circuit.digest",
      "circuit.replayed",
      "detectorModel.digest",
      "detectorModel.replayed",
      "seed.replayed",
      ...(request?.physicalErrorRate === 0 ? ["zero-noise.invariant"] : []),
    ];
    return buildVerifyOutput({
      experiment: "qec-memory",
      requestSha256,
      factsSha256,
      claim: {
        type: "rotated-surface-code-memory",
        verdict,
        logicalErrors: typeof logicalErrors === "number" ? logicalErrors : null,
        shots: typeof facts?.result?.shots === "number" ? facts.result.shots : null,
        wilson95: facts?.result?.wilson95 ?? null,
      },
      observations: validation.observations,
      independentReferenceUsed: reference !== undefined,
      requiredChecks,
      limitations: [...LIMITATIONS],
    });
  },
});
