import gzip
import hashlib
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile


CHECK = Path(__file__).resolve().parents[1] / "scripts/check-public-paths.py"
ALLOWLIST = "scripts/public-path-allowlist.json"
ACCOUNT = b"synthetic-private-name"
HOME_PATH = b"/Users/" + ACCOUNT + b"/sample"
WINDOWS = b"C:\\Users\\" + ACCOUNT + b"\\sample"


def zipped(members, compression=zipfile.ZIP_DEFLATED):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=compression) as archive:
        for name, data in members:
            archive.writestr(name, data)
    return buffer.getvalue()


def tar_gz(name, data):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
        member = tarfile.TarInfo(name)
        member.size = len(data)
        archive.addfile(member, io.BytesIO(data))
    return buffer.getvalue()


def numpy_string(text):
    # A scalar little-endian Unicode NPY v1.0 array, without a NumPy dependency.
    header = repr({"descr": f"<U{len(text)}", "fortran_order": False, "shape": ()}).encode()
    header += b" " * (-(10 + len(header) + 1) % 64) + b"\n"
    return b"\x93NUMPY\x01\x00" + struct.pack("<H", len(header)) + header + text.encode("utf-32-le")


class PublicPathTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.git("init", "-q")
        self.write(ALLOWLIST, b"[]")

    def git(self, *args):
        return subprocess.check_output(
            ["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
             "-c", "commit.gpgSign=false", "-c", "core.autocrlf=false", "-c", "core.hooksPath=/dev/null", *args],
            cwd=self.root, stderr=subprocess.PIPE,
        )

    def write(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "snapshot")

    def check(self, status, *args):
        result = subprocess.run([sys.executable, str(CHECK), *args], cwd=self.root, capture_output=True)
        output = result.stdout + result.stderr
        self.assertNotIn(ACCOUNT, output)
        self.assertEqual(result.returncode, status, output)
        return output.decode()

    def allow(self, name, data):
        self.write(name, data)
        entry = {"path": name, "blob_sha256": hashlib.sha256(data).hexdigest(), "reason": "Fixed synthetic fixture."}
        self.write(ALLOWLIST, json.dumps([entry]).encode())

    def test_clean_tree_index_and_untracked_files(self):
        self.write("docs/example.txt", b"portable")
        self.commit()
        self.write("docs/example.txt", HOME_PATH)
        self.write("untracked.txt", HOME_PATH)
        self.check(0)
        self.check(0, "--staged")
        self.git("add", "docs/example.txt")
        self.write("docs/example.txt", b"clean again")
        self.check(0, "--tree", "HEAD")
        self.assertIn("docs/example.txt:1: macos_home", self.check(1, "--staged"))

    def test_new_personal_paths_report_location_and_rule(self):
        cases = [
            (HOME_PATH, "macos_home"),
            (b"/Volumes/" + ACCOUNT + b"/file", "macos_volume"),
            (WINDOWS, "windows_home"),
            (WINDOWS.replace(b"\\", b"/"), "windows_home"),
            (json.dumps(WINDOWS.decode()).encode(), "windows_home"),
        ]
        for i, (value, _) in enumerate(cases):
            self.write(f"case{i}.txt", b"first\nsecond\n" + value)
        self.commit()
        output = self.check(1)
        for i, (_, rule) in enumerate(cases):
            self.assertIn(f"case{i}.txt:3: {rule}", output)

    def test_placeholders(self):
        self.write("portable.md", b"$HOME/pkg\n$CACHE_ROOT/data\n<CACHE_ROOT>/openmaic/.next\n"
                   b"/Users/<user>/x\n/Volumes/$CACHE_ROOT/data\n" + b"C:\\Users\\" + b"<user>\\x\n"
                   + b"C:\\Users\\" + b"%USERNAME%\\x")
        self.commit()
        self.check(0)

    def test_frozen_windows_fixture_requires_exact_path_and_digest(self):
        name = "tests/synthetic.js"
        self.allow(name, WINDOWS)
        self.commit()
        self.check(0)
        self.write("copy.js", WINDOWS)
        self.git("add", "copy.js")
        self.assertIn("copy.js:1: windows_home", self.check(1, "--staged"))
        (self.root / "copy.js").unlink()
        self.write(name, WINDOWS[:-1] + b"X")
        self.git("add", "-A")
        # The unstaged allowlist cannot authorize the modified index blob.
        self.allow(name, WINDOWS[:-1] + b"X")
        self.assertIn("SHA-256 mismatch", self.check(1, "--staged"))
        self.check(0, "--tree", "HEAD")
        (self.root / name).unlink()
        self.git("add", "-u", name)
        self.assertIn("stale allowlist entry", self.check(1, "--staged"))

    def test_archive_contents_and_member_names(self):
        data = b"first\n" + HOME_PATH
        self.write("single.gz", gzip.compress(data))
        self.write("bundle.tar.gz", tar_gz("logs/report.txt", data))
        self.write("files.zip", zipped([("report.txt", data)]))
        self.write("nested.zip", zipped([("inner.tar.gz", tar_gz("report.txt", data))]))
        self.write("arrays.npz", zipped([("paths.npy", numpy_string(HOME_PATH.decode()))]))
        self.write("names.zip", zipped([(HOME_PATH.decode(), b"clean")]))
        self.commit()
        output = self.check(1)
        for location in ["single.gz", "bundle.tar.gz!logs/report.txt", "files.zip!report.txt",
                         "nested.zip!inner.tar.gz!report.txt", "arrays.npz!paths.npy"]:
            self.assertIn(f"{location}:2: macos_home", output)
        self.assertIn("names.zip![redacted path]:1: macos_home", output)

    def test_archive_limits_and_corruption_fail_closed(self):
        block = b"x" * (17 * 1024 * 1024)
        self.write("large.zip", zipped([("first", block), ("second", block)]))
        self.write("torn.gz", gzip.compress(b"clean")[:-4])
        self.commit()
        output = self.check(1)
        self.assertIn("large.zip: archive expansion limit exceeded", output)
        self.assertIn("torn.gz: malformed or unreadable archive", output)

    def test_standard_zip_codecs_scan_clean_and_private_members(self):
        methods = (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA)
        for method in methods:
            self.write(f"codec-{method}.zip", zipped([("text.txt", b"portable")], method))
        self.commit()
        self.check(0)
        for method in methods:
            self.write(f"codec-{method}.zip", zipped([("text.txt", WINDOWS)], method))
        self.commit()
        output = self.check(1)
        for method in methods:
            self.assertIn(f"codec-{method}.zip!text.txt:1: windows_home", output)

    def test_wildcard_allowlist_is_rejected(self):
        entry = {"path": "fixtures/*", "blob_sha256": "0" * 64, "reason": "Example"}
        self.write(ALLOWLIST, json.dumps([entry]).encode())
        self.commit()
        self.assertIn("exact path", self.check(1))


if __name__ == "__main__":
    unittest.main()
