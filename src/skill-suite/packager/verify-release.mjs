import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { isBuiltin } from "node:module";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";
import { SUITE_TOP_LEVEL_SKILLS as EXPECTED_TOP_LEVEL_SKILLS } from "../runtime/installer.mjs";
import { parseSkillFrontmatter } from "./openai-yaml.mjs";

export { EXPECTED_TOP_LEVEL_SKILLS };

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
  const modeMd = (await fs.readFile(path.join(modeDir, "SKILL.md"), "utf8")).replace(/\r\n/g, "\n");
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

  const envManifest = JSON.parse(await fs.readFile(path.join(modeDir, "assets/envs/manifest.json"), "utf8"));
  assert.equal(envManifest.schemaVersion, 1, "Gate 3 failed: invalid envs/manifest.json schemaVersion");
  const envEntries = envManifest.environments ?? {};
  const bundledEnvIds = Object.keys(envEntries).sort();
  assert.ok(bundledEnvIds.length >= 105, `Gate 3 failed: expected >= 105 bundled community SDKs, got ${bundledEnvIds.length}`);
  assert.equal(
    Object.hasOwn(envEntries, "mitiq-error-mitigation"),
    false,
    "Gate 3 failed: GPL mitiq-error-mitigation must NEVER be in assets/envs/manifest.json",
  );
  await assert.rejects(
    fs.access(path.join(modeDir, "assets/envs/mitiq-error-mitigation")),
    "Gate 3 failed: GPL mitiq-error-mitigation directory must NEVER exist under assets/envs/",
  );

  // Verify 100% parity between catalog.json actions.prepare === "bundled" and envs/manifest.json keys.
  const catalogBundledSdkIds = new Set();
  for (const entry of catalog.entries) {
    if (entry.actions?.prepare === "bundled") {
      assert.ok(
        entry.sdkId && Object.hasOwn(envEntries, entry.sdkId),
        `Gate 3 failed: catalog entry "${entry.id}" has prepare="bundled" but sdkId "${entry.sdkId}" is missing from envs/manifest.json`,
      );
      catalogBundledSdkIds.add(entry.sdkId);
    } else if (entry.sdkId) {
      assert.equal(
        Object.hasOwn(envEntries, entry.sdkId),
        false,
        `Gate 3 failed: catalog entry "${entry.id}" maps to bundled sdkId "${entry.sdkId}" but has prepare="${entry.actions?.prepare}"`,
      );
    }
  }
  assert.deepEqual(
    [...catalogBundledSdkIds].sort(),
    bundledEnvIds,
    "Gate 3 failed: catalog.json prepare=\"bundled\" sdkIds must match envs/manifest.json keys 100%",
  );

  // Verify every bundled env entry ships its manifest & lock files on disk.
  for (const [envId, spec] of Object.entries(envEntries)) {
    assert.ok(spec.projectDir && spec.manifestFile && spec.lockFile, `Gate 3 failed: incomplete env spec for ${envId}`);
    await fs.access(path.join(modeDir, "assets", spec.projectDir, spec.manifestFile));
    await fs.access(path.join(modeDir, "assets", spec.projectDir, spec.lockFile));
  }

  // Verify native platform matrices and quantum-algorithms dependency groups metadata.
  for (const platformGatedId of ["cudaq-simulation", "mimiq-simulation"]) {
    const spec = envEntries[platformGatedId];
    assert.ok(
      Array.isArray(spec?.platforms) && spec.platforms.length > 0,
      `Gate 3 failed: ${platformGatedId} must declare platform constraints in envs/manifest.json`,
    );
  }
  assert.ok(
    Array.isArray(envEntries["quantum-algorithms"]?.groups)
      && envEntries["quantum-algorithms"].groups.includes("chemistry")
      && envEntries["quantum-algorithms"].groupImplications?.chemistry?.includes("tensor"),
    "Gate 3 failed: quantum-algorithms must declare groups and chemistry -> tensor implication",
  );

  for (const leanFile of REQUIRED_LEAN_ASSETS) {
    await fs.access(path.join(resolvedRoot, "lean-verify/assets/lean", leanFile));
  }

  for (const skillId of EXPECTED_TOP_LEVEL_SKILLS) {
    const skillDir = path.join(resolvedRoot, skillId);
    const files = (await listFilesRecursive(skillDir)).filter((file) => file.endsWith(".md"));
    for (const file of files) {
      const content = await fs.readFile(file, "utf8");
      const relFile = path.relative(resolvedRoot, file);
      for (const pattern of FORBIDDEN_HOST_PATTERNS) {
        assert.equal(pattern.test(content), false, `Gate 5 failed: forbidden reference ${pattern} in ${relFile}`);
      }
      for (const [, suiteRelativePath] of content.matchAll(/`\.\.\/([^\s`]+\.md)`/g)) {
        const sibling = suiteRelativePath.split("/")[0];
        const target = path.resolve(resolvedRoot, suiteRelativePath);
        assert.ok(
          EXPECTED_TOP_LEVEL_SKILLS.includes(sibling) && target.startsWith(`${path.join(resolvedRoot, sibling)}${path.sep}`),
          `Gate 4 failed: invalid sibling reference "../${suiteRelativePath}" in ${relFile}`,
        );
        await fs.access(target);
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
    const installedSuite = path.join(isolatedRoot, "suite");
    const installedMode = path.join(installedSuite, "oq-mode");
    const isolatedCache = path.join(isolatedRoot, "cache");
    const isolatedWorkspace = path.join(isolatedRoot, "project");
    await fs.cp(resolvedRoot, installedSuite, { recursive: true });
    await fs.mkdir(isolatedWorkspace, { recursive: true });

    const oqBin = path.join(installedMode, "scripts/oq.mjs");
    const smokeEnv = {
      ...(process.platform === "win32"
        ? {
            SYSTEMROOT: process.env.SYSTEMROOT || process.env.SystemRoot || "",
            WINDIR: process.env.WINDIR || process.env.windir || "",
            COMSPEC: process.env.COMSPEC || process.env.ComSpec || "",
            PATHEXT: process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD",
            TEMP: isolatedRoot,
            TMP: isolatedRoot,
            USERPROFILE: isolatedRoot,
          }
        : {}),
      PATH: process.env.PATH,
      HOME: isolatedRoot,
      OPENQUANTUM_CACHE_DIR: isolatedCache,
    };

    const listRun = runDetachedNode([oqBin, "inspect", "--list"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(listRun.status, 0, `Gate 7 failed (inspect --list): ${listRun.stderr}`);
    const listPayload = JSON.parse(listRun.stdout);
    assert.equal(listPayload.domainsCount, 202, "Gate 7 failed: expected 202 catalog entries");
    assert.ok(listPayload.bundledEnvsCount >= 105, `Gate 7 failed: expected >= 105 bundled envs, got ${listPayload.bundledEnvsCount}`);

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
    assert.equal(JSON.parse(pulserInspect.stdout).environment.state, "not_prepared");

    const mitiqInspect = runDetachedNode([oqBin, "inspect", "mitiq-error-mitigation"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(mitiqInspect.status, 0, `Gate 7 failed (inspect mitiq-error-mitigation): ${mitiqInspect.stderr}`);
    assert.equal(JSON.parse(mitiqInspect.stdout).environment.state, "not_bundled");

    const dmrgInspect = runDetachedNode([oqBin, "inspect", "quantum-molecular-dmrg"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(dmrgInspect.status, 0, `Gate 7 failed (inspect quantum-molecular-dmrg): ${dmrgInspect.stderr}`);
    const dmrgPayload = JSON.parse(dmrgInspect.stdout);
    assert.equal(dmrgPayload.environment.state, "not_prepared");
    assert.deepEqual(dmrgPayload.environment.requestedGroups, ["tensor", "chemistry"]);

    const algInspect = runDetachedNode([oqBin, "inspect", "quantum-algorithms"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(algInspect.status, 0, `Gate 7 failed (inspect quantum-algorithms): ${algInspect.stderr}`);
    assert.equal(JSON.parse(algInspect.stdout).domain.id, "quantum-algorithms");

    const qecInspect = runDetachedNode([oqBin, "inspect", "qec-memory"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(qecInspect.status, 0, `Gate 7 failed (inspect qec-memory): ${qecInspect.stderr}`);
    assert.equal(JSON.parse(qecInspect.stdout).environment.state, "not_prepared");

    // Verify oq exec fails closed when not_prepared (exit 1, never implicit install!).
    const execFail = runDetachedNode([oqBin, "exec", "pulser-dynamics", "--", "-c", "print(1)"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(execFail.status, 1, `Gate 7 failed: oq exec must fail closed with exit 1 when not_prepared, got ${execFail.status}`);
    assert.match(execFail.stderr, /ENVIRONMENT_NOT_PREPARED/);
    await assert.rejects(
      fs.access(path.join(isolatedCache, "envs/pulser-dynamics")),
      "Gate 7 failed: oq exec must never implicitly install into cache",
    );

    // Verify oq doctor exits 0 and reports accurate catalog + toolchain summary.
    const doctorRun = runDetachedNode([oqBin, "doctor"], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(doctorRun.status, 0, `Gate 7 failed (doctor): ${doctorRun.stderr}`);
    const doctorPayload = JSON.parse(doctorRun.stdout);
    assert.equal(doctorPayload.toolchains.node.available, true);
    assert.equal(doctorPayload.catalog.capabilitiesCount, 202);
    assert.ok(doctorPayload.catalog.bundledEnvsCount >= 105);

    const installTarget = path.join(isolatedRoot, "host-skills");
    const retiredDir = path.join(installTarget, "openquantum-mode");
    const thirdPartyDir = path.join(installTarget, "third-party-custom");
    await fs.mkdir(retiredDir, { recursive: true });
    await fs.writeFile(path.join(retiredDir, "SKILL.md"), "# retired\n", "utf8");
    await fs.mkdir(thirdPartyDir, { recursive: true });
    await fs.writeFile(path.join(thirdPartyDir, "SKILL.md"), "# keep me\n", "utf8");

    const installRun = runDetachedNode([oqBin, "install", "--target", installTarget], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(installRun.status, 0, `Gate 7 failed (install): ${installRun.stderr}`);
    const afterInstall = (await fs.readdir(installTarget)).sort();
    assert.deepEqual(
      afterInstall,
      [...EXPECTED_TOP_LEVEL_SKILLS, "third-party-custom"].sort(),
      "Gate 7 failed: install must place the complete suite, prune retired dirs, and preserve third-party skills",
    );
    assert.equal(await fs.readFile(path.join(thirdPartyDir, "SKILL.md"), "utf8"), "# keep me\n");

    const uninstallRun = runDetachedNode([oqBin, "uninstall", "--target", installTarget], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(uninstallRun.status, 0, `Gate 7 failed (uninstall): ${uninstallRun.stderr}`);
    const afterUninstall = (await fs.readdir(installTarget)).sort();
    assert.deepEqual(afterUninstall, ["third-party-custom"], "Gate 7 failed: uninstall must remove only OQ skills");
    assert.equal(await fs.readFile(path.join(thirdPartyDir, "SKILL.md"), "utf8"), "# keep me\n");

    // Gate 7 ownership & symlink fail-closed checks: colliding third-party skill, regular file, and ancestor symlink.
    const collideTarget = path.join(isolatedRoot, "collide-skills");
    const foreignGrill = path.join(collideTarget, "grill");
    await fs.mkdir(foreignGrill, { recursive: true });
    await fs.writeFile(path.join(foreignGrill, "SKILL.md"), "# Third-party grill\n", "utf8");
    await fs.writeFile(path.join(foreignGrill, "custom.txt"), "do-not-clobber\n", "utf8");
    const collideInstall = runDetachedNode([oqBin, "install", "--target", collideTarget], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(collideInstall.status, 1, "Gate 7 failed: install must refuse clobbering third-party colliding skill");
    assert.equal(await fs.readFile(path.join(foreignGrill, "custom.txt"), "utf8"), "do-not-clobber\n");
    const collideUninstall = runDetachedNode([oqBin, "uninstall", "--target", collideTarget], { cwd: isolatedWorkspace, env: smokeEnv });
    assert.equal(collideUninstall.status, 0, `Gate 7 failed (uninstall skipping third-party): ${collideUninstall.stderr}`);
    assert.equal(await fs.readFile(path.join(foreignGrill, "custom.txt"), "utf8"), "do-not-clobber\n");

    const fileTarget = path.join(isolatedRoot, "file-collision");
    await fs.mkdir(fileTarget, { recursive: true });
    await fs.writeFile(path.join(fileTarget, "grill"), "regular-file\n", "utf8");
    assert.equal(runDetachedNode([oqBin, "install", "--target", fileTarget], { cwd: isolatedWorkspace, env: smokeEnv }).status, 1, "Gate 7 failed: install must refuse regular file at skill path");
    assert.equal(runDetachedNode([oqBin, "uninstall", "--target", fileTarget], { cwd: isolatedWorkspace, env: smokeEnv }).status, 1, "Gate 7 failed: uninstall must refuse regular file at skill path");
    assert.equal(await fs.readFile(path.join(fileTarget, "grill"), "utf8"), "regular-file\n");

    const victimDir = path.join(isolatedRoot, "symlink-victim");
    const symAnchor = path.join(isolatedRoot, "sym-ancestor");
    await fs.mkdir(victimDir, { recursive: true });
    await fs.symlink(victimDir, symAnchor, process.platform === "win32" ? "junction" : "dir");
    assert.equal(runDetachedNode([oqBin, "install", "--target", path.join(symAnchor, "nested")], { cwd: isolatedWorkspace, env: smokeEnv }).status, 1, "Gate 7 failed: install must refuse ancestor symlink");
    assert.equal(runDetachedNode([oqBin, "uninstall", "--target", path.join(symAnchor, "nested")], { cwd: isolatedWorkspace, env: smokeEnv }).status, 1, "Gate 7 failed: uninstall must refuse ancestor symlink");
    assert.deepEqual(await fs.readdir(victimDir), [], "Gate 7 failed: ancestor symlink refusal must leave victim untouched");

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
      bundledEnvsCount: bundledEnvIds.length,
      bundledPackages: releaseJson.bundledPackages,
    };
  } finally {
    await fs.rm(isolatedRoot, { recursive: true, force: true });
  }
}
