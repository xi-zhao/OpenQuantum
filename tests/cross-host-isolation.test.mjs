import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { createBackend } from "../runtime/chatgpt/backend.mjs";
import { createDesktopBackend } from "../src/settings/desktop/backend.mjs";
import { CODEX_HOST_PROFILE, DESKTOP_HOST_PROFILE, readCapabilities } from "../runtime/chatgpt/catalog.mjs";
import { createDesktopApplication } from "../src/settings/desktop/application.mjs";
import { Settings } from "../src/settings/codex/application.mjs";
import { buildChatgpt } from "../scripts/build-chatgpt.mjs";
import { stageDesktopSharedArtifacts } from "../scripts/package-desktop.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const groundStateFixture = JSON.parse(
  await fs.readFile(path.join(root, ".agents/skills/quantum-ground-state/evals/fixtures/requests/protocol-fixture.json"), "utf8"),
);

const noopCredentials = () => ({
  resolve: async () => undefined,
  describe: async () => ({ configured: false, writable: true, source: "fixture" }),
  set: async () => {},
  unset: async () => {},
  remove: async () => {},
});

async function linkRuntimeRoot(t, distChatgptDir) {
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-linked-host-root-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const name of [".agents", "examples", "runtime", "packages", "distributions", "node_modules"]) {
    await fs.symlink(path.join(root, name), path.join(dir, name), "dir");
  }
  await fs.cp(path.join(root, "src"), path.join(dir, "src"), { recursive: true });
  await fs.mkdir(path.join(dir, "dist"), { recursive: true });
  await fs.cp(distChatgptDir, path.join(dir, "dist/chatgpt"), { recursive: true });
  return dir;
}

