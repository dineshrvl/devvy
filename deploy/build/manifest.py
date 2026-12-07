"""Checksums (SHA256SUMS.txt) and the engine manifest (engine.json) for the files in out/.

    python3 deploy/build/manifest.py out [release-base-url]
"""
import glob
import hashlib
import json
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[1]
base = sys.argv[2] if len(sys.argv) > 2 else "https://github.com/dineshrvl/devvy/releases/latest/download"
version = json.load(open(os.path.join(here, "..", "..", "studio", "src-tauri", "tauri.conf.json")))["version"]
sums, assets = [], {}
for f in sorted(glob.glob(os.path.join(out, "*"))):
    n = os.path.basename(f)
    if n in ("engine.json", "SHA256SUMS.txt") or os.path.isdir(f):
        continue
    h = hashlib.sha256(open(f, "rb").read()).hexdigest()
    sums.append(f"{h}  {n}")
    if n.startswith("devvy-engine-") and n.endswith(".zip"):
        platform = n[:-4].split("-", 3)[3]
        assets[platform] = {"url": f"{base}/{n}", "sha256": h, "size": os.path.getsize(f)}
open(os.path.join(out, "SHA256SUMS.txt"), "w").write("\n".join(sums) + "\n")
json.dump({"version": version, "assets": assets}, open(os.path.join(out, "engine.json"), "w"), indent=2)
print("\n".join(sums))
