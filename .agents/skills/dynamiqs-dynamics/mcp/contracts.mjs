import { nullable, referenceAwareResultSchema } from "../../../../src/lib/science-reference.mjs";
import { defineScienceTool, objectSchema, numberSchema, arraySchema } from "../../../../src/lib/bounded-science-mcp.mjs";
import request from "../schemas/request.schema.json" with { type: "json" };
import result from "../schemas/result.schema.json" with { type: "json" };
import observations from "../schemas/observations.schema.json" with { type: "json" };

// Preserve the bridge's transport bounds and required reference fields. The
// offline result schema also admits out-of-bounds evidence for diagnosis.
const populations = arraySchema(arraySchema(numberSchema(-0.001, 1.001), 3), 1);
export const definition = defineScienceTool({
  name: "simulate_dynamiqs_dynamics",
  description: "Simulate a driven amplitude-damped qubit, sweep drive amplitudes and differentiate the final excited-state population with Dynamiqs. Return independent Liouvillian observations on the requested grid. The additional SciPy reference is optional.",
  source: { name: "dynamiqs", version: "0.3.6", repository: "https://github.com/dynamiqs/dynamiqs", commit: "a49b30fe5cacb5cf7c1d981f2e7ed03b18e05318" },
  inputSchema: objectSchema(request.properties, request.required),
  resultSchema: referenceAwareResultSchema({
    ...result.properties, excitedPopulations: populations, referencePopulations: nullable(populations),
  }, ["referencePopulations", "finiteDifferenceGradients", "maxPopulationDeviation", "maxGradientDeviation"]),
  observationSchema: observations,
  preserveBridgeValidationStatus: true,
});