test("Desktop and Codex apply isolated host presentations, exclusions, and native stdio projections without cross-host leakage", { timeout: 60000 }, async t => {
  const [desktopDefault, codexDefault] = await Promise.all([
    createDesktopBackend({ root }),
    createBackend({ root }),
  ]);
  t.after(async () => {
    await desktopDefault.close();
    await codexDefault.close();
  });

  const desktopDiag = desktopDefault.capabilities.find(item => item.id === "platform-diagnostics");
  const codexDiag = codexDefault.capabilities.find(item => item.id === "platform-diagnostics");
  assert.doesNotMatch(desktopDiag.description + desktopDiag.summary, /Codex\s*插件|ChatGPT/i);
  assert.match(codexDiag.description, /Codex\s*插件/);

  const desktopQgs = desktopDefault.tools.find(tool => tool.name === "solve_and_validate_ground_state");
  const codexQgs = codexDefault.tools.find(tool => tool.name === "solve_and_validate_ground_state");
  assert.doesNotMatch(desktopQgs.description, /ChatGPT/i);
  assert.match(codexQgs.description, /ChatGPT/);

  const codexMutated = await createBackend({
    root,
    exclusions: { ...CODEX_HOST_PROFILE.exclusions, "qmclaw-workbench": "Codex-only temporary exclusion" },
    presentations: { "platform-diagnostics": { title: "Codex Custom Title", description: "Codex-only custom description" } },
    nativeToolDescriptions: { solve_and_validate_ground_state: "Codex custom QGS description" },
  });
  const desktopAfterCodexChange = await createDesktopBackend({ root });
  t.after(async () => {
    await codexMutated.close();
    await desktopAfterCodexChange.close();
  });

  assert.equal(codexMutated.capabilities.find(item => item.id === "qmclaw-workbench").status, "unsupported");
  assert.equal(codexMutated.tools.some(tool => tool.name === "list_qmclaw_experiments"), false);
  assert.equal(codexMutated.capabilities.find(item => item.id === "platform-diagnostics").title, "Codex Custom Title");
  assert.equal(codexMutated.tools.find(tool => tool.name === "solve_and_validate_ground_state").description, "Codex custom QGS description");

  // Retained Tool under the same native provider must execute over stdio cleanly after single-host mutation.
  const codexRetainedResult = await codexMutated.call("solve_and_validate_ground_state", { request: groundStateFixture });
  assert.notEqual(codexRetainedResult.isError, true);
  assert.equal(codexRetainedResult.structuredContent.validation.scopeMatch.status, "in_scope");
  await assert.rejects(codexMutated.call("list_qmclaw_experiments", {}), /Unknown or unavailable tool/);

  assert.deepEqual(desktopAfterCodexChange.capabilities, desktopDefault.capabilities);
  assert.deepEqual(desktopAfterCodexChange.tools, desktopDefault.tools);
  assert.equal(desktopAfterCodexChange.capabilities.find(item => item.id === "qmclaw-workbench").status, "available");
  assert.equal((await desktopAfterCodexChange.call("list_qmclaw_experiments", {})).structuredContent.experiments.length, 13);

  const desktopMutated = await createDesktopBackend({
    root,
    exclusions: { ...DESKTOP_HOST_PROFILE.exclusions, "metriq-data": "Desktop-only temporary exclusion" },
    presentations: { "platform-diagnostics": { title: "Desktop Custom Title", description: "Desktop-only custom description" } },
    nativeToolDescriptions: { solve_and_validate_ground_state: "Desktop custom QGS description" },
  });
  const codexAfterDesktopChange = await createBackend({ root });
  t.after(async () => {
    await desktopMutated.close();
    await codexAfterDesktopChange.close();
  });

  assert.equal(desktopMutated.capabilities.find(item => item.id === "metriq-data").status, "unsupported");
  assert.equal(desktopMutated.tools.some(tool => tool.name === "metriq_benchmarks"), false);
  assert.equal(desktopMutated.capabilities.find(item => item.id === "platform-diagnostics").title, "Desktop Custom Title");
  const desktopRetainedResult = await desktopMutated.call("solve_and_validate_ground_state", { request: groundStateFixture });
  assert.equal(desktopRetainedResult.structuredContent.validation.scopeMatch.status, "in_scope");

  assert.deepEqual(codexAfterDesktopChange.capabilities, codexDefault.capabilities);
  assert.deepEqual(codexAfterDesktopChange.tools, codexDefault.tools);
  assert.equal(codexAfterDesktopChange.capabilities.find(item => item.id === "metriq-data").status, "available");
  assert.equal(codexAfterDesktopChange.tools.some(tool => tool.name === "metriq_benchmarks"), true);
});

