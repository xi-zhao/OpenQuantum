import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateExperiment as frozenValidateQec } from "../.agents/skills/qec-memory-experiment/validators/validate-result.mjs";
import { runCli } from "../src/skill-suite/runtime/cli.mjs";
import {
  acquirePrepareLock,
  envCacheDir,
  execInEnvironment,
  inspectEnvironment,
  normalizeEnvGroups,
  prepareEnvironment,
  resolvePythonLaunch,
} from "../src/skill-suite/runtime/env-store.mjs";
import {
  detectAvailableHosts,
  inspectInstalledHosts,
  installSkillSuite,
  OPENQUANTUM_OPENAI_YAML_SIGNATURE,
  RETIRED_OPENQUANTUM_SKILLS,
  SUITE_TOP_LEVEL_SKILLS,
  uninstallSkillSuite,
} from "../src/skill-suite/runtime/installer.mjs";
import { boundedStdoutJson, MAX_STDOUT_BYTES } from "../src/skill-suite/runtime/evidence.mjs";
import { computeExactRationalSectorGroundEnergy } from "../src/skill-suite/runtime/experiments/qgs.mjs";
import { validateQecExperiment } from "../src/skill-suite/runtime/experiments/qec-memory.mjs";
import { resolveRuntimePaths } from "../src/skill-suite/runtime/paths.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

function makeBuffers() {
  let out = "";
  let err = "";
  return {
    stdout: { write(chunk) { out += String(chunk); } },
    stderr: { write(chunk) { err += String(chunk); } },
    get out() { return out; },
    get err() { return err; },
  };
}

async function listMjsFiles(dir) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...await listMjsFiles(full));
    else if (entry.name.endsWith(".mjs")) results.push(full);
  }
  return results;
}

test("skill-suite source strictly obeys host-agnostic dependency boundaries", async () => {
  const files = await listMjsFiles(path.join(REPO_ROOT, "src/skill-suite"));
  assert.ok(files.length >= 9, "Expected runtime source files under src/skill-suite");
  const forbidden = [
    /runtime\/openquantum/,
    /runtime\/chatgpt/,
    /src\/settings/,
    /@deepseek-ai\//,
    /@modelcontextprotocol\//,
  ];
  for (const file of files) {
    const source = await fs.readFile(file, "utf8");
    const imports = [...source.matchAll(/^\s*import\s+[\s\S]*?\sfrom\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    for (const specifier of imports) {
      for (const pattern of forbidden) {
        assert.equal(pattern.test(specifier), false, `${path.relative(REPO_ROOT, file)} must not import ${specifier}`);
      }
      if (file.includes(`${path.sep}runtime${path.sep}`)) {
        assert.equal(/\/packager\//.test(specifier), false, `runtime file ${file} must not import packager module ${specifier}`);
      }
    }
  }
});

test("qec-memory standalone validator matches frozen L3 validator across all 19 eval cases", async () => {
  const evalRoot = path.join(REPO_ROOT, ".agents/skills/qec-memory-experiment/evals");
  const cases = JSON.parse(await fs.readFile(path.join(evalRoot, "cases.json"), "utf8"));
  assert.equal(cases.length, 19);
  for (const testCase of cases) {
    const input = JSON.parse(await fs.readFile(path.join(evalRoot, "fixtures", testCase.fixture), "utf8"));
    for (const [key, value] of Object.entries(testCase.edits)) {
      const fields = key.split(".");
      const leaf = fields.pop();
      const target = fields.reduce((node, field) => node[field], input);
      target[leaf] = value;
    }
    if (!testCase.reference) delete input.reference;
    const expected = frozenValidateQec(input);
    const actual = validateQecExperiment(input);
    assert.deepEqual(actual, expected, `QEC observation mismatch on case ${testCase.id}`);
  }
});

test("oq CLI executes QGS normal budget, low-budget convergence failure, and external request tamper detection", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-qgs-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "domains"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/envs"), { recursive: true });

  const fixturePath = path.join(REPO_ROOT, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json");
  const baseRequest = JSON.parse(await fs.readFile(fixturePath, "utf8"));
  const normalReqFile = path.join(tmp, "normal-request.json");
  const normalOut = path.join(tmp, "exp-normal");
  await fs.writeFile(normalReqFile, JSON.stringify(baseRequest, null, 2));

  const runIo = makeBuffers();
  const runCode = await runCli(["run", "qgs", "--input", normalReqFile, "--out", normalOut], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    stdout: runIo.stdout,
    stderr: runIo.stderr,
  });
  assert.equal(runCode, 0, runIo.err);
  const runJson = JSON.parse(runIo.out);
  assert.equal(runJson.experiment, "qgs");
  assert.equal(runJson.summary.converged, true);
  assert.equal(runJson.scientificAcceptance, "not_evaluated");

  const verifyIo = makeBuffers();
  const verifyCode = await runCli(["verify", "qgs", "--request", normalReqFile, "--result", normalOut], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    stdout: verifyIo.stdout,
    stderr: verifyIo.stderr,
  });
  assert.equal(verifyCode, 0, verifyIo.err);
  const verifyJson = JSON.parse(verifyIo.out);
  assert.equal(verifyJson.verification.status, "all_checked_passed");
  assert.equal(verifyJson.scientificAcceptance, "not_evaluated");
  assert.equal(verifyJson.verification.observations.find((item) => item.id === "provenance.complete").status, "not_checked");

  // Low-budget killer scenario: energy accuracy passes (< 1.6 mHa) yet vqe.converged fails.
  const lowBudgetReq = structuredClone(baseRequest);
  lowBudgetReq.method.optimizer.maxEvaluations = 32;
  const lowReqFile = path.join(tmp, "low-budget-request.json");
  const lowOut = path.join(tmp, "exp-low");
  await fs.writeFile(lowReqFile, JSON.stringify(lowBudgetReq, null, 2));

  const lowRunIo = makeBuffers();
  assert.equal(await runCli(["run", "qgs", "--input", lowReqFile, "--out", lowOut], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: lowRunIo.stdout, stderr: lowRunIo.stderr,
  }), 0);
  const lowRunJson = JSON.parse(lowRunIo.out);
  assert.equal(lowRunJson.summary.converged, false);
  assert.ok(lowRunJson.summary.absoluteErrorMilliHartree < 1.6);

  const lowVerifyIo = makeBuffers();
  const lowVerifyCode = await runCli(["verify", "qgs", "--request", lowReqFile, "--result", lowOut], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: lowVerifyIo.stdout, stderr: lowVerifyIo.stderr,
  });
  assert.equal(lowVerifyCode, 2);
  const lowVerifyJson = JSON.parse(lowVerifyIo.out);
  assert.equal(lowVerifyJson.verification.observations.find((item) => item.id === "vqe.energy-accuracy").status, "pass");
  assert.equal(lowVerifyJson.verification.observations.find((item) => item.id === "vqe.converged").status, "fail");
  assert.equal(lowVerifyJson.scientificAcceptance, "not_evaluated");

  // External tampered request check against normal result directory.
  const tamperedReq = structuredClone(baseRequest);
  tamperedReq.hamiltonian.terms[0].coefficient += 0.5;
  const tamperedReqFile = path.join(tmp, "tampered-request.json");
  await fs.writeFile(tamperedReqFile, JSON.stringify(tamperedReq, null, 2));

  const tamperIo = makeBuffers();
  const tamperCode = await runCli(["verify", "qgs", "--request", tamperedReqFile, "--result", normalOut], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: tamperIo.stdout, stderr: tamperIo.stderr,
  });
  assert.equal(tamperCode, 2);
  const tamperJson = JSON.parse(tamperIo.out);
  assert.equal(tamperJson.verification.status, "has_failures");
});

test("oq verify qec-memory detects forged seed+digest when checked against independent request", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-qec-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "domains"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/envs"), { recursive: true });

  const fixturePath = path.join(REPO_ROOT, ".agents/skills/qec-memory-experiment/evals/fixtures/zero-noise.json");
  const fixture = JSON.parse(await fs.readFile(fixturePath, "utf8"));
  const origReqPath = path.join(tmp, "original-request.json");
  const forgedFactsPath = path.join(tmp, "forged-facts.json");
  await fs.writeFile(origReqPath, JSON.stringify(fixture.request, null, 2));

  const forgedFacts = structuredClone(fixture.facts);
  forgedFacts.experiment.seed = fixture.request.seed + 99;
  await fs.writeFile(forgedFactsPath, JSON.stringify(forgedFacts, null, 2));

  const io = makeBuffers();
  const code = await runCli(
    ["verify", "qec-memory", "--request", origReqPath, "--result", forgedFactsPath, "--offline"],
    { skillRoot, homeDir: tmp, cwd: tmp, stdout: io.stdout, stderr: io.stderr },
  );
  assert.equal(code, 2);
  const output = JSON.parse(io.out);
  assert.equal(output.verification.observations.find((item) => item.id === "experiment.digest").status, "fail");
  assert.equal(output.verification.observations.find((item) => item.id === "experiment.seed-recorded").status, "fail");
  assert.equal(output.scientificAcceptance, "not_evaluated");
});

test("oq verify qcec separates not_equivalent claim from verified status and reports exit 3 offline", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-qcec-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "domains"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/envs"), { recursive: true });

  const { controlledCase } = await import("../.agents/skills/quantum-circuit-verification/evals/run-evals.mjs");
  const notEq = controlledCase("not_equivalent");
  notEq.reference.strictResidual = 0.7;
  notEq.reference.globalPhaseResidual = 0.7;
  const reqFile = path.join(tmp, "qcec-req.json");
  const factsFile = path.join(tmp, "qcec-facts.json");
  await fs.writeFile(reqFile, JSON.stringify(notEq.request, null, 2));
  await fs.writeFile(factsFile, JSON.stringify(notEq.analysis, null, 2));

  const verifiedIo = makeBuffers();
  const verifiedCode = await runCli(
    ["verify", "qcec", "--request", reqFile, "--result", factsFile],
    {
      skillRoot,
      homeDir: tmp,
      cwd: tmp,
      referenceImplementation: async () => notEq.reference,
      stdout: verifiedIo.stdout,
      stderr: verifiedIo.stderr,
    },
  );
  assert.equal(verifiedCode, 0, verifiedIo.err);
  const verified = JSON.parse(verifiedIo.out);
  assert.equal(verified.claim.verdict, "not_equivalent");
  assert.equal(verified.verification.status, "all_checked_passed");
  assert.equal(verified.scientificAcceptance, "not_evaluated");

  const offlineIo = makeBuffers();
  const offlineCode = await runCli(
    ["verify", "qcec", "--request", reqFile, "--result", factsFile, "--offline"],
    { skillRoot, homeDir: tmp, cwd: tmp, stdout: offlineIo.stdout, stderr: offlineIo.stderr },
  );
  assert.equal(offlineCode, 3);
  const offline = JSON.parse(offlineIo.out);
  assert.equal(offline.verification.independentReferenceUsed, false);
});

