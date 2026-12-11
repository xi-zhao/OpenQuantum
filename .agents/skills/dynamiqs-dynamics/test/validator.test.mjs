import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { preparePythonFixture } from "../../../../tests/helpers/prepared-python.mjs";
import { cases, evaluateCase, loadSuite } from "../evals/run-evals.mjs";
import { definition } from "../mcp/contracts.mjs";
import { densityTrajectory, driveGradient, gradientStep } from "../validators/liouvillian.mjs";
import { observeResult, validateResult } from "../validators/validate-result.mjs";

const capability = await loadSuite();
const root = path.resolve(import.meta.dirname, "../../../..");
const fixture = name => JSON.parse(readFileSync(new URL(`../evals/fixtures/${name}.json`, import.meta.url)));
const statuses = validation => Object.fromEntries(validation.observations.map(o => [o.id, o.status]));
const near = (value, expected, tolerance) => assert.ok(Math.abs(value - expected) <= tolerance, `${value} vs ${expected}`);

for (const item of cases) test(`Dynamiqs fixed observation: ${item.id}`, () => evaluateCase(item, capability));

test("all 75 populations, seven final coherences and seven drive derivatives match an independent high-precision Bloch calculation", () => {
  const evidence = JSON.parse(readFileSync(new URL("../evals/evidence.json", import.meta.url)));
  const raw = readFileSync(new URL("../evals/fixtures/bloch-oracle.json", import.meta.url));
  assert.equal(createHash("sha256").update(raw).digest("hex"), evidence.oracle.fixtureSha256);
  const counts = { sdkFixtures: 0, drives: 0, samples: 0 };
  for (const [name, rows] of Object.entries(JSON.parse(raw))) {
    const { input, source, dependencyLockSha256 } = fixture(name);
    assert.equal(source.commit, evidence.sdk.sourceCommit);
    assert.equal(dependencyLockSha256, evidence.sdk.dependencyLockSha256);
    assert.deepEqual(rows.map(row => row.drive), input.drives);
    counts.sdkFixtures++;
    for (const row of rows) {
      const states = [...densityTrajectory(input, row.drive)];
      assert.equal(states.length, row.populations.length);
      states.forEach((state, j) => near(state[3][0], row.populations[j], 5e-14));
      const [re, im] = states.at(-1)[1];
      near(Math.hypot(re - row.finalCoherence[0], im - row.finalCoherence[1]), 0, 5e-14);
      const gradient = driveGradient(input, row.drive);
      assert.notEqual(gradient, null);
      near(gradient, row.centralDifference, 5e-11);
      near(gradient, row.gradient, 3e-8);
      counts.drives++;
      counts.samples += states.length;
    }
  }
  assert.deepEqual(counts, evidence.counts);
});

test("the long resonant unitary scan preserves the Rabi phase and central derivative", () => {
  const input = { initialState: "ground", duration: 7, steps: 600, detuning: 0, dampingRate: 0 };
  const drive = -0.631;
  const states = [...densityTrajectory(input, drive)];
  states.forEach((state, j) => {
    const angle = drive * input.duration * j / input.steps;
    near(state[3][0], Math.sin(angle / 2) ** 2, 5e-14);
    near(state[1][1], Math.sin(angle) / 2, 5e-14);
  });
  const angleStep = gradientStep * input.duration;
  const expected = input.duration / 2 * Math.sin(drive * input.duration) * Math.sin(angleStep) / angleStep;
  near(driveGradient(input, drive), expected, 5e-11);
});

test("insufficient propagation or central-difference resolution leaves the corresponding observations unchecked", () => {
  const { input, result } = fixture("detuned-plus");
  const checks = statuses(validateResult({ request: { ...input, detuning: 1e25 }, result }));
  for (const id of ["population.trajectory", "density.reference", "density.reported", "drive.gradient"]) assert.equal(checks[id], "not_checked", id);
  const duration = 2 * Math.PI / gradientStep;
  const drive = Math.PI / (2 * duration);
  // The fixed stencil spans a whole Rabi period although the exact derivative is T/2.
  assert.equal(driveGradient({ ...input, initialState: "ground", duration, detuning: 0, dampingRate: 0 }, drive), null);
});

