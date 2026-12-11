import { defineScienceTool } from "../../../../src/lib/bounded-science-mcp.mjs";
import { checkCircuit } from "../../../../src/lib/candidate-circuit.mjs";
import requestSchema from "../schemas/request.schema.json" with { type: "json" };
import resultSchema from "../schemas/result.schema.json" with { type: "json" };
import observationSchema from "../schemas/observations.schema.json" with { type: "json" };

// These schemas are embedded in the MCP envelope, which owns their root.
const embedded = ({ $id: _id, $schema: _draft, ...schema }) => schema;

export const definition = defineScienceTool({
  name: "convert_qbraid_circuit",
  description: "Convert a structured unitary gate circuit between Qiskit and Cirq using a fixed qBraid conversion path. Export OpenQASM 2 with idle wires and attach independent q0-LSB full-unitary observations for bounded circuits with an enabled reference.",
  source: { name: "qBraid", version: "0.12.2", repository: "https://github.com/qBraid/qBraid" },
  inputSchema: embedded(requestSchema),
  resultSchema: embedded(resultSchema),
  observationSchema: embedded(observationSchema),
  checkInput: checkCircuit,
});
