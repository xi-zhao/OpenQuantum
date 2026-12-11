import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { parse } from "yaml";

const root = path.resolve(import.meta.dirname, "..");

async function mjsFiles(relativeDir, { optional = false } = {}) {
  try {
    return (await readdir(path.join(root, relativeDir)))
      .filter(name => name.endsWith(".mjs"))
      .map(name => `${relativeDir}/${name}`);
  } catch (error) {
    if (optional && error?.code === "ENOENT") return [];
    throw error;
  }
}

test("shared libraries, Tools, MCP servers and scientific modules do not import a host adapter or UI", async () => {
  const policy = parse(await readFile(path.join(root, ".agents/capability-packages.yml"), "utf8"));
  // Host wiring belongs in adapters such as src/settings/desktop/backend.mjs.
  // Every shared library is an entry point, including ones no Tool imports yet.
  const [native, libraries] = await Promise.all([mjsFiles("src/capabilities"), mjsFiles("src/lib")]);
  const servers = policy.packages.flatMap(item => (item.execution?.mcpServers ?? [])
    .filter(server => server.source === "package").map(server => server.entrypoint));
  const scientificModules = (await Promise.all(
    policy.packages
      .filter(item => ["L2", "L3"].includes(item.level))
      .flatMap(item => [
        mjsFiles(`.agents/skills/${item.id}/validators`, { optional: true }),
        mjsFiles(`.agents/skills/${item.id}/core`, { optional: true }),
      ]),
  )).flat();
  assert.ok(scientificModules.length >= 20, `Expected shared scientific validator/report modules, found ${scientificModules.length}`);
  const { metafile } = await build({ absWorkingDir: root, entryPoints: [...new Set([...native, ...libraries, ...servers, ...scientificModules])],
    bundle: true, packages: "external", platform: "node", format: "esm", write: false,
    outdir: "dist/boundary-check", metafile: true, logLevel: "silent" });
  const hostModule = /^(?:runtime\/|packages\/openquantum-web-|src\/settings\/(?:desktop|codex)\/|@openquantum\/harness-web-|@deepseek-ai\/|electron(?:\/|$))/;
  for (const [filename, input] of Object.entries(metafile.inputs)) {
    assert.doesNotMatch(filename, hostModule, `Shared graph imports host module: ${filename}`);
    for (const dependency of input.imports) {
      assert.doesNotMatch(dependency.path, hostModule, `${filename} imports ${dependency.path}`);
    }
  }
});
