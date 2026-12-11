"""Check tracked Git blobs and archive members for machine-specific paths."""

import argparse
import bz2
import gzip
import hashlib
import io
import json
import lzma
import os
import re
import struct
import subprocess
import sys
import tarfile
import zipfile
import zlib


ALLOWLIST = "scripts/public-path-allowlist.json"
MACHINE_PATH = re.compile(
    rb"(?:(?P<windows_home>(?i:[a-z]:(?:/|\\+)users(?:/|\\+)))"
    rb"|(?P<macos_home>/Users/)|(?P<macos_volume>/Volumes/))"
    rb"(?!%[A-Za-z_]\w*%)(?=[\w.!#%&@+=~\x80-\xff-])"
)
# Shared by all nested layers and members of one tracked archive.
MAX_EXPANDED_BYTES = 32 * 1024 * 1024
MAX_MEMBERS = 4096
MAX_DEPTH = 8


class CheckError(Exception):
    """Messages are safe to print without exposing blob contents."""


def label(name):
    if MACHINE_PATH.search(os.fsencode(name)):
        return "[redacted path]"
    # Escape control characters in untrusted Git and archive filenames.
    return ascii(name)[1:-1]


def match_text(data, location):
    # Also see ASCII path prefixes in UTF-16 files and NumPy Unicode arrays.
    if b"\0" in data:
        data = data.replace(b"\0", b"")
    match = MACHINE_PATH.search(data)
    if match:
        line = 1 + data.count(b"\n", 0, match.start())
        return f"{location}:{line}: {match.lastgroup}"
    return None


class ArchiveBudget:
    def __init__(self):
        self.remaining = MAX_EXPANDED_BYTES
        self.members = 0

    def member(self):
        self.members += 1
        if self.members > MAX_MEMBERS:
            raise CheckError("archive member limit exceeded")

    def read(self, stream, size=None):
        if size is not None and size > self.remaining:
            raise CheckError("archive expansion limit exceeded")
        limit = self.remaining if size is None else size
        data = stream.read(limit + 1)
        return self.account(data, size)

    def account(self, data, size):
        self.remaining -= len(data)
        if self.remaining < 0:
            raise CheckError("archive expansion limit exceeded")
        if size is not None and len(data) != size:
            raise CheckError("truncated archive member")
        return data


def zip_payload(archive, item, data, budget):
    # ZipFile.open validates the local header, overlap and encryption.
    with archive.open(item) as stream:
        if item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            return budget.read(stream, item.file_size)
        if item.file_size > budget.remaining:
            raise CheckError("archive expansion limit exceeded")
        # ZipExtFile does not bound a single decoder call for BZIP2 or LZMA.
        # The ZIP local header stores the filename and extra-field lengths at byte 26.
        namesize, extrasize = struct.unpack_from("<HH", data, item.header_offset + 26)
        start = item.header_offset + 30 + namesize + extrasize
        packed = memoryview(data)[start:start + item.compress_size]
        if item.compress_type == zipfile.ZIP_BZIP2:
            decoder = bz2.BZ2Decompressor()
        elif item.compress_type == zipfile.ZIP_LZMA:
            # ZIP's five LZMA1 property bytes plus the size form an LZMA-alone header.
            if len(packed) < 9 or packed[2:4] != b"\x05\x00":
                raise CheckError("invalid ZIP LZMA header")
            packed = bytes(packed[4:9]) + item.file_size.to_bytes(8, "little") + packed[9:]
            decoder = lzma.LZMADecompressor(format=lzma.FORMAT_ALONE, memlimit=2 * MAX_EXPANDED_BYTES)
        else:
            raise CheckError("unsupported ZIP compression method")
        payload = decoder.decompress(packed, max_length=item.file_size + 1)
        if not decoder.eof or zlib.crc32(payload) != item.CRC:
            raise CheckError("invalid ZIP member")
        return budget.account(payload, item.file_size)


def scan_blob(name, data, location, budget, depth=0):
    if depth > MAX_DEPTH:
        raise CheckError("archive nesting limit exceeded")
    suffix = name.lower()
    source = io.BytesIO(data)
    if suffix.endswith((".gz", ".tgz")) or data.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=source) as stream:
            payload = budget.read(stream)
        inner = name[:-3] if suffix.endswith(".gz") else ""
        if suffix.endswith(".tgz"):
            inner = name[:-4] + ".tar"
        finding = scan_blob(inner, payload, location, budget, depth + 1)
        if finding:
            return finding
    elif suffix.endswith((".zip", ".npz")) or data.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        with zipfile.ZipFile(source) as archive:
            for item in archive.infolist():
                budget.member()
                member = f"{location}!{label(item.filename)}"
                finding = match_text(os.fsencode(item.filename), member)
                if finding:
                    return finding
                if item.is_dir():
                    continue
                payload = zip_payload(archive, item, data, budget)
                finding = scan_blob(item.filename, payload, member, budget, depth + 1)
                if finding:
                    return finding
    elif suffix.endswith(".tar"):
        with tarfile.open(fileobj=source, mode="r:") as archive:
            for item in archive:
                budget.member()
                member = f"{location}!{label(item.name)}"
                finding = match_text(os.fsencode(item.name + "\n" + item.linkname), member)
                if finding:
                    return finding
                if item.isfile():
                    with archive.extractfile(item) as stream:
                        payload = budget.read(stream, item.size)
                    finding = scan_blob(item.name, payload, member, budget, depth + 1)
                    if finding:
                        return finding
    # Includes plain blobs and any remaining literal paths in archive metadata.
    return match_text(data, location)


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL)


