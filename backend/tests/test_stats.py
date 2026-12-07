"""Usage stats: counting, uniques, privacy drops, stats token, GitHub collector, public guard rules."""
import asyncio
import json

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from public_guard import PublicGuard
import importlib

from stats import collector, track

stats_router_mod = importlib.import_module("stats.router")  # the module (stats.router the name is the APIRouter)
stats_router = stats_router_mod.router
from stats.store import Store, set_store

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
UA2 = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15"
TOKEN = "s3cret-stats-token-for-tests"


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_STATS_TOKEN", TOKEN)
    monkeypatch.setenv("DEVVY_TRUST_PROXY", "1")
    s = Store(tmp_path / "stats.db")
    set_store(s)
    stats_router_mod.hit_limiter.hits.clear()
    stats_router_mod.auth_limiter.hits.clear()
    yield s
    set_store(None)
    s.close()


def make_app(guard=True):
    app = FastAPI()
    app.include_router(stats_router, prefix="/api")

    @app.post("/api/execute-script")
    async def danger():
        return {"ran": True}
    if guard:
        app.add_middleware(PublicGuard, allow=["pdf"], max_upload_mb=1, uploads_per_hour=2, trust_proxy=True)
    return app


def client(guard=True):
    return TestClient(make_app(guard))


def post(c, body, ua=UA, ip="203.0.113.5", **headers):
    return c.post("/api/hit", content=json.dumps(body), headers={"user-agent": ua, "x-forwarded-for": ip,
                                                              "content-type": "text/plain", **headers})


def counts(store, dim=None):
    out = {}
    for day, site, d, key, n in store.counts("2000-01-01", "2999-01-01"):
        if dim is None or d == dim:
            out[(site, d, key)] = out.get((site, d, key), 0) + n
    return out


def test_pageviews_and_uniques(store):
    c = client()
    for _ in range(3):
        assert post(c, {"site": "web", "path": "/download?x=1#y", "referrer": "https://news.ycombinator.com/item?id=1"}).status_code == 204
    post(c, {"site": "web", "path": "/", "screen": "mobile"}, ua=UA2)  # another browser: another visitor
    post(c, {"site": "web", "path": "/"}, ip="198.51.100.7")           # another address: another visitor
    post(c, {"site": "app", "path": "/"})                               # same visitor, other site
    got = counts(store)
    assert got[("web", "pageviews", "")] == 5
    assert got[("web", "visitors", "")] == 3
    assert got[("app", "visitors", "")] == 1
    assert got[("web", "page", "/download")] == 3
    assert got[("web", "ref", "news.ycombinator.com")] == 3
    assert got[("web", "screen", "mobile")] == 1
    # Nothing identifying is stored: no address, no browser string, hashes only for today.
    dump = "\n".join(store.db.iterdump())
    assert "203.0.113.5" not in dump and "Chrome/131" not in dump and "item?id" not in dump


def test_salt_rotates_and_old_hashes_go(store):
    store.record({"site": "web", "path": "/"}, "1.1.1.1", UA, day="2026-01-01")
    store.record({"site": "web", "path": "/"}, "1.1.1.1", UA, day="2026-01-02")
    assert store.db.execute("SELECT COUNT(*) FROM visitors WHERE day='2026-01-01'").fetchone()[0] == 0
    assert store.db.execute("SELECT COUNT(*) FROM salts").fetchone()[0] == 1
    assert counts(store, "visitors") == {("web", "visitors", ""): 2}  # one per day; the daily totals stay


def test_bots_dnt_and_gpc_dropped(store):
    c = client()
    for ua in ["Googlebot/2.1 (+http://www.google.com/bot.html)", "curl/8.5.0", "",
               "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36",
               "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"]:
        assert post(c, {"site": "web", "path": "/"}, ua=ua).status_code == 204
    post(c, {"site": "web", "path": "/"}, dnt="1")
    post(c, {"site": "web", "path": "/"}, **{"sec-gpc": "1"})
    assert counts(store) == {}
    assert track.is_bot(UA) is False


def test_bad_hits_dropped(store):
    c = client()
    post(c, {"site": "evil", "path": "/"})
    post(c, {"site": "web", "path": "https://x.com/"})
    post(c, {"site": "web", "path": "/", "event": "DROP TABLE"})
    assert c.post("/api/hit", content=b"not json", headers={"user-agent": UA}).status_code == 400
    assert counts(store) == {}


def test_events_and_prop_whitelist(store):
    c = client()
    post(c, {"site": "web", "path": "/", "event": "download",
             "props": {"platform": "windows", "asset": "Devvy-Studio_x64-setup.exe", "email": "a@b.c", "tool": "x" * 200}})
    post(c, {"site": "app", "path": "/", "event": "open-tool", "props": {"tool": "json-formatter"}})
    got = counts(store)
    assert got[("web", "event", "download")] == 1
    assert got[("web", "prop", "download|platform=windows")] == 1
    assert got[("web", "prop", "download|asset=Devvy-Studio_x64-setup.exe")] == 1
    assert not any("email" in k[2] or "xxxx" in k[2] for k in got)
    assert ("web", "pageviews", "") not in got  # events are not page views
    assert got[("app", "prop", "open-tool|tool=json-formatter")] == 1


