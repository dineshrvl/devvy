"""Mock API definitions, path matching and responses (shared by local and hosted mocks).

A mock is a name and a list of endpoints. An endpoint answers one method (or any method) on one
path pattern with a status, headers, a body of a safe content type and an optional delay.

Path patterns are split into segments: a literal (`users`), a parameter (`:id`) or, as the last
segment only, `*` for the rest of the path. Matching compares segments one by one and never runs a
regular expression on what a caller sends, so no request can make it slow. When several endpoints
match, the most specific wins: literals before parameters before `*`, then a named method before ANY.

Bodies and header values may use templates, filled in from the request:
    {{params.id}} {{query.page}} {{headers.x-user}} {{body}} {{body.user.name}} {{body.items.0}}
    {{method}} {{path}} {{now}} (ISO time, UTC) {{timestamp}} (Unix seconds) {{uuid}}
A name that is not there becomes empty. In a JSON body the value is escaped as JSON string text, so
it is safe inside quotes and plain digits still work outside them.

Responses are never HTML: the content type is one of CONTENT_TYPES, and every response carries
`X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`, so a mock cannot be used
as a web page (no scripts, forms or sniffing as HTML).
"""
from __future__ import annotations

import asyncio
import json
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from pydantic import BaseModel, Field, field_validator
from starlette.requests import Request
from starlette.responses import Response

METHODS = ("ANY", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS")
CONTENT_TYPES = {
    "json": "application/json; charset=utf-8",
    "text": "text/plain; charset=utf-8",
    "xml": "application/xml; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
}
SECURITY_HEADERS = [
    ("x-content-type-options", "nosniff"),
    ("content-security-policy", "sandbox; default-src 'none'"),
    ("cache-control", "no-store"),
    ("x-robots-tag", "noindex"),
]
# Set by the server, or by the content type field, never by a mock.
FORBIDDEN_HEADERS = {
    "content-type", "content-length", "transfer-encoding", "content-encoding", "connection", "keep-alive",
    "upgrade", "trailer", "te", "proxy-authenticate", "content-security-policy", "x-content-type-options",
    "strict-transport-security", "date", "server", "x-frame-options",
}
# Also refused on hosted mocks: a public address must not redirect people elsewhere, set cookies
# on the server's domain or make the browser save or link to other content.
HOSTED_FORBIDDEN_HEADERS = {"set-cookie", "location", "refresh", "content-disposition", "link", "clear-site-data"}

_HEADER_NAME = re.compile(r"^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$")
_LITERAL = re.compile(r"^[A-Za-z0-9._~!$&'()+,;=@-]{1,100}$")
_PARAM = re.compile(r"^:[A-Za-z_][A-Za-z0-9_]{0,39}$")
_TEMPLATE = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_.*-]{0,100})\s*\}\}")
MAX_SEGMENTS = 20
MAX_REQUEST_SEGMENTS = 64
MAX_VALUE = 10_000            # characters of one template value
MAX_REQUEST_BODY = 64 * 1024  # bytes of a request body read for {{body}} templates


@dataclass(frozen=True)
class Limits:
    max_endpoints: int
    max_body: int          # bytes of one response body
    max_total: int         # bytes of the whole definition (JSON)
    max_delay_ms: int
    forbidden_headers: frozenset = field(default_factory=frozenset)


LOCAL = Limits(max_endpoints=200, max_body=1_000_000, max_total=10_000_000, max_delay_ms=30_000)
HOSTED = Limits(max_endpoints=20, max_body=64 * 1024, max_total=256 * 1024, max_delay_ms=3_000,
                forbidden_headers=frozenset(HOSTED_FORBIDDEN_HEADERS))


class Endpoint(BaseModel):
    method: str = Field(default="GET", max_length=8)
    path: str = Field(default="/", min_length=1, max_length=300)
    status: int = Field(default=200, ge=200, le=599)
    content_type: str = Field(default="json", max_length=8)
    headers: Dict[str, str] = Field(default_factory=dict)
    body: str = Field(default="", max_length=LOCAL.max_body)
    delay_ms: int = Field(default=0, ge=0, le=LOCAL.max_delay_ms)
    note: str = Field(default="", max_length=200)

    @field_validator("method")
    @classmethod
    def _method(cls, v: str) -> str:
        v = v.strip().upper()
        if v not in METHODS:
            raise ValueError(f"Method must be one of {', '.join(METHODS)}.")
        return v

    @field_validator("path")
    @classmethod
    def _path(cls, v: str) -> str:
        parse_pattern(v)
        return normalise_pattern(v)

    @field_validator("content_type")
    @classmethod
    def _ctype(cls, v: str) -> str:
        if v not in CONTENT_TYPES:
            raise ValueError(f"Content type must be one of {', '.join(CONTENT_TYPES)}.")
        return v

    @field_validator("headers")
    @classmethod
    def _headers(cls, v: Dict[str, str]) -> Dict[str, str]:
        if len(v) > 20:
            raise ValueError("At most 20 headers per endpoint.")
        out = {}
        for name, value in v.items():
            if not _HEADER_NAME.match(name):
                raise ValueError(f"Header name not allowed: {name[:64]!r}.")
            low = name.lower()
            if low in FORBIDDEN_HEADERS or low.startswith("access-control-"):
                raise ValueError(f"The {name} header is set by the mock server.")
            if len(value) > 1000 or any(c in value for c in "\r\n\0"):
                raise ValueError(f"The value of {name} is too long or has a line break.")
            out[name] = value
        return out


