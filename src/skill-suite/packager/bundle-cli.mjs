import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

const CJS_SHIM_BANNER = [
  'import { createRequire as __oqCreateRequire } from "node:module";',
  "const require = __oqCreateRequire(import.meta.url);",
].join("\n");

function stripSubmoduleMainGuards(entryPoint) {
  const canonicalEntry = path.resolve(entryPoint);
  return {
    name: "openquantum-strip-submodule-main-guards",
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

export async function bundleCli({ root, modeOutputDir }) {
  const entryPoint = path.join(root, "src/skill-suite/runtime/cli.mjs");
  const outfile = path.join(modeOutputDir, "scripts/oq.mjs");
  await fs.mkdir(path.dirname(outfile), { recursive: true });

  const result = await build({
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    metafile: true,
    legalComments: "inline",
    banner: { js: CJS_SHIM_BANNER },
    plugins: [stripSubmoduleMainGuards(entryPoint)],
  });

  if (process.platform !== "win32") {
    await fs.chmod(outfile, 0o755);
  }

  const packageRoots = new Map();
  for (const file of Object.keys(result.metafile.inputs)) {
    const normalized = file.replaceAll("\\", "/");
    const matches = [...normalized.matchAll(/(?:^|\/)node_modules\/(@[^/]+\/[^/]+|[^/]+)/g)];
    if (!matches.length) continue;
    const last = matches[matches.length - 1];
    const pkgName = last[1];
    const pkgDirRel = normalized.slice(0, last.index + last[0].length);
    const pkgDirAbs = path.resolve(root, pkgDirRel.replace(/^\//, ""));
    if (!packageRoots.has(pkgName)) packageRoots.set(pkgName, pkgDirAbs);
  }

  const notices = [];
  const bundledPackages = [...packageRoots.keys()].sort();
  for (const name of bundledPackages) {
    const pkgRoot = packageRoots.get(name);
    const pkgInfo = JSON.parse(await fs.readFile(path.join(pkgRoot, "package.json"), "utf8"));
    const entries = await fs.readdir(pkgRoot);
    const licenseFile = entries.find((item) => /^licen[cs]e(?:\.(?:md|txt))?$/i.test(item));
    if (!licenseFile) {
      throw new Error(`Missing LICENSE file for bundled dependency: ${name}`);
    }
    const licenseText = await fs.readFile(path.join(pkgRoot, licenseFile), "utf8");
    notices.push(`## ${name} ${pkgInfo.version}\n\n${licenseText.trim()}`);
  }

  // Include bundled first-party capability notices (H10 license hygiene).
  const qgsNoticePath = path.join(root, ".agents/skills/quantum-ground-state/NOTICE");
  const qgsLicensePath = path.join(root, ".agents/skills/quantum-ground-state/LICENSE");
  const qgsNotice = (await fs.readFile(qgsNoticePath, "utf8")).trim();
  const qgsLicense = (await fs.readFile(qgsLicensePath, "utf8")).trim();
  notices.push(`## OpenQuantum quantum-ground-state reference capability\n\n${qgsNotice}\n\n${qgsLicense}`);

  const noticeDocument = [
    "# Third-Party and Capability Notices",
    "",
    "This file lists all third-party npm packages bundled into `scripts/oq.mjs` and required capability notices.",
    "",
    ...notices.flatMap((section) => [section, "", "---", ""]),
  ].join("\n");
  await fs.writeFile(path.join(modeOutputDir, "THIRD_PARTY_NOTICES.md"), `${noticeDocument.trimEnd()}\n`, "utf8");
  await fs.copyFile(path.join(root, "LICENSE"), path.join(modeOutputDir, "LICENSE"));

  return { outfile, bundledPackages, metafile: result.metafile };
}
