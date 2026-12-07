""""Talk to us": the website's contact form (Enterprise quotes, custom tools, anything else).

POST /api/licensing/contact stores the message and, when SMTP is set, emails it to CONTACT_TO
(default admin@thedevvy.com) with Reply-To set to the sender, so you answer from your mail app.
Without SMTP the messages wait in the database: GET /api/licensing/admin/contacts (admin token).
Spam guards: a hidden field bots fill in, a minimum fill time, and 5 messages an hour per address.
"""
import hashlib
import logging
import os
import time
from collections import defaultdict, deque
from typing import Optional

from fastapi import Header, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field

from . import mailer, server

log = logging.getLogger("devvy.licensing.contact")
router = server.router

_SCHEMA = """
    CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, topic TEXT, name TEXT, email TEXT,
        company TEXT, size TEXT, message TEXT, emailed INTEGER DEFAULT 0);
"""
_recent: dict = defaultdict(deque)
TOPICS = ("enterprise", "custom-tools", "pro", "support", "other")
SIZES = ("", "1-50", "51-250", "251-1000", "1000+")


class ContactReq(BaseModel):
    topic: str = Field(default="other", max_length=20)
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    company: str = Field(default="", max_length=160)
    size: str = Field(default="", max_length=12)
    message: str = Field(min_length=5, max_length=5000)
    website: str = Field(default="", max_length=200)   # hidden field: people leave it empty
    elapsed_ms: int = Field(default=0, ge=0)          # time the form was open


def _limited(ip: str, per_hour: int = 5) -> bool:
    key = hashlib.sha256(ip.encode()).hexdigest()
    q, now = _recent[key], time.time()
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= per_hour:
        return True
    q.append(now)
    return False


@router.post("/contact")
async def contact(r: ContactReq, request: Request):
    if r.website or r.elapsed_ms and r.elapsed_ms < 2500:
        return {"ok": True}  # a bot: say thanks, keep nothing
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0].strip()
    if _limited(ip):
        raise HTTPException(429, "Too many messages from here. Write to admin@thedevvy.com instead.")
    topic = r.topic if r.topic in TOPICS else "other"
    size = r.size if r.size in SIZES else ""
    with server._db() as con:
        con.executescript(_SCHEMA)
        cur = con.execute("INSERT INTO contacts (created_at, topic, name, email, company, size, message) VALUES (?,?,?,?,?,?,?)",
                          (server._now(), topic, r.name.strip(), str(r.email), r.company.strip(), size, r.message.strip()))
        cid = cur.lastrowid
    to = os.environ.get("CONTACT_TO", "admin@thedevvy.com")
    body = (f"New message from the website ({topic}).\n\nName: {r.name}\nEmail: {r.email}\n"
            f"Company: {r.company or '-'}\nCompany size: {size or '-'}\n\n{r.message}\n\n"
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
