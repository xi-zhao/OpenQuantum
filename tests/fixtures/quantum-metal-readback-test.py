"""Exercise both public readback entry points on immutable GDS inputs."""
import json
import runpy
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
EVIDENCE = ROOT / "docs/integrations/evidence/quantum-metal-2026-11-27"
CHECKER = ROOT / ".agents/skills/quantum-metal-layout/references/verify-positive.py"
READBACK = HERE / "quantum-metal-readback.py"
WINDOWS = ("padBoundaries", "straightCpwAndUntrimmedHoleGrid", "offKeepoutHole")


def run_script(script, path):
    result = subprocess.run([sys.executable, "-B", str(script), str(path)], capture_output=True, text=True)
    if not result.stdout.strip():
        raise AssertionError(result.stderr)
    return result.returncode, json.loads(result.stdout)


def run_group(negative):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        shutil.copytree(EVIDENCE / "layout", root / "layout")
        for name in ("missing-junction.gds", "duplicate.gds", "dangling.gds"):
            shutil.copyfile(EVIDENCE / name, root / name)
        if negative is not None:
            shutil.copyfile(EVIDENCE / negative, root / "upstream-negative.gds")
        (root / "geometry-inputs.json").write_text(json.dumps({"sourceOutput": "layout"}))
        status, report = run_script(READBACK, root)
        assert json.loads((root / "geometry-readback.json").read_text()) == report
        return status, report


def gds_records(data):
    offset = 0
    while offset < len(data):
        length, kind = struct.unpack_from(">HB", data, offset)
        yield offset, kind, data[offset:offset + length]
        offset += length


def move_references(data, origins):
    changed = set()
    raw = bytearray(data)
    target = None
    for offset, kind, record in gds_records(data):
        if kind == 18:  # SNAME
            target = record[4:].rstrip(b"\0").decode("ascii")
        elif kind == 16 and target in origins:  # XY of the named SREF
            struct.pack_into(">ii", raw, offset + 4, *origins[target])
            changed.add(target)
        elif kind == 17:  # ENDEL
            target = None
    assert changed == set(origins)
    return raw


