"""The vendor's licence server. Mounted only when DEVVY_LICENSE_SERVER=1.

Holds the PRIVATE signing key (env DEVVY_LICENSE_PRIVATE_KEY, never in the repo), issues
licence keys, activates devices up to each licence's device limit, and answers refresh
calls with revocation status and the current support date.

Storage is a single SQLite file (DEVVY_LICENSE_DB). Keys are stored only as hashes.
"""
import hmac
import json
import os
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field

from ratelimit import Limiter, request_ip

from . import keys, policy, tokens

router = APIRouter(prefix="/licensing", tags=["licensing"])

_lock = threading.Lock()
# Guessing limits per bucket (an address or an e-mail). Bounded memory; see ratelimit.py.
_attempts = Limiter(limit=20, window=600, max_keys=20_000)


def _db_path() -> str:
    return os.environ.get("DEVVY_LICENSE_DB", "licenses.db")


def _signing() -> tuple[str, str]:
    key = os.environ.get("DEVVY_LICENSE_PRIVATE_KEY", "")
    kid = os.environ.get("DEVVY_LICENSE_KEY_ID", "k1")
    if not key:
        raise HTTPException(503, "The licence server has no signing key configured.")
    if kid not in tokens.public_keys():
        raise HTTPException(503, "The licence server's key id is not in public_keys.json.")
    return key, kid


