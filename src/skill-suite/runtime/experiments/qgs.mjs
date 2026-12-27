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

const EXACT_SECTOR_REF_TOLERANCE_HARTREE = 1e-9;

function floatToDyadic(value) {
  if (!Number.isFinite(value)) throw new RangeError(`Non-finite Hamiltonian coefficient: ${value}`);
  if (value === 0) return { mantissa: 0n, exponent: 0 };
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const sign = (bits >> 63n) === 1n ? -1n : 1n;
  const expBits = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  if (expBits === 0) {
    return { mantissa: sign * frac, exponent: -1074 };
  }
  return { mantissa: sign * ((1n << 52n) | frac), exponent: expBits - 1023 - 52 };
}

function bigIntSqrtFloor(n) {
  if (n < 0n) throw new RangeError("Square root of negative BigInt");
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

function applyPauliBasis(pauli, basisIndex) {
  let outputIndex = basisIndex;
  let phase = 1n;
  for (let qubit = 0; qubit < 2; qubit += 1) {
    const op = pauli[qubit];
    const bitMask = 1 << (1 - qubit);
    const bit = (outputIndex & bitMask) === 0 ? 0 : 1;
    if (op === "Z") {
      if (bit === 1) phase = -phase;
    } else if (op === "X") {
      outputIndex ^= bitMask;
    }
  }
  return { outputIndex, phase };
}

// Exact arbitrary-precision dyadic-rational 2x2 Hamming-weight=1 sector reference.
// Cancels huge opposing Pauli coefficients (e.g. 1e16*II + IZ + 1e16*ZZ) exactly
// with zero binary64 catastrophic cancellation or full-Hamiltonian tolerance inflation.
export function computeExactRationalSectorGroundEnergy(terms) {
  if (!Array.isArray(terms) || terms.length === 0) return null;
  const dyadics = terms.map((term) => ({
    pauli: term.pauli,
    ...floatToDyadic(term.coefficient),
  }));
  let minExp = 0;
  for (const item of dyadics) {
    if (item.mantissa !== 0n && item.exponent < minExp) minExp = item.exponent;
  }
  const matrix = Array.from({ length: 4 }, () => [0n, 0n, 0n, 0n]);
  for (const item of dyadics) {
    if (item.mantissa === 0n) continue;
    const scaled = item.mantissa << BigInt(item.exponent - minExp);
    for (let col = 0; col < 4; col += 1) {
      const { outputIndex: row, phase } = applyPauliBasis(item.pauli, col);
      matrix[row][col] += scaled * phase;
    }
  }
  // Sector indices are |01> (1) and |10> (2).
  const a = matrix[1][1];
  const b = matrix[1][2];
  const c = matrix[2][1];
  const d = matrix[2][2];
  const hermitian = b === c;
  const leakageZero = matrix[1][0] === 0n && matrix[1][3] === 0n
    && matrix[2][0] === 0n && matrix[2][3] === 0n
    && matrix[0][1] === 0n && matrix[3][1] === 0n
    && matrix[0][2] === 0n && matrix[3][2] === 0n;
  // 2 * E0 * 2^(-minExp) = (a + d) - sqrt((a - d)^2 + (2b)^2)
  // Scale inside sqrt by 2^(2 * EXTRA_BITS) for >30 digits precision.
  const EXTRA_BITS = 120n;
  const diff = a - d;
  const twoB = 2n * b;
  const radicand = (diff * diff + twoB * twoB) << (2n * EXTRA_BITS);
  const rootScaled = bigIntSqrtFloor(radicand);
  const twoE0Scaled = ((a + d) << EXTRA_BITS) - rootScaled;
  // E0 = twoE0Scaled * 2^(minExp - 1 - Number(EXTRA_BITS))
  const totalShift = minExp - 1 - Number(EXTRA_BITS);
  // Convert exact scaled integer to IEEE-754 number without intermediate overflow.
  const sign = twoE0Scaled < 0n ? -1 : 1;
  const absVal = twoE0Scaled < 0n ? -twoE0Scaled : twoE0Scaled;
  let groundEnergyHartree = 0;
  if (absVal > 0n) {
    const bitLen = absVal.toString(2).length;
    const keepBits = 56;
    const shiftRight = Math.max(0, bitLen - keepBits);
    const top = Number(absVal >> BigInt(shiftRight));
    groundEnergyHartree = sign * top * (2 ** (totalShift + shiftRight));
  }
  return {
    groundEnergyHartree,
    hermitian,
    leakageZero,
  };
}

export const qgsExperiment = Object.freeze({
  id: "qgs",
  aliases: ["quantum-ground-state"],
  capabilityId: "quantum-ground-state",
  envId: null,
  examplePath: "assets/examples/qgs-normal.json",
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
    const extraObservations = [];

    // H1: Enforce full strict artifact schema before numerical validation.
    let schemaOk = true;
    let schemaDetail = "Facts object matches all strict QGS artifact schemas (including Hartree energy units).";
    try {
      validateFacts(facts);
    } catch (error) {
      schemaOk = false;
      schemaDetail = error instanceof Error ? error.message : String(error);
    }
    extraObservations.push({
      id: "artifact.schema",
      status: schemaOk ? "pass" : "fail",
      detail: schemaDetail,
    });

    // H1: Enforce cross-artifact physical identity (hamiltonianDigest agreement).
    const specDigest = facts?.problemSpec?.hamiltonianDigest;
    const refDigest = facts?.exactReference?.hamiltonianDigest;
    const manifestDigest = facts?.hamiltonianManifest?.hamiltonianDigest;
    const digestsMatch = typeof specDigest === "string"
      && specDigest.length === 64
      && specDigest === refDigest
      && specDigest === manifestDigest;
    extraObservations.push({
      id: "artifact.hamiltonian-digest-consistent",
      status: digestsMatch ? "pass" : "fail",
      detail: digestsMatch
        ? "problemSpec, hamiltonianManifest, and exactReference share the same Hamiltonian SHA-256."
        : `Hamiltonian digest mismatch across artifacts (problemSpec=${specDigest}, exactReference=${refDigest}, manifest=${manifestDigest}).`,
    });

    const validation = validateGroundStateComputation({
      profile,
      request,
      facts,
    });

    // C1: Exact BigInt dyadic-rational sector reference defeats catastrophic cancellation
    // (e.g. 1e16*II + IZ + 1e16*ZZ) and full-Hamiltonian tolerance inflation.
    const terms = request?.hamiltonian?.terms;
    let exactRationalUsed = false;
    if (Array.isArray(terms) && terms.length > 0) {
      const exactRef = computeExactRationalSectorGroundEnergy(terms);
      if (exactRef) {
        exactRationalUsed = true;
        const reportedExact = facts?.exactReference?.groundEnergyHartree;
        const reportedVqe = facts?.groundStateResult?.energyHartree;
        const exactDiff = typeof reportedExact === "number" && Number.isFinite(reportedExact)
          ? Math.abs(reportedExact - exactRef.groundEnergyHartree)
          : Number.POSITIVE_INFINITY;
        const vqeDiff = typeof reportedVqe === "number" && Number.isFinite(reportedVqe)
          ? Math.abs(reportedVqe - exactRef.groundEnergyHartree)
          : Number.POSITIVE_INFINITY;
        const maxEnergyError = profile.checks?.find((c) => c.id === "vqe.energy-accuracy")?.threshold ?? 0.0016;

        extraObservations.push({
          id: "sector.exact-rational-reference",
          status: exactRef.hermitian && exactRef.leakageZero && exactDiff <= EXACT_SECTOR_REF_TOLERANCE_HARTREE ? "pass" : "fail",
          detail: `Exact dyadic-rational sector E0=${exactRef.groundEnergyHartree} Ha vs reported exactReference=${reportedExact} Ha (|diff|=${exactDiff}, limit=${EXACT_SECTOR_REF_TOLERANCE_HARTREE}).`,
        });
        extraObservations.push({
          id: "sector.exact-rational-vqe-accuracy",
          status: vqeDiff <= maxEnergyError ? "pass" : "fail",
          detail: `Reported VQE E=${reportedVqe} Ha vs exact dyadic-rational sector E0=${exactRef.groundEnergyHartree} Ha (|diff|=${vqeDiff}, limit=${maxEnergyError} Ha).`,
        });
      }
    }

    const observations = [...extraObservations, ...validation.observations];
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
      observations,
      independentReferenceUsed: exactRationalUsed,
      requiredChecks: [
        "artifact.schema",
        "artifact.hamiltonian-digest-consistent",
        "sector.exact-rational-reference",
        "sector.exact-rational-vqe-accuracy",
      ],
      limitations: [...LIMITATIONS],
    });
  },
});
