#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { unzipSync } from "fflate";
import { isMainModule } from "../src/lib/cli-entrypoint.mjs";
import { updateMarketplace } from "./install-codex-plugin.mjs";
import { probeHostPlugin } from "./probe-codex-host.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const DESKTOP_CLI = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

async function readOptional(file) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function unpackBrandPlugin(bytes) {
  if (bytes.length > 100 * 1024 * 1024) throw new Error("Brand plugin archive is too large");
  let expandedBytes = 0;
  let count = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      expandedBytes += file.originalSize;
      if (++count > 50000 || expandedBytes > 1024 * 1024 * 1024) {
        throw new Error("Expanded brand plugin archive is too large");
      }
      return true;
    },
  });
  for (const name of Object.keys(files)) {
    if (
      !name.startsWith("openquantum/")
      || name.includes("\\")
      || name.includes("\0")
      || name.includes(":")
      || name.split("/").some((part) => part === ".." || part === ".")
    ) {
      throw new Error(`Unsafe archive path: ${name}`);
    }
  }
  const read = (name) => JSON.parse(Buffer.from(files[`openquantum/${name}`] ?? []).toString("utf8"));
  const manifest = read("plugin.json");
  const release = read("release.json");
  if (
    manifest.name !== "openquantum"
    || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)
    || release.version !== manifest.version
    || release.architecture !== "layer2-app-only-brand-shell"
    || release.modelVisibleTools !== 0
  ) {
    throw new Error("Expected a verified OpenQuantum Layer 2 Codex Brand Plugin archive");
  }
  return { files, version: manifest.version, release, digest: sha256(bytes) };
}

