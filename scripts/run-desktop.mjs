import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { recoverDesktopInstall } from "./lib/desktop-install-transaction.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
await recoverDesktopInstall(projectRoot);
const { prepareOpenQuantumHarnessHome } = await import("./lib/prepare-harness-home.mjs");
const { DESKTOP_SOURCE, requireDesktopBuild } = await import("./lib/desktop-source.mjs");
const { assertSelectedDesktopHome, verifyNativeDesktop } = await import("./lib/native-desktop.mjs");
const { loadProjectEnv } = await import("./lib/load-project-env.mjs");
const { desktopLaunchEnvironment } = await import("./lib/desktop-environment.mjs");
const { DESKTOP_MODEL_ROUTES } = await import("./lib/desktop-profile-bundle.mjs");
const args = process.argv.slice(2);
const allowedFlags = new Set(["--source", "--rebuild-extensions"]);
const isInfoFlag = args.length === 1 && ["--version", "--help"].includes(args[0]);
if (args.length && !isInfoFlag && !args.every(arg => allowedFlags.has(arg))) {
  throw new Error("Usage: npm run desktop -- [--source|--rebuild-extensions|--version|--help]");
}
const native = process.env.DSH_DESKTOP_EXECUTABLE || (process.platform === "darwin" ? "/Applications/DSH Desktop.app/Contents/MacOS/DSH Desktop" : path.join(process.env.LOCALAPPDATA || "", "Programs/DSH Desktop/DSH Desktop.exe"));
if (args[0] === "--version") {
  console.log(`OpenQuantum capability package; compatible original DSH Desktop ${DESKTOP_SOURCE.version}, Harness ${DESKTOP_SOURCE.harnessVersion}`);
} else if (args[0] === "--help") {
  console.log(`Install the original DSH Desktop ${DESKTOP_SOURCE.version}, then run npm run desktop. Set DSH_DESKTOP_EXECUTABLE for a custom installation. --source uses the pinned source build with the reviewed native menu extension. --rebuild-extensions forces extension rebuild.`);
} else {
  const source = args.includes("--source");
  const rebuildExtensions = args.includes("--rebuild-extensions") || process.env.OPENQUANTUM_REBUILD_EXTENSIONS === "1";
  if (!source && !existsSync(native)) throw new Error(`Install the original DSH Desktop ${DESKTOP_SOURCE.version}: https://github.com/anywhere-labs/dsh-desktop/releases/tag/v${DESKTOP_SOURCE.version}`);
  if (!source) await verifyNativeDesktop(native);
  const desktopArtifacts = path.join(projectRoot, "dist/desktop");
  if (!existsSync(path.join(desktopArtifacts, "app.html")) || !existsSync(path.join(desktopArtifacts, "capabilities.json"))) {
    const { buildChatgpt } = await import("./build-chatgpt.mjs");
    await buildChatgpt({ root: projectRoot, output: desktopArtifacts, host: "desktop" });
  }
  if (!existsSync(path.join(projectRoot, "dist/skills-suite/skills/oq-mode/SKILL.md"))) {
    const { buildSkillSuite } = await import("./build-skill-suite.mjs");
    await buildSkillSuite({ root: projectRoot, verify: false });
  }
  const executable = source ? process.execPath : native;
  const argv = source ? [path.join(await requireDesktopBuild(projectRoot), "lib/bin.js")] : [];
  const inherited = { ...process.env };
  loadProjectEnv(projectRoot);
  const harnessHome = process.env.DSH_HOME ?? path.join(projectRoot, ".openquantum", "dsh");
  await assertSelectedDesktopHome(harnessHome);
  await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop", rebuildExtensions });
  const environment = desktopLaunchEnvironment(projectRoot, await Promise.all([
    readFile(path.join(harnessHome, DESKTOP_MODEL_ROUTES), "utf8"),
    readFile(path.join(harnessHome, ".agent-presets/openquantum/agent.cordis.yml"), "utf8"),
  ]), inherited);
  const child = spawn(executable, argv, { cwd: harnessHome, stdio: "inherit", env: {
    ...environment, DSH_HOME: harnessHome, OPENQUANTUM_NODE_EXECUTABLE: process.execPath,
    PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`, DSH_TELEMETRY_DISABLED: process.env.DSH_TELEMETRY_DISABLED ?? "1",
  } });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
  child.once("error", error => { console.error(`DSH Desktop launch failed: ${error.message}`); process.exitCode = 1; });
  child.once("exit", (code, signal) => { process.exitCode = signal ? 1 : code ?? 1; });
}