test("EnvStore prepare is idempotent, strips secrets, cleans failed staging, and enforces platform/prohibitions", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-env-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  const envDir = path.join(skillRoot, "assets/envs/demo-sdk");
  await fs.mkdir(envDir, { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/python"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/python/check_python_install.py"), "# stub\n");
  const lockContent = "version = 1\n";
  await fs.writeFile(path.join(envDir, "uv.lock"), lockContent);
  const lockSha256 = createHash("sha256").update(lockContent).digest("hex");

  const envSpec = {
    id: "demo-sdk",
    language: "python",
    pythonVersion: "3.12",
    projectDir: "envs/demo-sdk",
    lockFile: "uv.lock",
    lockSha256,
    manifestSha256: lockSha256,
    modules: ["demo"],
    platforms: [`${process.platform}-${process.arch}`],
    scripts: { bridge: "bridge.py" },
  };
  const paths = resolveRuntimePaths({ skillRoot, homeDir: tmp, cwd: tmp });

  const initial = await inspectEnvironment(paths, envSpec);
  assert.equal(initial.state, "not_prepared");

  // Failed spawn cleans staging directory and leaves no cacheDir behind.
  await assert.rejects(
    prepareEnvironment(paths, envSpec, {
      spawn: () => ({ status: 1, stderr: "simulated network error" }),
      verifyPython: () => {},
    }),
    /uv sync failed/,
  );
  assert.equal((await inspectEnvironment(paths, envSpec)).state, "not_prepared");

  let spawnCalls = 0;
  let capturedEnv = null;
  const fakeSpawn = (_cmd, _args, options) => {
    spawnCalls += 1;
    capturedEnv = options.env;
    const staging = options.env.UV_PROJECT_ENVIRONMENT;
    const binDir = path.join(staging, process.platform === "win32" ? "Scripts" : "bin");
    const pyPath = path.join(binDir, process.platform === "win32" ? "python.exe" : "python");
    // Synchronous creation inside sync spawn stub.
    return { status: 0, stdout: "", stderr: "", _create: { binDir, pyPath } };
  };
  const realFs = await import("node:fs");
  const workingSpawn = (cmd, args, options) => {
    const res = fakeSpawn(cmd, args, options);
    realFs.mkdirSync(res._create.binDir, { recursive: true });
    realFs.writeFileSync(res._create.pyPath, "#!/bin/sh\nexit 0\n");
    if (process.platform !== "win32") realFs.chmodSync(res._create.pyPath, 0o755);
    return { status: 0, stdout: "", stderr: "" };
  };

  const first = await prepareEnvironment(paths, envSpec, {
    env: { PATH: process.env.PATH, OPENAI_API_KEY: "sk-secret-must-not-leak", IBM_QUANTUM_TOKEN: "tok-secret" },
    spawn: workingSpawn,
    verifyPython: () => {},
  });
  assert.equal(first.status, "prepared");
  assert.equal(spawnCalls, 1);
  assert.equal(capturedEnv.OPENAI_API_KEY, undefined);
  assert.equal(capturedEnv.IBM_QUANTUM_TOKEN, undefined);
  assert.equal(first.cacheDir, envCacheDir(paths, envSpec));

  // Verify resolvePythonLaunch passes environmentDir and instruction accurately to preparedPythonLaunch.
  const launch = await resolvePythonLaunch(paths, envSpec, "bridge");
  assert.equal(launch.command, first.interpreter);
  assert.deepEqual(launch.args, ["-B", path.join(envDir, "bridge.py")]);
  assert.match(launch.notFoundMessage, /oq prepare demo-sdk/);

  const second = await prepareEnvironment(paths, envSpec, {
    spawn: workingSpawn,
    verifyPython: () => {},
  });
  assert.equal(second.status, "already_prepared");
  assert.equal(spawnCalls, 1);

  // Unsupported platform returns PolicyError (exitCode 4).
  const wrongPlatform = { ...envSpec, platforms: ["plan9-mips"] };
  await assert.rejects(
    prepareEnvironment(paths, wrongPlatform, { spawn: workingSpawn, verifyPython: () => {} }),
    (error) => error.exitCode === 4 && error.code === "UNSUPPORTED_PLATFORM",
  );

  // User prohibition in config.json blocks inspect and run with exitCode 4.
  const configPath = path.join(tmp, ".openquantum/config.json");
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify({ prohibited: ["qgs"] }));
  const prohibIo = makeBuffers();
  const prohibCode = await runCli(["inspect", "qgs"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: prohibIo.stdout, stderr: prohibIo.stderr,
  });
  assert.equal(prohibCode, 4);
  assert.match(prohibIo.err, /CAPABILITY_PROHIBITED/);

  // Cloud submission disabled in v0 returns exitCode 4.
  const cloudIo = makeBuffers();
  const cloudCode = await runCli(["run", "cloud", "--input", "a.json", "--out", tmp], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: cloudIo.stdout, stderr: cloudIo.stderr,
  });
  assert.equal(cloudCode, 4);
  assert.match(cloudIo.err, /CLOUD_SUBMISSION_DISABLED/);
});

test("boundedStdoutJson caps oversized payloads within 16 KiB including search matches", () => {
  const huge = {
    schemaVersion: 1,
    experiment: "qec-memory",
    execution: "completed",
    claim: { type: "x", verdict: "v", giant: "x".repeat(MAX_STDOUT_BYTES * 2) },
    summary: { giantArray: "x".repeat(MAX_STDOUT_BYTES * 3) },
    files: { facts: "/tmp/facts.json" },
    scientificAcceptance: "not_evaluated",
  };
  const rendered = boundedStdoutJson(huge);
  assert.ok(Buffer.byteLength(rendered, "utf8") <= MAX_STDOUT_BYTES);
  const parsed = JSON.parse(rendered);
  assert.equal(parsed.truncatedForStdout, true);
  assert.equal(parsed.files.facts, "/tmp/facts.json");

  const hugeSearch = {
    schemaVersion: 1,
    query: "quantum",
    matches: Array.from({ length: 120 }, (_, i) => ({
      id: `sdk-${i}`,
      summary: "s".repeat(220),
    })),
  };
  const searchRendered = boundedStdoutJson(hugeSearch);
  assert.ok(Buffer.byteLength(searchRendered, "utf8") <= MAX_STDOUT_BYTES);
  const searchParsed = JSON.parse(searchRendered);
  assert.equal(searchParsed.truncatedForStdout, true);
  assert.equal(searchParsed.query, "quantum");
  assert.ok(Array.isArray(searchParsed.matches));
  assert.doesNotMatch(searchParsed.note, /written to disk/);
});

test("hardening regressions: prototype keys, flag validation, malformed QEC verdict, canonical requestSha256, and lock recovery", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-harden-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "domains"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/envs/demo-sdk"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/python"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/python/check_python_install.py"), "# stub\n");
  await fs.writeFile(path.join(skillRoot, "assets/envs/manifest.json"), JSON.stringify({ schemaVersion: 1, environments: {} }));

  // Prototype keys must not hit Object.prototype methods.
  for (const key of ["constructor", "toString", "__proto__"]) {
    const io = makeBuffers();
    const code = await runCli(["inspect", key], { skillRoot, homeDir: tmp, cwd: tmp, stdout: io.stdout, stderr: io.stderr });
    assert.equal(code, 1);
    assert.match(io.err, /Unknown capability/);
  }

  // Unknown flags and invalid --limit fail explicitly; --flag=value works.
  const badFlagIo = makeBuffers();
  assert.equal(await runCli(["inspect", "--bogus", "x"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: badFlagIo.stdout, stderr: badFlagIo.stderr }), 1);
  assert.match(badFlagIo.err, /Unknown flag/);

  const badLimitIo = makeBuffers();
  assert.equal(await runCli(["inspect", "--search=q", "--limit=-5"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: badLimitIo.stdout, stderr: badLimitIo.stderr }), 1);
  assert.match(badLimitIo.err, /--limit must be an integer/);

  // Malformed QEC facts report verdict "unknown" and invalid requests never invoke replay.
  const badReqFile = path.join(tmp, "bad-qec-req.json");
  const badFactsFile = path.join(tmp, "bad-qec-facts.json");
  await fs.writeFile(badReqFile, JSON.stringify({ basis: "x", distance: 4, rounds: 1, shots: 1, physicalErrorRate: 0, seed: 1 }));
  await fs.writeFile(badFactsFile, JSON.stringify({ malformed: true }));
  let replayCalled = false;
  const qecIo = makeBuffers();
  const qecCode = await runCli(
    ["verify", "qec-memory", `--request=${badReqFile}`, `--result=${badFactsFile}`],
    {
      skillRoot,
      homeDir: tmp,
      cwd: tmp,
      replayImplementation: async () => { replayCalled = true; return {}; },
      stdout: qecIo.stdout,
      stderr: qecIo.stderr,
    },
  );
  assert.equal(qecCode, 2);
  assert.equal(replayCalled, false);
  assert.equal(JSON.parse(qecIo.out).claim.verdict, "unknown");

  // Minified request produces identical requestSha256 across run and verify.
  const fixturePath = path.join(REPO_ROOT, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json");
  const minReqPath = path.join(tmp, "min-qgs.json");
  await fs.writeFile(minReqPath, JSON.stringify(JSON.parse(await fs.readFile(fixturePath, "utf8"))));
  const runOut = path.join(tmp, "exp-min");
  const rIo = makeBuffers();
  assert.equal(await runCli(["run", "qgs", "--input", "min-qgs.json", "--out", "exp-min"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: rIo.stdout, stderr: rIo.stderr }), 0);
  const vIo = makeBuffers();
  assert.equal(await runCli(["verify", "qgs", "--request", "min-qgs.json", "--result", "exp-min"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: vIo.stdout, stderr: vIo.stderr }), 0);
  // Verify is strictly read-only by default (H2): no observations.json written into runOut!
  assert.equal(JSON.parse(rIo.out).requestSha256, JSON.parse(vIo.out).requestSha256);
  await assert.rejects(fs.stat(path.join(runOut, "evidence/observations.json")));
  // Explicit --verification-out writes once and refuses to overwrite.
  const verOut = path.join(tmp, "verify-report.json");
  const vWriteIo = makeBuffers();
  assert.equal(await runCli(["verify", "qgs", "--request", "min-qgs.json", "--result", "exp-min", "--verification-out", verOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: vWriteIo.stdout, stderr: vWriteIo.stderr }), 0);
  assert.ok(await fs.stat(verOut));
  const vDupIo = makeBuffers();
  assert.equal(await runCli(["verify", "qgs", "--request", "min-qgs.json", "--result", "exp-min", "--verification-out", verOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: vDupIo.stdout, stderr: vDupIo.stderr }), 1);

  // Run refuses to overwrite an existing experiment directory (H2).
  const rDupIo = makeBuffers();
  assert.equal(await runCli(["run", "qgs", "--input", "min-qgs.json", "--out", "exp-min"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: rDupIo.stdout, stderr: rDupIo.stderr }), 1);
  assert.match(rDupIo.err, /Refusing to overwrite existing experiment directory/);

  // Invalid Julia version injection fails closed before spawning.
  const juliaLock = path.join(skillRoot, "assets/envs/demo-sdk/Manifest.toml");
  await fs.writeFile(juliaLock, "julia = 1\n");
  const juliaSha = createHash("sha256").update("julia = 1\n").digest("hex");
  const paths = resolveRuntimePaths({ skillRoot, homeDir: tmp, cwd: tmp });
  await assert.rejects(
    prepareEnvironment(paths, {
      id: "demo-sdk",
      language: "julia",
      juliaVersion: '1.12.7"); run(`id`)',
      projectDir: "envs/demo-sdk",
      lockFile: "Manifest.toml",
      lockSha256: juliaSha,
      manifestSha256: juliaSha,
      modules: [],
      platforms: null,
      scripts: {},
    }, { spawn: () => { throw new Error("must not spawn"); } }),
    /Invalid Julia version/,
  );

  // Stale dead-PID prepare directory lock is recovered safely and uv builds directly in finalDir.
  const uvLock = path.join(skillRoot, "assets/envs/demo-sdk/uv.lock");
  await fs.writeFile(uvLock, "version = 2\n");
  const uvSha = createHash("sha256").update("version = 2\n").digest("hex");
  const pySpec = {
    id: "demo-sdk",
    language: "python",
    pythonVersion: "3.12",
    projectDir: "envs/demo-sdk",
    lockFile: "uv.lock",
    lockSha256: uvSha,
    manifestSha256: uvSha,
    modules: [],
    platforms: null,
    scripts: {},
  };
  const finalDir = envCacheDir(paths, pySpec);
  await fs.mkdir(`${finalDir}.lock`, { recursive: true });
  await fs.writeFile(path.join(`${finalDir}.lock`, "owner.json"), JSON.stringify({ token: "dead", pid: 999999999, createdAt: "2020-01-01T00:00:00Z" }));
  const realFs = await import("node:fs");
  let uvEnvTarget = null;
  let capturedUvArgs = null;
  let capturedUvEnv = null;
  const res = await prepareEnvironment(paths, pySpec, {
    offline: true,
    spawn: (_cmd, args, options) => {
      capturedUvArgs = args;
      capturedUvEnv = options.env;
      uvEnvTarget = options.env.UV_PROJECT_ENVIRONMENT;
      const binDir = path.join(uvEnvTarget, process.platform === "win32" ? "Scripts" : "bin");
      const pyPath = path.join(binDir, process.platform === "win32" ? "python.exe" : "python");
      realFs.mkdirSync(binDir, { recursive: true });
      realFs.writeFileSync(pyPath, "#!/bin/sh\nexit 0\n");
      if (process.platform !== "win32") realFs.chmodSync(pyPath, 0o755);
      return { status: 0, stdout: "", stderr: "" };
    },
    verifyPython: () => {},
  });
  assert.equal(res.status, "prepared");
  assert.equal(uvEnvTarget, finalDir);
  assert.ok(capturedUvArgs.includes("--offline"), "prepare --offline must forward --offline to uv");
  assert.equal(capturedUvEnv.UV_OFFLINE, "1", "prepare --offline must set UV_OFFLINE=1");
});

