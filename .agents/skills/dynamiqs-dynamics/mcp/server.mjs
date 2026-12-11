import { serveScienceTool } from "../../../../src/lib/bounded-science-mcp.mjs";
import { definition } from "./contracts.mjs";
import { observeResult } from "../validators/validate-result.mjs";

await serveScienceTool({
  entrypoint: import.meta.url, id: "dynamiqs-dynamics", definition,
  observeResult: (value, signal) => observeResult({ request: value.input, result: value.result }, signal),
});
