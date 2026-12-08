"""HTTP proxy for the Studio HTTP Client and REST API Tester, so requests are not limited by browser CORS rules.

POST /http/send. The original contract (method, url, headers, body, body_base64, timeout,
follow_redirects -> status, status_text, http_version, url, headers, body, elapsed_ms, size,
truncated, redirects) is unchanged; everything added since is optional on the way in and additive
on the way out: multipart parts with files, redirect limit, TLS verification toggle, phase timings,
the redirect chain, TLS session details, the remote address, a cookie jar, HTTP/2, an outgoing
proxy, a client certificate and an extra CA certificate.

Cookie jar
----------
A request may name a jar (`cookie_jar`, any id; the REST API Tester uses one per environment).
Jars live in this process's memory only: they are lost when the backend restarts, are never
written to disk, and need a single-worker backend (which is how the desktop backend runs). At
most _MAX_JARS jars are kept (the least recently used is dropped) and _MAX_COOKIES cookies per
jar (_MAX_PER_DOMAIN per domain); expired cookies go first, then the least recently used.

Cookies follow RFC 6265: host-only cookies unless a Domain attribute is given, a Domain that
does not domain-match the request host is rejected, default path and path matching, Secure,
HttpOnly (kept as a flag), Expires and Max-Age (Max-Age wins; a time in the past deletes the
cookie), SameSite (stored and shown; the proxy is not a web page, so every request counts as
same-site) and the sending order (longer paths first, then older cookies). From the later drafts
(6265bis): a Secure cookie set over plain http is rejected, and the __Secure- and __Host- name
prefixes are enforced. localhost, *.localhost, 127.0.0.1 and ::1 count as secure origins.
The Public Suffix List is not bundled: a Domain with a single label ("com", "local") is rejected
unless it is the request host itself, but a multi-label suffix such as "co.uk" is not recognised.
Cookies are not separated by port or scheme, as the RFC says.

Redirects are followed here one hop at a time rather than inside httpx, so a Set-Cookie on a 302
is stored and then sent to the next hop under the same rules, and each hop is timed on its own.
When no jar is named, a throwaway jar is used for the one request, so cookies still carry across
its redirects (what the route did before jars existed) and nothing is kept.

Cookie manager: GET /http/cookies, PUT /http/cookies, DELETE /http/cookies, GET /http/cookies/jars.
GET /http/engine says what this module can do, so the app can tell a backend that has not been
restarted (404) from a current one.

Timing
------
`timing` describes the last hop: connect_ms and tls_ms are null when that hop reused a
connection; connect_ms includes the connection's own name lookup; dns_ms is a separate lookup of
the last hop's host made just before it; send_ms is writing the request, wait_ms is from the
request being written to the response headers, first_byte_ms is from the start of the hop to the
response headers (connect + TLS + send + wait), download_ms is reading the body, total_ms covers
every hop. Each entry of `chain` carries the same phases for its own hop.
"""
import asyncio
import base64
import calendar
import importlib.util
import ipaddress
import logging
import os
import re
import ssl
import tempfile
import time
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple, Union
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from . import outbound

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/http")

_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
# Any other RFC 9110 token (PROPFIND, PURGE, QUERY, ...) is passed through as a custom method.
_METHOD_TOKEN = re.compile(r"^[A-Z][A-Z0-9_-]{0,23}$")
_BLOCKED_METHODS = {"CONNECT"}
_MAX_BODY = 25 * 1024 * 1024  # response bodies above this are cut off
_MAX_UPLOAD = 100 * 1024 * 1024  # request bodies above this are refused
# Headers the proxy must set itself; forwarding the browser's values would corrupt the request.
_SKIP_REQUEST_HEADERS = outbound.SKIP_REQUEST_HEADERS

_MAX_JARS = 64
_MAX_COOKIES = 600  # per jar
_MAX_PER_DOMAIN = 180
_MAX_COOKIE_BYTES = 4096  # name + value, as browsers limit it
_MAX_PEM = 256 * 1024
_H2_NOTE = "HTTP/2 needs the h2 package in the backend: pip install 'httpx[http2]'"


class Part(BaseModel):
    """One multipart/form-data part: a text field (`value`) or a file (`data_base64`)."""
    name: str
    value: Optional[str] = None
    filename: Optional[str] = None
    content_type: Optional[str] = None
    data_base64: Optional[str] = None


class SendRequest(BaseModel):
    method: str = "GET"
    url: str
    headers: Dict[str, str] = Field(default_factory=dict)
    body: Optional[str] = None
    # When set, `body` is base64 and is sent as raw bytes.
    body_base64: bool = False
    # When set, the body is built as multipart/form-data from these parts and `body` is ignored.
    multipart: Optional[List[Part]] = None
    timeout: float = Field(default=30, gt=0, le=300)
    follow_redirects: bool = True
    max_redirects: int = Field(default=20, ge=0, le=50)
    # Off accepts self-signed, expired and wrong-host certificates.
    verify_tls: bool = True
    # The id of an in-memory cookie jar. Without one, cookies only live for this request's redirects.
    cookie_jar: Optional[str] = Field(default=None, max_length=128)
    # Send the jar's matching cookies / keep the cookies the responses set.
    send_cookies: bool = True
    store_cookies: bool = True
    # Ask for HTTP/2 (https only; needs the h2 package, otherwise HTTP/1.1 is used and a note says so).
    http2: bool = False
    # Send through this proxy: http://[user:pass@]host:port or https://... (socks5:// needs the socksio package).
    proxy: Optional[str] = Field(default=None, max_length=2048)
    # Client certificate for mutual TLS, and its private key (the key may also be inside client_cert_pem).
    client_cert_pem: Optional[str] = Field(default=None, max_length=_MAX_PEM)
    client_key_pem: Optional[str] = Field(default=None, max_length=_MAX_PEM)
    # Extra CA certificates to trust, on top of the standard ones.
    ca_cert_pem: Optional[str] = Field(default=None, max_length=_MAX_PEM)


