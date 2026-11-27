import json
import runpy
import subprocess
import sys
from hashlib import sha256
from pathlib import Path


def run_case(checker, path):
    process = subprocess.run([sys.executable, "-B", str(checker), str(path)], capture_output=True, text=True)
    if process.returncode not in (0, 1) or not process.stdout.strip():
        raise RuntimeError(f"Readback failed for {path.name}: {process.stderr}")
    return process.returncode, json.loads(process.stdout)


def negative_control_failures(negative):
    failures = []
    # Signature of the unsupported negative mask from Quantum Metal 0.10.2.
    for field, expected in {
        "junctionPlacementsFromTop": 3, "junctionShapesFromTop": 3, "junctionAreaUm2": 5.0,
        "junctionPositionAndDirection": True, "placedJunctionPositionAndDirection": True,
        "visibleKeepoutAbsent": True,
        "padBoundaries": False, "padBoundariesDifferenceUm2": 71200.0,
        "straightCpwAndUntrimmedHoleGrid": False, "straightCpwAndUntrimmedHoleGridDifferenceUm2": 10800.0,
        "offKeepoutHole": True, "offKeepoutHoleDifferenceUm2": 0.0,
    }.items():
        observed = negative.get(field)
        if observed != expected:
            failures.append(f"upstream-negative.gds: {field} expected {expected}, got {observed}")
    return failures


def verify(folder):
    checker = Path(__file__).resolve().parents[2] / ".agents/skills/quantum-metal-layout/references/verify-positive.py"
    reference = runpy.run_path(str(checker))
    manifest = json.loads((folder / "geometry-inputs.json").read_text())
    layout = folder / manifest["sourceOutput"]
    diagnostic = reference["read_design"](layout / "diagnostic.gds", "diagnostic")
    failures = reference["geometry_failures"](diagnostic)
    try:
        negative = reference["read_design"](folder / "upstream-negative.gds", "negative")
        negative_failures = reference["geometry_failures"](negative)
        failures.extend(negative_control_failures(negative))
    except (ValueError, RuntimeError, OSError) as exc:
        negative = {}
        negative_failures = [str(exc)]
        failures.append(f"upstream-negative.gds: {exc}")
    report = {"diagnostic": diagnostic,
              "unsupportedNegativeMask": {"measurements": negative, "failures": negative_failures},
              "cases": {}, "scientificValidation": "not_evaluated"}
    if {p.name for p in layout.glob("*.gds")} != {"diagnostic.gds", "positive.gds", "junction.gds"}:
        failures.append("Unexpected product example output files")
    fixtures = Path(__file__).resolve().parent
    for path, expected_status, expected_reasons in [
        (layout / "positive.gds", 0, []),
        (folder / "missing-junction.gds", 1, ["expected one placed junction, found 0"]),
        (folder / "duplicate.gds", 1, ["expected one placed junction, found 2"]),
        (folder / "dangling.gds", 1, ["Undefined cell: UNDEFINED_CELL"]),
        (fixtures / "quantum-metal-working-datatype.gds", 1, ["padsOn1_10", "cpwOn1_11"]),
        (fixtures / "quantum-metal-top-marker.gds", 1, ["expected one placed junction, found 0"]),
    ]:
        status, result = run_case(checker, path)
        report["cases"][path.name] = {"exitCode": status, "sha256": sha256(path.read_bytes()).hexdigest(), **result}
        if status != expected_status or not all(reason in result["failures"] for reason in expected_reasons):
            failures.append(f"{path.name}: got exit {status} with {result['failures']}")
    report["failures"] = failures
    raw = json.dumps(report, indent=2)
    (folder / "geometry-readback.json").write_text(raw + "\n")
    print(raw)
    return bool(failures)


if __name__ == "__main__":
    sys.exit(verify(Path(sys.argv[1])))
