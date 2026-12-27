import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { parse } from "yaml";

const root = path.resolve(import.meta.dirname, "..");

async function walkMjsFiles(relativeDir) {
  let entries;
  try {
    entries = await readdir(path.join(root, relativeDir), { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = path.posix.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walkMjsFiles(child));
    } else if (entry.name.endsWith(".mjs")) {
      files.push(child);
    }
  }
  return files;
}

const FORBIDDEN_HOST_PREFIXES = [
  "runtime/",
  "packages/openquantum-web-",
  "src/settings/desktop/",
  "src/settings/codex/",
  "distributions/",
];

test("shared Tool, lib, MCP and scientific Validator/report module graphs do not import a host runtime, adapter or distribution", async () => {
  const policy = parse(await readFile(path.join(root, ".agents/capability-packages.yml"), "utf8"));
  const native = await walkMjsFiles("src/capabilities");
  const sharedLib = await walkMjsFiles("src/lib");
  const servers = policy.packages.flatMap(item => (item.execution?.mcpServers ?? [])
    .filter(server => server.source === "package").map(server => server.entrypoint));
  const scientificModules = (await Promise.all(
    policy.packages
      .filter(item => ["L2", "L3"].includes(item.level))
      .flatMap(item => [
        walkMjsFiles(`.agents/skills/${item.id}/validators`),
        walkMjsFiles(`.agents/skills/${item.id}/core`),
      ]),
  )).flat();
  assert.ok(sharedLib.length >= 20, `Expected shared lib modules, found ${sharedLib.length}`);
  assert.ok(scientificModules.length >= 20, `Expected shared scientific validator/report modules, found ${scientificModules.length}`);
  const { metafile } = await build({ absWorkingDir: root, entryPoints: [...new Set([...native, ...sharedLib, ...servers, ...scientificModules])],
    bundle: true, packages: "external", platform: "node", format: "esm", write: false,
    outdir: "dist/boundary-check", metafile: true, logLevel: "silent" });
  for (const [filename, input] of Object.entries(metafile.inputs)) {
    for (const prefix of FORBIDDEN_HOST_PREFIXES) {
      assert.ok(!filename.startsWith(prefix), `Shared graph imports host/distribution module: ${filename}`);
    }
    for (const dependency of input.imports) {
      assert.ok(!/^(@deepseek-ai\/|electron(?:\/|$))/.test(dependency.path), `${filename} imports ${dependency.path}`);
    }
  }
});