class _Trace:
    """Collects the httpcore trace events of one hop so its phases can be timed."""

    def __init__(self) -> None:
        self.marks: Dict[str, float] = {}
        self.connections = 0
        self.started = time.perf_counter()

    async def __call__(self, name: str, info: dict) -> None:
        now = time.perf_counter()
        if name == "connection.connect_tcp.started":
            self.connections += 1
        # http11.* or http2.*
        if name.endswith("send_request_headers.started"):
            self.marks["send.started"] = now
        elif name.endswith("send_request_headers.complete") or name.endswith("send_request_body.complete"):
            self.marks["send.complete"] = now
        elif name.endswith("receive_response_headers.complete"):
            self.marks["headers.complete"] = now
        elif name.startswith("connection."):
            self.marks[name] = now

    def span(self, a: str, b: str) -> Optional[float]:
        if a in self.marks and b in self.marks and self.marks[b] >= self.marks[a]:
            return round((self.marks[b] - self.marks[a]) * 1000, 1)
        return None

    def phases(self) -> dict:
        first = self.marks.get("headers.complete")
        return {
            "connect_ms": self.span("connection.connect_tcp.started", "connection.connect_tcp.complete"),
            "tls_ms": self.span("connection.start_tls.started", "connection.start_tls.complete"),
            "send_ms": self.span("send.started", "send.complete"),
            "wait_ms": self.span("send.complete", "headers.complete"),
            "first_byte_ms": round((first - self.started) * 1000, 1) if first is not None else None,
        }


# ------------------------------------------------------------------------------------------------
# Cookie jar (RFC 6265)
# ------------------------------------------------------------------------------------------------

@dataclass
class _Cookie:
    name: str
    value: str
    domain: str  # lower case, no leading dot
    host_only: bool
    path: str
    expires: Optional[float]  # epoch seconds; None for a session cookie
    secure: bool
    http_only: bool
    same_site: str  # "Strict", "Lax", "None" or "" when not given
    created: float
    last_access: float

    @property
    def key(self) -> Tuple[str, str, str]:
        return (self.name, self.domain, self.path)

    def expired(self, now: float) -> bool:
        return self.expires is not None and self.expires <= now


def _iso(ts: Optional[float]) -> Optional[str]:
    if ts is None:
        return None
    try:
        return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (OverflowError, OSError, ValueError):
        return "9999-12-31T23:59:59Z"


def _record(c: _Cookie, now: Optional[float] = None) -> dict:
    now = time.time() if now is None else now
    return {"name": c.name, "value": c.value, "domain": c.domain, "host_only": c.host_only, "path": c.path,
            "expires": _iso(c.expires), "secure": c.secure, "http_only": c.http_only, "same_site": c.same_site,
            "created": _iso(c.created), "expired": c.expired(now)}


class _Jar:
    def __init__(self) -> None:
        self.cookies: Dict[Tuple[str, str, str], _Cookie] = {}

    def purge(self, now: float) -> None:
        for k in [k for k, c in self.cookies.items() if c.expired(now)]:
            del self.cookies[k]

    def put(self, c: _Cookie, now: float) -> None:
        self.cookies[c.key] = c
        same = [x for x in self.cookies.values() if x.domain == c.domain]
        if len(same) > _MAX_PER_DOMAIN or len(self.cookies) > _MAX_COOKIES:
            self.purge(now)
            self.cookies.setdefault(c.key, c)
        for pool, cap in ((lambda: [x for x in self.cookies.values() if x.domain == c.domain], _MAX_PER_DOMAIN),
                          (lambda: list(self.cookies.values()), _MAX_COOKIES)):
            items = pool()
            if len(items) > cap:
                for old in sorted((x for x in items if x is not c), key=lambda x: x.last_access)[: len(items) - cap]:
                    del self.cookies[old.key]


_JARS: "OrderedDict[str, _Jar]" = OrderedDict()


def _jar_id(value: Optional[str]) -> str:
    jid = (value or "").strip()
    if not jid:
        raise HTTPException(status_code=400, detail="Give the id of a cookie jar.")
    if len(jid) > 128:
        raise HTTPException(status_code=400, detail="The cookie jar id is longer than 128 characters.")
    return jid


def _get_jar(jid: str, create: bool = True) -> Optional[_Jar]:
    jar = _JARS.get(jid)
    if jar is None:
        if not create:
            return None
        jar = _JARS[jid] = _Jar()
        while len(_JARS) > _MAX_JARS:
            _JARS.popitem(last=False)
    _JARS.move_to_end(jid)
    return jar


