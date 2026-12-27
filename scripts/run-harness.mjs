import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { prepareOpenQuantumHarnessHome } from "./lib/prepare-harness-home.mjs";
import { loadProjectEnv } from "./lib/load-project-env.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const harnessBin = path.join(
  projectRoot,
  "node_modules",
  "@deepseek-ai",
  "dsh",
  "lib",
  "bin.js",
);
loadProjectEnv(projectRoot);
const harnessHome = process.env.DSH_HOME ?? path.join(projectRoot, ".openquantum", "dsh");
let skillSuiteDir = process.env.OPENQUANTUM_SKILL_SUITE_DIR;
if (
  !process.argv.includes("--dump-config")
  && !process.argv.includes("--help")
  && !skillSuiteDir
  && !existsSync(path.join(projectRoot, "dist/skills-suite/skills/oq-mode/SKILL.md"))
) {
  const { buildSkillSuite } = await import("./build-skill-suite.mjs");
  try {
    await buildSkillSuite({ root: projectRoot, verify: false });
  } catch (error) {
    if (error?.code !== "EACCES" && error?.code !== "EROFS") throw error;
    const fallbackRoot = path.join(harnessHome, "skills-suite");
    if (!existsSync(path.join(fallbackRoot, "skills/oq-mode/SKILL.md"))) {
      await buildSkillSuite({ root: projectRoot, outputRoot: fallbackRoot, verify: false });
    }
    skillSuiteDir = path.join(fallbackRoot, "skills");
  }
}
await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot });

const child = spawn(
  process.execPath,
  [harnessBin, "web", ...process.argv.slice(2)],
  {
    cwd: projectRoot,
    env: {
      ...process.env,
      DSH_HOME: harnessHome,
      ...(skillSuiteDir ? { OPENQUANTUM_SKILL_SUITE_DIR: skillSuiteDir } : {}),
      DSH_TELEMETRY_DISABLED: process.env.DSH_TELEMETRY_DISABLED ?? "1",
    },
    stdio: "inherit",
  },
);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => child.kill(signal));
}

child.once("error", (error) => {
  console.error(`Failed to start DeepSeek Harness: ${error.message}`);
  process.exitCode = 1;
});

child.once("exit", (code, signal) => {
  if (signal) {
    process.exitCode = 1;
    return;
  }

  process.exitCode = code ?? 1;
});
