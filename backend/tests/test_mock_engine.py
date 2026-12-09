"""Mock API version 2: templates, response rules, route matching and modes (mockapi/), the engine's
request log, CORS and migration (studio/mock_routes.py) and the hosted server (licensing/mocks.py)."""
import json
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mockapi import core, rules as R, template as T


def ctx(**kw):
    base = {"method": "GET", "path": "/", "query": {}, "headers": {}, "cookies": {}, "params": {}, "env": {}, "body_text": "", "body_json": None}
    base.update(kw)
    return base


# ---- templates ----

def test_template_request_names_and_short_forms():
    c = ctx(method="POST", path="/users/7", params={"id": "7", "*": "a/b"}, query={"page": "2"}, headers={"x-user": "ann"},
            cookies={"sid": "s1"}, env={"BASE": "https://x"}, body_text='{"user": {"name": "Ann"}, "items": [{"id": 5}]}',
            body_json={"user": {"name": "Ann"}, "items": [{"id": 5}], "ok": True})
    out = T.render("{{request.params.id}} {{params.id}} {{request.params.*}} {{request.query.page}} {{query.page}} "
                   "{{request.headers.X-User}} {{request.cookies.sid}} {{env.BASE}} {{request.method}} {{path}}", c)
    assert out == "7 7 a/b 2 2 ann s1 https://x POST /users/7"
    assert T.render("{{request.body.user.name}}|{{body.items.0.id}}|{{request.body.items[0].id}}|{{body.$.ok}}", c) == "Ann|5|5|true"
    assert T.render("{{request.body.user}}", c) == '{"name": "Ann"}'
    assert T.render("{{request.body}}", c).startswith('{"user"')
    assert T.render("{{env.NOPE}}{{request.query.none}}{{nothing}}{{request.headers}}", c) == ""


def test_template_generators():
    assert len(T.render("{{uuid}}", ctx())) == 36
    assert T.render("{{now}}", ctx()).endswith("Z")
    assert T.render("{{timestamp}}", ctx()).isdigit()
    for _ in range(50):
        n = int(T.render("{{randomInt 5 7}}", ctx()))
        assert 5 <= n <= 7
    assert 0 <= int(T.render("{{randomInt}}", ctx())) <= 100
    assert int(T.render("{{randomInt 9 3}}", ctx())) in range(3, 10)  # swapped
    assert int(T.render("{{randomInt -2 x}}", ctx())) in range(-2, 101)
    assert abs(int(T.render("{{randomInt 99999999999999999999 99999999999999999999}}", ctx()))) == 10 ** 12


def test_template_is_safe_and_bounded():
    c = ctx(query={"q": 'a"b\\c'}, env={"X": "{{env.X}}"})
    # Values are escaped in JSON and never expanded again (no recursion, no code).
    assert T.render('{"q": "{{query.q}}"}', c, json_escape=True) == '{"q": "a\\"b\\\\c"}'
    assert json.loads(T.render('{"q": "{{query.q}}"}', c, json_escape=True)) == {"q": 'a"b\\c'}
    assert T.render("{{env.X}}", c) == "{{env.X}}"
    # No expressions: what is not a known name is left as typed or becomes empty.
    for code in ("{{__import__('os')}}", "{{ 1+1 }}", "{{constructor.constructor}}", "{{request.__class__}}", "{{env.__dict__}}"):
        assert T.render(code, c) in (code, "")
    assert T.render("{{request.__class__}}", c) == ""
    long = ctx(query={"q": "x" * 50_000})
    assert len(T.render("{{query.q}}", long)) == T.MAX_VALUE
    assert len(T.render("{{query.q}}" * 10, long, limit=1000)) == 1000
    many = "{{uuid}}" * (T.MAX_TOKENS + 5)
    assert T.render(many, ctx()).endswith("{{uuid}}" * 5)


# ---- rules ----

def rule(target, key="", op="equals", value=""):
    return core.Rule(target=target, key=key, op=op, value=value)


