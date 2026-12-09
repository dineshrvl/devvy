"""Pairing: the Devvy web app may use this computer's engine only after the user allows it (pairing.py)."""
import asyncio
import json
import os

import pytest
from fastapi import APIRouter, FastAPI, Request
from fastapi.testclient import TestClient

import pairing
from engine_guard import EngineGuard
from public_guard import PublicGuard

KEY = "engine-k3y-never-shown"
WEB = "https://app.thedevvy.com"
DEV = "http://localhost:5175"


class Clock:
    def __init__(self):
        self.t = 1_800_000_000.0

    def __call__(self):
        return self.t


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.delenv("DEVVY_PAIR_ORIGINS", raising=False)
    clock = Clock()
    store = pairing.TokenStore(tmp_path / "paired.json", clock=clock)
    b = pairing.Broker(store, clock=clock)
    pairing.set_broker(b)

    app = FastAPI()
    api = APIRouter(prefix="/api")
    api.include_router(pairing.router)

    @api.get("/")
    async def health():
        return {"ok": True}

    @api.post("/studio/http/grpc/reflect")
    async def tool(request: Request):
        return {"ran": True, "auth": request.scope.get("devvy_auth")}

    app.include_router(api)
    app.add_middleware(EngineGuard, key=KEY, remote_mode=False, pairing_on=True)
    app.add_middleware(pairing.PairCors)
    client = TestClient(app, base_url="http://127.0.0.1:47700")
    yield client, b, clock, tmp_path
    pairing.set_broker(None)


def ui_poll(client, owner="desktop"):
    r = client.get(f"/api/pair/admin/pending?owner={owner}", headers={"X-Devvy-Key": KEY})
    assert r.status_code == 200
    return r.json()["requests"]


def pair(client, origin=WEB, allow=True):
    ui_poll(client)  # a Devvy app is there to ask the user
    r = client.post("/api/pair/request", headers={"Origin": origin, "User-Agent": "Mozilla/5.0 Chrome/131.0 Safari/537.36"})
    assert r.status_code == 200, r.text
    req = r.json()
    shown = ui_poll(client)
    assert [x["code"] for x in shown] == [req["code"]] and shown[0]["origin"] == origin
    d = client.post("/api/pair/admin/decide", json={"id": req["id"], "allow": allow}, headers={"X-Devvy-Key": KEY})
    assert d.status_code == 200
    return req, client.get(f"/api/pair/status/{req['id']}", headers={"Origin": origin}).json()


def test_pairing_allowed_hands_the_token_once_and_it_works(env):
    client, b, _, tmp = env
    req, st = pair(client)
    assert st["state"] == "allowed" and st["token"].startswith("dvp_") and st["code"] == req["code"]
    again = client.get(f"/api/pair/status/{req['id']}", headers={"Origin": WEB}).json()
    assert again["state"] == "done" and "token" not in again
    r = client.post("/api/studio/http/grpc/reflect", headers={"Origin": WEB, "X-Devvy-Pair": st["token"]})
    assert r.status_code == 200 and r.json() == {"ran": True, "auth": "pair"}
    me = client.get("/api/pair/me", headers={"Origin": WEB, "X-Devvy-Pair": st["token"]}).json()
    assert me["origin"] == WEB and me["label"] == "Chrome on this computer"
    # Only the hash is kept, in a file only this user can read.
    saved = (tmp / "paired.json").read_text()
    assert st["token"] not in saved and json.loads(saved)["tokens"][0]["hash"]
    if os.name != "nt":
        assert ((tmp / "paired.json").stat().st_mode & 0o777) == 0o600


def test_denied_gives_nothing(env):
    client, *_ = env
    _, st = pair(client, allow=False)
    assert st == {"state": "denied", "code": st["code"]}


def test_without_a_devvy_app_to_ask_the_user_pairing_is_refused(env):
    client, _, clock, _ = env
    r = client.post("/api/pair/request", headers={"Origin": WEB})
    assert r.status_code == 409 and r.json()["code"] == "pair_no_prompt"
    ui_poll(client)
    clock.t += pairing.PROMPTER_TTL + 1  # the app closed
    assert client.post("/api/pair/request", headers={"Origin": WEB}).json()["code"] == "pair_no_prompt"


def test_the_desktop_app_asks_before_vscode(env):
    client, b, _, _ = env
    ui_poll(client, "vscode")
    ui_poll(client, "desktop")
    client.post("/api/pair/request", headers={"Origin": WEB})
    assert ui_poll(client, "vscode") == []
    assert len(ui_poll(client, "desktop")) == 1
    assert client.get("/api/pair/admin/pending?owner=other", headers={"X-Devvy-Key": KEY}).status_code == 400


