#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { readDefaultCapabilityContractChecks } from "./lib/capability-tool-contract.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const { values } = parseArgs({ options: { "exclude-top-level": { type: "boolean" } } });
const checks = readDefaultCapabilityContractChecks({ projectRoot, excludeTopLevel: values["exclude-top-level"] });

process.stdout.write(
  `Running ${checks.length} policy-declared capability contract checks\n`,
);
if (checks.length > 0) {
  const result = spawnSync(process.execPath, ["--test", ...checks], {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
