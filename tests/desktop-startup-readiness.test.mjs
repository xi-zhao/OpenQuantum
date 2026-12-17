import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { prepareOpenQuantumHarnessHome } from "../scripts/lib/prepare-harness-home.mjs";
import {
  DESKTOP_EXTENSION_RECEIPT,
  DESKTOP_EXTENSION_RECEIPT_SCHEMA_VERSION,
  planDesktopExtensions,
} from "../scripts/lib/desktop-extension-preparation.mjs";
import { sha256 } from "../scripts/lib/desktop-distribution.mjs";
import { linkDesktopProfile } from "./fixtures/desktop-profile.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

async function workspaceFixture(t, { profileName = "desktop" } = {}) {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), "oq-startup-readiness-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const projectRoot = path.join(root, "project");
  const harnessHome = path.join(root, "home");
  await mkdir(projectRoot, { recursive: true });
  for (const dir of ["runtime", "src", "scripts", "packages"]) {
    await cp(path.join(repoRoot, dir), path.join(projectRoot, dir), {
      recursive: true,
      filter: file => path.basename(file) !== "node_modules",
    });
  }
  await mkdir(path.join(projectRoot, ".agents/skills"), { recursive: true });
  await cp(path.join(repoRoot, ".agents/capability-packages.yml"), path.join(projectRoot, ".agents/capability-packages.yml"));
  await cp(path.join(repoRoot, "package.json"), path.join(projectRoot, "package.json"));
  await symlink(
    path.join(repoRoot, "node_modules"),
    path.join(projectRoot, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  if (profileName === "desktop") await linkDesktopProfile(harnessHome);
  return { root, projectRoot, harnessHome };
}

for (const profileName of ["desktop", "web"]) {
  test(`(${profileName}) cold start writes atomic receipt and warm start skips redundant copies and client rebuilds`, async t => {
    const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName });

    const cold = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName });
    assert.equal(cold.reusedExtensions, false);
    const expectedReceiptPath = profileName === "desktop"
      ? path.join(harnessHome, DESKTOP_EXTENSION_RECEIPT)
      : path.join(harnessHome, "profiles", profileName, DESKTOP_EXTENSION_RECEIPT);
    assert.equal(cold.extensionReceiptPath, expectedReceiptPath);

    const receipt = JSON.parse(await readFile(expectedReceiptPath, "utf8"));
    assert.equal(receipt.schemaVersion, DESKTOP_EXTENSION_RECEIPT_SCHEMA_VERSION);
    assert.equal(receipt.profileName, profileName);
    assert.equal(receipt.sourceMode, "workspace");
    assert.equal(receipt.productVersion, JSON.parse(await readFile(path.join(projectRoot, "package.json"), "utf8")).version);
    assert.match(receipt.identity, /^[a-f0-9]{64}$/);
    assert.match(receipt.outputDigest, /^[a-f0-9]{64}$/);
    assert.ok(Array.isArray(receipt.sourceInputs) && receipt.sourceInputs.length > 0);
    assert.ok(receipt.sourceInputs.some(([file]) => file === "src/settings/component-view.mjs"));
    if (process.platform !== "win32") {
      assert.equal((await stat(expectedReceiptPath)).mode & 0o777, 0o600);
    }

    const clients = [
      path.join(cold.learningTarget, "client.js"),
      path.join(cold.localesTarget, "client.js"),
      path.join(cold.capabilitiesTarget, "client.js"),
    ];
    const beforeClients = await Promise.all(clients.map(file => stat(file, { bigint: true })));
    const beforeReceipt = await stat(expectedReceiptPath, { bigint: true });
    const homeLedger = path.join(harnessHome, ".openquantum-home.json");
    const beforeLedger = await stat(homeLedger, { bigint: true });

    const warm = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName });
    assert.equal(warm.reusedExtensions, true);

    const afterClients = await Promise.all(clients.map(file => stat(file, { bigint: true })));
    for (let index = 0; index < clients.length; index += 1) {
      assert.equal(afterClients[index].mtimeNs, beforeClients[index].mtimeNs, `${clients[index]} should not be rebuilt on warm start`);
      assert.equal(afterClients[index].ino, beforeClients[index].ino, `${clients[index]} should not be replaced on warm start`);
    }
    const afterReceipt = await stat(expectedReceiptPath, { bigint: true });
    assert.equal(afterReceipt.mtimeNs, beforeReceipt.mtimeNs, "readiness receipt should not be rewritten on warm start");
    assert.equal(afterReceipt.ino, beforeReceipt.ino);
    const afterLedger = await stat(homeLedger, { bigint: true });
    assert.equal(afterLedger.mtimeNs, beforeLedger.mtimeNs, "ownership ledger should not be rewritten when unchanged");
  });
}

