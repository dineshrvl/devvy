#!/usr/bin/env python3
"""Publish out/ as a GitHub Release marked latest (needs GH_TOKEN with contents: write, REPO, RUN).

Standard library only: the runner may not have the gh CLI. The tag is v<version>-build.<run>, so
each run is its own release and "latest" always names the newest build.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

out = Path(sys.argv[1])
token, repo, run = os.environ["GH_TOKEN"], os.environ["REPO"], os.environ.get("RUN", "0")
version = json.load(open("studio/src-tauri/tauri.conf.json"))["version"]
tag = f"v{version}-build.{run}"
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


notes = (f"Devvy Studio {version}, build {run}.\n\n"
         "- Windows: Devvy-Studio_x64-setup.exe (not signed yet: Windows SmartScreen asks once; More info, then Run anyway)\n"
         "- Linux: .deb (Debian, Ubuntu and derivatives)\n"
         "- macOS: Devvy-Studio_aarch64.dmg (Apple Silicon) and Devvy-Studio_x64.dmg (Intel); not signed yet: right-click the app, Open (or System Settings, Privacy & Security, Open Anyway)\n"
         "- The engine zips are what the VS Code extension downloads; engine.json lists them.\n\n"
         "SHA256SUMS.txt has every file's checksum.")
rel = call("POST", f"{api}/releases", {"tag_name": tag, "target_commitish": os.environ.get("GITHUB_SHA", "main"),
                                         "name": f"Devvy Studio {version} (build {run})", "body": notes,
                                         "draft": False, "prerelease": False, "make_latest": "true"})
upload = rel["upload_url"].split("{")[0]
for f in sorted(out.iterdir()):
    print(f"uploading {f.name} ({f.stat().st_size // 1024 // 1024} MB)", flush=True)
    call("POST", f"{upload}?name={f.name}", f.read_bytes(), "application/octet-stream")
print(rel["html_url"])
