import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { constants, cpSync } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { execFile, fork } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sha256 } from "../scripts/lib/desktop-distribution.mjs";
import { preflightDesktopHome, prepareOpenQuantumHarnessHome } from "../scripts/lib/prepare-harness-home.mjs";
import { parseDocument } from "yaml";
import { linkDesktopProfile } from "./fixtures/desktop-profile.mjs";
import { copyModuleGraph } from "./helpers/module-graph.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const execute = promisify(execFile);
const preset = ".agent-presets/openquantum/agent.cordis.yml";
const sourcePreset = "runtime/openquantum/agent-presets/openquantum/agent.cordis.yml";

async function snapshot(directory, relative = "", files = {}) {
  for (const entry of await readdir(path.join(directory, relative), { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const name = path.posix.join(relative, entry.name), file = path.join(directory, name);
    if (entry.isDirectory()) await snapshot(directory, name, files);
    else if (entry.isSymbolicLink()) files[name] = { link: await readlink(file) };
    else files[name] = { sha256: sha256(await readFile(file)), mode: (await lstat(file)).mode & 0o777 };
  }
  return files;
}

let template;
let templateFiles;
before(async () => {
  template = await mkdtemp(path.join(await realpath(tmpdir()), "oq-release-template-"));
  // Home copies whole extensions and presets as data. The CLI and the three
  // clients it builds need their actual imports, not unrelated repository tools.
  for (const name of ["runtime/openquantum", "packages"]) {
    await cp(path.join(root, name), path.join(template, name), {
      recursive: true, filter: file => path.basename(file) !== "node_modules",
    });
  }
  await copyModuleGraph(root, template, [
    "scripts/prepare-installed-desktop.mjs", "scripts/start-installed-desktop.mjs", "runtime/openquantum/web-learning/client.jsx",
    "runtime/openquantum/web-capabilities/client.js", "runtime/openquantum/web-locales/client.js",
  ]);
  await mkdir(path.join(template, ".agents/skills"), { recursive: true });
  await cp(path.join(root, ".agents/capability-packages.yml"), path.join(template, ".agents/capability-packages.yml"));
  await cp(path.join(root, "package.json"), path.join(template, "package.json"));
  const contents = await snapshot(template);
  templateFiles = Object.fromEntries(Object.entries(contents).map(([name, { sha256, mode }]) =>
    [name, { sha256, mode: mode & 0o111 ? 0o755 : 0o644 }]));
});
after(async () => { if (template) await rm(template, { recursive: true, force: true }); });

// Clone the immutable inputs, never the installed project, Home or receipts.
// Each CLI still performs the first install and all recovery steps itself.
async function fixture(t) {
  const directory = await mkdtemp(path.join(await realpath(tmpdir()), "oq-install-home-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const projectRoot = path.join(directory, "user data/project");
  const home = path.join(projectRoot, ".openquantum/dsh");
  await linkDesktopProfile(home);
  async function release(version, edits = {}, name = version) {
    const payload = path.join(directory, name);
    cpSync(template, payload, { recursive: true, mode: constants.COPYFILE_FICLONE });
    const files = { ...templateFiles };
    const changes = {
      "package.json": source => JSON.stringify({ ...JSON.parse(source), version }),
      [sourcePreset]: source => `${source}\n# release ${version}\n`,
      ...edits,
    };
    for (const [relative, edit] of Object.entries(changes)) {
      const filename = path.join(payload, relative);
      const content = edit(await readFile(filename, "utf8"));
      await writeFile(filename, content);
      files[relative] = { ...files[relative], sha256: sha256(content) };
    }
    await writeFile(path.join(payload, "distribution.json"), JSON.stringify({ schemaVersion: 1, version, files }));
    await symlink(path.join(root, "node_modules"), path.join(payload, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    return payload;
  }
  const install = (payload, ...args) => execute(process.execPath, [path.join(payload, "scripts/prepare-installed-desktop.mjs"), payload, projectRoot, ...args], { maxBuffer: 4 * 1024 * 1024 });
  return { projectRoot, home, release, install };
}

test("installed CLI reuses verified extensions on a second launch", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const payload = await f.release("1.0.0");
  assert.equal(JSON.parse((await f.install(payload)).stdout).reusedExtensions, false);
  const client = path.join(f.home, ".openquantum-extensions/harness-web-capabilities/client.js");
  const receipt = path.join(f.home, ".openquantum-extensions.json");
  const settings = path.join(f.home, "settings.yaml");
  const routes = path.join(f.home, "profiles/model-routes.cordis.yml");
  const preferences = 'agent-default-model:\n  provider: user-local\n  model: user-model\n';
  const customRoutes = '# user route\n- id: user-provider\n  config: {}\n';
  await writeFile(settings, preferences);
  await writeFile(routes, customRoutes);
  const before = await stat(client, { bigint: true });
  const originalReceipt = await stat(receipt, { bigint: true });
  const originalExtensions = await snapshot(path.join(f.home, ".openquantum-extensions"));
  const start = performance.now();
  const result = JSON.parse((await f.install(payload)).stdout);
  t.diagnostic(`Second installed preparation: ${Math.round(performance.now() - start)} ms`);
  assert.equal(result.reusedExtensions, true);
  assert.ok(result.preservedHomeFiles.includes("profiles/model-routes.cordis.yml"));
  assert.equal(await readFile(settings, "utf8"), preferences);
  assert.equal(await readFile(routes, "utf8"), customRoutes);
  assert.deepEqual(await snapshot(path.join(f.home, ".openquantum-extensions")), originalExtensions);
  const after = await stat(client, { bigint: true });
  assert.equal(after.mtimeNs, before.mtimeNs, "an unchanged client must not be rebuilt");
  assert.equal(after.ino, before.ino, "an unchanged client must not be replaced");
  assert.equal((await stat(receipt, { bigint: true })).mtimeNs, originalReceipt.mtimeNs);
  // A successful receipt must never bypass the per-launch compatibility check.
  await writeFile(path.join(f.home, "log.v4.jsonl"), "");
  await assert.rejects(f.install(payload), /V4|v4|newer|0\.2/);
  assert.equal((await stat(client, { bigint: true })).mtimeNs, before.mtimeNs);
});

// Independent recovery scenarios get separate timeout budgets. The previous
// parent accumulated all six rebuilds plus forced repair under one 90s timer.
for (const [name, damage] of [
  ["modified client", ({ client }) => writeFile(client, "damaged client")],
  ["missing client", ({ client }) => rm(client)],
  ["missing extension", ({ home }) => rm(path.join(home, ".openquantum-extensions/harness-web-security"), { recursive: true })],
  ["missing receipt", ({ receipt }) => rm(receipt)],
  ["invalid receipt", ({ receipt }) => writeFile(receipt, "{partial receipt")],
  ["unsupported receipt", ({ receipt }) => writeFile(receipt, JSON.stringify({ schemaVersion: 999 }))],
]) {
  test(`installed CLI rebuilds after ${name}`, { timeout: 90000 }, async t => {
    const f = await fixture(t);
    const payload = await f.release("1.0.0");
    await f.install(payload);
    const client = path.join(f.home, ".openquantum-extensions/harness-web-capabilities/client.js");
    const receipt = path.join(f.home, ".openquantum-extensions.json");
    const expected = await readFile(client);
    await damage({ client, receipt, home: f.home });
    assert.equal(JSON.parse((await f.install(payload)).stdout).reusedExtensions, false);
    assert.deepEqual(await readFile(client), expected);
    assert.equal(JSON.parse((await f.install(payload)).stdout).reusedExtensions, true);
  });
}

test("installed CLI supports forced repair of verified extensions", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const payload = await f.release("1.0.0");
  await f.install(payload);
  const client = path.join(f.home, ".openquantum-extensions/harness-web-capabilities/client.js");
  const before = await stat(client, { bigint: true });
  assert.equal(JSON.parse((await f.install(payload, "--rebuild-extensions")).stdout).reusedExtensions, false);
  assert.notEqual((await stat(client, { bigint: true })).mtimeNs, before.mtimeNs);
  assert.equal(JSON.parse((await f.install(payload)).stdout).reusedExtensions, true);
});

test("installed CLI invalidates extensions for changed source even at the same product version", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const first = await f.release("1.0.0");
  await f.install(first);
  const repacked = await f.release("1.0.0", {
    "runtime/openquantum/web-capabilities/client.js": source => `${source}\nglobalThis.oqPreparationFixture = "changed-source";\n`,
  }, "repacked");
  assert.equal(JSON.parse((await f.install(repacked)).stdout).reusedExtensions, false);
  assert.match(await readFile(path.join(f.home, ".openquantum-extensions/harness-web-capabilities/client.js"), "utf8"), /changed-source/);
  assert.equal(JSON.parse((await f.install(repacked)).stdout).reusedExtensions, true);
});

test("failed extension rebuild restores programs, extensions and the previous readiness receipt", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const old = await f.release("1.0.0");
  await f.install(old);
  const next = await f.release("2.0.0", {
    "runtime/openquantum/web-locales/client.js": () => 'import { incomplete build\n',
  });
  const before = await snapshot(f.projectRoot);
  const dependencies = await readlink(path.join(f.projectRoot, "node_modules"));
  await assert.rejects(f.install(next), /Build failed|Expected/);
  assert.deepEqual(await snapshot(f.projectRoot), before);
  assert.equal(await readlink(path.join(f.projectRoot, "node_modules")), dependencies);
  assert.equal(JSON.parse((await f.install(old)).stdout).reusedExtensions, true);
});

test("valid extension receipts do not permit linked outputs or a linked receipt", { timeout: 90000, skip: process.platform === "win32" }, async t => {
  const f = await fixture(t);
  const payload = await f.release("1.0.0");
  await f.install(payload);
  const sentinel = path.join(f.projectRoot, "untouched.txt");
  await writeFile(sentinel, "user content");
  for (const relative of [".openquantum-extensions/harness-web-capabilities/client.js", ".openquantum-extensions.json"]) {
    const filename = path.join(f.home, relative);
    const before = await readFile(filename);
    await rm(filename);
    await symlink(sentinel, filename);
    await assert.rejects(f.install(payload), /write through a link/);
    assert.equal(await readFile(sentinel, "utf8"), "user content");
    assert.equal(await readlink(filename), sentinel);
    await rm(filename);
    await writeFile(filename, before);
  }
  assert.equal(JSON.parse((await f.install(payload)).stdout).reusedExtensions, true);
});

test("installed CLI rolls back a late Home failure and can run the previous release again", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const old = await f.release("1.0.0"), next = await f.release("2.0.0");
  assert.equal(JSON.parse((await f.install(old)).stdout).version, "1.0.0");
  const marker = path.join(f.home, ".openquantum-credential-migration.json");
  await writeFile(marker, "invalid fixture document", { mode: 0o600 });
  // Exercise rollback after a real credential-layout migration, without any key
  // from the user's environment or an external account.
  await writeFile(path.join(f.home, ".credentials.yaml"), "version: 1\nrefs:\n  OQ_FIXTURE: fixture-value\nrecords: {}\n", { mode: 0o600 });
  await mkdir(path.join(f.home, "sessions"), { recursive: true });
  await writeFile(path.join(f.home, "sessions/user-note.txt"), "preserve unrelated user content");
  // An SDK may contain arbitrary workspace trees. Installation snapshots must
  // not traverse the environment root at all.
  const sdk = path.join(f.home, ".openquantum/capabilities/environments/python/fixture/workspace");
  await mkdir(sdk, { recursive: true });
  await writeFile(path.join(sdk, "preserve.txt"), "existing SDK environment");
  const before = await snapshot(f.projectRoot);
  const dependencies = await readlink(path.join(f.projectRoot, "node_modules"));
  const presetDependencies = await readlink(path.join(f.home, ".agent-presets/openquantum/node_modules"));
  await assert.rejects(f.install(next), /JSON|Unexpected token/);
  assert.deepEqual(await snapshot(f.projectRoot), before);
  assert.equal(await readlink(path.join(f.projectRoot, "node_modules")), dependencies);
  assert.equal(await readlink(path.join(f.home, ".agent-presets/openquantum/node_modules")), presetDependencies);
  assert.equal(JSON.parse(await readFile(path.join(f.projectRoot, ".openquantum/desktop-distribution.json"))).version, "1.0.0");
  await rm(marker);
  assert.equal(JSON.parse((await f.install(old)).stdout).version, "1.0.0");
  assert.equal(JSON.parse((await f.install(next)).stdout).version, "2.0.0");
  assert.match(await readFile(path.join(f.home, preset), "utf8"), /release 2\.0\.0/);
  await assert.rejects(f.install(old), /Refusing to downgrade/);
});

test("preflight validates the preserved source preset before replacing any programs", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const old = await f.release("1.0.0"), next = await f.release("2.0.0");
  await f.install(old);
  const relative = "runtime/openquantum/agent-presets/openquantum/agent.cordis.yml";
  const filename = path.join(f.projectRoot, relative);
  const document = parseDocument(await readFile(filename, "utf8"), { customTags: [{ tag: "tag:yaml.org,2002:js", resolve: value => value }] });
  const config = document.contents.items.find(row => row.get("id") === "persona").get("config", true);
  config.set("prefix", "conflicting user text");
  await writeFile(filename, document.toString());
  const before = await snapshot(f.projectRoot);
  await assert.rejects(preflightDesktopHome({ harnessHome: f.home, projectRoot: f.projectRoot, sourceRoot: next, preservedFiles: [relative] }), /prefix\/text/);
  await assert.rejects(f.install(next), /prefix\/text/);
  assert.deepEqual(await snapshot(f.projectRoot), before);
  config.delete("prefix");
  config.set("text", "My preserved project instructions");
  const custom = document.toString();
  await writeFile(filename, custom);
  await prepareOpenQuantumHarnessHome({ harnessHome: f.home, projectRoot: f.projectRoot, profileName: "web" });
  const ledgerFile = path.join(f.home, ".openquantum-home.json");
  const ledger = JSON.parse(await readFile(ledgerFile, "utf8"));
  delete ledger.files["cordis.patch.yml"];
  await writeFile(ledgerFile, JSON.stringify(ledger));
  assert.equal(JSON.parse((await f.install(next)).stdout).version, "2.0.0");
  assert.equal(await readFile(filename, "utf8"), custom);
  assert.match(await readFile(path.join(f.home, preset), "utf8"), /My preserved project instructions/);
  assert.match(await readFile(path.join(f.home, preset), "utf8"), /openquantum-adaptive-capabilities/);
});

