import { createHash } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

export const OPENER = "open_openquantum_settings";
export const LEGACY_OPENER = "open_openquantum";
export const SETTINGS_TOOL = "openquantum_settings";
const LEGACY_UI_URI = "ui://openquantum/workbench.html";
const SETTINGS_UI_URI = /^ui:\/\/openquantum\/settings\/[a-f0-9]{64}\.html$/;

export const ICON = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="24" cy="24" rx="21" ry="8" transform="rotate(45 24 24)"/><ellipse cx="24" cy="24" rx="21" ry="8" transform="rotate(-45 24 24)"/><circle cx="24" cy="24" r="3" fill="currentColor"/></svg>').toString("base64")}`;

// Strict schema forbidding any plaintext secret/token/password fields over MCP.
const SETTINGS_ACTION_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["snapshot", "prohibition.set", "config.update", "env.inspect", "env.prepare", "credential.open", "credential.remove"],
    },
    id: { type: "string", maxLength: 128 },
    prohibited: { type: "boolean" },
    cacheDir: { type: ["string", "null"], maxLength: 2048 },
    computeThreads: { type: ["integer", "null"], minimum: 1, maximum: 64 },
    computeTimeoutMs: { type: ["integer", "null"], minimum: 0, maximum: 3600000 },
    field: { type: "string", maxLength: 128 },
  },
  required: ["action"],
  additionalProperties: false,
});

const ALLOWED_KEYS = new Set(Object.keys(SETTINGS_ACTION_SCHEMA.properties));

export function settingsResourceUri(html) {
  return `ui://openquantum/settings/${createHash("sha256").update(html).digest("hex")}.html`;
}

export function validateActionInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("设置参数必须为对象");
  }
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`不允许的设置字段: ${key}`);
    }
  }
  return input;
}

// App-Only MCP server: zero model-visible tools and zero model instructions.
// All scientific execution runs through Layer 1 explicit skills and oq.mjs.
export function createBrandMcpServer({ state, html, release }) {
  const uiUri = settingsResourceUri(html);
  const server = new Server(
    {
      name: "openquantum",
      version: release?.version ?? "0.0.0",
      icons: [{ src: ICON, mimeType: "image/svg+xml" }],
    },
    {
      capabilities: { tools: {}, resources: {} },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: OPENER,
        title: "OpenQuantum",
        description: "Open the OpenQuantum brand sidebar for skills, cached environments, prohibitions, and local keyring status.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        icons: [{ src: ICON, mimeType: "image/svg+xml" }],
        _meta: {
          ui: { resourceUri: uiUri, visibility: ["app"] },
          "openai/ui": { entrypoints: [{ type: "global" }] },
        },
      },
      {
        name: SETTINGS_TOOL,
        title: "OpenQuantum Brand Control",
        description: "App-only control bridge for the OpenQuantum sidebar UI. Never pass plaintext credentials.",
        inputSchema: SETTINGS_ACTION_SCHEMA,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        _meta: {
          ui: { resourceUri: uiUri, visibility: ["app"] },
        },
      },
    ],
  }));

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{ uri: uiUri, name: "OpenQuantum", mimeType: RESOURCE_MIME_TYPE }],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (!SETTINGS_UI_URI.test(params.uri) && params.uri !== LEGACY_UI_URI) {
      throw new Error("Unknown resource");
    }
    return {
      contents: [
        {
          uri: params.uri,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false },
            "openai/ui": { preferredDisplayMode: "fullscreen", availableDisplayModes: ["fullscreen"] },
          },
        },
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      if (params.name === OPENER || params.name === LEGACY_OPENER) {
        const value = await state.snapshot();
        return { content: [], _meta: { openquantumBrand: value } };
      }
      if (params.name === SETTINGS_TOOL) {
        const clean = validateActionInput(params.arguments);
        const value = await state.handleAction(clean);
        return { content: [], _meta: { openquantumBrand: value } };
      }
      throw new Error(`Unknown app-only tool: ${params.name}`);
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
      };
    }
  });

  return server;
}
