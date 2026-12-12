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
  assert.ok(built.release.domainsCount >= 180, `Expected full domain index, got ${built.release.domainsCount}`);
  assert.ok(built.release.curatedDomainsCount >= 5);
  assert.deepEqual(built.release.bundledEnvIds.sort(), ["qec-memory-experiment", "quantum-circuit-verification"]);

  const principles = await fs.readdir(path.join(built.skillsOut, "openquantum-mode/principles"));
  const playbooks = await fs.readdir(path.join(built.skillsOut, "openquantum-mode/playbooks"));
  const templates = await fs.readdir(path.join(built.skillsOut, "openquantum-mode/templates"));
  assert.ok(principles.length >= 14, `Expected >= 14 principles, got ${principles.length}`);
  assert.ok(playbooks.length >= 16, `Expected >= 16 playbooks, got ${playbooks.length}`);
  for (const requiredTemplate of ["CONVENTIONS.md", "DECISION.md", "HANDOFF.md", "MISSION.md", "LEARNING-RECORD.md", "LAB-SCAFFOLD.md", "TRAIL.tsv"]) {
    assert.ok(templates.includes(requiredTemplate), `Missing template ${requiredTemplate}`);
  }

  // Verify bundled oq.mjs --search locates curated & projected domain cards cleanly.
  const oqBin = path.join(built.skillsOut, "openquantum-mode/scripts/oq.mjs");
  const search = spawnSync(process.execPath, [oqBin, "inspect", "--search", "pulser"], {
    cwd: tmp,
    env: { PATH: process.env.PATH, HOME: tmp, OPENQUANTUM_CACHE_DIR: path.join(tmp, "cache") },
    encoding: "utf8",
  });
  assert.equal(search.status, 0, search.stderr);
  const parsed = JSON.parse(search.stdout);
  assert.ok(parsed.matches.some((item) => item.id === "pulser-dynamics"));
});
