import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  binary64RequestDigest,
  computeReferenceAnalysis,
  normalizeAuditRequest,
  REQUEST_DIGEST_VERSION,
} from "../../../.agents/skills/quantum-information-audit/validators/state-math.mjs";
import { ALGORITHM_GROUPS } from "../../lib/algorithm-environment.mjs";
import { readSdkLibraries } from "../../lib/sdk-access.mjs";

// Matches scripts/setup-paper-tools.mjs ABI overrides for older Python packages.
const PYTHON_VERSION_OVERRIDES = Object.freeze({
  "mrmustard-optics": "3.11",
  "mindquantum-differentiable": "3.11",
  "qcover-optimization": "3.10",
  "pychemiq-chemistry": "3.10",
  "qcompute-simulation": "3.10",
  "netqasm-network": "3.10",
  "spinqit-simulation": "3.10",
  "qutrunk-simulation": "3.10",
});

// Matches scripts/setup-paper-tools.mjs native wheel platform support matrices.
const PLATFORM_OVERRIDES = Object.freeze({
  "cudaq-simulation": ["linux-x64", "linux-arm64", "darwin-arm64"],
  "mimiq-simulation": ["darwin-arm64", "linux-x64", "win32-x64"],
});

// Bundled deterministic runtime scripts for strict-contract experiments.
const BUNDLED_EXPERIMENT_SCRIPTS = Object.freeze({
  "quantum-circuit-verification": {
    bridge: { source: "mcp/bridge.py", target: "bridge.py" },
    reference: { source: "validators/reference.py", target: "reference.py" },
  },
  "qec-memory-experiment": {
    bridge: { source: "mcp/bridge.py", target: "bridge.py" },
    replay: { source: "validators/replay.py", target: "replay.py" },
  },
});

