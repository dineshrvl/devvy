"""Daily collector: numbers we can only get from GitHub and the extension marketplaces.

What it stores (table ext, see store.py), under the day it was collected unless said otherwise:
    github  stars, forks, watchers, open_issues          repository counters
    github  release_downloads   key "<tag>/<asset>"     GitHub's download_count (a running total)
    github  views, views_uniques, clones, clones_uniques per day of GitHub's 14-day traffic window,
                                                        stored under the day they happened (so
                                                        nothing is lost once it leaves the window)
    github  referrers, referrers_uniques  key host      top referrers, last 14 days
    github  paths, paths_uniques          key path      top pages on github.com, last 14 days
    vscode  installs, downloads, updates                VS Code Marketplace (DEVVY_STATS_VSCODE_ID)
    openvsx downloads                                   Open VSX (DEVVY_STATS_OPENVSX_ID)

Settings (environment variables):
    DEVVY_STATS_GITHUB_REPO   owner/name (default dineshrvl/devvy)
    GITHUB_STATS_TOKEN        fine-grained token, this repository only, "Administration: Read-only"
                              (the traffic endpoints need it; Metadata: Read-only comes with it).
                              Without it, stars, forks and release downloads are still collected
                              (public API); views, clones, referrers and paths are skipped.
    DEVVY_STATS_VSCODE_ID     publisher.extension on the VS Code Marketplace (unset: skipped)
    DEVVY_STATS_OPENVSX_ID    namespace.name on Open VSX (unset: skipped)
    DEVVY_STATS_COLLECT       1 to run the daily collector in the server (default: on in public mode)

Run once by hand:  python -m stats.collector   (in the backend container: docker compose exec backend python -m stats.collector)
"""
from __future__ import annotations

import asyncio
import fcntl
import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx

from .store import Store, get_store, today

log = logging.getLogger("devvy.stats")

GITHUB_API = "https://api.github.com"
VSCODE_QUERY = "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery"
OPENVSX_API = "https://open-vsx.org/api"
UA = "devvy-stats-collector"

Row = Tuple[str, str, str, str, float]


def _repo() -> str:
    return os.environ.get("DEVVY_STATS_GITHUB_REPO", "dineshrvl/devvy").strip()


async def collect_github(client: httpx.AsyncClient, day: str, repo: Optional[str] = None,
                         token: Optional[str] = None) -> Tuple[List[Row], List[str]]:
    repo = repo or _repo()
    token = token if token is not None else os.environ.get("GITHUB_STATS_TOKEN", "").strip()
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": UA}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    rows: List[Row] = []
    notes: List[str] = []

    async def get(path: str, **params) -> Any:
        r = await client.get(f"{GITHUB_API}/repos/{repo}{path}", headers=headers, params=params or None)
        r.raise_for_status()
        return r.json()

    info = await get("")
    for metric, field in (("stars", "stargazers_count"), ("forks", "forks_count"),
                          ("watchers", "subscribers_count"), ("open_issues", "open_issues_count")):
        if isinstance(info.get(field), int):
            rows.append((day, "github", metric, "", float(info[field])))

    page = 1
    while page <= 10:
        releases = await get("/releases", per_page=100, page=page)
        for rel in releases:
            tag = rel.get("tag_name") or str(rel.get("id"))
            for asset in rel.get("assets") or []:
                rows.append((day, "github", "release_downloads", f"{tag}/{asset.get('name')}", float(asset.get("download_count") or 0)))
        if len(releases) < 100:
            break
        page += 1

    if not token:
        notes.append("GITHUB_STATS_TOKEN not set: views, clones, referrers and paths skipped")
        return rows, notes
    try:
        for kind in ("views", "clones"):
            data = await get(f"/traffic/{kind}", per="day")
            for item in data.get(kind) or []:
                d = str(item.get("timestamp", ""))[:10]
                if d:
                    rows.append((d, "github", kind, "", float(item.get("count") or 0)))
                    rows.append((d, "github", f"{kind}_uniques", "", float(item.get("uniques") or 0)))
        for item in await get("/traffic/popular/referrers"):
            rows.append((day, "github", "referrers", str(item.get("referrer"))[:120], float(item.get("count") or 0)))
            rows.append((day, "github", "referrers_uniques", str(item.get("referrer"))[:120], float(item.get("uniques") or 0)))
        for item in await get("/traffic/popular/paths"):
            rows.append((day, "github", "paths", str(item.get("path"))[:200], float(item.get("count") or 0)))
            rows.append((day, "github", "paths_uniques", str(item.get("path"))[:200], float(item.get("uniques") or 0)))
    except httpx.HTTPStatusError as e:
        if e.response.status_code in (401, 403, 404):
            notes.append(f"GitHub traffic refused ({e.response.status_code}): the token needs Administration: Read-only on {repo}")
        else:
            raise
    return rows, notes


