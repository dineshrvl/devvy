"""The website's /releases/latest.json, read from the latest GitHub release (releases_feed.py)."""
import asyncio

import httpx

import releases_feed as feed
from public_guard import PublicGuard

REPO = "dineshrvl/devvy"
UPDATE = {"version": "2.0.24", "tag": "v2.0.24", "released": "2026-12-11", "notes": "New things",
          "url": f"https://github.com/{REPO}/releases/tag/v2.0.24",
          "platforms": {"windows-x64": {"file": "Devvy-Studio_x64-setup.exe", "url": "https://github.com/x", "sha256": "a" * 64, "size": 1}}}


def client(routes):
    def handler(req: httpx.Request):
        for prefix, resp in routes.items():
            if str(req.url).startswith(prefix):
                return resp() if callable(resp) else resp
        return httpx.Response(404)
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def run(coro):
    return asyncio.run(coro)


def test_reads_update_json():
    c = client({f"https://github.com/{REPO}/releases/latest/download/update.json": httpx.Response(200, json=UPDATE)})
    got = run(feed.fetch(c, REPO))
    assert got["version"] == "2.0.24" and got["url"].endswith("/v2.0.24") and got["platforms"]["windows-x64"]["sha256"] == "a" * 64
    assert got["notes"] == "New things" and got["released"] == "2026-12-11"


def test_falls_back_to_the_release_for_old_tags():
    c = client({f"https://api.github.com/repos/{REPO}/releases/latest": httpx.Response(200, json={
        "tag_name": "v2.0.0-build.23", "html_url": f"https://github.com/{REPO}/releases/tag/v2.0.0-build.23", "published_at": "2026-12-06T10:00:00Z"})})
    got = run(feed.fetch(c, REPO))
    assert got == {"version": "2.0.0", "url": f"https://github.com/{REPO}/releases/tag/v2.0.0-build.23", "released": "2026-12-06", "notes": "", "tag": "v2.0.0-build.23"}


def test_refuses_foreign_or_bad_update_json():
    assert feed.from_update_json({**UPDATE, "url": "https://evil.example/x"}, REPO) is None
    assert feed.from_update_json({**UPDATE, "version": "2.0"}, REPO) is None
    assert feed.from_update_json([], REPO) is None
    assert feed.version_of_tag("engine-macos") is None and feed.version_of_tag("v2.1.30") == "2.1.30"


def test_caches_and_keeps_the_last_good_answer():
    feed._cache.update(at=0.0, body=None)
    calls = []

    def ok():
        calls.append(1)
        return httpx.Response(200, json=UPDATE)
    c = client({f"https://github.com/{REPO}/releases/latest/download/update.json": ok})
    t = [1000.0]
    assert run(feed.latest(c, now=lambda: t[0]))["version"] == "2.0.24"
    t[0] += 10
    run(feed.latest(c, now=lambda: t[0]))
    assert len(calls) == 1
    t[0] += feed.TTL + 1
    down = client({})
    assert run(feed.latest(down, now=lambda: t[0]))["version"] == "2.0.24"
    feed._cache.update(at=0.0, body=None)


def test_public_mode_serves_only_this_release_path():
    g = PublicGuard(app=None, allow=[])
    assert g.allowed("/api/releases/latest.json")
    assert not g.allowed("/api/releases/other") and not g.allowed("/api/releases")
