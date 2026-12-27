"""Download only the hash-verified files of one fixed upstream source archive."""
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import urllib.parse
import urllib.request


def _validate_archive_url(raw_url):
    if not isinstance(raw_url, str) or not raw_url or "\x00" in raw_url:
        raise RuntimeError("Unsupported upstream archive URL")
    parsed = urllib.parse.urlparse(raw_url)
    if (
        parsed.scheme != "https"
        or parsed.hostname != "codeload.github.com"
        or parsed.username is not None
        or parsed.password is not None
        or parsed.port not in (None, 443)
    ):
        raise RuntimeError("Unsupported upstream archive URL")


class _PinnedRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _validate_archive_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _validate_relative_path(raw_path, label):
    if not isinstance(raw_path, str) or not raw_path or "\\" in raw_path or "\x00" in raw_path:
        raise RuntimeError(f"Invalid source manifest {label}")
    candidate = Path(raw_path)
    if candidate.is_absolute() or any(part in ("..", ".", "") for part in candidate.parts):
        raise RuntimeError(f"Invalid source manifest {label}")


manifest = json.loads(Path(sys.argv[1]).read_text())
destination = Path(sys.argv[2])
_validate_archive_url(manifest.get("url"))
prefix = manifest.get("prefix")
_validate_relative_path(prefix, "prefix")
if destination.is_symlink():
    raise RuntimeError("Refusing symlink destination")

opener = urllib.request.build_opener(_PinnedRedirectHandler())
with opener.open(manifest["url"], timeout=60) as response:
    data = response.read(32 * 1024 * 1024 + 1)
if len(data) > 32 * 1024 * 1024:
    raise RuntimeError("Upstream archive exceeds size budget")
if hashlib.sha256(data).hexdigest() != manifest["sha256"]:
    raise RuntimeError("Upstream archive digest mismatch")

destination.mkdir(parents=True, exist_ok=True, mode=0o700)
if destination.is_symlink():
    raise RuntimeError("Refusing symlink destination")
dest_resolved = destination.resolve()

with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
    for name, expected in manifest["files"].items():
        _validate_relative_path(name, "path")
        member = archive.getmember(prefix + "/" + name)
        if not member.isfile() or member.size > 8 * 1024 * 1024:
            raise RuntimeError("Invalid upstream file")
        content = archive.extractfile(member).read()
        if hashlib.sha256(content).hexdigest() != expected:
            raise RuntimeError("Upstream source digest mismatch")
        current = destination
        parts = Path(name).parts
        for part in parts[:-1]:
            current = current / part
            if current.is_symlink():
                raise RuntimeError("Refusing symlink directory")
            current.mkdir(exist_ok=True, mode=0o700)
        target = current / parts[-1]
        if target.is_symlink():
            raise RuntimeError("Refusing symlink target")
        if dest_resolved not in target.parent.resolve().parents and target.parent.resolve() != dest_resolved:
            raise RuntimeError("Target escapes destination")
        target.write_bytes(content)
        os.chmod(target, 0o600)
print("OPENQUANTUM_SOURCE_OK")
