"""Razorpay Payment Pages, Payment Links and Subscriptions -> licences, automatically.

The products are made in the Razorpay dashboard (see docs/payments.md); this module only
listens. Registered on the licence server's router (server.py imports this module), so every path here is
under /api/licensing:

    POST /razorpay/webhook   Razorpay's webhook (X-Razorpay-Signature, HMAC-SHA256 of the body)
    POST /claim              the thank-you page (website/public/thanks.html) fetches the key once
    GET  /subscribe          a stable "Subscribe to Pro monthly" link: makes a subscription for
                             RZP_PRO_PLAN_ID and sends the buyer to Razorpay's hosted page
    GET  /admin/payments, /admin/supporters, /admin/subscriptions, POST /admin/payments/resolve

What was bought is decided from the Payment Page / Payment Link id (RZP_FOUNDER_PAGE_ID,
RZP_COFFEE_PAGE_ID) or the subscription's plan (RZP_PRO_PLAN_ID), with a `product` note as the
fallback. Never from the amount. A payment that matches nothing is kept as `unmatched` for the
admin to resolve; nothing is issued for it.

A new key is kept, encrypted, only until the buyer claims it on the thank-you page; after that
only its hint (DVY-…-ABCDE) exists here. Keys are never logged.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import BackgroundTasks, Header, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from . import mailer, server

log = logging.getLogger("devvy.licensing.payments")
# The routes are added to the licence server's own router (prefix /licensing).
router = server.router

_ID = r"^[A-Za-z0-9_]*$"
_SCHEMA = """
    CREATE TABLE IF NOT EXISTS rzp_events (
        event_id TEXT PRIMARY KEY, event TEXT NOT NULL, received_at TEXT NOT NULL, outcome TEXT);
    CREATE TABLE IF NOT EXISTS payments (
        payment_id TEXT PRIMARY KEY, product TEXT NOT NULL, status TEXT NOT NULL,
        amount INTEGER, currency TEXT, name TEXT, email TEXT, order_id TEXT, source_id TEXT,
        subscription_id TEXT, license_id TEXT, created_at TEXT NOT NULL, refunded_at TEXT, detail TEXT);
    CREATE INDEX IF NOT EXISTS idx_pay_sub ON payments(subscription_id);
    CREATE TABLE IF NOT EXISTS supporters (
        payment_id TEXT PRIMARY KEY, name TEXT, email TEXT, amount INTEGER, currency TEXT,
        github TEXT, request_link TEXT, message TEXT, created_at TEXT NOT NULL, refunded_at TEXT);
    CREATE TABLE IF NOT EXISTS subscriptions (
        subscription_id TEXT PRIMARY KEY, plan_id TEXT, status TEXT, name TEXT, email TEXT,
        license_id TEXT, paid_until TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending_keys (
        license_id TEXT PRIMARY KEY, key_enc TEXT, created_at TEXT NOT NULL, claimed_at TEXT, emailed_at TEXT);
"""


def _ensure(con) -> None:
    con.executescript(_SCHEMA)


# ---------------------------------------------------------------- settings

def _ids(name: str) -> set:
    return {v.strip() for v in os.environ.get(name, "").split(",") if v.strip()}


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def _rzp():
    from services import razorpay_service
    return razorpay_service


# ---------------------------------------------------------------- key vault (until claimed)

def _vault_key() -> bytes:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    secret = os.environ.get("DEVVY_PAYMENTS_SECRET") or os.environ.get("DEVVY_LICENSE_PRIVATE_KEY", "")
    if not secret:
        raise HTTPException(503, "The licence server has no signing key configured.")
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b"devvy-payments", info=b"pending-key-v1").derive(secret.encode())


def _seal(key: str, lid: str) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = os.urandom(12)
    return base64.b64encode(nonce + AESGCM(_vault_key()).encrypt(nonce, key.encode(), lid.encode())).decode()


def _open(blob: str, lid: str) -> Optional[str]:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    try:
        raw = base64.b64decode(blob)
        return AESGCM(_vault_key()).decrypt(raw[:12], raw[12:], lid.encode()).decode()
    except Exception:
        return None


# ---------------------------------------------------------------- reading Razorpay entities

def _norm_notes(*entities) -> dict:
    """Notes of several entities merged, keys normalised ('GitHub username' -> 'github_username')."""
    out: dict = {}
    for e in entities:
        notes = (e or {}).get("notes") or {}
        if isinstance(notes, dict):
            for k, v in notes.items():
                if isinstance(v, (str, int, float)) and str(v).strip():
                    out.setdefault(re.sub(r"[^a-z0-9]+", "_", str(k).lower()).strip("_"), str(v).strip()[:300])
    return out


def _pick(notes: dict, *names, contains: tuple = ()) -> str:
    for n in names:
        if notes.get(n):
            return notes[n]
    for k, v in notes.items():
        if any(c in k for c in contains):
            return v
    return ""


def _source_ids(*entities) -> set:
    """Every Payment Page (pl_…) or Payment Link (plink_…) id found on the entities or in their notes."""
    found = set()
    for e in entities:
        if not isinstance(e, dict):
            continue
        for k, v in list(e.items()) + list(((e.get("notes") or {}) if isinstance(e.get("notes"), dict) else {}).items()):
            if isinstance(v, str) and re.match(r"^(pl|plink)_[A-Za-z0-9]+$", v):
                found.add(v)
        for k in ("payment_page_id", "payment_link_id"):
            if isinstance(e.get(k), str) and e[k]:
                found.add(e[k])
    return found


def classify(payment: dict, order: Optional[dict] = None, link: Optional[dict] = None) -> tuple[str, str]:
    """(product, source id) for a one-time payment: founder, coffee or unknown."""
    sources = _source_ids(payment, order, link)
    if link and link.get("id"):
        sources.add(link["id"])
    founder, coffee = _ids("RZP_FOUNDER_PAGE_ID"), _ids("RZP_COFFEE_PAGE_ID")
    for s in sorted(sources):
        if s in founder:
            return "founder", s
        if s in coffee:
            return "coffee", s
    note = _pick(_norm_notes(payment, order, link), "product", "item", "plan").lower()
    src = sorted(sources)[0] if sources else ""
    if "founder" in note:
        return "founder", src
    if "coffee" in note:
        return "coffee", src
    return "unknown", src


def _buyer(payment: dict, *others) -> tuple[str, str]:
    notes = _norm_notes(payment, *others)
    email = (payment.get("email") or _pick(notes, "email", "email_address", "e_mail") or "").strip().lower()
    name = _pick(notes, "name", "full_name", "your_name", "customer_name")
    for o in others:
        cust = (o or {}).get("customer") or {}
        if isinstance(cust, dict):
            email = email or (cust.get("email") or "").lower()
            name = name or cust.get("name") or ""
    return name.strip()[:120], email[:200]


def _safe_detail(payment: dict, extra: Optional[dict] = None) -> str:
    keep = ("id", "amount", "currency", "status", "order_id", "invoice_id", "method", "email",
            "description", "international", "created_at", "amount_refunded", "refund_status")
    d = {k: payment.get(k) for k in keep if k in payment}
    d["notes"] = payment.get("notes") or {}
    return json.dumps({**d, **(extra or {})}, default=str)[:4000]


def _period_end(sub: dict) -> Optional[date]:
    ts = sub.get("current_end") or sub.get("end_at")
    try:
        return datetime.fromtimestamp(int(ts), tz=timezone.utc).date() if ts else None
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- handlers (inside one transaction)

def _new_key(con, lic: dict, to: str, product: str, name: str, mails: list) -> None:
    con.execute("INSERT OR REPLACE INTO pending_keys VALUES (?,?,?,?,?)", (lic["id"], _seal(lic["key"], lic["id"]), server._now(), None, None))
    if to:
        subject, body = mailer.licence_email(name, lic["key"], product, lic["max_devices"], lic["support_until"], lic.get("expires_at") or "")
        mails.append((lic["id"], to, subject, body))


def on_payment(con, payment: dict, order: Optional[dict], link: Optional[dict], mails: list, force: str = "") -> str:
    pid = payment.get("id") or ""
    if not pid:
        return "no-payment"
    if payment.get("status") and payment["status"] != "captured":
        return f"not-captured:{payment['status']}"
    row = con.execute("SELECT * FROM payments WHERE payment_id=?", (pid,)).fetchone()
    if row and not (force and row["status"] == "unmatched"):
        return "duplicate-payment"
    product, source = (force, "") if force else classify(payment, order, link)
    if product == "unknown" and (payment.get("invoice_id") or payment.get("subscription_id")):
        return "subscription-payment"  # the subscription.* events handle it
    name, email = _buyer(payment, order, link)
    amount, currency = payment.get("amount"), payment.get("currency")
    detail = _safe_detail(payment, {"sources": sorted(_source_ids(payment, order, link))})
    lid = None
    if product == "founder":
        months = _int("RZP_FOUNDER_SUPPORT_MONTHS", 12)
        lic = server.issue_in(con, name or email or "Founder", email, "pro", None, months, order_id=pid,
                              notes=f"founder licence, payment {pid}", kind="one_time")
        lid = lic["id"]
        _new_key(con, lic, email, "founder", name, mails)
        status = "licensed"
    elif product == "coffee":
        notes = _norm_notes(payment, order, link)
        con.execute("INSERT OR REPLACE INTO supporters VALUES (?,?,?,?,?,?,?,?,?,?)", (
            pid, name, email, amount, currency,
            _pick(notes, "github", "github_username", contains=("github",))[:100],
            _pick(notes, "request_link", "request", "link", contains=("request", "issue", "link"))[:300],
            _pick(notes, "message", "note", contains=("message",))[:300], server._now(), None))
        if email and os.environ.get("RZP_COFFEE_EMAIL", "1") != "0":
            mails.append((None, email, *mailer.coffee_email(name)))
        status = "supporter"
    else:
        # Most likely another product sold from the same Razorpay account: keep no personal details.
        status = "unmatched"
        name, email = "", ""
        detail = json.dumps({"sources": sorted(_source_ids(payment, order, link))})
        log.info("Payment %s is not a Devvy product (sources %s): ignored.", pid, detail[:200])
    con.execute("INSERT OR REPLACE INTO payments VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
        pid, product, status, amount, currency, name, email, payment.get("order_id"), source, None, lid,
        row["created_at"] if row else server._now(), None, detail))
    return f"{product}:{status}"


def _pro_plan(sub: dict) -> bool:
    # The Razorpay account may sell other products too (their webhooks get our events and we get
    # theirs), so a subscription is Pro only if it is on our plan or was started by /subscribe.
    if sub.get("plan_id") in _ids("RZP_PRO_PLAN_ID"):
        return True
    return _pick(_norm_notes(sub), "product").lower() == "pro-monthly"


def _upsert_sub(con, sub: dict, **cols) -> None:
    sid = sub["id"]
    now = server._now()
    if not con.execute("SELECT 1 FROM subscriptions WHERE subscription_id=?", (sid,)).fetchone():
        con.execute("INSERT INTO subscriptions (subscription_id, plan_id, status, created_at, updated_at) VALUES (?,?,?,?,?)",
                    (sid, sub.get("plan_id"), sub.get("status") or "created", now, now))
    fallback = cols.pop("status", None)
    cols = {"status": sub.get("status") or fallback, **cols, "updated_at": now}
    cols = {k: v for k, v in cols.items() if v is not None}
    con.execute(f"UPDATE subscriptions SET {', '.join(k + '=?' for k in cols)} WHERE subscription_id=?", (*cols.values(), sid))


def on_subscription_paid(con, sub: dict, payment: Optional[dict], mails: list, event: str = "subscription.charged") -> str:
    sid = sub.get("id") or ""
    if not sid:
        return "no-subscription"
    if not _pro_plan(sub):
        return f"other-plan:{sub.get('plan_id')}"
    payment = payment or {}
    row = con.execute("SELECT * FROM subscriptions WHERE subscription_id=?", (sid,)).fetchone()
    end = _period_end(sub) or server._add_months(date.today(), 1)
    paid_until = max(end, date.fromisoformat(row["paid_until"])) if row and row["paid_until"] else end
    ending = (sub.get("status") or (row["status"] if row else "")) in ("cancelled", "completed", "expired")
    expires = (paid_until if ending else paid_until + timedelta(days=_int("RZP_SUBSCRIPTION_GRACE_DAYS", 3))).isoformat()
    name, email = _buyer(payment, sub)
    name = name or (row["name"] if row else "") or ""
    email = email or (row["email"] if row else "") or ""
    if not email and _rzp().api_configured() and sub.get("customer_id"):
        try:
            cust = _rzp().api_get(f"/customers/{sub['customer_id']}", timeout=6)
            email, name = (cust.get("email") or "").lower(), name or cust.get("name") or ""
        except Exception as e:
            log.warning("Could not fetch customer for %s: %s", sid, type(e).__name__)
    lid = row["license_id"] if row else None
    if lid:
        lic = con.execute("SELECT support_until FROM licenses WHERE id=?", (lid,)).fetchone()
        support = max(expires, lic["support_until"]) if lic else expires
        con.execute("UPDATE licenses SET expires_at=?, support_until=? WHERE id=?", (expires, support, lid))
        server._log(con, lid, "subscription-extended", f"{sid} paid_until={paid_until} expires_at={expires}")
        outcome = "extended"
    elif email:
        lic = server.issue_in(con, name or email, email, "pro", None, None, order_id=sid,
                              notes=f"Pro monthly, subscription {sid}", kind="subscription", expires_at=expires)
        lid = lic["id"]
        _new_key(con, lic, email, "subscription", name, mails)
        outcome = "issued"
    else:
        outcome = "waiting-for-email"  # issued on the next event that carries the buyer's email
    _upsert_sub(con, sub, status="active", name=name or None, email=email or None, license_id=lid, paid_until=paid_until.isoformat())
    pid = payment.get("id")
    if pid:
        exists = con.execute("SELECT status FROM payments WHERE payment_id=?", (pid,)).fetchone()
        if not exists or exists["status"] == "unmatched":
            con.execute("INSERT OR REPLACE INTO payments VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
                pid, "pro_monthly", "charged", payment.get("amount"), payment.get("currency"), name, email,
                payment.get("order_id"), sub.get("plan_id"), sid, lid, server._now(), None,
                _safe_detail(payment, {"event": event})))
    return f"subscription:{outcome}"


def on_subscription_end(con, sub: dict, event: str) -> str:
    sid = sub.get("id") or ""
    if not sid:
        return "no-subscription"
    status = sub.get("status") or event.split(".", 1)[1]
    row = con.execute("SELECT * FROM subscriptions WHERE subscription_id=?", (sid,)).fetchone()
    _upsert_sub(con, {**sub, "status": status})
    if not row or not row["license_id"]:
        return f"subscription-{status}:no-licence"
    # Lapse at the end of what was paid; no grace days once it has ended.
    until = row["paid_until"] or date.today().isoformat()
    con.execute("UPDATE licenses SET expires_at=? WHERE id=?", (until, row["license_id"]))
    server._log(con, row["license_id"], f"subscription-{status}", f"{sid} expires_at={until}")
    return f"subscription-{status}:lapses {until}"


def on_refund(con, refund: dict, payment: Optional[dict]) -> str:
    payment = payment or {}
    pid = refund.get("payment_id") or payment.get("id") or ""
    if not pid:
        return "no-payment"
    row = con.execute("SELECT * FROM payments WHERE payment_id=?", (pid,)).fetchone()
    amount = payment.get("amount") or (row["amount"] if row else None)
    refunded = payment.get("amount_refunded") or refund.get("amount") or 0
    full = payment.get("refund_status") == "full" or (amount is not None and refunded >= amount)
    if not full:
        return "partial-refund"
    now = server._now()
    if not row:
        # Kept so a late payment webhook for it issues nothing. It may be another product's payment
        # (same Razorpay account), so no personal details are kept.
        con.execute("INSERT INTO payments (payment_id, product, status, amount, currency, created_at, refunded_at, detail) VALUES (?,?,?,?,?,?,?,?)",
                    (pid, "unknown", "refunded", amount, payment.get("currency"), now, now,
                     json.dumps({"sources": sorted(_source_ids(payment))})))
        return "refund:unknown-payment"
    con.execute("UPDATE payments SET status='refunded', refunded_at=? WHERE payment_id=?", (now, pid))
    con.execute("UPDATE supporters SET refunded_at=? WHERE payment_id=?", (now, pid))
    if row["license_id"]:
        n = con.execute("UPDATE licenses SET revoked_at=?, revoke_reason=? WHERE id=? AND revoked_at IS NULL",
                        (now, f"refunded payment {pid}", row["license_id"])).rowcount
        con.execute("UPDATE pending_keys SET key_enc=NULL WHERE license_id=?", (row["license_id"],))
        server._log(con, row["license_id"], "revoked", f"refunded payment {pid}")
        return "refund:revoked" if n else "refund:already-revoked"
    return f"refund:{row['product']}"


def handle_event(con, evt: dict, mails: list) -> str:
    event = evt.get("event") or ""
    payload = evt.get("payload") or {}

    def ent(name):
        return ((payload.get(name) or {}).get("entity")) or {}

    if event in ("payment.captured", "order.paid", "payment_link.paid"):
        return on_payment(con, ent("payment"), ent("order"), ent("payment_link"), mails)
    if event in ("subscription.activated", "subscription.charged", "subscription.resumed"):
        return on_subscription_paid(con, ent("subscription"), ent("payment"), mails, event)
    if event in ("subscription.cancelled", "subscription.halted", "subscription.completed"):
        return on_subscription_end(con, ent("subscription"), event)
    if event in ("subscription.authenticated", "subscription.pending", "subscription.paused", "subscription.updated"):
        sub = ent("subscription")
        if sub.get("id"):
            _upsert_sub(con, sub)
        return f"recorded:{event}"
    if event == "refund.processed":
        return on_refund(con, ent("refund"), ent("payment"))
    return f"ignored:{event}"


def _send(lid: Optional[str], to: str, subject: str, body: str) -> None:
    if mailer.send(to, subject, body) and lid:
        with server._db() as con:
            _ensure(con)
            con.execute("UPDATE pending_keys SET emailed_at=? WHERE license_id=?", (server._now(), lid))


def _queue(background: BackgroundTasks, mails: list) -> None:
    for m in mails:
        background.add_task(_send, *m)


# ---------------------------------------------------------------- webhook

def _process(event_id: str, evt: dict, mails: list) -> Optional[str]:
    """Handle one event exactly once. Returns None for an event already handled."""
    with server._db() as con:
        _ensure(con)
        if con.execute("SELECT 1 FROM rzp_events WHERE event_id=?", (event_id[:120],)).fetchone():
            return None
        outcome = handle_event(con, evt, mails)
        con.execute("INSERT INTO rzp_events VALUES (?,?,?,?)", (event_id[:120], str(evt.get("event"))[:60], server._now(), outcome[:200]))
    return outcome


@router.post("/razorpay/webhook")
async def razorpay_webhook(request: Request, background: BackgroundTasks):
    rzp = _rzp()
    if not rzp.webhook_secret():
        raise HTTPException(503, "Webhooks are not configured.")
    body = await request.body()
    if not rzp.verify_webhook_signature(body, request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(400, "Bad signature.")
    try:
        evt = json.loads(body)
    except ValueError:
        raise HTTPException(400, "Bad JSON.")
    event_id = request.headers.get("x-razorpay-event-id") or "sha256:" + hashlib.sha256(body).hexdigest()
    mails: list = []
    # In a thread: a subscription without an email may ask Razorpay for the customer.
    outcome = await asyncio.to_thread(_process, event_id, evt, mails)
    if outcome is None:
        return {"ok": True, "duplicate": True}
    log.info("Razorpay %s %s -> %s", evt.get("event"), event_id[:40], outcome)
    _queue(background, mails)
    return {"ok": True, "outcome": outcome}


# ---------------------------------------------------------------- claim (the thank-you page)

class ClaimReq(BaseModel):
    razorpay_payment_id: str = Field(default="", max_length=40, pattern=_ID)
    razorpay_order_id: str = Field(default="", max_length=40, pattern=_ID)
    razorpay_subscription_id: str = Field(default="", max_length=40, pattern=_ID)
    razorpay_payment_link_id: str = Field(default="", max_length=40, pattern=_ID)
    razorpay_payment_link_reference_id: str = Field(default="", max_length=80)
    razorpay_payment_link_status: str = Field(default="", max_length=20, pattern=_ID)
    razorpay_signature: str = Field(default="", max_length=128, pattern=r"^[0-9a-fA-F]*$")
    email: str = Field(default="", max_length=200)
    wait: bool = True


def _verify_redirect(r: ClaimReq) -> bool:
    rzp = _rzp()
    if not rzp.key_secret():
        raise HTTPException(503, "Payments are not configured on this server yet.")
    pid, sig = r.razorpay_payment_id, r.razorpay_signature
    if r.razorpay_payment_link_id:
        return rzp.verify_payment_link_signature(r.razorpay_payment_link_id, r.razorpay_payment_link_reference_id,
                                                 r.razorpay_payment_link_status, pid, sig)
    if r.razorpay_order_id:
        return rzp.verify_payment_signature(r.razorpay_order_id, pid, sig)
    if r.razorpay_subscription_id:
        return rzp.verify_subscription_signature(r.razorpay_subscription_id, pid, sig)
    return False


def _lookup(con, pid: str, sid: str) -> Optional[dict]:
    pay = con.execute("SELECT * FROM payments WHERE payment_id=?", (pid,)).fetchone() if pid else None
    if pay and pay["subscription_id"]:
        sid = sid or pay["subscription_id"]
    if sid:
        sub = con.execute("SELECT * FROM subscriptions WHERE subscription_id=?", (sid,)).fetchone()
        if sub and sub["license_id"]:
            return {"product": "subscription", "license_id": sub["license_id"], "email": sub["email"] or "", "name": sub["name"] or ""}
        if not pay:
            return None
    if not pay:
        return None
    if pay["product"] == "coffee":
        return {"product": "coffee", "email": pay["email"] or "", "name": pay["name"] or ""}
    if pay["license_id"]:
        return {"product": "founder" if pay["product"] == "founder" else "subscription", "license_id": pay["license_id"],
                "email": pay["email"] or "", "name": pay["name"] or ""}
    return {"product": pay["product"], "status": pay["status"], "email": pay["email"] or "", "name": pay["name"] or ""}


def _fetch_and_process(pid: str, sid: str, mails: list) -> None:
    """The webhook has not arrived: ask Razorpay directly and handle the payment the same way."""
    rzp = _rzp()
    payment = rzp.fetch_payment(pid) if pid else {}
    sub = rzp.fetch_subscription(sid) if sid else {}
    order = {}
    if payment.get("order_id") and not sub:
        try:
            order = rzp.api_get(f"/orders/{payment['order_id']}")
        except Exception:
            order = {}
    with server._db() as con:
        _ensure(con)
        if sub and sub.get("status") in ("active", "authenticated", "completed", "cancelled") and (not payment or payment.get("status") == "captured"):
            on_subscription_paid(con, {**sub, "status": "active" if sub.get("status") == "authenticated" else sub.get("status")}, payment, mails, "claim")
        elif payment:
            on_payment(con, payment, order, None, mails)


def _email_matches(given: str, stored: str) -> bool:
    return bool(given and stored) and hmac.compare_digest(given.strip().lower().encode(), stored.strip().lower().encode())


@router.post("/claim")
async def claim(req: ClaimReq, request: Request, background: BackgroundTasks):
    server._throttle(f"claim:{request.client.host if request.client else '?'}", 30, 600)
    pid, sid = req.razorpay_payment_id, req.razorpay_subscription_id
    if not pid and not sid:
        raise HTTPException(400, "The payment details are missing from this link.")
    if req.razorpay_signature:
        if not _verify_redirect(req):
            raise HTTPException(400, "This payment could not be verified. If you paid, your key has been emailed to you.")
        verified = True
    elif req.email:
        server._throttle(f"claim-email:{pid or sid}", 6, 600)
        verified = False
    else:
        return JSONResponse(status_code=401, content={"status": "email_required",
                                                      "detail": "Enter the email address you paid with to show your key."})

    wait = min(max(_int("DEVVY_CLAIM_WAIT_SECONDS", 8), 0), 25) if req.wait else 0
    deadline = time.monotonic() + wait
    while True:
        with server._db() as con:
            _ensure(con)
            rec = _lookup(con, pid, sid)
        if rec or time.monotonic() >= deadline:
            break
        await asyncio.sleep(0.5)

    if rec is None and _rzp().api_configured():
        mails: list = []
        try:
            await asyncio.to_thread(_fetch_and_process, pid, sid, mails)
        except HTTPException:
            raise
        except Exception as e:
            log.warning("Claim fallback for %s failed: %s", pid or sid, type(e).__name__)
        _queue(background, mails)
        with server._db() as con:
            _ensure(con)
            rec = _lookup(con, pid, sid)
    if rec is None:
        return JSONResponse(status_code=202, content={"status": "pending", "detail": "Your payment is being confirmed."})

    if not verified and not _email_matches(req.email, rec["email"]):
        raise HTTPException(403, "That email does not match this payment. Use the address you paid with.")

    product = rec["product"]
    if product == "coffee":
        return {"status": "ok", "product": "coffee", "name": rec["name"]}
    if "license_id" not in rec:
        return {"status": "review", "product": product,
                "detail": "We received your payment and will email your key shortly."}
    with server._db() as con:
        _ensure(con)
        lic = con.execute("SELECT * FROM licenses WHERE id=?", (rec["license_id"],)).fetchone()
        pend = con.execute("SELECT * FROM pending_keys WHERE license_id=?", (rec["license_id"],)).fetchone()
        info = {"product": product, "plan": lic["plan"], "key_hint": lic["key_hint"], "max_devices": lic["max_devices"],
                "support_until": lic["support_until"], "expires_at": lic["expires_at"],
                "email_hint": mailer.mask_email(lic["email"]), "emailed": bool(pend and pend["emailed_at"])}
        if lic["revoked_at"]:
            return {"status": "revoked", **info}
        key = _open(pend["key_enc"], lic["id"]) if pend and pend["key_enc"] else None
        if key:
            con.execute("UPDATE pending_keys SET key_enc=NULL, claimed_at=? WHERE license_id=?", (server._now(), lic["id"]))
            server._log(con, lic["id"], "claimed", request.client.host if request.client else "")
            return {"status": "ok", "key": key, **info}
    return {"status": "claimed", **info}


# ---------------------------------------------------------------- subscribe link

@router.get("/subscribe")
async def subscribe(request: Request):
    """One link for the website's Pro monthly button. A Razorpay subscription link made in the
    dashboard can be used by one customer only, so each visit here makes a fresh subscription."""
    server._throttle(f"subscribe:{request.client.host if request.client else '?'}", 10, 3600)
    rzp = _rzp()
    plans = sorted(_ids("RZP_PRO_PLAN_ID"))
    if not plans or not rzp.api_configured():
        raise HTTPException(503, "Subscriptions are not configured yet. Write to hello@thedevvy.com.")
    try:
        sub = await asyncio.to_thread(rzp.api_post, "/subscriptions", {
            "plan_id": plans[0], "total_count": _int("RZP_SUBSCRIPTION_CYCLES", 120), "customer_notify": 1,
            "notes": {"product": "pro-monthly", "source": "website"}})
    except Exception as e:
        log.warning("Creating a subscription failed: %s", type(e).__name__)
        raise HTTPException(502, "Razorpay could not start the subscription. Try again in a minute.")
    url = sub.get("short_url") or ""
    if not url.startswith("https://"):
        raise HTTPException(502, "Razorpay did not return a payment page.")
    return RedirectResponse(url, status_code=303)


# ---------------------------------------------------------------- administration

@router.get("/admin/payments")
async def admin_payments(q: str = "", status: str = "", authorization: Optional[str] = Header(default=None)):
    server._admin(authorization)
    with server._db() as con:
        _ensure(con)
        rows = con.execute("SELECT * FROM payments WHERE (email LIKE ? OR name LIKE ? OR payment_id LIKE ?) AND (?='' OR status=?) "
                           "ORDER BY created_at DESC LIMIT 500", (f"%{q}%", f"%{q}%", f"%{q}%", status, status)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        try:
            d["detail"] = json.loads(d["detail"] or "{}")
        except ValueError:
            pass
        out.append(d)
    return out


@router.get("/admin/supporters")
async def admin_supporters(authorization: Optional[str] = Header(default=None)):
    server._admin(authorization)
    with server._db() as con:
        _ensure(con)
        return [dict(r) for r in con.execute("SELECT * FROM supporters ORDER BY created_at DESC LIMIT 1000").fetchall()]


@router.get("/admin/subscriptions")
async def admin_subscriptions(authorization: Optional[str] = Header(default=None)):
    server._admin(authorization)
    with server._db() as con:
        _ensure(con)
        rows = con.execute("SELECT s.*, l.key_hint, l.expires_at, l.revoked_at FROM subscriptions s "
                           "LEFT JOIN licenses l ON l.id=s.license_id ORDER BY s.updated_at DESC LIMIT 1000").fetchall()
    return [{**dict(r), "expired": bool(r["expires_at"]) and date.today().isoformat() > r["expires_at"]} for r in rows]


class ResolveReq(BaseModel):
    payment_id: str = Field(max_length=40, pattern=_ID)
    product: str = Field(pattern=r"^(founder|coffee)$")


@router.post("/admin/payments/resolve")
async def admin_resolve(req: ResolveReq, background: BackgroundTasks, authorization: Optional[str] = Header(default=None)):
    """Handle an `unmatched` payment as a Founder licence or a coffee (e.g. a page id was not configured yet)."""
    server._admin(authorization)
    mails: list = []
    with server._db() as con:
        _ensure(con)
        row = con.execute("SELECT * FROM payments WHERE payment_id=?", (req.payment_id,)).fetchone()
        if not row or row["status"] != "unmatched":
            raise HTTPException(404, "No unmatched payment with that id.")
        payment = json.loads(row["detail"] or "{}")
        payment.update({"id": row["payment_id"], "status": "captured"})
        outcome = on_payment(con, payment, None, None, mails, force=req.product)
    _queue(background, mails)
    return {"outcome": outcome}
