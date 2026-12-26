import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { buildSkillSuite } from "../scripts/build-skill-suite.mjs";
import { verifySkillSuiteRelease } from "../src/skill-suite/packager/verify-release.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

test("buildSkillSuite produces a self-contained release with 110 community SDK locks passing all 7 gates", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-build-suite-test-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  const built = await buildSkillSuite({ outputRoot: tmp, verify: true });
  assert.equal(built.verification.verified, true);
  assert.deepEqual(built.verification.topLevelSkills, [
    "grill", "lean-verify", "literature-check", "madscientists", "oldschool",
    "oq-mode", "oq-setup", "reviewer2", "scooped",
  ]);
  assert.deepEqual(built.release.topLevelSkills, built.verification.topLevelSkills);
  assert.equal(built.release.domainsCount, 202, `Expected 202 structured catalog capabilities, got ${built.release.domainsCount}`);
  assert.equal(built.release.curatedDomainsCount, 6);
  assert.ok(built.release.sourceRef, "Expected explicit sourceRef in release.json");
  assert.equal(built.release.bundledEnvIds.length, 110, `Expected 110 bundled community SDK locks, got ${built.release.bundledEnvIds.length}`);
  assert.equal(built.release.bundledEnvIds.includes("mitiq-error-mitigation"), false, "GPL mitiq must NEVER be in bundledEnvIds");
  for (const expectedId of [
    "qec-memory-experiment",
    "quantum-circuit-verification",
    "quantum-information-audit",
    "pulser-dynamics",
    "quantum-algorithms",
    "cudaq-simulation",
    "mimiq-simulation",
    "yao-circuits",
  ]) {
    assert.ok(built.release.bundledEnvIds.includes(expectedId), `Expected ${expectedId} in bundledEnvIds`);
  }

  const modeDir = path.join(built.skillsOut, "oq-mode");
  const router = await fs.readFile(path.join(modeDir, "SKILL.md"), "utf8");
  for (const id of ["oldschool", "reviewer2", "scooped"]) {
    assert.ok(router.includes(`../${id}/SKILL.md`), `Missing oq-mode route to ${id}`);
    const metadata = parse(await fs.readFile(path.join(built.skillsOut, id, "agents/openai.yaml"), "utf8"));
    assert.match(metadata.interface.display_name, /\p{Script=Han}/u);
    assert.match(metadata.interface.short_description, /\p{Script=Han}/u);
  }
  const principles = await fs.readdir(path.join(modeDir, "principles"));
  const playbooks = await fs.readdir(path.join(modeDir, "playbooks"));
  const templates = await fs.readdir(path.join(modeDir, "templates"));
  const domainCards = (await fs.readdir(path.join(modeDir, "domains"))).sort();
  assert.ok(principles.length >= 14, `Expected >= 14 principles, got ${principles.length}`);
  assert.ok(playbooks.length >= 16, `Expected >= 16 playbooks, got ${playbooks.length}`);
  assert.equal(domainCards.length, 6, `Only curated pitfall cards should be emitted under domains/, got ${domainCards.length}`);
  assert.equal(domainCards.includes("mitiq-error-mitigation.md"), false, "GPL mitiq wrapper text must not be bundled");
  await fs.access(path.join(modeDir, "LICENSE"));
  const notices = await fs.readFile(path.join(modeDir, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.match(notices, /quantum-ground-state/);

  for (const requiredTemplate of ["CONVENTIONS.md", "DECISION.md", "HANDOFF.md", "MISSION.md", "LEARNING-RECORD.md", "LAB-SCAFFOLD.md", "TRAIL.tsv"]) {
    assert.ok(templates.includes(requiredTemplate), `Missing template ${requiredTemplate}`);
  }

  // Verify structured 202-capability catalog.json and 100% parity with assets/envs/manifest.json.
  const catalog = JSON.parse(await fs.readFile(path.join(modeDir, "assets/catalog.json"), "utf8"));
  const envManifest = JSON.parse(await fs.readFile(path.join(modeDir, "assets/envs/manifest.json"), "utf8"));
  assert.equal(catalog.entries.length, 202);
  assert.equal(Object.keys(envManifest.environments).length, 110);
  assert.equal(Object.hasOwn(envManifest.environments, "mitiq-error-mitigation"), false);
  assert.deepEqual(envManifest.environments["cudaq-simulation"].platforms, ["linux-x64", "linux-arm64", "darwin-arm64"]);
  assert.deepEqual(envManifest.environments["mimiq-simulation"].platforms, ["darwin-arm64", "linux-x64", "win32-x64"]);
  assert.deepEqual(envManifest.environments["quantum-algorithms"].groupImplications, { chemistry: ["tensor"] });

  const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]));
  assert.equal(byId.get("pyzx-optimization").domain, "circuit");
  assert.equal(byId.get("quantum-molecular-dmrg").sdkId, "quantum-algorithms");
  assert.deepEqual(byId.get("quantum-molecular-dmrg").dependencyGroups, ["chemistry"]);
  assert.equal(byId.get("quantum-molecular-dmrg").actions.prepare, "bundled");
  assert.equal(byId.get("quantum-guide-simulators-pennylane").sdkId, "quantum-algorithms");
  assert.deepEqual(byId.get("quantum-guide-simulators-pennylane").dependencyGroups, ["pennylane"]);
  assert.equal(byId.get("pasqal-experiments").sdkId, "pulser-dynamics");
  assert.equal(byId.get("pasqal-experiments").actions.prepare, "bundled");
  assert.equal(byId.get("quantum-information-audit").actions.verify, "cli_verify");
  assert.equal(byId.get("quantum-information-audit").actions.prepare, "bundled");
  assert.equal(byId.get("mitiq-error-mitigation").actions.prepare, "not_bundled");
  assert.equal(byId.get("mitiq-error-mitigation").cardPath, null);
  assert.match(byId.get("mitiq-error-mitigation").licenseNote, /GPL-3\.0-only/);

  // Verify bundled oq.mjs bilingual search, bundled not_prepared, and zero-Python density-matrix verifier.
  const oqBin = path.join(modeDir, "scripts/oq.mjs");
  const env = { PATH: process.env.PATH, HOME: tmp, OPENQUANTUM_CACHE_DIR: path.join(tmp, "cache") };

  for (const [query, expectedId] of [
    ["pulser", "pulser-dynamics"],
    ["量子纠错", "qec-memory-experiment"],
    ["表面码", "qec-memory-experiment"],
    ["基态能量", "quantum-ground-state"],
    ["电路等价", "quantum-circuit-verification"],
    ["密度矩阵", "quantum-information-audit"],
  ]) {
    const search = spawnSync(process.execPath, [oqBin, "inspect", "--search", query], { cwd: tmp, env, encoding: "utf8" });
    assert.equal(search.status, 0, search.stderr);
    const parsed = JSON.parse(search.stdout);
    assert.ok(parsed.matches.some((item) => item.id === expectedId), `Query "${query}" must recall "${expectedId}", got ${parsed.matches.map((m) => m.id).join(", ")}`);
  }

  const dmVerify = spawnSync(process.execPath, [
    oqBin,
    "verify",
    "density-matrix",
    "--request",
    path.join(modeDir, "assets/examples/density-matrix-bell-request.json"),
    "--result",
    path.join(modeDir, "assets/examples/density-matrix-bell-facts.json"),
  ], { cwd: tmp, env, encoding: "utf8" });
  assert.equal(dmVerify.status, 0, dmVerify.stderr);
  assert.equal(JSON.parse(dmVerify.stdout).verification.status, "all_checked_passed");

  // Verify lean-verify bundles pinned Lean 4.35.0 templates.
  const leanToolchain = await fs.readFile(path.join(built.skillsOut, "lean-verify/assets/lean/lean-toolchain"), "utf8");
  assert.match(leanToolchain, /4\.35\.0/);

  // Verify repo bin/oq.mjs entrypoint (executable bit, SUITE_NOT_BUILT guard, doctor, inspect, exec fail-closed).
  const repoBin = path.join(REPO_ROOT, "bin/oq.mjs");
  const repoInstaller = path.join(REPO_ROOT, "scripts/install-skill-suite.mjs");
  if (process.platform !== "win32") {
    assert.ok((await fs.stat(repoBin)).mode & 0o111, "bin/oq.mjs must be executable");
    assert.ok((await fs.stat(repoInstaller)).mode & 0o111, "scripts/install-skill-suite.mjs must be executable");
  }

  const helpRun = spawnSync(process.execPath, [repoBin, "--help"], {
    cwd: tmp,
    env: { ...env, OPENQUANTUM_SKILL_SUITE_ROOT: path.join(tmp, "missing-suite") },
    encoding: "utf8",
  });
  assert.equal(helpRun.status, 0, helpRun.stderr);
  assert.match(helpRun.stdout, /oq exec/);
  assert.match(helpRun.stdout, /oq doctor/);
  assert.match(helpRun.stdout, /oq install/);

  const notBuiltDir = path.join(tmp, "missing-suite");
  const notBuiltRun = spawnSync(process.execPath, [repoBin, "doctor"], {
    cwd: tmp,
    env: { ...env, OPENQUANTUM_SKILL_SUITE_ROOT: notBuiltDir },
    encoding: "utf8",
  });
  assert.equal(notBuiltRun.status, 1);
  assert.match(notBuiltRun.stderr, /SUITE_NOT_BUILT/);
  assert.ok(notBuiltRun.stderr.includes(notBuiltDir), "SUITE_NOT_BUILT error must report actual BUILT_MODE_ROOT");

  const binEnv = { ...env, OPENQUANTUM_SKILL_SUITE_ROOT: modeDir };
  const binDoctor = spawnSync(process.execPath, [repoBin, "doctor"], { cwd: tmp, env: binEnv, encoding: "utf8" });
  assert.equal(binDoctor.status, 0, binDoctor.stderr);
  const doctorPayload = JSON.parse(binDoctor.stdout);
  assert.equal(doctorPayload.catalog.capabilitiesCount, 202);
  assert.equal(doctorPayload.catalog.bundledEnvsCount, 110);

  const binDmrg = spawnSync(process.execPath, [repoBin, "inspect", "quantum-molecular-dmrg"], { cwd: tmp, env: binEnv, encoding: "utf8" });
  assert.equal(binDmrg.status, 0, binDmrg.stderr);
  assert.deepEqual(JSON.parse(binDmrg.stdout).environment.requestedGroups, ["tensor", "chemistry"]);

  // L-1: experiment alias "toqito" resolves domainEntry via capabilityId quantum-information-audit.
  const binToqito = spawnSync(process.execPath, [repoBin, "inspect", "toqito"], { cwd: tmp, env: binEnv, encoding: "utf8" });
  assert.equal(binToqito.status, 0, binToqito.stderr);
  const toqitoPayload = JSON.parse(binToqito.stdout);
  assert.equal(toqitoPayload.domain.id, "quantum-information-audit");
  assert.equal(toqitoPayload.environment.state, "not_prepared");
  assert.equal(toqitoPayload.experiment.verifyEnvironment.state, "not_required");

  const binExecFail = spawnSync(process.execPath, [repoBin, "exec", "pulser-dynamics", "--", "-c", "print(1)"], { cwd: tmp, env: binEnv, encoding: "utf8" });
  assert.equal(binExecFail.status, 1);
  assert.match(binExecFail.stderr, /ENVIRONMENT_NOT_PREPARED/);
});

