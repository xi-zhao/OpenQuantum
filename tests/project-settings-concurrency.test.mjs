import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  executeProjectSettingsCommand,
  ProjectSettingsConflictError,
  readProjectSettings,
} from "../src/settings/server/project-settings.mjs";

const configPath = "runtime/openquantum/agent-presets/openquantum/agent.cordis.yml";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "openquantum-settings-concurrency-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, path.dirname(configPath)), { recursive: true });
  await mkdir(path.join(root, ".agents/skills/demo"), { recursive: true });
  await writeFile(path.join(root, ".agents/skills/demo/SKILL.md"),
    "---\nname: demo\ndescription: Local concurrency fixture\n---\n\n# Demo\n");
  const entries = Array.from({ length: 5 }, (_, index) => ({
    id: `mcp-user-audit_${index}`,
    name: "@deepseek-ai/dsh-mcp-client",
    disabled: true,
    config: {
      serverName: `audit_${index}`,
      transport: "stdio",
      command: "unused-fixture-command",
      toolCallTimeoutMs: 60000,
    },
  }));
  await writeFile(path.join(root, configPath), JSON.stringify(entries));
  return root;
}

function update(serverName, revision, toolCallTimeoutMs) {
  return {
    action: "mcp.update", serverName, revision, toolCallTimeoutMs, enabled: false,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30000, maxAttempts: 10 },
  };
}

function assertSingleCommit(outcomes) {
  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
  for (const outcome of outcomes.filter((item) => item.status === "rejected")) {
    assert.ok(outcome.reason instanceof ProjectSettingsConflictError);
  }
}

test("concurrent MCP edits preserve every acknowledged update and reject stale writers", async (t) => {
  const root = await fixture(t);
  const before = await readProjectSettings(root);
  const commands = before.mcpServers.map((server, index) =>
    update(server.serverName, before.mcpRevision, 61000 + index * 1000));
  const outcomes = await Promise.allSettled(commands.map((command) =>
    executeProjectSettingsCommand(root, command)));
  assertSingleCommit(outcomes);
  let current = await readProjectSettings(root);
  for (const [index, outcome] of outcomes.entries()) {
    assert.equal(current.mcpServers[index].toolCallTimeoutMs,
      outcome.status === "fulfilled" ? commands[index].toolCallTimeoutMs : 60000);
  }

  // A refreshed retry keeps the earlier commit and applies the remaining edits.
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === "rejected") {
      current = await executeProjectSettingsCommand(root, {
        ...commands[index], revision: current.mcpRevision,
      });
    }
  }
  assert.deepEqual(current.mcpServers.map((server) => server.toolCallTimeoutMs),
    commands.map((command) => command.toolCallTimeoutMs));
});

test("MCP registration, removal and update share the same revision boundary", async (t) => {
  const root = await fixture(t);
  const { mcpRevision: revision } = await readProjectSettings(root);
  const outcomes = await Promise.allSettled([
    executeProjectSettingsCommand(root, update("audit_0", revision, 61000)),
    executeProjectSettingsCommand(root, { action: "mcp.remove", serverName: "audit_1", revision }),
    executeProjectSettingsCommand(root, {
      action: "mcp.register", serverName: "new_audit", revision,
      transport: "stdio", command: "unused-fixture-command", args: [],
    }),
  ]);
  assertSingleCommit(outcomes);
  const current = await readProjectSettings(root);
  assert.equal(current.mcpServers[0].toolCallTimeoutMs,
    outcomes[0].status === "fulfilled" ? 61000 : 60000);
  assert.equal(current.mcpServers.some((server) => server.serverName === "audit_1"),
    outcomes[1].status !== "fulfilled");
  assert.equal(current.mcpServers.some((server) => server.serverName === "new_audit"),
    outcomes[2].status === "fulfilled");
});