def _host(value: str) -> str:
    return (value or "").strip().strip("[]").rstrip(".").lower()


def _secure_origin(scheme: str, host: str) -> bool:
    """https, or a host browsers treat as trustworthy over plain http."""
    return scheme == "https" or host in ("localhost", "127.0.0.1", "::1") or host.endswith(".localhost")


def _domain_match(host: str, domain: str) -> bool:
    """RFC 6265 section 5.1.3."""
    if host == domain:
        return True
    return host.endswith("." + domain) and not _is_ip(host)


def _default_path(request_path: str) -> str:
    """RFC 6265 section 5.1.4."""
    if not request_path or not request_path.startswith("/"):
        return "/"
    cut = request_path.rfind("/")
    return "/" if cut <= 0 else request_path[:cut]


def _path_match(request_path: str, cookie_path: str) -> bool:
    request_path = request_path or "/"
    if request_path == cookie_path:
        return True
    if request_path.startswith(cookie_path):
        return cookie_path.endswith("/") or request_path[len(cookie_path)] == "/"
    return False


_DATE_DELIMS = re.compile(r"[\x09\x20-\x2F\x3B-\x40\x5B-\x60\x7B-\x7E]+")
_MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}


def _parse_cookie_date(text: str) -> Optional[float]:
    """The lenient cookie-date algorithm of RFC 6265 section 5.1.1. None when it is not a date."""
    clock = day = month = year = None
    for tok in _DATE_DELIMS.split(text or ""):
        if not tok:
            continue
        if clock is None:
            m = re.match(r"^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:\D.*)?$", tok)
            if m:
                clock = tuple(int(x) for x in m.groups())
                continue
        if day is None:
            m = re.match(r"^(\d{1,2})(?:\D.*)?$", tok)
            if m:
                day = int(m.group(1))
                continue
        if month is None and tok[:3].lower() in _MONTHS:
            month = _MONTHS[tok[:3].lower()]
            continue
        if year is None:
            m = re.match(r"^(\d{2,4})(?:\D.*)?$", tok)
            if m:
                year = int(m.group(1))
                year += 1900 if 70 <= year <= 99 else 2000 if 0 <= year <= 69 else 0
    if clock is None or day is None or month is None or year is None:
        return None
    if not (1 <= day <= 31) or year < 1601 or clock[0] > 23 or clock[1] > 59 or clock[2] > 59:
        return None
    try:
        return float(calendar.timegm(datetime(year, month, day, *clock).timetuple()))
    except ValueError:
        return None


def _parse_set_cookie(header: str) -> Tuple[Optional[Tuple[str, str]], dict, Optional[str]]:
    """RFC 6265 section 5.2: ((name, value), attributes, problem). The last of a repeated attribute wins."""
    first, _, rest = header.partition(";")
    if "=" not in first:
        return None, {}, "It has no name=value pair."
    name, _, value = first.partition("=")
    name, value = name.strip(" \t"), value.strip(" \t")
    if not name:
        return None, {}, "It has no name."
    # Quotes around a value are part of it and are sent back as they came.
    attrs: dict = {}
    for piece in rest.split(";") if rest else []:
        k, _, v = piece.partition("=")
        k, v = k.strip(" \t").lower(), v.strip(" \t")
        if k == "expires":
            ts = _parse_cookie_date(v)
            if ts is not None:
                attrs["expires"] = ts
        elif k == "max-age":
            if re.match(r"^-?\d+$", v):
                attrs["max-age"] = int(v)
        elif k == "domain":
            if v:
                attrs["domain"] = v.lstrip(".").rstrip(".").lower() if v != "." else ""
        elif k == "path":
            attrs["path"] = v if v.startswith("/") else None
        elif k == "secure":
            attrs["secure"] = True
        elif k == "httponly":
            attrs["httponly"] = True
        elif k == "samesite":
            attrs["samesite"] = {"strict": "Strict", "lax": "Lax", "none": "None"}.get(v.lower(), "")
    return (name, value), attrs, None


