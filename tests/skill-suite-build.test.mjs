import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSkillSuite } from "../scripts/build-skill-suite.mjs";
import { EXPECTED_TOP_LEVEL_SKILLS } from "../src/skill-suite/packager/verify-release.mjs";

test("buildSkillSuite produces a self-contained 6-skill release passing all 7 gates", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "oq-build-suite-test-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  const built = await buildSkillSuite({ outputRoot: tmp, verify: true });
  assert.equal(built.verification.verified, true);
  assert.deepEqual(built.verification.topLevelSkills, [...EXPECTED_TOP_LEVEL_SKILLS]);
  assert.equal(built.release.domainsCount, 202, `Expected 202 structured catalog capabilities, got ${built.release.domainsCount}`);
  assert.equal(built.release.curatedDomainsCount, 6);
  assert.ok(built.release.sourceRef, "Expected explicit sourceRef in release.json");
  assert.deepEqual(built.release.bundledEnvIds.sort(), ["qec-memory-experiment", "quantum-circuit-verification"]);

  const modeDir = path.join(built.skillsOut, "oq-mode");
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

  // Verify structured 202-capability catalog.json recovers all 67 SDK mappings & fixes pyzx classification.
  const catalog = JSON.parse(await fs.readFile(path.join(modeDir, "assets/catalog.json"), "utf8"));
  assert.equal(catalog.entries.length, 202);
  const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]));
  assert.equal(byId.get("pyzx-optimization").domain, "circuit");
  assert.equal(byId.get("quantum-molecular-dmrg").sdkId, "quantum-algorithms");
  assert.deepEqual(byId.get("quantum-molecular-dmrg").dependencyGroups, ["chemistry"]);
  assert.equal(byId.get("quantum-guide-simulators-pennylane").sdkId, "quantum-algorithms");
  assert.deepEqual(byId.get("quantum-guide-simulators-pennylane").dependencyGroups, ["pennylane"]);
  assert.equal(byId.get("pasqal-experiments").sdkId, "pulser-dynamics");
  assert.equal(byId.get("quantum-information-audit").actions.verify, "cli_verify");
  assert.equal(byId.get("quantum-information-audit").actions.prepare, "not_bundled");
  assert.equal(byId.get("mitiq-error-mitigation").cardPath, null);
  assert.match(byId.get("mitiq-error-mitigation").licenseNote, /GPL-3\.0-only/);

  // Verify bundled oq.mjs bilingual search, honest not_bundled, and zero-Python density-matrix verifier.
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
});
