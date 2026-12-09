"""Zip a built engine folder for the VS Code extension: <dist>/devvy-engine -> <out>/devvy-engine-<version>-<platform>.zip

    python3 deploy/build/zip_engine.py backend/dist out windows-x64

Python's zipfile, not zip(1), so it works the same on every build machine; keeps the executable bit.
Level 6: a third of level 9's time (9 s against 30 s for the Linux engine) for a zip 0.4% larger.
"""
import json
import os
import sys
import zipfile

src, out, platform = sys.argv[1:4]
here = os.path.dirname(os.path.abspath(__file__))
version = json.load(open(os.path.join(here, "..", "..", "studio", "src-tauri", "tauri.conf.json")))["version"]
os.makedirs(out, exist_ok=True)
dst = os.path.join(out, f"devvy-engine-{version}-{platform}.zip")
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for root, _, files in os.walk(os.path.join(src, "devvy-engine")):
        for f in files:
            p = os.path.join(root, f)
            info = zipfile.ZipInfo.from_file(p, os.path.relpath(p, src).replace(os.sep, "/"))
            if platform.startswith(("linux", "macos")) and os.access(p, os.X_OK):
                info.external_attr = (0o755 & 0xFFFF) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            with open(p, "rb") as fh:
                z.writestr(info, fh.read(), compresslevel=6)
print(dst)