def _store_set_cookies(jar: _Jar, url: httpx.URL, values: List[str], now: float,
                       stored: List[dict], rejected: List[dict]) -> None:
    """Apply the Set-Cookie headers of one response to the jar (RFC 6265 section 5.3)."""
    scheme, host, req_path = url.scheme.lower(), _host(url.host), url.path or "/"
    for header in values:
        pair, attrs, problem = _parse_set_cookie(header)
        if pair is None:
            rejected.append({"name": header.split("=")[0].split(";")[0].strip()[:80], "reason": problem, "url": str(url)})
            continue
        name, value = pair

        def reject(reason: str) -> None:
            rejected.append({"name": name, "reason": reason, "url": str(url)})

        if len(name.encode("utf-8", "replace")) + len(value.encode("utf-8", "replace")) > _MAX_COOKIE_BYTES:
            reject("The name and value together are larger than 4096 bytes.")
            continue
        domain_attr = attrs.get("domain") or ""
        host_only = True
        domain = host
        if domain_attr:
            if "." not in domain_attr and not _is_ip(domain_attr) and ":" not in domain_attr:
                # No Public Suffix List here: a single label ("com", "local") is treated as a public suffix.
                if domain_attr != host:
                    reject(f'Domain "{domain_attr}" is a top-level name, so a cookie cannot be set for all of it.')
                    continue
            elif not _domain_match(host, domain_attr):
                reject(f'Domain "{domain_attr}" does not match the host {host}.')
                continue
            elif not _is_ip(host):
                host_only, domain = False, domain_attr
        secure = bool(attrs.get("secure"))
        if secure and not _secure_origin(scheme, host):
            reject("A Secure cookie cannot be set over plain http.")
            continue
        path = attrs.get("path") or _default_path(req_path)
        lowered = name.lower()
        if lowered.startswith("__secure-") and not secure:
            reject("A name starting with __Secure- needs the Secure attribute.")
            continue
        if lowered.startswith("__host-") and not (secure and not domain_attr and attrs.get("path") == "/"):
            reject("A name starting with __Host- needs Secure, Path=/ and no Domain attribute.")
            continue
        if "max-age" in attrs:
            expires: Optional[float] = now + attrs["max-age"] if attrs["max-age"] > 0 else 0.0
        else:
            expires = attrs.get("expires")
        key = (name, domain, path)
        old = jar.cookies.get(key)
        cookie = _Cookie(name=name, value=value, domain=domain, host_only=host_only, path=path, expires=expires,
                         secure=secure, http_only=bool(attrs.get("httponly")), same_site=attrs.get("samesite", ""),
                         created=old.created if old else now, last_access=now)
        if cookie.expired(now):
            # An expiry in the past is how a server deletes a cookie.
            if old is not None:
                del jar.cookies[key]
            stored.append({**_record(cookie, now), "action": "removed" if old is not None else "expired", "url": str(url)})
            continue
        jar.put(cookie, now)
        stored.append({**_record(cookie, now), "action": "updated" if old else "added", "url": str(url)})


def _cookies_for(jar: _Jar, url: httpx.URL, now: float) -> List[_Cookie]:
    """The jar's cookies to send to this URL, in sending order (RFC 6265 section 5.4)."""
    scheme, host, path = url.scheme.lower(), _host(url.host), url.path or "/"
    jar.purge(now)
    secure_ok = _secure_origin(scheme, host)
    out = []
    for c in jar.cookies.values():
        if c.host_only:
            if host != c.domain:
                continue
        elif not _domain_match(host, c.domain):
            continue
        if not _path_match(path, c.path) or (c.secure and not secure_ok):
            continue
        out.append(c)
    out.sort(key=lambda c: (-len(c.path), c.created))
    for c in out:
        c.last_access = now
    return out


def _split_cookie_header(value: str) -> List[Tuple[str, str]]:
    pairs = []
    for piece in (value or "").split(";"):
        piece = piece.strip()
        if not piece:
            continue
        name, eq, val = piece.partition("=")
        pairs.append((name.strip(), val.strip()) if eq else ("", piece))
    return pairs


def _cookie_header(jar: Optional[_Jar], url: httpx.URL, user: List[Tuple[str, str]], now: float,
                   sent: List[dict], hop: int) -> Optional[str]:
    """The Cookie header for one hop: the jar's matching cookies, then the caller's own (which win on a name clash)."""
    pieces: List[str] = []
    mine = {n for n, _ in user}
    for c in (_cookies_for(jar, url, now) if jar is not None else []):
        if c.name in mine:
            continue
        pieces.append(f"{c.name}={c.value}")
        sent.append({"name": c.name, "value": c.value, "domain": c.domain, "path": c.path, "source": "jar",
                     "hop": hop, "url": str(url)})
    for n, v in user:
        pieces.append(f"{n}={v}" if n else v)
        sent.append({"name": n, "value": v, "domain": _host(url.host), "path": "", "source": "header",
                     "hop": hop, "url": str(url)})
    return "; ".join(pieces) if pieces else None


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        return False


async def _dns_ms(host: str, port: int) -> Optional[float]:
    """Time one name lookup. A separate lookup from the one the connection makes."""
    if not host or _is_ip(host):
        return None
    started = time.perf_counter()
    try:
        await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host, port), timeout=10)
    except Exception:
        return None
    return round((time.perf_counter() - started) * 1000, 1)


def _name(seq) -> str:
    """Flatten an ssl getpeercert() subject/issuer into 'CN=..., O=...'."""
    short = {"commonName": "CN", "organizationName": "O", "organizationalUnitName": "OU", "countryName": "C",
             "stateOrProvinceName": "ST", "localityName": "L"}
    return ", ".join(f"{short.get(k, k)}={v}" for rdn in seq or () for k, v in rdn)


def _tls_info(resp: httpx.Response) -> Optional[dict]:
    stream = resp.extensions.get("network_stream")
    if stream is None:
        return None
    try:
        ssl_obj = stream.get_extra_info("ssl_object")
    except Exception:
        ssl_obj = None
    if ssl_obj is None:
        return None
    info: dict = {"version": ssl_obj.version()}
    cipher = ssl_obj.cipher()
    if cipher:
        info["cipher"] = cipher[0]
    try:
        info["alpn"] = ssl_obj.selected_alpn_protocol()
        cert = ssl_obj.getpeercert()  # empty when verification is off
    except Exception:
        cert = None
    if cert:
        info["subject"] = _name(cert.get("subject"))
        info["issuer"] = _name(cert.get("issuer"))
        info["valid_from"] = cert.get("notBefore")
        info["valid_to"] = cert.get("notAfter")
        info["alt_names"] = [v for _, v in cert.get("subjectAltName", ())][:50]
    return info


