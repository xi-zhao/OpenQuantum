import path from "node:path";
import {
  normalizeAuditRequest,
  normalizeVerificationRequest,
} from "../../../../.agents/skills/quantum-circuit-verification/core/request-contract.mjs";
import { independentReference } from "../../../../.agents/skills/quantum-circuit-verification/validators/independent-reference.mjs";
import { auditQcecAnalysis } from "../../../../.agents/skills/quantum-circuit-verification/validators/validate-qcec-analysis.mjs";
import requestSchema from "../../../../.agents/skills/quantum-circuit-verification/inputs/request.schema.json" with { type: "json" };
import analysisSchema from "../../../../.agents/skills/quantum-circuit-verification/artifacts/qcec-analysis.schema.json" with { type: "json" };
import { validateJsonWithSchema } from "../../../../.agents/skill-contracts/src/shared.mjs";
import { localComputeEnvironment, localComputeProcessOptions } from "../../../lib/local-compute-policy.mjs";
import { runLocalJsonProcess } from "../../../lib/local-json-process.mjs";
import { findEnvSpec } from "../catalog.mjs";
import { inspectEnvironment, resolvePythonLaunch } from "../env-store.mjs";
import { buildVerifyOutput } from "../evidence.mjs";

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
  "Accepts unitary OpenQASM 2 only; measurements, resets, classical control, and non-qelib1 includes are rejected.",
  "Independent Qiskit dense unitary replay is bounded to 8 qubits (and audited request scope to 16 qubits); larger circuits return incomplete/out_of_scope.",
  "Global phase equivalence is not interchangeable inside controlled subroutines without checking relative phase.",
]);

function sanitizedEnv(env = process.env) {
  return Object.fromEntries(ALLOWED_ENV.filter((name) => env[name]).map((name) => [name, env[name]]));
}

export const qcecExperiment = Object.freeze({
  id: "qcec",
  aliases: ["quantum-circuit-verification"],
  capabilityId: "quantum-circuit-verification",
  envId: "quantum-circuit-verification",
  examplePath: "assets/examples/qcec-phase-trap-standalone.json",
  inputSchema: requestSchema,

  normalizeRequest(raw) {
    const normalized = normalizeVerificationRequest(raw);
    return {
      circuitAOpenQasm2: normalized.circuitAOpenQasm2,
      circuitBOpenQasm2: normalized.circuitBOpenQasm2,
    };
  },

  async execute({ request, paths, env = process.env, platform = process.platform, arch = process.arch, signal, runProcess = runLocalJsonProcess }) {
    const normalized = normalizeVerificationRequest(request);
    const envSpec = await findEnvSpec(paths, "quantum-circuit-verification");
    if (!envSpec) throw new Error("Missing bundled environment specification for quantum-circuit-verification");
    const launch = await resolvePythonLaunch(paths, envSpec, "bridge", { env, platform, arch });
    const envStatus = await inspectEnvironment(paths, envSpec, { env, platform, arch });
    const projectDir = path.join(paths.assetsRoot, envSpec.projectDir);
    const result = await runProcess({
      ...launch,
      cwd: projectDir,
      env: localComputeEnvironment({
        ...sanitizedEnv(env),
        UV_PROJECT_ENVIRONMENT: envStatus.cacheDir,
      }, paths.executionDefaults),
      input: {
        action: "verify",
        circuitA: normalized.circuitAOpenQasm2,
        circuitB: normalized.circuitBOpenQasm2,
      },
      signal,
      ...localComputeProcessOptions(paths.executionDefaults),
      label: "MQT QCEC runtime",
    });
    const analysis = {
      schemaVersion: "1.0",
      artifactType: "qcec-analysis",
      packageVersion: result.packageVersion,
      inputs: structuredClone(normalized.summaries),
      result: {
        equivalence: result.equivalence,
        inputDigests: structuredClone(result.inputDigests),
        statistics: structuredClone(result.statistics),
        timeoutSeconds: result.timeoutSeconds,
      },
    };
    return {
      facts: analysis,
      environment: {
        runtime: "python",
        interpreter: envStatus.interpreter,
        cacheDir: envStatus.cacheDir,
        lockSha256: envSpec.lockSha256,
        packageVersion: result.packageVersion,
        platform,
        arch,
      },
      summary: {
        equivalence: result.equivalence,
        packageVersion: result.packageVersion,
        qubits: normalized.summaries.circuitA.qubits,
        checkSeconds: result.statistics?.checkSeconds ?? null,
        inputDigests: result.inputDigests,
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
    referenceImplementation,
  }) {
    // H1: Enforce complete qcec-analysis.schema.json contract before reference checks.
    const schemaIssues = validateJsonWithSchema(facts, analysisSchema);
    const schemaObservation = {
      id: "artifact.schema",
      status: schemaIssues.length === 0 ? "pass" : "fail",
      detail: schemaIssues.length === 0
        ? "QCEC analysis artifact matches strict qcec-analysis.schema.json (including complete statistics)."
        : schemaIssues.join("; "),
    };

    // M3: Out-of-scope requests (e.g. >16 qubits) return structured incomplete/out_of_scope (exit 3)
    // instead of crashing uncaught.
    try {
      normalizeAuditRequest(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return buildVerifyOutput({
        experiment: "qcec",
        requestSha256,
        factsSha256,
        claim: {
          type: "circuit-equivalence",
          verdict: facts?.result?.equivalence ?? "unknown",
        },
        observations: [
          schemaObservation,
          { id: "audit.scope", status: "not_checked", detail: `out_of_scope: ${message}` },
        ],
        independentReferenceUsed: false,
        requiredChecks: ["artifact.schema", "audit.scope"],
        limitations: [...LIMITATIONS],
      });
    }

    let reference;
    if (referenceImplementation) {
      reference = await referenceImplementation(request, signal);
    } else if (offline) {
      reference = { mode: "unavailable", reason: "offline_mode" };
    } else {
      const envSpec = await findEnvSpec(paths, "quantum-circuit-verification");
      if (!envSpec) {
        reference = { mode: "unavailable", reason: "missing_env_manifest" };
      } else {
        const envStatus = await inspectEnvironment(paths, envSpec, { env, platform, arch });
        if (envStatus.state !== "prepared") {
          reference = { mode: "unavailable", reason: `environment_${envStatus.state}` };
        } else {
          try {
            const launch = await resolvePythonLaunch(paths, envSpec, "reference", { env, platform, arch });
            const cwd = path.join(paths.assetsRoot, envSpec.projectDir);
            reference = await independentReference(request, signal, { runProcess, launch, cwd });
          } catch (error) {
            if (signal?.aborted) throw error;
            reference = { mode: "unavailable", reason: "reference_process_failed" };
          }
        }
      }
    }
    const audit = auditQcecAnalysis({ request, analysis: facts, reference });
    const independentReferenceUsed = Boolean(reference && reference.mode !== "unavailable");
    return buildVerifyOutput({
      experiment: "qcec",
      requestSha256,
      factsSha256,
      claim: {
        type: "circuit-equivalence",
        verdict: facts?.result?.equivalence ?? "unknown",
      },
      observations: [schemaObservation, ...audit.observations],
      independentReferenceUsed,
      requiredChecks: ["artifact.schema"],
      limitations: [...LIMITATIONS],
    });
  },
});
