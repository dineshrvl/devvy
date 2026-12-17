"""Mail Catcher: an SMTP server on this computer that accepts every message and sends none on.

GET    /api/studio/mail/status                 is it listening, on which port, how much it holds
POST   /api/studio/mail/start   {port}         start listening (port 0: any free port)
POST   /api/studio/mail/stop                   stop listening; what was caught stays
GET    /api/studio/mail/messages ?to=&q=       newest first, filtered by recipient and by a search
GET    /api/studio/mail/messages/{id}          headers, text part, HTML part, attachments
GET    /api/studio/mail/messages/{id}/raw      the message as it arrived, as an .eml file
DELETE /api/studio/mail/messages/{id}          forget one
DELETE /api/studio/mail/messages               forget all of them

It is a catcher, not a mail server: it never forwards or relays a message anywhere, and there is
no client code in this module to do it with. That is the whole point of the tool and also what keeps
it safe: a catcher that relays is an open relay on a developer's machine, so anything that arrives
ends on disk here and goes no further.

Everything is accepted on purpose: any sender, any recipient (no account has to exist), and any
user name and password if the product under test insists on authenticating, which is thrown away
rather than checked, stored or logged. The product can then be pointed at SMTP_HOST=127.0.0.1,
SMTP_PORT=1025, and its signup, password reset and invoice mail can be read here instead of being
delivered to a real person.

STARTTLS is offered but never required, with a certificate this computer makes for itself once and
keeps in the data folder. A product configured for a real provider (Amazon SES and the rest) opens
with STARTTLS and would otherwise give up on a plain listener, so this is what lets such a client be
pointed here unchanged; it does mean turning certificate checking off at that end, because nothing
signed this certificate. A plain client is unaffected: plain SMTP is still the ordinary path, and if
no certificate could be made the catcher says so in the log and goes on taking plain mail.

The listener binds 127.0.0.1, or whatever DEVVY_MAIL_HOST says (bind_host), and is started and
stopped from the screen rather than running all the time, so nothing is listening on a developer's
machine unless they asked for it. Only the engine's own environment sets that address; no request
can choose what the catcher is reachable from.

Messages are kept in <data dir>/mail: the message as it arrived in <id>.eml, and index.json with
what the list and the search need (the index holds the first MAX_INDEX_TEXT characters of the text
part, so searching a few hundred messages does not mean parsing them all again). The inbox is
capped by count and by total size, oldest dropped first, because a listener left running is easy to
forget. A message larger than MAX_MESSAGE_BYTES is refused at the SMTP level rather than stored.

Never served by the public server: public_guard.py lists "mail" in NEVER_PUBLIC, and every route
refuses when DEVVY_PUBLIC=1 all the same.
"""
from __future__ import annotations

import base64
import email
import email.policy
import ipaddress
import json
import logging
import os
import re
import secrets
import socket
import ssl
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

log = logging.getLogger(__name__)
router = APIRouter(prefix="/mail", tags=["studio-mail"])

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 1025
MAX_MESSAGES = 200
MAX_TOTAL_BYTES = 50 * 1024 * 1024
MAX_MESSAGE_BYTES = 10 * 1024 * 1024
# Attachment bytes come back with the message so the screen can offer them without another route;
# anything larger is listed with its size alone.
MAX_INLINE_ATTACHMENT = 8 * 1024 * 1024
MAX_INDEX_TEXT = 8000
PREVIEW_CHARS = 200

ID_RE = re.compile(r"^[0-9a-f]{20}$")
_lock = threading.Lock()
_cache: Dict[str, List[dict]] = {}
_stamps: Dict[str, Any] = {}
_listener = None
_started_at: Optional[str] = None
_port = DEFAULT_PORT
_host = DEFAULT_HOST
_tls_contexts: Dict[str, ssl.SSLContext] = {}


def bind_host() -> str:
    """Where the listener binds: 127.0.0.1 unless the engine was started with DEVVY_MAIL_HOST set.

    A setting rather than a constant because catching the mail of a product on another machine needs
    a LAN address, and that should be one field then rather than a change to the controller, the
    status route and the screen. Only the engine's own environment can set it: nothing a page or a
    request can reach decides what the catcher is reachable from, since it accepts every message
    sent to it.
    """
    return (os.environ.get("DEVVY_MAIL_HOST") or DEFAULT_HOST).strip() or DEFAULT_HOST


def refuse_public() -> None:
    if os.environ.get("DEVVY_PUBLIC") == "1":
        raise HTTPException(404, "Not found")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


# ---- what is kept, and where ----

def _dir() -> Path:
    from connectors.paths import data_dir
    d = data_dir() / "mail"
    d.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(d, 0o700)
    except OSError:
        pass
    return d


