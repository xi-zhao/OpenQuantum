"""Compare PyZX circuit extraction with the analytic two-qubit H ⊗ T unitary."""

import json
import platform
from importlib.metadata import version

import numpy as np
import pyzx as zx


def extract(circuit, *, normalize_graph):
    graph = circuit.to_graph()
    zx.simplify.full_reduce(graph)
    if normalize_graph:
        zx.simplify.to_graph_like(graph)
    extracted = zx.extract.extract_circuit(graph).to_basic_gates()
    return zx.optimize.basic_optimization(extracted).to_basic_gates().to_matrix()


def measure(actual, expected):
    overlap = np.vdot(expected, actual)
    phase = overlap / abs(overlap) if abs(overlap) > 1e-14 else 1
    return {
        "unitaryMaxError": float(np.max(np.abs(actual - phase * expected))),
        "q0OneProbability": float(np.sum(np.abs(actual[2:, 0]) ** 2)),
    }


def main():
    circuit = zx.Circuit(2)
    circuit.add_gate("HAD", 0)
    circuit.add_gate("T", 1)
    hadamard = np.array([[1, 1], [1, -1]]) / np.sqrt(2)
    expected = np.kron(hadamard, np.diag([1, np.exp(1j * np.pi / 4)]))
    results = {
        "directExtraction": measure(extract(circuit, normalize_graph=False), expected),
        "graphLikeExtraction": measure(extract(circuit, normalize_graph=True), expected),
    }
    tolerance = 1e-8
    print(json.dumps({
        "pyzx": version("pyzx"), "numpy": np.__version__, "python": platform.python_version(),
        "tolerance": tolerance, "results": results,
    }, indent=2))
    passed = all(
        row["unitaryMaxError"] <= tolerance and abs(row["q0OneProbability"] - 0.5) <= tolerance
        for row in results.values()
    )
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
