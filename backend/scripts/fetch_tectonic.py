#!/usr/bin/env python3
"""Download the official Tectonic release binary for this machine into backend/bin/.

Tectonic (MIT licence) is the TeX engine behind the LaTeX editor's "Full TeX compile".
It is shipped next to the backend so users never install TeX themselves. Run this once
per platform when packaging:  python scripts/fetch_tectonic.py
"""
import io
import platform
import stat
import sys
import tarfile
import urllib.request
import zipfile
from pathlib import Path

VERSION = "0.17.0"
BASE = f"https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40{VERSION}"
TARGETS = {
    ("Darwin", "arm64"): "aarch64-apple-darwin.tar.gz",
    ("Darwin", "x86_64"): "x86_64-apple-darwin.tar.gz",
    ("Linux", "x86_64"): "x86_64-unknown-linux-musl.tar.gz",
    ("Linux", "aarch64"): "aarch64-unknown-linux-musl.tar.gz",
    ("Windows", "AMD64"): "x86_64-pc-windows-msvc.zip",
}


def main() -> int:
    key = (platform.system(), platform.machine())
    suffix = TARGETS.get(key)
    if not suffix:
        print(f"No Tectonic build for {key}.", file=sys.stderr)
        return 1
    url = f"{BASE}/tectonic-{VERSION}-{suffix}"
    dest = Path(__file__).resolve().parent.parent / "bin"
    dest.mkdir(exist_ok=True)
    print(f"Downloading {url}")
    data = urllib.request.urlopen(url, timeout=120).read()
    name = "tectonic.exe" if suffix.endswith(".zip") else "tectonic"
    if suffix.endswith(".zip"):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            (dest / name).write_bytes(z.read(name))
    else:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as t:
            member = next(m for m in t.getmembers() if m.name.split("/")[-1] == name and m.isfile())
            (dest / name).write_bytes(t.extractfile(member).read())
    out = dest / name
    out.chmod(out.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    print(f"Installed {out} ({out.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
