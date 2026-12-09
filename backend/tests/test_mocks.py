"""Mock APIs: shared matching and templates (mockapi/core.py), local mocks served by the engine
(studio/mock_routes.py) and shareable mocks on the licence server (licensing/mocks.py)."""
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mockapi import core

USERS = [
    {"method": "GET", "path": "/users", "body": '[{"id": 1}]'},
    {"method": "GET", "path": "/users/me", "body": '{"me": true}'},
    {"method": "GET", "path": "/users/:id", "body": '{"id": "{{params.id}}", "q": "{{query.x}}"}'},
    {"method": "POST", "path": "/users", "status": 201, "body": '{"name": "{{body.name}}", "tag": "{{body.tags.1}}"}'},
    {"method": "ANY", "path": "/files/*", "content_type": "text", "body": "rest={{params.*}} via {{method}}"},
    {"method": "DELETE", "path": "/users/:id", "status": 204},
]


# ---- core ----

def _eps(raw):
    return [core.Endpoint.model_validate(e) for e in raw]


def test_matching_prefers_literals_then_params_then_wildcards():
    eps = _eps(USERS)
    ep, params, _ = core.find(eps, "GET", "/users/me")
    assert ep.path == "/users/me" and params == {}
    ep, params, _ = core.find(eps, "GET", "users/42/")
    assert ep.path == "/users/:id" and params == {"id": "42"}
    ep, params, _ = core.find(eps, "PATCH", "/files/a/b.txt")
    assert ep.method == "ANY" and params == {"*": "a/b.txt"}
    ep, _, allowed = core.find(eps, "PUT", "/users/42")
    assert ep is None and set(allowed) == {"GET", "DELETE"}
    assert core.find(eps, "GET", "/nothing")[0] is None
    assert core.find(eps, "HEAD", "/users")[0].method == "GET"
    assert core.find(eps, "GET", "/a" * 1500)[0] is None


@pytest.mark.parametrize("bad", ["users", "/a/../b", "/a/./b", "/*/x", "/:1x", "/:id/:id", "/a b", "/<script>", "/" + "/x" * 30])
def test_bad_paths_are_refused(bad):
    with pytest.raises(ValueError):
        core.Endpoint(path=bad)


@pytest.mark.parametrize("field,value", [
    ("method", "TRACE"), ("status", 99), ("status", 600), ("content_type", "html"),
    ("headers", {"Content-Type": "text/html"}), ("headers", {"Access-Control-Allow-Origin": "x"}),
    ("headers", {"X-A": "a\r\nSet-Cookie: x"}), ("headers", {"bad name": "x"}),
])
def test_bad_endpoints_are_refused(field, value):
    with pytest.raises(ValueError):
        core.Endpoint(**{field: value})


def test_hosted_limits_are_tighter():
    big = core.MockDef(endpoints=[core.Endpoint(body="x" * (65 * 1024))])
    core.check_limits(big, core.LOCAL)
    with pytest.raises(ValueError, match="64 KB"):
        core.check_limits(big, core.HOSTED)
    with pytest.raises(ValueError, match="20 endpoints"):
        core.check_limits(core.MockDef(endpoints=[core.Endpoint(path=f"/p{i}") for i in range(21)]), core.HOSTED)
    with pytest.raises(ValueError, match="not allowed"):
        core.check_limits(core.MockDef(endpoints=[core.Endpoint(headers={"Location": "https://evil.example"})]), core.HOSTED)
    core.check_limits(core.MockDef(endpoints=[core.Endpoint(status=302, headers={"Location": "/x"})]), core.LOCAL)


def test_templates_escape_json():
    ctx = {"params": {"id": 'a"b'}, "query": {}, "headers": {"x-user": "ann"}, "body_json": {"n": [1, {"k": True}]}}
    assert core.render('{"id": "{{params.id}}"}', ctx, json_escape=True) == '{"id": "a\\"b"}'
    assert core.render("{{headers.X-User}} {{body.n.1.k}} {{nope}} {{query.none}}", ctx) == "ann true  "
    assert core.render("{{body.n}}", ctx) == "[1, {\"k\": true}]"
    assert len(core.render("{{uuid}}", ctx)) == 36


# ---- local mocks ----

