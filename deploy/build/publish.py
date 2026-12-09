#!/usr/bin/env python3
"""Publish out/ as a GitHub Release marked latest (needs GH_TOKEN with contents: write, and REPO).

Standard library only: the runner may not have the gh CLI. The tag is v<version>-build.<n>, where n
is one more than the highest build number already released, so builds from any workflow (GitHub's
machines or the VM, each with its own run count) never clash and "latest" is always the newest.

"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

out = Path(sys.argv[1])
token, repo = os.environ["GH_TOKEN"], os.environ["REPO"]
version = json.load(open("studio/src-tauri/tauri.conf.json"))["version"]
api = f"https://api.github.com/repos/{repo}"


def call(method, url, data=None, ctype="application/json"):
    body = json.dumps(data).encode() if isinstance(data, dict) else data
    req = urllib.request.Request(url, data=body, method=method, headers={
        "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "Content-Type": ctype})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=1800) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            # Say why GitHub refused (permissions, rate limit, billing, rules), then retry the passing kinds.
            print(f"GitHub {method} {url.split('?')[0]} -> {e.code}: {e.read()[:600].decode('utf-8', 'replace')}", file=sys.stderr, flush=True)
            if e.code not in (403, 429, 500, 502, 503) or attempt == 3:
                raise
            time.sleep(60 * (attempt + 1))


def next_build():
    """One more than the highest -build.<n> among the releases."""
    best, page = 0, 1
    while True:
        rels = call("GET", f"{api}/releases?per_page=100&page={page}")
        for r in rels:
            tail = r.get("tag_name", "").rpartition("-build.")[2]
            if tail.isdigit():
                best = max(best, int(tail))
        if len(rels) < 100:
            return best + 1
        page += 1


run = next_build()
tag = f"v{version}-build.{run}"
files = {f.name for f in out.iterdir()}
lines = []
if "Devvy-Studio_x64-setup.exe" in files:
    lines.append("- Windows: Devvy-Studio_x64-setup.exe (not signed yet: Windows SmartScreen asks once; More info, then Run anyway)")
if "Devvy-Studio_amd64.deb" in files:
    lines.append("- Linux: Devvy-Studio_amd64.deb (Debian, Ubuntu and derivatives)")
dmgs = [n for n, label in (("Devvy-Studio_aarch64.dmg", "Apple Silicon"), ("Devvy-Studio_x64.dmg", "Intel")) if n in files]
if dmgs:
    lines.append("- macOS: " + " and ".join(f"{n} ({'Apple Silicon' if 'aarch64' in n else 'Intel'})" for n in dmgs)
                 + "; not signed yet: right-click the app, Open (or System Settings, Privacy & Security, Open Anyway)")
if any(n.startswith("devvy-engine-") for n in files):
    lines.append("- The engine zips are what the VS Code extension downloads; engine.json lists them.")
if "devvy.vsix" in files:
    lines.append("- devvy.vsix: the VS Code extension")
if "devvy.mcpb" in files:
    lines.append("- devvy.mcpb: Devvy for Claude Desktop (open it to install; downloads the engine if Devvy is not installed)")
if "devvy-skills.zip" in files:
    lines.append("- devvy-skills.zip: Devvy's skills for claude.ai (unzip, then upload each skill in Customize, Skills)")
notes = f"Devvy Studio {version}, build {run}.\n\n" + "\n".join(lines) + "\n\nSHA256SUMS.txt has every file's checksum."
# engine.json names this release's own files, not releases/latest/download/...: a manifest read
# just before the next build is published must still match the zip it downloads (its checksum).
manifest = out / "engine.json"
if manifest.exists():
    m = json.loads(manifest.read_text())
    for a in m.get("assets", {}).values():
        a["url"] = a["url"].replace("/releases/latest/download/", f"/releases/download/{tag}/")
    manifest.write_text(json.dumps(m, indent=2))
# A draft until every file is uploaded, then published as latest: otherwise "latest" points at a
# release without its files for the minutes the upload takes (the VS Code extension's engine setup
# and the website's download links would fail meanwhile).
rel = call("POST", f"{api}/releases", {"tag_name": tag, "target_commitish": os.environ.get("GITHUB_SHA", "main"),
                                         "name": f"Devvy Studio {version} (build {run})", "body": notes,
                                         "draft": True, "prerelease": False})
upload = rel["upload_url"].split("{")[0]
for f in sorted(out.iterdir()):
    print(f"uploading {f.name} ({f.stat().st_size // 1024 // 1024} MB)", flush=True)
    call("POST", f"{upload}?name={f.name}", f.read_bytes(), "application/octet-stream")
rel = call("PATCH", f"{api}/releases/{rel['id']}", {"draft": False, "make_latest": "true"})
print(rel["html_url"])
