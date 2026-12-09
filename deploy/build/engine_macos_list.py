"""engine-macos.json: the macOS engine zips in the engine-macos release, with their checksums.

Run by build-mac.sh --upload with the release's zips downloaded into a folder:
    python3 engine_macos_list.py <owner/repo> <tag> <folder>
desktop.sh reads the result and lists those engines in each release's engine.json.
"""
import glob
import hashlib
import json
import os
import sys

repo, tag, folder = sys.argv[1:4]
assets = {}
for f in sorted(glob.glob(os.path.join(folder, "devvy-engine-*-macos-*.zip"))):
    name = os.path.basename(f)
    version, platform = name[len("devvy-engine-"):-len(".zip")].split("-", 1)
    with open(f, "rb") as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()
    assets[platform] = {"url": f"https://github.com/{repo}/releases/download/{tag}/{name}", "version": version,
                        "sha256": digest, "size": os.path.getsize(f)}
with open(os.path.join(folder, "engine-macos.json"), "w") as fh:
    json.dump({"assets": assets}, fh, indent=2)
print(json.dumps(assets, indent=2))
