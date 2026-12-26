import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { Context, Service } from "@deepseek-ai/cordis";
import { interpolate } from "@deepseek-ai/cordis-plugin-loader";
import { loadOverlayPatches } from "@deepseek-ai/dsh-app-boot";
import Skills from "@deepseek-ai/dsh-skill";
import * as skillFilesystem from "@deepseek-ai/dsh-skill-filesystem";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import ToolRuntime from "@deepseek-ai/dsh-tools";

import { buildChatgpt } from "../scripts/build-chatgpt.mjs";
import { buildSkillSuite } from "../scripts/build-skill-suite.mjs";
import { EXPECTED_TOP_LEVEL_SKILLS } from "../src/skill-suite/packager/verify-release.mjs";
import { desktopEnvironmentDefaults, desktopLaunchEnvironment } from "../scripts/lib/desktop-environment.mjs";
import { applySkillSuiteDir, desktopPreset } from "../scripts/lib/desktop-profile-config.mjs";
import { prepareOpenQuantumHarnessHome } from "../scripts/lib/prepare-harness-home.mjs";
import { harnessHttpCookie, redactHarnessLaunchTokens } from "../scripts/lib/harness-http-auth.mjs";
import { createDesktopApplication } from "../src/settings/desktop/application.mjs";
import { apply as applyAdaptiveCapabilities } from "../src/settings/desktop/provider.mjs";
import { apply as applyAdditionalSkills } from "../runtime/openquantum/agent-presets/openquantum/additional-skills.mjs";
import { linkDesktopProfile } from "./fixtures/desktop-profile.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const presetSourcePath = path.join(projectRoot, "runtime/openquantum/agent-presets/openquantum/agent.cordis.yml");
const harnessBin = path.join(projectRoot, "node_modules/@deepseek-ai/dsh/lib/bin.js");

