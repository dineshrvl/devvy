"""Company server routes (/api/company/*): sign-in, the signed-in user, their secrets and data, admin.

    GET    /company/info                     open: {company, name, auth, signIn}
    GET    /company/auth/login?return=/x     open: to the identity provider (OIDC), or back (proxy)
    GET    /company/auth/callback            open: the provider's answer; sets the session cookie
    POST   /company/auth/device              open: {client} -> {device_code, user_code, verification_uri[_complete], interval, expires_in}
    GET    /company/auth/device/verify?code  the page where the person allows a desktop app or VS Code
    POST   /company/auth/device/approve      that page's form (signed in; checks its own CSRF field)
    POST   /company/auth/token               open: {device_code} -> {access_token, expires_in, user} | {error}
    GET    /company/me                       {user, access, csrf (cookie sessions), expires}
    POST   /company/logout                   ends this session (cookie or token)
    POST   /company/token/refresh            a bearer token for a new one, until DEVVY_COMPANY_TOKEN_MAX_DAYS after sign-in
    GET    /company/secrets                  {user: [{name, updated}], org: [{name, updated}]}  (names only)
    PUT    /company/secrets/{name}           {value}            DELETE /company/secrets/{name}
    PUT    /company/org-secrets/{name}       admin: {value}     DELETE /company/org-secrets/{name}
    DELETE /company/me/data                  remove everything the server keeps for this user, and sign out everywhere
    GET    /company/admin/audit?limit=       admin: the audit log

Device sign-in (desktop app, VS Code; RFC 8628 in spirit): the app asks for a code, opens
verification_uri_complete in the browser, and polls /auth/token. The person signs in in the browser
(OIDC or the proxy), sees the same code as the app and allows it; the app then gets a short-lived
bearer token (DEVVY_COMPANY_TOKEN_MINUTES) and keeps it in the OS keychain.
"""
from __future__ import annotations

import html
import re
import secrets as pysecrets
from typing import Any, Dict, Optional
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from . import server, user_of
from .oidc import OidcError, identity, pkce_pair

router = APIRouter(prefix="/company", tags=["company"])

SECRET_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_.-]{0,99}$")
MAX_SECRET = 64 * 1024
LOGIN_S = 600
DEVICE_S = 600
DEVICE_INTERVAL = 2
CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ"


def _public_user(u: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": u["id"], "email": u["email"], "name": u["name"]}


def _safe_return(r: Optional[str]) -> str:
    """Only a path on this server: never another site (no open redirect)."""
    r = (r or "/").strip()
    if not r.startswith("/") or r.startswith("//") or r.startswith("/\\") or "\n" in r or "\r" in r:
        return "/"
    return r[:2000]


def _page(title: str, body: str, status: int = 200) -> HTMLResponse:
    return HTMLResponse(
        f"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>{html.escape(title)}</title>"
        "<style>body{font:15px system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1b1f1d}"
        "code{font-size:1.6rem;letter-spacing:.15em}button{font:inherit;padding:.5rem 1rem;margin-right:.5rem}</style>"
        f"<h1>{html.escape(title)}</h1>{body}", status_code=status,
        headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
                 "X-Frame-Options": "DENY", "Cache-Control": "no-store"})


@router.get("/info")
async def info():
    srv = server()
    return {"company": True, "name": srv.cfg.name, "auth": srv.cfg.auth, "signIn": "/api/company/auth/login",
            "device": True, "fileAreas": list(srv.cfg.file_areas)}


# ---------------------------------------------------------------------------------------------- sign-in

def _session_cookie(resp, srv, token: str, max_age: int) -> None:
    resp.set_cookie(srv.cfg.cookie_name, token, max_age=max_age, path="/", secure=srv.cfg.secure, httponly=True, samesite="lax")


@router.get("/auth/login")
async def login(request: Request):
    srv = server()
    ret = _safe_return(request.query_params.get("return"))
    if srv.cfg.auth == "proxy":
        # The proxy signed the person in before this request arrived; nothing to do but go back.
        if not request.scope.get("devvy_user"):
            raise HTTPException(401, "The reverse proxy did not say who you are. Check its configuration.")
        return RedirectResponse(ret, status_code=303)
    verifier, challenge = pkce_pair()
    state, nonce = pysecrets.token_urlsafe(24), pysecrets.token_urlsafe(24)
    try:
        url = await srv.provider.authorize_url(state, nonce, challenge)
    except OidcError as e:
        return _page("Sign-in is not available", f"<p>{html.escape(str(e))}</p>", 502)
    srv.db.run("INSERT INTO logins (state, verifier, nonce, return_to, expires) VALUES (?,?,?,?,?)",
               (state, verifier, nonce, ret, srv.clock() + LOGIN_S))
    resp = RedirectResponse(url, status_code=302)
    # Binds the sign-in to this browser: the callback must come back to the browser that started it.
    resp.set_cookie(srv.cfg.login_cookie, state, max_age=LOGIN_S, path="/", secure=srv.cfg.secure, httponly=True, samesite="lax")
    return resp