def test_only_allowlisted_origins_may_ask(env, monkeypatch):
    client, *_ = env
    ui_poll(client)
    for origin in ("https://evil.example", "null", "http://app.thedevvy.com", "https://app.thedevvy.com.evil.example"):
        r = client.post("/api/pair/request", headers={"Origin": origin})
        assert r.status_code == 403 and r.json()["code"] == "pair_origin_not_allowed", origin
    assert client.post("/api/pair/request").status_code == 403  # no Origin at all
    assert client.post("/api/pair/request", headers={"Origin": DEV}).status_code == 403
    monkeypatch.setenv("DEVVY_PAIR_ORIGINS", f"{DEV}, *, null, https://x.example/path")
    assert pairing.allowed_origins() == frozenset({DEV})
    assert client.post("/api/pair/request", headers={"Origin": DEV}).status_code == 200
    assert client.post("/api/pair/request", headers={"Origin": WEB}).status_code == 403


def test_status_answers_only_the_origin_that_asked(env, monkeypatch):
    client, *_ = env
    monkeypatch.setenv("DEVVY_PAIR_ORIGINS", f"{WEB},{DEV}")
    ui_poll(client)
    rid = client.post("/api/pair/request", headers={"Origin": WEB}).json()["id"]
    assert client.get(f"/api/pair/status/{rid}", headers={"Origin": DEV}).status_code == 404
    assert client.get(f"/api/pair/status/{rid}").status_code == 404
    assert client.get("/api/pair/status/nope", headers={"Origin": WEB}).status_code == 404
    assert client.get(f"/api/pair/status/{rid}", headers={"Origin": WEB}).json()["state"] == "pending"


def test_token_from_another_origin_is_refused(env, monkeypatch):
    client, *_ = env
    monkeypatch.setenv("DEVVY_PAIR_ORIGINS", f"{WEB},{DEV}")
    _, st = pair(client)
    for origin in (DEV, "https://evil.example", None):
        h = {"X-Devvy-Pair": st["token"], **({"Origin": origin} if origin else {})}
        r = client.post("/api/studio/http/grpc/reflect", headers=h)
        assert r.status_code == 403 and r.json()["code"] == "pair_origin_mismatch", origin
    r = client.post("/api/studio/http/grpc/reflect", headers={"Origin": WEB, "X-Devvy-Pair": "dvp_made_up"})
    assert r.status_code == 401 and r.json()["code"] == "pair_invalid"
    # Taking the origin off the allowlist ends its connections too.
    monkeypatch.setenv("DEVVY_PAIR_ORIGINS", DEV)
    assert client.post("/api/studio/http/grpc/reflect", headers={"Origin": WEB, "X-Devvy-Pair": st["token"]}).status_code == 403


def test_paired_pages_cannot_manage_pairing(env):
    client, *_ = env
    _, st = pair(client)
    h = {"Origin": WEB, "X-Devvy-Pair": st["token"]}
    for method, path in (("GET", "/api/pair/admin/tokens"), ("GET", "/api/pair/admin/pending"),
                         ("POST", "/api/pair/admin/decide"), ("DELETE", "/api/pair/admin/tokens/x")):
        r = client.request(method, path, headers=h, json={"id": "x", "allow": True})
        assert r.status_code == 403 and r.json()["code"] == "pair_admin_only", path
    # Neither can a request with no credentials, of course.
    assert client.get("/api/pair/admin/tokens").status_code == 401


def test_revoke_from_the_app_and_from_the_page(env):
    client, *_ = env
    _, a = pair(client)
    _, b2 = pair(client)
    listed = client.get("/api/pair/admin/tokens", headers={"X-Devvy-Key": KEY}).json()
    assert len(listed["tokens"]) == 2 and all("hash" not in t for t in listed["tokens"])
    assert listed["origins"] == [WEB]
    first = listed["tokens"][0]["id"]
    assert client.delete(f"/api/pair/admin/tokens/{first}", headers={"X-Devvy-Key": KEY}).status_code == 200
    assert client.delete(f"/api/pair/admin/tokens/{first}", headers={"X-Devvy-Key": KEY}).status_code == 404
    r = client.post("/api/studio/http/grpc/reflect", headers={"Origin": WEB, "X-Devvy-Pair": a["token"]})
    assert r.status_code == 401
    # The web app's Disconnect.
    h = {"Origin": WEB, "X-Devvy-Pair": b2["token"]}
    assert client.delete("/api/pair/me", headers=h).status_code == 200
    assert client.get("/api/pair/me", headers=h).status_code == 401


