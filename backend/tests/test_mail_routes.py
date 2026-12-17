"""Mail Catcher (studio/mail_routes.py): what the listener accepts, what it keeps, what it gives
back, and the fact that it has no way to send a message anywhere."""
import base64
import re
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from public_guard import NEVER_PUBLIC
from studio import mail_routes


def make_app():
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(mail_routes.router)
    app.include_router(api)
    return app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    c = TestClient(make_app())
    try:
        yield c
    finally:
        mail_routes.stop_listener()
        mail_routes._tls_contexts.clear()


def message(subject="Confirm your email", to="sam@example.test", body="Your code is 481902.\nOpen https://app.example.test/verify?t=abc to finish.",
            html='<p>Your code is <b>481902</b>. <a href="https://app.example.test/verify?t=abc">Finish signing up</a></p>',
            sender="Example <no-reply@example.test>", attach=None) -> bytes:
    m = EmailMessage()
    m["From"] = sender
    m["To"] = to
    m["Subject"] = subject
    m.set_content(body)
    if html:
        m.add_alternative(html, subtype="html")
    if attach:
        name, data = attach
        m.add_attachment(data, maintype="application", subtype="pdf", filename=name)
    return m.as_bytes()


def keep(raw=None, **kw):
    """A message as if it had just arrived."""
    rcpt = kw.pop("rcpt_tos", None)
    env_from = kw.pop("mail_from", "no-reply@example.test")
    raw = raw if raw is not None else message(**kw)
    return mail_routes.keep_message(raw, env_from, rcpt or ["sam@example.test"])


# ---- it is never reachable from outside this computer ----

def test_the_guard_lists_mail_as_never_public():
    assert "mail" in NEVER_PUBLIC


def test_every_route_refuses_on_the_public_server(client, monkeypatch):
    keep()
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    for method, path, body in [("GET", "/api/studio/mail/status", None),
                               ("POST", "/api/studio/mail/start", {"port": 0}),
                               ("POST", "/api/studio/mail/stop", None),
                               ("GET", "/api/studio/mail/messages", None),
                               ("GET", "/api/studio/mail/messages/whatever", None),
                               ("GET", "/api/studio/mail/messages/whatever/raw", None),
                               ("DELETE", "/api/studio/mail/messages/whatever", None),
                               ("DELETE", "/api/studio/mail/messages", None)]:
        r = client.request(method, path, json=body)
        assert r.status_code in (403, 404), f"{method} {path} answered {r.status_code}"


def test_nothing_here_can_send_a_message_anywhere():
    """A catcher that relays is a way to send mail from someone else's machine: there is no client
    code here at all, and the module says so where the next reader will look."""
    source = (Path(mail_routes.__file__)).read_text("utf-8")
    for sending in ["smtplib", "sendmail", "send_message", "httpx", "requests", "aiohttp", "urllib"]:
        assert sending not in source, f"{sending} has no business in a mail catcher"
    assert "never" in (mail_routes.__doc__ or "").lower()
    assert "forward" in (mail_routes.__doc__ or "").lower()


def test_the_engine_key_is_needed_like_every_other_route():
    """Local mocks are the one area a program may call without the engine's key; the catcher's
    routes are not among them, so a page or a program on this computer cannot read the inbox."""
    import engine_guard
    for path in ["/api/studio/mail/status", "/api/studio/mail/messages", "/api/studio/mail/start"]:
        assert not engine_guard._is_mock(path)


def test_no_ai_tool_reaches_the_catcher():
    """The MCP server calls a fixed list of engine routes. None of them is the catcher's, and no tool
    is named after it: caught mail is other people's addresses, codes and reset links."""
    import mcp_public
    import mcp_server
    for module in (mcp_server, mcp_public):
        assert "studio/mail" not in Path(module.__file__).read_text("utf-8")
    assert not [name for name in mcp_server.TOOLS if "mail" in name.lower()]


# ---- the listener ----

