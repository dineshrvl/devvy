"""Mock API definitions, path matching and responses (shared by local and hosted mocks).

A mock (version 2) is a name, a list of routes, an environment (variables) and settings.

- A route answers one method (or ANY) on one path pattern. It has one or more responses and a mode:
  "rules" (the first response whose rules match answers, else the default response), "sequential"
  (each call the next response, round and round) or "random". Routes can be turned off.
- A response has a status, headers, a body of a safe content type (or none), a delay, and rules
  (mockapi/rules.py) combined with AND or OR.
- Settings: a base path put before every route (/api/v1), CORS on or off, and a delay added to every
  answer.

Version 1 mocks were a list of endpoints, each one route with one response. They are still accepted
everywhere (`endpoints`) and turned into routes, in the order they used to match: the most specific
first (literals before parameters before `*`). Version 2 routes match in their own order, top to
bottom, so the user decides.

Path patterns are split into segments: a literal (`users`), a parameter (`:id`) or, as the last
segment only, `*` for the rest of the path. Matching compares segments one by one and never runs a
regular expression on the path a caller sends, so no request can make it slow.

Bodies and header values may use templates (mockapi/template.py), filled in from the request.

Responses are never HTML: the content type is one of CONTENT_TYPES, and every response carries
`X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`, so a mock cannot be used
as a web page (no scripts, forms or sniffing as HTML).
"""
from __future__ import annotations

import asyncio
import json
import re
import secrets
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from pydantic import BaseModel, Field, field_validator, model_validator
from starlette.requests import Request
from starlette.responses import Response

from . import rules as R
from . import template as T

VERSION = 2
METHODS = ("ANY", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS")
CONTENT_TYPES = {
    "json": "application/json; charset=utf-8",
    "text": "text/plain; charset=utf-8",
    "xml": "application/xml; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
    "empty": "",  # no body at all
}
MODES = ("rules", "sequential", "random")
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
EXPLAIN_HEADER = "x-devvy-explain"     # a caller that sends 1 gets MATCH_HEADER back (the screen's Try it)
MATCH_HEADER = "x-devvy-mock-match"

_HEADER_NAME = re.compile(r"^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$")
_LITERAL = re.compile(r"^[A-Za-z0-9._~!$&'()+,;=@-]{1,100}$")
_PARAM = re.compile(r"^:[A-Za-z_][A-Za-z0-9_]{0,39}$")
_ENV_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,39}$")
_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
MAX_SEGMENTS = 20
MAX_REQUEST_SEGMENTS = 64
MAX_VALUE = T.MAX_VALUE
MAX_REQUEST_BODY = 64 * 1024  # bytes of a request body read for templates and rules
MAX_RULES = 20


@dataclass(frozen=True)
class Limits:
    max_endpoints: int     # routes
    max_body: int          # bytes of one response body
    max_total: int         # bytes of the whole definition (JSON)
    max_delay_ms: int
    forbidden_headers: frozenset = field(default_factory=frozenset)
    max_responses: int = 50        # per route
    max_env: int = 100             # variables
    max_regex_rules: int = 200     # rules with a regular expression, in the whole mock
    max_regex_repeats: int = R.MAX_REPEATS


LOCAL = Limits(max_endpoints=200, max_body=1_000_000, max_total=10_000_000, max_delay_ms=30_000)
HOSTED = Limits(max_endpoints=20, max_body=64 * 1024, max_total=256 * 1024, max_delay_ms=3_000,
                forbidden_headers=frozenset(HOSTED_FORBIDDEN_HEADERS), max_responses=10, max_env=30,
                max_regex_rules=5, max_regex_repeats=2)


def new_id() -> str:
    return secrets.token_hex(5)


# ---- shared checks ----

def _check_method(v: str) -> str:
    v = (v or "").strip().upper()
    if v not in METHODS:
        raise ValueError(f"Method must be one of {', '.join(METHODS)}.")
    return v


def _check_ctype(v: str) -> str:
    if v not in CONTENT_TYPES:
        raise ValueError(f"Content type must be one of {', '.join(CONTENT_TYPES)}.")
    return v


def _check_headers(v: Dict[str, str]) -> Dict[str, str]:
    if len(v) > 20:
        raise ValueError("At most 20 headers per response.")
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


def _check_id(v: str) -> str:
    return v if _ID.match(v or "") else new_id()


