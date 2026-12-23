"""Build or check the release ZIP using tracked files from this checkout."""
import hashlib
import io
import json
import re
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = ("manifest.json", "managed-schema.json", "docs/RELEASE_README.md", "LICENSE")
DIRS = ("background", "content", "icons", "popup", "rules", "shared")
ASSETS = {".css", ".html", ".js", ".json", ".png", ".woff2"}


def main():
    if sys.argv[1:] not in ([], ["--check"]):
        raise SystemExit("Usage: package-release.py [--check]")
    manifest = json.loads((ROOT / "manifest.json").read_bytes())
    version = manifest["version"]
    npm = json.loads((ROOT / "package.json").read_bytes())
    lock = json.loads((ROOT / "package-lock.json").read_bytes())
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) or manifest["version_name"] != version + " Pro":
        raise SystemExit("Invalid manifest version")
    if not version == npm["version"] == lock["version"] == lock["packages"][""]["version"]:
        raise SystemExit("Manifest, package and lockfile versions must match")

    paths = subprocess.check_output(["git", "ls-files", "-z", "--", *REQUIRED, *DIRS], cwd=ROOT)
    files = {}
    for name in sorted(paths.decode().split("\0")[:-1]):
        if name.endswith("/README.md"):
            continue
        src = ROOT / name
        if name not in REQUIRED and (src.suffix not in ASSETS or any(p.startswith(".") for p in Path(name).parts)):
            raise SystemExit(f"Unexpected release asset: {name}")
        if src.resolve() != src or not src.is_file() or name in files:
            raise SystemExit(f"Invalid release input: {name}")
        files[name] = src.read_bytes()
    if not set(REQUIRED).issubset(files):
        raise SystemExit("Missing required release files")

    # The gallery in the GitHub README refers to assets outside the extension.
    files["README.md"] = files.pop("docs/RELEASE_README.md")
    files = dict(sorted(files.items()))

    out = ROOT / "releases" / f"YouTube-CineGlow-v{version}.zip"
    if not sys.argv[1:]:
        out.parent.mkdir(exist_ok=True)
    if sys.argv[1:]:
        data = out.read_bytes()
    else:
        buf = io.BytesIO()
        with ZipFile(buf, "w") as archive:
            for name, content in files.items():
                entry = ZipInfo(name)  # Fixed timestamp, independent of checkout time.
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, content, ZIP_DEFLATED, compresslevel=9)
        data = buf.getvalue()

    if len(data) > 512 * 1024:
        raise SystemExit("ZIP exceeds 512 KiB")
    with ZipFile(io.BytesIO(data)) as archive:
        if archive.namelist() != list(files) or any(archive.read(n) != files[n] for n in files):
            raise SystemExit("ZIP contents differ from the tracked working files")
    if not sys.argv[1:]:
        if not out.exists():
            with out.open("xb") as dest:
                dest.write(data)
        elif out.read_bytes() != data:
            raise SystemExit(f"Refusing to overwrite {out.name}")
    print(out.name, len(files), "files,", len(data), "bytes, SHA-256", hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
