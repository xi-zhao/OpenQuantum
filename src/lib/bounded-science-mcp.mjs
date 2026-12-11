import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import Ajv from "ajv";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { runLocalJsonProcess } from "./local-json-process.mjs";
import { preparedPythonLaunch } from "./prepared-python.mjs";
import { executionSchema } from "./science-execution.mjs";
import { localComputeEnvironment, localComputeProcessOptions } from "./local-compute-policy.mjs";

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");
export const objectSchema = (properties, required = Object.keys(properties)) => ({ type: "object", properties, required, additionalProperties: false });
export const numberSchema = (minimum, maximum, defaultValue) => ({ type: "number", minimum, maximum, ...(defaultValue === undefined ? {} : { default: defaultValue }) });
export const integerSchema = (minimum, maximum, defaultValue) => ({ ...numberSchema(minimum ?? -Number.MAX_SAFE_INTEGER, maximum ?? Number.MAX_SAFE_INTEGER, defaultValue), type: "integer" });
export const arraySchema = (items, minItems, maxItems) => ({ type: "array", items, minItems, maxItems });

// Strict stdio contracts only; Harness owns registration and lifecycle.
export function defineScienceTool({ name, description, source, inputSchema, resultSchema, observationSchema, preserveBridgeValidationStatus = false, checkInput = () => {} }) {
  inputSchema = { ...inputSchema, properties: { ...inputSchema.properties, execution: executionSchema } };
  const ajv = new Ajv({ allErrors: true, useDefaults: true, strict: false, strictNumbers: true });
  const validateInput = ajv.compile(inputSchema);
  const outputSchema = objectSchema({
    schemaVersion: { const: "1.0" },
    source: objectSchema(Object.fromEntries(Object.entries(source).map(([key, value]) => [key, { const: value }]))),
    input: inputSchema,
    inputSha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
    dependencyLockSha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
    result: resultSchema,
    scientificValidation: { const: "not_evaluated" },
    limitations: arraySchema({ type: "string", minLength: 1 }, 1, 12),
  });
  if (inputSchema.properties.referenceMode && resultSchema.properties.reference) {
    outputSchema.allOf = ["auto", "required", "skip"].map(mode => ({
      if: { properties: { input: { properties: { referenceMode: { const: mode } } } } },
      then: { properties: { result: { properties: { reference: { properties: { mode: { const: mode } } } } } } },
    }));
  }
  const compiler = new Ajv({ strict: false, strictNumbers: true, allErrors: true });
  const validateBridgeOutput = compiler.compile(outputSchema);
  const toolOutputSchema = observationSchema ? {
    ...outputSchema,
    properties: { ...outputSchema.properties, validation: observationSchema,
      scientificValidation: preserveBridgeValidationStatus ? outputSchema.properties.scientificValidation : { const: "observations_available" } },
    required: [...outputSchema.required, "validation"],
  } : outputSchema;
  const validateOutput = compiler.compile(toolOutputSchema);
  return {
    source, validateOutput, validateBridgeOutput,
    tool: { name, description, inputSchema, outputSchema: toolOutputSchema, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
    normalize(nameToCall, args) {
      if (nameToCall !== name) throw new Error(`Unknown tool: ${nameToCall}`);
      const value = structuredClone(args ?? {});
      if (!validateInput(value)) throw new Error(`Invalid input: ${ajv.errorsText(validateInput.errors)}`);
      checkInput(value);
      return value;
    },
  };
}

export async function serveScienceTool({ entrypoint, id, definition, definitions = [definition], runtime = "python", credentialEnvironment = [], launchFor, observeResult }) {
  const skillRoot = fileURLToPath(new URL("..", entrypoint));
  const projectRoot = path.resolve(skillRoot, "../../..");
  const lockFile = runtime === "julia" ? "Manifest.toml" : "uv.lock";
  const dependencyLockSha256 = sha256(await readFile(path.join(skillRoot, lockFile)));
  const allowed = ["HOME", "PATH", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "UV_CACHE_DIR", "UV_PYTHON_INSTALL_DIR", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "WINDIR", "OPENQUANTUM_COMPUTE_CACHE_ROOT"];
  // A trusted server entrypoint may name its own credential references. No
  // request-controlled environment names or credentials enter tool arguments.
  for (const name of credentialEnvironment) {
    if (!/^[A-Z][A-Z0-9_]*_(?:API_KEY|TOKEN|USERNAME|PASSWORD|CLIENT_ID|CLIENT_SECRET|ADDRESS|ENDPOINT|HOST|PORT)$/.test(name)) throw new Error("Invalid SDK credential environment name");
    allowed.push(name);
  }
  const env = localComputeEnvironment({
    ...Object.fromEntries(allowed.filter((key) => process.env[key]).map((key) => [key, process.env[key]])),
    UV_PROJECT_ENVIRONMENT: path.join(projectRoot, ".openquantum/python-envs", id),
    CARGO_HOME: path.join(projectRoot, ".openquantum/cargo-cache"),
    MPLCONFIGDIR: path.join(process.env.OPENQUANTUM_COMPUTE_CACHE_ROOT || path.join(projectRoot, ".openquantum/cache"), `${id}-matplotlib`),
    // Numba-backed SDKs must never cache beside the read-only prepared SDK.
    NUMBA_CACHE_DIR: path.join(process.env.OPENQUANTUM_COMPUTE_CACHE_ROOT || path.join(projectRoot, ".openquantum/cache"), `${id}-numba`),
    PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1", MPLBACKEND: "Agg",
    JULIA_NUM_PRECOMPILE_TASKS: "2", JULIA_PKG_PRECOMPILE_AUTO: "0",
    ...(process.env.OPENQUANTUM_JULIA_DEPOT_PATH ? { JULIA_DEPOT_PATH: process.env.OPENQUANTUM_JULIA_DEPOT_PATH } : {}),
  });
  const server = new Server({ name: `openquantum-${id}`, version: "0.1.0" }, { capabilities: { tools: {} } });
  let active;
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions.map(item => item.tool) }));
  server.setRequestHandler(CallToolRequestSchema, async (request, { signal }) => {
    let controller;
    try {
      const definition = definitions.find(item => item.tool.name === request.params.name);
      if (!definition) throw new Error("Unknown tool: " + request.params.name);
      const input = definition.normalize(request.params.name, request.params.arguments);
      if (active) throw new Error("This local capability is busy; retry when its current call completes");
      controller = new AbortController(); active = controller;
      const inputSha256 = sha256(JSON.stringify(input));
      const value = await runLocalJsonProcess({
        ...(launchFor ? await launchFor({ skillRoot, id, dependencyLockSha256, tool: request.params.name }) : runtime === "julia" ? {
          command: process.env.OPENQUANTUM_JULIA || "julia", args: ["--startup-file=no", `--project=${skillRoot}`, path.join(skillRoot, "mcp/bridge.jl")],
          notFoundMessage: "需要 Julia；请先运行 npm run capability:paper-tools:setup",
        } : await preparedPythonLaunch({ skillRoot, id, dependencyLockSha256 })),
        cwd: skillRoot, env: localComputeEnvironment(env, input.execution), input: { input, inputSha256, dependencyLockSha256, source: definition.source, ...(definitions.length > 1 ? { toolName: request.params.name } : {}) },
        signal: AbortSignal.any([signal, controller.signal].filter(Boolean)),
        ...localComputeProcessOptions(input.execution),
        label: id,
      });
      if (!(definition.validateBridgeOutput ?? definition.validateOutput)(value)
        || value.inputSha256 !== inputSha256 || value.dependencyLockSha256 !== dependencyLockSha256
        || !isDeepStrictEqual(value.input, input)) {
        throw new Error("Scientific bridge returned an invalid result or mismatched provenance");
      }
      // Trusted capability code may add observations after the raw bridge contract
      // and input binding have been checked. Both stages share cancellation.
      const output = observeResult ? { ...value,
        validation: await observeResult(value, AbortSignal.any([signal, controller.signal].filter(Boolean))),
        scientificValidation: definition.tool.outputSchema.properties.scientificValidation.const,
      } : value;
      if (!definition.validateOutput(output)) throw new Error("Scientific observations returned an invalid result");
      return { content: [{ type: "text", text: JSON.stringify(output) }], structuredContent: output };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: `${id}: ${error.message}` }] };
    } finally {
      if (controller === active) active = undefined;
    }
  });
  const abort = () => active?.abort();
  server.onclose = abort;
  process.stdin.once("end", abort);
  for (const event of ["SIGTERM", "SIGINT"]) process.once(event, () => { abort(); void server.close(); });
  await server.connect(new StdioServerTransport());
}