@router.get("/auth/callback")
async def callback(request: Request):
    srv = server()
    if srv.cfg.auth != "oidc":
        raise HTTPException(404, "Not found")
    q = request.query_params
    if q.get("error"):
        return _page("Sign-in was not completed", f"<p>The identity provider said: {html.escape(q.get('error_description') or q['error'])}</p>", 400)
    state, code = q.get("state") or "", q.get("code") or ""
    cookie_state = request.cookies.get(srv.cfg.login_cookie) or ""
    row = srv.db.one("SELECT verifier, nonce, return_to, expires FROM logins WHERE state=?", (state,))
    if not state or not code or not row or not pysecrets.compare_digest(cookie_state, state):
        return _page("Sign-in expired", "<p>This sign-in link is not valid in this browser. <a href='/api/company/auth/login'>Sign in again</a>.</p>", 400)
    srv.db.run("DELETE FROM logins WHERE state=?", (state,))  # single use
    if row[3] < srv.clock():
        return _page("Sign-in expired", "<p>It took too long. <a href='/api/company/auth/login'>Sign in again</a>.</p>", 400)
    try:
        tokens = await srv.provider.exchange(code, row[0])
        who = identity(await srv.provider.verify(tokens["id_token"], row[1]), srv.cfg.groups_claim)
    except OidcError as e:
        srv.db.audit("signin", None, status="refused", ip=srv.ip(request.scope))
        return _page("Sign-in failed", f"<p>{html.escape(str(e))}</p>", 403)
    if not srv.domain_ok(who["email"]):
        srv.db.audit("signin", {"email": who["email"]}, status="domain", ip=srv.ip(request.scope))
        return _page("Not allowed", "<p>Your account's domain may not use this server.</p>", 403)
    uid = srv.db.upsert_user(who["subject"], who["email"], who["name"], who["groups"])
    s = srv.new_session(uid, "cookie", "web")
    srv.db.audit("signin", srv.db.user(uid), status="ok", ip=srv.ip(request.scope))
    resp = RedirectResponse(row[2], status_code=303)
    _session_cookie(resp, srv, s["token"], s["expires_in"])
    resp.delete_cookie(srv.cfg.login_cookie, path="/", secure=srv.cfg.secure, httponly=True, samesite="lax")
    return resp


class DeviceStart(BaseModel):
    client: str = Field("app", max_length=40)


@router.post("/auth/device")
async def device_start(body: DeviceStart):
    srv = server()
    device_code = pysecrets.token_urlsafe(32)
    raw = "".join(pysecrets.choice(CODE_ALPHABET) for _ in range(8))
    user_code = f"{raw[:4]}-{raw[4:]}"
    client = re.sub(r"[^\w .-]", "", body.client)[:40] or "app"
    srv.db.run("INSERT INTO devices (digest, user_code, client, status, expires) VALUES (?,?,?,?,?)",
               (srv.keys.digest(device_code), user_code, client, "pending", srv.clock() + DEVICE_S))
    uri = f"{srv.cfg.base_url}/api/company/auth/device/verify"
    return {"device_code": device_code, "user_code": user_code, "verification_uri": uri,
            "verification_uri_complete": f"{uri}?code={quote(user_code)}", "interval": DEVICE_INTERVAL, "expires_in": DEVICE_S}


def _device_by_code(srv, code: str):
    return srv.db.one("SELECT digest, client, status, expires FROM devices WHERE user_code=?", ((code or "").strip().upper(),))


def _form_csrf(srv, user, code: str) -> str:
    """The approve form's CSRF field: tied to this user's session (or, behind a proxy, to the user) and the code."""
    return srv.keys.digest(f"device-approve|{user['id']}|{user.get('session', '')}|{code}")


@router.get("/auth/device/verify")
async def device_verify(request: Request, code: str = ""):
    srv = server()
    user = request.scope.get("devvy_user")
    code = (code or "").strip().upper()
    if not user or user["kind"] == "token":
        back = f"/api/company/auth/device/verify?code={quote(code)}"
        return RedirectResponse(f"/api/company/auth/login?return={quote(back, safe='')}", status_code=303)
    row = _device_by_code(srv, code)
    if not row or row[2] != "pending" or row[3] < srv.clock():
        return _page("Code not valid", "<p>This code has expired or was already used. Start the sign-in again in the app.</p>", 400)
    who = html.escape(user["email"] or user["name"])
    return _page("Sign in a Devvy app?", (
        f"<p>Signed in as <b>{who}</b>. An app ({html.escape(row[1])}) asks to use {html.escape(srv.cfg.name)} as you.</p>"
        f"<p>Check that the app shows this code:</p><p><code>{html.escape(code)}</code></p>"
        "<form method=post action='/api/company/auth/device/approve'>"
        f"<input type=hidden name=code value='{html.escape(code)}'><input type=hidden name=csrf value='{_form_csrf(srv, user, code)}'>"
        "<button name=action value=allow>Allow</button><button name=action value=deny>Deny</button></form>"
        "<p>Only allow it if you started this sign-in yourself.</p>"))


