"""The website's /releases/latest.json: the newest desktop release, read from GitHub.

The desktop app (and any web page) cannot read GitHub release files directly: github.com's download
redirects carry no CORS header. Apps from before the in-app updater read only the website's
/releases/latest.json, so the website must say what was really released last. Caddy passes that path
here (deploy/staging/Caddyfile, which also adds the CORS header); this reads the latest release's
update.json (deploy/build/publish.py writes it), or for a release without one, the release itself,
and keeps the answer for a few minutes.

The answer keeps the shape older apps check (version, url on https, released, notes) and adds what
update.json has (tag, platforms with each installer and its sha256).

Settings: DEVVY_RELEASES_REPO (owner/name, default dineshrvl/devvy).
"""
from __future__ import annotations

import os
import re
import time
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter

PATH = "/api/releases/latest.json"
TTL = 300.0
UA = "devvy-releases-feed"
_VERSION = re.compile(r"^\d+\.\d+\.\d+$")
_OLD_TAG = re.compile(r"^v(\d+\.\d+\.\d+)-build\.\d+$")
_NEW_TAG = re.compile(r"^v(\d+\.\d+\.\d+)$")

router = APIRouter()
_cache: Dict[str, Any] = {"at": 0.0, "body": None}


def _repo() -> str:
    return os.environ.get("DEVVY_RELEASES_REPO", "dineshrvl/devvy").strip()


def version_of_tag(tag: str) -> Optional[str]:
    """v2.0.24 -> 2.0.24; v2.0.0-build.23 (before each build had its own version) -> 2.0.0."""
    m = _NEW_TAG.match(tag) or _OLD_TAG.match(tag)
    return m.group(1) if m else None


def from_update_json(j: Any, repo: str) -> Optional[Dict[str, Any]]:
    """The feed from a release's update.json, or None when it is not one we wrote."""
    if not isinstance(j, dict) or not isinstance(j.get("version"), str) or not _VERSION.match(j["version"]):
        return None
    url = j.get("url")
    if not isinstance(url, str) or not url.startswith(f"https://github.com/{repo}/releases/"):
        return None
    out: Dict[str, Any] = {"version": j["version"], "url": url,
                           "released": j.get("released") if isinstance(j.get("released"), str) else "",
                           "notes": j.get("notes") if isinstance(j.get("notes"), str) else ""}
    if isinstance(j.get("tag"), str):
        out["tag"] = j["tag"]
    if isinstance(j.get("platforms"), dict):
        out["platforms"] = j["platforms"]
    return out


def from_release(rel: Any) -> Optional[Dict[str, Any]]:
    """The feed from GitHub's release record (a release without update.json)."""
    if not isinstance(rel, dict):
        return None
    version = version_of_tag(str(rel.get("tag_name", "")))
    url = rel.get("html_url")
    if not version or not isinstance(url, str) or not url.startswith("https://"):
        return None
    return {"version": version, "url": url, "released": str(rel.get("published_at") or "")[:10], "notes": "", "tag": rel["tag_name"]}


async def fetch(client: httpx.AsyncClient, repo: Optional[str] = None) -> Optional[Dict[str, Any]]:
    repo = repo or _repo()
    try:
        r = await client.get(f"https://github.com/{repo}/releases/latest/download/update.json", follow_redirects=True)
        if r.status_code == 200:
            feed = from_update_json(r.json(), repo)
            if feed:
                return feed
    except (httpx.HTTPError, ValueError):
        pass
    try:
        r = await client.get(f"https://api.github.com/repos/{repo}/releases/latest",
                             headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"})
        if r.status_code == 200:
            return from_release(r.json())
    except (httpx.HTTPError, ValueError):
        pass
    return None


async def latest(client: Optional[httpx.AsyncClient] = None, now=time.monotonic) -> Optional[Dict[str, Any]]:
    """The cached feed, refreshed after TTL; on a failed refresh the last good answer is kept."""
    t = now()
    if _cache["body"] is not None and t - _cache["at"] < TTL:
        return _cache["body"]
    own = client is None
    client = client or httpx.AsyncClient(timeout=15, headers={"User-Agent": UA})
    try:
        feed = await fetch(client)
    finally:
        if own:
            await client.aclose()
    if feed:
        _cache.update(at=t, body=feed)
    elif _cache["body"] is not None:
        _cache["at"] = t - TTL + 60  # try again in a minute
    return feed or _cache["body"]


@router.get("/releases/latest.json")
async def latest_json():
    # No CORS or cache headers here: Caddy adds them for /releases/* (two copies would break browsers).
    # GitHub not reachable and nothing read yet: a version no app is older than, so none is told to update.
    return await latest() or {"version": "0.0.0", "url": f"https://github.com/{_repo()}/releases/latest", "released": "", "notes": ""}
