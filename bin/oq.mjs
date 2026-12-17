#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "../src/skill-suite/runtime/cli.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const BUILT_MODE_ROOT = process.env.OPENQUANTUM_SKILL_SUITE_ROOT
  ? path.resolve(process.env.OPENQUANTUM_SKILL_SUITE_ROOT)
  : path.join(REPO_ROOT, "dist/skills-suite/skills/oq-mode");

async function main() {
  const argv = process.argv.slice(2);
  const dashDash = argv.indexOf("--");
  const prePassthrough = dashDash >= 0 ? argv.slice(0, dashDash) : argv;
  const wantsHelp = argv.length === 0
    || argv[0] === "help"
    || prePassthrough.includes("--help")
    || prePassthrough.includes("-h");
  const needsBuiltSuite = !wantsHelp && argv[0] !== "uninstall";
  if (needsBuiltSuite) {
    const hasBuiltSuite = await fs.access(path.join(BUILT_MODE_ROOT, "assets/catalog.json")).then(() => true).catch(() => false);
    if (!hasBuiltSuite) {
      process.stderr.write(`${JSON.stringify({
        schemaVersion: 1,
        error: `Built OpenQuantum Skill Suite not found at ${BUILT_MODE_ROOT}. Run "npm run skill-suite:build" first.`,
        code: "SUITE_NOT_BUILT",
        exitCode: 1,
      })}\n`);
      process.exitCode = 1;
      return;
    }
  }
  process.exitCode = await runCli(argv, { skillRoot: BUILT_MODE_ROOT });
}

await main();
