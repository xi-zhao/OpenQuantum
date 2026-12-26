#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule } from "../src/lib/cli-entrypoint.mjs";
import { installSkillSuite, uninstallSkillSuite } from "../src/skill-suite/runtime/installer.mjs";
import { buildSkillSuite } from "./build-skill-suite.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

function parseInstallerArgs(argv) {
  const options = { hosts: [], targetDir: null, uninstall: false, dryRun: false, skipBuild: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--uninstall") options.uninstall = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--no-build") options.skipBuild = true;
    else if (arg === "--host") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) throw new Error("Flag --host requires a value");
      options.hosts.push(next);
      i += 1;
    } else if (arg.startsWith("--host=")) {
      const val = arg.slice(7);
      if (!val) throw new Error("Flag --host requires a non-empty value");
      options.hosts.push(val);
    } else if (arg === "--target") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) throw new Error("Flag --target requires a value");
      options.targetDir = next;
      i += 1;
    } else if (arg.startsWith("--target=")) {
      const val = arg.slice(9);
      if (!val) throw new Error("Flag --target requires a non-empty value");
      options.targetDir = val;
    } else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`Unknown flag: ${arg}`);
  }
  return options;
}

if (isMainModule(import.meta.url)) {
  const options = parseInstallerArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      "Usage: node scripts/install-skill-suite.mjs [--host codex|claude|opencode|antigravity|cursor|auto|all] [--target <dir>] [--uninstall] [--no-build] [--dry-run]\n",
    );
    process.exit(0);
  }
  if (options.uninstall) {
    const result = await uninstallSkillSuite({
      hosts: options.hosts,
      targetDir: options.targetDir,
      dryRun: options.dryRun,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const skillsOut = path.join(REPO_ROOT, "dist/skills-suite/skills");
    if (!options.skipBuild) {
      await buildSkillSuite({ root: REPO_ROOT, verify: true });
    }
    const result = await installSkillSuite({
      sourceSkillsRoot: skillsOut,
      hosts: options.hosts,
      targetDir: options.targetDir,
      dryRun: options.dryRun,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }
}