test("Codex adversarial regressions: C1 QGS cancellation, C2 QEC missing replay, H1-H6, H12, M1, M3, M10", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-codex-regress-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "domains"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/envs"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/python"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/python/check_python_install.py"), "# stub\n");
  await fs.writeFile(path.join(skillRoot, "assets/envs/manifest.json"), JSON.stringify({ schemaVersion: 1, environments: {} }));

  // C1a: Catastrophic cancellation 1e16*II + IZ + 1e16*ZZ has exact sector E0 = -1 Ha (NOT 0!).
  const cancelTerms = [
    { pauli: "II", coefficient: 1e16 },
    { pauli: "IZ", coefficient: 1 },
    { pauli: "ZZ", coefficient: 1e16 },
  ];
  const exactCancel = computeExactRationalSectorGroundEnergy(cancelTerms);
  assert.equal(exactCancel.groundEnergyHartree, -1);

  const fixturePath = path.join(REPO_ROOT, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json");
  const baseReq = JSON.parse(await fs.readFile(fixturePath, "utf8"));
  const cancelReq = structuredClone(baseReq);
  cancelReq.hamiltonian.terms = cancelTerms;
  const cancelReqFile = path.join(tmp, "qgs-cancel-req.json");
  const cancelOut = path.join(tmp, "qgs-cancel-out");
  await fs.writeFile(cancelReqFile, JSON.stringify(cancelReq, null, 2));

  const cancelRunIo = makeBuffers();
  assert.equal(await runCli(["run", "qgs", "--input", cancelReqFile, "--out", cancelOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: cancelRunIo.stdout, stderr: cancelRunIo.stderr }), 0);
  const cancelVerifyIo = makeBuffers();
  const cancelVerifyCode = await runCli(["verify", "qgs", "--request", cancelReqFile, "--result", cancelOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: cancelVerifyIo.stdout, stderr: cancelVerifyIo.stderr });
  assert.equal(cancelVerifyCode, 2, "C1: QGS 1e16 cancellation counterexample must FAIL verification, not pass with exit 0");
  assert.equal(JSON.parse(cancelVerifyIo.out).verification.status, "has_failures");

  // C1b: Tolerance inflation with 1e10 coefficients + tampered exactReference = -0.99 must FAIL.
  const inflReq = structuredClone(baseReq);
  inflReq.hamiltonian.terms = [
    { pauli: "II", coefficient: 1e10 },
    { pauli: "IZ", coefficient: 1 },
    { pauli: "ZZ", coefficient: 1e10 },
  ];
  const inflReqFile = path.join(tmp, "qgs-infl-req.json");
  const inflOut = path.join(tmp, "qgs-infl-out");
  await fs.writeFile(inflReqFile, JSON.stringify(inflReq, null, 2));
  assert.equal(await runCli(["run", "qgs", "--input", inflReqFile, "--out", inflOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr }), 0);
  const inflFacts = JSON.parse(await fs.readFile(path.join(inflOut, "results/facts.json"), "utf8"));
  inflFacts.exactReference.groundEnergyHartree = -0.99;
  const inflTamperedFile = path.join(tmp, "qgs-infl-tampered.json");
  await fs.writeFile(inflTamperedFile, JSON.stringify(inflFacts, null, 2));
  const inflVerIo = makeBuffers();
  assert.equal(await runCli(["verify", "qgs", "--request", inflReqFile, "--result", inflTamperedFile], { skillRoot, homeDir: tmp, cwd: tmp, stdout: inflVerIo.stdout, stderr: inflVerIo.stderr }), 2);

  // H1: QGS energyUnit=eV and zeroed hamiltonianDigest must FAIL.
  const normalReqFile = path.join(tmp, "qgs-norm-req.json");
  const normalOut = path.join(tmp, "qgs-norm-out");
  await fs.writeFile(normalReqFile, JSON.stringify(baseReq, null, 2));
  assert.equal(await runCli(["run", "qgs", "--input", normalReqFile, "--out", normalOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr }), 0);
  const normFacts = JSON.parse(await fs.readFile(path.join(normalOut, "results/facts.json"), "utf8"));
  const badUnitFacts = structuredClone(normFacts);
  badUnitFacts.exactReference.energyUnit = "eV";
  const badUnitFile = path.join(tmp, "qgs-bad-unit.json");
  await fs.writeFile(badUnitFile, JSON.stringify(badUnitFacts));
  assert.equal(await runCli(["verify", "qgs", "--request", normalReqFile, "--result", badUnitFile], { skillRoot, homeDir: tmp, cwd: tmp, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr }), 2);

  const badDigestFacts = structuredClone(normFacts);
  badDigestFacts.exactReference.hamiltonianDigest = "0".repeat(64);
  const badDigestFile = path.join(tmp, "qgs-bad-digest.json");
  await fs.writeFile(badDigestFile, JSON.stringify(badDigestFacts));
  assert.equal(await runCli(["verify", "qgs", "--request", normalReqFile, "--result", badDigestFile], { skillRoot, homeDir: tmp, cwd: tmp, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr }), 2);

  // H3: Tampering summary.json or environment.json inside run dir fails directory.integrity (exit 2).
  const tamperDir = path.join(tmp, "qgs-dir-tamper");
  await fs.cp(normalOut, tamperDir, { recursive: true });
  await fs.writeFile(path.join(tamperDir, "environment.json"), '{"tampered":true}\n');
  const dirTamperIo = makeBuffers();
  assert.equal(await runCli(["verify", "qgs", "--request", normalReqFile, "--result", tamperDir], { skillRoot, homeDir: tmp, cwd: tmp, stdout: dirTamperIo.stdout, stderr: dirTamperIo.stderr }), 2);
  assert.equal(JSON.parse(dirTamperIo.out).verification.observations.find((o) => o.id === "directory.integrity").status, "fail");

  // H3b: Reordered JSON keys produce identical requestSha256.
  const reversedReq = Object.fromEntries(Object.entries(baseReq).reverse());
  const revReqFile = path.join(tmp, "qgs-rev-req.json");
  await fs.writeFile(revReqFile, JSON.stringify(reversedReq));
  const revVerIo = makeBuffers();
  assert.equal(await runCli(["verify", "qgs", "--request", revReqFile, "--result", normalOut], { skillRoot, homeDir: tmp, cwd: tmp, stdout: revVerIo.stdout, stderr: revVerIo.stderr }), 0);

  // C2: QEC tampered 74->0 with mismatched machine tag (seed.replayed: not_checked) must return incomplete (exit 3), NEVER exit 0!
  const noisyFixture = JSON.parse(await fs.readFile(path.join(REPO_ROOT, ".agents/skills/qec-memory-experiment/evals/fixtures/noisy.json"), "utf8"));
  const noisyReqFile = path.join(tmp, "qec-noisy-req.json");
  await fs.writeFile(noisyReqFile, JSON.stringify(noisyFixture.request));
  const forgedNoisy = structuredClone(noisyFixture.facts);
  forgedNoisy.sampling.runtime.machine = "different-machine-tag";
  forgedNoisy.sampling.failureBits = Buffer.alloc(Math.ceil(noisyFixture.request.shots / 8)).toString("base64");
  forgedNoisy.result.logicalErrors = 0;
  forgedNoisy.result.successfulShots = noisyFixture.request.shots;
  forgedNoisy.result.logicalErrorRate = 0;
  forgedNoisy.result.standardError = 0;
  const { statistics } = await import("../src/skill-suite/runtime/experiments/qec-memory.mjs");
  forgedNoisy.result.wilson95 = statistics(0, noisyFixture.request.shots).wilson95;
  const forgedNoisyFile = path.join(tmp, "qec-forged-noisy.json");
  await fs.writeFile(forgedNoisyFile, JSON.stringify(forgedNoisy));
  const c2Io = makeBuffers();
  const c2Code = await runCli(["verify", "qec-memory", "--request", noisyReqFile, "--result", forgedNoisyFile], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    replayImplementation: async () => noisyFixture.reference,
    stdout: c2Io.stdout,
    stderr: c2Io.stderr,
  });
  assert.equal(c2Code, 3, "C2: missing required seed.replayed must return exit 3 (incomplete), NEVER exit 0");
  assert.equal(JSON.parse(c2Io.out).verification.status, "incomplete");

  // H1 + M3: QCEC stripped statistics fails (exit 2) and no_information warning returns exit 3 (not 0).
  const { controlledCase } = await import("../.agents/skills/quantum-circuit-verification/evals/run-evals.mjs");
  const strippedCase = controlledCase("equivalent");
  strippedCase.analysis.result.statistics = { checkSeconds: 0.01 };
  const qcecReqFile = path.join(tmp, "qcec-h1-req.json");
  const qcecStripFile = path.join(tmp, "qcec-h1-facts.json");
  await fs.writeFile(qcecReqFile, JSON.stringify(strippedCase.request));
  await fs.writeFile(qcecStripFile, JSON.stringify(strippedCase.analysis));
  assert.equal(await runCli(["verify", "qcec", "--request", qcecReqFile, "--result", qcecStripFile], {
    skillRoot, homeDir: tmp, cwd: tmp, referenceImplementation: async () => strippedCase.reference, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr,
  }), 2);

  const warnCase = controlledCase("no_information");
  const qcecWarnFile = path.join(tmp, "qcec-warn-facts.json");
  await fs.writeFile(qcecWarnFile, JSON.stringify(warnCase.analysis));
  const warnIo = makeBuffers();
  assert.equal(await runCli(["verify", "qcec", "--request", qcecReqFile, "--result", qcecWarnFile], {
    skillRoot, homeDir: tmp, cwd: tmp, referenceImplementation: async () => warnCase.reference, stdout: warnIo.stdout, stderr: warnIo.stderr,
  }), 3);

  // H4: Malformed config prohibited="qgs" fails closed with exit 4; valid inspect --config returns effective settings.
  const badCfgHome = path.join(tmp, "bad-cfg-home");
  await fs.mkdir(path.join(badCfgHome, ".openquantum"), { recursive: true });
  await fs.writeFile(path.join(badCfgHome, ".openquantum/config.json"), JSON.stringify({ prohibited: "qgs" }));
  assert.equal(await runCli(["inspect", "qgs"], { skillRoot, homeDir: badCfgHome, cwd: tmp, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr }), 4);

  const goodCfgHome = path.join(tmp, "good-cfg-home");
  await fs.mkdir(path.join(goodCfgHome, ".openquantum"), { recursive: true });
  await fs.writeFile(path.join(goodCfgHome, ".openquantum/config.json"), JSON.stringify({ schemaVersion: 1, prohibited: ["qgs"], computeThreads: 2 }));
  const cfgIo = makeBuffers();
  assert.equal(await runCli(["inspect", "--config"], { skillRoot, homeDir: goodCfgHome, cwd: tmp, stdout: cfgIo.stdout, stderr: cfgIo.stderr }), 0);
  assert.deepEqual(JSON.parse(cfgIo.out).prohibited, ["qgs"]);

  // H12: Probable credential in system.label is rejected before persisting (exit 4).
  const secretReq = structuredClone(baseReq);
  secretReq.system.label = "api_key=sk-1234567890abcdef1234567890";
  const secretReqFile = path.join(tmp, "qgs-secret-req.json");
  await fs.writeFile(secretReqFile, JSON.stringify(secretReq));
  assert.equal(await runCli(["run", "qgs", "--input", secretReqFile, "--out", path.join(tmp, "qgs-secret-out")], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: makeBuffers().stdout, stderr: makeBuffers().stderr,
  }), 4);

  // H6: Concurrent stale-lock recovery grants strictly 1 winner (no overlapping prepares).
  const raceLockDir = path.join(tmp, "race.lock");
  await fs.mkdir(raceLockDir, { recursive: true });
  await fs.writeFile(path.join(raceLockDir, "owner.json"), JSON.stringify({ token: "stale", pid: 999999998 }));
  const [raceA, raceB] = await Promise.allSettled([
    acquirePrepareLock(raceLockDir),
    acquirePrepareLock(raceLockDir),
  ]);
  const winners = [raceA, raceB].filter((r) => r.status === "fulfilled");
  assert.equal(winners.length, 1, "Concurrent stale-lock recovery must allow strictly 1 winner");
  await winners[0].value();

  // M10: Mutating imported trusted profile JSON does not alter trustedAcceptanceProfile().
  const rawProfileMod = await import("../.agents/skills/quantum-ground-state/acceptance-profiles/supplied-pauli-statevector-v1.1.json", { with: { type: "json" } });
  const { trustedAcceptanceProfile } = await import("../.agents/skills/quantum-ground-state/core/contracts.mjs");
  const findAcc = (p) => p.checks.find((c) => c.id === "vqe.energy-accuracy").threshold;
  const origTol = findAcc(trustedAcceptanceProfile());
  const rawCheck = rawProfileMod.default.checks.find((c) => c.id === "vqe.energy-accuracy");
  const savedRawTol = rawCheck.threshold;
  rawCheck.threshold = 999;
  try {
    assert.equal(findAcc(trustedAcceptanceProfile()), origTol);
  } finally {
    rawCheck.threshold = savedRawTol;
  }
});

