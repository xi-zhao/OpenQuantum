import { add, mul, scale } from "../../../../src/lib/independent-quantum-math.mjs";

// Row-stacked density matrix [rho00, rho01, rho10, rho11]. Entries are [real, imaginary].
function generator(drive, detuning, gamma) {
  const a = drive / 2;
  return [
    [[0, 0],  [0, a],                  [0, -a],                [gamma, 0]],
    [[0, a],  [-gamma / 2, -detuning], [0, 0],                 [0, -a]],
    [[0, -a], [0, 0],                  [-gamma / 2, detuning], [0, a]],
    [[0, 0],  [0, -a],                 [0, a],                 [-gamma, 0]],
  ];
}

const initialDensity = {
  ground: [[1, 0], [0, 0], [0, 0], [0, 0]],
  excited: [[0, 0], [0, 0], [0, 0], [1, 0]],
  plus: [[0.5, 0], [0.5, 0], [0.5, 0], [0.5, 0]],
};
const identity = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => [Number(i === j), 0]));

function dot(row, column) {
  return row.reduce((sum, entry, k) => add(sum, mul(entry, column[k])), [0, 0]);
}

function product(left, right) {
  const columns = right[0].map((_, j) => right.map(row => row[j]));
  return left.map(row => columns.map(column => dot(row, column)));
}

function scaledNorm(matrix, time) {
  return time * Math.max(...matrix.map(row =>
    row.reduce((sum, [re, im]) => sum + Math.hypot(re, im), 0)));
}

function exponential(matrix, time) {
  const norm = scaledNorm(matrix, time);
  if (norm === 0) return identity;
  const squarings = Math.max(0, Math.ceil(Math.log2(2 * norm)));
  const scaled = matrix.map(row => row.map(z => scale(z, time / 2 ** squarings)));
  // Horner form of exp(A) through degree 18. At ||A||∞ <= 1/2 the
  // truncation remainder is below 3e-23, before double-precision roundoff.
  let sum = identity;
  for (let k = 18; k >= 1; k--) {
    sum = product(scaled, sum).map((row, i) =>
      row.map((z, j) => add(identity[i][j], scale(z, 1 / k))));
  }
  for (let k = 0; k < squarings; k++) sum = product(sum, sum);
  return sum;
}

export function* densityTrajectory(request, drive) {
  const matrix = generator(drive, request.detuning, request.dampingRate);
  // Phase resolution is limited by ||L|| T in floating point. The Tool
  // still supports these parameters when the independent check cannot.
  if (scaledNorm(matrix, request.duration) * Number.EPSILON > 1e-9) return;
  const step = exponential(matrix, request.duration / request.steps);
  const initial = initialDensity[request.initialState];
  let state = initial.map(z => [...z]);
  yield state;
  // On this uniform, time-independent grid exp(L j dt) = exp(L dt)^j.
  for (let j = 1; j <= request.steps; j++) {
    // Re-anchor long scans to the initial state to bound accumulated roundoff.
    state = j % 256 === 0
      ? exponential(matrix, (j / request.steps) * request.duration).map(row => dot(row, initial))
      : step.map(row => dot(row, state));
    yield state;
  }
}

export function densityInvariants([a, b, c, d]) {
  const traceError = Math.hypot(a[0] + d[0] - 1, a[1] + d[1]);
  const hermiticityError = Math.max(2 * Math.abs(a[1]), 2 * Math.abs(d[1]),
    Math.hypot(b[0] - c[0], b[1] + c[1]));
  // Smallest eigenvalue of (rho + rho†)/2; Hermiticity is checked separately.
  const minimumEigenvalue = (a[0] + d[0] - Math.hypot(a[0] - d[0], b[0] + c[0], b[1] - c[1])) / 2;
  return { traceError, hermiticityError, minimumEigenvalue };
}

export const gradientStep = 1e-4;
export const gradientTolerance = 1e-6;

function centralDifference(request, drive, h) {
  const initial = initialDensity[request.initialState];
  const shifted = [drive - h, drive + h];
  const populations = [];
  for (const amplitude of shifted) {
    const matrix = generator(amplitude, request.detuning, request.dampingRate);
    // Bound the lost offset precision and avoid dividing unresolved populations by h.
    if (Math.abs(Math.abs(amplitude - drive) / h - 1) * request.duration > gradientTolerance / 4
      || Math.max(1, scaledNorm(matrix, request.duration)) * Number.EPSILON / h > gradientTolerance / 4) return null;
    populations.push(dot(exponential(matrix, request.duration)[3], initial)[0]);
  }
  const derivative = (populations[1] - populations[0]) / (2 * h);
  return Number.isFinite(derivative) ? derivative : null;
}

export function driveGradient(request, drive) {
  const coarse = centralDifference(request, drive, gradientStep);
  if (coarse === null) return null;
  // CPTP trace-norm contraction and ||[X/2, ·]|| <= 1 bound |P'''| by T³.
  // Check the fixed stencil against a better-resolved one when that bound
  // alone cannot establish its truncation error.
  const { duration } = request;
  const fineStep = Math.sqrt(1.5 * gradientTolerance / duration) / duration;
  if (gradientStep <= fineStep) return coarse;
  const fine = centralDifference(request, drive, Math.min(fineStep, gradientStep / 2));
  return fine !== null && Math.abs(coarse - fine) <= gradientTolerance / 2 ? coarse : null;
}