def test_it_listens_on_this_computer_only(client):
    r = client.post("/api/studio/mail/start", json={"port": 0})
    assert r.status_code == 200
    st = r.json()
    assert st["running"] is True
    assert st["host"] == "127.0.0.1"
    assert st["port"] > 0
    assert mail_routes._listener.hostname == "127.0.0.1"


def test_the_bind_address_is_a_setting_that_defaults_to_this_computer(client, monkeypatch):
    """127.0.0.1 unless the engine was started with DEVVY_MAIL_HOST set, so catching mail from a
    product on another machine later is a setting rather than a rewrite."""
    assert mail_routes.bind_host() == "127.0.0.1"
    assert client.get("/api/studio/mail/status").json()["host"] == "127.0.0.1"
    monkeypatch.setenv("DEVVY_MAIL_HOST", "localhost")
    assert mail_routes.bind_host() == "localhost"
    st = client.post("/api/studio/mail/start", json={"port": 0}).json()
    assert st["host"] == "localhost"
    assert mail_routes._listener.hostname == "localhost"


def test_it_greets_as_this_computer_rather_than_looking_its_name_up(client):
    """The banner name is given, so neither starting nor a message waits on a reverse DNS lookup
    (socket.getfqdn, which aiosmtpd would call per connection, stalls for seconds on some machines)."""
    import socket as sock
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    with sock.create_connection(("127.0.0.1", port), 5) as s:
        s.settimeout(5)
        assert s.recv(1024).startswith(b"220 127.0.0.1 ")


def test_it_accepts_every_sender_recipient_and_login(client):
    # local_hostname is given only to keep smtplib from looking this machine's name up: that is the
    # sending client's own cost, and a real product pays it or not by how it is configured.
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]

    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        # No one this address could ever be delivered to, and no authentication offered.
        s.sendmail("anyone@nowhere.invalid", ["nobody@nowhere.invalid", "someone-else@nowhere.invalid"],
                   message(subject="No account needed", to="nobody@nowhere.invalid"))
    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        # A product that always authenticates gets in with whatever it was configured with.
        s.login("any-user", "any-password")
        s.sendmail("app@example.test", ["sam@example.test"], message(subject="Signed in first"))

    subjects = [m["subject"] for m in client.get("/api/studio/mail/messages").json()["messages"]]
    assert subjects == ["Signed in first", "No account needed"]
    first = client.get("/api/studio/mail/messages").json()["messages"][1]
    assert first["envelope_to"] == ["nobody@nowhere.invalid", "someone-else@nowhere.invalid"]
    assert first["envelope_from"] == "anyone@nowhere.invalid"


def _unverified() -> ssl.SSLContext:
    """What a client has to do to talk to a catcher with a certificate it made for itself."""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def test_a_client_that_insists_on_tls_gets_an_answer(client):
    """A product configured for a real provider (Amazon SES and the rest) opens with STARTTLS. It is
    offered but never required, so pointing such a client here needs no change to the product."""
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        s.ehlo()
        assert s.has_extn("starttls")
        s.starttls(context=_unverified())
        s.ehlo()
        s.login("AKIAEXAMPLE", "a-secret-nobody-checks")
        s.sendmail("app@example.test", ["sam@example.test"], message(subject="Over TLS"))
    assert [m["subject"] for m in client.get("/api/studio/mail/messages").json()["messages"]] == ["Over TLS"]


def test_a_plain_client_still_works_with_tls_on_offer(client):
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        s.ehlo()
        assert s.has_extn("starttls"), "offered"
        # Not taken up, and not demanded: the message goes through in the clear.
        s.login("any", "thing")
        s.sendmail("app@example.test", ["sam@example.test"], message(subject="In the clear"))
    assert [m["subject"] for m in client.get("/api/studio/mail/messages").json()["messages"]] == ["In the clear"]


