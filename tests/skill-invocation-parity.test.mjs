import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Context, Service } from "@deepseek-ai/cordis";
import Skills from "@deepseek-ai/dsh-skill";
import * as filesystemSkills from "@deepseek-ai/dsh-skill-filesystem";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import ToolRuntime from "@deepseek-ai/dsh-tools";
import { parse } from "yaml";
import { createBackend } from "../runtime/chatgpt/backend.mjs";
import { migrateDesktopPreparation } from "../scripts/lib/desktop-preparation-migration.mjs";
import { Settings } from "../src/settings/codex/application.mjs";
import { discoverSkills } from "../src/settings/codex/preparation.mjs";
import { readOptional } from "../src/settings/codex/storage.mjs";
import { createDesktopApplication } from "../src/settings/desktop/application.mjs";
import { apply as desktopProvider } from "../src/settings/desktop/provider.mjs";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, ".agents/skills");
const built = path.join(root, "dist/chatgpt");
const json = async filename => JSON.parse(await fs.readFile(filename, "utf8"));
const coverage = await json(path.join(root, "examples/quantum-algorithms/coverage.json"));
const manual = coverage.guides.filter(guide => guide.invocation === "manual").map(guide => guide.skill).sort();
const credentials = { resolve: async () => null, describe: async () => ({ configured: false }) };

async function temporary(t) {
  const directory = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "oq-invocation-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}
async function codexSettings(t, directory) {
  const backend = await createBackend({ root });
  t.after(() => backend.close());
  return new Settings({ backend, credentials, directory: path.join(directory, "settings"), codexHome: path.join(directory, "codex"),
    skillRoot: path.join(built, "skills"), componentDirectory: await json(path.join(built, "components.json")),
    environments: { status: async id => ({ id, state: "not_installed", ready: false }), snapshot: async () => [] } });
}
async function setSkill(settings, id, enabled) {
  return settings.command({ action: "skill.set", id, enabled, revision: (await settings.read()).revision });
}
async function frontmatter(directory, id) {
  const raw = await fs.readFile(path.join(directory, id, "SKILL.md"), "utf8");
  return parse(raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)[1]);
}

test("source, Web and Desktop registries, built Codex Skills and discovery agree on every invocation flag", async t => {
  const directory = await temporary(t);
  const web = new Context(), desktop = new Context();
  const fibers = [];
  t.after(async () => { for (const fiber of fibers.reverse()) await fiber.dispose(); });
  fibers.push(await web.plugin(Skills), await web.plugin(filesystemSkills, { includeDefaultRoots: false, customSkillDirs: [source], watch: false }));
  const app = await createDesktopApplication({ root, directory: path.join(directory, "desktop"), credentials });
  t.after(() => app.close());
  class Capabilities extends Service {
    constructor(ctx) { super(ctx, "openquantumCapabilities"); this.application = app; }
  }
  fibers.push(await desktop.plugin(SystemPrompt), await desktop.plugin(ToolRuntime, { mode: "native" }), await desktop.plugin(Skills),
    await desktop.plugin(Capabilities), await desktop.plugin({ name: "desktop-skills", inject: ["tools", "skills", "openquantumCapabilities"], apply: desktopProvider }));
  const codex = await codexSettings(t, directory);
  const catalog = (await json(path.join(built, "capabilities.json"))).capabilities;
  const webSkills = new Map((await web.skills.list()).map(item => [item.name, item.invocation]));
  const desktopSkills = new Map((await desktop.skills.list()).map(item => [item.name, item.invocation]));
  const settingsSkills = codex.skills((await codex.read()).codex);
  assert.equal(manual.length, 13);
  assert.deepEqual([...webSkills].filter(([, value]) => !value.modelInvocable).map(([id]) => id).sort(), manual);
  assert.deepEqual(settingsSkills.map(item => item.id).sort(), [...webSkills.keys()].sort());
  assert.deepEqual([...desktopSkills.keys()].sort(), [...webSkills.keys()].sort());

  for (const skill of settingsSkills) {
    const { id } = skill;
    const expected = { modelInvocable: !manual.includes(id), userInvocable: true };
    const mode = expected.modelInvocable ? "auto" : "manual";
    const original = await frontmatter(source, id);
    const projected = await frontmatter(path.join(built, "skills"), id);
    const native = parse(await readOptional(path.join(built, "skills", id, "agents/openai.yaml")));
    assert.equal(native?.policy?.allow_implicit_invocation ?? true, expected.modelInvocable, id);
    assert.equal(original["disable-model-invocation"] === true, !expected.modelInvocable, id);
    assert.equal(original["user-invocable"] !== false, true, id);
    assert.equal(projected["disable-model-invocation"], !expected.modelInvocable, id);
    assert.equal(projected["user-invocable"], true, id);
    assert.deepEqual(webSkills.get(id), expected, id);
    assert.deepEqual(desktopSkills.get(id), expected, id);
    for (const item of [catalog.find(item => item.id === id), skill]) {
      assert.deepEqual([item.modelInvocable, item.userInvocable, item.invocationMode], [expected.modelInvocable, true, mode], id);
    }
    assert.equal(skill.userDisabled, false, id);
    const named = await discoverSkills(codex, { query: id });
    assert.deepEqual([named.matches[0].skillId, named.matches[0].policy, named.matches[0].invocationMode], [id, mode, mode], id);
    if (mode === "manual") {
      assert.equal(original["user-invocable"], true, id);
      assert.match((await web.skills.get(id)).content, /分类导航/, id);
      assert.match((await desktop.skills.get(id)).content, /分类导航/, id);
      assert.equal((await discoverSkills(codex, { skillId: id })).invocationMode, "manual", id);
    }
  }

  for (const id of ["quantum-guide-algorithms", "quantum-hhl"]) {
    for (const settings of [codex, app.settings]) {
      const disabled = await setSkill(settings, id, false);
      const skill = disabled.skills.find(item => item.id === id);
      assert.deepEqual([skill.userDisabled, skill.modelInvocable, skill.userInvocable, skill.invocationMode], [true, false, false, "blocked"]);
      if (settings === codex) assert.equal(disabled.components.skills.find(item => item.name === id).invocationMode, "blocked");
      assert.equal((await discoverSkills(settings, { skillId: id })).state, "blocked");
      assert.ok(!(await discoverSkills(settings, { query: id })).matches.some(item => item.skillId === id));
      if (settings === app.settings) assert.equal(await desktop.skills.get(id), undefined);
      const restored = await setSkill(settings, id, true);
      assert.equal(restored.skills.find(item => item.id === id).invocationMode, manual.includes(id) ? "manual" : "auto");
      if (settings === codex) assert.equal(restored.components.skills.find(item => item.name === id).invocationMode, manual.includes(id) ? "manual" : "auto");
    }
    assert.equal((await desktop.skills.get(id)).invocation.modelInvocable, !manual.includes(id));
  }
});