@contextmanager
def _db():
    con = sqlite3.connect(_db_path(), timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA foreign_keys=ON")
    con.executescript("""
        CREATE TABLE IF NOT EXISTS licenses (
            id TEXT PRIMARY KEY, key_hash TEXT UNIQUE NOT NULL, key_hint TEXT NOT NULL,
            plan TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL,
            max_devices INTEGER NOT NULL, issued_at TEXT NOT NULL, support_until TEXT NOT NULL,
            revoked_at TEXT, revoke_reason TEXT, order_id TEXT, notes TEXT);
        CREATE TABLE IF NOT EXISTS activations (
            id TEXT PRIMARY KEY, license_id TEXT NOT NULL REFERENCES licenses(id),
            device_id TEXT NOT NULL, device_name TEXT NOT NULL, app_version TEXT,
            activated_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, released_at TEXT);
        CREATE INDEX IF NOT EXISTS idx_act_license ON activations(license_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_order ON licenses(order_id) WHERE order_id IS NOT NULL;
        CREATE TABLE IF NOT EXISTS events (
            at TEXT NOT NULL, license_id TEXT, kind TEXT NOT NULL, detail TEXT);
    """)
    _migrate(con)
    try:
        with _lock:
            yield con
            con.commit()
    finally:
        con.close()


# Columns added after the first release. `kind` is one_time (perpetual, the default) or
# subscription; `expires_at` is set only for subscriptions: the last day the licence is paid for.
_ADDED_COLUMNS = {"kind": "TEXT NOT NULL DEFAULT 'one_time'", "expires_at": "TEXT"}
_migrated: set = set()


def _migrate(con) -> None:
    path = _db_path()
    if path in _migrated:
        return
    have = {r[1] for r in con.execute("PRAGMA table_info(licenses)")}
    for col, decl in _ADDED_COLUMNS.items():
        if col not in have:
            con.execute(f"ALTER TABLE licenses ADD COLUMN {col} {decl}")
    _migrated.add(path)


def lapsed(lic) -> bool:
    """A subscription licence whose paid period has ended. One-time licences never lapse."""
    exp = lic["expires_at"] if "expires_at" in lic.keys() else None
    if not exp:
        return False
    try:
        return date.today() > date.fromisoformat(exp)
    except ValueError:
        return False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _add_months(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    y += d.year
    m += 1
    last = [31, 29 if y % 4 == 0 and (y % 100 != 0 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return date(y, m, min(d.day, last))


def _log(con, license_id: Optional[str], kind: str, detail: str = "") -> None:
    con.execute("INSERT INTO events VALUES (?,?,?,?)", (_now(), license_id, kind, detail[:500]))


def _throttle(bucket: str, limit: int, window: int) -> None:
    """Slow down guessing: at most `limit` tries per `window` seconds per bucket."""
    if _attempts.hit(bucket, limit, window) is not None:
        raise HTTPException(429, "Too many attempts. Wait a few minutes and try again.")


def caller(request: Request) -> str:
    """The caller's address (the last public X-Forwarded-For entry behind our proxy)."""
    return request_ip(request)


def _activation_token(lic, device_id: str, activated_at: str) -> str:
    private, kid = _signing()
    return tokens.sign({
        "v": 1, "typ": "activation", "lid": lic["id"], "plan": lic["plan"],
        "name": lic["name"], "email": lic["email"], "key_hint": lic["key_hint"],
        "max_devices": lic["max_devices"], "issued_at": lic["issued_at"],
        "support_until": lic["support_until"], "device": device_id, "activated_at": activated_at,
        # Subscription or one-time purchase, and when a subscription's paid period ends, for the app to show.
        "kind": lic["kind"] or "one_time", "expires_at": lic["expires_at"],
    }, private, kid)


def _licence_terms(lic) -> dict:
    return {"kind": lic["kind"] or "one_time", "expires_at": lic["expires_at"], "support_until": lic["support_until"]}


def _policy_token() -> Optional[str]:
    """A signed copy of the server's policy, so what is paid can change without a new build."""
    p = policy.bundled()
    override = os.environ.get("DEVVY_LICENSE_POLICY_FILE")
    if override and os.path.exists(override):
        with open(override, encoding="utf-8") as f:
            p = json.load(f)
    private, kid = _signing()
    return tokens.sign({"v": 1, "typ": "policy", "policy": p}, private, kid)


def issue_license(name: str, email: str, plan: str = "pro", max_devices: Optional[int] = None,
                  support_months: Optional[int] = None, order_id: Optional[str] = None, notes: str = "",
                  kind: str = "one_time", expires_at: Optional[str] = None) -> dict:
    """Create a licence and return it with its key. The key is shown once; only its hash is kept."""
    with _db() as con:
        return issue_in(con, name, email, plan, max_devices, support_months, order_id, notes, kind, expires_at)


def issue_in(con, name: str, email: str, plan: str = "pro", max_devices: Optional[int] = None,
             support_months: Optional[int] = None, order_id: Optional[str] = None, notes: str = "",
             kind: str = "one_time", expires_at: Optional[str] = None) -> dict:
    """issue_license inside a transaction the caller already holds (the payment handlers)."""
    defaults = policy.bundled().get("defaults", {})
    max_devices = int(max_devices or defaults.get("max_devices", 3))
    support_months = int(support_months if support_months is not None else defaults.get("support_months_included", 12))
    if not 1 <= max_devices <= 1000:
        raise HTTPException(400, "Device limit must be between 1 and 1000.")
    if kind not in ("one_time", "subscription"):
        raise HTTPException(400, "Unknown licence kind.")
    key = keys.generate()
    lid = uuid.uuid4().hex
    today = date.today()
    support_until = _add_months(today, support_months).isoformat()
    if kind == "subscription" and expires_at:
        support_until = expires_at
    if order_id:
        existing = con.execute("SELECT id FROM licenses WHERE order_id=?", (order_id,)).fetchone()
        if existing:
            raise HTTPException(409, "A licence was already issued for this order.")
    con.execute(
        "INSERT INTO licenses (id, key_hash, key_hint, plan, name, email, max_devices, issued_at, support_until, "
        "revoked_at, revoke_reason, order_id, notes, kind, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (lid, keys.digest(key), keys.hint(key), plan, name.strip()[:120], email.strip().lower()[:200], max_devices,
         today.isoformat(), support_until, None, None, order_id, notes[:500], kind, expires_at))
    _log(con, lid, "issued", f"plan={plan} kind={kind} devices={max_devices} support_until={support_until}"
                             + (f" expires_at={expires_at}" if expires_at else ""))
    return {"id": lid, "key": key, "key_hint": keys.hint(key), "plan": plan, "max_devices": max_devices,
            "support_until": support_until, "kind": kind, "expires_at": expires_at}


def _find(con, key: str):
    if not keys.is_well_formed(key):
        raise HTTPException(400, "That key is not valid.")
    lic = con.execute("SELECT * FROM licenses WHERE key_hash=?", (keys.digest(key),)).fetchone()
    if not lic:
        raise HTTPException(404, "That key was not found. Check it for typos.")
    return lic


class ActivateReq(BaseModel):
    key: str = Field(max_length=80)
    device_id: str = Field(min_length=16, max_length=64, pattern=r"^[0-9a-f]+$")
    device_name: str = Field(default="Computer", max_length=80)
    app_version: str = Field(default="", max_length=20)


@router.post("/activate")
async def activate(req: ActivateReq, request: Request):
    _throttle(f"ip:{caller(request)}", 20, 600)
    with _db() as con:
        lic = _find(con, req.key)
        if lic["revoked_at"]:
            raise HTTPException(403, "This licence has been revoked. Contact support.")
        if lapsed(lic):
            raise HTTPException(403, f"This subscription ended on {lic['expires_at']}. Renew it to use Pro again.")
        active = con.execute("SELECT * FROM activations WHERE license_id=? AND released_at IS NULL ORDER BY activated_at", (lic["id"],)).fetchall()
        mine = next((a for a in active if a["device_id"] == req.device_id), None)
        now = _now()
        if mine:
            con.execute("UPDATE activations SET last_seen_at=?, device_name=?, app_version=? WHERE id=?", (now, req.device_name, req.app_version, mine["id"]))
            activated_at = mine["activated_at"]
        else:
            if len(active) >= lic["max_devices"]:
                names = ", ".join(a["device_name"] for a in active)
                raise HTTPException(409, f"This licence is already active on {len(active)} of {lic['max_devices']} devices ({names}). "
                                         "Release one from Settings on that device, or contact support, then try again.")
            con.execute("INSERT INTO activations VALUES (?,?,?,?,?,?,?,?)",
                        (uuid.uuid4().hex, lic["id"], req.device_id, req.device_name, req.app_version, now, now, None))
            activated_at = now
            _log(con, lic["id"], "activated", f"{req.device_name} {req.device_id[:8]}")
        token = _activation_token(lic, req.device_id, activated_at)
    return {"token": token, "policy": _policy_token(), **_licence_terms(lic)}


class TokenReq(BaseModel):
    token: str = Field(max_length=4000)


def _active_row(con, payload):
    return con.execute("SELECT * FROM activations WHERE license_id=? AND device_id=? AND released_at IS NULL",
                       (payload.get("lid"), payload.get("device"))).fetchone()


@router.post("/refresh")
async def refresh(req: TokenReq, request: Request):
    _throttle(f"ip:{caller(request)}", 60, 600)
    try:
        payload = tokens.verify(req.token)
    except tokens.TokenError as e:
        raise HTTPException(400, str(e))
    with _db() as con:
        lic = con.execute("SELECT * FROM licenses WHERE id=?", (payload.get("lid"),)).fetchone()
        if not lic:
            return {"revoked": True}
        act = _active_row(con, payload)
        if lic["revoked_at"] or not act:
            return {"revoked": True}
        if lapsed(lic):
            # A subscription past its paid period: the device loses Pro, as for a revocation, until a
            # new charge extends it (the next refresh then answers revoked: false again).
            return {"revoked": True, "expired": True, "expires_at": lic["expires_at"]}
        con.execute("UPDATE activations SET last_seen_at=? WHERE id=?", (_now(), act["id"]))
        return {"revoked": False, "token": _activation_token(lic, act["device_id"], act["activated_at"]), "policy": _policy_token(),
                **_licence_terms(lic)}


@router.post("/deactivate")
async def deactivate(req: TokenReq):
    try:
        payload = tokens.verify(req.token)
    except tokens.TokenError as e:
        raise HTTPException(400, str(e))
    with _db() as con:
        act = _active_row(con, payload)
        if act:
            con.execute("UPDATE activations SET released_at=? WHERE id=?", (_now(), act["id"]))
            _log(con, payload.get("lid"), "released", f"{act['device_name']} {act['device_id'][:8]}")
    return {"released": True}


class KeyReq(BaseModel):
    key: str = Field(max_length=80)


class ReleaseReq(KeyReq):
    device: str = Field(min_length=8, max_length=64)


@router.post("/devices")
async def devices(req: KeyReq, request: Request):
    """Lets a customer see where their licence is active (for example after losing a laptop)."""
    _throttle(f"ip:{caller(request)}", 20, 600)
    with _db() as con:
        lic = _find(con, req.key)
        rows = con.execute("SELECT device_id, device_name, activated_at, last_seen_at FROM activations WHERE license_id=? AND released_at IS NULL", (lic["id"],)).fetchall()
    return {"max_devices": lic["max_devices"], "support_until": lic["support_until"], "revoked": bool(lic["revoked_at"]),
            "kind": lic["kind"], "expires_at": lic["expires_at"], "expired": lapsed(lic),
            "devices": [{"device": r["device_id"][:8], "name": r["device_name"], "activated_at": r["activated_at"], "last_seen_at": r["last_seen_at"]} for r in rows]}


@router.post("/release")
async def release(req: ReleaseReq, request: Request):
    """Release a device remotely with the key. The device loses Pro the next time it is online."""
    _throttle(f"ip:{caller(request)}", 10, 600)
    with _db() as con:
        lic = _find(con, req.key)
        rows = con.execute("SELECT id, device_id, device_name FROM activations WHERE license_id=? AND released_at IS NULL", (lic["id"],)).fetchall()
        match = [r for r in rows if r["device_id"].startswith(req.device)]
        if len(match) != 1:
            raise HTTPException(404, "That device was not found on this licence.")
        con.execute("UPDATE activations SET released_at=? WHERE id=?", (_now(), match[0]["id"]))
        _log(con, lic["id"], "released-remote", match[0]["device_name"])
    return {"released": True}


# ---- administration (your own tools; protected by DEVVY_LICENSE_ADMIN_TOKEN) ----

def _admin(authorization: Optional[str]) -> None:
    expected = os.environ.get("DEVVY_LICENSE_ADMIN_TOKEN", "")
    given = (authorization or "").removeprefix("Bearer ").strip()
    if len(expected) < 24 or not hmac.compare_digest(expected, given):
        raise HTTPException(401, "Not authorised.")


class IssueReq(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    plan: str = Field(default="pro", pattern=r"^(pro|enterprise)$")
    max_devices: Optional[int] = None
    support_months: Optional[int] = Field(default=None, ge=0, le=1200)
    notes: str = ""


@router.post("/admin/issue")
async def admin_issue(req: IssueReq, authorization: Optional[str] = Header(default=None)):
    _admin(authorization)
    return issue_license(req.name, req.email, req.plan, req.max_devices, req.support_months, notes=req.notes)


class AdminLicenseReq(BaseModel):
    license_id: str
    reason: str = ""
    months: int = Field(default=12, ge=1, le=120)
    max_devices: Optional[int] = Field(default=None, ge=1, le=1000)


@router.post("/admin/revoke")
async def admin_revoke(req: AdminLicenseReq, authorization: Optional[str] = Header(default=None)):
    _admin(authorization)
    with _db() as con:
        n = con.execute("UPDATE licenses SET revoked_at=?, revoke_reason=? WHERE id=? AND revoked_at IS NULL", (_now(), req.reason[:300], req.license_id)).rowcount
        _log(con, req.license_id, "revoked", req.reason)
    if not n:
        raise HTTPException(404, "Licence not found or already revoked.")
    return {"revoked": True}


@router.post("/admin/renew-support")
async def admin_renew(req: AdminLicenseReq, authorization: Optional[str] = Header(default=None)):
    """Extend support by `months`, from today or from the current end date, whichever is later."""
    _admin(authorization)
    with _db() as con:
        lic = con.execute("SELECT * FROM licenses WHERE id=?", (req.license_id,)).fetchone()
        if not lic:
            raise HTTPException(404, "Licence not found.")
        start = max(date.today(), date.fromisoformat(lic["support_until"]))
        until = _add_months(start, req.months).isoformat()
        con.execute("UPDATE licenses SET support_until=? WHERE id=?", (until, req.license_id))
        _log(con, req.license_id, "support-renewed", until)
    return {"support_until": until}


@router.post("/admin/set-devices")
async def admin_set_devices(req: AdminLicenseReq, authorization: Optional[str] = Header(default=None)):
    _admin(authorization)
    if not req.max_devices:
        raise HTTPException(400, "max_devices is required.")
    with _db() as con:
        n = con.execute("UPDATE licenses SET max_devices=? WHERE id=?", (req.max_devices, req.license_id)).rowcount
        _log(con, req.license_id, "devices-changed", str(req.max_devices))
    if not n:
        raise HTTPException(404, "Licence not found.")
    return {"max_devices": req.max_devices}


@router.get("/admin/licenses")
async def admin_list(q: str = "", authorization: Optional[str] = Header(default=None)):
    _admin(authorization)
    with _db() as con:
        rows = con.execute(
            "SELECT l.*, (SELECT COUNT(*) FROM activations a WHERE a.license_id=l.id AND a.released_at IS NULL) AS active "
            "FROM licenses l WHERE l.email LIKE ? OR l.name LIKE ? OR l.key_hint LIKE ? ORDER BY l.issued_at DESC LIMIT 200",
            (f"%{q}%", f"%{q}%", f"%{q}%")).fetchall()
    return [{k: r[k] for k in r.keys() if k != "key_hash"} for r in rows]


# ---- one-time purchase (Razorpay order, not a subscription) ----

class OrderReq(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr


class VerifyReq(OrderReq):
    order_id: str
    payment_id: str
    signature: str


@router.post("/checkout/order")
async def checkout_order(req: OrderReq):
    from services import razorpay_service
    amount = int(os.environ.get("DEVVY_PRO_PRICE_PAISE", "0"))
    if amount <= 0:
        raise HTTPException(503, "The Pro price is not configured.")
    try:
        order = razorpay_service.create_order(amount, os.environ.get("DEVVY_PRO_CURRENCY", "INR"),
                                              receipt=f"pro-{uuid.uuid4().hex[:12]}", notes={"email": req.email, "product": "devvy-studio-pro"})
    except ValueError as e:
        raise HTTPException(503, str(e))
    return {"order_id": order["id"], "amount": order["amount"], "currency": order["currency"], "key_id": razorpay_service.key_id()}


@router.post("/checkout/verify")
async def checkout_verify(req: VerifyReq):
    """Called after payment. Verifies Razorpay's signature, then issues one licence per order."""
    from services import razorpay_service
    if not razorpay_service.verify_payment_signature(req.order_id, req.payment_id, req.signature):
        raise HTTPException(400, "The payment could not be verified.")
    lic = issue_license(req.name, req.email, order_id=req.order_id, notes=f"payment {req.payment_id}")
    return {"key": lic["key"], "support_until": lic["support_until"], "max_devices": lic["max_devices"]}


# ---- Razorpay Payment Pages, Payment Links and Subscriptions (payments.py) ----
# Importing it adds its routes to `router`; it uses the helpers above.
from . import payments as _payments  # noqa: E402,F401
from . import contact as _contact  # noqa: E402,F401  ("Talk to us" form)
from . import updates as _updates  # noqa: E402,F401  (free email updates about new tools)
from . import tool_requests as _tool_requests  # noqa: E402,F401  ("Request a tool" from the website and the apps)
from . import mocks as _mocks  # noqa: E402,F401  (shareable mock APIs; app.py also mounts _mocks.serve_router)
