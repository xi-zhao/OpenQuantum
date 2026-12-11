import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { loadCapability } from "../../../skill-contracts/index.mjs";
import { isMainModule } from "../../../../src/lib/cli-entrypoint.mjs";
import { validateResult } from "../validators/validate-result.mjs";
import observationSchema from "../schemas/observations.schema.json" with { type: "json" };
import { bundles } from "./cases.mjs";
import suite from "./suite.json" with { type: "json" };

export const cases = suite.cases;
const validateObservations = new Ajv2020({ strict: true }).compile(observationSchema);
const ids = observationSchema.properties.observations.items.properties.id.enum;

export function evaluateCase({ id, expectedOutcome }) {
  const bundle = bundles.get(id);
  assert.ok(bundle, `Missing eval input for ${id}`);
  const validation = validateResult(bundle);
  assert.ok(validateObservations(validation), JSON.stringify(validateObservations.errors));
  const observations = validation.observations;
  assert.deepEqual(observations.map(o => o.id).sort(), [...ids].sort(), id);
  const failedChecks = observations.filter(o => o.status === "fail").map(o => o.id);
  const unchecked = observations.filter(o => o.status === "not_checked").map(o => o.id);
  assert.deepEqual([...failedChecks].sort(), [...expectedOutcome.fail].sort(), id);
  assert.deepEqual(unchecked.sort(), ["provenance.complete", ...expectedOutcome.notChecked].sort(), id);
  return {
    id,
    bundleSha256: createHash("sha256").update(JSON.stringify(bundle)).digest("hex"),
    equivalence: observations.find(o => o.id === "unitary.equivalence").status,
    failedChecks,
  };
}

export async function checkSuite() {
  const { manifest, evaluationSuite } = await loadCapability(fileURLToPath(new URL("..", import.meta.url)));
  assert.deepEqual(manifest.acceptanceProfiles, []);
  assert.deepEqual(manifest.reproductionProfiles, []);
  assert.equal(evaluationSuite.id, suite.id);
  assert.deepEqual(cases.map(item => item.id), [...bundles.keys()]);
  const outcomes = cases.map(evaluateCase);
  const evidence = JSON.parse(readFileSync(new URL("./evidence.json", import.meta.url), "utf8"));
  assert.deepEqual(outcomes, evidence.cases, "Fixture digest or independent observations differ from the frozen eval.");
  return outcomes;
}

if (isMainModule(import.meta.url)) {
  const outcomes = await checkSuite();
  for (const outcome of outcomes) console.log(`PASS ${outcome.id} (unitary.equivalence=${outcome.equivalence})`);
  console.log(`qbraid-conversion: ${outcomes.length}/${cases.length} evals matched.`);
}
