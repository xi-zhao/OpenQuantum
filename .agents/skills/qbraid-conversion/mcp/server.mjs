import { serveScienceTool } from "../../../../src/lib/bounded-science-mcp.mjs";
import { validateResult } from "../validators/validate-result.mjs";
import { definition } from "./contracts.mjs";

await serveScienceTool({
  entrypoint: import.meta.url,
  id: "qbraid-conversion",
  definition,
  observeResult: value => validateResult({ request: value.input, result: value.result }),
});
