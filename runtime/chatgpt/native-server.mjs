import { nativeAdapter } from "./native-adapter.mjs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { providerGroups, readCapabilities } from "./catalog.mjs";

// Shared definitions have no Harness registration or model runtime dependency.
const root = process.cwd();
process.env.OPENQUANTUM_PROJECT_ROOT = root;
const rawProjection = process.env.OPENQUANTUM_NATIVE_PROJECTION
  ? JSON.parse(process.env.OPENQUANTUM_NATIVE_PROJECTION)
  : {};
if (!rawProjection || typeof rawProjection !== "object" || Array.isArray(rawProjection)) {
  throw new Error("Invalid native projection configuration");
}
const projection = rawProjection;
if (projection.nativeToolDescriptions !== undefined) {
  if (!projection.nativeToolDescriptions || typeof projection.nativeToolDescriptions !== "object"
      || Array.isArray(projection.nativeToolDescriptions)
      || Object.values(projection.nativeToolDescriptions).some(value => typeof value !== "string")) {
    throw new Error("Invalid nativeToolDescriptions in projection");
  }
}
const host = projection.host === "desktop" ? "desktop" : "codex";
const baseProvider = providerGroups(await readCapabilities(root, { host }))
  .find((item) => item.key === process.argv[2] && item.kind === "native");
if (!baseProvider) throw new Error("Unknown native provider");
let provider = baseProvider;
if (Array.isArray(projection.tools)) {
  const declared = new Map(baseProvider.tools.map(tool => [tool.name, tool]));
  const seen = new Set();
  const selected = [];
  for (const name of projection.tools) {
    const tool = declared.get(name);
    if (!tool || seen.has(name)) throw new Error(`Undeclared or duplicate native tool in projection: ${name}`);
    seen.add(name);
    selected.push(tool);
  }
  provider = { ...baseProvider, tools: selected };
}
const adapter = await nativeAdapter(provider, root, {
  host,
  ...(projection.nativeToolDescriptions ? { nativeToolDescriptions: projection.nativeToolDescriptions } : {}),
});
const server = new Server({ name: "openquantum-native-adapter", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => adapter.listTools());
server.setRequestHandler(CallToolRequestSchema, (request, { signal }) => adapter.callTool(request.params, undefined, { signal }));
await server.connect(new StdioServerTransport());