async def collect_vscode(client: httpx.AsyncClient, day: str, ext_id: Optional[str] = None) -> List[Row]:
    ext_id = ext_id if ext_id is not None else os.environ.get("DEVVY_STATS_VSCODE_ID", "").strip()
    if not ext_id:
        return []
    body = {"filters": [{"criteria": [{"filterType": 7, "value": ext_id}]}], "flags": 0x100 | 0x2}
    r = await client.post(VSCODE_QUERY, json=body, headers={
        "Accept": "application/json;api-version=3.0-preview.1", "Content-Type": "application/json", "User-Agent": UA})
    r.raise_for_status()
    rows: List[Row] = []
    for result in r.json().get("results") or []:
        for ext in result.get("extensions") or []:
            for s in ext.get("statistics") or []:
                name = {"install": "installs", "downloadCount": "downloads", "updateCount": "updates"}.get(s.get("statisticName"))
                if name:
                    rows.append((day, "vscode", name, "", float(s.get("value") or 0)))
    return rows


async def collect_openvsx(client: httpx.AsyncClient, day: str, ext_id: Optional[str] = None) -> List[Row]:
    ext_id = ext_id if ext_id is not None else os.environ.get("DEVVY_STATS_OPENVSX_ID", "").strip()
    if not ext_id or "." not in ext_id:
        return []
    ns, name = ext_id.split(".", 1)
    r = await client.get(f"{OPENVSX_API}/{ns}/{name}", headers={"User-Agent": UA})
    r.raise_for_status()
    count = r.json().get("downloadCount")
    return [(day, "openvsx", "downloads", "", float(count))] if isinstance(count, (int, float)) else []


async def collect_all(store: Optional[Store] = None, client: Optional[httpx.AsyncClient] = None) -> Dict[str, Any]:
    """Run every collector once. Each one that fails is reported; the others still store their numbers."""
    store = store or get_store()
    day = today()
    own = client is None
    client = client or httpx.AsyncClient(timeout=30, follow_redirects=True)
    result: Dict[str, Any] = {"day": day, "stored": 0, "errors": [], "notes": []}
    try:
        for name, job in (("github", lambda: collect_github(client, day)),
                          ("vscode", lambda: collect_vscode(client, day)),
                          ("openvsx", lambda: collect_openvsx(client, day))):
            try:
                out = await job()
                rows, notes = out if isinstance(out, tuple) else (out, [])
                result["stored"] += store.put_ext(rows)
                result["notes"] += notes
            except Exception as e:  # one source down must not stop the others
                log.warning("stats collector %s failed: %s", name, e)
                result["errors"].append(f"{name}: {type(e).__name__}: {e}"[:300])
    finally:
        if own:
            await client.aclose()
    store.set_meta("collector_last_run", datetime.now(timezone.utc).isoformat(timespec="seconds"))
    store.set_meta("collector_last_result", json.dumps(result))
    if not result["errors"]:
        store.set_meta("collector_day", day)
    return result


# ---- the daily loop inside the server ----

_task: Optional[asyncio.Task] = None
_lock_file = None


def should_run() -> bool:
    flag = os.environ.get("DEVVY_STATS_COLLECT")
    if flag is not None:
        return flag == "1"
    return os.environ.get("DEVVY_PUBLIC") == "1"


def _take_lock(store: Store) -> bool:
    """Only one process collects, even with several server workers: whoever holds the file lock."""
    global _lock_file
    f = open(str(store.path) + ".collector.lock", "w")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        return False
    _lock_file = f  # kept open (and locked) for the life of the process
    return True


async def _loop(store: Store, first_delay: float = 60, every: float = 3600):
    await asyncio.sleep(first_delay)
    while True:
        try:
            # Once per UTC day; an hourly check retries a failed day and survives restarts.
            if store.get_meta("collector_day") != today():
                res = await collect_all(store)
                log.info("stats collector: %s", res)
        except Exception as e:
            log.warning("stats collector run failed: %s", e)
        await asyncio.sleep(every)


async def start() -> None:
    global _task
    if _task is not None or not should_run():
        return
    try:
        store = get_store()
        if not _take_lock(store):
            log.info("stats collector: another process runs it")
            return
    except Exception as e:
        log.warning("stats collector not started: %s", e)
        return
    _task = asyncio.get_running_loop().create_task(_loop(store))


async def stop() -> None:
    global _task
    if _task is not None:
        _task.cancel()
        _task = None


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print(json.dumps(asyncio.run(collect_all()), indent=2))