test("concurrent Skill policy edits conflict and a failed mutation releases the writer lock", async (t) => {
  const root = await fixture(t);
  const before = await readProjectSettings(root);
  await assert.rejects(executeProjectSettingsCommand(root, {
    ...update("audit_0", before.mcpRevision, 1),
  }), /toolCallTimeoutMs/);

  const commands = [
    { modelInvocable: false, userInvocable: true },
    { modelInvocable: true, userInvocable: false },
  ].map((policy) => ({
    action: "skill.update", name: "demo", revision: before.skills[0].revision, ...policy,
  }));
  const outcomes = await Promise.allSettled(commands.map((command) =>
    executeProjectSettingsCommand(root, command)));
  assertSingleCommit(outcomes);
  const committed = commands[outcomes.findIndex((outcome) => outcome.status === "fulfilled")];
  const { skills: [skill] } = await readProjectSettings(root);
  assert.equal(skill.modelInvocable, committed.modelInvocable);
  assert.equal(skill.userInvocable, committed.userInvocable);
  assert.match(await readFile(path.join(root, ".agents/skills/demo/SKILL.md"), "utf8"), /# Demo/);
  await assert.rejects(readFile(path.join(root, `${configPath}.lock`)), { code: "ENOENT" });
});

test("independent processes cannot both acknowledge writes from the same revision", { timeout: 10000 }, async (t) => {
  const root = await fixture(t);
  const { mcpRevision } = await readProjectSettings(root);
  const moduleUrl = new URL("../src/settings/server/project-settings.mjs", import.meta.url).href;
  const source = `
    import { executeProjectSettingsCommand } from ${JSON.stringify(moduleUrl)};
    process.once('message', async ({ root, command }) => {
      try {
        await executeProjectSettingsCommand(root, command);
        process.send({ status: 'fulfilled' });
      } catch (error) {
        process.send({ status: 'rejected', name: error.name });
      } finally { process.disconnect(); }
    });
    process.send({ ready: true });
  `;
  const workers = Array.from({ length: 2 }, () => {
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], {
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const ready = new Promise((resolve, reject) => {
      child.once("message", (message) => message.ready ? resolve() : reject(new Error("Worker was not ready")));
      child.once("error", reject);
      child.once("exit", (code) => { if (code !== 0) reject(new Error(stderr || `Worker exited ${code}`)); });
    });
    const result = new Promise((resolve, reject) => {
      let outcome;
      child.on("message", (message) => { if (!message.ready) outcome = message; });
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0 && outcome) resolve(outcome);
        else reject(new Error(stderr || `Worker exited ${code} without a result`));
      });
    });
    return { child, ready, result };
  });
  const results = Promise.all(workers.map((worker) => worker.result));
  await Promise.all(workers.map((worker) => worker.ready));
  workers.forEach((worker, index) => worker.child.send({
    root, command: update(`audit_${index}`, mcpRevision, 61000 + index * 1000),
  }));
  const outcomes = await results;
  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
  assert.equal(outcomes.find((outcome) => outcome.status === "rejected").name,
    "ProjectSettingsConflictError");
  const current = await readProjectSettings(root);
  outcomes.forEach((outcome, index) => assert.equal(current.mcpServers[index].toolCallTimeoutMs,
    outcome.status === "fulfilled" ? 61000 + index * 1000 : 60000));
});

test("reconciled .openquantum-defaults commits subsequent executeProjectSettingsCommand without false Desktop conflict", async (t) => {
  const { realpath } = await import("node:fs/promises");
  const { sha256 } = await import("../scripts/lib/desktop-distribution.mjs");
  const { desktopPreset } = await import("../scripts/lib/desktop-profile-config.mjs");
  const { writeManagedHomeFiles } = await import("../scripts/lib/managed-home-files.mjs");
  const { DesktopPresetConflictError } = await import("../src/settings/server/desktop-preset.mjs");

  const root = await realpath(await fixture(t));
  const home = path.join(root, "desktop-home");
  const relative = ".agent-presets/openquantum/agent.cordis.yml";
  const initialSource = await readFile(path.join(root, configPath), "utf8");
  const renderedV0 = desktopPreset(initialSource, root, process.execPath);
  await writeManagedHomeFiles(home, new Map([[relative, renderedV0]]));
  await writeFile(path.join(home, "openquantum-project.json"), JSON.stringify({
    projectRoot: root,
    nodeExecutable: process.execPath,
  }));

  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
  });

  // 1. Early conflict: manual Desktop edit before command fails Phase 1 without saving project config.
  const before = await readProjectSettings(root);
  await writeFile(path.join(home, relative), `${renderedV0}# manual desktop edit\n`);
  await assert.rejects(
    executeProjectSettingsCommand(root, update("audit_0", before.mcpRevision, 61000)),
    (error) => error instanceof DesktopPresetConflictError && error.projectSaved === false,
  );
  const afterEarly = await readProjectSettings(root);
  assert.equal(afterEarly.mcpRevision, before.mcpRevision);
  assert.equal(afterEarly.mcpServers[0].toolCallTimeoutMs, 60000);

  // 2. Simulate the post-late-conflict state (project at v1, state.files = v0, state.defaults = v1)
  //    and user reconciliation by copying .openquantum-defaults (v1) to Desktop home.
  await writeFile(path.join(home, relative), renderedV0);
  const v1 = await executeProjectSettingsCommand(root, update("audit_0", before.mcpRevision, 61000));
  const renderedV1 = desktopPreset(await readFile(path.join(root, configPath), "utf8"), root, process.execPath);
  await writeFile(path.join(home, ".openquantum-home.json"), JSON.stringify({
    schemaVersion: 1,
    files: { [relative]: sha256(renderedV0) },
    defaults: { [relative]: sha256(renderedV1) },
  }, null, 2));
  await writeFile(path.join(home, relative), renderedV1);

  // 3. Subsequent edit (v1 -> v2) must succeed without a false DesktopPresetConflictError.
  const v2 = await executeProjectSettingsCommand(root, update("audit_0", v1.mcpRevision, 62000));
  assert.equal(v2.mcpServers[0].toolCallTimeoutMs, 62000);
  const renderedV2 = desktopPreset(await readFile(path.join(root, configPath), "utf8"), root, process.execPath);
  assert.equal(await readFile(path.join(home, relative), "utf8"), renderedV2);
  const finalState = JSON.parse(await readFile(path.join(home, ".openquantum-home.json"), "utf8"));
  assert.equal(finalState.files[relative], sha256(renderedV2));
  assert.equal(finalState.defaults[relative], sha256(renderedV2));
});
