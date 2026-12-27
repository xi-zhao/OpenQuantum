import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainModule } from "./cli-entrypoint.mjs";
import { locateSdkRuntime } from "./sdk-access.mjs";

const DEFAULT_KEYCHAIN_SERVICE = "org.openquantum.codex-plugin";

function realHomeDir() {
  try { return os.userInfo().homedir || os.homedir(); } catch { return os.homedir(); }
}

export function resolvePasqalRuntimeConfig(env = process.env, realHome = realHomeDir(), defaultService = DEFAULT_KEYCHAIN_SERVICE) {
  const rawService = typeof env.OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE === "string"
    ? env.OPENQUANTUM_PLUGIN_CREDENTIAL_SERVICE.trim()
    : "";
  // Treat unset, whitespace-only, or any case variant of the production Keychain
  // service name as default production Keychain access: pin policy, settings,
  // Python root, and HOME/USERPROFILE strictly to the real OS user account.
  const usingDefaultKeychain = !rawService || rawService.toLowerCase() === defaultService.toLowerCase();
  const defaultDirectory = path.join(realHome, ".openquantum/plugins/codex");
  const defaultCodexHome = path.join(realHome, ".codex");
  const directory = usingDefaultKeychain
    ? defaultDirectory
    : (env.OPENQUANTUM_PLUGIN_SETTINGS_HOME || defaultDirectory);
  const codexHome = usingDefaultKeychain
    ? defaultCodexHome
    : (env.CODEX_HOME || defaultCodexHome);
  const pinnedEnv = { ...env };
  delete pinnedEnv.OPENQUANTUM_PYTHON_ENV_ROOT;
  if (usingDefaultKeychain) {
    pinnedEnv.HOME = realHome;
    pinnedEnv.USERPROFILE = realHome;
  }
  return {
    usingDefaultKeychain,
    credentialService: usingDefaultKeychain ? defaultService : rawService,
    directory,
    codexHome,
    environment: pinnedEnv,
  };
}

// Copied only into the Pasqal Skill. The host owns invocation and approval;
// the fixed runtime entry resolves credentials without returning them to it.
if (isMainModule(import.meta.url)) {
  const pluginRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGTERM", cancel); process.once("SIGINT", cancel);
  try {
    const root = await locateSdkRuntime(pluginRoot);
    const { runPasqalWorkflow } = await import(pathToFileURL(path.join(root, "src/settings/codex/pasqal-workflow.mjs")));
    const { createBackend } = await import(pathToFileURL(path.join(root, "runtime/chatgpt/backend.mjs")));
    const { Settings } = await import(pathToFileURL(path.join(root, "src/settings/codex/application.mjs")));
    const { Environments } = await import(pathToFileURL(path.join(root, "src/settings/codex/environments.mjs")));
    const { Credentials, DEFAULT_CREDENTIAL_SERVICE } = await import(pathToFileURL(path.join(root, "src/settings/codex/credentials.mjs")));
    const resolved = resolvePasqalRuntimeConfig(process.env, realHomeDir(), DEFAULT_CREDENTIAL_SERVICE);
    const credentials = new Credentials({ service: resolved.credentialService });
    const environments = new Environments({ root, directory: resolved.directory, environment: resolved.environment });
    const settings = new Settings({ backend: await createBackend({ root }), directory: resolved.directory, codexHome: resolved.codexHome, environments, skillRoot: path.join(pluginRoot, "skills") });
    const result = await runPasqalWorkflow(process.argv.slice(2), { root, pluginRoot, directory: resolved.directory, settings, credentials, environments, signal: controller.signal });
    process.stdout.write(result.stdout); process.stderr.write(result.stderr); process.exitCode = result.exitCode;
  } catch (error) {
    process.stderr.write(`${error.message}\n`); process.exitCode = 1;
  } finally {
    process.removeListener("SIGTERM", cancel); process.removeListener("SIGINT", cancel);
  }
}
