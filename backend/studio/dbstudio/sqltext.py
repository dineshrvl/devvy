"""SQL text helpers for Database Studio: split a script into statements, tell reads from writes, and
find statements that need a confirmation (DROP, TRUNCATE, DELETE or UPDATE without WHERE).

The same rules run in the app (studio/src/tools/data/_dbSql.ts) so it can ask before sending; the
engine checks again, so a caller that skips the app's check is still refused.

Splitting understands '...' and "..." and `...` quotes, [bracketed] names, -- and # line comments,
/* block */ comments and PostgreSQL $tag$ dollar quotes. It is a tokenizer, not a parser: a statement is
classified by its first keyword (after a WITH clause, by the keyword of its main statement).
"""
from __future__ import annotations

import re
from typing import List, Optional, Tuple

READ_KEYWORDS = {"select", "show", "describe", "desc", "explain", "values", "table", "pragma", "exists", "summarize"}
_WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_$]*")
_DOLLAR = re.compile(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$")


def _scan(sql: str, hash_comments: bool = False) -> List[Tuple[int, int]]:
    """(start, end) of each statement, split at top-level semicolons."""
    out: List[Tuple[int, int]] = []
    i, n, start = 0, len(sql), 0
    while i < n:
        c = sql[i]
        nxt = sql[i + 1] if i + 1 < n else ""
        if c == "-" and nxt == "-" or (hash_comments and c == "#"):
            j = sql.find("\n", i)
            i = n if j < 0 else j + 1
            continue
        if c == "/" and nxt == "*":
            j = sql.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c in ("'", '"', "`"):
            j = i + 1
            while j < n:
                if sql[j] == "\\" and c != "`" and j + 1 < n:
                    j += 2
                    continue
                if sql[j] == c:
                    if j + 1 < n and sql[j + 1] == c:
                        j += 2
                        continue
                    break
                j += 1
            i = j + 1
            continue
        if c == "[":
            j = sql.find("]", i + 1)
            i = n if j < 0 else j + 1
            continue
        if c == "$":
            m = _DOLLAR.match(sql, i)
            if m and (i == 0 or not (sql[i - 1].isalnum() or sql[i - 1] == "_")):
                tag = m.group(0)
                j = sql.find(tag, m.end())
                i = n if j < 0 else j + len(tag)
                continue
        if c == ";":
            out.append((start, i))
            start = i + 1
        i += 1
    out.append((start, n))
    return out


def strip_comments(sql: str, hash_comments: bool = False) -> str:
    """The statement without comments (quotes kept), for classification."""
    res, i, n = [], 0, len(sql)
    while i < n:
        c = sql[i]
        nxt = sql[i + 1] if i + 1 < n else ""
        if c == "-" and nxt == "-" or (hash_comments and c == "#"):
            j = sql.find("\n", i)
            i = n if j < 0 else j + 1
            res.append(" ")
            continue
        if c == "/" and nxt == "*":
            j = sql.find("*/", i + 2)
            i = n if j < 0 else j + 2
            res.append(" ")
            continue
        if c in ("'", '"', "`"):
            j = i + 1
            while j < n and sql[j] != c:
                j += 2 if sql[j] == "\\" else 1
            res.append(sql[i:j + 1])
            i = j + 1
            continue
        res.append(c)
        i += 1
    return "".join(res)


def split_statements(sql: str, hash_comments: bool = False) -> List[str]:
    """The statements of a script, trimmed, without empty ones (a trailing ; is fine)."""
    stmts = []
    for a, b in _scan(sql, hash_comments):
        s = sql[a:b].strip()
        if s and strip_comments(s, hash_comments).strip():
            stmts.append(s)
    return stmts


def _words(stmt: str, hash_comments: bool = False) -> List[Tuple[str, int]]:
    """The words of a statement outside quotes, each with its parenthesis depth."""
    text = strip_comments(stmt, hash_comments)
    out: List[Tuple[str, int]] = []
    depth, i, n = 0, 0, len(text)
    while i < n:
        c = text[i]
        if c in ("'", '"', "`"):
            j = i + 1
            while j < n and text[j] != c:
                j += 2 if text[j] == "\\" else 1
            i = j + 1
            continue
        if c == "(":
            depth += 1
        elif c == ")":
            depth = max(0, depth - 1)
        else:
            m = _WORD.match(text, i)
            if m:
                out.append((m.group(0).lower(), depth))
                i = m.end()
                continue
        i += 1
    return out


def main_keyword(stmt: str, hash_comments: bool = False) -> str:
    """The statement's verb: select, insert, update, drop... For WITH ... the verb of the main statement."""
    words = _words(stmt, hash_comments)
    if not words:
        return ""
    first = words[0][0]
    if first != "with":
        return first
    # WITH a AS (...), b AS (...) <verb>: the first word at depth 0 after the CTE list
    for w, d in words[1:]:
        if d == 0 and w in ("select", "insert", "update", "delete", "merge", "values", "table"):
            return w
    return "select"


VERBS = ("select", "insert", "update", "delete", "merge", "values", "table", "create", "drop", "alter", "truncate", "with")


def is_read(stmt: str, hash_comments: bool = False) -> bool:
    """Whether the statement only reads. Unknown statements count as writes."""
    kw = main_keyword(stmt, hash_comments)
    words = _words(stmt, hash_comments)
    top = [w for w, d in words if d == 0]
    if kw == "explain":
        # EXPLAIN ANALYZE runs the statement: a read only when what it explains is.
        if any(w in ("analyze", "analyse") for w, _ in words[1:8]):
            rest = next((w for w in top[1:] if w in VERBS), "select")
            return rest in ("select", "values", "table", "with")
        return True
    if kw == "pragma":
        return "=" not in strip_comments(stmt)
    if kw == "select" and "into" in top and not any(w in ("outfile", "dumpfile") for w in top):
        return False  # SELECT ... INTO new_table creates a table (PostgreSQL)
    return kw in READ_KEYWORDS


def destructive(stmt: str, hash_comments: bool = False) -> Optional[str]:
    """Why this statement needs a confirmation, or None."""
    words = [w for w, d in _words(stmt, hash_comments) if d == 0]
    if not words:
        return None
    kw = main_keyword(stmt, hash_comments)
    if kw == "drop":
        what = words[1] if len(words) > 1 else ""
        return f"DROP {what.upper()} removes it and everything in it".strip()
    if kw == "truncate":
        return "TRUNCATE removes every row"
    if kw in ("delete", "update"):
        start = words.index(kw) if kw in words else 0
        if "where" not in words[start:]:
            return f"{kw.upper()} without WHERE changes every row"
    if kw == "alter" and "drop" in words:
        return "ALTER ... DROP removes part of the table"
    return None
