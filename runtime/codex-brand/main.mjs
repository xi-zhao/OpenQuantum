#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { isMainModule } from "../../src/lib/cli-entrypoint.mjs";
import { createCredentialEntryServer, createOptionalKeyring } from "./credential-entry.mjs";
import { startBrandPreview } from "./preview.mjs";
import { createBrandMcpServer } from "./server.mjs";
import { createBrandState } from "./state.mjs";

export async function startBrandRuntime({
  mode = "stdio",
  serverDir = path.dirname(fileURLToPath(import.meta.url)),
  env = process.env,
  pluginRoot = env.OPENQUANTUM_PLUGIN_ROOT || path.resolve(serverDir, ".."),
} = {}) {
  if (mode !== "stdio" && mode !== "preview") {
    throw new Error("Use --stdio or --preview");
  }
  const skillRoot = path.join(pluginRoot, "skills", "openquantum-mode");
  const html = await fs.readFile(path.join(serverDir, "app.html"), "utf8");
  const release = JSON.parse(await fs.readFile(path.join(pluginRoot, "release.json"), "utf8"));
  const credentials = await createOptionalKeyring({
    ...(env.OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE ? { service: env.OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE } : {}),
  });
  // Only bind the loopback credential entry server when OS Keyring is actually available.
  const credentialServer = credentials.available
    ? await createCredentialEntryServer({ credentials })
    : null;
  const state = createBrandState({
    skillRoot,
    release,
    credentials,
    credentialServer,
    env,
  });

  try {
    if (mode === "stdio") {
      const server = createBrandMcpServer({ state, html, release });
      await server.connect(new StdioServerTransport());
      return {
        async close() {
          state.close();
          await server.close();
          if (credentialServer) await credentialServer.close();
        },
      };
    }
    const preview = await startBrandPreview({ state, html });
    return {
      url: preview.url,
      async close() {
        state.close();
        await preview.close();
        if (credentialServer) await credentialServer.close();
      },
    };
  } catch (error) {
    state.close();
    if (credentialServer) await credentialServer.close();
    throw error;
  }
}

if (isMainModule(import.meta.url)) {
  const mode = process.argv.includes("--stdio")
    ? "stdio"
    : process.argv.includes("--preview")
      ? "preview"
      : null;
  if (!mode) {
    console.error("Usage: brand-mcp.mjs --stdio | --preview");
    process.exitCode = 1;
  } else {
    const running = await startBrandRuntime({ mode });
    if (running.url) {
      console.error(`OpenQuantum Brand Sidebar preview: ${running.url}`);
    }
    let closing;
    const stop = () => {
      closing ??= running.close();
    };
    if (mode === "stdio") {
      process.stdin.on("end", stop);
    }
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.once(signal, stop);
    }
  }
}