@pytest.mark.parametrize("r,expect", [
    (rule("query", "page", "equals", "2"), True),
    (rule("query", "page", "not_equals", "2"), False),
    (rule("query", "none", "not_equals", "2"), True),
    (rule("query", "page", "exists"), True),
    (rule("query", "none", "missing"), True),
    (rule("header", "X-Role", "equals", "admin"), True),
    (rule("header", "x-role", "contains", "dm"), True),
    (rule("cookie", "sid", "regex", r"^s\d+$"), True),
    (rule("param", "id", "equals", "42"), True),
    (rule("method", "", "equals", "post"), True),
    (rule("method", "", "not_equals", "GET"), True),
    (rule("body", "user.name", "equals", "Ann"), True),
    (rule("body", "$.items[1]", "equals", "b"), True),
    (rule("body", "items", "contains", "b"), True),
    (rule("body", "items", "contains", "z"), False),
    (rule("body", "user.age", "exists"), False),
    (rule("body", "user.age", "missing"), True),
    (rule("body", "", "contains", '"Ann"'), True),
    (rule("body", "", "regex", r'"name":\s*"A'), True),
    (rule("body", "n", "equals", "3"), True),
    (rule("body", "flag", "equals", "true"), True),
])
def test_rules(r, expect):
    c = ctx(method="POST", query={"page": "2"}, headers={"x-role": "admin"}, cookies={"sid": "s12"}, params={"id": "42"},
            body_text='{"user": {"name": "Ann"}, "items": ["a", "b"], "n": 3, "flag": true}',
            body_json={"user": {"name": "Ann"}, "items": ["a", "b"], "n": 3, "flag": True})
    assert R.rule_matches(r, c) is expect


def test_and_or_and_first_match_wins():
    route = core.Route(path="/u", responses=[
        core.Reply(name="admin", status=200, logic="and", rules=[rule("header", "x-role", "equals", "admin"), rule("query", "v", "equals", "2")]),
        core.Reply(name="either", status=201, logic="or", rules=[rule("query", "v", "equals", "2"), rule("query", "w", "exists")]),
        core.Reply(name="fallback", status=202, default=True),
        core.Reply(name="never", status=203),
    ])
    assert core.pick_reply(route, ctx(headers={"x-role": "admin"}, query={"v": "2"}))[0] == 0
    i, why = core.pick_reply(route, ctx(query={"v": "2"}))
    assert i == 1 and "query v equals '2'" in why
    assert core.pick_reply(route, ctx(query={"w": ""}))[0] == 1
    i, why = core.pick_reply(route, ctx())
    assert i == 2 and "default" in why
    # No response marked default: the first one.
    r2 = core.Route(path="/x", responses=[core.Reply(status=200, rules=[rule("query", "a", "exists")]), core.Reply(status=201)])
    assert core.pick_reply(r2, ctx())[0] == 0


def test_sequential_and_random_modes():
    seq = core.Route(id="r1", path="/s", mode="sequential", responses=[core.Reply(status=200), core.Reply(status=201), core.Reply(status=202)])
    got = [core.pick_reply(seq, ctx(), "m1")[0] for _ in range(7)]
    assert got == [0, 1, 2, 0, 1, 2, 0]
    assert core.pick_reply(seq, ctx(), "m2")[0] == 0  # per mock
    core.reset_turns("m1")
    assert core.pick_reply(seq, ctx(), "m1")[0] == 0
    rnd = core.Route(path="/r", mode="random", responses=[core.Reply(status=200), core.Reply(status=201)])
    assert {core.pick_reply(rnd, ctx())[0] for _ in range(60)} == {0, 1}


@pytest.mark.parametrize("bad", [r"(a+)+$", r"(a|aa)*", r"(\w+\s?)*", r"(a)\1", r"(?=a)b", r"(?<!x)y", r"a*b*c*d*",
                                 "[", "x" * 201, r"(?P<n>a)(?P=n)", r"(ab){2,50}"])
def test_unsafe_regexes_are_refused(bad):
    with pytest.raises(ValueError):
        core.Rule(target="body", op="regex", value=bad)


def test_allowed_regexes_stay_fast():
    for ok in [r"^\d+$", r"admin|root", r"^[a-z]+-\d{2,4}$", r"(ab)?c", r"(?:x|y)z", r"(?i)hello", r"[*+(]", r"\w+\s*\w+x", r"a{3}"]:
        core.Rule(target="body", op="regex", value=ok)
    assert R.regex_repeats(r"a*a*a*b") == 3
    t0 = time.monotonic()
    for p in (r"a*a*a*b", r".*.*.*x", r"\w+\s*\w+x", r".*.*b", r"a+b"):
        assert R.regex_search(p, "a" * 100_000) is False
    assert time.monotonic() - t0 < 1.0
    # Patterns look at the start of the text only.
    assert R.regex_search(r"needle", "x" * 5000 + "needle") is False
    assert R.regex_search(r"needle", "x" * 500 + "needle") is True


