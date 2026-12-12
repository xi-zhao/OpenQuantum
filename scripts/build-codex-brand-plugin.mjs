#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { zipSync } from "fflate";
import { isMainModule } from "../src/lib/cli-entrypoint.mjs";
import { buildSkillSuite } from "./build-skill-suite.mjs";
import { checkReleaseVersions } from "./lib/release-version.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

const CJS_SHIM_BANNER = [
  'import { createRequire as __oqCreateRequire } from "node:module";',
  "const require = __oqCreateRequire(import.meta.url);",
].join("\n");

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

function stripSubmoduleMainGuards(entryPoint) {
  const canonicalEntry = path.resolve(entryPoint);
  return {
    name: "openquantum-brand-strip-main",
    setup(buildApi) {
      buildApi.onLoad({ filter: /\.mjs$/ }, async (args) => {
        if (path.resolve(args.path) === canonicalEntry) return null;
        const source = await fs.readFile(args.path, "utf8");
        if (!source.includes("isMainModule(")) return null;
        return {
          contents: source.replaceAll(/isMainModule\(\s*import\.meta\.url\s*\)/g, "false"),
          loader: "js",
        };
      });
    },
  };
}

async function collectNotices(root, metafiles) {
  const packageRoots = new Map();
  for (const metafile of metafiles) {
    for (const file of Object.keys(metafile.inputs)) {
      const normalized = file.replaceAll("\\", "/");
      const matches = [...normalized.matchAll(/(?:^|\/)node_modules\/(@[^/]+\/[^/]+|[^/]+)/g)];
      if (!matches.length) continue;
      const last = matches[matches.length - 1];
      const pkgName = last[1];
      const pkgDirAbs = path.resolve(root, normalized.slice(0, last.index + last[0].length).replace(/^\//, ""));
      if (!packageRoots.has(pkgName)) packageRoots.set(pkgName, pkgDirAbs);
    }
  }
  const notices = [];
  const bundledPackages = [...packageRoots.keys()].sort();
  for (const name of bundledPackages) {
    const pkgRoot = packageRoots.get(name);
    const info = JSON.parse(await fs.readFile(path.join(pkgRoot, "package.json"), "utf8"));
    const files = await fs.readdir(pkgRoot);
    const license = files.find((item) => /^licen[cs]e(?:\.(?:md|txt))?$/i.test(item));
    if (!license) throw new Error(`Missing LICENSE file for bundled dependency: ${name}`);
    const text = await fs.readFile(path.join(pkgRoot, license), "utf8");
    notices.push(`## ${name} ${info.version}\n\n${text.trim()}`);
  }
  return {
    bundledPackages,
    text: `# Third-Party Notices\n\n${notices.join("\n\n---\n\n")}\n`,
  };
}

export async function buildCodexBrandPlugin({
  root = REPO_ROOT,
  output = path.join(root, "dist/codex-brand-plugin"),
} = {}) {
  const version = await checkReleaseVersions(root);
  const commit = git(root, ["rev-parse", "HEAD"]);
  const dirty = Boolean(git(root, ["status", "--porcelain"]));

  const staging = await fs.mkdtemp(path.join(os.tmpdir(), "oq-codex-brand-build-"));
  try {
    const suite = await buildSkillSuite({ root, outputRoot: staging, verify: true });
    const pluginRoot = path.join(output, "openquantum");
    const serverRoot = path.join(pluginRoot, "server");
    await fs.rm(pluginRoot, { recursive: true, force: true });
    await fs.mkdir(serverRoot, { recursive: true });
    await fs.mkdir(path.join(pluginRoot, "assets"), { recursive: true });
    await fs.mkdir(path.join(pluginRoot, ".codex-plugin"), { recursive: true });

    // Bundle Layer 1 verified 5 explicit-only skills unchanged.
    await fs.cp(suite.skillsOut, path.join(pluginRoot, "skills"), { recursive: true });

    // Bundle Brand Sidebar UI into self-contained server/app.html.
    const markPath = path.join(root, "packages/openquantum-web-branding/assets/mark.svg");
    const markInversePath = path.join(root, "packages/openquantum-web-branding/assets/mark-inverse.svg");
    await fs.copyFile(markPath, path.join(pluginRoot, "assets/mark.svg"));
    const markData = `data:image/svg+xml;base64,${(await fs.readFile(markPath)).toString("base64")}`;
    const markInverseData = `data:image/svg+xml;base64,${(await fs.readFile(markInversePath)).toString("base64")}`;

    const uiBuild = await build({
      entryPoints: [path.join(root, "runtime/codex-brand/ui/app.mjs")],
      outfile: path.join(staging, "ui-bundle.js"),
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      minify: true,
      metafile: true,
      define: { "process.env.NODE_ENV": '"production"' },
    });
    const uiJs = uiBuild.outputFiles.find((file) => file.path.endsWith(".js")).text
      .replaceAll("__RELEASE_VERSION__", version)
      .replaceAll("</script", "<\\/script");
    const uiCss = uiBuild.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";
    const template = await fs.readFile(path.join(root, "runtime/codex-brand/ui/app.html"), "utf8");
    const appHtml = template
      .replaceAll("__RELEASE_VERSION__", version)
      .replaceAll("__OQ_MARK__", markData)
      .replaceAll("__OQ_MARK_INVERSE__", markInverseData)
      .replace("/* APP_STYLES */", () => uiCss)
      .replace("/* APP_SCRIPT */", () => uiJs);
    await fs.writeFile(path.join(serverRoot, "app.html"), appHtml, "utf8");

    // Bundle App-Only MCP server into standalone server/brand-mcp.mjs.
    const serverEntry = path.join(root, "runtime/codex-brand/main.mjs");
    const serverOutfile = path.join(serverRoot, "brand-mcp.mjs");
    const serverBuild = await build({
      entryPoints: [serverEntry],
      outfile: serverOutfile,
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node24",
      metafile: true,
      legalComments: "inline",
      external: ["@napi-rs/keyring"],
      banner: { js: CJS_SHIM_BANNER },
      plugins: [stripSubmoduleMainGuards(serverEntry)],
    });
    if (process.platform !== "win32") await fs.chmod(serverOutfile, 0o755);

    const notices = await collectNotices(root, [uiBuild.metafile, serverBuild.metafile, suite.cliMetafile]);
    await fs.writeFile(path.join(pluginRoot, "THIRD_PARTY_NOTICES.md"), notices.text, "utf8");
    await fs.copyFile(path.join(root, "LICENSE"), path.join(pluginRoot, "LICENSE"));

    // Optional manifest enabling installers/users to install OS Keyring support cleanly
    // while keeping brand-mcp.mjs runnable standalone with zero node_modules.
    const rootPkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
    const keyringVersion = rootPkg.dependencies?.["@napi-rs/keyring"];
    await fs.writeFile(
      path.join(serverRoot, "package.json"),
      `${JSON.stringify({
        name: "openquantum-codex-brand-server",
        version,
        private: true,
        type: "module",
        optionalDependencies: keyringVersion ? { "@napi-rs/keyring": keyringVersion } : {},
      }, null, 2)}\n`,
      "utf8",
    );

    const presentation = {
      displayName: "OpenQuantum",
      shortDescription: "量子科研工作模式与零上下文污染品牌控制台",
      longDescription: "提供 5 个显式触发的跨宿主量子科研 Skill（主入口 $openquantum-mode），配合 App-Only 品牌侧边应用管理共享本机环境缓存、禁用策略与系统凭据；未调用前零模型工具注入。",
      developerName: "OpenQuantum contributors",
      category: "Developer Tools",
      capabilities: ["Interactive"],
      logo: "./assets/mark.svg",
      composerIcon: "./assets/mark.svg",
      defaultPrompt: "$openquantum-mode 帮我规划并验证一项量子计算研究任务。",
    };
    const manifest = {
      $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
      name: "openquantum",
      version,
      description: presentation.longDescription,
      author: { name: "OpenQuantum contributors" },
      license: "MIT",
      extensions: { "com.openai": { interface: presentation } },
    };
    await fs.writeFile(path.join(pluginRoot, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    await fs.writeFile(
      path.join(pluginRoot, ".codex-plugin/plugin.json"),
      `${JSON.stringify({
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        author: manifest.author,
        license: manifest.license,
        skills: "./skills/",
        mcpServers: "./mcp.json",
        interface: presentation,
      }, null, 2)}\n`,
      "utf8",
    );
    await fs.writeFile(
      path.join(pluginRoot, "mcp.json"),
      `${JSON.stringify({
        $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
        mcpServers: {
          openquantum: {
            type: "stdio",
            command: "node",
            args: ["${PLUGIN_ROOT}/server/brand-mcp.mjs", "--stdio"],
            cwd: "${PLUGIN_ROOT}",
            env: { OPENQUANTUM_PLUGIN_ROOT: "${PLUGIN_ROOT}" },
          },
        },
      }, null, 2)}\n`,
      "utf8",
    );

    const release = {
      schemaVersion: 1,
      name: "openquantum-codex-brand-plugin",
      version,
      commit,
      dirty,
      architecture: "layer2-app-only-brand-shell",
      modelVisibleTools: 0,
      appOnlyTools: ["open_openquantum_settings", "openquantum_settings"],
      topLevelSkills: suite.release.topLevelSkills,
      domainsCount: suite.release.domainsCount,
      bundledEnvIds: suite.release.bundledEnvIds,
      bundledPackages: notices.bundledPackages,
    };
    await fs.writeFile(path.join(pluginRoot, "release.json"), `${JSON.stringify(release, null, 2)}\n`, "utf8");

    const entries = {};
    async function pack(dir, prefix = "openquantum") {
      const items = (await fs.readdir(dir, { withFileTypes: true }))
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of items) {
        if (entry.isSymbolicLink()) throw new Error("Brand plugin archive cannot contain symlinks");
        const full = path.join(dir, entry.name);
        const key = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) await pack(full, key);
        else entries[key] = new Uint8Array(await fs.readFile(full));
      }
    }
    await pack(pluginRoot);
    const zipPath = path.join(output, `openquantum-${version}-codex-brand-plugin.zip`);
    await fs.writeFile(zipPath, zipSync(entries, { level: 6, mtime: new Date("2026-01-01T00:00:00Z") }));

    return { pluginRoot, zipPath, release };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

if (isMainModule(import.meta.url)) {
  const built = await buildCodexBrandPlugin();
  console.log(JSON.stringify({
    pluginRoot: built.pluginRoot,
    zipPath: built.zipPath,
    version: built.release.version,
    modelVisibleTools: built.release.modelVisibleTools,
    topLevelSkills: built.release.topLevelSkills,
    domainsCount: built.release.domainsCount,
  }, null, 2));
}