def test_auth_plain_is_accepted_too_and_nothing_is_kept_of_it(client, tmp_path, caplog):
    """Any mechanism, any credentials, and they go nowhere: a product's real SMTP password is often
    what is configured, and this is a test tool, not a place to collect them."""
    import logging
    caplog.set_level(logging.DEBUG)
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    secret = "pw-SHOULD-NEVER-BE-STORED-9471"
    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        s.ehlo()
        s.auth("PLAIN", lambda: f"\0user\0{secret}", initial_response_ok=True)
        s.sendmail("app@example.test", ["sam@example.test"], message(subject="Signed in with PLAIN"))
    assert [m["subject"] for m in client.get("/api/studio/mail/messages").json()["messages"]] == ["Signed in with PLAIN"]
    assert secret not in caplog.text
    for f in (tmp_path / "mail").rglob("*"):
        if f.is_file():
            assert secret.encode() not in f.read_bytes(), f


def test_the_certificate_is_made_once_and_reused(client, tmp_path):
    client.post("/api/studio/mail/start", json={"port": 0})
    cert, key = tmp_path / "mail" / "starttls-cert.pem", tmp_path / "mail" / "starttls-key.pem"
    assert cert.exists() and key.exists()
    import os
    import stat
    if os.name != "nt":
        assert stat.S_IMODE(key.stat().st_mode) == 0o600
    was = cert.read_bytes()
    mail_routes.stop_listener()
    # As if the engine had been restarted: nothing of it left in memory.
    mail_routes._tls_contexts.clear()
    client.post("/api/studio/mail/start", json={"port": 0})
    assert cert.read_bytes() == was


def test_without_a_certificate_it_still_takes_plain_mail(client, monkeypatch, caplog):
    """A catcher that refuses to start because it could not write a certificate would be worse than
    one that cannot offer TLS, so the failure is logged and plain SMTP carries on."""
    import logging
    caplog.set_level(logging.WARNING)
    mail_routes._tls_contexts.clear()
    monkeypatch.setattr(mail_routes, "_certificate", lambda d, host: (_ for _ in ()).throw(OSError("read-only folder")))
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    assert "STARTTLS" in caplog.text
    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        s.ehlo()
        assert not s.has_extn("starttls")
        s.sendmail("app@example.test", ["sam@example.test"], message(subject="No TLS here"))
    assert [m["subject"] for m in client.get("/api/studio/mail/messages").json()["messages"]] == ["No TLS here"]


def test_a_message_larger_than_the_limit_is_refused_rather_than_kept(client, monkeypatch):
    monkeypatch.setattr(mail_routes, "MAX_MESSAGE_BYTES", 2000)
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    with smtplib.SMTP("127.0.0.1", port, timeout=10, local_hostname="localhost") as s:
        with pytest.raises(smtplib.SMTPResponseException) as e:
            s.sendmail("a@example.test", ["b@example.test"], message(body="x" * 5000, html=""))
        assert e.value.smtp_code == 552
    assert client.get("/api/studio/mail/messages").json()["messages"] == []


def test_starting_it_twice_leaves_the_one_listener_running(client):
    first = client.post("/api/studio/mail/start", json={"port": 0}).json()
    again = client.post("/api/studio/mail/start", json={"port": 0}).json()
    assert again["port"] == first["port"]
    assert client.get("/api/studio/mail/status").json()["running"] is True


def test_stopping_it_keeps_what_it_caught(client):
    client.post("/api/studio/mail/start", json={"port": 0})
    keep()
    assert client.post("/api/studio/mail/stop").json()["running"] is False
    # Stopping again is not an error: the screen may ask twice.
    assert client.post("/api/studio/mail/stop").json()["running"] is False
    assert len(client.get("/api/studio/mail/messages").json()["messages"]) == 1


def test_a_port_already_in_use_is_said_plainly(client):
    port = client.post("/api/studio/mail/start", json={"port": 0}).json()["port"]
    mail_routes.stop_listener()
    import socket
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", port))
        taken.listen(1)
        r = client.post("/api/studio/mail/start", json={"port": port})
    assert r.status_code == 409
    assert str(port) in r.json()["detail"]