test("zero-Python density-matrix verifier checks Bell state, catches tampered negativity, and rejects run", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-dm-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "assets/envs"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/envs/manifest.json"), JSON.stringify({ schemaVersion: 1, environments: {} }));
  await fs.writeFile(path.join(skillRoot, "assets/catalog.json"), JSON.stringify({
    schemaVersion: 1,
    entries: [
      {
        id: "quantum-information-audit",
        domain: "audit",
        title: "Density-Matrix Audit",
        summary: "Multipartite density matrix audit",
        keywords: ["密度矩阵", "density-matrix", "negativity"],
        cardPath: null,
        sdkId: "quantum-information-audit",
        dependencyGroups: [],
        language: "python",
        modules: ["toqito"],
        experimentId: "density-matrix",
        actions: { discover: true, prepare: "not_bundled", compute: "native_sdk", verify: "cli_verify" },
      },
      {
        id: "pulser-dynamics",
        domain: "dynamics",
        title: "Pulser Dynamics",
        summary: "Neutral atom Rydberg pulses",
        keywords: ["pulser", "里德堡"],
        cardPath: null,
        sdkId: "pulser-dynamics",
        dependencyGroups: [],
        language: "python",
        modules: ["pulser"],
        experimentId: null,
        actions: { discover: true, prepare: "not_bundled", compute: "native_sdk", verify: "independent_script" },
      },
    ],
  }));

  // Honest not_bundled reporting for unbundled SDKs and verify-only density-matrix.
  const pulserIo = makeBuffers();
  assert.equal(await runCli(["inspect", "pulser-dynamics"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: pulserIo.stdout, stderr: pulserIo.stderr }), 0);
  assert.equal(JSON.parse(pulserIo.out).environment.state, "not_bundled");

  const dmInspectIo = makeBuffers();
  assert.equal(await runCli(["inspect", "density-matrix", "--schema"], { skillRoot, homeDir: tmp, cwd: tmp, stdout: dmInspectIo.stdout, stderr: dmInspectIo.stderr }), 0);
  const dmInspect = JSON.parse(dmInspectIo.out);
  assert.equal(dmInspect.environment.state, "not_bundled");
  assert.equal(dmInspect.experiment.supportsRun, false);
  assert.equal(dmInspect.experiment.supportsVerify, true);
  assert.equal(dmInspect.experiment.verifyEnvironment.state, "not_required");
  assert.ok(dmInspect.experiment.inputSchema);

  const {
    binary64RequestDigest,
    computeReferenceAnalysis,
    normalizeAuditRequest,
    REQUEST_DIGEST_VERSION,
  } = await import("../.agents/skills/quantum-information-audit/validators/state-math.mjs");

  const bellReq = {
    matrixReal: [
      [0.5, 0, 0, 0.5],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0.5, 0, 0, 0.5],
    ],
    subsystemDimensions: [2, 2],
    transposeSubsystems: [1],
  };
  const norm = normalizeAuditRequest(bellReq);
  const ref = computeReferenceAnalysis(norm);
  const bellFacts = {
    schemaVersion: "1.0",
    packageVersion: "1.3.1",
    requestDigestVersion: REQUEST_DIGEST_VERSION,
    requestDigest: binary64RequestDigest(norm),
    state: {
      dimension: ref.state.dimension,
      trace: ref.state.trace,
      hermiticityResidual: ref.state.hermiticityResidual,
      hermitianPartMinimumEigenvalue: ref.state.hermitianPartMinimumEigenvalue,
      purity: ref.state.purity,
      numericalRank: ref.state.numericalRank,
      toqitoDensity: ref.state.densityByReplayedCriteria,
    },
    partialTranspose: ref.partialTranspose,
  };

  const reqFile = path.join(tmp, "bell-req.json");
  const factsFile = path.join(tmp, "bell-facts.json");
  await fs.writeFile(reqFile, JSON.stringify(bellReq, null, 2));
  await fs.writeFile(factsFile, JSON.stringify(bellFacts, null, 2));

  // Verify-only plugin rejects run cleanly.
  const runIo = makeBuffers();
  assert.equal(await runCli(["run", "density-matrix", "--input", reqFile, "--out", path.join(tmp, "dm-out")], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: runIo.stdout, stderr: runIo.stderr,
  }), 1);
  assert.match(runIo.err, /independent verification only/);

  // Valid Bell state passes zero-Python verification with exit 0.
  const passIo = makeBuffers();
  assert.equal(await runCli(["verify", "density-matrix", "--request", reqFile, "--result", factsFile], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: passIo.stdout, stderr: passIo.stderr,
  }), 0, passIo.err);
  const passJson = JSON.parse(passIo.out);
  assert.equal(passJson.verification.status, "all_checked_passed");
  assert.equal(passJson.verification.independentReferenceUsed, true);
  assert.equal(passJson.scientificAcceptance, "not_evaluated");
  assert.equal(passJson.claim.negativity, 0.5);

  // Tampered negativity (0.5 -> 0) fails with exit 2.
  const badNeg = structuredClone(bellFacts);
  badNeg.partialTranspose.negativity = 0;
  const badNegFile = path.join(tmp, "bell-bad-neg.json");
  await fs.writeFile(badNegFile, JSON.stringify(badNeg, null, 2));
  const failIo = makeBuffers();
  assert.equal(await runCli(["verify", "density-matrix", "--request", reqFile, "--result", badNegFile], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: failIo.stdout, stderr: failIo.stderr,
  }), 2);
  const failJson = JSON.parse(failIo.out);
  assert.equal(failJson.verification.status, "has_failures");
  assert.equal(failJson.verification.observations.find((o) => o.id === "negativity.replayed").status, "fail");
});