class Endpoint(BaseModel):
    """A version 1 endpoint: one route with one response."""
    method: str = Field(default="GET", max_length=8)
    path: str = Field(default="/", min_length=1, max_length=300)
    status: int = Field(default=200, ge=200, le=599)
    content_type: str = Field(default="json", max_length=8)
    headers: Dict[str, str] = Field(default_factory=dict)
    body: str = Field(default="", max_length=LOCAL.max_body)
    delay_ms: int = Field(default=0, ge=0, le=LOCAL.max_delay_ms)
    note: str = Field(default="", max_length=200)

    _method = field_validator("method")(classmethod(lambda cls, v: _check_method(v)))
    _ctype = field_validator("content_type")(classmethod(lambda cls, v: _check_ctype(v)))
    _headers = field_validator("headers")(classmethod(lambda cls, v: _check_headers(v)))

    @field_validator("path")
    @classmethod
    def _path(cls, v: str) -> str:
        parse_pattern(v)
        return normalise_pattern(v)


class Rule(BaseModel):
    target: str = Field(default="query", max_length=10)
    key: str = Field(default="", max_length=200)
    op: str = Field(default="equals", max_length=12)
    value: str = Field(default="", max_length=1000)

    @field_validator("target")
    @classmethod
    def _target(cls, v: str) -> str:
        if v not in R.TARGETS:
            raise ValueError(f"A rule looks at one of {', '.join(R.TARGETS)}.")
        return v

    @field_validator("op")
    @classmethod
    def _op(cls, v: str) -> str:
        if v not in R.OPS:
            raise ValueError(f"A rule's operator is one of {', '.join(R.OPS)}.")
        return v

    @model_validator(mode="after")
    def _regex(self):
        if self.op == "regex":
            R.regex_repeats(self.value)
        return self


class Reply(BaseModel):
    """One response of a route."""
    id: str = Field(default_factory=new_id, max_length=40)
    name: str = Field(default="", max_length=120)
    status: int = Field(default=200, ge=200, le=599)
    content_type: str = Field(default="json", max_length=8)
    headers: Dict[str, str] = Field(default_factory=dict)
    body: str = Field(default="", max_length=LOCAL.max_body)
    delay_ms: int = Field(default=0, ge=0, le=LOCAL.max_delay_ms)
    default: bool = False
    logic: str = Field(default="and", max_length=3)
    rules: List[Rule] = Field(default_factory=list, max_length=MAX_RULES)

    _id = field_validator("id")(classmethod(lambda cls, v: _check_id(v)))
    _ctype = field_validator("content_type")(classmethod(lambda cls, v: _check_ctype(v)))
    _headers = field_validator("headers")(classmethod(lambda cls, v: _check_headers(v)))

    @field_validator("logic")
    @classmethod
    def _logic(cls, v: str) -> str:
        v = (v or "and").lower()
        if v not in ("and", "or"):
            raise ValueError("Rules combine with and or or.")
        return v


class Route(BaseModel):
    id: str = Field(default_factory=new_id, max_length=40)
    method: str = Field(default="GET", max_length=8)
    path: str = Field(default="/", min_length=1, max_length=300)
    enabled: bool = True
    note: str = Field(default="", max_length=200)
    mode: str = Field(default="rules", max_length=10)
    responses: List[Reply] = Field(default_factory=lambda: [Reply(default=True)], min_length=1, max_length=LOCAL.max_responses)

    _id = field_validator("id")(classmethod(lambda cls, v: _check_id(v)))
    _method = field_validator("method")(classmethod(lambda cls, v: _check_method(v)))

    @field_validator("path")
    @classmethod
    def _path(cls, v: str) -> str:
        parse_pattern(v)
        return normalise_pattern(v)

    @field_validator("mode")
    @classmethod
    def _mode(cls, v: str) -> str:
        if v not in MODES:
            raise ValueError(f"A route's mode is one of {', '.join(MODES)}.")
        return v


class Settings(BaseModel):
    base_path: str = Field(default="", max_length=200)
    cors: bool = True
    delay_ms: int = Field(default=0, ge=0, le=LOCAL.max_delay_ms)

    @field_validator("base_path")
    @classmethod
    def _base(cls, v: str) -> str:
        v = (v or "").strip()
        if not v or v == "/":
            return ""
        segs = parse_pattern(v if v.startswith("/") else "/" + v)
        if any(s == "*" or s.startswith(":") for s in segs):
            raise ValueError("The base path is fixed text, such as /api/v1 (no :params or *).")
        return "/" + "/".join(segs)


