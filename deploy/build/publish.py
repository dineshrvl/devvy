#!/usr/bin/env python3
"""Publish out/ as a GitHub Release marked latest (needs GH_TOKEN with contents: write, and REPO).

    python3 deploy/build/publish.py out             publish
    python3 deploy/build/publish.py out --dry-run   write update.json and engine.json, print the release; upload nothing

Standard library only: the runner may not have the gh CLI. The version is the one the build stamped
into studio/src-tauri/tauri.conf.json (deploy/build/version.py: <major>.<minor>.<build>, the build one
more than the highest released), and the tag is v<version>. The app's version, the installers' and the
tag are therefore the same, and every release is newer than the one before.

Besides the files in out/, the release gets update.json: the version, what's new (the top section of
desktop/WHATSNEW.md, the desktop app's release notes; the open-source VS Code extension has its own,
extension/WHATSNEW.md), the date and each platform's installer with its sha256. The desktop app reads
it (releases/latest/download/update.json) to offer and install the update; the website's
/releases/latest.json serves the same data to apps that read only that (backend/releases_feed.py).
"""
import datetime
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import version as versions  # noqa: E402  (deploy/build/version.py)

ROOT = Path(__file__).resolve().parents[2]

# The installer for each platform the app updates on, by its stable name in out/ (desktop.yml's Collect step).
INSTALLERS = {
    "windows-x64": "Devvy-Studio_x64-setup.exe",
    "macos-arm64": "Devvy-Studio_aarch64.dmg",
    "macos-x64": "Devvy-Studio_x64.dmg",
    "linux-x64": "Devvy-Studio_amd64.deb",
}


WHATS_NEW = ROOT / "desktop" / "WHATSNEW.md"


def whats_new(path: Path = WHATS_NEW) -> str:
    """The newest "## ..." section of WHATSNEW.md, heading without the date, as plain Markdown."""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return ""
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    m = re.search(r"^## (.+?)\n(.*?)(?=^## |\Z)", text, flags=re.M | re.S)
    if not m:
        return ""
    title = re.sub(r"^\S+\s+[—-]\s+", "", m.group(1).strip())  # "2026-12-10.6 — Title" -> "Title"
    return f"{title}\n\n{m.group(2).strip()}".strip()


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def update_manifest(out: Path, repo: str, version: str, tag: str, notes: str, released: str) -> dict:
    """update.json: what the desktop app reads to offer and install this release."""
    base = f"https://github.com/{repo}/releases/download/{tag}"
    platforms = {}
    for platform, name in INSTALLERS.items():
        f = out / name
        if f.is_file():
            platforms[platform] = {"file": name, "url": f"{base}/{name}", "sha256": sha256(f), "size": f.stat().st_size}
    return {"version": version, "tag": tag, "released": released, "notes": notes,
            "url": f"https://github.com/{repo}/releases/tag/{tag}", "platforms": platforms}


def release_notes(files, version: str) -> str:
    lines = []
    if "Devvy-Studio_x64-setup.exe" in files:
        lines.append("- Windows: Devvy-Studio_x64-setup.exe (not signed yet: Windows SmartScreen asks once; More info, then Run anyway)")
    if "Devvy-Studio_amd64.deb" in files:
        lines.append("- Linux: Devvy-Studio_amd64.deb (Debian, Ubuntu and derivatives)")
    dmgs = [n for n in ("Devvy-Studio_aarch64.dmg", "Devvy-Studio_x64.dmg") if n in files]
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
    lines.append("- update.json: what the desktop app reads to update itself (Settings, About, Check for updates).")
    new = whats_new()
    return (f"Devvy Studio {version}.\n\n" + (f"### What's new\n\n{new}\n\n" if new else "") + "### Files\n\n"
            + "\n".join(lines) + "\n\nSHA256SUMS.txt has every file's checksum.")


def main(argv):
    out = Path(argv[1])
    dry = "--dry-run" in argv
    repo = os.environ.get("REPO", "dineshrvl/devvy")
    token = os.environ.get("GH_TOKEN", "")
    if not dry and not token:
        raise SystemExit("GH_TOKEN is needed to publish (or pass --dry-run)")
    api = f"https://api.github.com/repos/{repo}"
    version = json.loads(versions.TAURI.read_text())["version"]
    build = version.rpartition(".")[2]
    if not versions.VERSION.match(version) or build == "0":
        raise SystemExit(f"tauri.conf.json says {version}: stamp the build's version first (deploy/build/version.py stamp)")
    tag = f"v{version}"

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

    if not dry:
        # Another build published meanwhile (the VM's and GitHub's builds number from the same releases):
        # stop rather than publish an older or duplicate version as latest.
        tags = list(versions.release_tags(repo, token))
        highest = max([0, *(versions.build_of(t) for t in tags)])
        if int(build) <= highest:
            raise SystemExit(f"build {build} is not newer than the released build {highest}: run the build again")

    files = {f.name for f in out.iterdir()}
    # engine.json names this release's own files, not releases/latest/download/...: a manifest read
    # just before the next build is published must still match the zip it downloads (its checksum).
    manifest = out / "engine.json"
    if manifest.exists():
        m = json.loads(manifest.read_text())
        for a in m.get("assets", {}).values():
            a["url"] = a["url"].replace("/releases/latest/download/", f"/releases/download/{tag}/")
        manifest.write_text(json.dumps(m, indent=2))
    released = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    update = update_manifest(out, repo, version, tag, whats_new(), released)
    (out / "update.json").write_text(json.dumps(update, indent=2, ensure_ascii=False))
    notes = release_notes(files, version)
    name = f"Devvy Studio {version}"
    if dry:
        print(f"dry run: would publish {tag} ({name}) to {repo} with {len(files) + 1} files")
        print(notes)
        print(json.dumps(update, indent=2, ensure_ascii=False))
        return
    # A draft until every file is uploaded, then published as latest: otherwise "latest" points at a
    # release without its files for the minutes the upload takes (the VS Code extension's engine setup,
    # the website's download links and the apps' update check would fail meanwhile).
    rel = call("POST", f"{api}/releases", {"tag_name": tag, "target_commitish": os.environ.get("GITHUB_SHA", "main"),
                                             "name": name, "body": notes, "draft": True, "prerelease": False})
    upload = rel["upload_url"].split("{")[0]
    # update.json last: an app never reads a release whose installer is not uploaded yet (it is a draft anyway).
    for f in sorted(out.iterdir(), key=lambda p: (p.name == "update.json", p.name)):
        print(f"uploading {f.name} ({f.stat().st_size // 1024 // 1024} MB)", flush=True)
        call("POST", f"{upload}?name={f.name}", f.read_bytes(), "application/octet-stream")
    rel = call("PATCH", f"{api}/releases/{rel['id']}", {"draft": False, "make_latest": "true"})
    print(rel["html_url"])


if __name__ == "__main__":
    main(sys.argv)
