import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildAcceptanceReport,
  loadCapability,
} from "../.agents/skill-contracts/index.mjs";
import { auditCapabilityPackages } from "../scripts/lib/capability-package-audit.mjs";
import { solveGroundState } from "../.agents/skills/quantum-ground-state/scripts/solve.mjs";
import { validateValidationBundle } from "../.agents/skills/quantum-ground-state/validators/validate-result.mjs";
import { computeReferenceAnalysis } from "../.agents/skills/quantum-information-audit/validators/state-math.mjs";
import {
  validateMaterializedStateAnalysis,
  validateStateAnalysis,
} from "../.agents/skills/quantum-information-audit/validators/validate-state-analysis.mjs";
import { normalizeVerificationRequest } from "../.agents/skills/quantum-circuit-verification/core/request-contract.mjs";
import {
  prepareQcecAnalysis,
  validateMaterializedQcec,
} from "../.agents/skills/quantum-circuit-verification/validators/validate-qcec-analysis.mjs";
import { numericalFixtures } from "./helpers/numerical-scientific-fixtures.mjs";
import { numericalFixtures as optimizationFixtures } from "./helpers/optimization-scientific-fixtures.mjs";
import { unitaryFixtures } from "./helpers/unitary-scientific-fixtures.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

function canonicalBytes(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function fileRef({ id, type, relativePath, value }) {
  const bytes = canonicalBytes(value);
  return {
    id,
    type,
    path: relativePath,
    mediaType: "application/json",
    bytes: Buffer.byteLength(bytes, "utf8"),
    sha256: createHash("sha256").update(bytes, "utf8").digest("hex"),
  };
}

function buildLoadedPackage({
  capability,
  profile,
  inputs,
  artifacts,
  sessionId = "provenance-failure-session",
  eventRange = { from: 5, to: 5 },
}) {
  const value = {
    schemaVersion: "1.1",
    packageId: `${capability.manifest.id}-provenance-fail`,
    capability: {
      id: capability.manifest.id,
      version: capability.manifest.version,
    },
    createdAt: "2026-08-14T00:00:00.000Z",
    executionRef: {
      sessionId,
      eventRange,
    },
    acceptanceProfile: {
      id: profile.id,
      version: profile.version,
      sha256: profile.sha256,
    },
    inputs,
    artifacts,
    provenance: {
      tools: [
        {
          id: `${capability.manifest.id}-fixture-tool`,
          version: capability.manifest.version,
          digest: "d".repeat(64),
        },
      ],
      environment: [
        {
          id: "node-runtime",
          version: process.version,
          digest: "e".repeat(64),
        },
      ],
      dependencies: capability.manifest.dependencies.map((dep) => ({ ...dep })),
    },
  };
  return {
    kind: "openquantum-result-package-v1.1",
    value,
    sourceDigest: createHash("sha256").update(canonicalBytes(value), "utf8").digest("hex"),
  };
}

function assertValidFailedAcceptance({ capability, resultPackage, validatorId, profile, validation }) {
  const provenance = validation.observations.find((item) => item.id === "provenance.complete");
  assert.ok(provenance, `${capability.manifest.id}: missing provenance.complete observation`);
  assert.equal(provenance.status, "fail", `${capability.manifest.id}: expected provenance.complete=fail`);
  assert.ok(
    typeof provenance.nextAction === "string" && provenance.nextAction.length > 0,
    `${capability.manifest.id}: provenance.complete=fail must include nextAction`,
  );
  const report = buildAcceptanceReport({
    capability,
    resultPackage,
    validatorId,
    profileId: profile.id,
    reportId: `${capability.manifest.id}-provenance-fail-report`,
    generatedAt: "2026-08-14T00:00:01.000Z",
    scopeMatch: validation.scopeMatch,
    observations: validation.observations,
    limitations: validation.limitations,
    statement: validation.statement,
  });
  assert.equal(report.status, "failed", `${capability.manifest.id}: central Builder must derive failed`);
  assert.equal(
    report.checks.find((check) => check.id === "provenance.complete")?.status,
    "fail",
  );
}

async function prepareScenarios() {
  const scenarios = [];

  {
    const capability = await loadCapability(path.join(projectRoot, ".agents/skills/quantum-ground-state"));
    const profileRef = capability.manifest.acceptanceProfiles[0];
    const profile = capability.acceptanceProfileDefinitions.get(profileRef.id);
    const request = JSON.parse(
      fs.readFileSync(
        path.join(projectRoot, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json"),
        "utf8",
      ),
    );
    const facts = solveGroundState(request);
    const inputs = [fileRef({ id: "ground-state-request", type: capability.manifest.input.id, relativePath: "input/request.json", value: request })];
    const artifacts = Object.values(facts).map((fact) =>
      fileRef({ id: fact.artifactType, type: fact.artifactType, relativePath: `artifacts/${fact.artifactType}.json`, value: fact }),
    );
    scenarios.push({
      id: "quantum-ground-state",
      capability,
      profile,
      validatorId: profileRef.validator,
      inputs,
      artifacts,
      validate: (resultPackage) =>
        validateValidationBundle({
          schemaVersion: "1.0",
          resultPackage: { kind: resultPackage.kind, value: resultPackage.value },
          profile,
          request,
          facts,
        }),
    });
  }

  {
    const capability = await loadCapability(path.join(projectRoot, ".agents/skills/quantum-information-audit"));
    const profileRef = capability.manifest.acceptanceProfiles[0];
    const profile = capability.acceptanceProfileDefinitions.get(profileRef.id);
    const request = {
      matrixReal: [
        [0.5, 0, 0, 0.5],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0.5, 0, 0, 0.5],
      ],
      subsystemDimensions: [2, 2],
      transposeSubsystems: [0],
    };
    const reference = computeReferenceAnalysis(request);
    const { densityByReplayedCriteria, ...state } = reference.state;
    const analysis = {
      ...reference,
      packageVersion: "1.3.1",
      state: { ...state, toqitoDensity: densityByReplayedCriteria },
    };
    const computationalValidation = validateStateAnalysis({ request, analysis });
    const inputs = [fileRef({ id: "density-matrix-request", type: capability.manifest.input.id, relativePath: "input/request.json", value: request })];
    const artifacts = [
      fileRef({ id: "state-analysis", type: "state-analysis", relativePath: "artifacts/state-analysis.json", value: analysis }),
      fileRef({ id: "validation-bundle", type: "validation-bundle", relativePath: "artifacts/validation-bundle.json", value: computationalValidation }),
    ];
    scenarios.push({
      id: "quantum-information-audit",
      capability,
      profile,
      validatorId: profileRef.validator,
      inputs,
      artifacts,
      validate: (resultPackage) =>
        validateMaterializedStateAnalysis({
          request,
          analysis,
          computationalValidation,
          resultPackage,
          profile,
        }),
    });
  }

  {
    const capability = await loadCapability(path.join(projectRoot, ".agents/skills/quantum-circuit-verification"));
    const profileRef = capability.manifest.acceptanceProfiles[0];
    const profile = capability.acceptanceProfileDefinitions.get(profileRef.id);
    const qasm = 'OPENQASM 2.0; include "qelib1.inc"; qreg q[1]; h q[0];';
    const request = { circuitAOpenQasm2: qasm, circuitBOpenQasm2: qasm };
    const summaries = normalizeVerificationRequest(request).summaries;
    const analysis = prepareQcecAnalysis(request, {
      schemaVersion: "1.0",
      scientificValidation: "observations_available",
      packageVersion: "3.10.0",
      inputs: summaries,
      result: {
        equivalence: "equivalent",
        timeoutSeconds: 0,
        inputDigests: { circuitA: summaries.circuitA.sha256, circuitB: summaries.circuitB.sha256 },
        statistics: { preprocessingSeconds: 0, checkSeconds: 0.001, performedSimulations: 0, performedInstantiations: 0, checkers: [] },
      },
    });
    const inputs = [fileRef({ id: "circuit-equivalence-request", type: capability.manifest.input.id, relativePath: "input/request.json", value: request })];
    const artifacts = [fileRef({ id: "qcec-analysis", type: "qcec-analysis", relativePath: "artifacts/qcec-analysis.json", value: analysis })];
    scenarios.push({
      id: "quantum-circuit-verification",
      capability,
      profile,
      validatorId: profileRef.validator,
      inputs,
      artifacts,
      validate: (resultPackage) =>
        validateMaterializedQcec({
          request,
          analysis,
          resultPackage,
          profile,
          referenceImplementation: async () => ({
            schemaVersion: "1.0",
            engine: { name: "qiskit", version: "2.5.2" },
            inputDigests: analysis.result.inputDigests,
            maxDenseQubits: 8,
            mode: "input-identity",
            qubits: 1,
            unitaryDomainChecked: true,
            strictResidual: 0,
            globalPhaseResidual: 0,
            phase: { real: 1, imag: 0 },
          }),
        }),
    });
  }

  const combinedSpecs = [
    ...numericalFixtures.map((spec) => ({ ...spec, artifactType: spec.id === "qec-memory-experiment" ? "memory-result" : "hamiltonian-result" })),
    ...optimizationFixtures
      .filter((spec, index, array) => array.findIndex((item) => item.id === spec.id) === index)
      .map((spec) => ({ ...spec, artifactType: spec.artifact })),
    ...unitaryFixtures.map((spec) => ({ ...spec, artifactType: spec.artifact })),
  ];

  for (const spec of combinedSpecs) {
    const capability = await loadCapability(path.join(projectRoot, ".agents/skills", spec.id));
    const profileRef = capability.manifest.acceptanceProfiles[0];
    const profile = capability.acceptanceProfileDefinitions.get(profileRef.id);
    const mod = await import(`../.agents/skills/${spec.id}/validators/validate-materialized.mjs`);
    const sample = spec.cases[0];
    const request = mod.normalizeAuditRequest(sample.request);
    const payload =
      spec.id === "qpanda-qubo"
        ? {
            ...structuredClone(sample.result),
            scientificValidation: "observations_available",
            validation: { schemaVersion: "1.0", observations: [{ id: "provenance.complete", status: "not_checked", detail: "Execution only." }] },
          }
        : structuredClone(sample[spec.key]);
    const inputs = [fileRef({ id: "experiment-request", type: capability.manifest.input.id, relativePath: "input/request.json", value: request })];
    const artifacts = [fileRef({ id: spec.artifactType, type: spec.artifactType, relativePath: `artifacts/${spec.artifactType}.json`, value: payload })];
    scenarios.push({
      id: spec.id,
      capability,
      profile,
      validatorId: profileRef.validator,
      inputs,
      artifacts,
      validate: (resultPackage) =>
        mod.validateMaterializedResult({
          request,
          [spec.key]: payload,
          resultPackage,
          profile,
          signal: new AbortController().signal,
          ...(sample.reference ? { referenceImplementation: async () => structuredClone(sample.reference) } : {}),
        }),
    });
  }

  return scenarios;
}

test("all 11 L3 capabilities reject non-increasing eventRange and produce valid failed Acceptance Reports", async () => {
  const audit = await auditCapabilityPackages({ projectRoot });
  assert.equal(audit.status, "pass", audit.issues.join("\n"));
  const declaredL3 = audit.packages.filter((pkg) => pkg.level === "L3").map((pkg) => pkg.id).sort();
  const scenarios = await prepareScenarios();
  assert.deepEqual(scenarios.map((item) => item.id).sort(), declaredL3);
  assert.ok(scenarios.length > 0);

  for (const scenario of scenarios) {
    const sameSeqPackage = buildLoadedPackage({
      capability: scenario.capability,
      profile: scenario.profile,
      inputs: scenario.inputs,
      artifacts: scenario.artifacts,
      eventRange: { from: 5, to: 5 },
    });
    const sameSeqValidation = await scenario.validate(sameSeqPackage);
    assertValidFailedAcceptance({
      capability: scenario.capability,
      resultPackage: sameSeqPackage,
      validatorId: scenario.validatorId,
      profile: scenario.profile,
      validation: sameSeqValidation,
    });

    const missingSessionPackage = buildLoadedPackage({
      capability: scenario.capability,
      profile: scenario.profile,
      inputs: scenario.inputs,
      artifacts: scenario.artifacts,
      sessionId: "",
      eventRange: { from: 5, to: 6 },
    });
    const missingSessionValidation = await scenario.validate(missingSessionPackage);
    const provenance = missingSessionValidation.observations.find(
      (item) => item.id === "provenance.complete",
    );
    assert.equal(provenance?.status, "fail", `${scenario.id}: empty sessionId must fail provenance.complete`);
    assert.ok(
      typeof provenance?.nextAction === "string" && provenance.nextAction.length > 0,
      `${scenario.id}: empty sessionId failure must include nextAction`,
    );

    const missingArtifactPackage = buildLoadedPackage({
      capability: scenario.capability,
      profile: scenario.profile,
      inputs: scenario.inputs,
      artifacts: [],
      eventRange: { from: 5, to: 6 },
    });
    if (scenario.id === "quantum-ground-state") {
      assert.throws(() => scenario.validate(missingArtifactPackage), /exactly one/);
    } else {
      const missingArtifactValidation = await scenario.validate(missingArtifactPackage);
      const missingProv = missingArtifactValidation.observations.find(
        (item) => item.id === "provenance.complete",
      );
      assert.equal(missingProv?.status, "fail", `${scenario.id}: missing artifact must fail provenance.complete`);
      assert.ok(
        typeof missingProv?.nextAction === "string" && missingProv.nextAction.length > 0,
        `${scenario.id}: missing artifact failure must include nextAction`,
      );
    }
  }
});
