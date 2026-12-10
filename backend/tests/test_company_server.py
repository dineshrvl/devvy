"""Company server mode (company/): settings that refuse to start, OIDC sign-in with PKCE against a mock
provider, cookie sessions and CSRF, the device sign-in for desktop and VS Code, bearer tokens and
their expiry, reverse-proxy sign-in, roles, per-user tool runs, per-user saved data, encrypted
secrets, the audit log, and the network rules for the HTTP client."""
import base64
import hashlib
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

import company
from company import config as cconfig
from company.config import ConfigError
from company.guard import CompanyGuard
from company.routes import router as company_router
from studio import outbound, store_routes, toolhost, toolhost_routes

BASE = "https://devvy.test"
ISSUER = "https://idp.test"
KEY = base64.urlsafe_b64encode(b"k" * 48).decode()
POSIX = os.name != "nt"


def b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


class MockIdP:
    """A minimal OpenID provider: discovery, keys, and a token endpoint that checks PKCE."""

    def __init__(self, alg="RS256"):
        self.alg = alg
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048) if alg == "RS256" else ec.generate_private_key(ec.SECP256R1())
        self.codes = {}
        self.token_calls = []
        self.clock = time.time

    def jwk(self):
        pub = self.key.public_key().public_numbers()
        if self.alg == "RS256":
            return {"kty": "RSA", "kid": "k1", "alg": "RS256", "n": b64url(pub.n.to_bytes((pub.n.bit_length() + 7) // 8, "big")), "e": b64url(pub.e.to_bytes(3, "big"))}
        return {"kty": "EC", "kid": "k1", "crv": "P-256", "x": b64url(pub.x.to_bytes(32, "big")), "y": b64url(pub.y.to_bytes(32, "big"))}

    def sign(self, claims, key=None, kid="k1"):
        h = b64url(json.dumps({"alg": self.alg, "kid": kid, "typ": "JWT"}).encode())
        p = b64url(json.dumps(claims).encode())
        data = f"{h}.{p}".encode()
        k = key or self.key
        if self.alg == "RS256":
            sig = k.sign(data, padding.PKCS1v15(), hashes.SHA256())
        else:
            r, s = decode_dss_signature(k.sign(data, ec.ECDSA(hashes.SHA256())))
            sig = r.to_bytes(32, "big") + s.to_bytes(32, "big")
        return f"{h}.{p}.{b64url(sig)}"

    def claims(self, nonce_, **over):
        now = int(self.clock())
        c = {"iss": ISSUER, "aud": "devvy-app", "sub": "alice-1", "email": "alice@corp.test", "email_verified": True,
             "name": "Alice", "groups": ["staff"], "iat": now, "exp": now + 300, "nonce": nonce_}
        c.update(over)
        return c

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == f"{ISSUER}/.well-known/openid-configuration":
            return httpx.Response(200, json={"issuer": ISSUER, "authorization_endpoint": f"{ISSUER}/authorize",
                                             "token_endpoint": f"{ISSUER}/token", "jwks_uri": f"{ISSUER}/jwks"})
        if url == f"{ISSUER}/jwks":
            return httpx.Response(200, json={"keys": [self.jwk()]})
        if url == f"{ISSUER}/token":
            form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
            self.token_calls.append(form)
            entry = self.codes.pop(form.get("code"), None)
            if not entry:
                return httpx.Response(400, json={"error": "invalid_grant"})
            challenge, token = entry
            if b64url(hashlib.sha256(form.get("code_verifier", "").encode()).digest()) != challenge:
                return httpx.Response(400, json={"error": "invalid_grant", "error_description": "PKCE"})
            return httpx.Response(200, json={"id_token": token, "access_token": "x", "token_type": "Bearer"})
        return httpx.Response(404)


class Peer:
    """Make requests come from a given address (TestClient's own is not an IP)."""

    def __init__(self, app, ip):
        self.app, self.ip = app, ip

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            scope = {**scope, "client": (self.ip, 50000)}
        return await self.app(scope, receive, send)


def env(tmp_path, **over):
    e = {"DEVVY_COMPANY_SERVER": "1", "DEVVY_COMPANY_URL": BASE, "DEVVY_COMPANY_SECRET_KEY": KEY, "DEVVY_COMPANY_AUTH": "oidc",
         "DEVVY_OIDC_ISSUER": ISSUER, "DEVVY_OIDC_CLIENT_ID": "devvy-app", "DEVVY_COMPANY_DATA": str(tmp_path / "company"),
         "DEVVY_COMPANY_ADMINS": "admin@corp.test"}
    e.update(over)
    return {k: v for k, v in e.items() if v is not None}


@pytest.fixture(autouse=True)
def isolate(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("DEVVY_COMPANY_SERVER", "1")
    for k in ("DEVVY_PUBLIC", "DEVVY_ENGINE_KEY", "DEVVY_ENGINE_REMOTE", "DEVVY_COMPANY_PRIVATE_NETWORK"):
        monkeypatch.delenv(k, raising=False)
    from company import runs
    runs._running.clear()
    runs._total = 0
    yield
    toolhost.services.stop_all()
    company.reset()


class Clock:
    def __init__(self):
        self.t = time.time()

    def __call__(self):
        return self.t


def make(tmp_path, idp=None, peer="203.0.113.9", clock=None, **over):
    cfg = cconfig.load(env(tmp_path, **over))
    srv = company.configure(cfg, transport=httpx.MockTransport(idp.handler) if idp else None, clock=clock or time.time)
    app = FastAPI()
    api = APIRouter(prefix="/api")

    @api.get("/")
    async def health():
        return {"ok": True}

    @api.get("/docker/containers")
    async def docker():
        return {"danger": True}

    @api.get("/studio/net/ping")
    async def ping():
        return {"pong": True}

    @api.get("/studio/secrets")
    async def keychain():
        return {"values": {}}

    api.include_router(company_router)
    studio = APIRouter(prefix="/studio")
    studio.include_router(toolhost_routes.router)
    studio.include_router(store_routes.router)
    api.include_router(studio)
    app.include_router(api)
    app.add_middleware(CompanyGuard)
    return srv, TestClient(Peer(app, peer), base_url=BASE)


def sign_in(c, idp, **claims):
    r = c.get("/api/company/auth/login?return=/app", follow_redirects=False)
    assert r.status_code == 302, r.text
    q = {k: v[0] for k, v in parse_qs(urlsplit(r.headers["location"]).query).items()}
    assert q["code_challenge_method"] == "S256" and q["redirect_uri"] == f"{BASE}/api/company/auth/callback"
    code = f"code-{len(idp.codes)}-{time.monotonic_ns()}"
    idp.codes[code] = (q["code_challenge"], idp.sign(idp.claims(q["nonce"], **claims)))
    return c.get(f"/api/company/auth/callback?code={code}&state={q['state']}", follow_redirects=False)


def csrf(c):
    return c.get("/api/company/me").json()["csrf"]


# ------------------------------------------------------------------ settings

@pytest.mark.parametrize("over, words", [
    ({"DEVVY_COMPANY_AUTH": None}, "never runs without sign-in"),
    ({"DEVVY_COMPANY_AUTH": "none"}, "never runs without sign-in"),
    ({"DEVVY_COMPANY_SECRET_KEY": None}, "DEVVY_COMPANY_SECRET_KEY"),
    ({"DEVVY_COMPANY_SECRET_KEY": "short"}, "32 random bytes"),
    ({"DEVVY_OIDC_ISSUER": None}, "DEVVY_OIDC_ISSUER"),
    ({"DEVVY_OIDC_CLIENT_ID": None}, "DEVVY_OIDC_CLIENT_ID"),
    ({"DEVVY_COMPANY_URL": "http://devvy.corp"}, "https://"),
    ({"DEVVY_PUBLIC": "1"}, "never the public"),
    ({"DEVVY_ENGINE_KEY": "x"}, "not a local engine"),
    ({"DEVVY_OIDC_SCOPES": "email"}, "openid"),
])
def test_refuses_to_start_without_safe_settings(tmp_path, over, words):
    with pytest.raises(ConfigError) as e:
        cconfig.load(env(tmp_path, **over))
    assert words in str(e.value)


def test_install_raises_so_the_server_does_not_start(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_COMPANY_AUTH", "")
    with pytest.raises(ConfigError):
        company.install(FastAPI(), APIRouter())


def test_proxy_mode_needs_no_oidc(tmp_path):
    cfg = cconfig.load(env(tmp_path, DEVVY_COMPANY_AUTH="proxy", DEVVY_OIDC_ISSUER=None, DEVVY_OIDC_CLIENT_ID=None,
                           DEVVY_COMPANY_TRUSTED_PROXIES="127.0.0.1,172.18.0.0/16"))
    assert cfg.proxy_trusted("172.18.0.5") and cfg.proxy_trusted("127.0.0.1") and not cfg.proxy_trusted("10.0.0.1")


# ------------------------------------------------------------------ the front door

def test_no_session_is_401_and_unknown_areas_are_404(tmp_path):
    _, c = make(tmp_path, MockIdP())
    assert c.get("/api/").status_code == 200
    assert c.get("/api/company/info").json()["auth"] == "oidc"
    for path in ["/api/studio/toolhost/tools", "/api/studio/store", "/api/company/me", "/api/company/secrets"]:
        r = c.get(path)
        assert r.status_code == 401, path
        assert r.json()["detail"]["code"] == "signin"
    for path in ["/api/docker/containers", "/api/studio/secrets", "/api/engine/status", "/mcp", "/docs", "/openapi.json",
                 "/api/studio/store/compact", "/api/collections/list", "/api/studio/db/x"]:
        assert c.get(path).status_code == 404, path
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/api/studio/http/ws"):
            pass


# ------------------------------------------------------------------ OIDC

@pytest.mark.parametrize("alg", ["RS256", "ES256"])
def test_oidc_sign_in_with_pkce_sets_a_safe_cookie(tmp_path, alg):
    idp = MockIdP(alg)
    srv, c = make(tmp_path, idp)
    r = sign_in(c, idp)
    assert r.status_code == 303 and r.headers["location"] == "/app"
    cookie = [v for k, v in r.headers.multi_items() if k == "set-cookie" and v.startswith("__Host-devvy_session=")][0]
    low = cookie.lower()
    assert "httponly" in low and "secure" in low and "samesite=lax" in low and "path=/" in low
    assert idp.token_calls[-1]["code_verifier"]  # PKCE verifier sent, and the mock checked it
    me = c.get("/api/company/me").json()
    assert me["user"]["email"] == "alice@corp.test" and me["kind"] == "cookie" and me["csrf"]
    # Only a digest of the session id is stored.
    token = cookie.split(";")[0].split("=", 1)[1]
    assert not srv.db.one("SELECT 1 FROM sessions WHERE digest=?", (token,))


@pytest.mark.parametrize("bad", [
    {"nonce": "other"}, {"aud": "another-app"}, {"iss": "https://evil.test"}, {"exp": int(time.time()) - 3600},
    {"email_verified": False}, {"sign_with_other_key": True},
])
def test_bad_id_tokens_sign_nobody_in(tmp_path, bad):
    idp = MockIdP()
    _, c = make(tmp_path, idp)
    r = c.get("/api/company/auth/login", follow_redirects=False)
    q = {k: v[0] for k, v in parse_qs(urlsplit(r.headers["location"]).query).items()}
    claims = idp.claims(q["nonce"], **{k: v for k, v in bad.items() if k != "sign_with_other_key"})
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048) if bad.get("sign_with_other_key") else None
    idp.codes["c"] = (q["code_challenge"], idp.sign(claims, key=other))
    r = c.get(f"/api/company/auth/callback?code=c&state={q['state']}", follow_redirects=False)
    assert r.status_code == 403
    assert c.get("/api/company/me").status_code == 401


def test_callback_needs_the_same_browser_and_is_single_use(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp)
    r = c.get("/api/company/auth/login", follow_redirects=False)
    q = {k: v[0] for k, v in parse_qs(urlsplit(r.headers["location"]).query).items()}
    idp.codes["c"] = (q["code_challenge"], idp.sign(idp.claims(q["nonce"])))
    other = TestClient(c.app, base_url=BASE)  # another browser: no login cookie
    assert other.get(f"/api/company/auth/callback?code=c&state={q['state']}", follow_redirects=False).status_code == 400
    assert c.get(f"/api/company/auth/callback?code=c&state={q['state']}", follow_redirects=False).status_code == 303
    assert c.get(f"/api/company/auth/callback?code=c&state={q['state']}", follow_redirects=False).status_code == 400


def test_open_redirects_are_refused(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp)
    for ret in ["https://evil.test/", "//evil.test", "/\\evil.test"]:
        r = c.get("/api/company/auth/login", params={"return": ret}, follow_redirects=False)
        q = {k: v[0] for k, v in parse_qs(urlsplit(r.headers["location"]).query).items()}
        idp.codes["c"] = (q["code_challenge"], idp.sign(idp.claims(q["nonce"])))
        assert c.get(f"/api/company/auth/callback?code=c&state={q['state']}", follow_redirects=False).headers["location"] == "/"


def test_allowed_domains(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp, DEVVY_COMPANY_ALLOWED_DOMAINS="corp.test")
    assert sign_in(c, idp, email="eve@other.test").status_code == 403
    assert sign_in(c, idp).status_code == 303


def test_csrf_and_origin_for_cookie_sessions_and_sign_out(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp)
    sign_in(c, idp)
    body = {"value": "s3cret"}
    assert c.put("/api/company/secrets/API_TOKEN", json=body).json()["detail"]["code"] == "csrf"
    assert c.put("/api/company/secrets/API_TOKEN", json=body, headers={"X-Devvy-CSRF": "wrong"}).status_code == 403
    tok = csrf(c)
    assert c.put("/api/company/secrets/API_TOKEN", json=body, headers={"X-Devvy-CSRF": tok, "Origin": "https://evil.test"}).status_code == 403
    assert c.put("/api/company/secrets/API_TOKEN", json=body, headers={"X-Devvy-CSRF": tok, "Origin": BASE}).status_code == 200
    assert c.post("/api/company/logout", headers={"X-Devvy-CSRF": tok}).status_code == 200
    assert c.get("/api/company/me").status_code == 401


def test_session_expiry(tmp_path):
    idp, clock = MockIdP(), Clock()
    idp.clock = clock
    _, c = make(tmp_path, idp, clock=clock, DEVVY_COMPANY_SESSION_HOURS="1")
    sign_in(c, idp)
    assert c.get("/api/company/me").status_code == 200
    clock.t += 3601
    assert c.get("/api/company/me").status_code == 401


# ------------------------------------------------------------------ desktop and VS Code

def device_sign_in(c, idp, client="vscode"):
    start = c.post("/api/company/auth/device", json={"client": client}).json()
    assert start["verification_uri_complete"].startswith(f"{BASE}/api/company/auth/device/verify?code=")
    assert c.post("/api/company/auth/token", json={"device_code": start["device_code"]}).json()["error"] in ("authorization_pending", "slow_down")
    # The browser: not signed in yet, so it goes to sign-in first and comes back.
    browser = TestClient(c.app, base_url=BASE)
    r = browser.get(f"/api/company/auth/device/verify?code={start['user_code']}", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/api/company/auth/login?return=")
    r = sign_in(browser, idp)
    assert r.status_code == 303, r.text
    page = browser.get(f"/api/company/auth/device/verify?code={start['user_code']}", follow_redirects=False).text
    assert start["user_code"] in page, page
    form_csrf = page.split("name=csrf value='")[1].split("'")[0]
    bad = browser.post("/api/company/auth/device/approve", data={"code": start["user_code"], "csrf": "x", "action": "allow"})
    assert bad.status_code == 403
    ok = browser.post("/api/company/auth/device/approve", data={"code": start["user_code"], "csrf": form_csrf, "action": "allow"})
    assert ok.status_code == 200
    tok = c.post("/api/company/auth/token", json={"device_code": start["device_code"]}).json()
    assert tok["token_type"] == "Bearer" and tok["user"]["email"] == "alice@corp.test"
    # Single use.
    assert c.post("/api/company/auth/token", json={"device_code": start["device_code"]}).json()["error"] == "expired_token"
    return tok


def test_device_sign_in_gives_a_bearer_token_that_expires_and_refreshes(tmp_path):
    idp, clock = MockIdP(), Clock()
    idp.clock = clock
    _, c = make(tmp_path, idp, clock=clock, DEVVY_COMPANY_TOKEN_MINUTES="10", DEVVY_COMPANY_TOKEN_MAX_DAYS="1")
    tok = device_sign_in(c, idp)
    app = TestClient(c.app, base_url=BASE)
    auth = {"Authorization": f"Bearer {tok['access_token']}"}
    me = app.get("/api/company/me", headers=auth).json()
    assert me["kind"] == "token" and me["csrf"] is None
    # Bearer requests need no CSRF token (a browser never sends them on its own).
    assert app.put("/api/company/secrets/X", json={"value": "1"}, headers=auth).status_code == 200
    assert app.get("/api/company/me", headers={"Authorization": "Bearer nope"}).status_code == 401
    clock.t += 9 * 60
    new = app.post("/api/company/token/refresh", headers=auth).json()
    assert app.get("/api/company/me", headers=auth).status_code == 401  # the old one is gone
    auth = {"Authorization": f"Bearer {new['access_token']}"}
    clock.t += 11 * 60
    assert app.get("/api/company/me", headers=auth).status_code == 401  # expired
    # Refresh only within DEVVY_COMPANY_TOKEN_MAX_DAYS of the sign-in.
    tok = device_sign_in(c, idp)
    clock.t += 86400 + 60
    assert app.post("/api/company/token/refresh", headers={"Authorization": f"Bearer {tok['access_token']}"}).status_code == 401


def test_denied_device_sign_in(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp)
    start = c.post("/api/company/auth/device", json={"client": "desktop"}).json()
    browser = TestClient(c.app, base_url=BASE)
    sign_in(browser, idp)
    page = browser.get(f"/api/company/auth/device/verify?code={start['user_code']}").text
    form_csrf = page.split("name=csrf value='")[1].split("'")[0]
    browser.post("/api/company/auth/device/approve", data={"code": start["user_code"], "csrf": form_csrf, "action": "deny"})
    assert c.post("/api/company/auth/token", json={"device_code": start["device_code"]}).json()["error"] == "access_denied"


# ------------------------------------------------------------------ reverse proxy

def test_reverse_proxy_header_only_from_the_trusted_proxy(tmp_path):
    over = dict(DEVVY_COMPANY_AUTH="proxy", DEVVY_OIDC_ISSUER=None, DEVVY_OIDC_CLIENT_ID=None)
    hdr = {"X-Forwarded-User": "bob", "X-Forwarded-Email": "bob@corp.test", "X-Forwarded-Groups": "staff,noc"}
    _, local = make(tmp_path, peer="127.0.0.1", **over)
    me = local.get("/api/company/me", headers=hdr).json()
    assert me["user"]["email"] == "bob@corp.test" and me["kind"] == "proxy"
    # CSRF: the browser sends the proxy's cookie on its own, so changes need the custom header.
    assert local.put("/api/company/secrets/A", json={"value": "1"}, headers=hdr).status_code == 403
    assert local.put("/api/company/secrets/A", json={"value": "1"}, headers={**hdr, "X-Devvy-CSRF": "1"}).status_code == 200
    _, remote = make(tmp_path, peer="198.51.100.7", **over)
    assert remote.get("/api/company/me", headers=hdr).status_code == 401


def test_proxy_header_is_ignored_in_oidc_mode(tmp_path):
    _, c = make(tmp_path, MockIdP(), peer="127.0.0.1")
    assert c.get("/api/company/me", headers={"X-Forwarded-User": "bob", "X-Forwarded-Email": "admin@corp.test"}).status_code == 401


# ------------------------------------------------------------------ roles and tools

def roles_file(tmp_path):
    p = tmp_path / "roles.json"
    p.write_text(json.dumps({"roles": [
        {"id": "admin", "admin": True, "users": ["admin@corp.test"], "areas": ["*"], "tools": ["*"]},
        {"id": "noc", "groups": ["noc"], "areas": ["net"], "tools": ["*"]},
        {"id": "everyone", "default": True, "tools": ["demo", "who"]},
    ]}))
    return str(p)


def tool_dir(tmp_path, manifest, files):
    d = tmp_path / f"tool-{manifest['id']}"
    d.mkdir()
    (d / "devvy-tool.json").write_text(json.dumps(manifest))
    for name, text in files.items():
        (d / name).write_text(text)
    return d


def admin_client(tmp_path, idp, **over):
    srv, c = make(tmp_path, idp, DEVVY_COMPANY_ROLES=roles_file(tmp_path), **over)
    admin = TestClient(c.app, base_url=BASE)
    sign_in(admin, idp, sub="admin-1", email="admin@corp.test")
    return srv, c, admin


def add_tool(admin, path):
    h = {"X-Devvy-CSRF": csrf(admin)}
    r = admin.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(path)}}, headers=h)
    assert r.status_code == 200, r.text
    t = r.json()["tool"]
    assert admin.post(f"/api/studio/toolhost/tools/{t['id']}/trust", json={"fingerprint": t["fingerprint"]}, headers=h).status_code == 200
    return t


PY = "python3" if POSIX else "python"
WHO = ("import json,os,sys,pathlib\nreq=json.load(sys.stdin)\nhome=os.environ.get('HOME','')\n"
       "pathlib.Path(home,'mine.txt').write_text(req['inputs'].get('text',''))\n"
       "print(json.dumps({'outputs': {'home': home, 'files': sorted(os.listdir(home)), 'token': os.environ.get('API_TOKEN','-'),"
       " 'key': os.environ.get('DEVVY_COMPANY_SECRET_KEY','-'), 'oidc': os.environ.get('DEVVY_OIDC_CLIENT_SECRET','-')}}))")


def test_roles_areas_admin_routes_and_tool_access(tmp_path, monkeypatch):
    idp = MockIdP()
    _, c, admin = admin_client(tmp_path, idp)
    sign_in(c, idp)  # alice: everyone (staff)
    assert c.get("/api/studio/net/ping").status_code == 403
    noc = TestClient(c.app, base_url=BASE)
    sign_in(noc, idp, sub="carol", email="carol@corp.test", groups=["noc"])
    assert noc.get("/api/studio/net/ping").json() == {"pong": True}
    assert admin.get("/api/studio/net/ping").status_code == 200
    # Adding tools is for admins.
    d = tool_dir(tmp_path, {"manifestVersion": 2, "id": "who", "name": "Who", "version": "1.0.0", "backend": {"type": "command", "command": [PY, "main.py"]}}, {"main.py": WHO})
    assert c.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(d)}}, headers={"X-Devvy-CSRF": csrf(c)}).status_code == 403
    add_tool(admin, d)
    other = tool_dir(tmp_path, {"manifestVersion": 2, "id": "secret-tool", "name": "S", "version": "1.0.0", "backend": {"type": "command", "command": [PY, "main.py"]}}, {"main.py": WHO})
    add_tool(admin, other)
    noc_only = tool_dir(tmp_path, {"manifestVersion": 2, "id": "demo", "name": "D", "version": "1.0.0", "access": {"roles": ["noc"]},
                                   "backend": {"type": "command", "command": [PY, "main.py"]}}, {"main.py": WHO})
    add_tool(admin, noc_only)
    ids = {t["id"] for t in c.get("/api/studio/toolhost/tools").json()["tools"]}
    assert ids == {"who"}  # secret-tool: not in the role; demo: the manifest limits it to noc
    assert {t["id"] for t in noc.get("/api/studio/toolhost/tools").json()["tools"]} == {"who", "demo", "secret-tool"}
    h = {"X-Devvy-CSRF": csrf(c)}
    assert c.post("/api/studio/toolhost/tools/secret-tool/run", json={}, headers=h).status_code == 403
    assert c.get("/api/studio/toolhost/tools/secret-tool").status_code == 403
    assert c.post("/api/studio/toolhost/tools/who/trust", json={"fingerprint": "x"}, headers=h).status_code == 403


