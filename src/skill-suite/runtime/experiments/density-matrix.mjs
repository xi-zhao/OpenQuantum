import analysisSchema from "../../../../.agents/skills/quantum-information-audit/artifacts/state-analysis.schema.json" with { type: "json" };
import requestSchema from "../../../../.agents/skills/quantum-information-audit/inputs/request.schema.json" with { type: "json" };
import { normalizeAuditRequest } from "../../../../.agents/skills/quantum-information-audit/validators/state-math.mjs";
import { validateStateAnalysis } from "../../../../.agents/skills/quantum-information-audit/validators/validate-state-analysis.mjs";
import { validateJsonWithSchema } from "../../../../.agents/skill-contracts/src/shared.mjs";
import { buildVerifyOutput } from "../evidence.mjs";

const REQUIRED_CHECKS = Object.freeze([
  "request.schema",
  "artifact.schema",
  "request.scope",
  "state.digest",
  "state.hermitian",
  "state.trace-one",
  "state.positive-semidefinite",
  "state.toqito-density",
  "state.purity-replayed",
  "partial-transpose.replayed",
  "negativity.replayed",
]);

const LIMITATIONS = Object.freeze([
  "Independent verification runs in pure Node.js (zero Python dependencies) and replays Hermiticity, unit trace, PSD, purity, numerical rank, partial-transpose spectrum, and negativity.",
  "Verification does not invoke the Python toqito runtime; supply request.json and state-analysis facts.json produced by toqito (via oq prepare/exec quantum-information-audit) or an equivalent computation.",
  "Partial-transpose negativity certifies entanglement only across the selected bipartition and is not a universal separability criterion above 2x2 / 2x3 dimensions.",
]);

export const densityMatrixExperiment = Object.freeze({
  id: "density-matrix",
  aliases: ["quantum-information-audit", "toqito"],
  capabilityId: "quantum-information-audit",
  envId: null,
  examplePath: "assets/examples/density-matrix-bell-request.json",
  exampleResultPath: "assets/examples/density-matrix-bell-facts.json",
  inputSchema: requestSchema,

  normalizeRequest(raw) {
    return normalizeAuditRequest(raw);
  },

  async verify({ request, facts, requestSha256, factsSha256 }) {
    const requestIssues = validateJsonWithSchema(request, requestSchema);
    const artifactIssues = validateJsonWithSchema(facts, analysisSchema);
    const requestSchemaObs = {
      id: "request.schema",
      status: requestIssues.length === 0 ? "pass" : "fail",
      detail: requestIssues.length === 0
        ? "Request matches quantum-information-audit request.schema.json."
        : requestIssues.join("; "),
    };
    const artifactSchemaObs = {
      id: "artifact.schema",
      status: artifactIssues.length === 0 ? "pass" : "fail",
      detail: artifactIssues.length === 0
        ? "State analysis artifact matches state-analysis.schema.json."
        : artifactIssues.join("; "),
    };

    const claim = {
      type: "density-matrix-audit",
      verdict: facts?.state?.toqitoDensity === true
        ? "valid_density_matrix"
        : facts?.state?.toqitoDensity === false
          ? "invalid_density_matrix"
          : "unknown",
      purityReal: facts?.state?.purity?.real ?? null,
      negativity: facts?.partialTranspose?.negativity ?? null,
    };

    try {
      normalizeAuditRequest(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return buildVerifyOutput({
        experiment: "density-matrix",
        requestSha256,
        factsSha256,
        claim,
        observations: [
          requestSchemaObs,
          artifactSchemaObs,
          { id: "request.scope", status: "fail", detail: message },
        ],
        independentReferenceUsed: true,
        requiredChecks: REQUIRED_CHECKS,
        limitations: [...LIMITATIONS],
      });
    }

    if (requestIssues.length > 0 || artifactIssues.length > 0) {
      return buildVerifyOutput({
        experiment: "density-matrix",
        requestSha256,
        factsSha256,
        claim,
        observations: [requestSchemaObs, artifactSchemaObs],
        independentReferenceUsed: true,
        requiredChecks: REQUIRED_CHECKS,
        limitations: [...LIMITATIONS],
      });
    }

    let validation;
    try {
      validation = validateStateAnalysis({ request, analysis: facts });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return buildVerifyOutput({
        experiment: "density-matrix",
        requestSha256,
        factsSha256,
        claim,
        observations: [
          requestSchemaObs,
          artifactSchemaObs,
          { id: "state.replay", status: "fail", detail: message },
        ],
        independentReferenceUsed: true,
        requiredChecks: REQUIRED_CHECKS,
        limitations: [...LIMITATIONS],
      });
    }

    return buildVerifyOutput({
      experiment: "density-matrix",
      requestSha256,
      factsSha256,
      claim,
      observations: [requestSchemaObs, artifactSchemaObs, ...validation.observations],
      independentReferenceUsed: true,
      requiredChecks: REQUIRED_CHECKS,
      limitations: [...LIMITATIONS],
    });
  },
});