@router.post("/auth/device/approve")
async def device_approve(request: Request):
    srv = server()
    user = request.scope.get("devvy_user")
    if not user or user["kind"] == "token":
        raise HTTPException(401, "Sign in first.")
    form = dict((await request.form()).items())
    code = str(form.get("code") or "").strip().upper()
    if not pysecrets.compare_digest(str(form.get("csrf") or ""), _form_csrf(srv, user, code)):
        return _page("Not allowed", "<p>This form has expired. Open the link from the app again.</p>", 403)
    row = _device_by_code(srv, code)
    if not row or row[2] != "pending" or row[3] < srv.clock():
        return _page("Code not valid", "<p>This code has expired or was already used.</p>", 400)
    allow = form.get("action") == "allow"
    srv.db.run("UPDATE devices SET status=?, user_id=? WHERE digest=?", ("approved" if allow else "denied", user["id"], row[0]))
    srv.db.audit("device-approve", user, target=row[1], status="allowed" if allow else "denied", ip=srv.ip(request.scope))
    return _page("Done" if allow else "Denied", "<p>You can close this window and go back to the app.</p>" if allow else "<p>The app was not signed in.</p>")


class DeviceToken(BaseModel):
    device_code: str = Field(..., max_length=200)


@router.post("/auth/token")
async def device_token(body: DeviceToken, request: Request):
    srv = server()
    d = srv.keys.digest(body.device_code)
    row = srv.db.one("SELECT status, user_id, expires, polled, client FROM devices WHERE digest=?", (d,))
    now = srv.clock()
    if not row or row[2] < now:
        return JSONResponse({"error": "expired_token"}, status_code=400)
    if row[0] == "denied":
        srv.db.run("DELETE FROM devices WHERE digest=?", (d,))
        return JSONResponse({"error": "access_denied"}, status_code=400)
    if row[0] == "pending":
        slow = now - row[3] < DEVICE_INTERVAL * 0.5
        srv.db.run("UPDATE devices SET polled=? WHERE digest=?", (now, d))
        return JSONResponse({"error": "slow_down" if slow else "authorization_pending"}, status_code=400)
    srv.db.run("DELETE FROM devices WHERE digest=?", (d,))  # single use
    user = srv.db.user(row[1])
    if not user:
        return JSONResponse({"error": "access_denied"}, status_code=400)
    s = srv.new_session(user["id"], "token", row[4])
    srv.db.audit("token", user, target=row[4], status="issued", ip=srv.ip(request.scope))
    return {"access_token": s["token"], "token_type": "Bearer", "expires_in": s["expires_in"], "user": _public_user(user)}


# ---------------------------------------------------------------------------------------------- the user

@router.get("/me")
async def me(request: Request):
    u = user_of(request)
    return {"user": _public_user(u), "access": u["access"].as_json(), "kind": u["kind"],
            "csrf": u["csrf"] if u["kind"] == "cookie" else None, "expires": u["expires"] or None, "server": server().cfg.name}


@router.post("/logout")
async def logout(request: Request):
    srv = server()
    u = user_of(request)
    if u["session"]:
        srv.end_session(u["session"])
    srv.db.audit("signout", u, target=u["kind"], ip=srv.ip(request.scope))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(srv.cfg.cookie_name, path="/", secure=srv.cfg.secure, httponly=True, samesite="lax")
    return resp


@router.post("/token/refresh")
async def refresh(request: Request):
    srv = server()
    u = user_of(request)
    if u["kind"] != "token":
        raise HTTPException(400, "Only bearer tokens are refreshed.")
    row = srv.db.one("SELECT login_at, client FROM sessions WHERE digest=?", (u["session"],))
    if not row or srv.clock() - row[0] > srv.cfg.token_max_days * 86400:
        srv.end_session(u["session"])
        raise HTTPException(401, {"message": "Sign in again.", "code": "signin"})
    s = srv.new_session(u["id"], "token", row[1], login_at=row[0])
    srv.end_session(u["session"])
    return {"access_token": s["token"], "token_type": "Bearer", "expires_in": s["expires_in"], "user": _public_user(u)}