def test_hosted_regex_limits_are_tighter():
    m = core.MockDef(routes=[core.Route(path="/x", responses=[core.Reply(rules=[rule("body", "", "regex", r"a*b*c*")])])])
    core.check_limits(m, core.LOCAL)
    with pytest.raises(ValueError, match="open-ended"):
        core.check_limits(m, core.HOSTED)
    many = core.MockDef(routes=[core.Route(path="/x", responses=[core.Reply(rules=[rule("body", "", "regex", "a")] * 6)])])
    core.check_limits(many, core.LOCAL)
    with pytest.raises(ValueError, match="regular expression"):
        core.check_limits(many, core.HOSTED)
    lots = core.MockDef(routes=[core.Route(path="/x", responses=[core.Reply() for _ in range(11)])])
    with pytest.raises(ValueError, match="10 responses"):
        core.check_limits(lots, core.HOSTED)


# ---- routes ----

def test_routes_match_in_order_and_skip_turned_off():
    routes = [core.Route(path="/users/:id"), core.Route(path="/users/me"), core.Route(method="ANY", path="/files/*"),
              core.Route(method="POST", path="/users/:id", enabled=False)]
    r, i, params, _ = core.find_route(routes, "GET", "/users/me")
    assert i == 0 and params == {"id": "me"}  # first match wins: the user orders routes
    r, i, params, _ = core.find_route(routes, "DELETE", "/files/a/b")
    assert i == 2 and params == {"*": "a/b"}
    r, i, _, allowed = core.find_route(routes, "POST", "/users/1")
    assert r is None and allowed == ["GET"]  # the POST route is off
    assert core.find_route(routes, "HEAD", "/users/1")[1] == 0


def test_version1_endpoints_become_routes_in_their_old_order():
    m = core.MockDef(name="Old", endpoints=[{"path": "/users/:id", "body": "p"}, {"path": "/users/me", "body": "m", "note": "me"},
                                             {"method": "ANY", "path": "/*", "content_type": "text", "status": 404}])
    assert [r.path for r in m.routes] == ["/users/me", "/users/:id", "/*"]
    assert m.routes[0].note == "me" and m.routes[0].responses[0].default and m.routes[0].responses[0].body == "m"
    assert m.endpoints == []
    legacy = core.legacy_endpoints(m.routes)
    assert [e["path"] for e in legacy] == ["/users/me", "/users/:id", "/*"] and legacy[2]["status"] == 404
    again = core.load_def("Old", m.stored())
    assert again.model_dump() == m.model_dump()
    assert core.load_def("Old", [{"path": "/a"}]).routes[0].path == "/a"


def test_settings_base_path():
    assert core.Settings(base_path="api/v1/").base_path == "/api/v1"
    assert core.Settings(base_path="/").base_path == ""
    for bad in ("/api/:v", "/a/*", "/a b"):
        with pytest.raises(ValueError):
            core.Settings(base_path=bad)


# ---- the engine ----

