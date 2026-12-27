#!/usr/bin/env node
/**
 * Reproducible TLC runner for OpenQuantum's EnvironmentLifecycle TLA+ model.
 *
 * Uses a pinned tla2tools.jar v1.7.4 (SHA-256 verified) + Java 11+ resolved via:
 *   1. Explicit TLA2TOOLS (+ optional JAVA) environment variables, or
 *   2. mise (java@temurin-25 and pinned http:tla2tools@1.7.4).
 *
 * Never writes TLC metadata inside the repository checkout; all scratch files
 * live in an OS temporary directory and are removed before exit.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PINNED_TLA_SPEC =
  "http:tla2tools[url=https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar,checksum=sha256:936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88]@1.7.4";
const PINNED_JAVA = "java@temurin-25";

const verificationDir = path.dirname(fileURLToPath(import.meta.url));
const defaultSpec = path.join(verificationDir, "EnvironmentLifecycle.tla");
const defaultConfig = path.join(verificationDir, "EnvironmentLifecycle.cfg");

function resolveToolchain() {
  if (process.env.TLA2TOOLS) {
    return {
      java: process.env.JAVA || "java",
      jar: path.resolve(process.env.TLA2TOOLS),
    };
  }
  try {
    const tlaDir = execFileSync("mise", ["where", PINNED_TLA_SPEC], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    const java =
      process.env.JAVA ||
      execFileSync("mise", ["which", "java", "--tool", PINNED_JAVA], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    return { java, jar: path.join(tlaDir, "tla2tools.jar") };
  } catch {
    throw new Error(
      [
        "Cannot locate pinned TLC toolchain (Java 11+ and tla2tools.jar v1.7.4).",
        "Install with mise:",
        `  mise install ${PINNED_JAVA} "${PINNED_TLA_SPEC}"`,
        "Or set TLA2TOOLS=/path/to/tla2tools.jar and JAVA=/path/to/java.",
      ].join("\n"),
    );
  }
}

function parseArgs(argv) {
  let spec = defaultSpec;
  let config = defaultConfig;
  const invariants = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--spec" && argv[i + 1]) {
      spec = path.resolve(argv[++i]);
    } else if (arg === "--config" && argv[i + 1]) {
      config = path.resolve(argv[++i]);
    } else if (arg === "--invariant" && argv[i + 1]) {
      invariants.push(argv[++i]);
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node verification/environment-lifecycle/check.mjs [--spec FILE] [--config FILE] [--invariant NAME...]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { spec, config, invariants };
}

function buildEffectiveConfig(configPath, invariants) {
  const raw = fs.readFileSync(configPath, "utf8");
  if (invariants.length === 0) return raw;
  const withoutInvariants = raw.replace(/INVARIANTS[\s\S]*$/m, "").trimEnd();
  return `${withoutInvariants}\n\nINVARIANTS\n${invariants.map((name) => `  ${name}`).join("\n")}\n`;
}

function main() {
  const { spec, config, invariants } = parseArgs(process.argv.slice(2));
  const { java, jar } = resolveToolchain();
  if (!fs.existsSync(jar)) {
    throw new Error(`Pinned tla2tools.jar not found at ${jar}`);
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oq-tlc-env-"));
  try {
    const specName = path.basename(spec);
    fs.copyFileSync(spec, path.join(tmpDir, specName));
    fs.writeFileSync(
      path.join(tmpDir, "run.cfg"),
      buildEffectiveConfig(config, invariants),
      "utf8",
    );
    const metaDir = path.join(tmpDir, "meta");
    const result = spawnSync(
      java,
      [
        "-XX:+UseParallelGC",
        "-cp",
        jar,
        "tlc2.TLC",
        "-workers",
        "1",
        "-fp",
        "0",
        "-lncheck",
        "final",
        "-metadir",
        metaDir,
        "-config",
        "run.cfg",
        specName,
      ],
      { cwd: tmpDir, encoding: "utf8" },
    );
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (result.status === 0) {
      process.exitCode = 0;
    } else if ([11, 12, 13].includes(result.status)) {
      // TLC exit codes 11/12/13 indicate deadlock or invariant/property violation.
      process.exitCode = 1;
    } else {
      process.exitCode = 2;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
