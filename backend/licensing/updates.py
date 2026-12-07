"""Free email updates: "Tell me about new tools". No account, no sign-in, no card, nothing to pay.

    POST /api/licensing/updates/subscribe      {email, source?} -> the address is on the list (one click)
    GET  /api/licensing/updates/unsubscribe?t= the link in every update: removes the address for good
    GET  /api/licensing/admin/updates          (admin token) the list, for sending an update
    GET  /api/licensing/updates/confirm?t=...  kept for confirmation links sent before one-click sign-up

Subscribing creates no account, so there is nothing to log in to: the only thing anyone can do with
the address is leave the list, from the unsubscribe link in every email. Signing up twice is harmless
and says the same thing either way, so the form never reveals whether an address is on the list.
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
    UPDATE update_subscribers SET confirmed_at = created_at WHERE confirmed_at IS NULL;
"""
SITE = os.environ.get("DEVVY_SITE_URL", "https://thedevvy.com").rstrip("/")


def _api() -> str:
    return os.environ.get("DEVVY_LICENSE_PUBLIC_URL", "https://api.thedevvy.com").rstrip("/") + "/api/licensing/updates"


class SubscribeReq(BaseModel):
    email: EmailStr
    source: str = Field(default="", max_length=40)
    website: str = Field(default="", max_length=200)  # hidden field: people leave it empty
    elapsed_ms: int = Field(default=0, ge=0)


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
            con.execute("INSERT INTO update_subscribers (email, token, source, created_at, confirmed_at) VALUES (?,?,?,?,?)",
                        (email, secrets.token_urlsafe(24), r.source.strip()[:40], server._now(), server._now()))
    log.info("Updates sign-up from %s (%s)", mailer.mask_email(email), r.source or "-")
    return {"ok": True}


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