def _stamp(path: Path):
    try:
        st = path.stat()
        return (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        return None


def _load() -> List[dict]:
    """The index, oldest first. Read again whenever the file changed: the desktop app and the VS
    Code extension can each run an engine on the same data folder."""
    path = _dir() / "index.json"
    key = str(path)
    stamp = _stamp(path)
    if key not in _cache or _stamps.get(key) != stamp:
        try:
            data = json.loads(path.read_text("utf-8"))
            _cache[key] = [m for m in data.get("messages", []) if isinstance(m, dict) and ID_RE.match(str(m.get("id", "")))]
        except (OSError, ValueError, AttributeError):
            _cache[key] = []
        _stamps[key] = stamp
    return _cache[key]


def _save(messages: List[dict]) -> None:
    from connectors.paths import write_private
    path = _dir() / "index.json"
    write_private(path, json.dumps({"version": 1, "messages": messages}).encode("utf-8"))
    _cache[str(path)] = messages
    _stamps[str(path)] = _stamp(path)


def _forget(ids) -> None:
    for mid in ids:
        try:
            (_dir() / f"{mid}.eml").unlink()
        except OSError:
            pass


def keep_message(raw: bytes, mail_from: str, rcpt_tos: List[str]) -> dict:
    """Store a message that has just arrived and return its summary."""
    from connectors.paths import write_private
    mid = secrets.token_hex(10)
    parsed = parse_message(raw)
    entry = {
        "id": mid,
        "received_at": _now(),
        "envelope_from": mail_from or "",
        "envelope_to": list(rcpt_tos),
        "from": parsed["from"],
        "to": parsed["to"],
        "cc": parsed["cc"],
        "subject": parsed["subject"],
        "size": len(raw),
        "attachments": len(parsed["attachments"]),
        "has_html": bool(parsed["html"]),
        "text": parsed["text"][:MAX_INDEX_TEXT],
    }
    with _lock:
        write_private(_dir() / f"{mid}.eml", raw)
        messages = [*_load(), entry]
        dropped = []
        while len(messages) > MAX_MESSAGES or (len(messages) > 1 and sum(m["size"] for m in messages) > MAX_TOTAL_BYTES):
            dropped.append(messages.pop(0)["id"])
        _save(messages)
    _forget(dropped)
    return entry


# ---- reading a message ----

def _text_of(part) -> str:
    try:
        return part.get_content()
    except (LookupError, ValueError, TypeError):
        body = part.get_payload(decode=True)
        return body.decode("utf-8", "replace") if isinstance(body, bytes) else str(part.get_payload())


def _body(msg, subtype: str) -> str:
    try:
        part = msg.get_body(preferencelist=(subtype,))
    except Exception:  # pragma: no cover - a message malformed beyond the parser's defect handling
        part = None
    if part is None:
        return ""
    return _text_of(part)


def _addresses(msg, header: str) -> List[str]:
    value = msg.get(header)
    if value is None:
        return []
    try:
        return [a.addr_spec if not a.display_name else str(a) for a in value.addresses]
    except AttributeError:  # a header the parser could not read as addresses
        return [str(value)]


def parse_message(raw: bytes) -> dict:
    """The message as the screen shows it. Anything may arrive here, including bytes that are not a
    message at all, so nothing in this may raise: what cannot be read is shown as it came."""
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    attachments = []
    try:
        parts = list(msg.iter_attachments())
    except Exception:  # pragma: no cover - defensive
        parts = []
    for part in parts:
        data = part.get_payload(decode=True) or b""
        attachments.append({
            "filename": part.get_filename() or "",
            "content_type": part.get_content_type(),
            "content_id": (part.get("Content-ID") or "").strip("<>"),
            "size": len(data),
            "data": base64.b64encode(data).decode("ascii") if len(data) <= MAX_INLINE_ATTACHMENT else "",
        })
    text = _body(msg, "plain")
    html = _body(msg, "html")
    if not text and not html and not msg.is_multipart():
        text = _text_of(msg)
    head, sep, _ = raw.partition(b"\r\n\r\n") if b"\r\n\r\n" in raw else raw.partition(b"\n\n")
    return {
        "from": str(msg.get("From") or ""),
        "to": _addresses(msg, "To"),
        "cc": _addresses(msg, "Cc"),
        "subject": str(msg.get("Subject") or ""),
        "headers": [[k, str(v)] for k, v in msg.items()],
        "headers_text": head.decode("utf-8", "replace") if sep else "",
        "text": text,
        "html": html,
        "attachments": attachments,
    }


# ---- the listener ----

class _Catcher:
    """The aiosmtpd handler: take the message, store it, answer 250. There is nowhere else for it
    to go — no recipient is looked up and no connection is ever made outwards."""

    async def handle_DATA(self, server, session, envelope) -> str:
        raw = envelope.original_content or envelope.content or b""
        try:
            keep_message(bytes(raw), envelope.mail_from or "", [str(r) for r in envelope.rcpt_tos])
        except Exception as e:
            # Whatever went wrong, the listener stays up and the sender is told, rather than the
            # connection dropping in the middle of someone's test.
            log.warning("mail catcher could not store a message: %s", e)
            return "451 Could not store the message on this computer"
        return "250 Message accepted"


# ---- STARTTLS, with a certificate this computer makes for itself ----

CERT_FILE = "starttls-cert.pem"
KEY_FILE = "starttls-key.pem"
CERT_YEARS = 5


def _certificate(d: Path, host: str) -> Tuple[Path, Path]:
    """The certificate the catcher offers, made once and kept. It is self-signed and nobody can
    check it: it exists so a client that opens with STARTTLS gets an answer, not to prove anything,
    which is why whoever points a real client here has to turn certificate checking off."""
    from connectors.paths import write_private
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID

    cert_file, key_file = d / CERT_FILE, d / KEY_FILE
    if _still_good(cert_file, key_file):
        return cert_file, key_file

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, host or DEFAULT_HOST)])
    names = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address(DEFAULT_HOST))]
    if host and host not in ("localhost", DEFAULT_HOST):
        try:
            names.append(x509.IPAddress(ipaddress.ip_address(host)))
        except ValueError:
            names.append(x509.DNSName(host))
    now = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder()
            .subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(days=1))
            .not_valid_after(now + timedelta(days=365 * CERT_YEARS))
            .add_extension(x509.SubjectAlternativeName(names), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .sign(key, hashes.SHA256()))
    write_private(key_file, key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                              serialization.NoEncryption()))
    write_private(cert_file, cert.public_bytes(serialization.Encoding.PEM))
    return cert_file, key_file