class MetalReadbackTests(unittest.TestCase):
    def test_positive_and_both_counterexamples(self):
        for path, status, differences, placements, failures in [
            (EVIDENCE / "layout/positive.gds", 0, [0, 0, 0], 1, []),
            (HERE / "quantum-metal-working-datatype.gds", 1, [57600, 9000, 0], 1,
             ["padsOn1_10", "cpwOn1_11", *WINDOWS[:2]]),
            (HERE / "quantum-metal-top-marker.gds", 1, [0, 0, 0], 0,
             ["placedJunctionPositionAndDirection", "expected one placed junction, found 0"]),
        ]:
            with self.subTest(path.name):
                code, report = run_script(CHECKER, path)
                self.assertEqual(code, status)
                self.assertCountEqual(report["failures"], failures)
                data = report["measurements"]
                self.assertEqual([data[key + "DifferenceUm2"] for key in WINDOWS], differences)
                self.assertEqual(data["junctionPlacementsFromTop"], placements)
                self.assertEqual(data["junctionShapesFromTop"], 1)
                self.assertEqual(data["junctionAreaUm2"], 5)
                self.assertTrue(data["junctionPositionAndDirection"])
                self.assertEqual(data["placedJunctionPositionAndDirection"], placements == 1)

    def test_swapping_formal_datatypes_preserves_union_but_fails_both_roles(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "swapped.gds"
            data = (EVIDENCE / "layout/positive.gds").read_bytes()
            # Consecutive GDSII LAYER 1 and DATATYPE records in this fixed file.
            prefix = bytes.fromhex("0006 0d02 0001 0006 0e02")
            pads, cpw = prefix + b"\x00\x0a", prefix + b"\x00\x0b"
            temporary = prefix + b"\x00\x7f"
            self.assertEqual((data.count(pads), data.count(cpw), data.count(temporary)), (4, 1, 0))
            path.write_bytes(data.replace(pads, temporary).replace(cpw, pads).replace(temporary, cpw))
            status, report = run_script(CHECKER, path)
            self.assertEqual(status, 1)
            self.assertCountEqual(report["failures"], ["padsOn1_10", "cpwOn1_11"])
            self.assertTrue(all(report["measurements"][key] for key in WINDOWS))

    def test_ground_moved_to_auxiliary_datatype_102(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "ground-on-working-layer.gds"
            data = (EVIDENCE / "layout/positive.gds").read_bytes()
            ground = bytes.fromhex("0006 0d02 0001 0006 0e02 0064")
            auxiliary = bytes.fromhex("0006 0d02 0001 0006 0e02 0066")
            self.assertGreater(data.count(ground), 0)
            path.write_bytes(data.replace(ground, auxiliary))
            status, report = run_script(CHECKER, path)
            self.assertEqual(status, 1)
            self.assertCountEqual(report["failures"], ["cheesedGroundPresent", "groundOn1_100", *WINDOWS[1:]])

    def test_parent_translation_composes_with_rotated_junction(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "nested.gds"
            data = (EVIDENCE / "layout/positive.gds").read_bytes()
            # The parent moves +1 um in x. Only the compensating child origin
            # restores the marker after its local 90 degree rotation.
            for child_x, correct in [(-1000, True), (0, False)]:
                with self.subTest(child_x):
                    path.write_bytes(move_references(data, {"TOP_main": (1000, 0), "OQ_JJ": (child_x, -400000)}))
                    _, report = run_script(CHECKER, path)
                    self.assertEqual(report["measurements"]["junctionPlacementsFromTop"], 1)
                    self.assertEqual(report["measurements"]["placedJunctionPositionAndDirection"], correct)
                    self.assertEqual(report["measurements"]["junctionPositionAndDirection"], correct)

    def test_unreachable_or_empty_named_template_cannot_supply_a_top_marker(self):
        marker = (HERE / "quantum-metal-top-marker.gds").read_bytes()
        template = (EVIDENCE / "layout/junction.gds").read_bytes()
        start = next(offset for offset, kind, _ in gds_records(template) if kind == 5)  # BGNSTR
        shape = next(offset for offset, kind, _ in gds_records(template) if kind == 8)  # BOUNDARY
        end_top = next(offset for offset, kind, _ in gds_records(marker) if kind == 7)  # ENDSTR
        end_cell, end_lib = template[-8:-4], template[-4:]
        # One SREF to OQ_JJ at (0, 0), injected before the end of TOP.
        sref = bytes.fromhex("0004 0a00 000a 1206 4f515f4a4a00 000c 1003 00000000 00000000 0004 1100")
        with tempfile.TemporaryDirectory() as tmp:
            for name, file_contents in [
                ("unreachable", marker[:-4] + template[start:]),
                ("empty", marker[:end_top] + sref + marker[end_top:-4] + template[start:shape] + end_cell + end_lib),
            ]:
                with self.subTest(name):
                    path = Path(tmp) / f"{name}.gds"
                    path.write_bytes(file_contents)
                    status, report = run_script(CHECKER, path)
                    self.assertEqual(status, 1)
                    self.assertEqual(report["measurements"]["junctionShapesFromTop"], 1)
                    self.assertEqual(report["measurements"]["junctionPlacementsFromTop"], 0)
                    self.assertIn("expected one placed junction, found 0", report["failures"])

    def test_pinned_negative_and_each_signature_field(self):
        status, group = run_group("upstream-negative.gds")
        self.assertEqual((status, group["failures"]), (0, []))
        negative = group["unsupportedNegativeMask"]["measurements"]
        self.assertEqual(negative["junctionPlacementsFromTop"], 3)
        self.assertEqual(negative["junctionAreaUm2"], 5)
        self.assertEqual([negative[key + "DifferenceUm2"] for key in WINDOWS], [71200, 10800, 0])
        self.assertEqual([negative[key] for key in WINDOWS], [False, False, True])
        check = runpy.run_path(str(READBACK))["negative_control_failures"]
        for key in ("junctionPlacementsFromTop", "junctionShapesFromTop", "junctionAreaUm2",
                    "junctionPositionAndDirection", "placedJunctionPositionAndDirection", "visibleKeepoutAbsent",
                    *WINDOWS, *(window + "DifferenceUm2" for window in WINDOWS)):
            with self.subTest(key):
                sample = dict(negative)
                sample[key] = not sample[key] if isinstance(sample[key], bool) else sample[key] + 1
                failures = check(sample)
                self.assertEqual(len(failures), 1)
                self.assertIn(key + " expected", failures[0])

    def test_replacing_or_losing_the_negative_control_fails_the_group(self):
        for negative, reason in [(None, "upstream-negative.gds:"),
                                 ("missing-junction.gds", "junctionPlacementsFromTop expected 3, got 0")]:
            with self.subTest(negative):
                status, group = run_group(negative)
                self.assertEqual(status, 1)
                self.assertTrue(any(reason in entry for entry in group["failures"]), group)


if __name__ == "__main__":
    unittest.main(verbosity=2)