def _remote(resp: httpx.Response) -> Optional[str]:
    stream = resp.extensions.get("network_stream")
    try:
        addr = stream.get_extra_info("server_addr") if stream is not None else None
    except Exception:
        addr = None
    return f"{addr[0]}:{addr[1]}" if addr else None


def _decode(data: str, what: str) -> bytes:
    try:
        return base64.b64decode(data, validate=False)
    except Exception:
        raise HTTPException(status_code=400, detail=f"{what} is not valid base64.")


def _has(module: str) -> bool:
    try:
        return importlib.util.find_spec(module) is not None
    except (ImportError, ValueError):
        return False


def _tls_setting(req: SendRequest) -> Union[ssl.SSLContext, bool]:
    """What to pass as httpx `verify`: a plain flag, or a context carrying the extra CA and client certificate."""
    cert, key, ca = (req.client_cert_pem or "").strip(), (req.client_key_pem or "").strip(), (req.ca_cert_pem or "").strip()
    if not (cert or key or ca):
        return req.verify_tls
    if key and not cert:
        raise HTTPException(status_code=400, detail="A client key was given without a client certificate.")
    ctx = httpx.create_ssl_context(verify=req.verify_tls)
    if ca:
        try:
            ctx.load_verify_locations(cadata=ca)
        except (ssl.SSLError, ValueError) as e:
            raise HTTPException(status_code=400, detail=f"The CA certificate could not be read as PEM: {e}")
    if cert:
        # The ssl module only loads a certificate chain from files: write them readable by this user
        # only, load them, and delete them straight away.
        paths = []
        try:
            for text in (cert, key):
                if not text:
                    paths.append(None)
                    continue
                fd, path = tempfile.mkstemp(prefix="devvy-mtls-", suffix=".pem")
                paths.append(path)
                try:
                    os.fchmod(fd, 0o600)
                    os.write(fd, (text + "\n").encode("utf-8"))
                finally:
                    os.close(fd)
            ctx.load_cert_chain(paths[0], keyfile=paths[1])
        except (ssl.SSLError, ValueError, OSError) as e:
            raise HTTPException(status_code=400, detail="The client certificate or key could not be loaded "
                                                        f"(PEM, key not password-protected, key matching the certificate): {e}")
        finally:
            for path in paths:
                if path:
                    try:
                        os.unlink(path)
                    except OSError:
                        pass
    return ctx


def _proxy_setting(value: Optional[str]) -> Optional[str]:
    proxy = (value or "").strip()
    if not proxy:
        return None
    parts = urlsplit(proxy)
    scheme = parts.scheme.lower()
    if scheme in ("socks5", "socks5h", "socks4", "socks4a", "socks"):
        if scheme not in ("socks5", "socks5h") or not _has("socksio"):
            raise HTTPException(status_code=400, detail="SOCKS proxies need the socksio package in the backend "
                                                        "(pip install 'httpx[socks]') and only SOCKS5 is supported. "
                                                        "Use an http:// or https:// proxy.")
    elif scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="The proxy must be an http:// or https:// URL, for example http://127.0.0.1:8080.")
    if not parts.hostname:
        raise HTTPException(status_code=400, detail="The proxy URL has no host.")
    return proxy


@router.get("/engine")
async def engine():
    """What this proxy can do. A backend from before the cookie jar answers 404 here."""
    return {"http2": _has("h2"), "cookie_jar": True, "version": 2, "socks_proxy": _has("socksio"),
            "proxy": True, "client_certificate": True, "max_jars": _MAX_JARS, "max_cookies_per_jar": _MAX_COOKIES}


