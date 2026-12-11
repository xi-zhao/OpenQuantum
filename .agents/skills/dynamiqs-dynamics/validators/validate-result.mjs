import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import Ajv2020 from "ajv/dist/2020.js";
import { isMainModule } from "../../../../src/lib/cli-entrypoint.mjs";
import requestSchema from "../schemas/request.schema.json" with { type: "json" };
import resultSchema from "../schemas/result.schema.json" with { type: "json" };
import observationSchema from "../schemas/observations.schema.json" with { type: "json" };
import { densityInvariants, densityTrajectory, driveGradient, gradientStep, gradientTolerance } from "./liouvillian.mjs";

const ajv = new Ajv2020({ strict: true, allErrors: true, useDefaults: true });
const validRequest = ajv.compile(requestSchema);
const validResult = ajv.compile(resultSchema);
const ids = observationSchema.properties.observations.items.properties.id.enum;
const populationTolerance = 1e-7;
const densityTolerance = 1e-8;
const deviationTolerance = 1e-12;

function batchShape(input, populations, gradients) {
  return populations.length === input.drives.length && gradients.length === input.drives.length
    && populations.every(row => row.length === input.steps + 1);
}

function optionalReference(input, result) {
  const descriptor = result.reference;
  if (!descriptor) return { status: "not_checked", detail: "No bridge reference descriptor was supplied." };
  const computed = input.referenceMode === "required"
    || (input.referenceMode === "auto" && input.drives.length <= 8 && input.steps <= 100);
  if (descriptor.mode !== input.referenceMode || (descriptor.status === "computed") !== computed) {
    return { status: "fail", detail: "Bridge reference policy contradicts the requested mode or automatic sweep budget." };
  }
  const fields = [result.referencePopulations, result.finiteDifferenceGradients, result.maxPopulationDeviation, result.maxGradientDeviation];
  if (!computed) {
    return fields.some(value => value != null)
      ? { status: "fail", detail: "Numerical reference values accompany a skipped bridge reference." }
      : { status: "not_checked", detail: "The bridge skipped its SciPy reference." };
  }
  if (fields.some(value => value == null)) return { status: "not_checked", detail: "Some optional SciPy arrays or deviation summaries are absent." };
  if (!batchShape(input, result.referencePopulations, result.finiteDifferenceGradients)) {
    return { status: "fail", detail: "SciPy arrays do not match the requested drive and time axes." };
  }
  return null;
}

function measurement() {
  return { maxAbsoluteError: 0, samples: 0 };
}

function measure(metric, error) {
  metric.maxAbsoluteError = Math.max(metric.maxAbsoluteError, Math.abs(error));
  metric.samples++;
}

function measuredStatus(contradiction, complete) {
  if (contradiction) return "fail";
  return complete ? "pass" : "not_checked";
}