@router.delete("/me/data")
async def delete_my_data(request: Request):
    """Everything the server keeps for this user: saved data, secrets, sessions. The audit log keeps
    its entries (who ran what, when) until DEVVY_COMPANY_AUDIT_DAYS, as the company's record."""
    srv = server()
    u = user_of(request)

    def go(con):
        con.execute("DELETE FROM app_store WHERE user_id=?", (u["id"],))
        con.execute("DELETE FROM secrets WHERE scope='user' AND owner=?", (u["id"],))
        con.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
        con.execute("DELETE FROM devices WHERE user_id=?", (u["id"],))
    srv.db.tx(go)
    srv.db.audit("data-delete", u, ip=srv.ip(request.scope))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(srv.cfg.cookie_name, path="/", secure=srv.cfg.secure, httponly=True, samesite="lax")
    return resp


# ---------------------------------------------------------------------------------------------- secrets

class SecretValue(BaseModel):
    value: str = Field(..., max_length=MAX_SECRET)


def _check_name(name: str) -> str:
    if not SECRET_NAME.match(name or ""):
        raise HTTPException(400, "Secret names are letters, digits, _ . and -, starting with a letter or _.")
    return name


def _ctx(scope: str, owner: str, name: str) -> str:
    return f"{scope}|{owner}|{name}"


def put_secret(scope: str, owner: str, name: str, value: str) -> None:
    srv = server()
    srv.db.run("INSERT INTO secrets (scope, owner, name, blob, updated) VALUES (?,?,?,?,?) "
               "ON CONFLICT(scope, owner, name) DO UPDATE SET blob=excluded.blob, updated=excluded.updated",
               (scope, owner, name, srv.keys.seal(value, _ctx(scope, owner, name)), srv.clock()))


def secret_values(user_id: str, names) -> Dict[str, Dict[str, str]]:
    """{'user': {name: value}, 'org': {name: value}} for these names. Server-side only: never returned to a client."""
    srv = server()
    out: Dict[str, Dict[str, str]] = {"user": {}, "org": {}}
    names = list(names)
    if not names:
        return out
    marks = ",".join("?" * len(names))
    for scope, owner in (("user", user_id), ("org", "")):
        for name, blob in srv.db.all(f"SELECT name, blob FROM secrets WHERE scope=? AND owner=? AND name IN ({marks})", (scope, owner, *names)):
            try:
                out[scope][name] = srv.keys.open(blob, _ctx(scope, owner, name))
            except Exception:
                pass  # a value sealed with another key (DEVVY_COMPANY_SECRET_KEY changed): treated as missing
    return out


@router.get("/secrets")
async def list_secrets(request: Request):
    srv = server()
    u = user_of(request)
    mine = srv.db.all("SELECT name, updated FROM secrets WHERE scope='user' AND owner=? ORDER BY name", (u["id"],))
    org = srv.db.all("SELECT name, updated FROM secrets WHERE scope='org' AND owner='' ORDER BY name")
    return {"user": [{"name": n, "updated": t} for n, t in mine], "org": [{"name": n, "updated": t} for n, t in org]}


@router.put("/secrets/{name}")
async def set_secret(name: str, body: SecretValue, request: Request):
    srv = server()
    u = user_of(request)
    put_secret("user", u["id"], _check_name(name), body.value)
    srv.db.audit("secret-set", u, target=name, ip=srv.ip(request.scope))
    return {"ok": True}


@router.delete("/secrets/{name}")
async def delete_secret(name: str, request: Request):
    srv = server()
    u = user_of(request)
    srv.db.run("DELETE FROM secrets WHERE scope='user' AND owner=? AND name=?", (u["id"], _check_name(name)))
    srv.db.audit("secret-delete", u, target=name, ip=srv.ip(request.scope))
    return {"ok": True}


@router.put("/org-secrets/{name}")
async def set_org_secret(name: str, body: SecretValue, request: Request):
    srv = server()
    u = user_of(request, admin=True)
    put_secret("org", "", _check_name(name), body.value)
    srv.db.audit("org-secret-set", u, target=name, ip=srv.ip(request.scope))
    return {"ok": True}


@router.delete("/org-secrets/{name}")
async def delete_org_secret(name: str, request: Request):
    srv = server()
    u = user_of(request, admin=True)
    srv.db.run("DELETE FROM secrets WHERE scope='org' AND owner='' AND name=?", (_check_name(name),))
    srv.db.audit("org-secret-delete", u, target=name, ip=srv.ip(request.scope))
    return {"ok": True}


@router.get("/admin/audit")
async def audit(request: Request, limit: int = 200):
    srv = server()
    user_of(request, admin=True)
    rows = srv.db.all("SELECT ts, email, action, target, status, duration_ms, ip FROM audit ORDER BY id DESC LIMIT ?", (max(1, min(limit, 5000)),))
    return {"entries": [{"ts": r[0], "email": r[1], "action": r[2], "target": r[3], "status": r[4], "durationMs": r[5], "ip": r[6]} for r in rows]}