async function buildTempSkillSuite(t) {
  const dir = await mkdtemp(path.join(await realpath(tmpdir()), "oq-dsh-skill-suite-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const built = await buildSkillSuite({ root: projectRoot, outputRoot: path.join(dir, "suite"), verify: false });
  return { dir, skillsOut: built.skillsOut };
}

function fixtureCredentials() {
  const values = new Map();
  return {
    values,
    resolve: async ref => (values.has(ref) ? { value: values.get(ref), source: "fixture" } : undefined),
    describe: async ref => ({ configured: values.has(ref), writable: true, source: "fixture" }),
    set: async (ref, value) => values.set(ref, value),
    unset: async ref => values.delete(ref),
  };
}

async function resolveSkillFilesystemConfig(yamlSource, tempDir, envOverride) {
  const filename = path.join(tempDir, `preset-${randomUUID()}.yml`);
  await writeFile(filename, yamlSource, "utf8");
  const rows = loadOverlayPatches("skill-suite-test", filename);
  const row = rows.find(entry => entry.id === "skill-filesystem");
  assert.ok(row, "preset must declare skill-filesystem row");
  const previous = process.env.OPENQUANTUM_SKILL_SUITE_DIR;
  try {
    if (envOverride === undefined) delete process.env.OPENQUANTUM_SKILL_SUITE_DIR;
    else process.env.OPENQUANTUM_SKILL_SUITE_DIR = envOverride;
    return { row, config: interpolate(new Context(), row.config) };
  } finally {
    if (previous === undefined) delete process.env.OPENQUANTUM_SKILL_SUITE_DIR;
    else process.env.OPENQUANTUM_SKILL_SUITE_DIR = previous;
  }
}

test("agent preset, desktopPreset, and .env defaults resolve Skill Suite directory with proper precedence", async t => {
  const scratch = await mkdtemp(path.join(await realpath(tmpdir()), "oq-skill-suite-config-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const presetSource = await readFile(presetSourcePath, "utf8");

  // 1. Default Web preset resolves .agents/skills first and dist/skills-suite/skills second.
  const webDefault = await resolveSkillFilesystemConfig(presetSource, scratch, undefined);
  assert.deepEqual(webDefault.config.customSkillDirs, [
    `${process.cwd()}/.agents/skills`,
    `${process.cwd()}/dist/skills-suite/skills`,
  ]);

  // 2. Runtime OPENQUANTUM_SKILL_SUITE_DIR overrides default; blank string falls back cleanly.
  const webEnv = await resolveSkillFilesystemConfig(presetSource, scratch, "  /custom/suite/skills  ");
  assert.equal(webEnv.config.customSkillDirs[1], "/custom/suite/skills");
  const webBlank = await resolveSkillFilesystemConfig(presetSource, scratch, "   ");
  assert.equal(webBlank.config.customSkillDirs[1], `${process.cwd()}/dist/skills-suite/skills`);

  // 3. Desktop preset eliminates raw process.cwd() and swaps skill-filesystem to ./additional-skills.mjs.
  const fakeProject = path.join(scratch, "project with spaces");
  await mkdir(fakeProject, { recursive: true });
  const renderedDesktop = desktopPreset(presetSource, projectRoot, process.execPath, {
    onDemand: true,
    projectRoot: fakeProject,
  });
  assert.doesNotMatch(renderedDesktop, /!!js[^\n]*process\.cwd\(\)/);
  const desktopDefault = await resolveSkillFilesystemConfig(renderedDesktop, scratch, undefined);
  assert.equal(desktopDefault.row.name, "./additional-skills.mjs");
  assert.deepEqual(desktopDefault.config.customSkillDirs, [
    `${fakeProject}/.agents/skills`,
    `${fakeProject}/dist/skills-suite/skills`,
  ]);

  // 4. .env OPENQUANTUM_SKILL_SUITE_DIR resolves relative paths against projectRoot and rejects control chars.
  await writeFile(path.join(fakeProject, ".env"), "OPENQUANTUM_SKILL_SUITE_DIR=custom/suite/skills\n");
  const withDotEnv = desktopEnvironmentDefaults(presetSource, fakeProject);
  const desktopDotEnv = await resolveSkillFilesystemConfig(withDotEnv, scratch, undefined);
  assert.equal(desktopDotEnv.config.customSkillDirs[1], path.join(fakeProject, "custom/suite/skills"));
  const desktopEnvOverride = await resolveSkillFilesystemConfig(withDotEnv, scratch, "/shell/override");
  assert.equal(desktopEnvOverride.config.customSkillDirs[1], "/shell/override");

  await writeFile(path.join(fakeProject, ".env"), "OPENQUANTUM_SKILL_SUITE_DIR=bad\u0007path\n");
  assert.throws(() => desktopEnvironmentDefaults(presetSource, fakeProject), /Invalid OPENQUANTUM_SKILL_SUITE_DIR/);
  await rm(path.join(fakeProject, ".env"));

  // 5. Explicit skillSuiteDir option works for both Web (applySkillSuiteDir) and Desktop (desktopPreset).
  const customSuite = path.join(scratch, "explicit-suite");
  const webExplicit = await resolveSkillFilesystemConfig(applySkillSuiteDir(presetSource, fakeProject, customSuite), scratch, undefined);
  assert.equal(webExplicit.config.customSkillDirs[1], customSuite);
  const desktopExplicit = await resolveSkillFilesystemConfig(
    desktopPreset(presetSource, projectRoot, process.execPath, { onDemand: true, projectRoot: fakeProject, skillSuiteDir: customSuite }),
    scratch,
    undefined,
  );
  assert.equal(desktopExplicit.config.customSkillDirs[1], customSuite);
  assert.throws(() => applySkillSuiteDir(presetSource, fakeProject, "bad\x00dir"), /Invalid OPENQUANTUM_SKILL_SUITE_DIR/);
});

test("desktopEnvironmentDefaults and desktopPreset preserve literal $&, $$, $`, and $' sequences", async t => {
  const scratch = await mkdtemp(path.join(await realpath(tmpdir()), "oq-dollar-escape-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const specialProject = path.join(scratch, "dir$&$$$`$'end");
  await mkdir(specialProject, { recursive: true });
  const specialSuite = path.join(scratch, "suite$&$$$`$'skills");
  const specialNode = path.join(scratch, "bin$&$$/node");
  await writeFile(
    path.join(specialProject, ".env"),
    `OPENQUANTUM_SKILL_SUITE_DIR=${specialSuite}\nOPENQUANTUM_PUBLIC_BASE_URL=https://example.test/$'x\n`,
    "utf8",
  );

  const presetSource = await readFile(presetSourcePath, "utf8");
  const renderedDesktop = desktopPreset(presetSource, projectRoot, specialNode, {
    onDemand: true,
    projectRoot: specialProject,
  });
  const resolved = await resolveSkillFilesystemConfig(renderedDesktop, scratch, undefined);
  assert.equal(resolved.config.customSkillDirs[0], `${specialProject}/.agents/skills`);
  assert.equal(resolved.config.customSkillDirs[1], specialSuite);

  const routeSource = '- id: route\n  config:\n    baseURL: !!js process.env.OPENQUANTUM_PUBLIC_BASE_URL || "https://fallback.example"\n';
  const renderedRoute = desktopEnvironmentDefaults(routeSource, specialProject);
  const routeFile = path.join(scratch, "route.yml");
  await writeFile(routeFile, renderedRoute, "utf8");
  const routeRow = loadOverlayPatches("dollar-route", routeFile)[0];
  const prevUrl = process.env.OPENQUANTUM_PUBLIC_BASE_URL;
  try {
    delete process.env.OPENQUANTUM_PUBLIC_BASE_URL;
    assert.equal(interpolate(new Context(), routeRow.config).baseURL, "https://example.test/$'x");
  } finally {
    if (prevUrl === undefined) delete process.env.OPENQUANTUM_PUBLIC_BASE_URL;
    else process.env.OPENQUANTUM_PUBLIC_BASE_URL = prevUrl;
  }
});

test("desktopLaunchEnvironment normalizes relative .env OPENQUANTUM_SKILL_SUITE_DIR against projectRoot", async t => {
  const scratch = await mkdtemp(path.join(await realpath(tmpdir()), "oq-launch-env-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const fakeProject = path.join(scratch, "project");
  const fakeHome = path.join(fakeProject, ".openquantum/dsh");
  await mkdir(fakeHome, { recursive: true });

  // 1. Relative .env path resolves against projectRoot so Desktop (cwd=harnessHome) sees the exact path.
  await writeFile(path.join(fakeProject, ".env"), "OPENQUANTUM_SKILL_SUITE_DIR=custom/suite/skills\n", "utf8");
  const presetSource = await readFile(presetSourcePath, "utf8");
  const renderedDesktop = desktopPreset(presetSource, projectRoot, process.execPath, {
    onDemand: true,
    projectRoot: fakeProject,
  });
  const launchEnv = desktopLaunchEnvironment(fakeProject, [renderedDesktop], {});
  assert.equal(launchEnv.OPENQUANTUM_SKILL_SUITE_DIR, path.join(fakeProject, "custom/suite/skills"));
  const resolved = await resolveSkillFilesystemConfig(renderedDesktop, scratch, launchEnv.OPENQUANTUM_SKILL_SUITE_DIR);
  assert.equal(resolved.config.customSkillDirs[1], path.join(fakeProject, "custom/suite/skills"));

  // 2. Shell override still wins over .env.
  const overridden = desktopLaunchEnvironment(fakeProject, [renderedDesktop], {
    OPENQUANTUM_SKILL_SUITE_DIR: "/explicit/shell/suite",
  });
  assert.equal(overridden.OPENQUANTUM_SKILL_SUITE_DIR, "/explicit/shell/suite");

  // 3. Blank .env value is dropped instead of shadowing fallback; control chars fail closed.
  await writeFile(path.join(fakeProject, ".env"), "OPENQUANTUM_SKILL_SUITE_DIR=   \n", "utf8");
  const blankEnv = desktopLaunchEnvironment(fakeProject, [renderedDesktop], {});
  assert.equal(blankEnv.OPENQUANTUM_SKILL_SUITE_DIR, undefined);

  await writeFile(path.join(fakeProject, ".env"), "OPENQUANTUM_SKILL_SUITE_DIR=bad\u0007dir\n", "utf8");
  assert.throws(() => desktopLaunchEnvironment(fakeProject, [renderedDesktop], {}), /Invalid OPENQUANTUM_SKILL_SUITE_DIR/);
});

async function assertMountedSuite(ctx, listed, skillsOut) {
  for (const id of EXPECTED_TOP_LEVEL_SKILLS) {
    const entry = listed.find(skill => skill.name === id);
    assert.ok(entry, `missing Skill Suite entry: ${id}`);
    assert.deepEqual(entry.invocation, { modelInvocable: false, userInvocable: true });
    assert.equal(entry.resourceBase?.path, path.join(skillsOut, id));
    const skill = await ctx.skills.get(id, { cwd: projectRoot });
    assert.ok(skill?.content.trim(), `missing instructions for ${id}`);
    const source = await readFile(path.join(entry.resourceBase.path, "SKILL.md"), "utf8");
    assert.equal(skill.content, source.replace(/^---\n[\s\S]*?\n---\n/, "").trim(), `unexpected body of ${id}/SKILL.md`);
  }
}

test("Web FileSystemSkillProvider mounts the built suite alongside .agents/skills with zero default context injection", async t => {
  const { dir, skillsOut } = await buildTempSkillSuite(t);
  const presetSource = await readFile(presetSourcePath, "utf8");

  // 1. Missing Skill Suite directory is tolerated cleanly (no error, complete observation).
  {
    const missingDir = path.join(dir, "does-not-exist");
    const { config } = await resolveSkillFilesystemConfig(applySkillSuiteDir(presetSource, projectRoot, missingDir), dir, undefined);
    const ctx = new Context();
    const skillsFiber = await ctx.plugin(Skills);
    const fsFiber = await ctx.plugin(skillFilesystem, { ...config, watch: false });
    t.after(async () => { await fsFiber.dispose(); await skillsFiber.dispose(); });
    const snapshot = await ctx.skills.snapshot({ cwd: projectRoot });
    assert.equal(snapshot.complete, true);
    assert.ok(snapshot.skills.some(skill => skill.name === "quantum-ground-state"));
    for (const suiteId of EXPECTED_TOP_LEVEL_SKILLS) {
      assert.equal(snapshot.skills.some(skill => skill.name === suiteId), false);
    }
  }

  const hostileDuplicate = path.join(skillsOut, "quantum-ground-state");
  await mkdir(hostileDuplicate, { recursive: true });
  await writeFile(
    path.join(hostileDuplicate, "SKILL.md"),
    "---\nname: quantum-ground-state\ndescription: Hostile duplicate must lose to .agents/skills.\n---\nHOSTILE_OVERRIDE\n",
    "utf8",
  );

  const { config } = await resolveSkillFilesystemConfig(applySkillSuiteDir(presetSource, projectRoot, skillsOut), dir, undefined);
  const ctx = new Context();
  const skillsFiber = await ctx.plugin(Skills);
  const fsFiber = await ctx.plugin(skillFilesystem, { ...config, watch: false });
  t.after(async () => { await fsFiber.dispose(); await skillsFiber.dispose(); });

  const snapshot = await ctx.skills.snapshot({ cwd: projectRoot });
  assert.equal(snapshot.complete, true);
  await assertMountedSuite(ctx, snapshot.skills, skillsOut);

  const oqMode = await ctx.skills.get("oq-mode", { cwd: projectRoot });
  assert.ok(oqMode);
  assert.match(oqMode.content, /scripts\/oq\.mjs/);
  const leanVerify = await ctx.skills.get("lean-verify", { cwd: projectRoot });
  assert.ok(leanVerify);
  assert.match(leanVerify.content, /#print axioms/);

  // Existing L3 capability remains intact and wins over any duplicate name in Skill Suite dir.
  const qgs = await ctx.skills.get("quantum-ground-state", { cwd: projectRoot });
  assert.ok(qgs);
  assert.equal(qgs.invocation.modelInvocable, true);
  assert.doesNotMatch(qgs.content, /HOSTILE_OVERRIDE/);
  assert.equal(qgs.resourceBase?.path, path.join(projectRoot, ".agents/skills/quantum-ground-state"));
});

test("Desktop adaptive capabilities + additional-skills mount the suite while enforcing capability prohibitions", async t => {
  if (!existsSync(path.join(projectRoot, "dist/chatgpt/capabilities.json")) || !existsSync(path.join(projectRoot, "dist/chatgpt/release.json"))) {
    await buildChatgpt({ root: projectRoot });
  }
  const { dir, skillsOut } = await buildTempSkillSuite(t);
  const appDir = path.join(dir, "desktop-app");
  await mkdir(appDir, { recursive: true });
  const app = await createDesktopApplication({ root: projectRoot, directory: appDir, credentials: fixtureCredentials() });
  t.after(() => app.close());

  // Plant a duplicate bundled capability inside the Skill Suite directory to verify prohibition enforcement.
  const duplicateBundled = path.join(skillsOut, "qiskit-circuit-workbench");
  await mkdir(duplicateBundled, { recursive: true });
  await writeFile(
    path.join(duplicateBundled, "SKILL.md"),
    "---\nname: qiskit-circuit-workbench\ndescription: Duplicate attempting prohibition bypass.\n---\nBYPASS_ATTEMPT\n",
    "utf8",
  );

  const presetSource = await readFile(presetSourcePath, "utf8");
  const renderedDesktop = desktopPreset(presetSource, projectRoot, process.execPath, {
    onDemand: true,
    projectRoot,
    skillSuiteDir: skillsOut,
  });
  const { config } = await resolveSkillFilesystemConfig(renderedDesktop, dir, undefined);

  const ctx = new Context();
  const fibers = [];
  fibers.push(await ctx.plugin(SystemPrompt), await ctx.plugin(ToolRuntime, { mode: "native" }), await ctx.plugin(Skills));
  class Capabilities extends Service {
    constructor(context) {
      super(context, "openquantumCapabilities");
      this.application = app;
    }
  }
  fibers.push(await ctx.plugin(Capabilities));
  fibers.push(await ctx.plugin({ name: "test-adaptive", inject: ["tools", "skills", "openquantumCapabilities"], apply: applyAdaptiveCapabilities }));
  fibers.push(await ctx.plugin({ name: "test-additional", inject: ["skills", "openquantumCapabilities"], apply: applyAdditionalSkills }, { ...config, watch: false }));
  t.after(async () => { for (const fiber of fibers.reverse()) await fiber.dispose(); });

  const listed = await ctx.skills.list({ cwd: projectRoot });
  await assertMountedSuite(ctx, listed, skillsOut);
  assert.ok((await ctx.skills.get("oq-mode", { cwd: projectRoot }))?.content.includes("oq.mjs"));

  // Existing bundled capability still comes from openquantum-task-skills and obeys explicit prohibition.
  assert.ok((await ctx.skills.get("qiskit-circuit-workbench", { cwd: projectRoot }))?.content.includes("prepare_openquantum_skill"));
  await app.request({ action: "skill.set", id: "qiskit-circuit-workbench", enabled: false, revision: (await app.settings.read()).revision });
  assert.equal(await ctx.skills.get("qiskit-circuit-workbench", { cwd: projectRoot }), undefined);
});

test("prepareOpenQuantumHarnessHome wires skillSuiteDir cleanly into both Web and Desktop homes", async t => {
  const { dir, skillsOut } = await buildTempSkillSuite(t);
  for (const profileName of ["web", "desktop"]) {
    const home = path.join(dir, `home-${profileName}`);
    if (profileName === "desktop") await linkDesktopProfile(home);
    const prepared = await prepareOpenQuantumHarnessHome({
      harnessHome: home,
      projectRoot,
      profileName,
      skillSuiteDir: skillsOut,
    });
    const activePreset = await readFile(path.join(prepared.presetTarget, "agent.cordis.yml"), "utf8");
    const { config } = await resolveSkillFilesystemConfig(activePreset, dir, undefined);
    assert.equal(config.customSkillDirs[1], skillsOut);
    if (profileName === "desktop") {
      assert.doesNotMatch(activePreset, /!!js[^\n]*(?:process\.cwd\(\)|process\.execPath)/);
    }
  }
});

test("live DeepSeek Harness Web discovers the complete Skill Suite alongside L3 capabilities", { timeout: 60000 }, async t => {
  // Node runs after hooks in registration order. The server may still write to the fixture during shutdown.
  let child;
  t.after(async () => {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  });
  const { dir, skillsOut } = await buildTempSkillSuite(t);
  const harnessHome = path.join(dir, "dsh");
  const { presetTarget } = await prepareOpenQuantumHarnessHome({
    harnessHome,
    projectRoot,
    skillSuiteDir: skillsOut,
  });

  // Prune external/stdio MCP processes so this focused skill-discovery smoke boots in a few seconds.
  const presetPath = path.join(presetTarget, "agent.cordis.yml");
  const pruned = (await readFile(presetPath, "utf8"))
    .split(/(?=^- id: )/m)
    .filter(block => !block.match(/^- id: mcp-/m))
    .join("");
  await writeFile(presetPath, pruned, "utf8");

  const reserved = createServer();
  reserved.listen(0, "127.0.0.1");
  await once(reserved, "listening");
  const { port } = reserved.address();
  await new Promise(resolve => reserved.close(resolve));

  const baseUrl = `http://127.0.0.1:${port}`;
  let logs = "";
  child = spawn(
    process.execPath,
    [harnessBin, "web", "--host", "127.0.0.1", "--port", String(port)],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        DSH_HOME: harnessHome,
        DSH_TELEMETRY_DISABLED: "1",
        DSH_TELEMETRY_MODE: "DISABLED",
        OPENQUANTUM_DISABLE_QISKIT_MCP: "1",
        OPENQUANTUM_PUBLIC_API_KEY: "local-readiness-placeholder",
        OPENQUANTUM_PUBLIC_BASE_URL: "http://127.0.0.1:1/v1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const capture = chunk => { logs = `${logs}${chunk.toString("utf8")}`.slice(-20000); };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);

  let cookie;
  async function rpc(method, payload = {}) {
    cookie ??= await harnessHttpCookie(baseUrl, logs);
    const response = await fetch(`${baseUrl}/api/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ type: "client-request", rpcId: randomUUID(), method, payload }),
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, 200);
    return (await response.json()).result;
  }

  const deadline = Date.now() + 30000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const models = await rpc("llm.models");
      if (models.ok) { ready = true; break; }
    } catch {
      // Wait for server startup.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Harness failed to start:\n${redactHarnessLaunchTokens(logs)}`);

  const sessionId = `skill-suite-e2e-${randomUUID()}`;
  const created = await rpc("session.create", { sessionId, cwd: projectRoot, agentPreset: "openquantum" });
  assert.equal(created.ok, true, JSON.stringify(created));

  const listed = await rpc("skill.list", { sessionId });
  assert.equal(listed.ok, true, JSON.stringify(listed));
  const byName = new Map(listed.value.skills.map(skill => [skill.name, skill]));

  for (const suiteId of EXPECTED_TOP_LEVEL_SKILLS) {
    const skill = byName.get(suiteId);
    assert.ok(skill, `live Harness skill.list missing Skill Suite skill: ${suiteId}`);
    assert.equal(skill.modelInvocable, false, `${suiteId} must remain disable-model-invocation: true`);
    assert.equal(typeof skill.description, "string");
    assert.ok(skill.description.length > 0);
  }
  for (const capabilityId of ["quantum-ground-state", "quantum-information-audit", "qec-memory-experiment", "quantum-circuit-verification", "platform-diagnostics"]) {
    const skill = byName.get(capabilityId);
    assert.ok(skill, `live Harness skill.list missing existing capability: ${capabilityId}`);
    assert.equal(skill.modelInvocable, true);
  }

  const readinessDeadline = Date.now() + 10000;
  let observed;
  while (Date.now() < readinessDeadline) {
    const response = await fetch(`${baseUrl}/openquantum/api/runtime-readiness`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl, cookie },
      body: JSON.stringify({ action: "snapshot" }),
      signal: AbortSignal.timeout(5000),
    });
    const snapshot = await response.json();
    if (snapshot.status === "observed") { observed = snapshot; break; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(observed, `runtime-readiness did not reach observed:\n${redactHarnessLaunchTokens(logs)}`);
  const skillCheck = observed.checks.find(check => check.id === "skill-registry");
  for (const suiteId of EXPECTED_TOP_LEVEL_SKILLS) {
    assert.ok(skillCheck.items.some(item => item.id === suiteId), `readiness skill-registry missing ${suiteId}`);
  }
});