def test_requests_and_tokens_expire(env):
    client, b, clock, _ = env
    ui_poll(client)
    rid = client.post("/api/pair/request", headers={"Origin": WEB}).json()["id"]
    clock.t += pairing.REQUEST_TTL + 1
    assert client.get(f"/api/pair/status/{rid}", headers={"Origin": WEB}).json()["state"] == "expired"
    d = client.post("/api/pair/admin/decide", json={"id": rid, "allow": True}, headers={"X-Devvy-Key": KEY})
    assert d.status_code == 409
    _, st = pair(client)
    h = {"Origin": WEB, "X-Devvy-Pair": st["token"]}
    clock.t += 80 * 86400
    assert client.get("/api/pair/me", headers=h).status_code == 200  # used: the 90 days start again
    clock.t += 89 * 86400
    assert client.get("/api/pair/me", headers=h).status_code == 200
    clock.t += 91 * 86400
    assert client.get("/api/pair/me", headers=h).status_code == 401
    assert client.get("/api/pair/admin/tokens", headers={"X-Devvy-Key": KEY}).json()["tokens"] == []


def test_pairing_requests_are_rate_limited(env):
    client, b, clock, _ = env
    ui_poll(client)
    codes = []
    for _ in range(pairing.RATE_MAX + 2):
        r = client.post("/api/pair/request", headers={"Origin": WEB})
        codes.append(r.json().get("code") if r.status_code != 200 else "ok")
    # At most MAX_PENDING wait at once; past RATE_MAX a minute, the origin waits.
    assert codes[:pairing.MAX_PENDING] == ["ok"] * pairing.MAX_PENDING
    assert "pair_busy" in codes and codes[-1] == "pair_rate_limited"
    clock.t += pairing.RATE_WINDOW + pairing.REQUEST_TTL + 1
    ui_poll(client)
    assert client.post("/api/pair/request", headers={"Origin": WEB}).status_code == 200


def test_cors_and_private_network_preflight_only_for_the_web_app(env):
    client, *_ = env
    pre = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type, x-devvy-pair",
           "Access-Control-Request-Private-Network": "true"}
    r = client.options("/api/studio/http/grpc/reflect", headers={"Origin": WEB, **pre})
    assert r.status_code == 204
    assert r.headers["access-control-allow-origin"] == WEB
    assert r.headers["access-control-allow-private-network"] == "true"
    assert "x-devvy-pair" in r.headers["access-control-allow-headers"]
    assert "*" not in r.headers["access-control-allow-origin"]
    # Another website: no private network permission, no CORS from pairing.
    r = client.options("/api/studio/http/grpc/reflect", headers={"Origin": "https://evil.example", **pre})
    assert "access-control-allow-private-network" not in r.headers
    # Answers to the web app carry its exact origin, refusals included, so it can tell "not paired" from "not running".
    r = client.post("/api/studio/http/grpc/reflect", headers={"Origin": WEB})
    assert r.status_code == 401 and r.headers["access-control-allow-origin"] == WEB
    r = client.get("/api/pair/hello", headers={"Origin": WEB})
    assert r.json()["devvy"] is True and r.headers["access-control-allow-origin"] == WEB