test("dependency groups: chemistry->tensor implication, missing_groups, unioning, corrupt record stale, and fail-closed validation", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-groups-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  const algDir = path.join(skillRoot, "assets/envs/quantum-algorithms");
  const pulserDir = path.join(skillRoot, "assets/envs/pulser-dynamics");
  await fs.mkdir(algDir, { recursive: true });
  await fs.mkdir(pulserDir, { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/python"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/python/check_python_install.py"), "# stub\n");

  const algLock = "version = 1\n# quantum-algorithms\n";
  const algSha = createHash("sha256").update(algLock).digest("hex");
  await fs.writeFile(path.join(algDir, "uv.lock"), algLock);
  await fs.writeFile(path.join(algDir, "pyproject.toml"), "[project]\nname = 'alg'\n");

  const pulserLock = "version = 1\n# pulser\n";
  const pulserSha = createHash("sha256").update(pulserLock).digest("hex");
  await fs.writeFile(path.join(pulserDir, "uv.lock"), pulserLock);
  await fs.writeFile(path.join(pulserDir, "pyproject.toml"), "[project]\nname = 'pulser'\n");

  const algSpec = {
    id: "quantum-algorithms",
    language: "python",
    pythonVersion: "3.12",
    projectDir: "envs/quantum-algorithms",
    manifestFile: "pyproject.toml",
    lockFile: "uv.lock",
    lockSha256: algSha,
    manifestSha256: algSha,
    modules: ["qiskit", "pennylane", "quimb", "pyscf"],
    platforms: null,
    groups: ["gradients", "pennylane", "tensor", "chemistry"],
    groupImplications: { chemistry: ["tensor"] },
    scripts: {},
  };
  const pulserSpec = {
    id: "pulser-dynamics",
    language: "python",
    pythonVersion: "3.12",
    projectDir: "envs/pulser-dynamics",
    manifestFile: "pyproject.toml",
    lockFile: "uv.lock",
    lockSha256: pulserSha,
    manifestSha256: pulserSha,
    modules: ["pulser"],
    platforms: null,
    scripts: {},
  };

  await fs.writeFile(path.join(skillRoot, "assets/envs/manifest.json"), JSON.stringify({
    schemaVersion: 1,
    environments: {
      "quantum-algorithms": algSpec,
      "pulser-dynamics": pulserSpec,
    },
  }));
  await fs.writeFile(path.join(skillRoot, "assets/catalog.json"), JSON.stringify({
    schemaVersion: 1,
    entries: [
      {
        id: "quantum-advection",
        domain: "dynamics",
        title: "quantum-advection",
        summary: "Advection algorithm",
        keywords: ["advection"],
        cardPath: null,
        sdkId: "quantum-algorithms",
        dependencyGroups: [],
        language: "python",
        modules: ["qiskit"],
        experimentId: null,
        actions: { discover: true, prepare: "bundled", compute: "native_sdk", verify: "none" },
      },
      {
        id: "quantum-algorithms",
        domain: "general",
        title: "quantum-algorithms",
        summary: "Shared algorithms environment",
        keywords: ["algorithms"],
        cardPath: null,
        sdkId: "quantum-algorithms",
        dependencyGroups: [],
        language: "python",
        modules: ["qiskit", "pennylane", "quimb", "pyscf"],
        experimentId: null,
        actions: { discover: true, prepare: "bundled", compute: "native_sdk", verify: "none" },
      },
      {
        id: "quantum-molecular-dmrg",
        domain: "chemistry",
        title: "quantum-molecular-dmrg",
        summary: "Molecular DMRG with PySCF + quimb",
        keywords: ["dmrg", "chemistry"],
        cardPath: null,
        sdkId: "quantum-algorithms",
        dependencyGroups: ["chemistry"],
        language: "python",
        modules: ["qiskit", "quimb", "pyscf"],
        experimentId: null,
        actions: { discover: true, prepare: "bundled", compute: "native_sdk", verify: "none" },
      },
      {
        id: "pulser-dynamics",
        domain: "dynamics",
        title: "pulser-dynamics",
        summary: "Pulser",
        keywords: ["pulser"],
        cardPath: null,
        sdkId: "pulser-dynamics",
        dependencyGroups: [],
        language: "python",
        modules: ["pulser"],
        experimentId: null,
        actions: { discover: true, prepare: "bundled", compute: "native_sdk", verify: "none" },
      },
    ],
  }));

  // Direct unit tests for normalizeEnvGroups.
  assert.deepEqual(normalizeEnvGroups(algSpec, ["chemistry"]), ["tensor", "chemistry"]);
  assert.deepEqual(normalizeEnvGroups(algSpec, [], { all: true }), ["gradients", "pennylane", "tensor", "chemistry"]);
  assert.throws(() => normalizeEnvGroups(algSpec, ["unknown-group"]), /Unknown dependency group/);
  assert.throws(() => normalizeEnvGroups(pulserSpec, ["chemistry"]), /does not declare optional dependency groups/);
  assert.throws(() => normalizeEnvGroups(pulserSpec, [], { all: true }), /does not declare optional dependency groups/);

  // Inspect exact-id priority: quantum-algorithms must NOT be shadowed by quantum-advection.
  const algInspectIo = makeBuffers();
  assert.equal(await runCli(["inspect", "quantum-algorithms"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: algInspectIo.stdout, stderr: algInspectIo.stderr,
  }), 0, algInspectIo.err);
  assert.equal(JSON.parse(algInspectIo.out).domain.id, "quantum-algorithms");

  // Unknown group fails closed even when environment is not_prepared.
  const badGroupIo = makeBuffers();
  assert.equal(await runCli(["inspect", "quantum-algorithms", "--group", "bogus"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: badGroupIo.stdout, stderr: badGroupIo.stderr,
  }), 1);
  assert.match(badGroupIo.err, /Unknown dependency group/);

  const noGroupSdkIo = makeBuffers();
  assert.equal(await runCli(["inspect", "pulser-dynamics", "--group", "chemistry"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: noGroupSdkIo.stdout, stderr: noGroupSdkIo.stderr,
  }), 1);
  assert.match(noGroupSdkIo.err, /does not declare optional dependency groups/);

  // Inspect quantum-molecular-dmrg reports implied ["tensor", "chemistry"] requestedGroups.
  const dmrgInspectIo = makeBuffers();
  assert.equal(await runCli(["inspect", "quantum-molecular-dmrg"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: dmrgInspectIo.stdout, stderr: dmrgInspectIo.stderr,
  }), 0, dmrgInspectIo.err);
  const dmrgInspect = JSON.parse(dmrgInspectIo.out);
  assert.equal(dmrgInspect.environment.state, "not_prepared");
  assert.deepEqual(dmrgInspect.environment.requestedGroups, ["tensor", "chemistry"]);

  // Fake uv spawn that records args and creates a runnable python stub.
  const realFs = await import("node:fs");
  const recordedUvCalls = [];
  const fakeUvSpawn = (_cmd, args, options) => {
    recordedUvCalls.push({ args: [...args], env: { ...options.env } });
    const targetDir = options.env.UV_PROJECT_ENVIRONMENT;
    const binDir = path.join(targetDir, process.platform === "win32" ? "Scripts" : "bin");
    const pyPath = path.join(binDir, process.platform === "win32" ? "python.exe" : "python");
    realFs.mkdirSync(binDir, { recursive: true });
    realFs.writeFileSync(pyPath, "#!/bin/sh\nexit 0\n");
    if (process.platform !== "win32") realFs.chmodSync(pyPath, 0o755);
    return { status: 0, stdout: "", stderr: "" };
  };

  // Step 1: prepare quantum-algorithms with only --group pennylane.
  const prep1Io = makeBuffers();
  assert.equal(await runCli(["prepare", "quantum-algorithms", "--group", "pennylane"], {
    skillRoot, homeDir: tmp, cwd: tmp, spawn: fakeUvSpawn, verifyPython: () => {}, stdout: prep1Io.stdout, stderr: prep1Io.stderr,
  }), 0, prep1Io.err);
  const prep1 = JSON.parse(prep1Io.out);
  assert.equal(prep1.status, "prepared");
  assert.deepEqual(prep1.groups, ["pennylane"]);
  assert.ok(recordedUvCalls[0].args.includes("--group") && recordedUvCalls[0].args.includes("pennylane"));

  // Step 2: inspecting quantum-molecular-dmrg now reports missing_groups: ["tensor", "chemistry"].
  const missingIo = makeBuffers();
  assert.equal(await runCli(["inspect", "quantum-molecular-dmrg"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: missingIo.stdout, stderr: missingIo.stderr,
  }), 0, missingIo.err);
  const missing = JSON.parse(missingIo.out);
  assert.equal(missing.environment.state, "missing_groups");
  assert.deepEqual(missing.environment.availableGroups, ["pennylane"]);
  assert.deepEqual(missing.environment.missingGroups, ["tensor", "chemistry"]);

  // Step 3: exec quantum-molecular-dmrg fails closed on missing_groups without spawning.
  let execSpawned = false;
  const execMissingIo = makeBuffers();
  assert.equal(await runCli(["exec", "quantum-molecular-dmrg", "--", "-c", "print(1)"], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    spawn: () => { execSpawned = true; return { status: 0 }; },
    stdout: execMissingIo.stdout,
    stderr: execMissingIo.stderr,
  }), 1);
  assert.equal(execSpawned, false);
  assert.match(execMissingIo.err, /ENVIRONMENT_NOT_PREPARED/);
  assert.match(execMissingIo.err, /--group tensor --group chemistry/);

  // Step 4: prepare quantum-molecular-dmrg unions existing ["pennylane"] with ["tensor", "chemistry"].
  const prep2Io = makeBuffers();
  assert.equal(await runCli(["prepare", "quantum-molecular-dmrg"], {
    skillRoot, homeDir: tmp, cwd: tmp, spawn: fakeUvSpawn, verifyPython: () => {}, stdout: prep2Io.stdout, stderr: prep2Io.stderr,
  }), 0, prep2Io.err);
  const prep2 = JSON.parse(prep2Io.out);
  assert.equal(prep2.status, "prepared");
  assert.deepEqual(prep2.groups, ["pennylane", "tensor", "chemistry"]);
  const uv2Args = recordedUvCalls[1].args;
  for (const grp of ["pennylane", "tensor", "chemistry"]) {
    assert.ok(uv2Args.includes(grp), `Expected unioned group ${grp} in uv sync args`);
  }

  // Step 5: corrupt openquantum-groups.json (chemistry without tensor) -> inspect fails closed as stale!
  const paths = resolveRuntimePaths({ skillRoot, homeDir: tmp, cwd: tmp });
  const cacheDir = envCacheDir(paths, algSpec);
  await fs.writeFile(
    path.join(cacheDir, "openquantum-groups.json"),
    JSON.stringify({ schemaVersion: 1, lockSha256: algSha, groups: ["chemistry"] }),
  );
  const staleStatus = await inspectEnvironment(paths, algSpec);
  assert.equal(staleStatus.state, "stale");

  // Step 6 (L-2): repair on an unhealthy venv preserves previously installed valid groups when no --group is passed.
  await fs.writeFile(
    path.join(cacheDir, "openquantum-groups.json"),
    JSON.stringify({ schemaVersion: 1, lockSha256: algSha, groups: ["pennylane", "tensor", "chemistry"] }),
  );
  let verifyAttempts = 0;
  const repairIo = makeBuffers();
  assert.equal(await runCli(["prepare", "quantum-algorithms", "--repair"], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    spawn: fakeUvSpawn,
    verifyPython: () => {
      verifyAttempts += 1;
      if (verifyAttempts === 1) throw new Error("simulated broken wheel");
    },
    stdout: repairIo.stdout,
    stderr: repairIo.stderr,
  }), 0, repairIo.err);
  const repairPayload = JSON.parse(repairIo.out);
  assert.equal(repairPayload.status, "repaired");
  assert.deepEqual(repairPayload.groups, ["pennylane", "tensor", "chemistry"]);

  // Step 7 (L-4): inspect --list/--config/--search reject incompatible --group, --schema, and --limit flags.
  const listWithGroupIo = makeBuffers();
  assert.equal(await runCli(["inspect", "--list", "--group", "chemistry"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: listWithGroupIo.stdout, stderr: listWithGroupIo.stderr,
  }), 1);
  assert.match(listWithGroupIo.err, /--group is only valid/);

  const cfgWithSchemaIo = makeBuffers();
  assert.equal(await runCli(["inspect", "--config", "--schema"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: cfgWithSchemaIo.stdout, stderr: cfgWithSchemaIo.stderr,
  }), 1);
  assert.match(cfgWithSchemaIo.err, /--schema is only valid/);

  const listWithLimitIo = makeBuffers();
  assert.equal(await runCli(["inspect", "--list", "--limit", "5"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: listWithLimitIo.stdout, stderr: listWithLimitIo.stderr,
  }), 1);
  assert.match(listWithLimitIo.err, /--limit is only valid/);
});

