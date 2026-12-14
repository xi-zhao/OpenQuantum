import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  binary64RequestDigest,
  computeReferenceAnalysis,
  normalizeAuditRequest,
  REQUEST_DIGEST_VERSION,
} from "../../../.agents/skills/quantum-information-audit/validators/state-math.mjs";
import { readSdkLibraries } from "../../lib/sdk-access.mjs";

const BUNDLED_ENVS = Object.freeze([
  {
    id: "quantum-circuit-verification",
    sourceDir: ".agents/skills/quantum-circuit-verification",
    scripts: {
      bridge: { source: "mcp/bridge.py", target: "bridge.py" },
      reference: { source: "validators/reference.py", target: "reference.py" },
    },
  },
  {
    id: "qec-memory-experiment",
    sourceDir: ".agents/skills/qec-memory-experiment",
    scripts: {
      bridge: { source: "mcp/bridge.py", target: "bridge.py" },
      replay: { source: "validators/replay.py", target: "replay.py" },
    },
  },
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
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
  const sdkById = new Map(sdkLibraries.map((entry) => [entry.id, entry]));
  const environments = {};

  for (const spec of BUNDLED_ENVS) {
    const sdk = sdkById.get(spec.id);
    if (!sdk) throw new Error(`Bundled env "${spec.id}" missing from .agents/sdk-libraries.json`);
    const sourceRoot = path.join(root, spec.sourceDir);
    const targetRoot = path.join(assetsRoot, "envs", spec.id);
    await fs.mkdir(targetRoot, { recursive: true });

    const manifestBytes = await fs.readFile(path.join(sourceRoot, "pyproject.toml"));
    const lockBytes = await fs.readFile(path.join(sourceRoot, "uv.lock"));
    await fs.writeFile(path.join(targetRoot, "pyproject.toml"), manifestBytes);
    await fs.writeFile(path.join(targetRoot, "uv.lock"), lockBytes);

    const scriptMap = {};
    for (const [key, item] of Object.entries(spec.scripts)) {
      await fs.copyFile(path.join(sourceRoot, item.source), path.join(targetRoot, item.target));
      scriptMap[key] = item.target;
    }
    environments[spec.id] = {
      id: spec.id,
      language: sdk.language,
      pythonVersion: sdk.pythonVersion ?? "3.12",
      juliaVersion: sdk.juliaVersion ?? null,
      projectDir: `envs/${spec.id}`,
      lockFile: "uv.lock",
      lockSha256: sha256(lockBytes),
      manifestSha256: sha256(manifestBytes),
      modules: sdk.modules,
      platforms: null,
      scripts: scriptMap,
    };
  }

  await fs.writeFile(
    path.join(assetsRoot, "envs/manifest.json"),
    `${JSON.stringify({ schemaVersion: 1, environments }, null, 2)}\n`,
    "utf8",
  );

  // Write the 3 canonical killer-scenario example requests for smoke tests and user demos.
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

  return { bundledEnvIds: Object.keys(environments) };
}
