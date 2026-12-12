import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateExperiment as frozenValidateQec } from "../.agents/skills/qec-memory-experiment/validators/validate-result.mjs";
import { runCli } from "../src/skill-suite/runtime/cli.mjs";
import { envCacheDir, inspectEnvironment, prepareEnvironment } from "../src/skill-suite/runtime/env-store.mjs";
import { boundedStdoutJson, MAX_STDOUT_BYTES } from "../src/skill-suite/runtime/evidence.mjs";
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

test("boundedStdoutJson caps oversized payloads within 16 KiB", () => {
  const huge = {
    schemaVersion: 1,
    experiment: "qec-memory",
    execution: "completed",
    summary: { giantArray: "x".repeat(MAX_STDOUT_BYTES * 3) },
    files: { facts: "/tmp/facts.json" },
    scientificAcceptance: "not_evaluated",
  };
  const rendered = boundedStdoutJson(huge);
  assert.ok(Buffer.byteLength(rendered, "utf8") <= MAX_STDOUT_BYTES);
  const parsed = JSON.parse(rendered);
  assert.equal(parsed.truncatedForStdout, true);
  assert.equal(parsed.files.facts, "/tmp/facts.json");
});