def _still_good(cert_file: Path, key_file: Path) -> bool:
    """A certificate that has run out would fail only at the client, months from now and far from
    anything the developer changed, so it is replaced here instead."""
    if not cert_file.exists() or not key_file.exists():
        return False
    try:
        from cryptography import x509
        cert = x509.load_pem_x509_certificate(cert_file.read_bytes())
        until = getattr(cert, "not_valid_after_utc", None) or cert.not_valid_after.replace(tzinfo=timezone.utc)
        return until > datetime.now(timezone.utc) + timedelta(days=1)
    except Exception:
        return False


def starttls_context(host: str = DEFAULT_HOST) -> Optional[ssl.SSLContext]:
    """The context STARTTLS uses, or None when one could not be made: then the catcher still takes
    plain mail, and the log says why a client that insists on TLS is being turned away."""
    d = _dir()
    key = str(d)
    if key in _tls_contexts:
        return _tls_contexts[key]
    try:
        cert_file, key_file = _certificate(d, host)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(str(cert_file), str(key_file))
    except Exception as e:
        log.warning("Mail Catcher: STARTTLS will not be offered (%s). A client that insists on TLS "
                    "will get '454 TLS not available' and give up; plain SMTP still works.", e)
        return None
    _tls_contexts[key] = context
    return context


def _accept_any_login(server, session, envelope, mechanism, auth_data):
    """Any user name and password, and auth_data is dropped here unread: a product configured for a
    real provider has its own SMTP credentials set and should not have to be changed to be tested,
    and a test tool is no place to collect them. Nothing here is protected for them to protect."""
    from aiosmtpd.smtp import AuthResult
    return AuthResult(success=True)


def _free_port(host: str) -> int:
    with socket.socket() as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


def _claim(host: str, port: int) -> None:
    """Fail here if the address is taken: aiosmtpd reports a bind error only after waiting out its
    whole ready timeout, which is five seconds of nothing happening for someone who simply has
    another mail catcher running."""
    try:
        with socket.socket() as s:
            s.bind((host, port))
    except OSError as e:
        raise HTTPException(409, f"{host} port {port} cannot be listened on: {e}. Stop whatever is using it, or choose another port.")