test("buildSkillSuite tolerates missing git in containers and CRLF checkouts on Windows", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-build-suite-portable-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  const built = await buildSkillSuite({
    outputRoot: tmp,
    verify: false,
    gitEnv: { PATH: "" },
  });
  assert.equal(built.release.commit, "unknown");
  assert.equal(built.release.sourceRef, "main");
  assert.equal(built.release.dirty, false);

  const modeSkillPath = path.join(built.skillsOut, "oq-mode/SKILL.md");
  const lfContent = await fs.readFile(modeSkillPath, "utf8");
  assert.equal(lfContent.includes("\r\n"), false, "Built SKILL.md must normalize line endings to LF");

  await fs.writeFile(modeSkillPath, lfContent.replace(/\n/g, "\r\n"), "utf8");
  const verification = await verifySkillSuiteRelease(built.skillsOut);
  assert.equal(verification.verified, true);
  assert.equal(verification.modeEntryChars, lfContent.length);
  assert.ok(verification.modeEntryChars <= 4000);
});

test("release rejects broken research links and sibling references outside their skill", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-build-suite-links-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const { skillsOut } = await buildSkillSuite({ outputRoot: tmp, verify: false });
  const review = path.join(skillsOut, "reviewer2/playbooks/first-review.md");
  for (const [link, error] of [
    ["[missing](absent.md)", { code: "ENOENT" }],
    ["[escape](../../scooped/SKILL.md)", /Gate 4.*escapes/],
    ["`../missing/SKILL.md`", /Gate 4.*missing/],
    ["`../oq-mode/absent.md`", { code: "ENOENT" }],
    ["`../oq-mode/../scooped/SKILL.md`", /Gate 4.*sibling/],
  ]) {
    await fs.writeFile(review, link);
    await assert.rejects(verifySkillSuiteRelease(skillsOut), error);
  }
});