@pytest.fixture
def local(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    from studio import mock_routes
    import engine_guard
    mock_routes._cache.clear()
    mock_routes._logs.clear()
    app = FastAPI()
    app.include_router(mock_routes.router, prefix="/api/studio")
    app.add_middleware(engine_guard.MockAwareCORS, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    return TestClient(app, base_url="http://127.0.0.1")


SHOP = {
    "name": "Shop",
    "env": {"CURRENCY": "EUR"},
    "settings": {"base_path": "/api", "cors": True, "delay_ms": 0},
    "routes": [
        {"method": "GET", "path": "/users/:id", "responses": [
            {"name": "Missing", "status": 404, "body": '{"error": "no user {{request.params.id}}"}', "rules": [{"target": "param", "key": "id", "op": "equals", "value": "0"}]},
            {"name": "Admin", "status": 200, "body": '{"id": "{{request.params.id}}", "role": "admin"}', "logic": "or",
             "rules": [{"target": "header", "key": "x-role", "op": "equals", "value": "admin"}, {"target": "cookie", "key": "role", "op": "equals", "value": "admin"}]},
            {"name": "User", "status": 200, "default": True, "body": '{"id": "{{request.params.id}}", "price": "{{randomInt 1 9}} {{env.CURRENCY}}"}'},
        ]},
        {"method": "POST", "path": "/orders", "responses": [
            {"name": "Big", "status": 422, "content_type": "text", "body": "too many", "rules": [{"target": "body", "key": "qty", "op": "regex", "value": r"^\d{3,}$"}]},
            {"name": "OK", "status": 201, "default": True, "body": '{"id": "{{uuid}}", "item": "{{request.body.item}}"}'},
        ]},
        {"method": "GET", "path": "/ping", "mode": "sequential", "responses": [
            {"status": 200, "content_type": "text", "body": "one"}, {"status": 503, "content_type": "empty", "body": "ignored"}]},
        {"method": "GET", "path": "/off", "enabled": False},
    ],
}


def test_engine_rules_templates_and_modes(local):
    r = local.post("/api/studio/mock/_manage/mocks", json=SHOP)
    assert r.status_code == 200, r.text
    m = r.json()
    assert m["version"] == 2 and m["routes"][0]["responses"][0]["name"] == "Missing" and m["env"] == {"CURRENCY": "EUR"}
    assert [e["path"] for e in m["endpoints"]] == ["/users/:id", "/orders", "/ping", "/off"]  # for older apps
    base = m["path"] + "/api"
    assert local.get(f"{base}/users/0").json() == {"error": "no user 0"}
    assert local.get(f"{base}/users/3", headers={"X-Role": "admin"}).json() == {"id": "3", "role": "admin"}
    assert local.get(f"{base}/users/3", cookies={"role": "admin"}).json()["role"] == "admin"
    body = local.get(f"{base}/users/3").json()
    assert body["id"] == "3" and body["price"][0] in "123456789" and body["price"].endswith(" EUR")
    assert local.post(f"{base}/orders", json={"qty": "1000"}).status_code == 422
    r = local.post(f"{base}/orders", json={"qty": "5", "item": "pen"})
    assert r.status_code == 201 and r.json()["item"] == "pen"
    assert [local.get(f"{base}/ping").status_code for _ in range(3)] == [200, 503, 200]
    empty = local.get(f"{base}/ping")
    assert empty.status_code == 503 and empty.content == b"" and "content-type" not in empty.headers
    assert local.get(f"{base}/off").status_code == 404
    assert local.get(f"{m['path']}/users/3").status_code == 404  # outside the base path
    # Try it asks why.
    r = local.get(f"{base}/users/3", headers={core.EXPLAIN_HEADER: "1"})
    assert json.loads(r.headers[core.MATCH_HEADER]) == {"route": 0, "response": 2, "reason": "No rule matched, so the default response answered."}
    assert core.MATCH_HEADER not in local.get(f"{base}/users/3").headers


def test_engine_request_log(local, monkeypatch):
    from studio import mock_routes
    m = local.post("/api/studio/mock/_manage/mocks", json=SHOP).json()
    base = m["path"] + "/api"
    local.get(f"{base}/users/0?x=1")
    local.post(f"{base}/orders", json={})
    local.put(f"{base}/orders")
    local.get(f"{base}/nothing")
    logs = local.get(f"/api/studio/mock/_manage/mocks/{m['id']}/logs").json()
    e = logs["entries"]
    assert [(x["method"], x["path"], x["status"]) for x in e] == [
        ("GET", "/api/users/0?x=1", 404), ("POST", "/api/orders", 201), ("PUT", "/api/orders", 405), ("GET", "/api/nothing", 404)]
    assert e[0]["route"] == "GET /users/:id" and e[0]["response"] == "Missing" and "path parameter id equals '0'" in e[0]["reason"]
    assert e[1]["response"] == "OK" and "default" in e[1]["reason"]
    assert "not for PUT" in e[2]["reason"] and e[2]["route_index"] == -1
    assert "No route" in e[3]["reason"]
    assert all(isinstance(x["ms"], int) and x["at"].endswith("Z") for x in e)
    # Only what is newer than `after`.
    later = local.get(f"/api/studio/mock/_manage/mocks/{m['id']}/logs", params={"after": e[1]["seq"]}).json()["entries"]
    assert [x["seq"] for x in later] == [e[2]["seq"], e[3]["seq"]]
    # Capped, cleared, gone with the mock.
    monkeypatch.setattr(mock_routes, "LOG_SIZE", 5)
    mock_routes._logs.clear()
    for _ in range(9):
        local.get(f"{base}/users/1")
    assert len(local.get(f"/api/studio/mock/_manage/mocks/{m['id']}/logs").json()["entries"]) == 5
    assert local.delete(f"/api/studio/mock/_manage/mocks/{m['id']}/logs").json() == {"ok": True}
    assert local.get(f"/api/studio/mock/_manage/mocks/{m['id']}/logs").json()["entries"] == []
    local.get(f"{base}/users/1")
    local.delete(f"/api/studio/mock/_manage/mocks/{m['id']}")
    assert m["id"] not in mock_routes._logs
    assert local.get(f"/api/studio/mock/_manage/mocks/{m['id']}/logs").status_code == 404


def test_engine_cors_setting(local):
    on = local.post("/api/studio/mock/_manage/mocks", json={"name": "On", "routes": [{"method": "POST", "path": "/x"}]}).json()
    off = local.post("/api/studio/mock/_manage/mocks", json={"name": "Off", "settings": {"cors": False},
                                                             "routes": [{"method": "OPTIONS", "path": "/x", "responses": [{"status": 299, "content_type": "text", "body": "mine"}]}]}).json()
    pre = {"Origin": "https://site.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type, x-a"}
    r = local.options(f"{on['path']}/x", headers=pre)
    assert r.status_code == 204 and r.headers["access-control-allow-origin"] == "*" and "x-a" in r.headers["access-control-allow-headers"]
    assert local.post(f"{on['path']}/x", headers={"Origin": "https://site.example"}).headers["access-control-allow-origin"] == "*"
    # CORS off: no CORS headers, and an OPTIONS route of its own answers the preflight.
    r = local.options(f"{off['path']}/x", headers=pre)
    assert r.status_code == 299 and r.text == "mine" and "access-control-allow-origin" not in r.headers
    # The engine's own routes keep the engine's CORS rules.
    r = local.options("/api/studio/mock/_manage/mocks", headers=pre)
    assert r.headers.get("access-control-allow-origin") == "https://site.example"
    # A deleted mock says so to a web page too.
    local.delete(f"/api/studio/mock/_manage/mocks/{on['id']}")
    r = local.get(f"{on['path']}/x", headers={"Origin": "https://site.example"})
    assert r.status_code == 404 and r.headers["access-control-allow-origin"] == "*"


def test_engine_reads_version1_files_and_old_apps(local, tmp_path):
    from studio import mock_routes
    f = tmp_path / "mocks" / "mocks.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    old = {"id": "0123456789abcdef0123", "name": "Old", "enabled": True, "expires_at": None, "created_at": "2026-01-01T00:00:00Z",
           "updated_at": "2026-01-01T00:00:00Z", "endpoints": [{"method": "GET", "path": "/users/:id", "status": 200, "content_type": "json",
                                                                 "headers": {}, "body": '{"id": "{{params.id}}"}', "delay_ms": 0, "note": ""},
                                                                {"method": "GET", "path": "/users/me", "status": 200, "content_type": "json",
                                                                 "headers": {}, "body": '{"me": true}', "delay_ms": 0, "note": ""}]}
    f.write_text(json.dumps({"version": 1, "mocks": [old, {"id": "bad"}]}))
    mock_routes._cache.clear()
    listed = local.get("/api/studio/mock/_manage/mocks").json()["mocks"]
    assert len(listed) == 1 and [r["path"] for r in listed[0]["routes"]] == ["/users/me", "/users/:id"]
    base = listed[0]["path"]
    assert local.get(f"{base}/users/me").json() == {"me": True}
    assert local.get(f"{base}/users/9").json() == {"id": "9"}
    # An older app still saves endpoints; they become routes.
    r = local.put(f"/api/studio/mock/_manage/mocks/{old['id']}", json={"name": "Old", "endpoints": [{"path": "/v1", "content_type": "text", "body": "v1"}]})
    assert r.status_code == 200 and r.json()["routes"][0]["path"] == "/v1"
    assert local.get(f"{base}/v1").text == "v1"
    assert json.loads(f.read_text())["version"] == 2
    # Folder and rename.
    r = local.put(f"/api/studio/mock/_manage/mocks/{old['id']}", json={**r.json(), "name": "Renamed", "folder": "f1"})
    assert r.json()["name"] == "Renamed" and r.json()["folder"] == "f1"


def test_engine_refuses_bad_definitions_plainly(local):
    bad = {"name": "X", "routes": [{"path": "/x", "responses": [{"rules": [{"target": "body", "op": "regex", "value": "(a+)+"}]}]}]}
    r = local.post("/api/studio/mock/_manage/mocks", json=bad)
    assert r.status_code == 422 and "repeated group" in r.text
    assert local.post("/api/studio/mock/_manage/mocks", json={"name": "X", "routes": [{"path": "/x", "responses": []}]}).status_code == 422
    assert local.post("/api/studio/mock/_manage/mocks", json={"name": "X", "env": {"bad name": "1"}}).status_code == 422


# ---- hosted ----

@pytest.fixture
def hosted(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    monkeypatch.setenv("DEVVY_MOCK_PUBLIC_URL", "https://api.thedevvy.com")
    from licensing import mocks
    mocks._hits.clear()
    mocks._last_sweep = 0.0
    from licensing.app import app
    return TestClient(app), mocks


def test_hosted_version2_rules_and_version1_rows(hosted):
    c, mocks = hosted
    shop = {**SHOP, "expires_in_minutes": 60}
    r = c.post("/api/licensing/mocks", json=shop)
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["version"] == 2 and m["routes"][1]["responses"][0]["name"] == "Big" and m["endpoints"][0]["path"] == "/users/:id"
    base = f"/mock/{m['id']}/api"
    assert c.get(f"{base}/users/0").status_code == 404
    assert c.get(f"{base}/users/5", headers={"X-Role": "admin"}).json()["role"] == "admin"
    assert c.post(f"{base}/orders", json={"qty": "999"}).text == "too many"
    assert [c.get(f"{base}/ping").status_code for _ in range(3)] == [200, 503, 200]
    r = c.get(f"{base}/users/5", headers={"Origin": "https://x.example", core.EXPLAIN_HEADER: "1"})
    assert r.headers["access-control-allow-origin"] == "*" and json.loads(r.headers[core.MATCH_HEADER])["response"] == 2
    got = c.get(f"/api/licensing/mocks/{m['id']}", headers={"Authorization": "Bearer " + m["token"]}).json()
    assert got["routes"] == m["routes"] and got["env"] == {"CURRENCY": "EUR"} and got["settings"]["base_path"] == "/api"
    # A row kept by the previous version (a list of endpoints) still answers and reads as routes.
    with mocks._con() as con:
        con.execute("UPDATE mocks SET endpoints=? WHERE id=?", (json.dumps([{"method": "GET", "path": "/old", "status": 200, "content_type": "text",
                                                                              "headers": {}, "body": "v1 {{query.a}}", "delay_ms": 0, "note": ""}]), m["id"]))
    assert c.get(f"/mock/{m['id']}/old?a=1").text == "v1 1"
    got = c.get(f"/api/licensing/mocks/{m['id']}", headers={"Authorization": "Bearer " + m["token"]}).json()
    assert got["routes"][0]["path"] == "/old" and got["endpoints"][0]["body"] == "v1 {{query.a}}"
    # Deleted: stops answering.
    assert c.delete(f"/api/licensing/mocks/{m['id']}", headers={"Authorization": "Bearer " + m["token"]}).json() == {"ok": True}
    assert c.get(f"/mock/{m['id']}/old").status_code == 404


def test_hosted_keeps_its_limits_for_version2(hosted):
    c, _ = hosted
    def post(body):
        return c.post("/api/licensing/mocks", json=body)
    assert post({"routes": [{"path": "/x", "responses": [{"body": "x" * (65 * 1024)}]}]}).status_code == 422
    assert post({"routes": [{"path": f"/p{i}"} for i in range(21)]}).status_code == 422
    assert post({"routes": [{"path": "/x", "responses": [{"headers": {"Location": "https://evil.example"}}]}]}).status_code == 422
    assert post({"routes": [{"path": "/x", "responses": [{}] * 11}]}).status_code == 422
    assert post({"settings": {"delay_ms": 5000}}).status_code == 422
    assert post({"env": {f"V{i}": "x" for i in range(31)}}).status_code == 422
    assert post({"routes": [{"path": "/x", "responses": [{"rules": [{"target": "body", "op": "regex", "value": ".*.*.*x"}]}]}]}).status_code == 422
    assert post({"routes": [{"path": "/x", "responses": [{"content_type": "html"}]}]}).status_code == 422
