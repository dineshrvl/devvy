#!/usr/bin/env python3
"""The desktop app's version for a build, and writing it into the files the builds read.

    python3 deploy/build/version.py next           print the next version, e.g. 2.0.24 (reads the releases)
    python3 deploy/build/version.py stamp 2.0.24   write it into tauri.conf.json, package.json and Cargo.toml

Every build gets its own version <major>.<minor>.<build>: major and minor come from
studio/src-tauri/tauri.conf.json, build is one more than the highest build released so far, counted
over both tag styles (v2.0.0-build.23 from before, v2.0.24 now). The build number never goes back,
whatever the minor version, so each release is newer than every one before it, and the app, its
installers and the release tag all carry the same version.

`next` needs REPO (owner/name); GH_TOKEN is optional (raises GitHub's rate limit). Standard library only.
"""
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TAURI = ROOT / "studio" / "src-tauri" / "tauri.conf.json"
PACKAGE = ROOT / "studio" / "package.json"
CARGO = ROOT / "studio" / "src-tauri" / "Cargo.toml"
CARGO_LOCK = ROOT / "studio" / "src-tauri" / "Cargo.lock"

_OLD = re.compile(r"^v\d+\.\d+\.\d+-build\.(\d+)$")
_NEW = re.compile(r"^v\d+\.\d+\.(\d+)$")
VERSION = re.compile(r"^\d+\.\d+\.\d+$")


def build_of(tag: str) -> int:
    """The build number a release tag carries, or 0 for other tags (engine-macos, engine-v2.0.0...)."""
    m = _OLD.match(tag) or _NEW.match(tag)
    return int(m.group(1)) if m else 0


def next_build(tags) -> int:
    return max([0, *(build_of(t) for t in tags)]) + 1


def base_version() -> str:
    """major.minor from tauri.conf.json."""
    v = json.loads(TAURI.read_text(encoding="utf-8"))["version"]
    return ".".join(v.split(".")[:2])


def release_tags(repo: str, token: str = ""):
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "devvy-build"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    page = 1
    while True:
        req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases?per_page=100&page={page}", headers=headers)
        with urllib.request.urlopen(req, timeout=60) as r:
            rels = json.loads(r.read() or b"[]")
        for rel in rels:
            yield rel.get("tag_name", "")
        if len(rels) < 100:
            return
        page += 1


def next_version(tags) -> str:
    return f"{base_version()}.{next_build(tags)}"


def stamp(version: str) -> None:
    """Write the version into every file a build takes it from (the app's APP_VERSION comes from package.json)."""
    if not VERSION.match(version):
        raise SystemExit(f"not a version: {version!r} (expected major.minor.build)")
    conf = json.loads(TAURI.read_text(encoding="utf-8"))
    conf["version"] = version
    TAURI.write_text(json.dumps(conf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    pkg = json.loads(PACKAGE.read_text(encoding="utf-8"))
    pkg["version"] = version
    PACKAGE.write_text(json.dumps(pkg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    # package-lock.json keeps its version: npm ci does not compare it, and the npm cache key stays the same.
    # Cargo.toml: the [package] version only (the first `version =` line, before any [dependencies]).
    text = CARGO.read_text(encoding="utf-8")
    head, sep, rest = text.partition("\n[dependencies]")
    head = re.sub(r'(?m)^version = "[^"]*"', f'version = "{version}"', head, count=1)
    CARGO.write_text(head + sep + rest, encoding="utf-8")
    if CARGO_LOCK.exists():
        CARGO_LOCK.write_text(re.sub(r'(\[\[package\]\]\nname = "app"\nversion = )"[^"]*"', rf'\1"{version}"', CARGO_LOCK.read_text(encoding="utf-8"), count=1), encoding="utf-8")
    print(version)


def main(argv):
    if len(argv) >= 2 and argv[1] == "next":
        print(next_version(release_tags(os.environ["REPO"], os.environ.get("GH_TOKEN", ""))))
    elif len(argv) == 3 and argv[1] == "stamp":
        stamp(argv[2])
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