test("execInEnvironment & oq exec: secret stripping, CLI arg secret blocking, lock integrity, cwd, and Julia/Python launch", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-exec-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  const pyEnvDir = path.join(skillRoot, "assets/envs/pulser-dynamics");
  const jlEnvDir = path.join(skillRoot, "assets/envs/yao-circuits");
  await fs.mkdir(pyEnvDir, { recursive: true });
  await fs.mkdir(jlEnvDir, { recursive: true });
  await fs.mkdir(path.join(skillRoot, "assets/python"), { recursive: true });
  await fs.mkdir(path.join(skillRoot, "scripts"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/python/check_python_install.py"), "# stub\n");
  await fs.writeFile(path.join(skillRoot, "scripts/evidence.py"), "# evidence stub\n");

  const pyLock = "version = 1\n# pulser\n";
  const pySha = createHash("sha256").update(pyLock).digest("hex");
  await fs.writeFile(path.join(pyEnvDir, "uv.lock"), pyLock);

  const jlLock = "julia_version = \"1.12.7\"\n";
  const jlSha = createHash("sha256").update(jlLock).digest("hex");
  await fs.writeFile(path.join(jlEnvDir, "Manifest.toml"), jlLock);

  const pySpec = {
    id: "pulser-dynamics",
    language: "python",
    pythonVersion: "3.12",
    projectDir: "envs/pulser-dynamics",
    manifestFile: "pyproject.toml",
    lockFile: "uv.lock",
    lockSha256: pySha,
    manifestSha256: pySha,
    modules: ["pulser"],
    platforms: null,
    scripts: {},
  };
  const jlSpec = {
    id: "yao-circuits",
    language: "julia",
    juliaVersion: "1.12.7",
    projectDir: "envs/yao-circuits",
    manifestFile: "Project.toml",
    lockFile: "Manifest.toml",
    lockSha256: jlSha,
    manifestSha256: jlSha,
    modules: ["Yao"],
    platforms: null,
    scripts: {},
  };

  await fs.writeFile(path.join(skillRoot, "assets/envs/manifest.json"), JSON.stringify({
    schemaVersion: 1,
    environments: { "pulser-dynamics": pySpec, "yao-circuits": jlSpec },
  }));
  await fs.writeFile(path.join(skillRoot, "assets/catalog.json"), JSON.stringify({ schemaVersion: 1, entries: [] }));

  // Configure computeThreads=2 in user config.
  await fs.mkdir(path.join(tmp, ".openquantum"), { recursive: true });
  await fs.writeFile(path.join(tmp, ".openquantum/config.json"), JSON.stringify({ schemaVersion: 1, computeThreads: 2 }));

  const paths = resolveRuntimePaths({ skillRoot, homeDir: tmp, cwd: tmp });

  // 1. Fails closed when not_prepared (never invokes spawn).
  await assert.rejects(
    execInEnvironment(paths, pySpec, ["-c", "print(1)"], {
      spawn: () => { throw new Error("must not spawn"); },
    }),
    (err) => err.code === "ENVIRONMENT_NOT_PREPARED" && err.exitCode === 1,
  );

  // 2. CLI blocks secrets in passthrough args with exit 4 (CREDENTIAL_LEAK_BLOCKED).
  const secretArgIo = makeBuffers();
  assert.equal(await runCli(["exec", "pulser-dynamics", "--", "-c", "key='sk-1234567890abcdef123456'"], {
    skillRoot, homeDir: tmp, cwd: tmp, stdout: secretArgIo.stdout, stderr: secretArgIo.stderr,
  }), 4);
  assert.match(secretArgIo.err, /CREDENTIAL_LEAK_BLOCKED/);

  // 3. Prepare both Python and Julia envs with fake spawn, then run execInEnvironment.
  const realFs = await import("node:fs");
  const preparePySpawn = (_cmd, _args, options) => {
    const binDir = path.join(options.env.UV_PROJECT_ENVIRONMENT, process.platform === "win32" ? "Scripts" : "bin");
    const pyPath = path.join(binDir, process.platform === "win32" ? "python.exe" : "python");
    realFs.mkdirSync(binDir, { recursive: true });
    realFs.writeFileSync(pyPath, "#!/bin/sh\nexit 0\n");
    if (process.platform !== "win32") realFs.chmodSync(pyPath, 0o755);
    return { status: 0, stdout: "", stderr: "" };
  };
  await prepareEnvironment(paths, pySpec, { spawn: preparePySpawn, verifyPython: () => {} });
  await prepareEnvironment(paths, jlSpec, { spawn: () => ({ status: 0, stdout: "", stderr: "" }) });

  const workSubdir = path.join(tmp, "run-cwd");
  await fs.mkdir(workSubdir, { recursive: true });

  let capturedPyCall = null;
  const pyExit = await runCli(["exec", "pulser-dynamics", "--cwd", workSubdir, "--", "-c", "print(1)", "--flag"], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    env: {
      PATH: process.env.PATH,
      HOME: tmp,
      OPENAI_API_KEY: "sk-must-be-stripped-1234567890",
      IBM_QUANTUM_TOKEN: "ibm-secret-token",
      AWS_SECRET_ACCESS_KEY: "aws-secret",
      HTTP_PROXY: "http://user:pass@proxy.local:8080",
      PYTHONPATH: "/evil/host/site-packages",
      LD_PRELOAD: "/evil/lib.so",
    },
    spawn: (cmd, args, opts) => {
      capturedPyCall = { cmd, args, opts };
      return { status: 7, stdout: "", stderr: "" };
    },
    stdout: makeBuffers().stdout,
    stderr: makeBuffers().stderr,
  });
  assert.equal(pyExit, 7, "oq exec must propagate child exit code");
  assert.deepEqual(capturedPyCall.args, ["-B", "-c", "print(1)", "--flag"]);
  assert.equal(capturedPyCall.opts.cwd, workSubdir);
  assert.equal(capturedPyCall.opts.env.OPENAI_API_KEY, undefined);
  assert.equal(capturedPyCall.opts.env.IBM_QUANTUM_TOKEN, undefined);
  assert.equal(capturedPyCall.opts.env.AWS_SECRET_ACCESS_KEY, undefined);
  assert.equal(capturedPyCall.opts.env.HTTP_PROXY, undefined);
  assert.equal(capturedPyCall.opts.env.LD_PRELOAD, undefined);
  assert.equal(capturedPyCall.opts.env.PYTHONPATH, path.join(skillRoot, "scripts"));
  assert.equal(capturedPyCall.opts.env.PYTHONNOUSERSITE, "1");
  assert.equal(capturedPyCall.opts.env.OPENQUANTUM_SDK_ID, "pulser-dynamics");
  assert.equal(capturedPyCall.opts.env.OPENQUANTUM_LOCK_SHA256, pySha);
  assert.equal(capturedPyCall.opts.env.OMP_NUM_THREADS, "2");

  // 4. Julia exec passes --startup-file=no, --project, JULIA_DEPOT_PATH, JULIA_NUM_THREADS, and strips secrets.
  let capturedJlCall = null;
  const jlRes = await execInEnvironment(paths, jlSpec, ["script.jl", "--shots=100"], {
    env: { PATH: process.env.PATH, OPENAI_API_KEY: "sk-strip-me-1234567890" },
    cwd: workSubdir,
    spawn: (cmd, args, opts) => {
      capturedJlCall = { cmd, args, opts };
      return { status: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(jlRes.exitCode, 0);
  assert.deepEqual(capturedJlCall.args, ["--startup-file=no", `--project=${jlEnvDir}`, "script.jl", "--shots=100"]);
  assert.equal(capturedJlCall.opts.env.OPENAI_API_KEY, undefined);
  assert.equal(capturedJlCall.opts.env.JULIA_NUM_THREADS, "2");
  assert.ok(capturedJlCall.opts.env.JULIA_DEPOT_PATH.endsWith("julia-depot"));

  // 5. Non-existent --cwd fails cleanly before spawn.
  const badCwdIo = makeBuffers();
  assert.equal(await runCli(["exec", "pulser-dynamics", "--cwd", path.join(tmp, "missing-dir"), "--", "-c", "print(1)"], {
    skillRoot, homeDir: tmp, cwd: tmp, spawn: () => { throw new Error("must not spawn"); }, stdout: badCwdIo.stdout, stderr: badCwdIo.stderr,
  }), 1);
  assert.match(badCwdIo.err, /Working directory does not exist/);

  // 6. Tampered bundled lock file fails closed before spawn.
  await fs.writeFile(path.join(pyEnvDir, "uv.lock"), "tampered\n");
  await assert.rejects(
    execInEnvironment(paths, pySpec, ["-c", "print(1)"], {
      spawn: () => { throw new Error("must not spawn"); },
    }),
    /Bundled lock digest mismatch/,
  );

  // 7 (M-2): Julia prepareEnvironment removes stale marker on failed --repair, verifies post-spawn lock, and handles empty modules.
  const emptyModJlSpec = { ...jlSpec, modules: [] };
  let emptyModProgram = "";
  const emptyModRes = await prepareEnvironment(paths, emptyModJlSpec, {
    repair: true,
    spawn: (_cmd, args) => {
      emptyModProgram = args[args.length - 1];
      return { status: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(emptyModRes.status, "repaired");
  assert.match(emptyModProgram, /Pkg\.precompile\(\)/);
  assert.doesNotMatch(emptyModProgram, /Pkg\.precompile\(\[\]\)/);

  // Failed Julia --repair must clear marker so inspectEnvironment returns not_prepared (NOT stale prepared!).
  await assert.rejects(
    prepareEnvironment(paths, jlSpec, {
      repair: true,
      spawn: () => ({ status: 1, stderr: "simulated julia failure" }),
    }),
    /Julia prepare failed/,
  );
  assert.equal((await inspectEnvironment(paths, jlSpec)).state, "not_prepared");

  // Tampering Manifest.toml during Julia prepare fails closed and writes no marker.
  await assert.rejects(
    prepareEnvironment(paths, jlSpec, {
      spawn: () => {
        realFs.writeFileSync(path.join(jlEnvDir, "Manifest.toml"), "tampered-during-prepare\n");
        return { status: 0, stdout: "", stderr: "" };
      },
    }),
    /Lock file changed during prepare/,
  );
  assert.equal((await inspectEnvironment(paths, jlSpec)).state, "not_prepared");
});

test("oq doctor reports toolchains safely with secret-free fast probes and accurate host/catalog counts", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-doctor-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const skillRoot = path.join(tmp, "skill");
  await fs.mkdir(path.join(skillRoot, "assets/envs"), { recursive: true });
  await fs.writeFile(path.join(skillRoot, "assets/envs/manifest.json"), JSON.stringify({ schemaVersion: 1, environments: {} }));
  await fs.writeFile(path.join(skillRoot, "assets/catalog.json"), JSON.stringify({
    schemaVersion: 1,
    entries: [{ id: "demo", domain: "general", title: "demo", summary: "demo", keywords: [] }],
  }));

  const probeCalls = [];
  const fakeSpawn = (cmd, args, opts) => {
    probeCalls.push({ cmd, args, opts });
    if (cmd === "uv") return { status: 0, stdout: "uv 0.11.1\n", stderr: "" };
    return { status: null, error: Object.assign(new Error("ENOENT"), { code: "ENOENT" }) };
  };

  const io = makeBuffers();
  const code = await runCli(["doctor"], {
    skillRoot,
    homeDir: tmp,
    cwd: tmp,
    env: { PATH: process.env.PATH, HOME: tmp, OPENAI_API_KEY: "sk-must-not-leak-to-doctor" },
    spawn: fakeSpawn,
    stdout: io.stdout,
    stderr: io.stderr,
  });
  assert.equal(code, 0, io.err);
  const payload = JSON.parse(io.out);
  assert.equal(payload.toolchains.node.available, true);
  assert.deepEqual(payload.toolchains.uv, { available: true, version: "uv 0.11.1" });
  assert.deepEqual(payload.toolchains.julia, { available: false, version: null });
  assert.deepEqual(payload.toolchains.lean, { available: false, version: null });
  assert.deepEqual(payload.toolchains.lake, { available: false, version: null });
  assert.equal(payload.catalog.capabilitiesCount, 1);
  assert.equal(payload.catalog.bundledEnvsCount, 0);
  assert.equal(payload.hosts.length, 3);
  for (const call of probeCalls) {
    assert.equal(call.opts.env.OPENAI_API_KEY, undefined, "doctor binary probe must not leak secrets");
    assert.ok(call.opts.timeout <= 5000, "doctor binary probe must have bounded timeout");
  }
});

test("oq install and uninstall: 6-skill copy, retired pruning, third-party preservation, dry-run, and symlink refusal", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-installer-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  // Build a minimal valid 6-skill source suite in tmp (with OpenQuantum openai.yaml signature).
  const sourceSuite = path.join(tmp, "source-skills");
  for (const skillId of SUITE_TOP_LEVEL_SKILLS) {
    await fs.mkdir(path.join(sourceSuite, skillId, "agents"), { recursive: true });
    await fs.writeFile(path.join(sourceSuite, skillId, "SKILL.md"), `# ${skillId}\n`, "utf8");
    await fs.writeFile(
      path.join(sourceSuite, skillId, "agents/openai.yaml"),
      `${OPENQUANTUM_OPENAI_YAML_SIGNATURE} from SKILL.md. Do not edit.\npolicy:\n  allow_implicit_invocation: false\n`,
      "utf8",
    );
  }
  const sourceModeRoot = path.join(sourceSuite, "oq-mode");
  await fs.mkdir(path.join(sourceModeRoot, "assets/envs"), { recursive: true });
  await fs.writeFile(path.join(sourceModeRoot, "assets/envs/manifest.json"), JSON.stringify({ schemaVersion: 1, environments: {} }));
  await fs.writeFile(path.join(sourceModeRoot, "assets/catalog.json"), JSON.stringify({ schemaVersion: 1, entries: [] }));

  const fakeHome = path.join(tmp, "home");
  await fs.mkdir(fakeHome, { recursive: true });

  // Seed retired dirs and third-party skills in ~/.agents/skills and ~/.claude/skills.
  const agentsTarget = path.join(fakeHome, ".agents/skills");
  const claudeTarget = path.join(fakeHome, ".claude/skills");
  await fs.mkdir(path.join(agentsTarget, "openquantum-mode"), { recursive: true });
  await fs.writeFile(path.join(agentsTarget, "openquantum-mode/SKILL.md"), "retired\n");
  await fs.mkdir(path.join(agentsTarget, "q-verify"), { recursive: true });
  await fs.mkdir(path.join(agentsTarget, "my-third-party-skill"), { recursive: true });
  await fs.writeFile(path.join(agentsTarget, "my-third-party-skill/SKILL.md"), "keep-me\n");
  await fs.mkdir(path.join(claudeTarget, "claude-third-party"), { recursive: true });
  await fs.writeFile(path.join(claudeTarget, "claude-third-party/SKILL.md"), "keep-claude\n");

  // 1. Dry-run previews without modifying disk.
  const dryRes = await installSkillSuite({
    sourceSkillsRoot: sourceSuite,
    hosts: ["codex", "claude"],
    homeDir: fakeHome,
    dryRun: true,
  });
  assert.equal(dryRes.dryRun, true);
  assert.equal(dryRes.targets.length, 2);
  assert.ok(await fs.stat(path.join(agentsTarget, "openquantum-mode")));
  await assert.rejects(fs.stat(path.join(agentsTarget, "oq-mode")));

  // 2. Real install via CLI --host all installs to 3 deduplicated roots, prunes retired dirs, keeps third-party skills.
  const installIo = makeBuffers();
  assert.equal(await runCli(["install", "--host", "all"], {
    skillRoot: sourceModeRoot, homeDir: fakeHome, cwd: tmp, stdout: installIo.stdout, stderr: installIo.stderr,
  }), 0, installIo.err);
  const installOut = JSON.parse(installIo.out);
  assert.equal(installOut.targets.length, 3);

  assert.deepEqual(
    (await fs.readdir(agentsTarget)).sort(),
    [...SUITE_TOP_LEVEL_SKILLS, "my-third-party-skill"].sort(),
  );
  assert.equal(await fs.readFile(path.join(agentsTarget, "my-third-party-skill/SKILL.md"), "utf8"), "keep-me\n");
  assert.equal(await fs.readFile(path.join(claudeTarget, "claude-third-party/SKILL.md"), "utf8"), "keep-claude\n");

  // inspectInstalledHosts reports all 3 roots as installed with 0 retired.
  const hostReport = await inspectInstalledHosts({ homeDir: fakeHome });
  assert.equal(hostReport.length, 3);
  for (const item of hostReport) {
    assert.equal(item.status, "installed");
    assert.equal(item.installedCount, SUITE_TOP_LEVEL_SKILLS.length);
    assert.deepEqual(item.retired, []);
  }

  // 3. Symlink refusal tests (target dir symlink, parent dir symlink, skill subdir symlink, retired symlink).
  const symlinkVictim = path.join(tmp, "victim-real-dir");
  await fs.mkdir(symlinkVictim, { recursive: true });
  await fs.writeFile(path.join(symlinkVictim, "precious.txt"), "untouched\n");

  const symlinkTarget = path.join(tmp, "symlink-target");
  await fs.symlink(symlinkVictim, symlinkTarget);
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: symlinkTarget }),
    /Refusing to operate through symbolic link/,
  );
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: symlinkTarget, dryRun: true }),
    /Refusing to operate through symbolic link/,
  );
  await assert.rejects(
    uninstallSkillSuite({ targetDir: symlinkTarget }),
    /Refusing to operate through symbolic link/,
  );

  // Symlinked intermediate host parent (~/.claude -> symlinkVictim) refused on install & uninstall.
  const symlinkHome = path.join(tmp, "symlink-home");
  await fs.mkdir(symlinkHome, { recursive: true });
  await fs.symlink(symlinkVictim, path.join(symlinkHome, ".claude"));
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, hosts: ["claude"], homeDir: symlinkHome }),
    /Refusing to operate through symbolic link/,
  );
  await assert.rejects(
    uninstallSkillSuite({ hosts: ["claude"], homeDir: symlinkHome }),
    /Refusing to operate through symbolic link/,
  );

  // Symlinked skill subdir inside real target dir refused BEFORE deleting retired dirs (atomic pre-flight!).
  const atomicTarget = path.join(tmp, "atomic-target");
  await fs.mkdir(path.join(atomicTarget, RETIRED_OPENQUANTUM_SKILLS[0]), { recursive: true });
  await fs.symlink(symlinkVictim, path.join(atomicTarget, "oq-mode"));
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: atomicTarget }),
    /Refusing to operate through symbolic link/,
  );
  assert.ok(await fs.stat(path.join(atomicTarget, RETIRED_OPENQUANTUM_SKILLS[0])), "Pre-flight refusal must not partially delete retired dirs");
  assert.equal(await fs.readFile(path.join(symlinkVictim, "precious.txt"), "utf8"), "untouched\n");

  // 4. Uninstall via CLI removes only OQ skills and preserves third-party skills.
  const uninstallIo = makeBuffers();
  assert.equal(await runCli(["uninstall", "--host", "codex", "--host", "claude"], {
    skillRoot: sourceModeRoot, homeDir: fakeHome, cwd: tmp, stdout: uninstallIo.stdout, stderr: uninstallIo.stderr,
  }), 0, uninstallIo.err);
  assert.deepEqual(await fs.readdir(agentsTarget), ["my-third-party-skill"]);
  assert.deepEqual(await fs.readdir(claudeTarget), ["claude-third-party"]);
  assert.equal(await fs.readFile(path.join(agentsTarget, "my-third-party-skill/SKILL.md"), "utf8"), "keep-me\n");

  // Unknown or empty host rejected cleanly.
  const badHostIo = makeBuffers();
  assert.equal(await runCli(["install", "--host", "unknown-agent"], {
    skillRoot: sourceModeRoot, homeDir: fakeHome, cwd: tmp, stdout: badHostIo.stdout, stderr: badHostIo.stderr,
  }), 1);
  assert.match(badHostIo.err, /Unknown host/);

  // 5 (H-1): Colliding third-party skill & regular file at skill/retired paths.
  const collideTarget = path.join(tmp, "collide-target");
  await fs.mkdir(path.join(collideTarget, "grill"), { recursive: true });
  await fs.writeFile(path.join(collideTarget, "grill/SKILL.md"), "# Third-party grill\n", "utf8");
  await fs.writeFile(path.join(collideTarget, "grill/custom.txt"), "third-party-data\n", "utf8");
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: collideTarget }),
    /Refusing to overwrite non-OpenQuantum skill directory/,
  );
  assert.equal(await fs.readFile(path.join(collideTarget, "grill/custom.txt"), "utf8"), "third-party-data\n");
  const skipUninstall = await uninstallSkillSuite({ targetDir: collideTarget });
  assert.deepEqual(skipUninstall.targets[0].removed, []);
  assert.deepEqual(skipUninstall.targets[0].skippedNonManaged, ["grill"]);
  assert.equal(await fs.readFile(path.join(collideTarget, "grill/custom.txt"), "utf8"), "third-party-data\n");

  // Regular file colliding with a skill name is rejected on both install and uninstall.
  const fileTarget = path.join(tmp, "file-target");
  await fs.mkdir(fileTarget, { recursive: true });
  await fs.writeFile(path.join(fileTarget, "grill"), "plain-file\n", "utf8");
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: fileTarget }),
    /Refusing to overwrite non-directory path/,
  );
  await assert.rejects(
    uninstallSkillSuite({ targetDir: fileTarget }),
    /Refusing to operate on non-directory path/,
  );
  assert.equal(await fs.readFile(path.join(fileTarget, "grill"), "utf8"), "plain-file\n");

  // inspectInstalledHosts does NOT count third-party grill/ as an OpenQuantum skill.
  const foreignHome = path.join(tmp, "foreign-home");
  await fs.mkdir(path.join(foreignHome, ".agents/skills/grill"), { recursive: true });
  await fs.writeFile(path.join(foreignHome, ".agents/skills/grill/SKILL.md"), "# Foreign grill\n", "utf8");
  const foreignInspect = await inspectInstalledHosts({ homeDir: foreignHome });
  const agentsEntry = foreignInspect.find((entry) => entry.hosts.includes("codex"));
  assert.equal(agentsEntry.installedCount, 0);
  assert.equal(agentsEntry.status, "not_installed");

  // 6 (H-2a): Ancestor symlink on --target (<tmp>/sym/nested) refused on both install & uninstall.
  const ancestorVictim = path.join(tmp, "ancestor-victim");
  await fs.mkdir(ancestorVictim, { recursive: true });
  const ancestorSym = path.join(tmp, "ancestor-sym");
  await fs.symlink(ancestorVictim, ancestorSym);
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: path.join(ancestorSym, "nested") }),
    /Refusing to operate through symbolic link/,
  );
  await assert.rejects(
    uninstallSkillSuite({ targetDir: path.join(ancestorSym, "nested") }),
    /Refusing to operate through symbolic link/,
  );
  assert.deepEqual(await fs.readdir(ancestorVictim), []);

  // 7 (H-2b): Symlink inside --source refused before touching target.
  const poisonedSource = path.join(tmp, "poisoned-source");
  await fs.cp(sourceSuite, poisonedSource, { recursive: true });
  await fs.rm(path.join(poisonedSource, "grill/SKILL.md"));
  await fs.symlink(path.join(symlinkVictim, "precious.txt"), path.join(poisonedSource, "grill/SKILL.md"));
  const cleanTarget = path.join(tmp, "clean-target-for-poison");
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: poisonedSource, targetDir: cleanTarget }),
    /Refusing to operate through symbolic link/,
  );
  await assert.rejects(fs.stat(cleanTarget));

  // 8 (H-2c): Symlink pointing to source itself (--target <sym-to-source>) refused (never already_source).
  const targetToSourceSym = path.join(tmp, "target-to-source-sym");
  await fs.symlink(sourceSuite, targetToSourceSym);
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, targetDir: targetToSourceSym }),
    /Refusing to operate through symbolic link/,
  );

  // 9 (M-1): Multi-host install & uninstall are atomic across targets (earlier target untouched if later target fails).
  const atomicHome = path.join(tmp, "atomic-multi-home");
  await fs.mkdir(atomicHome, { recursive: true });
  await fs.symlink(symlinkVictim, path.join(atomicHome, ".claude"));
  await assert.rejects(
    installSkillSuite({ sourceSkillsRoot: sourceSuite, hosts: ["codex", "claude"], homeDir: atomicHome }),
    /Refusing to operate through symbolic link/,
  );
  await assert.rejects(fs.stat(path.join(atomicHome, ".agents/skills/oq-mode")));

  // Install into codex only, then verify multi-host uninstall with symlinked .claude does not touch codex.
  await installSkillSuite({ sourceSkillsRoot: sourceSuite, hosts: ["codex"], homeDir: atomicHome });
  await assert.rejects(
    uninstallSkillSuite({ hosts: ["codex", "claude"], homeDir: atomicHome }),
    /Refusing to operate through symbolic link/,
  );
  assert.ok(await fs.stat(path.join(atomicHome, ".agents/skills/oq-mode/SKILL.md")));
});