test("defaults are applied to the original request without mutation and missing SciPy data stays unchecked", () => {
  const request = { drives: [0], steps: 2 };
  const result = {
    times: [0, 0.5, 1], excitedPopulations: [[0, 0, 0]], driveGradients: [0],
    maxTraceError: 0, minimumEigenvalue: 0, model: fixture("zero-drive-decay").result.model, device: "cpu",
  };
  const checks = statuses(validateResult({ request, result }));
  assert.deepEqual(request, { drives: [0], steps: 2 });
  assert.equal(checks["population.trajectory"], "pass");
  assert.equal(checks["drive.gradient"], "pass");
  assert.equal(checks["reference.bridge"], "not_checked");
});

test("contradictory or overflowing optional reference data yields schema-valid failed observations", () => {
  const skipped = fixture("detuned-plus");
  skipped.result.reference.mode = "required";
  assert.equal(statuses(validateResult({ request: skipped.input, result: skipped.result }))["reference.bridge"], "fail");
  const { input, result } = fixture("resonant-rabi");
  result.referencePopulations[0][0] = -Number.MAX_VALUE;
  result.excitedPopulations[0][0] = Number.MAX_VALUE;
  const validation = validateResult({ request: input, result });
  assert.equal(statuses(validation)["reference.bridge"], "fail");
  assert.ok(capability.artifactSchemas.get("liouvillian-observations").validate(validation));
});

test("large grid validation yields to cancellation, and a subsequent observation still completes", async () => {
  const { input, result } = fixture("detuned-plus");
  const steps = 2048;
  const bundle = {
    request: { ...input, steps, drives: [0], initialState: "ground" },
    result: { ...result, times: Array.from({ length: steps + 1 }, (_, j) => j * input.duration / steps),
      excitedPopulations: [Array(steps + 1).fill(0)], driveGradients: [0] },
  };
  const controller = new AbortController();
  const pending = observeResult(bundle, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  const valid = await observeResult(bundle, new AbortController().signal);
  assert.deepEqual(valid, validateResult(bundle));
  assert.equal(statuses(valid)["population.trajectory"], "pass");
});

test("the observation contract requires each scientific check and rejects a final Acceptance field", () => {
  const { input, result } = fixture("detuned-plus");
  const observations = validateResult({ request: input, result });
  const validate = capability.artifactSchemas.get("liouvillian-observations").validate;
  assert.ok(validate(observations));
  assert.equal(validate({ ...observations, status: "passed" }), false);
  observations.observations[2] = { ...observations.observations[1], detail: "Duplicate ID with different text." };
  assert.equal(validate(observations), false);
});

test("stdio MCP preserves the bridge fields and returns measured observations even for a wire-valid contradiction", async t => {
  const capture = fixture("detuned-plus");
  const directory = await mkdtemp(path.join(tmpdir(), "oq-dynamiqs-l2-"));
  const file = path.join(directory, "capture.json");
  const worker = path.join(directory, "replay");
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(worker, `#!${process.execPath}
const fs = require("node:fs");
const request = JSON.parse(fs.readFileSync(0, "utf8"));
const capture = JSON.parse(fs.readFileSync(${JSON.stringify(file)}, "utf8"));
process.stdout.write(JSON.stringify({ ...capture, ...request }));
`);
  const env = await preparePythonFixture({ root, sandbox: directory, id: "dynamiqs-dynamics", executable: worker });
  const client = new Client({ name: "dynamiqs-observations-test", version: "1" }, { capabilities: {} });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath,
    args: [path.resolve(import.meta.dirname, "../mcp/server.mjs")], env: { ...process.env, ...env } }));
  async function replay() {
    await writeFile(file, JSON.stringify(capture));
    const reply = await client.callTool({ name: definition.tool.name, arguments: capture.input });
    assert.ok(!reply.isError, reply.content[0].text);
    const { validation, ...legacy } = reply.structuredContent;
    assert.deepEqual(legacy, capture);
    assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
    return statuses(validation);
  }
  assert.equal((await replay())["drive.gradient"], "pass");
  capture.result.excitedPopulations[0][2] = 1.0005;
  const corrupt = await replay();
  assert.equal(corrupt["population.bounds"], "fail");
  assert.equal(corrupt["population.trajectory"], "fail");
});