test("Desktop and Codex build artifacts stay mutually isolated under single-host exclusion mutations", { timeout: 120000 }, async t => {
  const work = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-build-isolation-"));
  t.after(() => fs.rm(work, { recursive: true, force: true }));

  const codexOut = path.join(work, "codex-dist");
  await buildChatgpt({
    root,
    output: codexOut,
    host: "codex",
    exclusions: { ...CODEX_HOST_PROFILE.exclusions, "qmclaw-workbench": "Codex-only build exclusion" },
  });
  const codexCapsJson = JSON.parse(await fs.readFile(path.join(codexOut, "capabilities.json"), "utf8"));
  assert.equal(codexCapsJson.tools.some(tool => tool.name === "list_qmclaw_experiments"), false);

  const desktopPayload = path.join(work, "desktop-payload");
  await fs.mkdir(desktopPayload, { recursive: true });
  await stageDesktopSharedArtifacts({ root, payload: desktopPayload });
  const desktopCapsJson = JSON.parse(await fs.readFile(path.join(desktopPayload, "dist/chatgpt/capabilities.json"), "utf8"));
  assert.equal(desktopCapsJson.tools.some(tool => tool.name === "list_qmclaw_experiments"), true);
  assert.doesNotMatch(
    desktopCapsJson.capabilities.find(item => item.id === "platform-diagnostics").description,
    /Codex\s*插件|ChatGPT/i,
  );
  assert.doesNotMatch(
    desktopCapsJson.tools.find(tool => tool.name === "solve_and_validate_ground_state").description,
    /ChatGPT/i,
  );

  const desktopRoot = await linkRuntimeRoot(t, path.join(desktopPayload, "dist/chatgpt"));
  const desktopBackend = await createDesktopBackend({ root: desktopRoot });
  t.after(() => desktopBackend.close());
  assert.equal((await desktopBackend.call("list_qmclaw_experiments", {})).structuredContent.experiments.length, 13);

  const narrowedDesktopPayload = path.join(work, "desktop-narrowed-payload");
  await fs.mkdir(narrowedDesktopPayload, { recursive: true });
  await stageDesktopSharedArtifacts({
    root,
    payload: narrowedDesktopPayload,
    exclusions: { ...DESKTOP_HOST_PROFILE.exclusions, "metriq-data": "Desktop-only build exclusion" },
  });
  const narrowedDesktopCaps = JSON.parse(await fs.readFile(path.join(narrowedDesktopPayload, "dist/chatgpt/capabilities.json"), "utf8"));
  assert.equal(narrowedDesktopCaps.tools.some(tool => tool.name === "metriq_benchmarks"), false);

  const defaultCodexOut = path.join(work, "codex-default-dist");
  await buildChatgpt({ root, output: defaultCodexOut, host: "codex" });
  const codexRoot = await linkRuntimeRoot(t, defaultCodexOut);
  const codexBackend = await createBackend({ root: codexRoot });
  t.after(() => codexBackend.close());
  assert.equal(codexBackend.tools.some(tool => tool.name === "metriq_benchmarks"), true);
  assert.notEqual((await codexBackend.call("metriq_benchmarks", { action: "list", limit: 2 })).isError, true);

  const sharedSourceRoot = await linkRuntimeRoot(t, codexOut);
  await buildChatgpt({ root, output: path.join(sharedSourceRoot, "dist/desktop"), host: "desktop" });
  const sharedDesktopApp = await createDesktopApplication({
    root: sharedSourceRoot,
    directory: path.join(work, "shared-source-desktop-settings"),
    credentials: noopCredentials(),
  });
  const sharedCodexBackend = await createBackend({
    root: sharedSourceRoot,
    exclusions: { ...CODEX_HOST_PROFILE.exclusions, "qmclaw-workbench": "Codex-only build exclusion" },
  });
  t.after(async () => {
    await sharedCodexBackend.close();
    await sharedDesktopApp.close();
  });
  const sharedDesktopSnapshot = await sharedDesktopApp.settings.snapshot();
  assert.equal(sharedDesktopSnapshot.tools.some(tool => tool.id === "list_qmclaw_experiments"), true);
  assert.equal((await sharedDesktopApp.settings.callBuiltin("list_qmclaw_experiments", {})).structuredContent.experiments.length, 13);
  assert.equal(sharedCodexBackend.tools.some(tool => tool.name === "list_qmclaw_experiments"), false);
  assert.equal(sharedCodexBackend.tools.some(tool => tool.name === "solve_and_validate_ground_state"), true);
});

