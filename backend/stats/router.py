"""HTTP routes: /api/hit, /api/hit.gif (counting), /api/usage (opt-in app usage counts) and /api/stats, /api/stats.csv (reading, token only)."""
from __future__ import annotations

import base64
import csv
import hmac
import io
import json
import os
import time
from collections import defaultdict, deque
from datetime import date, timedelta
from typing import Any, Deque, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

import public_guard

from . import collector, track, usage
from .store import get_store, parse_day, today

MAX_BODY = 2048
USAGE_MAX_BODY = 4096
GIF = base64.b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")
NO_STORE = {"Cache-Control": "no-store"}


class _Limiter:
    """Sliding-window counter per client, in memory."""

    def __init__(self, limit: int, window: float, clock=time.monotonic):
        self.limit, self.window, self.clock = limit, window, clock
        self.hits: Dict[str, Deque[float]] = defaultdict(deque)

    def hit(self, who: str) -> bool:
        """True if `who` is still within the limit (and counts this one)."""
        if self.limit <= 0:
            return True
        now = self.clock()
        q = self.hits[who]
        while q and now - q[0] >= self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(now)
        if len(self.hits) > 50_000:
            for k in [k for k, v in self.hits.items() if not v or now - v[-1] >= self.window]:
                del self.hits[k]
        return True


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


hit_limiter = _Limiter(_int_env("DEVVY_STATS_HITS_PER_MIN", 60), 60)
# Usage batches per client per minute: an app sends one a day, so this only stops floods.
usage_limiter = _Limiter(_int_env("DEVVY_STATS_USAGE_PER_MIN", 6), 60)
auth_limiter = _Limiter(10, 900)  # wrong stats tokens per client per 15 minutes


def _client(request: Request) -> str:
    return public_guard.client_ip(request.scope, os.environ.get("DEVVY_TRUST_PROXY") == "1")


def _headers(request: Request) -> Dict[str, str]:
    return {k.lower(): v for k, v in request.headers.items()}


async def _count(request: Request, data: Dict[str, Any]) -> None:
    headers = _headers(request)
    ua = headers.get("user-agent", "")
    if track.opted_out(headers) or track.is_bot(ua):
        return
    ip = _client(request)
    if not hit_limiter.hit(ip):
        return
    hit = track.clean(data, headers)
    if hit is None:
        return
    await run_in_threadpool(get_store().record, hit, ip, ua)


router = APIRouter(on_startup=[collector.start], on_shutdown=[collector.stop])


@router.post("/hit", include_in_schema=False)
async def hit(request: Request):
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY:
            return Response(status_code=413)
    try:
        # sendBeacon posts text/plain (no CORS preflight), so the type is not checked.
        data = json.loads(body.decode("utf-8") or "{}")
    except (ValueError, UnicodeDecodeError):
        return Response(status_code=400)
    if isinstance(data, dict):
        await _count(request, data)
    return Response(status_code=204, headers=NO_STORE)


@router.post("/usage", include_in_schema=False)
async def usage_counts(request: Request):
    """Opt-in anonymous usage counts from the apps (usage.py). 204 stored, 400 refused, 429 too many."""
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > USAGE_MAX_BODY:
            return Response(status_code=413, headers=NO_STORE)
    # Text/plain like /api/hit, so the apps can post without a CORS preflight; the type is not checked.
    try:
        data = json.loads(body.decode("utf-8") or "null")
    except (ValueError, UnicodeDecodeError):
        return Response(status_code=400, headers=NO_STORE)
    if not usage_limiter.hit(_client(request)):
        return Response(status_code=429, headers=NO_STORE)
    batch = usage.clean(data, today())
    if batch is None:
        return Response(status_code=400, headers=NO_STORE)
    await run_in_threadpool(get_store().record_usage, batch)
    return Response(status_code=204, headers=NO_STORE)


@router.get("/hit.gif", include_in_schema=False)
async def hit_gif(request: Request):
    """For pages without JavaScript: <img src=".../api/hit.gif?s=web&p=/download">."""
    q = request.query_params
    data: Dict[str, Any] = {k: q.get(k) for k in ("s", "p", "r", "e", "w") if q.get(k)}
    props = {k: q.get(k) for k in track.PROP_KEYS if q.get(k)}
    if props:
        data["props"] = props
    await _count(request, data)
    return Response(content=GIF, media_type="image/gif", headers=NO_STORE)


# ---- reading ----

