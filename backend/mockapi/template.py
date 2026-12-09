"""Response templates: fill parts of a mock's answer in from the request.

One engine for both places mocks run (the engine on the user's computer and the hosted server), so a
mock answers the same wherever it runs. Templates are plain lookups: there are no expressions, loops
or code, and every value and the whole result are cut to a size limit.

    {{request.params.id}}     a path parameter (/users/:id); {{request.params.*}} is what * matched
    {{request.query.page}}    a query parameter (the first one when it repeats)
    {{request.headers.x-user}} a request header (any case)
    {{request.cookies.sid}}   a cookie
    {{request.body}}          the request body as text
    {{request.body.user.name}} a field of a JSON body; items.0.id and items[0].id both work
    {{request.method}} {{request.path}}
    {{env.NAME}}              a variable of the mock's environment
    {{uuid}}  {{now}} (ISO time, UTC)  {{timestamp}} (Unix seconds)  {{randomInt 1 100}}

The short forms of version 1 still work: {{params.id}}, {{query.x}}, {{headers.x}}, {{body.x}},
{{method}}, {{path}}. A name that is not there becomes empty. In a JSON body a value is escaped as
JSON string text, so it is safe inside quotes, and plain numbers still work outside them.
"""
from __future__ import annotations

import json
import random
import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional

TOKEN = re.compile(r"\{\{\s*([A-Za-z_$][A-Za-z0-9_.*$\[\]-]{0,120})((?:[ \t]+[^\s{}]{1,40}){0,4})\s*\}\}")
MAX_VALUE = 10_000          # characters of one filled-in value
MAX_TOKENS = 2_000          # templates filled in one text; the rest are left as they are
MAX_INT = 10 ** 12
_rng = random.SystemRandom()


def json_path(path: str) -> List[str]:
    """`$.items[0].id`, `items.0.id` -> ['items', '0', 'id']."""
    p = path.strip()
    if p.startswith("$"):
        p = p[1:]
    p = re.sub(r"\[(\d{1,6})\]", r".\1", p)
    return [k for k in p.split(".") if k]


def dig(value, path: List[str]):
    """The value at `path` inside parsed JSON, or None."""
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


def as_text(v) -> Optional[str]:
    """A JSON value as the text a template or a rule compares: objects and lists as JSON."""
    if v is None:
        return None
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False)
    return str(v)


def _int(s: str, default: int) -> int:
    try:
        return max(-MAX_INT, min(MAX_INT, int(s)))
    except (TypeError, ValueError):
        return default


def lookup(name: str, ctx: dict, args: Optional[List[str]] = None) -> str:
    """The text for one template name (with its arguments), or '' when there is none."""
    args = args or []
    if name.startswith("request."):
        name = name[len("request."):]
    head, _, rest = name.partition(".")
    v = None
    if head == "method" and not rest:
        v = ctx.get("method", "")
    elif head == "path" and not rest:
        v = ctx.get("path", "")
    elif head == "now" and not rest:
        v = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    elif head == "timestamp" and not rest:
        v = str(int(datetime.now(timezone.utc).timestamp()))
    elif head == "uuid" and not rest:
        v = str(uuid.uuid4())
    elif head == "randomInt" and not rest:
        lo, hi = _int(args[0] if args else "0", 0), _int(args[1] if len(args) > 1 else "100", 100)
        if lo > hi:
            lo, hi = hi, lo
        v = str(_rng.randint(lo, hi))
    elif head in ("params", "query", "cookies") and rest:
        v = (ctx.get(head) or {}).get(rest)
    elif head == "headers" and rest:
        v = (ctx.get("headers") or {}).get(rest.lower())
    elif head == "env" and rest:
        v = (ctx.get("env") or {}).get(rest)
    elif head == "body":
        v = ctx.get("body_text", "") if not rest else as_text(dig(ctx.get("body_json"), json_path(rest)))
    return "" if v is None else str(v)[:MAX_VALUE]


def render(text: str, ctx: dict, json_escape: bool = False, limit: int = 2_000_000) -> str:
    """`text` with each {{template}} filled in, at most `limit` characters."""
    if "{{" not in text:
        return text[:limit]
    count = 0

    def sub(m: re.Match) -> str:
        nonlocal count
        count += 1
        if count > MAX_TOKENS:
            return m.group(0)
        v = lookup(m.group(1), ctx, m.group(2).split())
        return json.dumps(v, ensure_ascii=False)[1:-1] if json_escape else v
    return TOKEN.sub(sub, text)[:limit]


def uses_body(*texts: str) -> bool:
    """Whether any of the texts reads the request body (so it has to be read)."""
    return any("{{" in t and "body" in t for t in texts)