// SDKs intentionally NOT bundled as standalone pure uv/Julia locks:
// - GPL-3.0-only wrapper (mitiq-error-mitigation)
// - Native/custom post-install steps (pairinteraction-rydberg DB, qpanda-qubo native C++ build)
// - Separate Lean 4 template bundled under lean-verify/assets/lean/
// - sourceProject / native C++ builds (handled in repo setup-sdk.mjs)
const EXCLUDED_FROM_LOCK_BUNDLE = new Set([
  "mitiq-error-mitigation",
  "pairinteraction-rydberg",
  "qpanda-qubo",
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function isBundleableSdk(sdk) {
  if (EXCLUDED_FROM_LOCK_BUNDLE.has(sdk.id)) return false;
  if (sdk.language === "lean" || sdk.language === "native" || sdk.nativeProject) return false;
  if (sdk.sourceProject) return false;
  return sdk.language === "python" || sdk.language === "julia";
}

export async function buildEnvAssets({ root, modeOutputDir }) {
  const assetsRoot = path.join(modeOutputDir, "assets");
  const scriptsRoot = path.join(modeOutputDir, "scripts");
  await fs.mkdir(path.join(assetsRoot, "python"), { recursive: true });
  await fs.mkdir(path.join(assetsRoot, "envs"), { recursive: true });
  await fs.mkdir(path.join(assetsRoot, "examples"), { recursive: true });
  await fs.mkdir(scriptsRoot, { recursive: true });

  await fs.copyFile(
    path.join(root, "src/lib/check_python_install.py"),
    path.join(assetsRoot, "python/check_python_install.py"),
  );
  await fs.copyFile(
    path.join(root, ".agents/skills/quantum-sdk-workbench/references/evidence.py"),
    path.join(scriptsRoot, "evidence.py"),
  );

  const sdkLibraries = await readSdkLibraries(root);
  const environments = {};

  for (const sdk of sdkLibraries) {
    if (!isBundleableSdk(sdk)) continue;
    const isJulia = sdk.language === "julia";
    const sourceRel = sdk.id === "quantum-algorithms"
      ? "examples/quantum-algorithms"
      : `.agents/skills/${sdk.id}`;
    const sourceRoot = path.join(root, sourceRel);
    const targetRoot = path.join(assetsRoot, "envs", sdk.id);
    await fs.mkdir(targetRoot, { recursive: true });

    const manifestFile = isJulia ? "Project.toml" : "pyproject.toml";
    const lockFile = isJulia ? "Manifest.toml" : "uv.lock";
    const manifestBytes = await fs.readFile(path.join(sourceRoot, manifestFile));
    const lockBytes = await fs.readFile(path.join(sourceRoot, lockFile));
    await fs.writeFile(path.join(targetRoot, manifestFile), manifestBytes);
    await fs.writeFile(path.join(targetRoot, lockFile), lockBytes);

    const scriptMap = {};
    const extraScripts = BUNDLED_EXPERIMENT_SCRIPTS[sdk.id] ?? null;
    if (extraScripts) {
      for (const [key, item] of Object.entries(extraScripts)) {
        await fs.copyFile(path.join(sourceRoot, item.source), path.join(targetRoot, item.target));
        scriptMap[key] = item.target;
      }
    }

    environments[sdk.id] = {
      id: sdk.id,
      language: sdk.language,
      pythonVersion: isJulia ? null : (sdk.pythonVersion ?? PYTHON_VERSION_OVERRIDES[sdk.id] ?? "3.12"),
      juliaVersion: isJulia ? (sdk.juliaVersion ?? "1.12.7") : null,
      projectDir: `envs/${sdk.id}`,
      manifestFile,
      lockFile,
      lockSha256: sha256(lockBytes),
      manifestSha256: sha256(manifestBytes),
      modules: sdk.modules,
      platforms: PLATFORM_OVERRIDES[sdk.id] ?? null,
      ...(sdk.id === "quantum-algorithms"
        ? {
            groups: [...ALGORITHM_GROUPS],
            groupImplications: { chemistry: ["tensor"] },
          }
        : {}),
      scripts: scriptMap,
    };
  }

  for (const requiredId of ["quantum-circuit-verification", "qec-memory-experiment"]) {
    if (!Object.hasOwn(environments, requiredId)) {
      throw new Error(`Required core environment "${requiredId}" missing from bundled manifest`);
    }
  }

  await fs.writeFile(
    path.join(assetsRoot, "envs/manifest.json"),
    `${JSON.stringify({ schemaVersion: 1, environments }, null, 2)}\n`,
    "utf8",
  );

  // Write canonical example requests for smoke tests and user demos.
  const qgsFixture = JSON.parse(
    await fs.readFile(path.join(root, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json"), "utf8"),
  );
  const qgsLowBudget = structuredClone(qgsFixture);
  qgsLowBudget.requestId = "qgs-low-budget-demo-001";
  qgsLowBudget.method.optimizer.maxEvaluations = 32;

  const qcecPhaseTrap = {
    circuitAOpenQasm2: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[1];\nx q[0];\nz q[0];\n',
    circuitBOpenQasm2: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[1];\nz q[0];\nx q[0];\n',
  };
  const qcecControlledPhaseTrap = {
    circuitAOpenQasm2: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncx q[0],q[1];\ncz q[0],q[1];\n',
    circuitBOpenQasm2: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncz q[0],q[1];\ncx q[0],q[1];\n',
  };
  const qecZeroNoise = {
    basis: "z",
    distance: 3,
    rounds: 3,
    shots: 1000,
    physicalErrorRate: 0,
    seed: 20261212,
  };

  const bellRequest = {
    matrixReal: [
      [0.5, 0, 0, 0.5],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0.5, 0, 0, 0.5],
    ],
    subsystemDimensions: [2, 2],
    transposeSubsystems: [1],
  };
  const bellNormalized = normalizeAuditRequest(bellRequest);
  const bellRef = computeReferenceAnalysis(bellNormalized);
  const bellFacts = {
    schemaVersion: "1.0",
    packageVersion: "example-bell-vector",
    requestDigestVersion: REQUEST_DIGEST_VERSION,
    requestDigest: binary64RequestDigest(bellNormalized),
    state: {
      dimension: bellRef.state.dimension,
      trace: bellRef.state.trace,
      hermiticityResidual: bellRef.state.hermiticityResidual,
      hermitianPartMinimumEigenvalue: bellRef.state.hermitianPartMinimumEigenvalue,
      purity: bellRef.state.purity,
      numericalRank: bellRef.state.numericalRank,
      toqitoDensity: bellRef.state.densityByReplayedCriteria,
    },
    partialTranspose: bellRef.partialTranspose,
  };

  await fs.writeFile(path.join(assetsRoot, "examples/qgs-normal.json"), `${JSON.stringify(qgsFixture, null, 2)}\n`);
  await fs.writeFile(path.join(assetsRoot, "examples/qgs-low-budget.json"), `${JSON.stringify(qgsLowBudget, null, 2)}\n`);
  await fs.writeFile(path.join(assetsRoot, "examples/qcec-phase-trap-standalone.json"), `${JSON.stringify(qcecPhaseTrap, null, 2)}\n`);
  await fs.writeFile(path.join(assetsRoot, "examples/qcec-phase-trap-controlled.json"), `${JSON.stringify(qcecControlledPhaseTrap, null, 2)}\n`);
  await fs.writeFile(path.join(assetsRoot, "examples/qec-zero-noise.json"), `${JSON.stringify(qecZeroNoise, null, 2)}\n`);
  await fs.writeFile(path.join(assetsRoot, "examples/density-matrix-bell-request.json"), `${JSON.stringify(bellRequest, null, 2)}\n`);
  await fs.writeFile(path.join(assetsRoot, "examples/density-matrix-bell-facts.json"), `${JSON.stringify(bellFacts, null, 2)}\n`);

  return { bundledEnvIds: Object.keys(environments).sort() };
}
