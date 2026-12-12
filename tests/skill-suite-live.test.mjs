import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSkillSuite } from "../scripts/build-skill-suite.mjs";

const LIVE = process.env.OPENQUANTUM_REAL_SKILL_SUITE === "1";

function runNode(args, { cwd, env, timeout = 300_000 }) {
  return spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout,
    maxBuffer: 4 * 1024 * 1024,
  });
}

test(
  "detached OpenQuantum Skill Suite passes all 3 killer scientific scenarios and 1 native SDK script end-to-end",
  { skip: !LIVE && "Set OPENQUANTUM_REAL_SKILL_SUITE=1 to run live uv/Python end-to-end verification" },
  async (t) => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-skill-suite-live-"));
    t.after(() => fs.rm(tmp, { recursive: true, force: true }));

    const buildOut = path.join(tmp, "release");
    const built = await buildSkillSuite({ outputRoot: buildOut, verify: true });
    const installedMode = path.join(tmp, "installed-skills/openquantum-mode");
    const workspace = path.join(tmp, "user-research-project");
    const cacheDir = process.env.OPENQUANTUM_LIVE_TEST_CACHE || path.join(tmp, "oq-cache");
    await fs.cp(path.join(built.skillsOut, "openquantum-mode"), installedMode, { recursive: true });
    await fs.mkdir(workspace, { recursive: true });

    const oqBin = path.join(installedMode, "scripts/oq.mjs");
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      UV_CACHE_DIR: process.env.UV_CACHE_DIR,
      OPENQUANTUM_CACHE_DIR: cacheDir,
      OPENQUANTUM_CONFIG_PATH: path.join(tmp, "config.json"),
    };
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete env[key];
    }

    // 1. QCEC prepare (idempotent) + standalone XZ=-ZX vs controlled CX;CZ vs CZ;CX.
    const prepQcec1 = runNode([oqBin, "prepare", "qcec"], { cwd: workspace, env, timeout: 600_000 });
    assert.equal(prepQcec1.status, 0, `prepare qcec failed: ${prepQcec1.stderr}`);
    const prepQcec1Json = JSON.parse(prepQcec1.stdout);
    assert.ok(["prepared", "already_prepared"].includes(prepQcec1Json.status));

    const prepQcec2 = runNode([oqBin, "prepare", "qcec"], { cwd: workspace, env });
    assert.equal(prepQcec2.status, 0, prepQcec2.stderr);
    assert.equal(JSON.parse(prepQcec2.stdout).status, "already_prepared");

    const standaloneReq = path.join(installedMode, "assets/examples/qcec-phase-trap-standalone.json");
    const standaloneOut = path.join(workspace, "experiments/qcec-standalone");
    const runStandalone = runNode([oqBin, "run", "qcec", "--input", standaloneReq, "--out", standaloneOut], { cwd: workspace, env });
    assert.equal(runStandalone.status, 0, runStandalone.stderr);
    assert.equal(JSON.parse(runStandalone.stdout).summary.equivalence, "equivalent_up_to_global_phase");

    const verifyStandalone = runNode([oqBin, "verify", "qcec", "--request", standaloneReq, "--result", standaloneOut], { cwd: workspace, env });
    assert.equal(verifyStandalone.status, 0, verifyStandalone.stderr);
    const verifiedStandalone = JSON.parse(verifyStandalone.stdout);
    assert.equal(verifiedStandalone.claim.verdict, "equivalent_up_to_global_phase");
    assert.equal(verifiedStandalone.verification.status, "all_checked_passed");
    assert.equal(verifiedStandalone.verification.independentReferenceUsed, true);
    assert.equal(verifiedStandalone.scientificAcceptance, "not_evaluated");
    const replayObs = verifiedStandalone.verification.observations.find((item) => item.id === "classification.replayed");
    assert.equal(replayObs.status, "pass");
    assert.ok(replayObs.observed.strictResidual > 1.9);
    assert.ok(replayObs.observed.globalPhaseResidual < 1e-12);

    const controlledReq = path.join(installedMode, "assets/examples/qcec-phase-trap-controlled.json");
    const controlledOut = path.join(workspace, "experiments/qcec-controlled");
    const runControlled = runNode([oqBin, "run", "qcec", "--input", controlledReq, "--out", controlledOut], { cwd: workspace, env });
    assert.equal(runControlled.status, 0, runControlled.stderr);
    assert.equal(JSON.parse(runControlled.stdout).summary.equivalence, "not_equivalent");

    const verifyControlled = runNode([oqBin, "verify", "qcec", "--request", controlledReq, "--result", controlledOut], { cwd: workspace, env });
    assert.equal(verifyControlled.status, 0, verifyControlled.stderr);
    const verifiedControlled = JSON.parse(verifyControlled.stdout);
    assert.equal(verifiedControlled.claim.verdict, "not_equivalent");
    assert.equal(verifiedControlled.verification.status, "all_checked_passed");

    // 2. QGS low-budget accuracy-vs-convergence trap.
    const lowReq = path.join(installedMode, "assets/examples/qgs-low-budget.json");
    const lowOut = path.join(workspace, "experiments/qgs-low-budget");
    assert.equal(runNode([oqBin, "run", "qgs", "--input", lowReq, "--out", lowOut], { cwd: workspace, env }).status, 0);
    const verifyLow = runNode([oqBin, "verify", "qgs", "--request", lowReq, "--result", lowOut], { cwd: workspace, env });
    assert.equal(verifyLow.status, 2);
    const lowJson = JSON.parse(verifyLow.stdout);
    assert.equal(lowJson.verification.observations.find((item) => item.id === "vqe.energy-accuracy").status, "pass");
    assert.equal(lowJson.verification.observations.find((item) => item.id === "vqe.converged").status, "fail");

    // 3. QEC memory prepare + permanent venv console-script & activate check + 0/1000 Wilson interval + independent replay + tamper catch.
    const prepQec = runNode([oqBin, "prepare", "qec-memory"], { cwd: workspace, env, timeout: 600_000 });
    assert.equal(prepQec.status, 0, `prepare qec-memory failed: ${prepQec.stderr}`);
    const prepQecJson = JSON.parse(prepQec.stdout);
    if (process.platform !== "win32") {
      const stimBin = path.join(prepQecJson.cacheDir, "bin/stim");
      const stimHead = (await fs.readFile(stimBin, "utf8")).slice(0, 400);
      assert.equal(stimHead.includes(".staging-"), false);
      assert.ok(stimHead.includes(prepQecJson.cacheDir), `bin/stim launcher must reference finalDir, got: ${stimHead}`);
      const stimRun = spawnSync(stimBin, ["help"], { cwd: workspace, env, encoding: "utf8", timeout: 15_000 });
      assert.equal(stimRun.status, 0, `bin/stim help failed: ${stimRun.stderr}`);
    }

    const qecReq = path.join(installedMode, "assets/examples/qec-zero-noise.json");
    const qecOut = path.join(workspace, "experiments/qec-zero-noise");
    const runQec = runNode([oqBin, "run", "qec-memory", "--input", qecReq, "--out", qecOut], { cwd: workspace, env });
    assert.equal(runQec.status, 0, runQec.stderr);
    const qecSummary = JSON.parse(runQec.stdout).summary;
    assert.equal(qecSummary.logicalErrors, 0);
    assert.equal(qecSummary.shots, 1000);
    assert.ok(Math.abs(qecSummary.wilson95.high - 0.00382676) < 1e-6);

    const verifyQec = runNode([oqBin, "verify", "qec-memory", "--request", qecReq, "--result", qecOut], { cwd: workspace, env });
    assert.equal(verifyQec.status, 0, verifyQec.stderr);
    const qecVerified = JSON.parse(verifyQec.stdout);
    assert.equal(qecVerified.verification.status, "all_checked_passed");
    assert.equal(qecVerified.verification.independentReferenceUsed, true);
    assert.equal(qecVerified.verification.observations.find((o) => o.id === "seed.replayed").status, "pass");
    assert.equal(qecVerified.verification.observations.find((o) => o.id === "zero-noise.invariant").status, "pass");

    // Tamper wilson95 upper bound in facts.json and confirm exit code 2.
    const factsPath = path.join(qecOut, "results/facts.json");
    const tamperedFacts = JSON.parse(await fs.readFile(factsPath, "utf8"));
    tamperedFacts.result.wilson95.high = 0;
    const tamperedPath = path.join(workspace, "tampered-qec-facts.json");
    await fs.writeFile(tamperedPath, JSON.stringify(tamperedFacts, null, 2));
    const verifyTampered = runNode([oqBin, "verify", "qec-memory", "--request", qecReq, "--result", tamperedPath, "--offline"], { cwd: workspace, env });
    assert.equal(verifyTampered.status, 2);
    assert.equal(JSON.parse(verifyTampered.stdout).verification.observations.find((o) => o.id === "uncertainty.replayed").status, "fail");

    // 4. Native SDK script using prepared interpreter + bundled scripts/evidence.py.
    const inspectQcec = JSON.parse(runNode([oqBin, "inspect", "qcec"], { cwd: workspace, env }).stdout);
    const nativeDir = path.join(workspace, "experiments/native-controlled-phase");
    await fs.mkdir(nativeDir, { recursive: true });
    const nativeScript = path.join(nativeDir, "program.py");
    const evidenceModuleDir = path.join(installedMode, "scripts");
    await fs.writeFile(
      nativeScript,
      [
        "import json, sys",
        `sys.path.insert(0, ${JSON.stringify(evidenceModuleDir)})`,
        "from pathlib import Path",
        "import numpy as np",
        "from qiskit import QuantumCircuit",
        "from qiskit.quantum_info import Statevector",
        "from evidence import write_evidence",
        "qc_a = QuantumCircuit(2); qc_a.h(0); qc_a.cx(0, 1); qc_a.cz(0, 1)",
        "qc_b = QuantumCircuit(2); qc_b.h(0); qc_b.cz(0, 1); qc_b.cx(0, 1)",
        "sv_a, sv_b = Statevector.from_instruction(qc_a), Statevector.from_instruction(qc_b)",
        "overlap = float(abs(np.vdot(sv_a.data, sv_b.data)))",
        "out = Path('results/overlap.json')",
        "out.parent.mkdir(parents=True, exist_ok=True)",
        "out.write_text(json.dumps({'absInnerProduct': overlap}, indent=2) + '\\n')",
        `write_evidence('evidence/evidence.json', files=[str(out)], distributions=['qiskit', 'numpy'], argv=sys.argv, cwd='.', lock_sha256=${JSON.stringify(inspectQcec.environment.lockSha256)}, execution_status='completed')`,
        "print(json.dumps({'absInnerProduct': overlap}))",
      ].join("\n") + "\n",
    );
    const nativeRun = spawnSync(inspectQcec.environment.interpreter, ["-B", nativeScript], {
      cwd: nativeDir,
      env,
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(nativeRun.status, 0, nativeRun.stderr);
    const nativeResult = JSON.parse(nativeRun.stdout);
    assert.ok(nativeResult.absInnerProduct < 1e-12, `Expected orthogonal controlled outputs, got ${nativeResult.absInnerProduct}`);
    const nativeEvidence = JSON.parse(await fs.readFile(path.join(nativeDir, "evidence/evidence.json"), "utf8"));
    assert.equal(nativeEvidence.scientificValidation, "not_evaluated");
    assert.equal(nativeEvidence.packages.qiskit, "2.5.2");
    assert.equal(nativeEvidence.files.length, 1);
  },
);