def test_hello_answers_the_https_web_app_with_cors_and_who_started_the_engine(env, monkeypatch):
    """Issue #29: the web app (https://app.thedevvy.com) reads GET /api/pair/hello on 127.0.0.1."""
    client, *_ = env
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "vscode")
    # Chrome before Local Network Access: a private network preflight first, even for a GET.
    pre = client.options("/api/pair/hello", headers={"Origin": WEB, "Access-Control-Request-Method": "GET",
                                                      "Access-Control-Request-Private-Network": "true"})
    assert pre.status_code == 204 and pre.headers["access-control-allow-private-network"] == "true"
    assert pre.headers["access-control-allow-origin"] == WEB
    # The GET itself (no preflight under Local Network Access): CORS on the answer, no key needed.
    r = client.get("/api/pair/hello", headers={"Origin": WEB, "Host": "127.0.0.1:47700"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == WEB and "Origin" in r.headers["vary"]
    assert r.json()["devvy"] is True and r.json()["owner"] == "vscode"
    # Origin is compared without case; other websites learn nothing about who started it.
    assert client.get("/api/pair/hello", headers={"Origin": "HTTPS://APP.THEDEVVY.COM"}).headers["access-control-allow-origin"]
    other = client.get("/api/pair/hello", headers={"Origin": "https://evil.example"})
    assert "owner" not in other.json() and other.headers.get("access-control-allow-origin") != "https://evil.example"
    monkeypatch.delenv("DEVVY_ENGINE_OWNER")
    assert client.get("/api/pair/hello", headers={"Origin": WEB}).json()["owner"] == "manual"


def test_the_engine_says_when_the_web_app_cannot_find_it(monkeypatch):
    """No free discovery port: engine.py says so in the log the desktop app and VS Code show."""
    import engine
    monkeypatch.delenv("DEVVY_PAIR", raising=False)
    port = engine.free_port()
    taken = engine.listen(port)
    try:
        monkeypatch.setattr(engine, "PAIR_PORTS", (port,))
        assert engine.pair_socket(-1) is None
        assert f"port {port} on 127.0.0.1 is in use" in engine.no_pair_port_note(-1)
        assert "port 47705" in engine.no_pair_port_note(47705)
        # Turned off on purpose: nothing to say.
        assert engine.no_pair_port_note(0) is None
        monkeypatch.setenv("DEVVY_PAIR", "0")
        assert engine.no_pair_port_note(-1) is None
    finally:
        taken.close()


def test_the_engine_key_is_never_shown(env):
    client, *_ = env
    _, st = pair(client)
    h = {"Origin": WEB, "X-Devvy-Pair": st["token"]}
    bodies = [client.get("/api/pair/me", headers=h).text, client.get("/api/pair/hello", headers={"Origin": WEB}).text,
              client.get("/api/pair/admin/tokens", headers={"X-Devvy-Key": KEY}).text,
              client.post("/api/pair/request", headers={"Origin": WEB}).text]
    assert not any(KEY in body for body in bodies)
    assert not any(st["token"] in body for body in bodies)


def test_the_host_check_still_applies(env):
    client, *_ = env
    r = client.get("/api/pair/hello", headers={"Origin": WEB, "Host": "rebind.example:47700"})
    assert r.status_code == 421


def test_long_poll_wakes_when_a_request_arrives(env):
    _, b, clock, _ = env
    clock_real = pairing.time.time
    b.clock = clock_real
    b.store.clock = clock_real

    async def run():
        waiter = asyncio.create_task(b.wait_pending("desktop", 5))
        await asyncio.sleep(0.05)
        b.request(WEB, "Chrome on this computer")
        return await asyncio.wait_for(waiter, 2)

    got = asyncio.run(run())
    assert len(got) == 1 and got[0]["origin"] == WEB


def test_never_on_in_public_mode_or_on_a_remote_runner(monkeypatch):
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "k")
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.delenv("DEVVY_PAIR", raising=False)
    assert pairing.enabled()
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert not pairing.enabled()
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert not pairing.enabled()
    assert EngineGuard(None, key="k", remote_mode=True, pairing_on=True).pairing is False
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE")
    monkeypatch.setenv("DEVVY_PAIR", "0")
    assert not pairing.enabled()
    monkeypatch.delenv("DEVVY_ENGINE_KEY")
    monkeypatch.delenv("DEVVY_PAIR")
    assert not pairing.enabled()
    # The public server's allowlist never serves the pairing routes, whatever is mounted.
    app = FastAPI()
    app.include_router(pairing.router, prefix="/api")
    pub = TestClient(PublicGuard(app, allow=["pdf"], trust_proxy=False))
    assert pub.post("/api/pair/request", headers={"Origin": WEB}).status_code == 404
    assert pub.get("/api/pair/hello").status_code == 404


def test_browser_labels():
    assert pairing.browser_label("Mozilla/5.0 (X11) AppleWebKit Chrome/131 Safari/537") == "Chrome on this computer"
    assert pairing.browser_label("... Chrome/131 Safari/537 Edg/131") == "Edge on this computer"
    assert pairing.browser_label("Mozilla/5.0 Gecko/20100101 Firefox/133.0") == "Firefox on this computer"
    assert pairing.browser_label("") == "A browser on this computer"


def test_engine_listens_on_the_first_free_discovery_port(monkeypatch):
    import engine
    monkeypatch.delenv("DEVVY_PAIR", raising=False)
    assert engine.PAIR_PORTS == pairing.PAIR_PORTS
    port = engine.free_port()
    taken = engine.listen(port)
    try:
        assert engine.listen(port) is None
        monkeypatch.setattr(engine, "PAIR_PORTS", (port, engine.free_port()))
        got = engine.pair_socket(-1)
        assert got is not None and got.getsockname() == ("127.0.0.1", engine.PAIR_PORTS[1])
        got.close()
        assert engine.pair_socket(0) is None
        monkeypatch.setenv("DEVVY_PAIR", "0")
        assert engine.pair_socket(-1) is None
    finally:
        taken.close()