function* checkResult(bundle) {
  const { request, result } = bundle ?? {};
  const checks = new Map();
  function set(id, status, detail, observed) {
    if (observed && Object.values(observed).some(value => !Number.isFinite(value))) {
      checks.set(id, { id, status: "fail", detail: detail + " A numerical residual is non-finite." });
    } else {
      checks.set(id, { id, status, detail, ...(observed && { observed }) });
    }
  }
  function compare(id, metric, tolerance, expectedSamples, detail, extra = {}) {
    const { samples, maxAbsoluteError } = metric;
    set(id, measuredStatus(maxAbsoluteError > tolerance, expectedSamples > 0 && samples === expectedSamples), detail,
      { samples, expectedSamples, ...(samples > 0 && { maxAbsoluteError }), tolerance, ...extra });
  }
  function finish(reason) {
    set("provenance.complete", "not_checked", "Execution-time observations cover the numerical result only.");
    return { schemaVersion: "1.0", observations: ids.map(id => checks.get(id) ?? { id, status: "not_checked", detail: reason }) };
  }

  const input = structuredClone(request);
  if (!validRequest(input)) {
    set("request.scope", "not_checked", ajv.errorsText(validRequest.errors));
    return finish("A supported single-qubit request is required.");
  }
  set("request.scope", "pass", "Constant X drive, Z detuning and amplitude damping with a supported pure initial state.");
  if (!validResult(result)) {
    set("result.structure", "fail", ajv.errorsText(validResult.errors));
    return finish("The required numerical evidence is incomplete or malformed.");
  }
  if (result.times.length !== input.steps + 1 || !batchShape(input, result.excitedPopulations, result.driveGradients)) {
    set("result.structure", "fail", `Expected ${input.drives.length} drive rows and gradients, with ${input.steps + 1} times and populations per row.`);
    return finish("The numerical arrays do not have the requested dimensions.");
  }
  set("result.structure", "pass", "Required fields and dimensions match the requested drive and time axes.");
  const times = result.times.map((_, j) => (j / input.steps) * input.duration);
  const grid = measurement();
  times.forEach((time, j) => measure(grid, (result.times[j] - time) / Math.max(1, time)));
  compare("time.grid", grid, 16 * Number.EPSILON, times.length, "Grid residual |reported − jT/N| / max(1, |jT/N|), endpoints included.");

  const trajectory = measurement(), bounds = measurement(), decay = measurement(), gradient = measurement();
  const invariants = { maxTraceError: 0, maxHermiticityError: 0, minimumEigenvalue: 1 };
  const reference = optionalReference(input, result);
  let referencePopulationError = 0, referenceGradientError = 0;
  let populationDeviation = 0, gradientDeviation = 0;
  const p0 = { ground: 0, excited: 1, plus: 0.5 }[input.initialState];

  let samplesProcessed = 0;
  for (const [i, drive] of input.drives.entries()) {
    const populations = result.excitedPopulations[i];
    const states = densityTrajectory(input, drive);
    for (const [j, value] of populations.entries()) {
      if (++samplesProcessed % 1024 === 0) yield;
      measure(bounds, Math.max(0, -value, value - 1));
      if (drive === 0) measure(decay, value - p0 * Math.exp(-input.dampingRate * times[j]));
      if (!reference) populationDeviation = Math.max(populationDeviation, Math.abs(value - result.referencePopulations[i][j]));

      const state = states.next().value;
      if (!state) continue;
      const population = state[3][0];
      const { traceError, hermiticityError, minimumEigenvalue } = densityInvariants(state);
      invariants.maxTraceError = Math.max(invariants.maxTraceError, traceError);
      invariants.maxHermiticityError = Math.max(invariants.maxHermiticityError, hermiticityError);
      invariants.minimumEigenvalue = Math.min(invariants.minimumEigenvalue, minimumEigenvalue);
      measure(trajectory, value - population);
      if (!reference) referencePopulationError = Math.max(referencePopulationError, Math.abs(population - result.referencePopulations[i][j]));
    }
    const derivative = driveGradient(input, drive);
    if (derivative !== null) {
      measure(gradient, result.driveGradients[i] - derivative);
      if (!reference) referenceGradientError = Math.max(referenceGradientError, Math.abs(derivative - result.finiteDifferenceGradients[i]));
    }
    if (!reference) gradientDeviation = Math.max(gradientDeviation, Math.abs(result.driveGradients[i] - result.finiteDifferenceGradients[i]));
  }

  const samples = times.length * input.drives.length;
  compare("population.bounds", bounds, densityTolerance, samples, "Maximum excursion of reported populations outside [0, 1].");
  compare("zero-drive.decay", decay, populationTolerance, times.length * input.drives.filter(drive => drive === 0).length,
    "Reported zero-drive rows compared with P₁(0) exp(−γt). Requires a zero-drive row.");
  compare("population.trajectory", trajectory, populationTolerance, samples, "Every indexed population compared with exp(Lt) on the requested grid.");
  compare("drive.gradient", gradient, gradientTolerance, input.drives.length,
    "Each final-population autodiff derivative compared with a resolved central difference at fixed detuning, damping and duration.", { epsilon: gradientStep });

  const complete = trajectory.samples === samples;
  if (trajectory.samples) {
    set("density.reference", measuredStatus(Math.max(invariants.maxTraceError, invariants.maxHermiticityError, -invariants.minimumEigenvalue) > densityTolerance, complete),
      "Trace, Hermiticity and smallest eigenvalue of the independently reconstructed density matrices.", { ...invariants, samples: trajectory.samples, tolerance: densityTolerance });
  }
  if (complete) {
    const error = Math.max(Math.abs(invariants.maxTraceError - result.maxTraceError), Math.abs(invariants.minimumEigenvalue - result.minimumEigenvalue));
    set("density.reported", measuredStatus(error > densityTolerance || result.maxTraceError > densityTolerance || result.minimumEigenvalue < -densityTolerance, true),
      "Compare the two bridge extrema with the reconstructed extrema. The bridge exposes no off-diagonal matrix elements.",
      { maxAbsoluteError: error, tolerance: densityTolerance });
  }
  if (reference) {
    set("reference.bridge", reference.status, reference.detail);
  } else {
    const maxDeviationError = Math.max(Math.abs(result.maxPopulationDeviation - populationDeviation), Math.abs(result.maxGradientDeviation - gradientDeviation));
    set("reference.bridge", measuredStatus(referencePopulationError > populationTolerance || referenceGradientError > gradientTolerance || maxDeviationError > deviationTolerance,
      complete && gradient.samples === input.drives.length), "Compare the optional SciPy arrays with the independent solution and recompute both reported deviations.",
    { ...(trajectory.samples > 0 && { maxPopulationError: referencePopulationError }),
      ...(gradient.samples > 0 && { maxGradientError: referenceGradientError }), maxDeviationError });
  }
  return finish("Reference precision was insufficient for the requested evolution.");
}

export function validateResult(bundle) {
  const work = checkResult(bundle);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

// Large sweeps share the MCP cancellation signal while using the same pure calculation.
export async function observeResult(bundle, signal) {
  signal.throwIfAborted();
  const work = checkResult(bundle);
  let step = work.next();
  while (!step.done) {
    await setImmediate(undefined, { signal });
    step = work.next();
  }
  return step.value;
}

if (isMainModule(import.meta.url)) {
  const validation = validateResult(JSON.parse(readFileSync(process.argv[2] ?? 0, "utf8")));
  console.log(JSON.stringify(validation, null, 2));
  if (validation.observations.some(item => item.status === "fail")) process.exitCode = 1;
}