def _authorize(request: Request) -> None:
    expected = os.environ.get("DEVVY_STATS_TOKEN", "")
    if len(expected) < 16:
        raise HTTPException(503, "Stats are not set up: DEVVY_STATS_TOKEN (16+ characters) is missing on the server.")
    who = _client(request)
    auth = request.headers.get("authorization", "")
    given = auth[7:].strip() if auth[:7].lower() == "bearer " else ""
    if given and hmac.compare_digest(given.encode(), expected.encode()):
        return
    if not auth_limiter.hit(who):
        raise HTTPException(429, "Too many wrong tokens. Try again later.")
    raise HTTPException(401, "A valid stats token is required.", headers={"WWW-Authenticate": "Bearer"})


def _range(request: Request) -> tuple:
    q = request.query_params
    try:
        end = parse_day(q.get("to"), date.fromisoformat(today()))
        start = parse_day(q.get("from"), end - timedelta(days=29))
    except ValueError:
        raise HTTPException(400, "from and to are dates: YYYY-MM-DD.")
    if start > end:
        start, end = end, start
    if (end - start).days > 731:
        start = end - timedelta(days=731)
    return start, end


def platform_of(asset: str) -> str:
    a = asset.lower()
    if a.endswith((".json", ".txt", ".sig", ".sha256", ".asc", ".blockmap", ".yml")):
        return "manifests"
    if a.endswith(".vsix"):
        return "vscode-vsix"
    if "engine" in a:
        return "engine"
    if a.endswith((".exe", ".msi")) or "windows" in a:
        return "windows"
    if a.endswith((".dmg", ".pkg")) or "mac" in a or "darwin" in a:
        return "macos"
    if a.endswith((".deb", ".rpm", ".appimage")) or "linux" in a:
        return "linux"
    return "other"


def _days(start: date, end: date) -> List[str]:
    return [(start + timedelta(days=i)).isoformat() for i in range((end - start).days + 1)]


def _top(d: Dict[str, float], n: int = 20) -> List[Dict[str, Any]]:
    return [{"key": k, "n": v} for k, v in sorted(d.items(), key=lambda kv: (-kv[1], kv[0]))[:n]]