@router.post("/send")
async def send(req: SendRequest, http_request: Request):
    method = req.method.strip().upper()
    if method in _BLOCKED_METHODS or (method not in _METHODS and not _METHOD_TOKEN.match(method)):
        raise HTTPException(status_code=400, detail=f"Unsupported method: {req.method}")
    url = req.url.strip()
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https"):
        raise HTTPException(status_code=400, detail="Only http and https URLs can be requested.")
    if not parts.netloc:
        raise HTTPException(status_code=400, detail="The URL has no host.")

    headers = {k: v for k, v in req.headers.items() if k.strip() and k.strip().lower() not in _SKIP_REQUEST_HEADERS}
    for k in list(headers):
        if not k.isascii():
            raise HTTPException(status_code=400, detail=f'The header name "{k}" has characters that cannot be sent in a header. '
                                                        "Use letters, digits and - only.")
    content = None
    files = None
    sent_bytes = 0
    if method not in ("GET", "HEAD"):
        if req.multipart is not None:
            # httpx writes the boundary, so a Content-Type set by the caller must not survive.
            headers = {k: v for k, v in headers.items() if k.strip().lower() != "content-type"}
            files = []
            for p in req.multipart:
                if not p.name:
                    continue
                if p.data_base64 is not None:
                    data = _decode(p.data_base64, f'The file for "{p.name}"')
                    sent_bytes += len(data)
                    files.append((p.name, (p.filename or "file", data, p.content_type or "application/octet-stream")))
                else:
                    value = (p.value or "").encode("utf-8")
                    sent_bytes += len(value)
                    files.append((p.name, (None, value, p.content_type) if p.content_type else (None, value)))
            if not files:
                files, content = None, b""
        elif req.body is not None and req.body != "":
            content = _decode(req.body, "The body") if req.body_base64 else req.body.encode("utf-8")
            sent_bytes = len(content)
        if sent_bytes > _MAX_UPLOAD:
            raise HTTPException(status_code=413, detail="The request body is larger than 100 MB.")

    try:
        parts.port
    except ValueError:
        raise HTTPException(status_code=400, detail="The port in the URL is not valid.")

    # Cookies: the caller's own Cookie header is kept apart so it can be merged with the jar on each hop.
    user_cookies: List[Tuple[str, str]] = []
    for k in [k for k in headers if k.strip().lower() == "cookie"]:
        user_cookies += _split_cookie_header(headers.pop(k))
    jar_id = _jar_id(req.cookie_jar) if req.cookie_jar is not None and req.cookie_jar.strip() else None
    jar = _get_jar(jar_id) if jar_id else _Jar()  # no id: a jar for this request's redirects only
    cookies_sent: List[dict] = []
    cookies_stored: List[dict] = []
    cookies_rejected: List[dict] = []

    notes: List[str] = []
    h2_available = _has("h2")
    use_h2 = req.http2 and h2_available
    if req.http2 and not h2_available:
        notes.append(_H2_NOTE)
    proxy = _proxy_setting(req.proxy)
    verify = _tls_setting(req)
    # The public server and paired websites may only reach public addresses (outbound.py).
    restrict = outbound.restricted(http_request.scope)
    if restrict:
        await outbound.check_url(url)

    started = time.perf_counter()
    resp: Optional[httpx.Response] = None
    try:
        try:
            client = httpx.AsyncClient(timeout=req.timeout, follow_redirects=False,
                                       **outbound.client_kwargs(restrict, verify=verify, http2=use_h2, proxy=proxy))
        except ValueError as e:
            raise HTTPException(status_code=400, detail=f"The proxy URL is not valid: {e}")
        async with client:
            # httpx encodes header values as ASCII only: send other text as UTF-8 bytes, as curl does.
            headers = {k: (v.encode("utf-8") if isinstance(v, str) and not v.isascii() else v) for k, v in headers.items()}
            request = client.build_request(method, url, headers=headers, content=content, files=files)
            origin_host = _host(request.url.host)
            chain: List[dict] = []
            connections = 0
            dns_by_host: Dict[str, Optional[float]] = {}
            while True:
                hop_host = _host(request.url.host)
                if hop_host not in dns_by_host:
                    dns_by_host[hop_host] = None if proxy else await _dns_ms(
                        request.url.host, request.url.port or (443 if request.url.scheme == "https" else 80))
                # The caller's Cookie header belongs to the host it was written for, not to wherever a redirect leads.
                cookie = _cookie_header(jar if req.send_cookies else None, request.url,
                                        user_cookies if hop_host == origin_host else [], time.time(), cookies_sent, len(chain))
                if "cookie" in request.headers:
                    del request.headers["cookie"]
                if cookie:
                    request.headers["Cookie"] = cookie
                trace = _Trace()
                request.extensions = {**request.extensions, "trace": trace}
                resp = await client.send(request, stream=True, follow_redirects=False)
                first_byte = time.perf_counter()
                connections += trace.connections
                hop_timing = {"dns_ms": dns_by_host[hop_host] if trace.connections else None, **trace.phases()}
                if req.store_cookies:
                    _store_set_cookies(jar, request.url, resp.headers.get_list("set-cookie"), time.time(),
                                       cookies_stored, cookies_rejected)
                nxt = resp.next_request
                if not (req.follow_redirects and nxt is not None):
                    break
                if len(chain) >= req.max_redirects:
                    raise httpx.TooManyRedirects("Exceeded maximum allowed redirects.", request=request)
                if restrict and proxy:
                    await outbound.check_url(str(nxt.url))  # through a proxy, the proxy connects: check each hop here
                # Drain the redirect's (small) body so the connection can be reused for the next hop.
                drained = 0
                async for chunk in resp.aiter_raw():
                    drained += len(chunk)
                    if drained > 1024 * 1024:
                        break
                chain.append({"status": resp.status_code, "status_text": resp.reason_phrase, "url": str(resp.url),
                              "location": resp.headers.get("location", ""),
                              "elapsed_ms": round((time.perf_counter() - trace.started) * 1000, 1),
                              # Additions
                              "method": request.method, "http_version": resp.http_version,
                              "remote_address": _remote(resp), "timing": hop_timing})
                await resp.aclose()
                resp = None
                request = nxt

            tls = _tls_info(resp)
            remote = _remote(resp)
            chunks, size, truncated = [], 0, False
            async for chunk in resp.aiter_bytes():
                size += len(chunk)
                if size > _MAX_BODY:
                    truncated = True
                    chunks.append(chunk[: len(chunk) - (size - _MAX_BODY)])
                    size = _MAX_BODY
                    break
                chunks.append(chunk)
            body = b"".join(chunks)
            done = time.perf_counter()
            elapsed = (done - started) * 1000
            timing = {
                "dns_ms": hop_timing["dns_ms"],
                "connect_ms": hop_timing["connect_ms"],
                "tls_ms": hop_timing["tls_ms"],
                "send_ms": hop_timing["send_ms"],
                "wait_ms": hop_timing["wait_ms"],
                "download_ms": round((done - first_byte) * 1000, 1),
                "total_ms": round(elapsed, 1),
                "connections": connections,
                # Additions
                "first_byte_ms": hop_timing["first_byte_ms"],
            }
            is_https = resp.url.scheme == "https"
            if use_h2 and resp.http_version != "HTTP/2":
                notes.append("HTTP/2 was asked for but the server answered with " + resp.http_version + "."
                             if is_https else "HTTP/2 is only negotiated over https; this request used " + resp.http_version + ".")
            return {
                "status": resp.status_code,
                "status_text": resp.reason_phrase,
                "http_version": resp.http_version,
                "url": str(resp.url),
                "headers": [[k, v] for k, v in resp.headers.multi_items()],
                "body": base64.b64encode(body).decode("ascii"),
                "elapsed_ms": round(elapsed, 1),
                "size": len(body),
                "truncated": truncated,
                "redirects": len(chain),
                # Additions
                "timing": timing,
                "chain": chain,
                "tls": tls,
                "tls_verified": req.verify_tls if parts.scheme.lower() == "https" or tls else None,
                "remote_address": remote,
                "wire_size": resp.num_bytes_downloaded,
                "request": {"method": resp.request.method, "url": str(resp.request.url),
                            "headers": [[k, v] for k, v in resp.request.headers.multi_items()], "body_size": sent_bytes},
                "cookie_jar": jar_id,
                "cookies_sent": cookies_sent,
                "cookies_stored": cookies_stored,
                "cookies_rejected": cookies_rejected,
                "http2_available": h2_available,
                "http2_used": resp.http_version == "HTTP/2",
                "proxy_used": bool(proxy),
                "client_certificate_used": bool((req.client_cert_pem or "").strip()),
                "notes": notes,
            }
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail=f"No response within {req.timeout:g} seconds.")
    except httpx.TooManyRedirects:
        raise HTTPException(status_code=502, detail=f"More than {req.max_redirects} redirects.")
    except httpx.InvalidURL as e:
        raise HTTPException(status_code=400, detail=f"Invalid URL: {e}")
    except httpx.ProxyError as e:
        raise HTTPException(status_code=502, detail=f"The proxy refused the request: {str(e) or type(e).__name__}")
    except httpx.ConnectError as e:
        msg = str(e) or type(e).__name__
        if "CERTIFICATE_VERIFY_FAILED" in msg or "certificate" in msg.lower():
            raise HTTPException(status_code=502, detail=f"The server's TLS certificate could not be verified: {msg}. "
                                                        "Turn off certificate verification in Settings to send anyway.")
        if proxy:
            raise HTTPException(status_code=502, detail=f"Could not connect through the proxy: {msg}")
        raise HTTPException(status_code=502, detail=f"Could not connect: {msg}")
    except httpx.HTTPError as e:
        raise HTTPException(status_code=502, detail=f"Request failed: {str(e) or type(e).__name__}"
                            + (" (the connection was closed; a server that requires a client certificate does this when none is sent)"
                               if isinstance(e, (httpx.ReadError, httpx.RemoteProtocolError)) and not str(e) else ""))
    finally:
        if resp is not None:
            try:
                await resp.aclose()
            except Exception:
                pass