class MockDef(BaseModel):
    name: str = Field(default="Mock API", min_length=1, max_length=120)
    endpoints: List[Endpoint] = Field(default_factory=list, max_length=LOCAL.max_endpoints)  # version 1
    routes: List[Route] = Field(default_factory=list, max_length=LOCAL.max_endpoints)
    env: Dict[str, str] = Field(default_factory=dict)
    settings: Settings = Field(default_factory=Settings)

    @field_validator("env")
    @classmethod
    def _env(cls, v: Dict[str, str]) -> Dict[str, str]:
        if len(v) > LOCAL.max_env:
            raise ValueError(f"At most {LOCAL.max_env} variables.")
        for k, val in v.items():
            if not _ENV_NAME.match(k):
                raise ValueError(f"Variable names use letters, digits and _: {k[:40]!r}.")
            if len(val) > 2000 or "\0" in val:
                raise ValueError(f"The value of {k} is too long.")
        return v

    @model_validator(mode="after")
    def _upgrade(self):
        if self.endpoints and not self.routes:
            self.routes = routes_from_endpoints(self.endpoints)
        self.endpoints = []
        return self

    def stored(self) -> dict:
        """What is kept for it (version 2), without the name."""
        return {"v": VERSION, "routes": [r.model_dump() for r in self.routes], "env": dict(self.env), "settings": self.settings.model_dump()}


def load_def(name: str, stored) -> MockDef:
    """A mock from what was kept for it: a version 1 list of endpoints or a version 2 dict."""
    if isinstance(stored, list):
        return MockDef(name=name or "Mock API", endpoints=stored)
    stored = stored if isinstance(stored, dict) else {}
    return MockDef(name=name or "Mock API", routes=stored.get("routes") or [], env=stored.get("env") or {}, settings=stored.get("settings") or {})


def routes_from_endpoints(endpoints: List[Endpoint]) -> List[Route]:
    """Version 1 endpoints as routes, in the order they matched (most specific first)."""
    ordered = sorted(enumerate(endpoints), key=lambda p: (_rank([s for s in p[1].path.split("/") if s]), p[0]))
    return [Route(method=ep.method, path=ep.path, note=ep.note, responses=[Reply(
        status=ep.status, content_type=ep.content_type, headers=dict(ep.headers), body=ep.body, delay_ms=ep.delay_ms, default=True)])
        for _, ep in ordered]


def default_index(route: Route) -> int:
    return next((i for i, r in enumerate(route.responses) if r.default), 0)


def legacy_endpoints(routes: List[Route]) -> List[dict]:
    """Routes as version 1 endpoints (each with its default response), for older versions of the app."""
    out = []
    for r in routes:
        rep = r.responses[default_index(r)]
        out.append({"method": r.method, "path": r.path, "status": rep.status,
                    "content_type": rep.content_type if rep.content_type != "empty" else "text",
                    "headers": dict(rep.headers), "body": rep.body, "delay_ms": rep.delay_ms, "note": r.note})
    return out


def check_limits(mock: MockDef, limits: Limits) -> None:
    """Raise ValueError (a plain sentence) when `mock` is over `limits`."""
    if len(mock.routes) > limits.max_endpoints:
        raise ValueError(f"A mock can have at most {limits.max_endpoints} routes.")
    if len(mock.env) > limits.max_env:
        raise ValueError(f"A mock can have at most {limits.max_env} variables.")
    if mock.settings.delay_ms > limits.max_delay_ms:
        raise ValueError(f"The delay can be at most {limits.max_delay_ms} ms.")
    regexes = 0
    for route in mock.routes:
        at = f"{route.method} {route.path}"
        if len(route.responses) > limits.max_responses:
            raise ValueError(f"{at} has more than {limits.max_responses} responses.")
        for rep in route.responses:
            if len(rep.body.encode("utf-8")) > limits.max_body:
                raise ValueError(f"A body of {at} is over {limits.max_body // 1024} KB.")
            if rep.delay_ms > limits.max_delay_ms:
                raise ValueError(f"The delay can be at most {limits.max_delay_ms} ms.")
            for name in rep.headers:
                if name.lower() in limits.forbidden_headers:
                    raise ValueError(f"The {name} header is not allowed on a shareable mock.")
            for rule in rep.rules:
                if rule.op == "regex":
                    regexes += 1
                    if R.regex_repeats(rule.value) > limits.max_regex_repeats:
                        raise ValueError(f"A regular expression in {at} has too many open-ended repeats (at most {limits.max_regex_repeats} here).")
    if regexes > limits.max_regex_rules:
        raise ValueError(f"A mock can have at most {limits.max_regex_rules} rules with a regular expression here.")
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
    return tuple(2 if s == "*" else 1 if s.startswith(":") else 0 for s in segs)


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
    """Version 1: (endpoint, params, methods allowed on this path); the most specific endpoint answers."""
    routes = routes_from_endpoints(endpoints)
    route, idx, params, allowed = find_route(routes, method, path)
    if route is None:
        return None, {}, allowed
    # routes_from_endpoints keeps the endpoints' order among equals; map back by position in that order.
    ordered = sorted(range(len(endpoints)), key=lambda i: (_rank([s for s in endpoints[i].path.split("/") if s]), i))
    return endpoints[ordered[idx]], params, []