def build_report(start: date, end: date) -> Dict[str, Any]:
    store = get_store()
    s, e = start.isoformat(), end.isoformat()
    days = _days(start, end)
    idx = {d: i for i, d in enumerate(days)}
    series = {site: {"visitors": [0] * len(days), "pageviews": [0] * len(days)} for site in track.SITES}
    totals = {site: {"visitors": 0, "pageviews": 0} for site in track.SITES}
    pages: Dict[str, int] = defaultdict(int)
    refs: Dict[str, int] = defaultdict(int)
    screens: Dict[str, int] = defaultdict(int)
    countries: Dict[str, int] = defaultdict(int)
    events: Dict[str, int] = defaultdict(int)
    props: Dict[str, Dict[str, Dict[str, int]]] = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    downloads_daily = [0] * len(days)
    tools_daily = [0] * len(days)

    for day, site, dim, key, n in store.counts(s, e):
        if site not in series:
            continue
        if dim in ("visitors", "pageviews"):
            series[site][dim][idx[day]] += n
            totals[site][dim] += n
        elif dim == "page":
            pages[f"{site}:{key}"] += n
        elif dim == "ref":
            refs[key] += n
        elif dim == "screen":
            screens[key] += n
        elif dim == "country":
            countries[key] += n
        elif dim == "event":
            events[f"{site}:{key}"] += n
            if key == "download":
                downloads_daily[idx[day]] += n
            if key == "open-tool":
                tools_daily[idx[day]] += n
        elif dim == "prop" and "|" in key and "=" in key:
            ev, kv = key.split("|", 1)
            pk, pv = kv.split("=", 1)
            props[ev][pk][pv] += n

    # Outside numbers.
    ext_series: Dict[str, Dict[str, List[Optional[float]]]] = defaultdict(dict)
    release_by_day: Dict[str, Dict[str, float]] = defaultdict(dict)
    for day, source, metric, key, value in store.ext(s, e):
        if metric == "release_downloads":
            release_by_day[day][key] = value
            continue
        if key != "":
            continue
        ext_series[source].setdefault(metric, [None] * len(days))[idx[day]] = value

    # Release downloads: GitHub keeps a running total, so a day's downloads are the change since the day before.
    rel_daily: List[Optional[float]] = [None] * len(days)
    prev: Optional[float] = None
    first_day = start - timedelta(days=1)
    _, before = store.ext_latest("github", "release_downloads", first_day.isoformat())
    if before:
        prev = sum(before.values())
    for d in days:
        if d in release_by_day:
            total = sum(release_by_day[d].values())
            if prev is not None:
                rel_daily[idx[d]] = max(0.0, total - prev)
            prev = total
    rel_day, latest_assets = store.ext_latest("github", "release_downloads", e)
    by_platform: Dict[str, float] = defaultdict(float)
    assets: Dict[str, float] = defaultdict(float)
    for key, v in latest_assets.items():
        name = key.split("/", 1)[-1]
        by_platform[platform_of(name)] += v
        assets[name] += v

    ref_day, gh_refs = store.ext_latest("github", "referrers", e)
    _, gh_paths = store.ext_latest("github", "paths", e)

    def latest(source: str, metric: str) -> Optional[float]:
        _, vals = store.ext_latest(source, metric, e)
        return vals.get("")

    gh = {m: latest("github", m) for m in ("stars", "forks", "watchers", "open_issues")}
    for m in ("views", "views_uniques", "clones", "clones_uniques"):
        gh[m + "_total"] = sum(v for v in ext_series["github"].get(m, []) if v)

    last = store.get_meta("collector_last_result")
    return {
        "range": {"from": s, "to": e},
        "days": days,
        "sites": {site: {"series": series[site], "totals": totals[site]} for site in track.SITES},
        "top": {
            "pages": _top(pages, 30), "referrers": _top(refs, 30),
            "screens": _top(screens), "countries": _top(countries, 30), "events": _top(events, 30),
        },
        "props": {ev: {pk: _top(vals, 30) for pk, vals in pks.items()} for ev, pks in props.items()},
        "downloads": {
            "clicks_daily": downloads_daily,
            "clicks_by_platform": _top(props.get("download", {}).get("platform", {}), 20),
            "clicks_by_asset": _top(props.get("download", {}).get("asset", {}), 20),
            "github_daily": rel_daily,
            "github_by_platform": _top(by_platform, 20),
            "github_by_asset": _top(assets, 40),
            "github_as_of": rel_day,
        },
        "tools": {"daily": tools_daily, "top": _top(props.get("open-tool", {}).get("tool", {}), 40),
                  "requested": _top(props.get("request-tool", {}).get("tool", {}), 40)},
        "github": {"latest": gh, "series": ext_series.get("github", {}),
                   "referrers": _top(gh_refs, 20), "paths": _top(gh_paths, 20), "as_of": ref_day},
        "extensions": {"vscode": {"series": ext_series.get("vscode", {}), "installs": latest("vscode", "installs")},
                       "openvsx": {"series": ext_series.get("openvsx", {}), "downloads": latest("openvsx", "downloads")}},
        "usage": usage.report(store.usage(s, e), days),
        "collector": {"last_run": store.get_meta("collector_last_run"),
                      "last_result": json.loads(last) if last else None},
    }


@router.get("/stats", include_in_schema=False)
async def stats(request: Request):
    _authorize(request)
    start, end = _range(request)
    report = await run_in_threadpool(build_report, start, end)
    return JSONResponse(report, headers=NO_STORE)


def _cell(v: str) -> str:
    """Keep spreadsheet apps from reading a value as a formula."""
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


@router.get("/stats.csv", include_in_schema=False)
async def stats_csv(request: Request):
    _authorize(request)
    start, end = _range(request)
    store = get_store()
    s, e = start.isoformat(), end.isoformat()
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["table", "day", "site_or_source", "dimension_or_metric", "key", "value"])
    for row in await run_in_threadpool(store.counts, s, e):
        day, site, dim, key, n = row
        w.writerow(["counts", day, site, dim, _cell(key), n])
    for row in await run_in_threadpool(store.usage, s, e):
        day, product, dim, key, n = row
        w.writerow(["usage", day, product, dim, _cell(key), n])
    for row in await run_in_threadpool(store.ext, s, e):
        day, source, metric, key, value = row
        w.writerow(["ext", day, source, metric, _cell(key), int(value) if float(value).is_integer() else value])
    return Response(out.getvalue(), media_type="text/csv; charset=utf-8", headers={
        **NO_STORE, "Content-Disposition": f'attachment; filename="devvy-stats-{s}-to-{e}.csv"'})
