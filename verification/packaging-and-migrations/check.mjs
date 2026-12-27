#!/usr/bin/env node
/**
 * Reproducible TLC runner for OpenQuantum's Packaging and Migration models:
 *   - PluginInstaller           (F03: scripts/install-codex-plugin.mjs + src/skill-suite/runtime/installer.mjs)
 *   - ManagedHomeFiles          (F04: scripts/lib/managed-home-files.mjs, desktop-profile-bundle.mjs, openmaic-ui-source.mjs)
 *   - StagedPublishAndMigration (F05 + F06: desktop migrations, cc-connect, learning data, pinned source, desktop payload/install, sdk-source)
 *
 * Uses pinned tla2tools.jar v1.7.4 (SHA-256 verified) + Java 11+.
 * Never writes TLC metadata inside the repository checkout.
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
const MODELS = {
  installer: {
    name: "PluginInstaller",
    spec: path.join(verificationDir, "PluginInstaller.tla"),
    config: path.join(verificationDir, "PluginInstaller.cfg"),
  },
  home: {
    name: "ManagedHomeFiles",
    spec: path.join(verificationDir, "ManagedHomeFiles.tla"),
    config: path.join(verificationDir, "ManagedHomeFiles.cfg"),
  },
  staged: {
    name: "StagedPublishAndMigration",
    spec: path.join(verificationDir, "StagedPublishAndMigration.tla"),
    config: path.join(verificationDir, "StagedPublishAndMigration.cfg"),
  },
};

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
  let model = "all";
  let spec = null;
  let config = null;
  const invariants = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--model" && argv[i + 1]) {
      model = argv[++i];
    } else if (arg === "--spec" && argv[i + 1]) {
      spec = path.resolve(argv[++i]);
    } else if (arg === "--config" && argv[i + 1]) {
      config = path.resolve(argv[++i]);
    } else if (arg === "--invariant" && argv[i + 1]) {
      invariants.push(argv[++i]);
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node verification/packaging-and-migrations/check.mjs [--model installer|home|staged|all] [--spec FILE] [--config FILE] [--invariant NAME...]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { model, spec, config, invariants };
}

function buildEffectiveConfig(configPath, invariants) {
  const raw = fs.readFileSync(configPath, "utf8");
  if (invariants.length === 0) return raw;
  const withoutInvariants = raw.replace(/INVARIANTS[\s\S]*$/m, "").trimEnd();
  return `${withoutInvariants}\n\nINVARIANTS\n${invariants.map((name) => `  ${name}`).join("\n")}\n`;
}

function runTlc({ java, jar, spec, config, invariants }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "oq-tlc-pkg-mig-"));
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
    if (result.status === 0) return 0;
    if ([11, 12, 13].includes(result.status)) return 1;
    return 2;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function main() {
  const { model, spec, config, invariants } = parseArgs(process.argv.slice(2));
  const { java, jar } = resolveToolchain();
  if (!fs.existsSync(jar)) {
    throw new Error(`Pinned tla2tools.jar not found at ${jar}`);
  }
  if (spec) {
    if (model !== "all" && !MODELS[model]) {
      throw new Error(`Unknown --model "${model}". Use "installer", "home", "staged", or "all".`);
    }
    const cfg = config ?? (model !== "all" ? MODELS[model].config : MODELS.installer.config);
    process.exitCode = runTlc({ java, jar, spec, config: cfg, invariants });
    return;
  }
  const targets =
    model === "all"
      ? [MODELS.installer, MODELS.home, MODELS.staged]
      : [MODELS[model]];
  if (!targets[0]) {
    throw new Error(`Unknown --model "${model}". Use "installer", "home", "staged", or "all".`);
  }
  let worst = 0;
  for (const target of targets) {
    console.log(`=== TLC: ${target.name} ===`);
    const rc = runTlc({ java, jar, spec: target.spec, config: target.config, invariants });
    if (rc > worst) worst = rc;
  }
  process.exitCode = worst;
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
