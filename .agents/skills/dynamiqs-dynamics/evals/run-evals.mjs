import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isMainModule } from "../../../../src/lib/cli-entrypoint.mjs";
import { loadCapability } from "../../../skill-contracts/index.mjs";
import { validateResult } from "../validators/validate-result.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const suite = JSON.parse(readFileSync(new URL("./suite.json", import.meta.url)));
export const cases = suite.cases;

// Mutate copies of captured SDK output. The paired forgeries also overwrite
// the SciPy fields, so agreement inside the bridge cannot satisfy the audit.
const variants = {
  "zero-drive-decay": ["zero-drive-decay"],
  "resonant-rabi": ["resonant-rabi"],
  "detuned-plus": ["detuned-plus"],
  "corrupt-interior": ["resonant-rabi", ({ result }) => {
    result.excitedPopulations[2][3] += 0.08;
    result.referencePopulations[2][3] += 0.08;
  }],
  "wrong-decay-rate": ["zero-drive-decay", ({ input, result }) => {
    const curve = result.times.map(t => Math.exp(-2 * input.dampingRate * t));
    result.excitedPopulations = [curve];
    result.referencePopulations = [curve];
    result.maxPopulationDeviation = 0;
  }],
  "negated-gradient": ["detuned-plus", ({ result }) => { result.driveGradients[1] *= -1; }],
  "swapped-gradients": ["resonant-rabi", ({ result }) => {
    result.driveGradients.reverse();
    result.finiteDifferenceGradients.reverse();
  }],
  "flipped-detuning": ["detuned-plus", ({ input }) => { input.detuning *= -1; }],
  "population-above-one": ["detuned-plus", ({ result }) => { result.excitedPopulations[0][2] = 1.0005; }],
  "negative-population": ["detuned-plus", ({ result }) => { result.excitedPopulations[0][2] = -0.0005; }],
  "wrong-grid": ["detuned-plus", ({ result }) => { result.times[1] += 0.01; }],
  "false-state-diagnostics": ["detuned-plus", ({ result }) => {
    result.maxTraceError = 0.02;
    result.minimumEigenvalue = -0.01;
  }],
  "truncated-trajectory": ["detuned-plus", ({ result }) => { result.excitedPopulations[0].pop(); }],
  "missing-drive-row": ["detuned-plus", ({ result }) => { result.excitedPopulations.pop(); }],
  "missing-time": ["detuned-plus", ({ result }) => { result.times.pop(); }],
  "missing-gradient": ["detuned-plus", ({ result }) => { delete result.driveGradients; }],
  "missing-optional-reference": ["resonant-rabi", ({ result }) => { delete result.finiteDifferenceGradients; }],
  "false-reference-deviation": ["resonant-rabi", ({ result }) => { result.maxGradientDeviation = 0.25; }],
  "unsupported-dephasing": ["detuned-plus", ({ input }) => { input.dephasingRate = 0.2; }],
};

export async function loadSuite() {
  const capability = await loadCapability(root);
  assert.deepEqual(capability.manifest.acceptanceProfiles, []);
  assert.deepEqual(capability.manifest.reproductionProfiles, []);
  assert.deepEqual(Object.keys(variants), cases.map(c => c.id));
  return capability;
}

export function evaluateCase(item, capability) {
  const [name, mutate] = variants[item.id];
  const raw = readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url));
  const { fixtureSha256, defaultStatus, statuses } = item.expectedOutcome;
  assert.equal(createHash("sha256").update(raw).digest("hex"), fixtureSha256, name);
  const envelope = JSON.parse(raw);
  mutate?.(envelope);
  const validation = validateResult({ request: envelope.input, result: envelope.result });
  const contract = capability.artifactSchemas.get("liouvillian-observations");
  assert.ok(contract.validate(validation), JSON.stringify(contract.validate.errors));
  const observations = Object.fromEntries(validation.observations.map(o => [o.id, o.status]));
  const ids = contract.schema.properties.observations.items.properties.id.enum;
  const expected = Object.fromEntries(ids.map(id => [id, defaultStatus]));
  Object.assign(expected, { "provenance.complete": "not_checked" }, statuses);
  assert.deepEqual(observations, expected, item.id);
  return validation;
}

if (isMainModule(import.meta.url)) {
  const capability = await loadSuite();
  const maxima = { population: 0, gradient: 0, trace: 0, hermiticity: 0, zeroDrive: 0 };
  let passed = 0;
  for (const item of cases) {
    try {
      const { observations } = evaluateCase(item, capability);
      if (variants[item.id].length === 1) {
        const observed = Object.fromEntries(observations.map(o => [o.id, o.observed]));
        maxima.population = Math.max(maxima.population, observed["population.trajectory"].maxAbsoluteError);
        maxima.gradient = Math.max(maxima.gradient, observed["drive.gradient"].maxAbsoluteError);
        maxima.trace = Math.max(maxima.trace, observed["density.reference"].maxTraceError);
        maxima.hermiticity = Math.max(maxima.hermiticity, observed["density.reference"].maxHermiticityError);
        maxima.zeroDrive = Math.max(maxima.zeroDrive, observed["zero-drive.decay"].maxAbsoluteError ?? 0);
      }
      passed++;
      console.log(`PASS ${item.id}`);
    } catch (error) {
      console.error(`FAIL ${item.id}: ${error.message}`);
    }
  }
  console.log(`${passed}/${cases.length} evals passed. Maximum residuals on the three SDK fixtures ${JSON.stringify(maxima)}`);
  if (passed !== cases.length) process.exitCode = 1;
}