@pytest.fixture
def local(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    from studio import mock_routes
    mock_routes._cache.clear()
    app = FastAPI()
    app.include_router(mock_routes.router, prefix="/api/studio")
    return TestClient(app)


def test_local_mock_round_trip(local, tmp_path):
    r = local.post("/api/studio/mock/_manage/mocks", json={"name": "Users", "endpoints": USERS})
    assert r.status_code == 200, r.text
    m = r.json()
    assert len(m["id"]) == 20 and m["path"] == f"/api/studio/mock/{m['id']}" and m["expires_at"] is None
    base = m["path"]
    r = local.get(f"{base}/users/7?x=hi")
    assert r.json() == {"id": "7", "q": "hi"}
    assert r.headers["content-type"].startswith("application/json")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["content-security-policy"].startswith("sandbox")
    r = local.post(f"{base}/users", json={"name": "Ann \"A\"", "tags": ["a", "b"]})
    assert r.status_code == 201 and r.json() == {"name": 'Ann "A"', "tag": "b"}
    assert local.delete(f"{base}/users/7").status_code == 204
    assert local.get(f"{base}/files/x/y").text == "rest=x/y via GET"
    assert local.get(f"{base}/missing").status_code == 404
    assert local.put(f"{base}/users/7").status_code == 405
    # Kept on disk, readable only by the user.
    f = tmp_path / "mocks" / "mocks.json"
    assert m["id"] in f.read_text()
    from studio import mock_routes
    mock_routes._cache.clear()
    assert local.get("/api/studio/mock/_manage/mocks").json()["mocks"][0]["name"] == "Users"
    # Turned off, expired, deleted.
    body = {"name": "Users", "endpoints": USERS, "enabled": False}
    assert local.put(f"/api/studio/mock/_manage/mocks/{m['id']}", json=body).status_code == 200
    assert local.get(f"{base}/users").status_code == 503
    body = {"name": "Users", "endpoints": USERS, "expires_at": "2001-01-01T00:00:00Z"}
    assert local.put(f"/api/studio/mock/_manage/mocks/{m['id']}", json=body).json()["expired"] is True
    assert local.get(f"{base}/users").status_code == 410
    assert local.delete(f"/api/studio/mock/_manage/mocks/{m['id']}").json() == {"ok": True}
    assert local.get(f"{base}/users").status_code == 404
    assert local.get("/api/studio/mock/not-an-id/users").status_code == 404


def test_local_delete_stops_the_mock_everywhere(local, tmp_path):
    """#16: a deleted mock is gone from the list, stops answering and does not come back."""
    import json as _json
    import os as _os
    from studio import mock_routes
    a = local.post("/api/studio/mock/_manage/mocks", json={"name": "A", "endpoints": USERS}).json()
    b = local.post("/api/studio/mock/_manage/mocks", json={"name": "B", "endpoints": USERS}).json()
    assert local.get(f"{a['path']}/users").status_code == 200
    assert local.delete(f"/api/studio/mock/_manage/mocks/{a['id']}").json() == {"ok": True}
    assert [m["id"] for m in local.get("/api/studio/mock/_manage/mocks").json()["mocks"]] == [b["id"]]
    assert local.get(f"{a['path']}/users").status_code == 404
    assert local.delete(f"/api/studio/mock/_manage/mocks/{a['id']}").status_code == 404
    # A restarted engine reads the file: still gone.
    mock_routes._cache.clear()
    assert [m["id"] for m in local.get("/api/studio/mock/_manage/mocks").json()["mocks"]] == [b["id"]]
    # Another engine on this computer (the desktop app and VS Code share the data folder) deletes B:
    # this one stops serving it too, and does not write it back when it saves.
    f = tmp_path / "mocks" / "mocks.json"
    data = _json.loads(f.read_text())
    data["mocks"] = []
    f.write_text(_json.dumps(data))
    st = f.stat()
    _os.utime(f, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))
    assert local.get(f"{b['path']}/users").status_code == 404
    c = local.post("/api/studio/mock/_manage/mocks", json={"name": "C", "endpoints": USERS}).json()
    assert [m["id"] for m in _json.loads(f.read_text())["mocks"]] == [c["id"]]


def test_local_headers_templates_head_and_delay(local):
    eps = [{"path": "/h", "headers": {"X-Echo": "{{query.q}}", "X-Fixed": "1"}, "body": '{"a": 1}', "delay_ms": 50}]
    m = local.post("/api/studio/mock/_manage/mocks", json={"name": "H", "endpoints": eps}).json()
    t0 = time.monotonic()
    r = local.get(f"{m['path']}/h", params={"q": "naïve ☃\r\nX-Evil: 1"})
    assert time.monotonic() - t0 >= 0.05
    assert r.status_code == 200 and r.headers["x-fixed"] == "1" and "x-evil" not in r.headers
    assert r.headers["x-echo"].startswith("na")
    r = local.head(f"{m['path']}/h")
    assert r.status_code == 200 and r.content == b"" and r.headers["content-length"] == "8"