@pytest.mark.skipif(not POSIX, reason="POSIX shell and HOME")
def test_tool_runs_are_isolated_get_server_secrets_and_are_audited(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_COMPANY_SECRET_KEY", KEY)
    monkeypatch.setenv("DEVVY_OIDC_CLIENT_SECRET", "idp-secret")
    idp = MockIdP()
    srv, c, admin = admin_client(tmp_path, idp)
    sign_in(c, idp)
    d = tool_dir(tmp_path, {"manifestVersion": 2, "id": "who", "name": "Who", "version": "1.0.0",
                            "backend": {"type": "command", "command": [PY, "main.py"], "timeoutSeconds": 600, "memoryMB": 8000,
                                        "secrets": [{"name": "API_TOKEN", "variable": "apiToken", "required": True}]}}, {"main.py": WHO})
    add_tool(admin, d)
    h = {"X-Devvy-CSRF": csrf(c)}
    r = c.post("/api/studio/toolhost/tools/who/run", json={"inputs": {"text": "alice-private"}}, headers=h)
    assert r.status_code == 400 and r.json()["detail"]["code"] == "secrets"
    # An organisation secret set by the admin; then the person's own one wins.
    assert c.put("/api/company/org-secrets/apiToken", json={"value": "org"}, headers=h).status_code == 403
    assert admin.put("/api/company/org-secrets/apiToken", json={"value": "org"}, headers={"X-Devvy-CSRF": csrf(admin)}).status_code == 200
    out = c.post("/api/studio/toolhost/tools/who/run", json={"inputs": {"text": "alice-private"}}, headers=h).json()["outputs"]
    assert out["token"] == "org"
    c.put("/api/company/secrets/apiToken", json={"value": "alices"}, headers=h)
    out1 = c.post("/api/studio/toolhost/tools/who/run", json={"inputs": {"text": "alice-private"}}, headers=h).json()["outputs"]
    assert out1["token"] == "alices" and out1["key"] == "-" and out1["oidc"] == "-"
    # Each run has a fresh HOME of its own, gone afterwards: the next run sees nothing of the last.
    out2 = admin.post("/api/studio/toolhost/tools/who/run", json={"inputs": {"text": "admin"}}, headers={"X-Devvy-CSRF": csrf(admin)}).json()["outputs"]
    assert out1["home"] != out2["home"] and out2["files"] == ["mine.txt"] and not Path(out1["home"]).exists()
    assert out2["token"] == "org"
    # The audit log has who ran what, never inputs or secrets.
    entries = admin.get("/api/company/admin/audit").json()["entries"]
    runs = [e for e in entries if e["action"] == "run"]
    assert {e["email"] for e in runs} >= {"alice@corp.test", "admin@corp.test"} and all(e["target"] == "who" for e in runs)
    dump = json.dumps(entries) + json.dumps(srv.db.all("SELECT * FROM audit"))
    assert "alice-private" not in dump and "alices" not in dump
    assert c.get("/api/company/admin/audit").status_code == 403


def test_per_user_run_limits(tmp_path):
    from fastapi import HTTPException
    from company import runs
    _, _ = make(tmp_path, MockIdP(), DEVVY_COMPANY_MAX_RUNS_PER_USER="1", DEVVY_COMPANY_MAX_RUNS="2")
    with runs.slot("a"):
        with pytest.raises(HTTPException) as e:
            with runs.slot("a"):
                pass
        assert e.value.status_code == 429
        with runs.slot("b"):
            with pytest.raises(HTTPException):
                with runs.slot("c"):
                    pass
    with runs.slot("a"):
        pass


def test_run_limits_lower_the_manifest(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(toolhost, "run_command", lambda m, root, body, files, s, isolate=False: seen.update(b=m["backend"], isolate=isolate) or {"outputs": {}})
    monkeypatch.setattr(toolhost, "load", lambda tid: ({"id": tid, "backend": {"type": "command", "command": ["x"], "timeoutSeconds": 600, "memoryMB": 8000}}, Path("."), {}))
    monkeypatch.setattr(toolhost, "_trusted", lambda: {"t": toolhost.fingerprint({"id": "t", "backend": {"type": "command", "command": ["x"], "timeoutSeconds": 600, "memoryMB": 8000}})})
    toolhost.run_tool("t", {}, {}, caps={"timeoutSeconds": 30, "memoryMB": 256})
    assert seen["b"]["timeoutSeconds"] == 30 and seen["b"]["memoryMB"] == 256 and seen["isolate"] is True


# ------------------------------------------------------------------ saved data and secrets

def test_saved_data_is_per_user_newer_wins_and_can_be_removed(tmp_path):
    idp = MockIdP()
    _, a = make(tmp_path, idp)
    sign_in(a, idp)
    b = TestClient(a.app, base_url=BASE)
    sign_in(b, idp, sub="bob", email="bob@corp.test")
    ha, hb = {"X-Devvy-CSRF": csrf(a)}, {"X-Devvy-CSRF": csrf(b)}
    item = {"ns": "ls", "key": "devvy-studio", "value": '{"favorites":["json"]}', "updated": 1000}
    assert a.post("/api/studio/store", json={"items": [item]}, headers=ha).json()["saved"] == 1
    assert b.get("/api/studio/store").json()["items"] == []
    assert a.post("/api/studio/store", json={"items": [{**item, "value": "old", "updated": 999}]}, headers=ha).json()["saved"] == 0
    assert a.get("/api/studio/store?since=0").json()["items"][0]["value"] == item["value"]
    assert a.post("/api/studio/store", json={"items": [{**item, "value": None, "updated": 1001}]}, headers=ha).json()["saved"] == 1
    assert a.get("/api/studio/store").json()["items"][0]["value"] is None  # a tombstone
    b.post("/api/studio/store", json={"items": [item]}, headers=hb)
    b.put("/api/company/secrets/apiToken", json={"value": "bobs"}, headers=hb)
    assert b.delete("/api/company/me/data", headers=hb).status_code == 200
    assert b.get("/api/company/me").status_code == 401  # signed out everywhere
    sign_in(b, idp, sub="bob", email="bob@corp.test")
    assert b.get("/api/studio/store").json()["items"] == [] and b.get("/api/company/secrets").json()["user"] == []


def test_store_quota(tmp_path):
    idp = MockIdP()
    _, a = make(tmp_path, idp, DEVVY_COMPANY_USER_QUOTA_MB="1")
    sign_in(a, idp)
    h = {"X-Devvy-CSRF": csrf(a)}
    big = "x" * (700 * 1024)
    assert a.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy-a", "value": big, "updated": 1}]}, headers=h).status_code == 200
    r = a.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy-b", "value": big, "updated": 1}]}, headers=h)
    assert r.status_code == 413 and r.json()["detail"]["code"] == "quota"


def test_secrets_are_encrypted_never_returned_and_bound_to_their_owner(tmp_path):
    idp = MockIdP()
    srv, c = make(tmp_path, idp)
    sign_in(c, idp)
    h = {"X-Devvy-CSRF": csrf(c)}
    c.put("/api/company/secrets/apiToken", json={"value": "plain-text-value"}, headers=h)
    listed = c.get("/api/company/secrets").json()
    assert [s["name"] for s in listed["user"]] == ["apiToken"] and "plain-text-value" not in json.dumps(listed)
    raw = (tmp_path / "company" / "company.db").read_bytes()
    assert b"plain-text-value" not in raw
    from company.routes import secret_values
    uid = c.get("/api/company/me").json()["user"]["id"]
    assert secret_values(uid, ["apiToken"])["user"] == {"apiToken": "plain-text-value"}
    # A blob moved to another user does not open (the owner is bound into the encryption).
    srv.db.run("UPDATE secrets SET owner='u_other' WHERE owner=?", (uid,))
    assert secret_values("u_other", ["apiToken"])["user"] == {}
    assert c.put("/api/company/secrets/..%2Fx", json={"value": "1"}, headers=h).status_code in (400, 404)


def test_rate_limit_per_user(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp, DEVVY_COMPANY_REQUESTS_PER_MINUTE="10")
    sign_in(c, idp)
    codes = [c.get("/api/company/me").status_code for _ in range(12)]
    assert codes[:10] == [200] * 10 and codes[-1] == 429


def test_body_limit(tmp_path):
    idp = MockIdP()
    _, c = make(tmp_path, idp, DEVVY_COMPANY_MAX_UPLOAD_MB="1")
    sign_in(c, idp)
    r = c.post("/api/studio/store", content=b"x" * (1024 * 1024 + 1), headers={"X-Devvy-CSRF": csrf(c), "Content-Type": "application/json"})
    assert r.status_code == 413


# ------------------------------------------------------------------ network and environment

def test_http_client_may_reach_the_company_network_but_never_loopback_or_metadata(monkeypatch):
    monkeypatch.setenv("DEVVY_COMPANY_SERVER", "1")
    assert outbound.restricted({})
    assert not outbound.blocked_ip("10.1.2.3") and not outbound.blocked_ip("192.168.0.10")
    for ip in ["127.0.0.1", "169.254.169.254", "::1", "0.0.0.0", "224.0.0.1", "fd00:ec2::254"]:
        assert outbound.blocked_ip(ip), ip
    monkeypatch.setenv("DEVVY_COMPANY_PRIVATE_NETWORK", "0")
    assert outbound.blocked_ip("10.1.2.3")


def test_company_settings_never_reach_programs(monkeypatch):
    from studio.exec_routes import child_env
    monkeypatch.setenv("DEVVY_COMPANY_SECRET_KEY", "k")
    monkeypatch.setenv("DEVVY_OIDC_CLIENT_SECRET", "s")
    monkeypatch.setenv("DEVVY_COMPANY_URL", "https://x")
    env_ = child_env()
    assert not any(k.startswith(("DEVVY_COMPANY_", "DEVVY_OIDC_")) for k in env_)


def test_migrations_are_recorded(tmp_path):
    from company.db import MIGRATIONS, Database
    db = Database(tmp_path / "x.db")
    assert db.one("PRAGMA user_version")[0] == len(MIGRATIONS)
    db.close()
    assert Database(tmp_path / "x.db").migrate() == len(MIGRATIONS)  # opening again changes nothing


# ------------------------------------------------------------------ the whole server

SERVER_CHECK = """
from fastapi.testclient import TestClient
import server
c = TestClient(server.app, base_url='https://devvy.test')
pre = lambda o: c.options('/api/company/me', headers={'Origin': o, 'Access-Control-Request-Method': 'GET'}).headers.get('access-control-allow-origin')
print(c.get('/api/').status_code, c.get('/api/studio/toolhost/tools').status_code, c.get('/api/engine/status').status_code,
      c.post('/mcp', json={}).status_code, c.get('/api/docker/containers').status_code, c.get('/api/company/info').status_code,
      pre('https://evil.test'), pre('https://devvy.test'), pre('vscode-webview://abc123'))
"""


def _server_env(tmp_path, **over):
    e = {k: v for k, v in os.environ.items() if not k.startswith(("DEVVY_", "CORS_"))}
    e.update(env(tmp_path, **over))
    e["DEVVY_DATA_DIR"] = str(tmp_path / "data")
    return {k: v for k, v in e.items() if v is not None}


def test_the_server_starts_in_company_mode_only_with_sign_in(tmp_path):
    import subprocess
    root = Path(__file__).resolve().parent.parent
    bad = subprocess.run([sys.executable, "-c", "import server"], cwd=root, env=_server_env(tmp_path, DEVVY_COMPANY_AUTH=None),
                         capture_output=True, text=True, timeout=300)
    assert bad.returncode != 0 and "never runs without sign-in" in bad.stderr
    ok = subprocess.run([sys.executable, "-c", SERVER_CHECK], cwd=root, env=_server_env(tmp_path), capture_output=True, text=True, timeout=300)
    assert ok.returncode == 0, ok.stderr[-3000:]
    assert ok.stdout.split()[-9:] == ["200", "401", "404", "404", "404", "200", "None", "https://devvy.test", "vscode-webview://abc123"]
