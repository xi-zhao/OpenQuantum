import {
  requireSolveAndValidateRequest,
  SOLVE_AND_VALIDATE_INPUT_SCHEMA,
  trustedAcceptanceProfile,
  validateFacts,
} from "../../../../.agents/skills/quantum-ground-state/core/contracts.mjs";
import { solveGroundState } from "../../../../.agents/skills/quantum-ground-state/scripts/solve.mjs";
import { validateGroundStateComputation } from "../../../../.agents/skills/quantum-ground-state/validators/validate-result.mjs";
import { buildVerifyOutput } from "../evidence.mjs";

const LIMITATIONS = Object.freeze([
  "Only the declared fixed-hamming-weight=1 sector of a two-qubit real Pauli Hamiltonian is solved and verified.",
  "The supplied Pauli Hamiltonian is not derived or validated from molecular geometry.",
  "Noise, finite shots, physical hardware, excited states, and QAOA are outside this experiment.",
]);

export const qgsExperiment = Object.freeze({
  id: "qgs",
  aliases: ["quantum-ground-state"],
  capabilityId: "quantum-ground-state",
  envId: null,
  inputSchema: SOLVE_AND_VALIDATE_INPUT_SCHEMA.properties.request,

  normalizeRequest(raw) {
    return requireSolveAndValidateRequest({ request: raw });
  },

  async execute({ request }) {
    const facts = validateFacts(solveGroundState(request));
    const ground = facts.groundStateResult;
    const exact = facts.exactReference;
    return {
      facts,
      environment: {
        runtime: "node",
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        lockSha256: null,
      },
      summary: {
        requestId: facts.problemSpec.requestId,
        vqeEnergyHartree: ground.energyHartree,
        exactEnergyHartree: exact.groundEnergyHartree,
        absoluteErrorHartree: Math.abs(ground.energyHartree - exact.groundEnergyHartree),
        absoluteErrorMilliHartree: Math.abs(ground.energyHartree - exact.groundEnergyHartree) * 1000,
        converged: ground.converged,
        terminationReason: ground.terminationReason,
        evaluationCount: ground.evaluationCount,
      },
    };
  },

  async verify({ request, facts, requestSha256, factsSha256 }) {
    const profile = trustedAcceptanceProfile();
    const validation = validateGroundStateComputation({
      profile,
      request,
      facts,
    });
    const converged = Boolean(facts?.groundStateResult?.converged);
    return buildVerifyOutput({
      experiment: "qgs",
      requestSha256,
      factsSha256,
      claim: {
        type: request?.claim || "sector-ground-energy-of-supplied-hamiltonian",
        verdict: converged ? "converged_sector_ground_state" : "unconverged_vqe",
        vqeEnergyHartree: facts?.groundStateResult?.energyHartree ?? null,
        exactEnergyHartree: facts?.exactReference?.groundEnergyHartree ?? null,
      },
      observations: validation.observations,
      independentReferenceUsed: true,
      limitations: [...LIMITATIONS],
    });
  },
});