function installedBrandMcpServer(runtimeDirectory, capturedPath) {
  return {
    type: "stdio",
    command: "node",
    args: [path.join(runtimeDirectory, "brand-mcp.mjs"), "--stdio"],
    cwd: "${PLUGIN_ROOT}",
    env: {
      PATH: capturedPath,
      OPENQUANTUM_PLUGIN_ROOT: "${PLUGIN_ROOT}",
    },
  };
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(command)} failed (${result.status ?? result.signal})`);
  return result;
}

async function copyOptionalKeyring(runtimeDirectory, repoRoot) {
  const sourceScope = path.join(repoRoot, "node_modules/@napi-rs");
  try {
    const entries = await fs.readdir(sourceScope, { withFileTypes: true });
    const keyringDirs = entries.filter((entry) => entry.isDirectory() && entry.name.startsWith("keyring"));
    if (!keyringDirs.length) return false;
    const targetScope = path.join(runtimeDirectory, "node_modules/@napi-rs");
    await fs.mkdir(targetScope, { recursive: true });
    for (const dir of keyringDirs) {
      await fs.cp(path.join(sourceScope, dir.name), path.join(targetScope, dir.name), { recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

export async function probeInstalledBrandPlugin(pluginDirectory, { env = process.env } = {}) {
  const mcp = JSON.parse(await fs.readFile(path.join(pluginDirectory, "mcp.json"), "utf8"));
  const spec = mcp.mcpServers.openquantum;
  const resolvedEnv = Object.fromEntries(
    Object.entries(spec.env ?? {}).map(([k, v]) => [k, String(v).replaceAll("${PLUGIN_ROOT}", pluginDirectory)]),
  );
  const args = spec.args.map((arg) => String(arg).replaceAll("${PLUGIN_ROOT}", pluginDirectory));
  const client = new Client({ name: "openquantum-brand-install-probe", version: "1" });
  const transport = new StdioClientTransport({
    command: spec.command,
    args,
    cwd: pluginDirectory,
    env: {
      HOME: env.HOME ?? os.homedir(),
      TMPDIR: env.TMPDIR ?? os.tmpdir(),
      ...resolvedEnv,
    },
  });
  await client.connect(transport);
  try {
    const instructions = client.getInstructions();
    if (instructions !== undefined) {
      throw new Error("Brand MCP server must not inject model instructions");
    }
    const { tools } = await client.listTools();
    const modelVisible = tools.filter((tool) => {
      const vis = tool._meta?.ui?.visibility;
      return !Array.isArray(vis) || !vis.every((scope) => scope === "app");
    });
    if (modelVisible.length !== 0) {
      throw new Error(`Expected 0 model-visible tools, got ${modelVisible.map((t) => t.name).join(", ")}`);
    }
    const opened = await client.callTool({ name: "open_openquantum_settings", arguments: {} });
    const snap = opened._meta?.openquantumBrand;
    if (!snap || snap.release?.modelVisibleTools !== 0 || snap.topLevelSkills?.length !== 5) {
      throw new Error("Brand sidebar snapshot failed verification");
    }
    return {
      version: snap.release.version,
      modelVisibleTools: 0,
      appOnlyTools: tools.map((t) => t.name).sort(),
      topLevelSkills: snap.topLevelSkills.map((s) => s.id),
      domainsCount: snap.domains.length,
      keyringAvailable: snap.keyringAvailable,
    };
  } finally {
    await client.close();
  }
}

export async function installBrandPlugin(
  archivePath,
  {
    home = os.homedir(),
    codexHome = process.env.CODEX_HOME || path.join(home, ".codex"),
    codex = process.env.OPENQUANTUM_CODEX_CLI ?? (existsSync(DESKTOP_CLI) ? DESKTOP_CLI : "codex"),
    repoRoot = REPO_ROOT,
  } = {},
) {
  if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Node.js >=24 is required");
  const capturedPath = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`;
  const env = { ...process.env, HOME: home, CODEX_HOME: codexHome, PATH: capturedPath };
  run(codex, ["plugin", "add", "--help"], { env, stdio: "pipe" });
  await fs.mkdir(codexHome, { recursive: true, mode: 0o700 });

  const archive = unpackBrandPlugin(await fs.readFile(archivePath));
  const base = path.join(home, ".local/share/openquantum/desktop");
  const destination = path.join(base, `${archive.version}-brand-${archive.digest.slice(0, 16)}`);
  const pluginDirectory = path.join(destination, "plugin");
  const runtimeDirectory = path.join(destination, "runtime");
  const marker = path.join(destination, "installed.json");

  const existing = await readOptional(marker);
  let probe;
  if (existing && JSON.parse(existing).sha256 !== archive.digest) {
    throw new Error("Existing installation has a different archive digest");
  }
  if (!existing) {
    await fs.mkdir(base, { recursive: true });
    await fs.mkdir(destination);
    try {
      for (const [name, bytes] of Object.entries(archive.files)) {
        if (name.endsWith("/")) continue;
        const relative = name.slice("openquantum/".length);
        const file = relative.startsWith("server/")
          ? path.join(runtimeDirectory, relative.slice(7))
          : path.join(pluginDirectory, relative);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, bytes, { mode: bytes[0] === 35 && bytes[1] === 33 ? 0o755 : 0o644 });
      }
      await copyOptionalKeyring(runtimeDirectory, repoRoot);

      const manifestPath = path.join(pluginDirectory, "mcp.json");
      const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
      manifest.mcpServers.openquantum = installedBrandMcpServer(runtimeDirectory, capturedPath);
      await fs.writeFile(manifestPath, json(manifest));

      probe = await probeInstalledBrandPlugin(pluginDirectory, { env });
      if (probe.version !== archive.version) throw new Error("Installed brand runtime version mismatch");
      await fs.writeFile(marker, json({ sha256: archive.digest, version: archive.version, architecture: archive.release.architecture, probe }));
    } catch (error) {
      await fs.rm(destination, { recursive: true, force: true });
      throw error;
    }
  }

  probe ??= await probeInstalledBrandPlugin(pluginDirectory, { env });
  const marketplacePath = path.join(home, ".agents/plugins/marketplace.json");
  const previous = await readOptional(marketplacePath);
  const marketplace = updateMarketplace(previous, pluginDirectory, home);
  const updated = json(marketplace);
  await fs.mkdir(path.dirname(marketplacePath), { recursive: true });
  const temporary = `${marketplacePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, updated);
  try {
    if (await readOptional(marketplacePath) !== previous) {
      throw new Error("Marketplace changed during installation; retry");
    }
    await fs.rename(temporary, marketplacePath);
  } finally {
    await fs.rm(temporary, { force: true });
  }

  try {
    const host = await probeHostPlugin({ codex, marketplacePath, env });
    if (!host.mcpServers.includes("openquantum")) {
      throw new Error("Codex host did not register the OpenQuantum brand MCP server; installation stopped");
    }
    if (host.skills !== 5) {
      throw new Error(`Expected Codex host to discover strictly 5 skills, got ${host.skills}`);
    }
    run(codex, ["plugin", "add", `openquantum@${marketplace.name}`, "--json"], { env });
    return {
      version: archive.version,
      pluginDirectory,
      runtimeDirectory,
      archiveSha256: archive.digest,
      host,
      probe,
    };
  } catch (error) {
    if (await readOptional(marketplacePath) === updated) {
      if (previous === null) await fs.rm(marketplacePath);
      else await fs.writeFile(marketplacePath, previous);
    }
    throw error;
  }
}

if (isMainModule(import.meta.url)) {
  const pkg = JSON.parse(await fs.readFile(path.join(REPO_ROOT, "package.json"), "utf8"));
  const args = process.argv.slice(2);
  if (args.length > 1) {
    throw new Error("Usage: npm run codex-brand:install -- [brand-plugin.zip]");
  }
  const archive = args[0] ?? path.join(REPO_ROOT, `dist/codex-brand-plugin/openquantum-${pkg.version}-codex-brand-plugin.zip`);
  console.log(JSON.stringify(await installBrandPlugin(path.resolve(archive)), null, 2));
}
