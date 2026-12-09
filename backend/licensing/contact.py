""""Talk to us": the website's contact form (Enterprise quotes, custom tools, anything else), and
the "Get Devvy for your team" waitlist (topic "teams-waitlist") from the website and the apps.

POST /api/licensing/contact stores the message and, when SMTP is set, emails it to CONTACT_TO
(default admin@thedevvy.com) with Reply-To set to the sender, so you answer from your mail app.
Without SMTP the messages wait in the database: GET /api/licensing/admin/contacts (admin token).
Spam guards: a hidden field bots fill in, a minimum fill time, and 5 messages an hour per address.

The teams waitlist needs only a work email and the company: no name or message. It may also say the
team and industry (prefilled from My team in the app); they are added to the stored message. The apps
post from other origins, so this path answers CORS for any origin (app.py OPEN_FORM_PATHS).
"""
import re
import hashlib
import logging
import os
import time
from typing import Optional

from fastapi import Header, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, model_validator

from ratelimit import Limiter

from . import mailer, server

log = logging.getLogger("devvy.licensing.contact")
router = server.router

_SCHEMA = """
    CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, topic TEXT, name TEXT, email TEXT,
        company TEXT, size TEXT, message TEXT, emailed INTEGER DEFAULT 0);
"""
# Messages per address per hour. Bounded memory; see ratelimit.py.
_recent = Limiter(limit=5, window=3600, max_keys=20_000, clock=time.time)
TOPICS = ("enterprise", "custom-tools", "pro", "support", "other", "teams-waitlist", "mobile-pilot")
PLATFORMS = ("iphone", "android", "both")
SIZES = ("", "1-10", "11-50", "1-50", "51-250", "251-1000", "1000+")
_AUDIENCE = re.compile(r"^[a-z][a-z0-9-]{0,39}$")


class ContactReq(BaseModel):
    topic: str = Field(default="other", max_length=20)
    name: str = Field(default="", max_length=120)
    email: EmailStr
    company: str = Field(default="", max_length=160)
    size: str = Field(default="", max_length=12)
    message: str = Field(default="", max_length=5000)
    team: str = Field(default="", max_length=40)      # teams waitlist: My team / My industry ids
    industry: str = Field(default="", max_length=40)
    source: str = Field(default="", max_length=20)    # waitlists: web, vscode, desktop, website
    platform: str = Field(default="", max_length=10)  # mobile pilot: iphone, android, both
    website: str = Field(default="", max_length=200)   # hidden field: people leave it empty
    elapsed_ms: int = Field(default=0, ge=0)          # time the form was open

    @model_validator(mode="after")
    def _required(self):
        if self.topic == "mobile-pilot":
            if self.platform and self.platform not in PLATFORMS:
                raise ValueError("Pick iPhone, Android or both.")
            for v in (self.team, self.industry):
                if v and not _AUDIENCE.match(v):
                    raise ValueError("Unknown team or industry.")
        elif self.topic == "teams-waitlist":
            if not self.company.strip():
                raise ValueError("Say which company the team is at.")
            for v in (self.team, self.industry):
                if v and not _AUDIENCE.match(v):
                    raise ValueError("Unknown team or industry.")
        else:
            if not self.name.strip():
                raise ValueError("Your name is needed.")
            if len(self.message.strip()) < 5:
                raise ValueError("Write a few words.")
        return self


def _limited(ip: str, per_hour: int = 5) -> bool:
    key = hashlib.sha256(ip.encode()).hexdigest()
    return _recent.hit(key, per_hour, 3600) is not None


@router.post("/contact")
async def contact(r: ContactReq, request: Request):
    if r.website or r.elapsed_ms and r.elapsed_ms < 2500:
        return {"ok": True}  # a bot: say thanks, keep nothing
    if _limited(server.caller(request)):
        raise HTTPException(429, "Too many messages from here. Write to admin@thedevvy.com instead.")
    topic = r.topic if r.topic in TOPICS else "other"
    size = r.size if r.size in SIZES else ""
    message = r.message.strip()
    if topic in ("teams-waitlist", "mobile-pilot"):
        source = r.source.strip().lower() if r.source.strip().lower() in ("web", "website", "vscode", "desktop") else "website"
        lines = [f"{'Teams waitlist' if topic == 'teams-waitlist' else 'Mobile apps pilot'} (from {source})."]
        if topic == "mobile-pilot":
            lines.append(f"Phone: {r.platform if r.platform in PLATFORMS else 'not said'}")
        if r.team:
            lines.append(f"Team: {r.team}")
        if r.industry:
            lines.append(f"Industry: {r.industry}")
        message = "\n".join(lines) + (f"\n\n{message}" if message else "")
    with server._db() as con:
        con.executescript(_SCHEMA)
        cur = con.execute("INSERT INTO contacts (created_at, topic, name, email, company, size, message) VALUES (?,?,?,?,?,?,?)",
                          (server._now(), topic, r.name.strip(), str(r.email), r.company.strip(), size, message))
        cid = cur.lastrowid
    to = os.environ.get("CONTACT_TO", "admin@thedevvy.com")
    body = (f"New message from the website ({topic}).\n\nName: {r.name or '-'}\nEmail: {r.email}\n"
            f"Company: {r.company or '-'}\nCompany size: {size or '-'}\n\n{message}\n\n"
            "Reply to this email to answer them directly.")
    sent = mailer.send(to, f"[Devvy] {topic}: {r.company or r.name}", body, reply_to=str(r.email))
    if sent:
        with server._db() as con:
            con.execute("UPDATE contacts SET emailed=1 WHERE id=?", (cid,))
    log.info("Contact message %s (%s), emailed=%s", cid, topic, sent)
    return {"ok": True}


@router.get("/admin/contacts")
async def admin_contacts(authorization: Optional[str] = Header(default=None), limit: int = 200):
    server._admin(authorization)
    with server._db() as con:
        con.executescript(_SCHEMA)
        rows = con.execute("SELECT * FROM contacts ORDER BY id DESC LIMIT ?", (max(1, min(limit, 1000)),)).fetchall()
    return [dict(x) for x in rows]
