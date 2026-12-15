import { densityMatrixExperiment } from "./experiments/density-matrix.mjs";
import { qcecExperiment } from "./experiments/qcec.mjs";
import { qecMemoryExperiment } from "./experiments/qec-memory.mjs";
import { qgsExperiment } from "./experiments/qgs.mjs";

const PLUGINS = Object.freeze([qgsExperiment, qcecExperiment, qecMemoryExperiment, densityMatrixExperiment]);

const BY_ID = new Map();
for (const plugin of PLUGINS) {
  BY_ID.set(plugin.id, plugin);
  for (const alias of plugin.aliases ?? []) {
    BY_ID.set(alias, plugin);
  }
}

export function listExperiments() {
  return [...PLUGINS];
}

export function getExperiment(id) {
  return BY_ID.get(id) ?? null;
}
