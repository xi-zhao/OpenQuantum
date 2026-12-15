import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { isBuiltin } from "node:module";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { parseSkillFrontmatter } from "./openai-yaml.mjs";

export const EXPECTED_TOP_LEVEL_SKILLS = Object.freeze([
  "grill",
  "lean-verify",
  "literature-check",
  "madscientists",
  "oq-mode",
  "oq-setup",
]);

const REQUIRED_TEMPLATES = Object.freeze([
  "CONVENTIONS.md",
  "DECISION.md",
  "HANDOFF.md",
  "LAB-SCAFFOLD.md",
  "LEARNING-RECORD.md",
  "MISSION.md",
  "TRAIL.tsv",
]);

const REQUIRED_LEAN_ASSETS = Object.freeze([
  "lean-toolchain",
  "lakefile.toml",
  "lake-manifest.json",
  "OpenQuantumProofs.lean",
]);

const FORBIDDEN_HOST_PATTERNS = Object.freeze([
  /mcp__[a-z0-9_]+/i,
  /\bfind_openquantum_skills\b/,
  /\bprepare_openquantum_skill\b/,
  /\bexecute_openquantum_tool\b/,
  /\bopen_openquantum_settings\b/,
  /Desktop\s*执行约定/,
  /``oq\.mjs``/,
  /\bnode\s+scripts\/(?:setup-[a-z0-9-]+|sdk-access)\.mjs\b/,
  /\bnpm\s+run\s+capability:[a-z0-9:-]+\b/,
  /Harness\s+MCP\s+Client/,
  /\bprepare\s+--\s+--minimal\b/,
  /\bdomains\/index\.json\b/,
  /\b(?:openquantum-mode|openquantum-help|setup-openquantum|q-advisor|q-verify)\b/,
]);

async function listFilesRecursive(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

function runDetachedNode(args, { cwd, env }) {
  return spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 2 * 1024 * 1024,
  });
}

