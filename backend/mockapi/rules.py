"""Response rules: which of a route's responses answers a request.

A rule looks at one part of the request and compares it:

    target   query | header | cookie | param | body | method
    key      the name (a query parameter, header, cookie or path parameter), or for body a JSON path
             such as user.name or items[0].id; an empty key (or $) means the raw body text
    op       equals | not_equals | contains | regex | exists | missing
    value    what to compare with (not used by exists and missing)

A response's rules combine with AND (all must match) or OR (any). The route tries its responses in
order and the first whose rules match answers; when none does, its default response answers.

Regular expressions are written by the mock's owner but run on what callers send, on a server that
answers everyone. So they are kept to a safe kind: at most 200 characters, no back-references or
look-arounds, no repeated groups such as (a+)+, and at most 3 open-ended repeats (*, +, {n,}). They
look at the start of the text only (more of it the simpler the pattern), so no request can make a
mock slow.
"""
from __future__ import annotations

import re
from functools import lru_cache
from typing import Optional, Tuple

from .template import as_text, dig, json_path

TARGETS = ("query", "header", "cookie", "param", "body", "method")
OPS = ("equals", "not_equals", "contains", "regex", "exists", "missing")
MAX_PATTERN = 200
MAX_REPEATS = 3
# Characters of the request a pattern looks at, by how many open-ended repeats it has.
_INPUT_BY_REPEATS = {0: 2000, 1: 1000, 2: 300, 3: 120}

OP_WORDS = {"equals": "equals", "not_equals": "does not equal", "contains": "contains", "regex": "matches",
            "exists": "is there", "missing": "is missing"}
TARGET_WORDS = {"query": "query", "header": "header", "cookie": "cookie", "param": "path parameter", "body": "body", "method": "method"}


def regex_repeats(pattern: str) -> int:
    """How many open-ended repeats a pattern has; ValueError with a plain reason when it is not allowed."""
    if len(pattern) > MAX_PATTERN:
        raise ValueError(f"A regular expression can be at most {MAX_PATTERN} characters.")
    try:
        re.compile(pattern)
    except re.error as e:
        raise ValueError(f"Not a valid regular expression: {e}.")
    repeats = 0
    i, n = 0, len(pattern)
    prev = ""  # what the last token was: ')' for a group, 'x' for anything else
    while i < n:
        c = pattern[i]
        if c == "\\":
            nxt = pattern[i + 1:i + 2]
            if nxt.isdigit() and nxt != "0" or nxt in ("g", "k"):
                raise ValueError("Back-references are not allowed in a rule's regular expression.")
            i += 2
            prev = "x"
            continue
        if c == "[":
            j = i + 1
            if j < n and pattern[j] == "^":
                j += 1
            if j < n and pattern[j] == "]":
                j += 1
            while j < n and pattern[j] != "]":
                j += 2 if pattern[j] == "\\" else 1
            i = j + 1
            prev = "x"
            continue
        if c == "(":
            if pattern.startswith("(?", i) and not (pattern.startswith("(?:", i) or pattern.startswith("(?P<", i) or re.match(r"\(\?[aiLmsux]+\)", pattern[i:])):
                raise ValueError("Look-arounds and conditionals are not allowed in a rule's regular expression.")
            i += 1
            prev = "("
            continue
        if c in "*+{":
            unbounded = c != "{"
            if c == "{":
                m = re.match(r"\{(\d*)(,?)(\d*)\}", pattern[i:])
                if not m:
                    i += 1
                    prev = "x"
                    continue
                lo, comma, hi = m.group(1), m.group(2), m.group(3)
                unbounded = bool(comma) and (not hi or int(hi) - int(lo or 0) > 10)
                i += len(m.group(0)) - 1
            if prev == ")":
                raise ValueError("A repeated group such as (ab)+ is not allowed in a rule's regular expression; repeat single characters or classes.")
            if unbounded:
                repeats += 1
            i += 1
            if i < n and pattern[i] in "?+":
                i += 1  # lazy or possessive marker
            prev = "q"
            continue
        prev = ")" if c == ")" else "x"
        i += 1
    if repeats > MAX_REPEATS:
        raise ValueError(f"A rule's regular expression can have at most {MAX_REPEATS} open-ended repeats (*, + or {{n,}}).")
    return repeats


@lru_cache(maxsize=512)
def _compiled(pattern: str):
    return re.compile(pattern), _INPUT_BY_REPEATS[regex_repeats(pattern)]


def regex_search(pattern: str, text: str) -> bool:
    try:
        rx, size = _compiled(pattern)
    except ValueError:
        return False
    return rx.search(text[:size]) is not None


def value_of(target: str, key: str, ctx: dict):
    """(present, value) of the part of the request a rule looks at."""
    if target == "method":
        return True, ctx.get("method", "")
    if target == "body":
        if key.strip() in ("", "$"):
            text = ctx.get("body_text", "")
            return bool(text), text
        v = dig(ctx.get("body_json"), json_path(key))
        return v is not None, v
    source = {"query": ctx.get("query"), "header": ctx.get("headers"), "cookie": ctx.get("cookies"), "param": ctx.get("params")}.get(target) or {}
    v = source.get(key.lower() if target == "header" else key)
    return v is not None, v


def rule_matches(rule, ctx: dict) -> bool:
    present, v = value_of(rule.target, rule.key, ctx)
    if rule.op == "exists":
        return present
    if rule.op == "missing":
        return not present
    if not present:
        return rule.op == "not_equals"
    text = as_text(v) or ""
    want = rule.value
    if rule.op == "equals":
        return text == want if rule.target != "method" else text.upper() == want.strip().upper()
    if rule.op == "not_equals":
        return text != want if rule.target != "method" else text.upper() != want.strip().upper()
    if rule.op == "contains":
        if isinstance(v, list):
            return any(as_text(x) == want for x in v) or want in text
        return want in text
    if rule.op == "regex":
        return regex_search(want, text)
    return False


def describe(rule) -> str:
    """A rule in words, for the request log."""
    what = TARGET_WORDS.get(rule.target, rule.target)
    name = f" {rule.key}" if rule.key and rule.target != "method" else (" (raw)" if rule.target == "body" else "")
    tail = "" if rule.op in ("exists", "missing") else f" {rule.value!r}"
    return f"{what}{name} {OP_WORDS.get(rule.op, rule.op)}{tail}"[:200]


def reply_matches(reply, ctx: dict) -> Tuple[bool, Optional[str]]:
    """Whether a response's rules match, and which rules did (for the log). No rules: never matches."""
    if not reply.rules:
        return False, None
    hits = [r for r in reply.rules if rule_matches(r, ctx)]
    if reply.logic == "or":
        return (True, describe(hits[0])) if hits else (False, None)
    if len(hits) == len(reply.rules):
        return True, " and ".join(describe(r) for r in hits[:3]) + (" …" if len(hits) > 3 else "")
    return False, None


def wants_body(rules) -> bool:
    return any(r.target == "body" for r in rules)
