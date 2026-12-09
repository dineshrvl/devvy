"""Tool requests: "Request a tool" on the website and in the apps (VS Code, desktop, web app).

    POST /api/licensing/requests           {tool, detail, example?, email?, notify?, plan?, source?}
    GET  /api/licensing/admin/requests     (admin token) the requests, newest first

A request is stored and, when SMTP is set, emailed to REQUESTS_TO (default CONTACT_TO, else
admin@thedevvy.com), with Reply-To set to the sender's address when they gave one. The email is
optional: the apps let people ask for a tool without saying who they are. `notify` ("tell me when
it's ready") is kept only with an address, and only for that tool: it does not join the updates list.

The app and the extension post from pages that are not the website (vscode-webview://, the desktop
app, app.thedevvy.com), so this path answers CORS for any origin (app.py, OPEN_FORM_PATHS). It uses
no cookies and no credentials, and the spam guards are the contact form's: a hidden field bots fill
in, a minimum fill time and a limit per address.
"""
import logging
import os
from typing import Optional

from fastapi import Header, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from . import contact, mailer, server

log = logging.getLogger("devvy.licensing.requests")
router = server.router

_SCHEMA = """
    CREATE TABLE IF NOT EXISTS tool_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, tool TEXT NOT NULL, detail TEXT,
        example TEXT, email TEXT, notify INTEGER DEFAULT 0, plan TEXT, source TEXT, emailed INTEGER DEFAULT 0);
"""
PLANS = ("free", "pro", "enterprise")
SOURCES = ("web", "website", "vscode", "desktop", "app")
PER_HOUR = 5


class ToolRequest(BaseModel):
    tool: str = Field(min_length=2, max_length=120)
    detail: str = Field(default="", max_length=1500)
    example: str = Field(default="", max_length=1500)
    email: Optional[EmailStr] = None
    notify: bool = False
    plan: str = Field(default="free", max_length=20)
    source: str = Field(default="", max_length=20)
    website: str = Field(default="", max_length=200)  # hidden field: people leave it empty
    elapsed_ms: int = Field(default=0, ge=0)

    @field_validator("email", mode="before")
    @classmethod
    def _blank_email(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("tool")
    @classmethod
    def _tool_text(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Say which tool you need.")
        return v


def _plan(p: str) -> str:
    p = p.strip().lower()
    return "free" if p == "community" else p if p in PLANS else "free"


@router.post("/requests")
async def request_tool(r: ToolRequest, request: Request):
    if r.website or r.elapsed_ms and r.elapsed_ms < 1500:
        return {"ok": True}  # a bot: say thanks, keep nothing
    if contact._limited("requests:" + server.caller(request), PER_HOUR):
        raise HTTPException(429, "Too many requests from here. Please try again in an hour.")
    plan = _plan(r.plan)
    source = r.source.strip().lower() if r.source.strip().lower() in SOURCES else "web"
    email = str(r.email).strip().lower() if r.email else ""
    notify = bool(r.notify and email)
    with server._db() as con:
        con.executescript(_SCHEMA)
        cur = con.execute(
            "INSERT INTO tool_requests (created_at, tool, detail, example, email, notify, plan, source) VALUES (?,?,?,?,?,?,?,?)",
            (server._now(), r.tool, r.detail.strip(), r.example.strip(), email, int(notify), plan, source))
        rid = cur.lastrowid
    to = os.environ.get("REQUESTS_TO") or os.environ.get("CONTACT_TO", "admin@thedevvy.com")
    body = (f"New tool request ({source}, {plan}).\n\nTool: {r.tool}\n"
            f"Email: {email or '- (not given)'}\nTell them when it is ready: {'yes' if notify else 'no'}\n\n"
            f"What it should do:\n{r.detail.strip() or '-'}\n\n"
            + (f"Example input and output:\n{r.example.strip()}\n\n" if r.example.strip() else "")
            + ("Reply to this email to answer them directly." if email else "They gave no address, so there is no one to reply to."))
    sent = mailer.send(to, f"[Devvy] Tool request: {r.tool}", body, reply_to=email)
    if sent:
        with server._db() as con:
            con.execute("UPDATE tool_requests SET emailed=1 WHERE id=?", (rid,))
    log.info("Tool request %s (%s, %s), emailed=%s", rid, source, plan, sent)
    return {"ok": True}


@router.get("/admin/requests")
async def admin_requests(authorization: Optional[str] = Header(default=None), limit: int = 200):
    server._admin(authorization)
    with server._db() as con:
        con.executescript(_SCHEMA)
        rows = con.execute("SELECT * FROM tool_requests ORDER BY id DESC LIMIT ?", (max(1, min(limit, 1000)),)).fetchall()
    return [dict(x) for x in rows]