class MockDef(BaseModel):
    name: str = Field(default="Mock API", min_length=1, max_length=120)
    endpoints: List[Endpoint] = Field(default_factory=list, max_length=LOCAL.max_endpoints)


def check_limits(mock: MockDef, limits: Limits) -> None:
    """Raise ValueError (a plain sentence) when `mock` is over `limits`."""
    if len(mock.endpoints) > limits.max_endpoints:
        raise ValueError(f"A mock can have at most {limits.max_endpoints} endpoints.")
    for ep in mock.endpoints:
        if len(ep.body.encode("utf-8")) > limits.max_body:
            raise ValueError(f"The body of {ep.method} {ep.path} is over {limits.max_body // 1024} KB.")
        if ep.delay_ms > limits.max_delay_ms:
            raise ValueError(f"The delay can be at most {limits.max_delay_ms} ms.")
        for name in ep.headers:
            if name.lower() in limits.forbidden_headers:
                raise ValueError(f"The {name} header is not allowed on a shareable mock.")
    if len(mock.model_dump_json().encode("utf-8")) > limits.max_total:
        raise ValueError(f"The whole mock is over {limits.max_total // 1024} KB.")


# ---- path patterns ----

def normalise_pattern(p: str) -> str:
    segs = [s for s in p.strip().split("/") if s]
    return "/" + "/".join(segs)


def parse_pattern(p: str) -> List[str]:
    """The segments of a path pattern, or ValueError with a plain reason."""
    p = p.strip()
    if not p.startswith("/"):
        raise ValueError("A path starts with /.")
    segs = [s for s in p.split("/") if s]
    if len(segs) > MAX_SEGMENTS:
        raise ValueError(f"A path can have at most {MAX_SEGMENTS} parts.")
    names = set()
    for i, s in enumerate(segs):
        if s == "*":
            if i != len(segs) - 1:
                raise ValueError("* can only be the last part of a path.")
        elif s.startswith(":"):
            if not _PARAM.match(s):
                raise ValueError(f"Parameter names use letters, digits and _: {s[:40]!r}.")
            if s in names:
                raise ValueError(f"The parameter {s} is used twice.")
            names.add(s)
        elif s in (".", "..") or not _LITERAL.match(s):
            raise ValueError(f"Path part not allowed: {s[:40]!r}.")
    return segs


def _rank(segs: List[str]) -> Tuple:
    kinds = tuple(2 if s == "*" else 1 if s.startswith(":") else 0 for s in segs)
    return kinds


def match_path(segs: List[str], parts: List[str]) -> Optional[Dict[str, str]]:
    params: Dict[str, str] = {}
    for i, s in enumerate(segs):
        if s == "*":
            params["*"] = "/".join(parts[i:])
            return params
        if i >= len(parts):
            return None
        if s.startswith(":"):
            params[s[1:]] = parts[i]
        elif s != parts[i]:
            return None
    return params if len(parts) == len(segs) else None


def split_request_path(path: str) -> Optional[List[str]]:
    if len(path) > 2000:
        return None
    parts = [s for s in path.split("/") if s]
    return parts if len(parts) <= MAX_REQUEST_SEGMENTS else None


def find(endpoints: List[Endpoint], method: str, path: str) -> Tuple[Optional[Endpoint], Dict[str, str], List[str]]:
    """(endpoint, params, methods allowed on this path). endpoint is None when nothing answers."""
    parts = split_request_path(path)
    if parts is None:
        return None, {}, []
    method = method.upper()
    hits = []
    for idx, ep in enumerate(endpoints):
        segs = [s for s in ep.path.split("/") if s]
        params = match_path(segs, parts)
        if params is not None:
            hits.append((_rank(segs), idx, ep, params))
    hits.sort(key=lambda h: (h[0], h[1]))
    allowed: List[str] = []
    for want in (method, "GET" if method == "HEAD" else None):
        if not want:
            continue
        for _, _, ep, params in hits:
            if ep.method == want or ep.method == "ANY":
                return ep, params, []
    for _, _, ep, _ in hits:
        if ep.method not in allowed:
            allowed.append(ep.method)
    return None, {}, allowed