test("immutable launcher recovers a killed upgrade before importing a broken project entry", { skip: process.platform === "win32", timeout: 15000 }, async t => {
  const { projectRoot, release } = await fixture(t);
  const payload = await release("1.0.0");
  const script = path.join(projectRoot, "scripts/run-desktop.mjs");
  await mkdir(path.dirname(script), { recursive: true });
  await writeFile(script, 'console.log("recovered installed entry");\n');
  const worker = path.join(projectRoot, "interrupted.mjs");
  await writeFile(worker, `import { withDesktopInstall } from ${JSON.stringify(pathToFileURL(path.join(payload, "scripts/lib/desktop-install-transaction.mjs")).href)};
import { writeFile } from "node:fs/promises";
await withDesktopInstall(${JSON.stringify(projectRoot)}, async ({ begin }) => {
  const tx = await begin();
  await tx.capture(${JSON.stringify(script)});
  await writeFile(${JSON.stringify(script)}, 'import "./missing-upgrade-module.mjs";');
  process.send("written");
  await new Promise(() => setInterval(() => {}, 1000));
});`);
  const child = fork(worker, [], { stdio: ["ignore", "pipe", "pipe", "ipc"] });
  t.after(() => { if (child.exitCode === null) child.kill("SIGKILL"); });
  await once(child, "message");
  const closed = once(child, "exit");
  child.kill("SIGKILL");
  await closed;
  const output = await execute(process.execPath, [path.join(payload, "scripts/start-installed-desktop.mjs"), projectRoot]);
  assert.equal(output.stdout.trim(), "recovered installed entry");
  await assert.rejects(readFile(path.join(projectRoot, ".openquantum/desktop-install-journal.json")), { code: "ENOENT" });
});

test("installed CLI rejects an incompatible Home before replacing programs or receipts", { timeout: 90000 }, async t => {
  const f = await fixture(t);
  const old = await f.release("1.0.0"), next = await f.release("2.0.0");
  await f.install(old);
  await writeFile(path.join(f.home, preset), '- id: persona\n  name: "@deepseek-ai/dsh-persona"\n  config:\n    prefix: user instructions\n    text: different instructions\n');
  const before = await snapshot(f.projectRoot);
  const dependencies = await readlink(path.join(f.projectRoot, "node_modules"));
  await assert.rejects(f.install(next), /prefix\/text/);
  assert.deepEqual(await snapshot(f.projectRoot), before);
  assert.equal(await readlink(path.join(f.projectRoot, "node_modules")), dependencies);
});