def find_route(routes: List[Route], method: str, path: str) -> Tuple[Optional[Route], int, Dict[str, str], List[str]]:
    """The first route (turned on) that answers `method path`: (route, index, params, methods allowed on this path).
    HEAD falls back to a GET route. route is None when nothing answers."""
    parts = split_request_path(path)
    if parts is None:
        return None, -1, {}, []
    method = method.upper()
    hits = []
    for idx, r in enumerate(routes):
        if not r.enabled:
            continue
        params = match_path([s for s in r.path.split("/") if s], parts)
        if params is not None:
            hits.append((idx, r, params))
    for want in (method, "GET" if method == "HEAD" else None):
        if not want:
            continue
        for idx, r, params in hits:
            if r.method == want or r.method == "ANY":
                return r, idx, params, []
    allowed: List[str] = []
    for _, r, _ in hits:
        if r.method not in allowed:
            allowed.append(r.method)
    return None, -1, {}, allowed


# ---- choosing a response ----

_turns: "OrderedDict[str, int]" = OrderedDict()   # sequential routes: the next response, per mock and route
MAX_TURNS = 20_000


def _next_turn(key: str, n: int) -> int:
    i = _turns.pop(key, 0)
    _turns[key] = (i + 1) % n
    while len(_turns) > MAX_TURNS:
        _turns.popitem(last=False)
    return i % n


def reset_turns(prefix: str) -> None:
    """Start the sequential routes of one mock from their first response again (after a change)."""
    for k in [k for k in _turns if k.startswith(prefix + ":")]:
        del _turns[k]


def pick_reply(route: Route, ctx: dict, state_key: str = "") -> Tuple[int, str]:
    """(index of the response that answers, why)."""
    n = len(route.responses)
    if route.mode == "sequential" and n > 1:
        i = _next_turn(f"{state_key}:{route.id}", n)
        return i, f"Sequential: response {i + 1} of {n}."
    if route.mode == "random" and n > 1:
        i = T._rng.randrange(n)
        return i, f"Random: response {i + 1} of {n}."
    any_rules = False
    for i, rep in enumerate(route.responses):
        any_rules = any_rules or bool(rep.rules)
        ok, why = R.reply_matches(rep, ctx)
        if ok:
            return i, f"Rule matched: {why}."
    d = default_index(route)
    return d, ("No rule matched, so the default response answered." if any_rules else "The default response answered.")


# ---- requests ----

def uses_body(route: Route) -> bool:
    return any(R.wants_body(rep.rules) or T.uses_body(rep.body, *rep.headers.values()) for rep in route.responses)


def _cookies(raw: str) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for part in raw.split(";")[:50]:
        k, eq, v = part.strip().partition("=")
        if eq and k and k not in out:
            out[k] = v.strip().strip('"')[:MAX_VALUE]
    return out


async def request_context(request: Request, path: str, want_body: bool) -> dict:
    headers = {k.lower(): v for k, v in request.headers.items()}
    ctx = {
        "method": request.method,
        "path": "/" + path.lstrip("/"),
        "query": {k: v for k, v in request.query_params.items()},
        "headers": headers,
        "cookies": _cookies(headers.get("cookie", "")),
        "params": {},
        "env": {},
        "body_text": "",
        "body_json": None,
    }
    if want_body and request.method not in ("GET", "HEAD", "OPTIONS"):
        chunks, size = [], 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_REQUEST_BODY:
                chunks = []  # too large to use: treat as empty
                break
            chunks.append(chunk)
        text = b"".join(chunks).decode("utf-8", errors="replace")
        ctx["body_text"] = text
        try:
            ctx["body_json"] = json.loads(text) if text.strip() else None
        except ValueError:
            pass
    return ctx


# Version 1 names, used by older callers and tests.
lookup = T.lookup
render = T.render


# ---- responses ----

@dataclass
class Outcome:
    """What answered a request and why: for the request log and the screen's Try it."""
    status: int
    reason: str
    route_index: int = -1
    route_id: str = ""
    route: str = ""
    response_index: int = -1
    response_id: str = ""
    response: str = ""

    def as_dict(self) -> dict:
        return {"status": self.status, "reason": self.reason, "route_index": self.route_index, "route_id": self.route_id,
                "route": self.route, "response_index": self.response_index, "response_id": self.response_id, "response": self.response}

    def header(self) -> str:
        """The outcome as an ASCII header value."""
        text = json.dumps({"route": self.route_index, "response": self.response_index, "reason": self.reason}, ensure_ascii=True)
        return text[:600]