# ---- what it keeps ----

def test_messages_are_listed_newest_first_with_who_what_and_when(client):
    keep(subject="First")
    keep(subject="Second", to="pat@example.test")
    out = client.get("/api/studio/mail/messages").json()
    assert out["total"] == 2
    newest = out["messages"][0]
    assert newest["subject"] == "Second"
    assert newest["from"] == "Example <no-reply@example.test>"
    assert newest["to"] == ["pat@example.test"]
    assert newest["size"] > 0
    assert newest["attachments"] == 0
    assert newest["has_html"] is True
    assert re.match(r"^\d{4}-\d\d-\d\dT", newest["received_at"])
    assert "481902" in newest["preview"]


def test_the_raw_message_comes_back_byte_for_byte(client):
    raw = message(subject="Keep me exactly")
    mid = keep(raw)["id"]
    r = client.get(f"/api/studio/mail/messages/{mid}/raw")
    assert r.content == raw
    assert mid in r.headers["content-disposition"]
    assert ".eml" in r.headers["content-disposition"]


def test_reading_a_message_gives_its_headers_both_bodies_and_its_attachments(client):
    mid = keep(attach=("invoice.pdf", b"%PDF-1.4 not really"))["id"]
    m = client.get(f"/api/studio/mail/messages/{mid}").json()
    assert m["subject"] == "Confirm your email"
    assert "Your code is 481902." in m["text"]
    assert "<b>481902</b>" in m["html"]
    names = [h[0] for h in m["headers"]]
    assert "Subject" in names and "From" in names and "To" in names
    # The raw header block, for handing to the Email Headers tool unchanged.
    assert m["headers_text"].startswith("From: Example <no-reply@example.test>")
    assert "Your code" not in m["headers_text"]
    (att,) = m["attachments"]
    assert att["filename"] == "invoice.pdf"
    assert att["content_type"] == "application/pdf"
    assert base64.b64decode(att["data"]) == b"%PDF-1.4 not really"


def test_a_message_that_is_only_plain_text_still_reads(client):
    mid = keep(message(body="Nothing but text.", html=""))["id"]
    m = client.get(f"/api/studio/mail/messages/{mid}").json()
    assert m["text"].strip() == "Nothing but text."
    assert m["html"] == ""
    assert m["attachments"] == []


def test_something_that_is_not_a_message_at_all_is_still_kept_and_shown(client):
    """A product under test can send anything; the catcher must not lose it or fall over."""
    mid = keep(b"this is not an email")["id"]
    m = client.get(f"/api/studio/mail/messages/{mid}").json()
    assert m["subject"] == ""
    assert "this is not an email" in m["text"]
    assert client.get(f"/api/studio/mail/messages/{mid}/raw").content == b"this is not an email"


def test_an_unknown_message_is_a_404(client):
    assert client.get("/api/studio/mail/messages/nothing-like-this").status_code == 404
    assert client.get("/api/studio/mail/messages/nothing-like-this/raw").status_code == 404
    assert client.delete("/api/studio/mail/messages/nothing-like-this").status_code == 404


# ---- finding one again ----

def test_messages_can_be_filtered_by_recipient(client):
    keep(to="sam@example.test")
    keep(to="pat@example.test")
    keep(to="someone@example.test", rcpt_tos=["pat+signup@example.test"])
    got = client.get("/api/studio/mail/messages", params={"to": "pat@"}).json()["messages"]
    assert [m["to"] for m in got] == [["pat@example.test"]]
    # The envelope counts too: that is the address the product actually sent to.
    envelope = client.get("/api/studio/mail/messages", params={"to": "pat+signup"}).json()["messages"]
    assert [m["envelope_to"] for m in envelope] == [["pat+signup@example.test"]]