test("warm start still enforces symlink preflight, compatibility checks, and edited preset guards", async t => {
  const { root, projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "desktop" });
  const cold = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  assert.equal(cold.reusedExtensions, false);
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);

  // 1. V4 incompatibility must fail closed even with a valid readiness receipt.
  const v4Marker = path.join(harnessHome, "sessions/future/log.v4.jsonl");
  await mkdir(path.dirname(v4Marker), { recursive: true });
  await writeFile(v4Marker, "");
  await assert.rejects(
    prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" }),
    /V4 sessions/,
  );
  await rm(path.join(harnessHome, "sessions"), { recursive: true, force: true });

  // 2. Edited preset module must fail closed even with a valid readiness receipt.
  const presetModule = path.join(harnessHome, ".agent-presets/openquantum/adaptive-capabilities.mjs");
  const originalModule = await readFile(presetModule);
  await writeFile(presetModule, `${originalModule.toString("utf8")}\n// edited\n`);
  await assert.rejects(
    prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" }),
    /edited preset module/,
  );
  await writeFile(presetModule, originalModule);

  // 3. Symlink planted on materialized output or receipt must fail closed before any write.
  if (process.platform !== "win32") {
    const sentinel = path.join(root, "outside-secret.txt");
    await writeFile(sentinel, "do-not-touch");
    for (const target of [path.join(cold.capabilitiesTarget, "client.js"), cold.extensionReceiptPath]) {
      const saved = await readFile(target);
      await rm(target);
      await symlink(sentinel, target);
      await assert.rejects(
        prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" }),
        /write through a link/,
      );
      assert.equal(await readFile(sentinel, "utf8"), "do-not-touch");
      await rm(target);
      await writeFile(target, saved);
    }
  }

  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);
});

test("source file edits, transitive client imports, and package.json version bumps invalidate readiness receipt", async t => {
  const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "desktop" });
  const initial = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  assert.equal(initial.reusedExtensions, false);
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);

  // 1. Direct extension source file change invalidates & rebuilds.
  const capSource = path.join(projectRoot, "runtime/openquantum/web-capabilities/client.js");
  await writeFile(capSource, `${await readFile(capSource, "utf8")}\nglobalThis.__oqDirectEdit = "v1";\n`);
  const afterDirect = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  assert.equal(afterDirect.reusedExtensions, false);
  assert.match(await readFile(path.join(afterDirect.capabilitiesTarget, "client.js"), "utf8"), /__oqDirectEdit/);
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);

  // 2. Transitive esbuild input outside extension directories invalidates & rebuilds.
  const transitive = path.join(projectRoot, "src/settings/component-view.mjs");
  await writeFile(transitive, `${await readFile(transitive, "utf8")}\nexport const __oqTransitiveMarker = "rebuilt";\n`);
  const afterTransitive = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  assert.equal(afterTransitive.reusedExtensions, false);
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);

  // 3. package.json product version bump invalidates & updates receipt atomically.
  const manifestPath = path.join(projectRoot, "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.version = "9.9.9";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const afterBump = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  assert.equal(afterBump.reusedExtensions, false);
  assert.equal(JSON.parse(await readFile(afterBump.extensionReceiptPath, "utf8")).productVersion, "9.9.9");
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);

  // 4. Distribution-mode extensionSourceDigest change AND version bump both invalidate.
  const dist1 = await prepareOpenQuantumHarnessHome({
    harnessHome, projectRoot, profileName: "desktop", extensionSourceDigest: sha256("dist-1"),
  });
  assert.equal(dist1.reusedExtensions, false);
  assert.equal((await prepareOpenQuantumHarnessHome({
    harnessHome, projectRoot, profileName: "desktop", extensionSourceDigest: sha256("dist-1"),
  })).reusedExtensions, true);
  assert.equal((await prepareOpenQuantumHarnessHome({
    harnessHome, projectRoot, profileName: "desktop", extensionSourceDigest: sha256("dist-2"),
  })).reusedExtensions, false);
  manifest.version = "9.9.10";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  assert.equal((await prepareOpenQuantumHarnessHome({
    harnessHome, projectRoot, profileName: "desktop", extensionSourceDigest: sha256("dist-2"),
  })).reusedExtensions, false);
});