def test_own_hosts_not_referrers(store):
    assert track.clean_ref("https://app.thedevvy.com/x") is None
    assert track.clean_ref("https://www.reddit.com/r/x") == "reddit.com"
    assert track.clean_ref("newsletter") == "newsletter"
    assert track.clean_ref("javascript:alert(1)") is None


def test_key_cap(store, monkeypatch):
    monkeypatch.setitem(__import__("stats.store", fromlist=["KEY_CAP"]).KEY_CAP, "page", 3)
    for i in range(6):
        store.record({"site": "web", "path": f"/p{i}"}, f"10.0.0.{i}", UA)
    pages = counts(store, "page")
    assert len(pages) == 4 and pages[("web", "page", "(other)")] == 3


def test_gif_fallback(store):
    c = client()
    r = c.get("/api/hit.gif?s=web&p=/pricing&r=github.com", headers={"user-agent": UA})
    assert r.status_code == 200 and r.headers["content-type"] == "image/gif" and r.content.startswith(b"GIF89a")
    assert counts(store)[("web", "page", "/pricing")] == 1


def test_hit_rate_limit(store, monkeypatch):
    monkeypatch.setattr(stats_router_mod, "hit_limiter", stats_router_mod._Limiter(2, 60))
    c = client()
    for _ in range(5):
        assert post(c, {"site": "web", "path": "/"}).status_code == 204
    assert counts(store)[("web", "pageviews", "")] == 2


def test_stats_needs_token(store):
    c = client()
    post(c, {"site": "web", "path": "/"})
    assert c.get("/api/stats").status_code == 401
    assert c.get("/api/stats", headers={"authorization": "Bearer wrong"}).status_code == 401
    assert c.get("/api/stats.csv", headers={"authorization": "Basic " + TOKEN}).status_code == 401
    r = c.get("/api/stats", headers={"authorization": f"Bearer {TOKEN}"})
    assert r.status_code == 200
    data = r.json()
    assert data["sites"]["web"]["totals"] == {"visitors": 1, "pageviews": 1}
    r = c.get("/api/stats.csv", headers={"authorization": f"Bearer {TOKEN}"})
    assert r.status_code == 200 and "counts" in r.text and "text/csv" in r.headers["content-type"]


def test_stats_wrong_tokens_limited(store):
    c = client()
    codes = [c.get("/api/stats", headers={"authorization": "Bearer nope"}).status_code for _ in range(12)]
    assert codes[:10] == [401] * 10 and codes[-1] == 429


def test_stats_off_without_token(store, monkeypatch):
    monkeypatch.delenv("DEVVY_STATS_TOKEN")
    assert client().get("/api/stats", headers={"authorization": "Bearer "}).status_code == 503


# ---- public guard ----

def test_guard_allows_only_stats_paths(store):
    c = client()
    assert post(c, {"site": "web", "path": "/"}).status_code == 204
    assert c.get("/api/hit.gif").status_code == 200
    assert c.get("/api/stats").status_code == 401
    for path in ["/api/hits", "/api/hit/x", "/api/hit.gif/x", "/api/stats/raw", "/api/stats.json",
                 "/api/statsx", "/api/stats.csv/../x", "/api/execute-script"]:
        assert c.get(path).status_code == 404, path
        assert c.post(path, content=b"{}").status_code == 404, path


def test_guard_stats_body_limit_and_upload_allowance(store):
    c = client()
    r = c.post("/api/hit", content=b"x" * 5000, headers={"user-agent": UA})
    assert r.status_code == 413
    # Hits do not use up the upload allowance (2 per hour here).
    for _ in range(5):
        assert post(c, {"site": "web", "path": "/"}).status_code == 204


# ---- collector ----

def github_mock(traffic_status=200):
    def handler(req: httpx.Request):
        p = req.url.path
        if p == "/repos/dineshrvl/devvy":
            return httpx.Response(200, json={"stargazers_count": 42, "forks_count": 7, "subscribers_count": 3, "open_issues_count": 5})
        if p == "/repos/dineshrvl/devvy/releases":
            return httpx.Response(200, json=[{"tag_name": "v2.0.0", "assets": [
                {"name": "Devvy-Studio_x64-setup.exe", "download_count": 100},
                {"name": "Devvy-Studio_amd64.deb", "download_count": 20},
                {"name": "devvy.vsix", "download_count": 9}]}])
        if "/traffic/" in p:
            assert req.headers["authorization"] == "Bearer ghtok"
            if traffic_status != 200:
                return httpx.Response(traffic_status, json={"message": "Resource not accessible"})
            if p.endswith("/views"):
                return httpx.Response(200, json={"views": [{"timestamp": "2026-12-01T00:00:00Z", "count": 30, "uniques": 10},
                                                           {"timestamp": "2026-12-02T00:00:00Z", "count": 40, "uniques": 12}]})
            if p.endswith("/clones"):
                return httpx.Response(200, json={"clones": [{"timestamp": "2026-12-02T00:00:00Z", "count": 4, "uniques": 2}]})
            if p.endswith("/referrers"):
                return httpx.Response(200, json=[{"referrer": "news.ycombinator.com", "count": 50, "uniques": 30}])
            if p.endswith("/paths"):
                return httpx.Response(200, json=[{"path": "/dineshrvl/devvy", "title": "devvy", "count": 70, "uniques": 20}])
        if req.url.host == "open-vsx.org":
            return httpx.Response(200, json={"downloadCount": 321})
        if req.url.host == "marketplace.visualstudio.com":
            return httpx.Response(200, json={"results": [{"extensions": [{"statistics": [
                {"statisticName": "install", "value": 1234}, {"statisticName": "averagerating", "value": 5}]}]}]})
        return httpx.Response(404)
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def ext_rows(store):
    return {(d, src, m, k): v for d, src, m, k, v in store.ext("2000-01-01", "2999-01-01")}