# ------------------------------------------------------------------------------------------------
# Cookie manager
# ------------------------------------------------------------------------------------------------

class CookieKey(BaseModel):
    name: str
    domain: str
    path: str = "/"


class CookieIn(BaseModel):
    jar: str
    name: str
    value: str = ""
    domain: str
    path: str = "/"
    # ISO 8601 date-time, epoch seconds, or null for a session cookie.
    expires: Optional[Union[float, str]] = None
    secure: bool = False
    http_only: bool = False
    same_site: str = ""
    # False sends the cookie to subdomains as well. Default: host only, unless the domain is written with a leading dot.
    host_only: Optional[bool] = None
    # When editing changed the name, domain or path: the cookie this one replaces.
    replace: Optional[CookieKey] = None


_HOSTNAME = re.compile(r"^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*$")


def _bad(detail: str) -> HTTPException:
    return HTTPException(status_code=400, detail=detail)


def _clean_domain(value: str) -> str:
    domain = (value or "").strip().lower()
    if "://" in domain:
        domain = urlsplit(domain).hostname or ""
    domain = domain.lstrip(".").rstrip(".").strip("[]")
    if not domain:
        raise _bad("Give the cookie a domain, for example api.example.com.")
    if not _is_ip(domain) and not _HOSTNAME.match(domain):
        raise _bad(f'"{value.strip()}" is not a host name. Use a name such as api.example.com, without a port or path.')
    return domain


