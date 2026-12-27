import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainModule } from "./cli-entrypoint.mjs";

function realHomeDir() {
  try { return os.userInfo().homedir || os.homedir(); } catch { return os.homedir(); }
}

// Copied into each generated Skill's scripts/. The installed MCP manifest is
// authoritative both in the archive and after the installer splits out runtime/.
export async function locateSdkRuntime(pluginRoot) {
  const mcpPath = path.join(pluginRoot, "mcp.json");
  const mcpStat = await fs.lstat(mcpPath);
  if (!mcpStat.isFile() || mcpStat.isSymbolicLink()) throw new Error("Invalid OpenQuantum MCP manifest");
  const manifest = JSON.parse(await fs.readFile(mcpPath, "utf8"));
  const entry = manifest.mcpServers?.openquantum?.args?.[0];
  if (typeof entry !== "string" || entry.includes("\0")) throw new Error("OpenQuantum runtime location is missing");
  const expanded = entry.replaceAll("${PLUGIN_ROOT}", pluginRoot);
  if (!path.isAbsolute(expanded)) throw new Error("Unsupported OpenQuantum runtime location");
  const normalized = path.resolve(expanded);
  const expectedSuffix = path.join(path.sep, "runtime", "chatgpt", "main.mjs");
  if (!normalized.endsWith(expectedSuffix)) throw new Error("Unsupported OpenQuantum runtime location");
  const realEntry = await fs.realpath(normalized);
  if (!realEntry.endsWith(expectedSuffix)) throw new Error("Unsupported OpenQuantum runtime location");
  const root = path.resolve(path.dirname(realEntry), "../..");
  const pkgPath = path.join(root, "package.json");
  const pkgStat = await fs.lstat(pkgPath);
  if (!pkgStat.isFile() || pkgStat.isSymbolicLink()) throw new Error("Invalid OpenQuantum runtime manifest");
  const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
  if (pkg.name !== "openquantum-codex-plugin") throw new Error("Not an OpenQuantum plugin runtime");
  return root;
}

if (isMainModule(import.meta.url)) {
  try {
    const pluginRoot = fileURLToPath(new URL("../../../", import.meta.url));
    const root = await locateSdkRuntime(pluginRoot);
    const { sdkCli } = await import(pathToFileURL(path.join(root, "src/lib/sdk-access.mjs")));
    const { Environments } = await import(pathToFileURL(path.join(root, "src/settings/codex/environments.mjs")));
    const realHome = realHomeDir();
    const defaultDirectory = path.join(realHome, ".openquantum/plugins/codex");
    const defaultCodexHome = path.join(realHome, ".codex");
    const activeDirectory = process.env.OPENQUANTUM_PLUGIN_SETTINGS_HOME || defaultDirectory;
    const activeCodexHome = process.env.CODEX_HOME || defaultCodexHome;
    const manager = new Environments({ root, directory: activeDirectory });
    const args = process.argv.slice(2);
    if (args[0] === "inspect") {
      const { createBackend } = await import(pathToFileURL(path.join(root, "runtime/chatgpt/backend.mjs")));
      const { Settings, skillEnabled } = await import(pathToFileURL(path.join(root, "src/settings/codex/application.mjs")));
      const backend = await createBackend({ root });
      const id = path.basename(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
      const checkPolicy = async (directory, codexHome) => {
        const settings = new Settings({ backend, environments: manager, directory, codexHome, skillRoot: path.join(pluginRoot, "skills") });
        const { config, codex } = await settings.read();
        if (!skillEnabled(codex, id, settings.skillRoot) || !settings.sdkAllowed(config, codex, args[1])) {
          throw new Error("用户已禁止此 Skill 或关联的 Tool/MCP；不能通过 SDK 绕过。");
        }
      };
      await checkPolicy(activeDirectory, activeCodexHome);
      if (path.resolve(activeDirectory) !== path.resolve(defaultDirectory) || path.resolve(activeCodexHome) !== path.resolve(defaultCodexHome)) {
        await checkPolicy(defaultDirectory, defaultCodexHome);
      }
    }
    const value = await sdkCli(root, args, { environment: manager.environment });
    if (args[0] === "inspect") {
      const record = await manager.read(args[1]);
      const environment = manager.values(args[1], record);
      value.dashboard = await manager.status(args[1], { groups: value.selectedGroups ?? [] });
      value.setup = { tool: "prepare_openquantum_skill", sdkId: args[1], ...(value.selectedGroups ? { dependencyGroups: value.selectedGroups } : {}), effect: "workspace-write-and-download", note: "执行需要时准备；检查与定位本身不安装。" };
      if (value.run) value.run.environment = { ...environment, ...value.run.environment };
    }
    console.log(JSON.stringify(value, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