def test_collector_github(store, monkeypatch):
    monkeypatch.setenv("GITHUB_STATS_TOKEN", "ghtok")
    monkeypatch.setenv("DEVVY_STATS_OPENVSX_ID", "devvy.devvy")
    monkeypatch.setenv("DEVVY_STATS_VSCODE_ID", "devvy.devvy")
    res = asyncio.run(collector.collect_all(store, github_mock()))
    assert res["errors"] == []
    rows = ext_rows(store)
    day = res["day"]
    assert rows[(day, "github", "stars", "")] == 42 and rows[(day, "github", "forks", "")] == 7
    assert rows[(day, "github", "release_downloads", "v2.0.0/Devvy-Studio_x64-setup.exe")] == 100
    assert rows[("2026-12-01", "github", "views", "")] == 30  # stored under the day it happened
    assert rows[("2026-12-02", "github", "clones_uniques", "")] == 2
    assert rows[(day, "github", "referrers", "news.ycombinator.com")] == 50
    assert rows[(day, "openvsx", "downloads", "")] == 321
    assert rows[(day, "vscode", "installs", "")] == 1234
    assert store.get_meta("collector_day") == day

    # And the dashboard report reads them.
    report = stats_router_mod.build_report(*_range_all())
    plat = {r["key"]: r["n"] for r in report["downloads"]["github_by_platform"]}
    assert plat["windows"] == 100 and plat["linux"] == 20 and plat["vscode-vsix"] == 9
    assert report["github"]["latest"]["stars"] == 42
    assert report["extensions"]["openvsx"]["downloads"] == 321


def _range_all():
    from datetime import date
    return date(2026, 11, 1), date(2027, 12, 31)


def test_collector_without_token_or_extensions(store, monkeypatch):
    for k in ("GITHUB_STATS_TOKEN", "DEVVY_STATS_OPENVSX_ID", "DEVVY_STATS_VSCODE_ID"):
        monkeypatch.delenv(k, raising=False)
    res = asyncio.run(collector.collect_all(store, github_mock()))
    assert res["errors"] == [] and any("GITHUB_STATS_TOKEN" in n for n in res["notes"])
    metrics = {m for _, src, m, _ in ext_rows(store)}
    assert "stars" in metrics and "views" not in metrics
    assert not any(src != "github" for _, src, _, _ in ext_rows(store))


def test_collector_traffic_refused_explains(store, monkeypatch):
    monkeypatch.setenv("GITHUB_STATS_TOKEN", "ghtok")
    res = asyncio.run(collector.collect_all(store, github_mock(traffic_status=403)))
    assert res["errors"] == [] and any("Administration" in n for n in res["notes"])
    assert ext_rows(store)  # stars and downloads still stored


def test_collector_runs_in_public_mode_only(monkeypatch):
    monkeypatch.delenv("DEVVY_STATS_COLLECT", raising=False)
    monkeypatch.setenv("DEVVY_PUBLIC", "0")
    assert collector.should_run() is False
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert collector.should_run() is True
    monkeypatch.setenv("DEVVY_STATS_COLLECT", "0")
    assert collector.should_run() is False


def test_collector_single_runner(store):
    other = Store(store.path)
    try:
        assert collector._take_lock(store) is True
        f = collector._lock_file
        collector._lock_file = None
        # A second process cannot take it while the first holds it.
        import fcntl
        g = open(str(store.path) + ".collector.lock", "w")
        with pytest.raises(OSError):
            fcntl.flock(g, fcntl.LOCK_EX | fcntl.LOCK_NB)
        g.close()
        f.close()
    finally:
        other.close()


def test_platform_names():
    p = stats_router_mod.platform_of
    assert p("Devvy-Studio_x64-setup.exe") == "windows"
    assert p("Devvy-Studio_aarch64.dmg") == "macos"
    assert p("Devvy-Studio_amd64.deb") == "linux"
    assert p("devvy.vsix") == "vscode-vsix"
    assert p("engine.json") == "manifests"
    assert p("devvy-engine-linux-x64.zip") == "engine"