export async function verifySkillSuiteRelease(skillsRoot) {
  const resolvedRoot = path.resolve(skillsRoot);
  const topEntries = (await fs.readdir(resolvedRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  // Gate 1: strictly 6 explicit top-level skills.
  assert.deepEqual(topEntries, [...EXPECTED_TOP_LEVEL_SKILLS], "Gate 1 failed: unexpected top-level skills");

  // Gate 2: every top-level skill is explicit-only in BOTH SKILL.md and agents/openai.yaml (with <= 64 char short_description).
  for (const skillId of EXPECTED_TOP_LEVEL_SKILLS) {
    const skillDir = path.join(resolvedRoot, skillId);
    const skillMd = await fs.readFile(path.join(skillDir, "SKILL.md"), "utf8");
    const frontmatter = parseSkillFrontmatter(skillMd, `${skillId}/SKILL.md`);
    assert.equal(frontmatter.name, skillId, `Gate 2 failed: name mismatch in ${skillId}/SKILL.md`);
    assert.equal(frontmatter["disable-model-invocation"], true, `Gate 2 failed: missing disable-model-invocation in ${skillId}/SKILL.md`);
    const openAiYaml = parse(await fs.readFile(path.join(skillDir, "agents/openai.yaml"), "utf8"));
    assert.equal(openAiYaml?.policy?.allow_implicit_invocation, false, `Gate 2 failed: missing allow_implicit_invocation: false in ${skillId}/agents/openai.yaml`);
    const shortDesc = String(openAiYaml?.interface?.short_description ?? "");
    assert.ok(shortDesc.length > 0 && shortDesc.length <= 64, `Gate 2 failed: ${skillId} short_description must be 1..64 chars, got ${shortDesc.length}`);
  }

  // Gate 3: oq-mode/SKILL.md size cap, principles, playbooks, templates, catalog, curated domains, licenses, and lean-verify templates.
  const modeDir = path.join(resolvedRoot, "oq-mode");
  const modeMd = await fs.readFile(path.join(modeDir, "SKILL.md"), "utf8");
  assert.ok(modeMd.length <= 4000, `Gate 3 failed: oq-mode/SKILL.md is ${modeMd.length} chars (> 4000)`);
  const principleFiles = new Set(await fs.readdir(path.join(modeDir, "principles")));
  const playbookFiles = new Set(await fs.readdir(path.join(modeDir, "playbooks")));
  const templateFiles = new Set(await fs.readdir(path.join(modeDir, "templates")));
  assert.ok(principleFiles.size >= 14, `Gate 3 failed: expected >= 14 principle files, got ${principleFiles.size}`);
  assert.ok(playbookFiles.size >= 16, `Gate 3 failed: expected >= 16 playbook files, got ${playbookFiles.size}`);
  for (const tpl of REQUIRED_TEMPLATES) {
    assert.ok(templateFiles.has(tpl), `Gate 3 failed: missing template ${tpl}`);
  }
  let matchedPrinciples = 0;
  for (const match of modeMd.matchAll(/^- `([a-z0-9-]+)` \(/gm)) {
    assert.ok(principleFiles.has(`${match[1]}.md`), `Gate 3 failed: missing principle ${match[1]}.md`);
    matchedPrinciples += 1;
  }
  assert.ok(matchedPrinciples >= 14, `Gate 3 failed: expected >= 14 principle references in SKILL.md, matched ${matchedPrinciples}`);
  let matchedPlaybooks = 0;
  for (const match of modeMd.matchAll(/-> `([a-z0-9-]+\.md)`/g)) {
    assert.ok(playbookFiles.has(match[1]), `Gate 3 failed: missing playbook ${match[1]}`);
    matchedPlaybooks += 1;
  }
  assert.ok(matchedPlaybooks >= 16, `Gate 3 failed: expected >= 16 playbook references in SKILL.md, matched ${matchedPlaybooks}`);
  await fs.access(path.join(modeDir, "worker.md"));
  await fs.access(path.join(modeDir, "LICENSE"));

  const catalog = JSON.parse(await fs.readFile(path.join(modeDir, "assets/catalog.json"), "utf8"));
  assert.equal(catalog.schemaVersion, 1, "Gate 3 failed: invalid catalog.json schemaVersion");
  assert.equal(catalog.entries.length, 202, `Gate 3 failed: expected 202 catalog entries, got ${catalog.entries.length}`);
  const domainCards = await fs.readdir(path.join(modeDir, "domains"));
  assert.ok(domainCards.length >= 6 && domainCards.length <= 12, `Gate 3 failed: expected curated-only domains/, got ${domainCards.length} files`);
  assert.equal(domainCards.includes("mitiq-error-mitigation.md"), false, "Gate 3 failed: GPL mitiq card must not be bundled");

  for (const leanFile of REQUIRED_LEAN_ASSETS) {
    await fs.access(path.join(resolvedRoot, "lean-verify/assets/lean", leanFile));
  }

  // Gate 4 & Gate 5: zero escaped relative links & zero forbidden host/legacy strings across all markdown files.
  for (const skillId of EXPECTED_TOP_LEVEL_SKILLS) {
    const skillDir = path.join(resolvedRoot, skillId);
    const files = (await listFilesRecursive(skillDir)).filter((file) => file.endsWith(".md"));
    for (const file of files) {
      const content = await fs.readFile(file, "utf8");
      const relFile = path.relative(resolvedRoot, file);
      for (const pattern of FORBIDDEN_HOST_PATTERNS) {
        assert.equal(pattern.test(content), false, `Gate 5 failed: forbidden reference ${pattern} in ${relFile}`);
      }
      for (const match of content.matchAll(/\]\(([^\s)]+)\)/g)) {
        const href = match[1];
        if (/^(?:[a-z]+:|#)/i.test(href)) continue;
        const cleanHref = href.split("#")[0];
        if (!cleanHref) continue;
        const target = path.resolve(path.dirname(file), cleanHref);
        const inside = target === skillDir || target.startsWith(`${skillDir}${path.sep}`);
        assert.ok(inside, `Gate 4 failed: link "${href}" in ${relFile} escapes ${skillId}`);
        await fs.access(target);
      }
    }
  }

  // Gate 6: scripts/oq.mjs has zero non-node:* imports and THIRD_PARTY_NOTICES covers metafile packages + QGS notice.
  const cliSource = await fs.readFile(path.join(modeDir, "scripts/oq.mjs"), "utf8");
  const staticImports = [...cliSource.matchAll(/(?:^|\n)\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)].map((m) => m[1]);
  const dynamicImports = [...cliSource.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
  const cjsRequires = [...cliSource.matchAll(/\b__require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
  const allSpecifiers = [...staticImports, ...dynamicImports, ...cjsRequires];
  assert.ok(staticImports.length > 0, "Gate 6 failed: expected node:* imports in oq.mjs");
  for (const specifier of allSpecifiers) {
    assert.ok(isBuiltin(specifier), `Gate 6 failed: non-builtin import "${specifier}" in bundled oq.mjs`);
  }
  const releaseJson = JSON.parse(await fs.readFile(path.join(modeDir, "assets/release.json"), "utf8"));
  assert.ok(releaseJson.sourceRef, "Gate 6 failed: release.json missing sourceRef");
  const noticesText = await fs.readFile(path.join(modeDir, "THIRD_PARTY_NOTICES.md"), "utf8");
  for (const pkgName of releaseJson.bundledPackages ?? []) {
    assert.ok(noticesText.includes(`## ${pkgName} `), `Gate 6 failed: THIRD_PARTY_NOTICES.md missing ${pkgName}`);
  }
  assert.ok(noticesText.includes("quantum-ground-state"), "Gate 6 failed: THIRD_PARTY_NOTICES.md missing QGS capability notice");

  // Gate 7: detached /tmp smoke test completely outside the repository and node_modules.
  const isolatedRoot = await fs.mkdtemp(path.join(os.tmpdir(), "oq-skill-suite-smoke-"));
  try {
    const installedMode = path.join(isolatedRoot, "oq-mode");
    const isolatedCache = path.join(isolatedRoot, "cache");
    const isolatedWorkspace = path.join(isolatedRoot, "project");
    await fs.cp(modeDir, installedMode, { recursive: true });
    await fs.mkdir(isolatedWorkspace, { recursive: true });

    const oqBin = path.join(installedMode, "scripts/oq.mjs");
    const smokeEnv = {
      PATH: process.env.PATH,
      HOME: isolatedRoot,
      OPENQUANTUM_CACHE_DIR: isolatedCache,
    };

    const listRun = runDetachedNode([oqBin, "inspect", "--list"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(listRun.status, 0, `Gate 7 failed (inspect --list): ${listRun.stderr}`);
    const listPayload = JSON.parse(listRun.stdout);
    assert.equal(listPayload.domainsCount, 202, "Gate 7 failed: expected 202 catalog entries");

    const cfgRun = runDetachedNode([oqBin, "inspect", "--config"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(cfgRun.status, 0, `Gate 7 failed (inspect --config): ${cfgRun.stderr}`);
    assert.equal(JSON.parse(cfgRun.stdout).cacheRoot, isolatedCache);

    for (const [query, expectedId] of [["量子纠错", "qec-memory-experiment"], ["基态能量", "quantum-ground-state"]]) {
      const searchRun = runDetachedNode([oqBin, "inspect", "--search", query], { cwd: isolatedWorkspace, env: smokeEnv });
      assert.equal(searchRun.status, 0, `Gate 7 failed (search ${query}): ${searchRun.stderr}`);
      assert.ok(JSON.parse(searchRun.stdout).matches.some((m) => m.id === expectedId), `Gate 7 failed: "${query}" did not recall ${expectedId}`);
    }

    const pulserInspect = runDetachedNode([oqBin, "inspect", "pulser-dynamics"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(pulserInspect.status, 0, `Gate 7 failed (inspect pulser-dynamics): ${pulserInspect.stderr}`);
    assert.equal(JSON.parse(pulserInspect.stdout).environment.state, "not_bundled");

    const qecInspect = runDetachedNode([oqBin, "inspect", "qec-memory"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(qecInspect.status, 0, `Gate 7 failed (inspect qec-memory): ${qecInspect.stderr}`);
    assert.equal(JSON.parse(qecInspect.stdout).environment.state, "not_prepared");

    const normalReq = path.join(installedMode, "assets/examples/qgs-normal.json");
    const normalOut = path.join(isolatedWorkspace, "experiments/qgs-normal");
    const qgsRun = runDetachedNode([oqBin, "run", "qgs", "--input", normalReq, "--out", normalOut], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(qgsRun.status, 0, `Gate 7 failed (run qgs): ${qgsRun.stderr}`);

    const qgsVerify = runDetachedNode([oqBin, "verify", "qgs", "--request", normalReq, "--result", normalOut], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(qgsVerify.status, 0, `Gate 7 failed (verify qgs): ${qgsVerify.stderr}`);
    const qgsVerified = JSON.parse(qgsVerify.stdout);
    assert.equal(qgsVerified.verification.status, "all_checked_passed");
    assert.equal(qgsVerified.scientificAcceptance, "not_evaluated");
    await assert.rejects(fs.stat(path.join(normalOut, "evidence/observations.json")), "Gate 7 failed: default verify must be read-only");

    const lowReq = path.join(installedMode, "assets/examples/qgs-low-budget.json");
    const lowOut = path.join(isolatedWorkspace, "experiments/qgs-low-budget");
    assert.equal(runDetachedNode([oqBin, "run", "qgs", "--input", lowReq, "--out", lowOut], { cwd: isolatedWorkspace, env: smokeEnv }).status, 0);
    const lowVerify = runDetachedNode([oqBin, "verify", "qgs", "--request", lowReq, "--result", lowOut], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(lowVerify.status, 2, "Gate 7 failed: low-budget unconverged VQE must exit 2");
    const lowPayload = JSON.parse(lowVerify.stdout);
    assert.equal(lowPayload.verification.observations.find((o) => o.id === "vqe.energy-accuracy").status, "pass");
    assert.equal(lowPayload.verification.observations.find((o) => o.id === "vqe.converged").status, "fail");

    // Zero-Python density-matrix Bell-state pass + tampered negativity fail.
    const dmReq = path.join(installedMode, "assets/examples/density-matrix-bell-request.json");
    const dmFacts = path.join(installedMode, "assets/examples/density-matrix-bell-facts.json");
    const dmVerify = runDetachedNode([oqBin, "verify", "density-matrix", "--request", dmReq, "--result", dmFacts], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(dmVerify.status, 0, `Gate 7 failed (verify density-matrix): ${dmVerify.stderr}`);
    assert.equal(JSON.parse(dmVerify.stdout).verification.status, "all_checked_passed");

    const tamperedDmFacts = JSON.parse(await fs.readFile(dmFacts, "utf8"));
    tamperedDmFacts.partialTranspose.negativity = 0;
    const tamperedDmPath = path.join(isolatedWorkspace, "tampered-dm.json");
    await fs.writeFile(tamperedDmPath, JSON.stringify(tamperedDmFacts));
    const dmTamper = runDetachedNode([oqBin, "verify", "density-matrix", "--request", dmReq, "--result", tamperedDmPath], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(dmTamper.status, 2, "Gate 7 failed: tampered density-matrix negativity must exit 2");

    // Tampered QGS request negative test.
    const tamperedReqPath = path.join(isolatedWorkspace, "tampered-qgs.json");
    const tampered = JSON.parse(await fs.readFile(normalReq, "utf8"));
    tampered.hamiltonian.terms[0].coefficient += 1.0;
    await fs.writeFile(tamperedReqPath, JSON.stringify(tampered));
    const tamperVerify = runDetachedNode([oqBin, "verify", "qgs", "--request", tamperedReqPath, "--result", normalOut], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(tamperVerify.status, 2, "Gate 7 failed: tampered request must exit 2");

    // Cloud policy gate test.
    const cloudRun = runDetachedNode([oqBin, "run", "cloud", "--input", normalReq, "--out", path.join(isolatedWorkspace, "cloud")], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(cloudRun.status, 4, "Gate 7 failed: cloud run must exit 4");

    return {
      verified: true,
      topLevelSkills: topEntries,
      modeEntryChars: modeMd.length,
      domainsCount: listPayload.domainsCount,
      bundledPackages: releaseJson.bundledPackages,
    };
  } finally {
    await fs.rm(isolatedRoot, { recursive: true, force: true });
  }
}
