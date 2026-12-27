import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { zipSync } from "fflate";
import { desktopPayloadIdentity, sha256 } from "../scripts/lib/desktop-distribution.mjs";
import { withMarketplaceLock } from "../scripts/install-codex-plugin.mjs";
import { withLock as withStorageLock } from "../src/settings/codex/storage.mjs";

const execFileAsync = promisify(execFile);
const rootDir = path.resolve(import.meta.dirname, "..");
const desktopPlatformSupported = ["darwin-arm64", "darwin-x64", "win32-x64"].includes(
  `${process.platform}-${process.arch}`,
);

async function waitForFile(filePath, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await lstat(filePath);
      return;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await delay(20);
  }
  throw new Error(`Timed out waiting for ${filePath}`);
}

async function waitForLockContention(marketplacePath, timeoutMs = 10000) {
  const dir = path.dirname(marketplacePath);
  const stagePrefix = `${path.basename(marketplacePath)}.openquantum.lock.stage.`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entries = await readdir(dir).catch(() => []);
    if (entries.some((name) => name.startsWith(stagePrefix))) return;
    await delay(20);
  }
  throw new Error(`Timed out waiting for lock contention on ${marketplacePath}`);
}

async function buildDesktopInstallerFixture(t, { nodeMarker, version = "1.0.0" }) {
  const workDir = await mkdtemp(path.join(await realpath(tmpdir()), "oq-f06-race-"));
  t.after(() => rm(workDir, { recursive: true, force: true }));
  const packageRoot = path.join(workDir, "package");
  const dataRoot = path.join(workDir, "data");
  const projectRoot = path.join(dataRoot, "project");
  const relativeFiles = [
    "scripts/lib/desktop-distribution.mjs",
    "scripts/lib/desktop-install-transaction.mjs",
    "scripts/lib/harness-home-compatibility.mjs",
    "scripts/lib/desktop-source.mjs",
    "scripts/lib/desktop-dependencies.mjs",
    "scripts/lib/desktop-branding.mjs",
    "src/updates/release.mjs",
  ];
  for (const relative of relativeFiles) {
    const destination = path.join(packageRoot, "openquantum", relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(path.join(rootDir, relative), destination);
  }
  await cp(path.join(rootDir, "desktop/install.mjs"), path.join(packageRoot, "install.mjs"));
  const manifest = {
    schemaVersion: 1,
    version,
    kind: "dsh-capability-package",
    target: `${process.platform}-${process.arch}`,
    runtimeLockSha256: sha256("runtime-lock"),
    upstream: { version: "0.1.0" },
    files: {},
  };
  await writeFile(path.join(packageRoot, "openquantum/distribution.json"), JSON.stringify(manifest));
  await mkdir(path.join(packageRoot, "openquantum/scripts"), { recursive: true });
  await writeFile(path.join(packageRoot, "openquantum/scripts/prepare-installed-desktop.mjs"), "// stub\n");
  await mkdir(path.join(packageRoot, "runtimes/bin"), { recursive: true });
  const nodeBin = path.join(packageRoot, "runtimes/bin/node");
  await writeFile(
    nodeBin,
    `#!/bin/sh\necho "VERIFIED_NODE_EXECUTED" >> ${JSON.stringify(nodeMarker)}\necho '{"version":"${version}"}'\n`,
    { mode: 0o755 },
  );
  await chmod(nodeBin, 0o755);
  // Seed branding icon asset in projectRoot so end-to-end positive install succeeds.
  const iconAsset = path.join(projectRoot, "packages/openquantum-web-branding/assets/desktop-icon-512.png");
  await mkdir(path.dirname(iconAsset), { recursive: true });
  await cp(path.join(rootDir, "packages/openquantum-web-branding/assets/desktop-icon-512.png"), iconAsset);
  const identity = desktopPayloadIdentity(manifest);
  const payloadRoot = path.join(dataRoot, "versions", identity);
  return { workDir, packageRoot, dataRoot, projectRoot, manifest, payloadRoot };
}

async function writeDesktopRaceHook(workDir) {
  const hookPath = path.join(workDir, "desktop-race-hook.mjs");
  await writeFile(
    hookPath,
    `import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const originalCp = fsPromises.cp;
fsPromises.cp = async function wrappedCp(src, dest, options) {
  const result = await originalCp.call(this, src, dest, options);
  const target = process.env.OQ_RACE_TARGET;
  const fixture = process.env.OQ_RACE_FIXTURE;
  if (target && fixture && String(dest).startsWith(\`\${target}.\`) && String(dest).endsWith(".tmp")) {
    await originalCp.call(this, fixture, target, { recursive: true, verbatimSymlinks: true });
  }
  return result;
};
syncBuiltinESMExports();
`,
  );
  return pathToFileURL(hookPath).href;
}

test("F06: desktop/install.mjs rejects racing foreign payload on EEXIST/ENOTEMPTY without executing its node", {
  skip: !desktopPlatformSupported || process.platform === "win32",
}, async (t) => {
  const legitMarker = path.join(await realpath(tmpdir()), `oq-f06-legit-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const { workDir, packageRoot, dataRoot, manifest, payloadRoot } = await buildDesktopInstallerFixture(t, {
    nodeMarker: legitMarker,
  });
  t.after(() => rm(legitMarker, { force: true }));
  const tamperedSentinel = path.join(workDir, "tampered-node-ran");
  const foreignFixture = path.join(workDir, "foreign-payload");
  await mkdir(path.join(foreignFixture, "openquantum"), { recursive: true });
  await mkdir(path.join(foreignFixture, "runtimes/bin"), { recursive: true });
  await writeFile(
    path.join(foreignFixture, "openquantum/distribution.json"),
    JSON.stringify({ ...manifest, runtimeLockSha256: sha256("tampered-runtime") }),
  );
  const tamperedNode = path.join(foreignFixture, "runtimes/bin/node");
  await writeFile(
    tamperedNode,
    `#!/bin/sh\necho "TAMPERED_NODE_RAN" > ${JSON.stringify(tamperedSentinel)}\necho '{"version":"1.0.0"}'\n`,
    { mode: 0o755 },
  );
  await chmod(tamperedNode, 0o755);

  const hookUrl = await writeDesktopRaceHook(workDir);
  await assert.rejects(
    execFileAsync(process.execPath, ["--import", hookUrl, path.join(packageRoot, "install.mjs"), dataRoot], {
      env: { ...process.env, OQ_RACE_TARGET: payloadRoot, OQ_RACE_FIXTURE: foreignFixture },
    }),
    /Existing capability package does not match its identity/,
  );

  await assert.rejects(lstat(tamperedSentinel), { code: "ENOENT" }, "tampered node must never execute");
  await assert.rejects(lstat(legitMarker), { code: "ENOENT" }, "installer must abort before execFile");
  const versionEntries = await readdir(path.dirname(payloadRoot));
  assert.deepEqual(versionEntries.filter((entry) => entry.endsWith(".tmp")), [], "staging temp directory must be removed");
  const remainingManifest = JSON.parse(await readFile(path.join(payloadRoot, "openquantum/distribution.json"), "utf8"));
  assert.equal(remainingManifest.runtimeLockSha256, sha256("tampered-runtime"), "foreign target must not be overwritten");
});

test("F06: desktop/install.mjs rejects racing payload with symlinked distribution.json", {
  skip: !desktopPlatformSupported || process.platform === "win32",
}, async (t) => {
  const legitMarker = path.join(await realpath(tmpdir()), `oq-f06-sym-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const { workDir, packageRoot, dataRoot, payloadRoot } = await buildDesktopInstallerFixture(t, {
    nodeMarker: legitMarker,
  });
  t.after(() => rm(legitMarker, { force: true }));
  const tamperedSentinel = path.join(workDir, "symlink-trick-node-ran");
  const symlinkFixture = path.join(workDir, "symlink-manifest-payload");
  await mkdir(path.join(symlinkFixture, "openquantum"), { recursive: true });
  await mkdir(path.join(symlinkFixture, "runtimes/bin"), { recursive: true });
  await symlink(
    path.join(packageRoot, "openquantum/distribution.json"),
    path.join(symlinkFixture, "openquantum/distribution.json"),
  );
  const tamperedNode = path.join(symlinkFixture, "runtimes/bin/node");
  await writeFile(
    tamperedNode,
    `#!/bin/sh\necho "TAMPERED_NODE_RAN" > ${JSON.stringify(tamperedSentinel)}\necho '{"version":"1.0.0"}'\n`,
    { mode: 0o755 },
  );
  await chmod(tamperedNode, 0o755);

  const hookUrl = await writeDesktopRaceHook(workDir);
  await assert.rejects(
    execFileAsync(process.execPath, ["--import", hookUrl, path.join(packageRoot, "install.mjs"), dataRoot], {
      env: { ...process.env, OQ_RACE_TARGET: payloadRoot, OQ_RACE_FIXTURE: symlinkFixture },
    }),
    /Existing capability package does not match its identity/,
  );

  await assert.rejects(lstat(tamperedSentinel), { code: "ENOENT" }, "node in symlink-manifest payload must never execute");
});

test("F06: desktop/install.mjs accepts verified matching racing payload on EEXIST/ENOTEMPTY", {
  skip: !desktopPlatformSupported || process.platform === "win32",
}, async (t) => {
  const legitMarker = path.join(await realpath(tmpdir()), `oq-f06-ok-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const { workDir, packageRoot, dataRoot, payloadRoot } = await buildDesktopInstallerFixture(t, {
    nodeMarker: legitMarker,
  });
  t.after(() => rm(legitMarker, { force: true }));
  const matchingFixture = path.join(workDir, "matching-payload");
  await cp(packageRoot, matchingFixture, { recursive: true, dereference: true });

  const hookUrl = await writeDesktopRaceHook(workDir);
  const result = await execFileAsync(
    process.execPath,
    ["--import", hookUrl, path.join(packageRoot, "install.mjs"), dataRoot],
    { env: { ...process.env, OQ_RACE_TARGET: payloadRoot, OQ_RACE_FIXTURE: matchingFixture } },
  );

  assert.match(result.stdout, /Installed OpenQuantum 1\.0\.0/);
  assert.match(await readFile(legitMarker, "utf8"), /VERIFIED_NODE_EXECUTED/);
  const versionEntries = await readdir(path.dirname(payloadRoot));
  assert.deepEqual(versionEntries.filter((entry) => entry.endsWith(".tmp")), [], "staging temp directory must be cleaned up");
});

test("F06: desktop/install.mjs rejects pre-existing symlink at payloadRoot before executing node", {
  skip: !desktopPlatformSupported || process.platform === "win32",
}, async (t) => {
  const legitMarker = path.join(await realpath(tmpdir()), `oq-f06-prelink-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const { workDir, packageRoot, dataRoot, payloadRoot } = await buildDesktopInstallerFixture(t, {
    nodeMarker: legitMarker,
  });
  t.after(() => rm(legitMarker, { force: true }));
  const realElsewhere = path.join(workDir, "elsewhere");
  await cp(packageRoot, realElsewhere, { recursive: true, dereference: true });
  await mkdir(path.dirname(payloadRoot), { recursive: true });
  await symlink(realElsewhere, payloadRoot);

  await assert.rejects(
    execFileAsync(process.execPath, [path.join(packageRoot, "install.mjs"), dataRoot]),
    /Existing capability package does not match its identity/,
  );
  await assert.rejects(lstat(legitMarker), { code: "ENOENT" }, "node behind symlink payloadRoot must never execute");
});

async function buildCodexInstallerFixture(t, { version = "0.9.0" } = {}) {
  const workDir = await mkdtemp(path.join(await realpath(tmpdir()), "oq-f03-race-"));
  t.after(() => rm(workDir, { recursive: true, force: true }));
  const home = path.join(workDir, "home");
  const codexHome = path.join(workDir, "codex-home");
  await mkdir(home, { recursive: true });
  const archiveBytes = zipSync({
    "openquantum/plugin.json": Buffer.from(JSON.stringify({ name: "openquantum", version })),
    "openquantum/release.json": Buffer.from(JSON.stringify({ version, connection: "local-desktop" })),
    "openquantum/server/package.json": Buffer.from(JSON.stringify({ name: "openquantum-server", version })),
  });
  const archivePath = path.join(workDir, "plugin.zip");
  await writeFile(archivePath, archiveBytes);
  const digest = createHash("sha256").update(archiveBytes).digest("hex");
  const destination = path.join(home, ".local/share/openquantum/desktop", `${version}-${digest.slice(0, 16)}`);
  await mkdir(path.join(destination, "plugin"), { recursive: true });
  await mkdir(path.join(destination, "runtime"), { recursive: true });
  await writeFile(path.join(destination, "installed.json"), JSON.stringify({ sha256: digest, version }));

  const hookPath = path.join(workDir, "mock-probe-hook.mjs");
  await writeFile(
    hookPath,
    `import { registerHooks } from "node:module";
import fsPromises from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/scripts/probe-chatgpt.mjs")) {
      return {
        format: "module",
        shortCircuit: true,
        source: ${JSON.stringify(`export async function probePlugin() { return { version: ${JSON.stringify(version)} }; }\n`)},
      };
    }
    return nextLoad(url, context);
  },
});

if (process.env.OQ_HOOK_PAUSE_PUBLISH_READY && process.env.OQ_HOOK_PAUSE_PUBLISH_GO) {
  const originalRename = fsPromises.rename;
  let paused = false;
  fsPromises.rename = async function wrappedRename(oldPath, newPath) {
    if (!paused && String(newPath).endsWith("marketplace.json")) {
      paused = true;
      await fsPromises.writeFile(process.env.OQ_HOOK_PAUSE_PUBLISH_READY, "locked");
      while (true) {
        try {
          await fsPromises.lstat(process.env.OQ_HOOK_PAUSE_PUBLISH_GO);
          break;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        await delay(15);
      }
    }
    const result = await originalRename.call(this, oldPath, newPath);
    if (process.env.OQ_HOOK_EVENT_LOG && String(newPath).endsWith("marketplace.json")) {
      await fsPromises.appendFile(process.env.OQ_HOOK_EVENT_LOG, "child:publish_rename_done\\n");
    }
    return result;
  };
}

if (process.env.OQ_HOOK_AUDIT_ROLLBACK_LOG) {
  const originalWriteFile = fsPromises.writeFile;
  const originalRename = fsPromises.rename;
  fsPromises.writeFile = async function auditedWriteFile(filePath, ...rest) {
    if (String(filePath).endsWith("marketplace.json")) {
      await fsPromises.appendFile(process.env.OQ_HOOK_AUDIT_ROLLBACK_LOG, "direct_writeFile\\n");
    }
    return originalWriteFile.call(this, filePath, ...rest);
  };
  fsPromises.rename = async function auditedRename(oldPath, newPath) {
    if (String(newPath).endsWith("marketplace.json")) {
      await fsPromises.appendFile(process.env.OQ_HOOK_AUDIT_ROLLBACK_LOG, "atomic_rename\\n");
    }
    return originalRename.call(this, oldPath, newPath);
  };
}
`,
  );

  const runnerPath = path.join(workDir, "run-install-plugin.mjs");
  await writeFile(
    runnerPath,
    `import { installPlugin } from ${JSON.stringify(pathToFileURL(path.join(rootDir, "scripts/install-codex-plugin.mjs")).href)};
const result = await installPlugin(process.env.OQ_ARCHIVE, {
  home: process.env.OQ_HOME,
  codexHome: process.env.OQ_CODEX_HOME,
  codex: process.env.OQ_CODEX_BIN,
});
process.stdout.write(JSON.stringify(result));
`,
  );

  const codexBin = path.join(workDir, "fake-codex");
  await writeFile(
    codexBin,
    `#!${process.execPath}
import fs from "node:fs/promises";
import readline from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { withMarketplaceLock } from ${JSON.stringify(pathToFileURL(path.join(rootDir, "scripts/install-codex-plugin.mjs")).href)};

const args = process.argv.slice(2);
if (args[0] === "plugin" && args[1] === "add" && args[2] === "--help") {
  process.exit(0);
}
if (args[0] === "app-server") {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.method === "initialize") {
      process.stdout.write(JSON.stringify({ id: msg.id, result: { userAgent: "fake-codex/1.0" } }) + "\\n");
    } else if (msg.method === "plugin/read") {
      const servers = process.env.FAKE_CODEX_FAIL_PROBE === "1" ? [] : ["openquantum"];
      process.stdout.write(JSON.stringify({ id: msg.id, result: { plugin: { mcpServers: servers, skills: [] } } }) + "\\n");
    }
  });
} else if (args[0] === "plugin" && args[1] === "add") {
  const marketplacePath = process.env.FAKE_CODEX_MARKETPLACE;
  if (process.env.FAKE_CODEX_CONCURRENT_EDIT && marketplacePath) {
    await withMarketplaceLock(marketplacePath, async () => {
      const current = JSON.parse(await fs.readFile(marketplacePath, "utf8"));
      current.plugins.push({ name: process.env.FAKE_CODEX_CONCURRENT_EDIT, source: { source: "local", path: "./concurrent" } });
      await fs.writeFile(marketplacePath, JSON.stringify(current, null, 2) + "\\n");
    });
  }
  if (process.env.FAKE_CODEX_BEFORE_FAIL_READY && process.env.FAKE_CODEX_BEFORE_FAIL_GO) {
    await fs.writeFile(process.env.FAKE_CODEX_BEFORE_FAIL_READY, "failing");
    while (true) {
      try {
        await fs.lstat(process.env.FAKE_CODEX_BEFORE_FAIL_GO);
        break;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      await delay(15);
    }
  }
  if (process.env.FAKE_CODEX_FAIL_ADD === "1") process.exit(1);
  process.exit(0);
}
`,
    { mode: 0o755 },
  );
  await chmod(codexBin, 0o755);

  const marketplacePath = path.join(home, ".agents/plugins/marketplace.json");
  const runInstaller = (extraEnv = {}) =>
    execFileAsync(process.execPath, ["--import", pathToFileURL(hookPath).href, runnerPath], {
      env: {
        ...process.env,
        OQ_ARCHIVE: archivePath,
        OQ_HOME: home,
        OQ_CODEX_HOME: codexHome,
        OQ_CODEX_BIN: codexBin,
        FAKE_CODEX_MARKETPLACE: marketplacePath,
        ...extraEnv,
      },
    });

  return { workDir, home, codexHome, archivePath, marketplacePath, runInstaller };
}

test("F03: installPlugin waits for marketplace lock and merges concurrent edits without clobbering", {
  skip: process.platform === "win32",
}, async (t) => {
  const { marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
  let childPromise;
  await withMarketplaceLock(marketplacePath, async () => {
    childPromise = runInstaller();
    await waitForLockContention(marketplacePath);
    const peerDoc = {
      name: "personal",
      interface: { displayName: "Personal" },
      plugins: [{ name: "concurrent-peer", source: { source: "local", path: "./peer" } }],
    };
    await writeFile(marketplacePath, `${JSON.stringify(peerDoc, null, 2)}\n`);
  });

  const result = await childPromise;
  assert.equal(JSON.parse(result.stdout).version, "0.9.0");
  const finalMarketplace = JSON.parse(await readFile(marketplacePath, "utf8"));
  assert.deepEqual(
    finalMarketplace.plugins.map((entry) => entry.name),
    ["concurrent-peer", "openquantum"],
    "concurrent peer entry must be preserved alongside openquantum",
  );
  await assert.rejects(lstat(`${marketplacePath}.openquantum.lock`), { code: "ENOENT" }, "lock must be released");
});

test("F03: installPlugin holds marketplace lock across read-stage-rename so competing writer serializes cleanly", {
  skip: process.platform === "win32",
}, async (t) => {
  const { workDir, marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
  const readyFile = path.join(workDir, "publish-locked.ready");
  const goFile = path.join(workDir, "publish-locked.go");
  const eventLog = path.join(workDir, "events.log");

  const childPromise = runInstaller({
    OQ_HOOK_PAUSE_PUBLISH_READY: readyFile,
    OQ_HOOK_PAUSE_PUBLISH_GO: goFile,
    OQ_HOOK_EVENT_LOG: eventLog,
  });

  await waitForFile(readyFile);
  // Start a competing locked writer while installPlugin is paused between writeFile(tmp) and rename(tmp, marketplace.json).
  const peerPromise = withMarketplaceLock(marketplacePath, async () => {
    const raw = await readFile(marketplacePath, "utf8");
    const doc = JSON.parse(raw);
    doc.plugins.push({ name: "peer-after-publish", source: { source: "local", path: "./peer-after" } });
    await writeFile(marketplacePath, `${JSON.stringify(doc, null, 2)}\n`);
    await writeFile(eventLog, `${await readFile(eventLog, "utf8")}peer:acquired_lock\n`);
  });

  await waitForLockContention(marketplacePath);
  await writeFile(goFile, "go");

  await Promise.all([childPromise, peerPromise]);
  const events = (await readFile(eventLog, "utf8")).trim().split("\n");
  assert.deepEqual(
    events,
    ["child:publish_rename_done", "peer:acquired_lock"],
    "competing writer must wait until locked publish rename finishes",
  );
  const finalMarketplace = JSON.parse(await readFile(marketplacePath, "utf8"));
  assert.deepEqual(
    finalMarketplace.plugins.map((entry) => entry.name),
    ["openquantum", "peer-after-publish"],
  );
});

test("F03: rollback preserves concurrent marketplace edits when previous was absent or present", {
  skip: process.platform === "win32",
}, async (t) => {
  // Case 1: previous === null (marketplace did not exist before install)
  {
    const { marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
    await assert.rejects(
      runInstaller({ FAKE_CODEX_FAIL_ADD: "1", FAKE_CODEX_CONCURRENT_EDIT: "concurrent-new" }),
      /fake-codex failed/,
    );
    const preserved = JSON.parse(await readFile(marketplacePath, "utf8"));
    assert.deepEqual(
      preserved.plugins.map((entry) => entry.name),
      ["openquantum", "concurrent-new"],
      "rollback must not delete marketplace.json when a concurrent edit occurred",
    );
    await assert.rejects(lstat(`${marketplacePath}.openquantum.lock`), { code: "ENOENT" });
  }

  // Case 2: previous !== null (marketplace already existed before install)
  {
    const { marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
    await mkdir(path.dirname(marketplacePath), { recursive: true });
    await writeFile(
      marketplacePath,
      `${JSON.stringify({ name: "personal", interface: { displayName: "Personal" }, plugins: [{ name: "preexisting", source: { source: "local", path: "./pre" } }] }, null, 2)}\n`,
    );
    await assert.rejects(
      runInstaller({ FAKE_CODEX_FAIL_ADD: "1", FAKE_CODEX_CONCURRENT_EDIT: "concurrent-update" }),
      /fake-codex failed/,
    );
    const preserved = JSON.parse(await readFile(marketplacePath, "utf8"));
    assert.deepEqual(
      preserved.plugins.map((entry) => entry.name),
      ["preexisting", "openquantum", "concurrent-update"],
      "rollback must not overwrite marketplace.json when a concurrent edit occurred",
    );
  }
});

test("F03: rollback serializes under withMarketplaceLock and restores previous atomically without TOCTOU", {
  skip: process.platform === "win32",
}, async (t) => {
  // Case 1: atomic restore of existing previous (no direct writeFile on marketplace.json)
  {
    const { workDir, marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
    const auditLog = path.join(workDir, "rollback-audit.log");
    const original = `${JSON.stringify({ name: "personal", interface: { displayName: "Personal" }, plugins: [{ name: "preexisting", source: { source: "local", path: "./pre" } }] }, null, 2)}\n`;
    await mkdir(path.dirname(marketplacePath), { recursive: true });
    await writeFile(marketplacePath, original);

    await assert.rejects(
      runInstaller({ FAKE_CODEX_FAIL_ADD: "1", OQ_HOOK_AUDIT_ROLLBACK_LOG: auditLog }),
      /fake-codex failed/,
    );
    assert.equal(await readFile(marketplacePath, "utf8"), original, "previous marketplace must be restored exactly");
    const ops = (await readFile(auditLog, "utf8")).trim().split("\n");
    assert.deepEqual(ops, ["atomic_rename", "atomic_rename"], "both publish and rollback restore must use atomic rename");
    await assert.rejects(lstat(`${marketplacePath}.openquantum.lock`), { code: "ENOENT" });
  }

  // Case 2: clean removal when previous === null and no concurrent edit happened
  {
    const { marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
    await assert.rejects(runInstaller({ FAKE_CODEX_FAIL_ADD: "1" }), /fake-codex failed/);
    await assert.rejects(lstat(marketplacePath), { code: "ENOENT" }, "newly created marketplace must be removed on clean rollback");
    await assert.rejects(lstat(`${marketplacePath}.openquantum.lock`), { code: "ENOENT" });
  }

  // Case 3: peer holds lock right as rollback starts and applies a concurrent edit -> rollback waits and preserves it
  {
    const { workDir, marketplacePath, runInstaller } = await buildCodexInstallerFixture(t);
    const readyFile = path.join(workDir, "before-fail.ready");
    const goFile = path.join(workDir, "before-fail.go");
    const childPromise = runInstaller({
      FAKE_CODEX_FAIL_ADD: "1",
      FAKE_CODEX_BEFORE_FAIL_READY: readyFile,
      FAKE_CODEX_BEFORE_FAIL_GO: goFile,
    });

    await waitForFile(readyFile);
    await withMarketplaceLock(marketplacePath, async () => {
      await writeFile(goFile, "go");
      await waitForLockContention(marketplacePath);
      const current = JSON.parse(await readFile(marketplacePath, "utf8"));
      current.plugins.push({ name: "peer-during-rollback", source: { source: "local", path: "./peer-rb" } });
      await writeFile(marketplacePath, `${JSON.stringify(current, null, 2)}\n`);
    });

    await assert.rejects(childPromise, /fake-codex failed/);
    const finalMarketplace = JSON.parse(await readFile(marketplacePath, "utf8"));
    assert.deepEqual(
      finalMarketplace.plugins.map((entry) => entry.name),
      ["openquantum", "peer-during-rollback"],
      "rollback waiting on marketplace lock must observe concurrent edit and leave it intact",
    );
  }
});

test("F03: withMarketplaceLock interoperates with storage.mjs withLock on the same lock path", {
  skip: process.platform === "win32",
}, async (t) => {
  const dir = await mkdtemp(path.join(await realpath(tmpdir()), "oq-f03-lock-compat-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, "marketplace.json");
  const order = [];
  let peerPromise;
  await withStorageLock(target, async () => {
    order.push("storage:enter");
    peerPromise = withMarketplaceLock(target, async () => {
      order.push("marketplace:enter");
    });
    await waitForLockContention(target);
    order.push("storage:exit");
  });
  await peerPromise;
  assert.deepEqual(order, ["storage:enter", "storage:exit", "marketplace:enter"]);
  await assert.rejects(lstat(`${target}.openquantum.lock`), { code: "ENOENT" });
});