test("deleted, truncated, stray-file, or corrupt targets and receipts trigger clean recovery rebuild", async t => {
  const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "desktop" });
  const cold = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  const capClient = path.join(cold.capabilitiesTarget, "client.js");
  const expectedClient = await readFile(capClient);
  const receiptPath = cold.extensionReceiptPath;

  const scenarios = [
    ["deleted client", () => rm(capClient)],
    ["truncated client (0 bytes)", () => writeFile(capClient, "")],
    ["corrupt client bytes", () => writeFile(capClient, "corrupt-output")],
    ["stray file in materialized extension", () => writeFile(path.join(cold.securityTarget, "stray-leftover.js"), "stray")],
    ["deleted extension directory", () => rm(cold.securityTarget, { recursive: true, force: true })],
    ["missing receipt", () => rm(receiptPath)],
    ["truncated receipt JSON", () => writeFile(receiptPath, "{\"schemaVersion\":2")],
    ["empty receipt", () => writeFile(receiptPath, "")],
    ["non-object receipt", () => writeFile(receiptPath, "[]")],
    ["legacy v1 schemaVersion receipt", () => writeFile(receiptPath, JSON.stringify({ schemaVersion: 1, identity: "abc", outputDigest: "0".repeat(64) }))],
    ["tampered empty sourceInputs receipt", async () => {
      const current = JSON.parse(await readFile(receiptPath, "utf8"));
      current.sourceInputs = [];
      await writeFile(receiptPath, JSON.stringify(current));
    }],
  ];

  for (const [label, corrupt] of scenarios) {
    await corrupt();
    const recovered = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
    assert.equal(recovered.reusedExtensions, false, `expected rebuild after: ${label}`);
    assert.deepEqual(await readFile(capClient), expectedClient, `client should be restored cleanly after: ${label}`);
    await assert.rejects(stat(path.join(cold.securityTarget, "stray-leftover.js")), { code: "ENOENT" });
    const nextWarm = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
    assert.equal(nextWarm.reusedExtensions, true, `subsequent warm start should reuse after: ${label}`);
  }
});

test("web profile detects missing ACP execution-boundary output and recovers", async t => {
  const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "web" });
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "web" })).reusedExtensions, false);
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "web" })).reusedExtensions, true);

  const acpGuard = path.join(harnessHome, "profiles/acp/node_modules/@openquantum/harness-execution-boundary");
  await rm(acpGuard, { recursive: true, force: true });
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "web" })).reusedExtensions, false);
  assert.ok((await stat(path.join(acpGuard, "package.json"))).isFile());
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "web" })).reusedExtensions, true);
});

test("rebuildExtensions: true forces full rebuild and leaves no temporary receipt files", async t => {
  const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "desktop" });
  const cold = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  const capClient = path.join(cold.capabilitiesTarget, "client.js");
  const before = await stat(capClient, { bigint: true });

  // Wait briefly so filesystem timestamps distinguish forced replacement.
  await new Promise(resolve => setTimeout(resolve, 15));
  const forced = await prepareOpenQuantumHarnessHome({
    harnessHome, projectRoot, profileName: "desktop", rebuildExtensions: true,
  });
  assert.equal(forced.reusedExtensions, false);
  const after = await stat(capClient, { bigint: true });
  assert.notEqual(after.mtimeNs, before.mtimeNs, "forced rebuild must regenerate built client");

  const homeEntries = await readdir(harnessHome);
  assert.equal(homeEntries.some(name => name.includes(".tmp")), false, "no temp receipt files should remain");
  assert.equal((await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" })).reusedExtensions, true);
});

test("interrupted build after invalidate() refuses to commit a receipt for incomplete outputs", async t => {
  const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "desktop" });
  const cold = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  const plan = await planDesktopExtensions({ harnessHome, projectRoot, force: true });
  await plan.invalidate();
  await assert.rejects(stat(cold.extensionReceiptPath), { code: "ENOENT" });
  await writeFile(path.join(cold.capabilitiesTarget, "client.js"), "");
  await assert.rejects(plan.complete({ sourceInputs: ["src/settings/component-view.mjs"] }), /incomplete/);
  await assert.rejects(stat(cold.extensionReceiptPath), { code: "ENOENT" });
});

test("workspace receipt fails closed on escaping, absolute, empty, or non-string sourceInputs", async t => {
  const { projectRoot, harnessHome } = await workspaceFixture(t, { profileName: "desktop" });
  const cold = await prepareOpenQuantumHarnessHome({ harnessHome, projectRoot, profileName: "desktop" });
  const validInput = "src/settings/component-view.mjs";
  for (const badInputs of [
    ["../outside-secret-dep.mjs", validInput],
    ["/etc/hosts", validInput],
    ["", validInput],
    [null, validInput],
  ]) {
    const plan = await planDesktopExtensions({ harnessHome, projectRoot, force: true });
    await plan.invalidate();
    await assert.rejects(
      plan.complete({ sourceInputs: badInputs }),
      /Unsafe extension build input path|Invalid extension build input path/,
    );
    await assert.rejects(stat(cold.extensionReceiptPath), { code: "ENOENT" });
  }
});