def test_local_mocks_refused_in_public_mode(local, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert local.get("/api/studio/mock/_manage/mocks").status_code == 404
    from public_guard import PublicGuard
    g = PublicGuard(None, allow=["media", "mock"])
    assert not g.allowed("/api/studio/mock/_manage/mocks") and not g.allowed("/api/studio/mock/0123456789abcdef0123/x")


def test_engine_guard_lets_only_mock_calls_in_without_the_key():
    import engine_guard
    assert engine_guard._is_mock("/api/studio/mock/0123456789abcdef0123/users/1")
    assert engine_guard._is_mock("/api/studio/mock/0123456789abcdef0123")
    assert not engine_guard._is_mock("/api/studio/mock/_manage/mocks")
    assert not engine_guard._is_mock("/api/studio/mock/0123456789ABCDEF0123/x")
    assert not engine_guard._is_mock("/api/studio/exec/python")

    seen = []

    async def inner(scope, receive, send):
        seen.append(scope["path"])
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b""})
    app = engine_guard.EngineGuard(inner, key="k" * 32, remote_mode=False)
    c = TestClient(app, base_url="http://127.0.0.1:9")
    assert c.get("/api/studio/mock/0123456789abcdef0123/x").status_code == 200
    assert c.get("/api/studio/mock/_manage/mocks").status_code == 401
    assert TestClient(app, base_url="http://evil.example").get("/api/studio/mock/0123456789abcdef0123/x").status_code == 421


# ---- shareable mocks (licence server) ----