def tracked_blobs(tree):
    # Resolve first so a tree argument cannot be interpreted as a git option.
    oid = git("rev-parse", "--verify", "--end-of-options", tree + "^{tree}").strip()
    blobs = {}
    for record in git("ls-tree", "-rz", "--full-tree", oid).split(b"\0"):
        if record:
            header, name = record.split(b"\t", 1)
            _, kind, object_id = header.split()
            if kind == b"blob":
                blobs[os.fsdecode(name)] = object_id
    return blobs


def read_blob(batch, oid):
    batch.stdin.write(oid + b"\n")
    batch.stdin.flush()
    header = batch.stdout.readline().split()
    if len(header) != 3 or header[:2] != [oid, b"blob"]:
        raise CheckError("Git could not read a tracked blob")
    size = int(header[2])
    data = batch.stdout.read(size)
    if len(data) != size or batch.stdout.read(1) != b"\n":
        raise CheckError("incomplete Git blob")
    return data


def read_allowlist(data):
    try:
        entries = json.loads(data)
    except (ValueError, UnicodeError):
        raise CheckError("invalid JSON in " + ALLOWLIST) from None
    if not isinstance(entries, list):
        raise CheckError("expected a list in " + ALLOWLIST)
    hashes = {}
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"path", "blob_sha256", "reason"}:
            raise CheckError("invalid allowlist entry")
        path, digest, reason = entry["path"], entry["blob_sha256"], entry["reason"]
        if (not isinstance(path, str) or any(c in path for c in "*?[]\\")
                or any(part in {"", ".", ".."} for part in path.split("/"))
                or not isinstance(reason, str) or not reason.strip()
                or not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest)):
            raise CheckError("allowlist entries require an exact path, SHA-256 and reason")
        if path in hashes:
            raise CheckError(f"{label(path)}: duplicate allowlist entry")
        hashes[path] = digest
    return hashes


def check(tree):
    blobs = tracked_blobs(tree)
    if ALLOWLIST not in blobs:
        raise CheckError("missing tracked " + ALLOWLIST)
    issues = 0
    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as batch:
        hashes = read_allowlist(read_blob(batch, blobs[ALLOWLIST]))
        for path in sorted(hashes.keys() - blobs.keys()):
            print(f"public-paths: {label(path)}: stale allowlist entry (blob missing)", file=sys.stderr)
            issues += 1
        for path, oid in blobs.items():
            data = read_blob(batch, oid)
            location = label(path)
            if path in hashes and hashlib.sha256(data).hexdigest() != hashes[path]:
                print(f"public-paths: {location}: allowlisted blob SHA-256 mismatch", file=sys.stderr)
                issues += 1
                continue
            try:
                finding = match_text(os.fsencode(path), location) or scan_blob(path, data, location, ArchiveBudget())
            except CheckError as error:
                print(f"public-paths: {location}: {error}", file=sys.stderr)
            except (EOFError, OSError, RuntimeError, ValueError, lzma.LZMAError, struct.error,
                    tarfile.TarError, zipfile.BadZipFile, zlib.error):
                print(f"public-paths: {location}: malformed or unreadable archive", file=sys.stderr)
            else:
                if finding and path not in hashes:
                    print(f"public-paths: {finding}", file=sys.stderr)
                elif not finding and path in hashes:
                    print(f"public-paths: {location}: unnecessary allowlist entry", file=sys.stderr)
                else:
                    continue
            issues += 1
        batch.stdin.close()
        if batch.wait():
            raise CheckError("Git blob reader failed")
    print(f"Checked {len(blobs)} tracked blobs, {len(hashes)} exact allowlist entries, {issues} issues.")
    return bool(issues)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    snapshot = parser.add_mutually_exclusive_group()
    snapshot.add_argument("--tree", default="HEAD", help="Git tree or commit (default: HEAD)")
    snapshot.add_argument("--staged", action="store_true", help="check the exact Git index snapshot")
    args = parser.parse_args()
    try:
        return check(git("write-tree").decode().strip() if args.staged else args.tree)
    except CheckError as error:
        print(f"public-paths: {error}", file=sys.stderr)
    except (OSError, subprocess.CalledProcessError):
        print("Could not read the requested Git snapshot.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
