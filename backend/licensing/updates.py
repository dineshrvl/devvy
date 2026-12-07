"""Free email updates: "Tell me about new tools". No account, no card, nothing to pay.

    POST /api/licensing/updates/subscribe      {email, source?} -> stores it unconfirmed and emails a
                                               confirmation link (double opt-in), when SMTP is set
    GET  /api/licensing/updates/confirm?t=...  the link in that email: the address is now subscribed
    GET  /api/licensing/updates/unsubscribe?t= the link in every update: removes the address for good
    GET  /api/licensing/admin/updates          (admin token) the list, for sending an update
    POST /api/licensing/admin/updates/send-confirmations
                                               (admin token) email the confirmation link to addresses
                                               that signed up before SMTP was set up

Only addresses that clicked the confirmation link are subscribed. Signing up twice is harmless and
says the same thing either way, so the form never reveals whether an address is on the list.
Spam guards are the contact form's: a hidden field bots fill in, a minimum fill time, and a limit
per address.
"""
import html
import logging
import os
import secrets
from typing import Optional

from fastapi import Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, EmailStr, Field

from . import mailer, server
from . import contact

log = logging.getLogger("devvy.licensing.updates")
router = server.router

_SCHEMA = """
    CREATE TABLE IF NOT EXISTS update_subscribers (
        email TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, source TEXT, created_at TEXT NOT NULL,
        confirm_sent_at TEXT, confirmed_at TEXT);
"""
SITE = os.environ.get("DEVVY_SITE_URL", "https://thedevvy.com").rstrip("/")


def _api() -> str:
    return os.environ.get("DEVVY_LICENSE_PUBLIC_URL", "https://api.thedevvy.com").rstrip("/") + "/api/licensing/updates"


class SubscribeReq(BaseModel):
    email: EmailStr
    source: str = Field(default="", max_length=40)
    website: str = Field(default="", max_length=200)  # hidden field: people leave it empty
    elapsed_ms: int = Field(default=0, ge=0)


def _send_confirmation(con, email: str, token: str) -> bool:
    body = ("Please confirm you want emails about new Devvy Studio tools:\n\n"
            f"{_api()}/confirm?t={token}\n\n"
            "That is all it is: an email when new tools arrive, now and then. It is free, there is no account, "
            "and every email has a one-click unsubscribe link.\n\n"
            "If you did not ask for this, ignore this email and you will hear nothing more.\n\n"
            f"Devvy Studio\n{SITE}")
    sent = mailer.send(email, "Confirm: new tools from Devvy Studio", body)
    if sent:
        con.execute("UPDATE update_subscribers SET confirm_sent_at=? WHERE email=?", (server._now(), email))
    return sent


@router.post("/updates/subscribe")
async def subscribe(r: SubscribeReq, request: Request):
    if r.website or r.elapsed_ms and r.elapsed_ms < 1500:
        return {"ok": True}  # a bot: say thanks, keep nothing
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0].strip()
    if contact._limited("updates:" + ip, 10):
        raise HTTPException(429, "Too many subscriptions from here. Please try again in an hour.")
    email = str(r.email).strip().lower()
    with server._db() as con:
        con.executescript(_SCHEMA)
        row = con.execute("SELECT token, confirmed_at FROM update_subscribers WHERE email=?", (email,)).fetchone()
        if row is None:
            token = secrets.token_urlsafe(24)
            con.execute("INSERT INTO update_subscribers (email, token, source, created_at) VALUES (?,?,?,?)",
                        (email, token, r.source.strip()[:40], server._now()))
            _send_confirmation(con, email, token)
        elif not row["confirmed_at"]:
            _send_confirmation(con, email, row["token"])
    log.info("Updates sign-up from %s (%s)", mailer.mask_email(email), r.source or "-")
    return {"ok": True, "confirm_by_email": mailer.configured()}


def _page(title: str, text: str) -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
        f"<title>{html.escape(title)} · Devvy Studio</title>"
        "<body style='font:16px/1.6 system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1.5rem;color:#222'>"
        f"<h1 style='font-size:1.4rem'>{html.escape(title)}</h1><p>{html.escape(text)}</p>"
        f"<p><a href='{SITE}/' style='color:#2563eb'>Back to Devvy Studio</a></p>")


@router.get("/updates/confirm")
async def confirm(t: str = ""):
    with server._db() as con:
        con.executescript(_SCHEMA)
        row = con.execute("SELECT email, confirmed_at FROM update_subscribers WHERE token=?", (t,)).fetchone() if t else None
        if row is None:
            return _page("That link has expired", "Subscribe again on the website and use the newest email.")
        if not row["confirmed_at"]:
            con.execute("UPDATE update_subscribers SET confirmed_at=? WHERE token=?", (server._now(), t))
    return _page("You're subscribed", "We'll email you when new tools arrive. Every email has a one-click unsubscribe link.")


@router.get("/updates/unsubscribe")
async def unsubscribe(t: str = ""):
    with server._db() as con:
        con.executescript(_SCHEMA)
        if t:
            con.execute("DELETE FROM update_subscribers WHERE token=?", (t,))
    return _page("You're unsubscribed", "You won't get any more emails from us. Your address has been deleted.")


@router.get("/admin/updates")
async def admin_list(authorization: Optional[str] = Header(default=None), confirmed: bool = True):
    """Subscribers, each with their own unsubscribe link to put in the email."""
    server._admin(authorization)
    with server._db() as con:
        con.executescript(_SCHEMA)
        where = "confirmed_at IS NOT NULL" if confirmed else "confirmed_at IS NULL"
        rows = con.execute(f"SELECT * FROM update_subscribers WHERE {where} ORDER BY created_at").fetchall()
    return [{"email": x["email"], "source": x["source"], "created_at": x["created_at"], "confirmed_at": x["confirmed_at"],
             "unsubscribe": f"{_api()}/unsubscribe?t={x['token']}"} for x in rows]


@router.post("/admin/updates/send-confirmations")
async def admin_send_confirmations(authorization: Optional[str] = Header(default=None)):
    server._admin(authorization)
    if not mailer.configured():
        raise HTTPException(409, "Set up SMTP first (SMTP_HOST and SMTP_FROM in license.env).")
    sent = 0
    with server._db() as con:
        con.executescript(_SCHEMA)
        for x in con.execute("SELECT email, token FROM update_subscribers WHERE confirmed_at IS NULL AND confirm_sent_at IS NULL").fetchall():
            sent += _send_confirmation(con, x["email"], x["token"])
    return {"sent": sent}
