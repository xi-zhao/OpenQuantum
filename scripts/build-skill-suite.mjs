#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule } from "../src/lib/cli-entrypoint.mjs";
import { bundleCli } from "../src/skill-suite/packager/bundle-cli.mjs";
import { projectDomains } from "../src/skill-suite/packager/domain-projector.mjs";
import { buildEnvAssets } from "../src/skill-suite/packager/env-manifest.mjs";
import { parseSkillFrontmatter, renderOpenAiYaml } from "../src/skill-suite/packager/openai-yaml.mjs";
import { EXPECTED_TOP_LEVEL_SKILLS, verifySkillSuiteRelease } from "../src/skill-suite/packager/verify-release.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

function gitOptional(root, args, { env } = {}) {
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      ...(env ? { env } : {}),
    }).trim();
  } catch {
    return null;
  }
}

export async function buildSkillSuite({
  root = REPO_ROOT,
  outputRoot = path.join(root, "dist/skills-suite"),
  verify = true,
  sourceRef,
  gitEnv,
} = {}) {
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const commit = gitOptional(root, ["rev-parse", "HEAD"], { env: gitEnv }) || "unknown";
  const dirty = Boolean(gitOptional(root, ["status", "--porcelain"], { env: gitEnv }));
  // Pin external GitHub source links to a published remote ref (origin/main)
  // rather than an unpushed local branch commit that would 404.
  const publishedRef = sourceRef || gitOptional(root, ["rev-parse", "--verify", "origin/main"], { env: gitEnv }) || "main";
  const skillsOut = path.join(outputRoot, "skills");
  const contentRoot = path.join(root, "src/skill-suite/content");

  await fs.rm(outputRoot, { recursive: true, force: true });
  await fs.mkdir(skillsOut, { recursive: true });

  for (const skillId of EXPECTED_TOP_LEVEL_SKILLS) {
    const srcDir = path.join(contentRoot, skillId);
    const dstDir = path.join(skillsOut, skillId);
    await fs.cp(srcDir, dstDir, { recursive: true });
    const rawSkillMd = await fs.readFile(path.join(dstDir, "SKILL.md"), "utf8");
    const skillMd = rawSkillMd.replace(/\r\n/g, "\n");
    if (skillMd !== rawSkillMd) {
      await fs.writeFile(path.join(dstDir, "SKILL.md"), skillMd, "utf8");
    }
    const frontmatter = parseSkillFrontmatter(skillMd, `${skillId}/SKILL.md`);
    await fs.mkdir(path.join(dstDir, "agents"), { recursive: true });
    await fs.writeFile(
      path.join(dstDir, "agents/openai.yaml"),
      renderOpenAiYaml(skillId, frontmatter),
      "utf8",
    );
  }

  const modeOut = path.join(skillsOut, "oq-mode");
  const envAssets = await buildEnvAssets({ root, modeOutputDir: modeOut });
  const domains = await projectDomains({
    root,
    contentDomainsDir: path.join(contentRoot, "domains"),
    outputDomainsDir: path.join(modeOut, "domains"),
    outputCatalogPath: path.join(modeOut, "assets/catalog.json"),
    commit: publishedRef,
    bundledEnvIds: envAssets.bundledEnvIds,
  });
  const cli = await bundleCli({ root, modeOutputDir: modeOut });

  // Bundle pinned Lean 4 template project files inside lean-verify/assets/lean/.
  const leanAssetsOut = path.join(skillsOut, "lean-verify/assets/lean");
  await fs.mkdir(leanAssetsOut, { recursive: true });
  for (const leanFile of ["lean-toolchain", "lakefile.toml", "lake-manifest.json", "OpenQuantumProofs.lean"]) {
    await fs.copyFile(
      path.join(root, ".agents/skills/lean-physics", leanFile),
      path.join(leanAssetsOut, leanFile),
    );
  }

  const release = {
    schemaVersion: 1,
    name: "openquantum-skill-suite",
    version: pkg.version,
    commit,
    sourceRef: publishedRef,
    dirty,
    topLevelSkills: [...EXPECTED_TOP_LEVEL_SKILLS],
    domainsCount: domains.count,
    curatedDomainsCount: domains.curatedCount,
    bundledEnvIds: envAssets.bundledEnvIds,
    bundledPackages: cli.bundledPackages,
  };
  await fs.writeFile(
    path.join(modeOut, "assets/release.json"),
    `${JSON.stringify(release, null, 2)}\n`,
    "utf8",
  );
  await fs.writeFile(
    path.join(outputRoot, "release.json"),
    `${JSON.stringify(release, null, 2)}\n`,
    "utf8",
  );

  const verification = verify ? await verifySkillSuiteRelease(skillsOut) : null;
  return { outputRoot, skillsOut, release, verification, cliMetafile: cli.metafile };
}

if (isMainModule(import.meta.url)) {
  const verifyOnly = process.argv.includes("--verify-only");
  if (verifyOnly) {
    const skillsOut = path.join(REPO_ROOT, "dist/skills-suite/skills");
    const summary = await verifySkillSuiteRelease(skillsOut);
    console.log(JSON.stringify(summary, null, 2));
  } else {
    const built = await buildSkillSuite();
    console.log(JSON.stringify({
      output: built.skillsOut,
      version: built.release.version,
      topLevelSkills: built.release.topLevelSkills,
      domainsCount: built.release.domainsCount,
      bundledEnvIds: built.release.bundledEnvIds,
      bundledPackages: built.release.bundledPackages,
      verified: built.verification?.verified ?? false,
    }, null, 2));
  }
}