test("oq install and uninstall --host auto detects present hosts safely and falls back to shared .agents/skills", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-runtime-auto-host-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  const sourceSuite = path.join(tmp, "source-skills");
  for (const skillId of SUITE_TOP_LEVEL_SKILLS) {
    await fs.mkdir(path.join(sourceSuite, skillId, "agents"), { recursive: true });
    await fs.writeFile(path.join(sourceSuite, skillId, "SKILL.md"), `# ${skillId}\n`, "utf8");
    await fs.writeFile(
      path.join(sourceSuite, skillId, "agents/openai.yaml"),
      `${OPENQUANTUM_OPENAI_YAML_SIGNATURE} from SKILL.md. Do not edit.\npolicy:\n  allow_implicit_invocation: false\n`,
      "utf8",
    );
  }
  const sourceModeRoot = path.join(sourceSuite, "oq-mode");
  await fs.mkdir(path.join(sourceModeRoot, "assets/envs"), { recursive: true });
  await fs.writeFile(path.join(sourceModeRoot, "assets/envs/manifest.json"), JSON.stringify({ schemaVersion: 1, environments: {} }));
  await fs.writeFile(path.join(sourceModeRoot, "assets/catalog.json"), JSON.stringify({ schemaVersion: 1, entries: [] }));

  // 1. Fresh home with no agent directories falls back to ~/.agents/skills without creating .claude or .cursor.
  const emptyHome = path.join(tmp, "empty-home");
  await fs.mkdir(emptyHome, { recursive: true });
  assert.deepEqual(detectAvailableHosts({ homeDir: emptyHome }), []);
  const emptyRes = await installSkillSuite({ sourceSkillsRoot: sourceSuite, hosts: ["auto"], homeDir: emptyHome });
  assert.equal(emptyRes.targets.length, 1);
  assert.equal(emptyRes.targets[0].dir, path.join(emptyHome, ".agents/skills"));
  await assert.rejects(fs.stat(path.join(emptyHome, ".claude")));
  await assert.rejects(fs.stat(path.join(emptyHome, ".cursor")));

  // 2. Claude-only home installs strictly to ~/.claude/skills.
  const claudeOnlyHome = path.join(tmp, "claude-only-home");
  await fs.mkdir(path.join(claudeOnlyHome, ".claude"), { recursive: true });
  assert.deepEqual(detectAvailableHosts({ homeDir: claudeOnlyHome }), ["claude"]);
  const claudeRes = await installSkillSuite({ sourceSkillsRoot: sourceSuite, hosts: ["auto"], homeDir: claudeOnlyHome });
  assert.equal(claudeRes.targets.length, 1);
  assert.equal(claudeRes.targets[0].dir, path.join(claudeOnlyHome, ".claude/skills"));
  await assert.rejects(fs.stat(path.join(claudeOnlyHome, ".agents")));
  await assert.rejects(fs.stat(path.join(claudeOnlyHome, ".cursor")));

  // 3. Mixed home (.codex + .claude) installs to both roots via CLI --host auto, leaves .cursor untouched, and uninstalls cleanly.
  const mixedHome = path.join(tmp, "mixed-home");
  await fs.mkdir(path.join(mixedHome, ".codex"), { recursive: true });
  await fs.mkdir(path.join(mixedHome, ".claude"), { recursive: true });
  const installIo = makeBuffers();
  assert.equal(await runCli(["install", "--host", "auto"], {
    skillRoot: sourceModeRoot, homeDir: mixedHome, cwd: tmp, stdout: installIo.stdout, stderr: installIo.stderr,
  }), 0, installIo.err);
  const installOut = JSON.parse(installIo.out);
  assert.deepEqual(
    installOut.targets.map((item) => item.dir).sort(),
    [path.join(mixedHome, ".agents/skills"), path.join(mixedHome, ".claude/skills")].sort(),
  );
  await assert.rejects(fs.stat(path.join(mixedHome, ".cursor")));

  const uninstallIo = makeBuffers();
  assert.equal(await runCli(["uninstall", "--host", "auto"], {
    skillRoot: sourceModeRoot, homeDir: mixedHome, cwd: tmp, stdout: uninstallIo.stdout, stderr: uninstallIo.stderr,
  }), 0, uninstallIo.err);
  assert.deepEqual(await fs.readdir(path.join(mixedHome, ".agents/skills")), []);
  assert.deepEqual(await fs.readdir(path.join(mixedHome, ".claude/skills")), []);

  // 4. OpenCode (.config/opencode) + Cursor (.cursor) detected cleanly; symlinked .claude is ignored by auto-detection.
  const symHome = path.join(tmp, "sym-auto-home");
  const symTarget = path.join(tmp, "sym-target-outside");
  await fs.mkdir(symTarget, { recursive: true });
  await fs.mkdir(path.join(symHome, ".config/opencode"), { recursive: true });
  await fs.mkdir(path.join(symHome, ".cursor"), { recursive: true });
  await fs.symlink(symTarget, path.join(symHome, ".claude"));
  assert.deepEqual(detectAvailableHosts({ homeDir: symHome }), ["opencode", "cursor"]);
  const symRes = await installSkillSuite({ sourceSkillsRoot: sourceSuite, hosts: ["auto"], homeDir: symHome });
  assert.deepEqual(
    symRes.targets.map((item) => item.dir).sort(),
    [path.join(symHome, ".agents/skills"), path.join(symHome, ".cursor/skills")].sort(),
  );
  assert.deepEqual(await fs.readdir(symTarget), []);
});