def cors_headers(request: Request) -> dict:
    asked = request.headers.get("access-control-request-headers", "")
    allow = ", ".join(h.strip() for h in asked.split(",") if re.fullmatch(r"[A-Za-z0-9-]{1,64}", h.strip()))[:1000]
    return {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS",
        "access-control-allow-headers": allow or "Content-Type, Authorization",
        "access-control-expose-headers": "*",
        "access-control-max-age": "600",
    }


def is_preflight(request: Request) -> bool:
    return request.method == "OPTIONS" and "access-control-request-method" in request.headers


def json_reply(status: int, detail: str, extra: Optional[List[Tuple[str, str]]] = None) -> Response:
    body = json.dumps({"detail": detail}).encode()
    r = Response(content=body, status_code=status, media_type="application/json")
    for k, v in SECURITY_HEADERS + (extra or []):
        r.headers[k] = v
    return r


def _explain(request: Request, r: Response, out: Outcome) -> Response:
    if request.headers.get(EXPLAIN_HEADER) == "1":
        r.headers[MATCH_HEADER] = out.header()
    return r


def label(route: Route) -> str:
    return f"{route.method} {route.path}"


def reply_label(route: Route, i: int) -> str:
    rep = route.responses[i]
    return rep.name or f"Response {i + 1}"


async def respond(request: Request, mock: MockDef, path: str, limits: Limits, state_key: str = "") -> Tuple[Response, Outcome]:
    """Answer `request` (for `path` inside the mock) and say what answered and why."""
    shown = "/" + path.lstrip("/")
    base = mock.settings.base_path
    rel = shown
    if base:
        bsegs, parts = [s for s in base.split("/") if s], [s for s in shown.split("/") if s]
        if parts[:len(bsegs)] != bsegs:
            out = Outcome(404, f"The path does not start with the base path {base}.")
            return _explain(request, json_reply(404, f"This mock answers under {base}; {shown[:200]} is outside it."), out), out
        rel = "/" + "/".join(parts[len(bsegs):])
    route, idx, params, allowed = find_route(mock.routes, request.method, rel)
    if route is None:
        if allowed:
            out = Outcome(405, f"A route has this path, but not for {request.method} (it answers {', '.join(allowed)}).")
            return _explain(request, json_reply(405, f"This mock has no {request.method} route for {rel[:200]}.", [("allow", ", ".join(allowed))]), out), out
        out = Outcome(404, "No route (turned on) has this path.")
        return _explain(request, json_reply(404, f"This mock has no route for {request.method} {rel[:200]}."), out), out
    ctx = await request_context(request, rel, uses_body(route))
    ctx["params"] = params
    ctx["env"] = mock.env
    ri, why = pick_reply(route, ctx, state_key)
    rep = route.responses[ri]
    is_json = rep.content_type == "json"
    body = b"" if rep.content_type == "empty" else T.render(rep.body, ctx, json_escape=is_json, limit=limits.max_body * 2).encode("utf-8")
    delay = min(rep.delay_ms + mock.settings.delay_ms, limits.max_delay_ms)
    if delay:
        await asyncio.sleep(delay / 1000)
    no_body = request.method == "HEAD" or rep.status in (204, 304)
    r = Response(content=b"" if no_body else body, status_code=rep.status)
    for name, value in rep.headers.items():
        low = name.lower()
        if low in FORBIDDEN_HEADERS or low in limits.forbidden_headers or low.startswith("access-control-"):
            continue
        text = T.render(value, ctx).replace("\r", " ").replace("\n", " ")[:1000]
        r.headers.append(name, text.encode("ascii", "replace").decode("ascii"))  # header values: ASCII only
    if CONTENT_TYPES[rep.content_type]:
        r.headers["content-type"] = CONTENT_TYPES[rep.content_type]
    for k, v in SECURITY_HEADERS:
        r.headers[k] = v
    if request.method == "HEAD" and rep.status not in (204, 304):
        r.headers["content-length"] = str(len(body))
    out = Outcome(rep.status, why, idx, route.id, label(route), ri, rep.id, reply_label(route, ri))
    return _explain(request, r, out), out


async def serve(request: Request, endpoints: List[Endpoint], path: str, limits: Limits) -> Response:
    """Version 1: answer `request` from a list of endpoints."""
    r, _ = await respond(request, MockDef(endpoints=endpoints), path, limits)
    return r