# ---- templates ----

def uses_body(ep: Endpoint) -> bool:
    return "{{" in ep.body and "body" in ep.body or any("body" in v and "{{" in v for v in ep.headers.values())


def _dig(value, path: List[str]):
    for key in path:
        if isinstance(value, dict):
            value = value.get(key)
        elif isinstance(value, list) and key.isdigit() and int(key) < len(value):
            value = value[int(key)]
        else:
            return None
        if value is None:
            return None
    return value


def lookup(name: str, ctx: dict) -> str:
    head, _, rest = name.partition(".")
    if head == "method":
        v = ctx.get("method", "")
    elif head == "path":
        v = ctx.get("path", "")
    elif head == "now":
        v = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    elif head == "timestamp":
        v = str(int(datetime.now(timezone.utc).timestamp()))
    elif head == "uuid":
        v = str(uuid.uuid4())
    elif head in ("params", "query") and rest:
        v = ctx.get(head, {}).get(rest)
    elif head == "headers" and rest:
        v = ctx.get("headers", {}).get(rest.lower())
    elif head == "body":
        if not rest:
            v = ctx.get("body_text", "")
        else:
            v = _dig(ctx.get("body_json"), rest.split("."))
            if isinstance(v, (dict, list)):
                v = json.dumps(v, ensure_ascii=False)
            elif isinstance(v, bool):
                v = "true" if v else "false"
    else:
        v = None
    return "" if v is None else str(v)[:MAX_VALUE]


def render(text: str, ctx: dict, json_escape: bool = False, limit: int = 2_000_000) -> str:
    if "{{" not in text:
        return text

    def sub(m):
        v = lookup(m.group(1), ctx)
        return json.dumps(v, ensure_ascii=False)[1:-1] if json_escape else v
    return _TEMPLATE.sub(sub, text)[:limit]


async def request_context(request: Request, path: str, want_body: bool) -> dict:
    ctx = {
        "method": request.method,
        "path": "/" + path.lstrip("/"),
        "query": {k: v for k, v in request.query_params.items()},
        "headers": {k.lower(): v for k, v in request.headers.items()},
        "params": {},
        "body_text": "",
        "body_json": None,
    }
    if want_body and request.method not in ("GET", "HEAD", "OPTIONS"):
        chunks, size = [], 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_REQUEST_BODY:
                chunks = []  # too large to use in a template: treat as empty
                break
            chunks.append(chunk)
        text = b"".join(chunks).decode("utf-8", errors="replace")
        ctx["body_text"] = text
        try:
            ctx["body_json"] = json.loads(text) if text.strip() else None
        except ValueError:
            pass
    return ctx


# ---- responses ----

def json_reply(status: int, detail: str, extra: Optional[List[Tuple[str, str]]] = None) -> Response:
    body = json.dumps({"detail": detail}).encode()
    r = Response(content=body, status_code=status, media_type="application/json")
    for k, v in SECURITY_HEADERS + (extra or []):
        r.headers[k] = v
    return r


async def serve(request: Request, endpoints: List[Endpoint], path: str, limits: Limits) -> Response:
    """Answer `request` (for `path` inside the mock) from `endpoints`."""
    ep, params, allowed = find(endpoints, request.method, path)
    shown = "/" + path.lstrip("/")
    if ep is None:
        if allowed:
            return json_reply(405, f"This mock has no {request.method} endpoint for {shown[:200]}.",
                              [("allow", ", ".join(allowed))])
        return json_reply(404, f"This mock has no endpoint for {request.method} {shown[:200]}.")
    ctx = await request_context(request, path, uses_body(ep))
    ctx["params"] = params
    is_json = ep.content_type == "json"
    body = render(ep.body, ctx, json_escape=is_json, limit=limits.max_body * 2).encode("utf-8")
    if ep.delay_ms:
        await asyncio.sleep(min(ep.delay_ms, limits.max_delay_ms) / 1000)
    no_body = request.method == "HEAD" or ep.status in (204, 304)
    r = Response(content=b"" if no_body else body, status_code=ep.status)
    for name, value in ep.headers.items():
        if name.lower() in FORBIDDEN_HEADERS or name.lower() in limits.forbidden_headers or name.lower().startswith("access-control-"):
            continue
        text = render(value, ctx).replace("\r", " ").replace("\n", " ")[:1000]
        r.headers.append(name, text.encode("ascii", "replace").decode("ascii"))  # header values: ASCII only
    r.headers["content-type"] = CONTENT_TYPES[ep.content_type]
    for k, v in SECURITY_HEADERS:
        r.headers[k] = v
    if request.method == "HEAD" and ep.status not in (204, 304):
        r.headers["content-length"] = str(len(body))
    return r