def _parse_expires(value: Optional[Union[float, str]]) -> Optional[float]:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = value.strip()
    if not text:
        return None
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00").replace("z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        ts = _parse_cookie_date(text)
        if ts is None:
            raise _bad("The expiry is not a date and time. Use the form 2030-01-31T12:00:00Z, or leave it empty for a session cookie.")
        return ts


@router.get("/cookies/jars")
async def cookie_jars():
    now = time.time()
    return {"jars": [{"id": jid, "count": len(jar.cookies), "expired": sum(1 for c in jar.cookies.values() if c.expired(now))}
                     for jid, jar in _JARS.items()], "max_jars": _MAX_JARS}


@router.get("/cookies")
async def cookie_list(jar: str = Query(...)):
    """The cookies of one jar. Expired cookies stay listed (marked) until the jar is next used for a request."""
    jid = _jar_id(jar)
    store = _get_jar(jid, create=False)
    now = time.time()
    items = sorted(store.cookies.values(), key=lambda c: (c.domain, c.path, c.name)) if store else []
    return {"jar": jid, "count": len(items), "cookies": [_record(c, now) for c in items]}


@router.put("/cookies")
async def cookie_save(body: CookieIn):
    jid = _jar_id(body.jar)
    name = body.name.strip()
    if not name:
        raise _bad("Give the cookie a name.")
    if re.search(r"[\x00-\x20\x7f=;,]", name):
        raise _bad("A cookie name cannot contain spaces, control characters or any of = ; ,")
    value = body.value
    if re.search(r"[\x00-\x1f\x7f;]", value):
        raise _bad("A cookie value cannot contain a semicolon, a line break or other control characters. Percent-encode them.")
    if len(name.encode("utf-8")) + len(value.encode("utf-8")) > _MAX_COOKIE_BYTES:
        raise _bad("The name and value together are larger than 4096 bytes.")
    domain = _clean_domain(body.domain)
    host_only = body.host_only if body.host_only is not None else not body.domain.strip().startswith(".")
    if _is_ip(domain):
        host_only = True
    elif not host_only and "." not in domain:
        raise _bad(f'"{domain}" is a single-label name, so the cookie cannot include subdomains. Turn off "Include subdomains".')
    path = body.path.strip() or "/"
    if not path.startswith("/") or re.search(r"[\x00-\x1f\x7f;]", path):
        raise _bad("The path must start with / and cannot contain a semicolon.")
    same_site = {"strict": "Strict", "lax": "Lax", "none": "None", "": ""}.get(body.same_site.strip().lower())
    if same_site is None:
        raise _bad("SameSite must be Strict, Lax, None or empty.")
    lowered = name.lower()
    if lowered.startswith("__secure-") and not body.secure:
        raise _bad("A name starting with __Secure- needs Secure turned on.")
    if lowered.startswith("__host-") and not (body.secure and host_only and path == "/"):
        raise _bad("A name starting with __Host- needs Secure turned on, the path / and no subdomains.")
    expires = _parse_expires(body.expires)

    store = _get_jar(jid)
    now = time.time()
    created = now
    if body.replace is not None:
        gone = store.cookies.pop((body.replace.name.strip(), _clean_domain(body.replace.domain), body.replace.path.strip() or "/"), None)
        if gone is not None:
            created = gone.created
    old = store.cookies.get((name, domain, path))
    cookie = _Cookie(name=name, value=value, domain=domain, host_only=host_only, path=path, expires=expires,
                     secure=body.secure, http_only=body.http_only, same_site=same_site,
                     created=old.created if old else created, last_access=now)
    store.put(cookie, now)
    return {"jar": jid, "action": "updated" if old or body.replace is not None else "added", "cookie": _record(cookie, now)}


@router.delete("/cookies")
async def cookie_delete(jar: str = Query(...), name: Optional[str] = None, domain: Optional[str] = None,
                        path: Optional[str] = None):
    """jar + name + domain (+ path): one cookie. jar + domain: every cookie of that domain. jar only: the whole jar."""
    jid = _jar_id(jar)
    store = _get_jar(jid, create=False)
    if name is not None and not (domain or "").strip():
        raise _bad("To delete one cookie give its domain as well as its name.")
    if path is not None and name is None:
        raise _bad("To delete one cookie give its name as well as its path.")
    if store is None:
        return {"jar": jid, "removed": 0}
    if domain is None or not domain.strip():
        removed = len(store.cookies)
        _JARS.pop(jid, None)
        return {"jar": jid, "removed": removed}
    dom = _clean_domain(domain)
    keys = [k for k, c in store.cookies.items()
            if c.domain == dom and (name is None or c.name == name) and (path is None or c.path == path)]
    for k in keys:
        del store.cookies[k]
    return {"jar": jid, "removed": len(keys)}


# ------------------------------------------------------------------------------------------------
# Sibling routers served under /http. A missing or broken module must never take /http/send down.
# ------------------------------------------------------------------------------------------------

try:
    from .http_grpc import grpc_router
    router.include_router(grpc_router)
except Exception as _e:  # pragma: no cover - depends on what is installed
    logger.warning("studio.http_grpc not loaded: %s", _e)
try:
    from .http_realtime import realtime_router
    router.include_router(realtime_router)
except Exception as _e:  # pragma: no cover - depends on what is installed
    logger.warning("studio.http_realtime not loaded: %s", _e)