def test_messages_can_be_searched_over_subject_and_body(client):
    keep(subject="Reset your password", body="Use code 334455 within ten minutes.", html="")
    keep(subject="Welcome aboard", body="Nothing to do here.", html="")
    by_subject = client.get("/api/studio/mail/messages", params={"q": "reset"}).json()["messages"]
    assert [m["subject"] for m in by_subject] == ["Reset your password"]
    by_body = client.get("/api/studio/mail/messages", params={"q": "334455"}).json()["messages"]
    assert [m["subject"] for m in by_body] == ["Reset your password"]
    assert client.get("/api/studio/mail/messages", params={"q": "nothing like this"}).json()["messages"] == []


# ---- the cap, so a forgotten listener never fills the disk ----

def test_the_oldest_go_first_when_there_are_too_many(client, monkeypatch):
    monkeypatch.setattr(mail_routes, "MAX_MESSAGES", 3)
    for i in range(5):
        keep(subject=f"Message {i}")
    out = client.get("/api/studio/mail/messages").json()
    assert [m["subject"] for m in out["messages"]] == ["Message 4", "Message 3", "Message 2"]
    assert out["total"] == 3


def test_the_oldest_go_first_when_they_take_up_too_much_room(client, monkeypatch):
    monkeypatch.setattr(mail_routes, "MAX_TOTAL_BYTES", 4000)
    for i in range(6):
        keep(message(subject=f"Message {i}", body="x" * 900, html=""))
    kept = client.get("/api/studio/mail/messages").json()["messages"]
    assert sum(m["size"] for m in kept) <= 4000
    assert kept[0]["subject"] == "Message 5"
    assert len(kept) < 6


def test_a_dropped_message_leaves_no_file_behind(client, monkeypatch, tmp_path):
    monkeypatch.setattr(mail_routes, "MAX_MESSAGES", 2)
    for i in range(4):
        keep(subject=f"Message {i}")
    assert len(list((tmp_path / "mail").glob("*.eml"))) == 2


# ---- deleting ----

def test_one_message_can_be_deleted(client, tmp_path):
    first = keep(subject="Goes")["id"]
    keep(subject="Stays")
    assert client.delete(f"/api/studio/mail/messages/{first}").json()["messages"] == 1
    assert [m["subject"] for m in client.get("/api/studio/mail/messages").json()["messages"]] == ["Stays"]
    assert not (tmp_path / "mail" / f"{first}.eml").exists()


def test_the_inbox_can_be_cleared(client, tmp_path):
    keep()
    keep()
    assert client.delete("/api/studio/mail/messages").json()["messages"] == 0
    assert client.get("/api/studio/mail/messages").json()["messages"] == []
    assert list((tmp_path / "mail").glob("*.eml")) == []


def test_what_was_caught_is_still_there_after_a_restart(client, tmp_path, monkeypatch):
    keep(subject="Before the restart")
    fresh = TestClient(make_app())
    mail_routes._cache.clear()
    got = fresh.get("/api/studio/mail/messages").json()["messages"]
    assert [m["subject"] for m in got] == ["Before the restart"]


def test_the_inbox_is_private_to_this_user(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    keep()
    import os
    import stat
    folder = tmp_path / "mail"
    if os.name != "nt":
        assert stat.S_IMODE(folder.stat().st_mode) == 0o700
        for f in folder.iterdir():
            assert stat.S_IMODE(f.stat().st_mode) == 0o600


def test_the_status_says_what_the_limits_are(client):
    st = client.get("/api/studio/mail/status").json()
    assert st["running"] is False
    assert st["port"] == mail_routes.DEFAULT_PORT
    assert st["limits"]["messages"] == mail_routes.MAX_MESSAGES
    assert st["limits"]["bytes"] == mail_routes.MAX_TOTAL_BYTES
    assert st["limits"]["message_bytes"] == mail_routes.MAX_MESSAGE_BYTES
