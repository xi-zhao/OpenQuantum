import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { isMainModule } from "../../../../src/lib/cli-entrypoint.mjs";
import { checkGates, near, phaseComparison, tolerance } from "../../../../src/lib/independent-quantum-math.mjs";
import requestSchema from "../schemas/request.schema.json" with { type: "json" };
import resultSchema from "../schemas/result.schema.json" with { type: "json" };
import { parseQasm2 } from "./qasm2.mjs";
import { maxDenseQubits, qasmUnitary, requestUnitary } from "./unitaries.mjs";

const ajv = new Ajv2020({ strict: true, useDefaults: true });
const checkRequest = ajv.compile(requestSchema);
const checkResult = ajv.compile(resultSchema);

export function validateResult(bundle) {
  // Apply the same public defaults to a copy so callers can also audit raw requests.
  const input = structuredClone(bundle?.request);
  const result = bundle?.result;
  const observations = [];
  function check(id, ok, detail, observed) {
    observations.push({ id, status: ok ? "pass" : "fail", detail, ...(observed ? { observed } : {}) });
  }
  function finish(reason) {
    if (reason) {
      for (const id of ["conversion.direction", "reference.policy", "qasm.structure", "wires.preserved", "unitary.equivalence", "unitary.claims"]) {
        if (!observations.some(item => item.id === id)) observations.push({ id, status: "not_checked", detail: reason });
      }
    }
    observations.push({ id: "provenance.complete", status: "not_checked", detail: "Only execution-time observations are available." });
    return { schemaVersion: "1.0", observations };
  }

  let validInput = checkRequest(input);
  let inputDetail = validInput ? "Structured gates and wire indices match the request contract." : ajv.errorsText(checkRequest.errors);
  if (validInput) {
    try { checkGates(input.numQubits, input.gates); }
    catch (error) { validInput = false; inputDetail = error.message; }
  }
  check("request.schema", validInput, inputDetail);
  const validResult = checkResult(result);
  check("artifact.schema", validResult, validResult ? "Conversion result matches the versioned contract." : ajv.errorsText(checkResult.errors));
  if (!validInput || !validResult) return finish("A valid request and result are required for matrix comparison.");

  const [source, target] = input.direction.split("-to-");
  const route = result.conversionPath;
  const directionMatches = result.direction === input.direction && route.length === 3
    && route[0] === source && route[1] === "qasm2" && route[2] === target;
  check("conversion.direction", directionMatches, `Reported direction and path must match ${source} → qasm2 → ${target}.`);

  const expectedReference = input.referenceMode === "required" || (input.referenceMode === "auto" && input.numQubits <= 8);
  const computed = result.reference.status === "computed";
  const policyMatches = input.referenceMode === result.reference.mode && computed === expectedReference;
  check("reference.policy", policyMatches, "The reported mode and execution of the SDK reference must match the request.");

  let program;
  try { program = parseQasm2(result.openQasm2); }
  catch (error) {
    check("qasm.structure", false, error.message);
    return finish("A complete supported unitary OpenQASM 2 program is required.");
  }
  check("qasm.structure", true, "Parsed the complete program, including gate arity, angles and ordered wire operands.");
  const wiresMatch = input.numQubits === result.numQubits && input.numQubits === program.numQubits;
  check("wires.preserved", wiresMatch, "Requested, reported and declared Hilbert-space widths must agree, including idle wires.", {
    requestedWidth: input.numQubits, reportedWidth: result.numQubits, qasmWidth: program.numQubits,
  });
  if (!wiresMatch) return finish("The wire counts disagree.");
  if (input.referenceMode === "skip") return finish("The caller explicitly skipped equivalence checking.");
  if (input.numQubits > maxDenseQubits) return finish(`Dense audit covers up to ${maxDenseQubits} qubits.`);
  if (!computed || !policyMatches) return finish("The SDK reference was omitted or its policy disagrees with the request.");

  const comparison = phaseComparison(requestUnitary(input.numQubits, input.gates), qasmUnitary(program));
  const dimension = 2 ** input.numQubits;
  const traceRatio = comparison.overlap / dimension;
  const equivalent = comparison.maxError <= tolerance && near(traceRatio, 1);
  check("unitary.equivalence", equivalent, "Compared every matrix entry after global phase alignment and computed |Tr(U_req† U_qasm)| / dimension.", {
    // Roundoff can lift the measured overlap a few ulps above its exact upper bound.
    dimension, normalizedTraceOverlap: Math.min(1, traceRatio), maxPhaseAdjustedDiff: comparison.maxError,
  });
  // The bridge takes a maximum over intermediate SDK operators AND the parsed export.
  // The observable export error is a lower bound on that maximum, up to roundoff.
  const claimsMatch = result.independentEquivalent === equivalent
    && result.independentEquivalent === (result.maxUnitaryDeviation <= tolerance)
    && comparison.maxError <= result.maxUnitaryDeviation + 1e-12;
  check("unitary.claims", claimsMatch, "The SDK flag must agree with the independent result and its reported maximum. That maximum must cover the export error within 1e-12.");
  return finish();
}

if (isMainModule(import.meta.url)) {
  const validation = validateResult(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log(JSON.stringify(validation, null, 2));
  if (validation.observations.some(item => item.status === "fail")) process.exitCode = 1;
}