test("legacy Desktop migration imports only explicit prohibitions alongside existing user policy", async t => {
  const directory = await temporary(t);
  const project = path.join(directory, "project"), home = path.join(directory, "home");
  const skillFile = id => path.join(project, ".agents/skills", id, "SKILL.md");
  for (const id of [...manual, "quantum-hhl"]) {
    await fs.mkdir(path.dirname(skillFile(id)), { recursive: true });
    await fs.copyFile(path.join(source, id, "SKILL.md"), skillFile(id));
  }
  for (const [id, flags] of [
    ["legacy-ban", "disable-model-invocation: true\nuser-invocable: false"],
    ["user-hidden", "user-invocable: false"],
    ["quoted-example", 'description: "disable-model-invocation: true and user-invocable: false"'],
  ]) {
    await fs.mkdir(path.dirname(skillFile(id)), { recursive: true });
    await fs.writeFile(skillFile(id), `---\nname: ${id}\n${flags}\n---\n`);
  }
  const policy = path.join(home, ".openquantum/capabilities/skill-policy.json");
  await fs.mkdir(path.dirname(policy), { recursive: true });
  await fs.writeFile(policy, JSON.stringify({ schemaVersion: 1, disabledSkills: ["existing-ban"] }));
  await migrateDesktopPreparation(project, home);
  assert.deepEqual((await json(policy)).disabledSkills.sort(), ["existing-ban", "legacy-ban"]);
  await migrateDesktopPreparation(project, home);
  assert.deepEqual((await json(policy)).disabledSkills.sort(), ["existing-ban", "legacy-ban"]);
});

test("offline discovery ranks Chinese tasks, English names and exact IDs above incidental matches", async t => {
  const settings = await codexSettings(t, await temporary(t));
  for (const [query, id, limit] of [
    ["计算二量子位基态", "quantum-ground-state", 1], ["求解基态", "quantum-ground-state", 3],
    ["量子电路仿真", "cudaq-simulation", 3], ["VQE", "quantum-vqe", 1], [" ＶＱＥ ", "quantum-vqe", 1],
    ["QUBO", "qpanda-qubo", 3], ["HHL", "quantum-hhl", 1], ["ground state", "quantum-ground-state", 1],
    ["quantum circuit simulation", "braket-simulation", 3], ["quantum-fermi-hubbard-vqe", "quantum-fermi-hubbard-vqe", 1],
    ["quantum-guide-algorithms-linear-systems", "quantum-guide-algorithms-linear-systems", 1],
  ]) {
    const { matches } = await discoverSkills(settings, { query });
    assert.ok(matches.slice(0, limit).some(item => item.skillId === id), `${query}: ${matches.map(item => item.skillId)}`);
  }
  for (const query of ["", "quantum-guide", "algorithms", "完整的开源算法工作流"]) {
    const { matches } = await discoverSkills(settings, query ? { query } : {});
    assert.ok(matches.every(item => !manual.includes(item.skillId)), query);
  }
});