test("toggling a Skill, Tool, or Provider in one host leaves the other host's catalog, descriptions, and tool availability unchanged", async t => {
  const base = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-cross-host-toggle-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));

  const desktopApp = await createDesktopApplication({
    root,
    directory: path.join(base, "desktop"),
    credentials: noopCredentials(),
  });
  const codexBackend = await createBackend({ root });
  const codexHome = path.join(base, "codex-home");
  await fs.mkdir(codexHome, { recursive: true });
  const codexSettings = new Settings({
    backend: codexBackend,
    credentials: noopCredentials(),
    directory: path.join(base, "codex"),
    codexHome,
    skillRoot: path.join(root, ".agents/skills"),
  });
  t.after(async () => {
    await codexBackend.close();
    await desktopApp.close();
  });

  const desktopBefore = await desktopApp.settings.snapshot();
  const codexBefore = await codexSettings.snapshot();

  await codexSettings.command({ action: "skill.set", id: "qmclaw-workbench", enabled: false, revision: codexBefore.revision });
  const codexAfterSkill = await codexSettings.snapshot();
  await codexSettings.command({ action: "tool.set", id: "simulate_qmclaw_experiment", enabled: false, revision: codexAfterSkill.revision });
  const codexAfterTool = await codexSettings.snapshot();
  await codexSettings.command({ action: "provider.set", id: "native:./metriq-data-tools.mjs", enabled: false, revision: codexAfterTool.revision });

  const desktopAfterCodexDisable = await desktopApp.settings.snapshot();
  assert.equal(desktopAfterCodexDisable.skills.find(item => item.id === "qmclaw-workbench").enabled, true);
  assert.equal(desktopAfterCodexDisable.tools.find(item => item.id === "simulate_qmclaw_experiment").enabled, true);
  assert.equal(desktopAfterCodexDisable.providers.find(item => item.id === "native:./metriq-data-tools.mjs").enabled, true);
  assert.deepEqual(
    desktopAfterCodexDisable.skills.map(({ id, description, enabled }) => ({ id, description, enabled })),
    desktopBefore.skills.map(({ id, description, enabled }) => ({ id, description, enabled })),
  );
  assert.equal((await desktopApp.settings.callBuiltin("list_qmclaw_experiments", {})).structuredContent.experiments.length, 13);
  assert.equal((await desktopApp.settings.callBuiltin("metriq_benchmarks", { action: "list", limit: 2 })).isError, undefined);

  await desktopApp.request({ action: "tool.set", id: "metriq_benchmarks", enabled: false, revision: desktopAfterCodexDisable.revision });
  const desktopAfterTool = await desktopApp.settings.snapshot();
  await desktopApp.request({ action: "provider.set", id: "native:./quantum-practices-tools.mjs", enabled: false, revision: desktopAfterTool.revision });

  const codexAfterDesktopDisable = await codexSettings.snapshot();
  assert.equal(codexAfterDesktopDisable.providers.find(item => item.id === "native:./quantum-practices-tools.mjs").enabled, true);
  assert.equal((await codexSettings.callBuiltin("quantum_practices", { action: "list", limit: 2 })).isError, undefined);
});

test("both hosts preserve the exact manual-only Skills declared in source frontmatter", async () => {
  const skillDirs = (await fs.readdir(path.join(root, ".agents/skills"), { withFileTypes: true }))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);
  let expectedManual = 0;
  let expectedAuto = 0;
  for (const name of skillDirs) {
    const raw = await fs.readFile(path.join(root, ".agents/skills", name, "SKILL.md"), "utf8").catch(() => null);
    if (!raw) continue;
    const front = parse(raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
    if (front["disable-model-invocation"] === true) expectedManual++;
    else expectedAuto++;
  }
  assert.equal(expectedManual, 13);

  const [desktopCaps, codexCaps] = await Promise.all([
    readCapabilities(root, { host: "desktop" }),
    readCapabilities(root, { host: "codex" }),
  ]);
  for (const [label, caps] of [["desktop", desktopCaps], ["codex", codexCaps]]) {
    const withSkill = caps.filter(item => item.status === "available" && item.skill);
    const manual = withSkill.filter(item => item.modelInvocable === false && item.userInvocable === true);
    const auto = withSkill.filter(item => item.modelInvocable === true && item.userInvocable === true);
    assert.equal(withSkill.length, expectedAuto + expectedManual, `${label}: skill count mismatch`);
    assert.equal(manual.length, expectedManual, `${label}: manual-only skill count mismatch`);
    assert.equal(auto.length, expectedAuto, `${label}: auto-invocable skill count mismatch`);
  }
});