@pytest.fixture
def hosted(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    monkeypatch.setenv("DEVVY_MOCK_PUBLIC_URL", "https://api.thedevvy.com")
    from licensing import mocks
    mocks._hits.clear()
    mocks._last_sweep = 0.0
    from licensing.app import app
    return TestClient(app), mocks


def _auth(token):
    return {"Authorization": "Bearer " + token}


def test_hosted_create_serve_update_delete(hosted):
    c, mocks = hosted
    r = c.post("/api/licensing/mocks", json={"name": "Shop", "endpoints": USERS, "expires_in_minutes": 60})
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["url"] == f"https://api.thedevvy.com/mock/{m['id']}" and len(m["token"]) >= 30
    left = time.mktime(time.strptime(m["expires_at"], "%Y-%m-%dT%H:%M:%SZ")) - time.mktime(time.gmtime())
    assert 3500 < left <= 3600
    r = c.get(f"/mock/{m['id']}/users/5?x=1", headers={"Origin": "https://example.com"})
    assert r.json() == {"id": "5", "q": "1"}
    assert r.headers["access-control-allow-origin"] == "*"
    assert r.headers["content-security-policy"].startswith("sandbox") and r.headers["x-content-type-options"] == "nosniff"
    assert c.get(f"/mock/{m['id']}/nope").status_code == 404
    # Only a hash of the token is stored.
    with mocks._con() as con:
        row = con.execute("SELECT token_hash FROM mocks").fetchone()
    assert row[0] != m["token"] and len(row[0]) == 64
    # Managing needs the token.
    assert c.get(f"/api/licensing/mocks/{m['id']}").status_code == 403
    assert c.get(f"/api/licensing/mocks/{m['id']}", headers=_auth("wrong")).status_code == 403
    got = c.get(f"/api/licensing/mocks/{m['id']}", headers=_auth(m["token"])).json()
    assert got["name"] == "Shop" and "token" not in got
    new = {"name": "Shop 2", "endpoints": [{"path": "/ping", "content_type": "text", "body": "pong"}]}
    r = c.put(f"/api/licensing/mocks/{m['id']}", json=new, headers=_auth(m["token"]))
    assert r.json()["name"] == "Shop 2" and r.json()["expires_at"] == m["expires_at"]
    assert c.get(f"/mock/{m['id']}/ping").text == "pong"
    assert c.get(f"/mock/{m['id']}/users").status_code == 404
    assert c.delete(f"/api/licensing/mocks/{m['id']}", headers=_auth("nope")).status_code == 403
    assert c.delete(f"/api/licensing/mocks/{m['id']}", headers=_auth(m["token"])).json() == {"ok": True}
    assert c.get(f"/mock/{m['id']}/ping").status_code == 404


def test_hosted_default_and_bounds_of_expiry(hosted):
    c, _ = hosted
    m = c.post("/api/licensing/mocks", json={"endpoints": []}).json()
    left = time.mktime(time.strptime(m["expires_at"], "%Y-%m-%dT%H:%M:%SZ")) - time.mktime(time.gmtime())
    assert 7 * 86400 - 100 < left <= 7 * 86400
    assert c.post("/api/licensing/mocks", json={"expires_in_minutes": 31 * 24 * 60}).status_code == 422
    assert c.post("/api/licensing/mocks", json={"expires_in_minutes": 1}).status_code == 422


def test_hosted_expired_mocks_are_deleted(hosted):
    c, mocks = hosted
    a = c.post("/api/licensing/mocks", json={"endpoints": [{"path": "/x"}]}).json()
    b = c.post("/api/licensing/mocks", json={"endpoints": [{"path": "/x"}]}).json()
    with mocks._con() as con:
        con.execute("UPDATE mocks SET expires_at=?", (time.time() - 1,))
    mocks._last_sweep = 0.0  # the sweep runs at most once a minute
    r = c.get(f"/mock/{a['id']}/x")
    assert r.status_code == 404 and "expired" in r.json()["detail"]
    with mocks._con() as con:  # the call removed it, and the sweep removed the other one
        assert con.execute("SELECT COUNT(*) FROM mocks").fetchone()[0] == 0
    assert c.get(f"/api/licensing/mocks/{b['id']}", headers=_auth(b["token"])).status_code == 404


def test_hosted_limits(hosted, monkeypatch):
    c, mocks = hosted
    big = {"endpoints": [{"path": "/x", "body": "x" * (65 * 1024)}]}
    r = c.post("/api/licensing/mocks", json=big)
    assert r.status_code == 422 and "64 KB" in r.json()["detail"] and r.headers["access-control-allow-origin"] == "*"
    many = {"endpoints": [{"path": f"/p{i}"} for i in range(21)]}
    assert c.post("/api/licensing/mocks", json=many).status_code == 422
    assert c.post("/api/licensing/mocks", json={"endpoints": [{"path": "/x", "headers": {"Set-Cookie": "a=b"}}]}).status_code == 422
    assert c.post("/api/licensing/mocks", json={"endpoints": [{"path": "/x", "content_type": "html"}]}).status_code == 422
    huge = b'{"endpoints": [], "name": "' + b"x" * (500 * 1024) + b'"}'
    assert c.post("/api/licensing/mocks", content=huge, headers={"Content-Type": "application/json"}).status_code == 413
    # Creation: 10 an hour per address.
    codes = [c.post("/api/licensing/mocks", json={"endpoints": [{"path": "/x"}]}).status_code for _ in range(11)]
    assert codes[:10] == [201] * 10 and codes[10] == 429
    # Calls: per mock per minute.
    mocks._hits.clear()
    m = c.post("/api/licensing/mocks", json={"endpoints": [{"path": "/x"}]}).json()
    monkeypatch.setattr(mocks, "CALLS_PER_MINUTE_MOCK", 3)
    codes = [c.get(f"/mock/{m['id']}/x").status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]
    # Live mocks per address.
    mocks._hits.clear()
    monkeypatch.setattr(mocks, "LIVE_PER_ADDRESS", 2)
    assert c.post("/api/licensing/mocks", json={}).status_code == 429


def test_hosted_cors_preflight_and_site_cors_unchanged(hosted):
    c, _ = hosted
    m = c.post("/api/licensing/mocks", json={"endpoints": [{"method": "POST", "path": "/x"}]}).json()
    pre = {"Origin": "https://anywhere.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type, x-custom"}
    r = c.options(f"/mock/{m['id']}/x", headers=pre)
    assert r.status_code == 204 and r.headers["access-control-allow-origin"] == "*"
    assert "x-custom" in r.headers["access-control-allow-headers"]
    r = c.options("/api/licensing/mocks", headers={**pre, "Access-Control-Request-Headers": "authorization"})
    assert r.status_code == 204 and r.headers["access-control-allow-origin"] == "*"
    # Every other route keeps the website-only rules.
    r = c.options("/api/licensing/activate", headers=pre)
    assert r.headers.get("access-control-allow-origin") != "*"