def start_listener(port: int) -> None:
    global _listener, _started_at, _port, _host
    if _listener is not None:
        return
    from aiosmtpd.controller import Controller
    host = bind_host()
    want = int(port) if port else _free_port(host)
    _claim(host, want)
    # server_hostname is the name in the greeting and in the Received header it writes. Given here
    # because aiosmtpd otherwise calls socket.getfqdn() for every connection, which waits on reverse
    # DNS: seconds per message on a machine whose network cannot answer, and the computer's own name
    # in every caught message for no good reason.
    #
    # tls_context offers STARTTLS; require_starttls stays off, so a plain client is unaffected and a
    # client configured for a provider that demands TLS still gets an answer. auth_require_tls is
    # aiosmtpd's own default of True and would refuse AUTH on a plain connection, which looks like a
    # network fault rather than a setting.
    controller = Controller(_Catcher(), hostname=host, port=want, server_hostname=host,
                            authenticator=_accept_any_login, auth_require_tls=False,
                            tls_context=starttls_context(host), require_starttls=False,
                            data_size_limit=MAX_MESSAGE_BYTES)
    try:
        controller.start()
    except OSError as e:
        raise HTTPException(409, f"{host} port {want} cannot be listened on: {e}. Stop whatever is using it, or choose another port.")
    except Exception as e:  # pragma: no cover - defensive
        raise HTTPException(500, f"The mail catcher could not start: {e}")
    if host != DEFAULT_HOST:
        log.warning("Mail Catcher is listening on %s port %s, not only on this computer: every message sent to it is accepted.", host, want)
    _listener = controller
    _started_at = _now()
    _port = want
    _host = host


def stop_listener() -> None:
    global _listener, _started_at
    if _listener is None:
        return
    try:
        _listener.stop()
    except Exception as e:  # pragma: no cover - defensive
        log.warning("mail catcher did not stop cleanly: %s", e)
    _listener = None
    _started_at = None


def _status() -> dict:
    messages = _load()
    return {
        "running": _listener is not None,
        "host": _host if _listener is not None else bind_host(),
        # Stopped, it offers the usual port again; the screen remembers whatever the user chose.
        "port": _port if _listener is not None else DEFAULT_PORT,
        "started_at": _started_at,
        "messages": len(messages),
        "bytes": sum(m.get("size", 0) for m in messages),
        "limits": {"messages": MAX_MESSAGES, "bytes": MAX_TOTAL_BYTES, "message_bytes": MAX_MESSAGE_BYTES},
    }


# ---- routes ----

class StartReq(BaseModel):
    """0: any free port, for when something else already has 1025."""
    port: int = DEFAULT_PORT


@router.get("/status")
async def status():
    refuse_public()
    return _status()


@router.post("/start")
async def start(req: StartReq):
    refuse_public()
    if not 0 <= req.port <= 65535:
        raise HTTPException(400, "A port is a number from 0 to 65535.")
    start_listener(req.port)
    return _status()


@router.post("/stop")
async def stop():
    refuse_public()
    stop_listener()
    return _status()


def _summary(entry: dict) -> dict:
    out = {k: v for k, v in entry.items() if k != "text"}
    out["preview"] = " ".join((entry.get("text") or "").split())[:PREVIEW_CHARS]
    return out


@router.get("/messages")
async def messages(to: str = "", q: str = "", limit: int = MAX_MESSAGES):
    refuse_public()
    found = _load()
    if to:
        needle = to.strip().lower()
        found = [m for m in found if any(needle in a.lower() for a in [*m.get("to", []), *m.get("cc", []), *m.get("envelope_to", [])])]
    if q:
        needle = q.strip().lower()
        found = [m for m in found if needle in m.get("subject", "").lower() or needle in m.get("text", "").lower()]
    newest = list(reversed(found))[:max(1, min(int(limit), MAX_MESSAGES))]
    return {"messages": [_summary(m) for m in newest], "total": len(found)}


def _entry(mid: str) -> dict:
    found = next((m for m in _load() if m["id"] == mid), None)
    if found is None:
        raise HTTPException(404, "That message is not in the inbox: it was deleted, or dropped to make room.")
    return found


def _raw(mid: str) -> bytes:
    try:
        return (_dir() / f"{mid}.eml").read_bytes()
    except OSError:
        raise HTTPException(404, "The message itself is no longer on disk.")


@router.get("/messages/{mid}")
async def read(mid: str):
    refuse_public()
    entry = _entry(mid)
    parsed = parse_message(_raw(mid))
    return {**_summary(entry), **parsed, "attachments": parsed["attachments"]}


@router.get("/messages/{mid}/raw")
async def raw(mid: str):
    refuse_public()
    _entry(mid)
    return Response(_raw(mid), media_type="message/rfc822",
                    headers={"Content-Disposition": f'attachment; filename="{mid}.eml"'})


@router.delete("/messages/{mid}")
async def delete(mid: str):
    refuse_public()
    with _lock:
        _entry(mid)
        _save([m for m in _load() if m["id"] != mid])
    _forget([mid])
    return _status()


@router.delete("/messages")
async def clear():
    refuse_public()
    with _lock:
        gone = [m["id"] for m in _load()]
        _save([])
    _forget(gone)
    return _status()