test("acquirePrepareLock paused stale-lock recovery cannot evict a newer live holder", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-prepare-lock-toctou-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const lockDir = path.join(tmp, "prepare.lock");
  const deadPid = 999999997;
  await fs.mkdir(lockDir, { recursive: true });
  await fs.writeFile(path.join(lockDir, "owner-dead.json"), JSON.stringify({ token: "dead", pid: deadPid }));

  let atUnlinkResolve;
  const atUnlink = new Promise((resolve) => { atUnlinkResolve = resolve; });
  let releaseUnlink;
  const unlinkGate = new Promise((resolve) => { releaseUnlink = resolve; });

  const fsForP1 = {
    ...fs,
    async unlink(target) {
      if (path.basename(target) === "owner-dead.json") {
        atUnlinkResolve();
        await unlinkGate;
      }
      return fs.unlink(target);
    },
  };
  const isAlive = (pid) => pid !== deadPid;

  // p1 sees dead owner-dead.json and pauses right before unlinking it.
  const p1 = acquirePrepareLock(lockDir, { fsOps: fsForP1, isAlive });
  await atUnlink;

  // p2 recovers owner-dead.json and atomically publishes its live lock directory.
  const releaseP2 = await acquirePrepareLock(lockDir, { isAlive });
  const entriesHeldByP2 = await fs.readdir(lockDir);
  assert.equal(entriesHeldByP2.length, 1);

  // p1 resumes stale unlink + rmdir; neither can touch p2's live owner-<token>.json, so p1 must fail.
  releaseUnlink();
  await assert.rejects(p1, /Another prepare process .* holds/);
  assert.deepEqual(await fs.readdir(lockDir), entriesHeldByP2);

  await releaseP2();
  await assert.rejects(fs.stat(lockDir), { code: "ENOENT" });
});
