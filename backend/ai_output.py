"""
Keeping big results out of the AI's context (mcp_server.py): token saving for Devvy's local AI tools.

A tool result goes into the model's context in full, so a 150 KB CSV costs tens of thousands of
tokens and crowds out the conversation. Instead:

- A result longer than the inline limit (devvy.ai.inlineLimitKB in VS Code, written to ai-tools.json
  as "inlineLimitKB"; default 8 KB) is written whole into <data dir>/ai-output/, and the tool returns
  the file's path, a short preview (the first lines) and a summary: size, lines, rows for CSV and
  JSON arrays, pages for PDF text.
- devvy_read_output reads a slice of such a file (lines, rows or pages), and only files there.
- Text inputs accept `input_path` instead of inline text, under read_file's rules (an absolute path,
  not in Devvy's data folder except ai-output), so one tool's result goes to the next without
  passing through the chat.
- Every result says how many tokens that kept out of the context (`tokens_saved_estimate`: characters
  kept out / 4), and <data dir>/ai-usage.json keeps a running total per day. Nothing leaves the
  computer; the extension shows the day's total in "Devvy: Engine status" and Diagnostics.
"""
from __future__ import annotations

import contextvars
import csv
import io
import json
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import mcp_server as M
from mcp_server import ToolFailure, _str, tool

DEFAULT_INLINE_KB = 8
MIN_INLINE_KB, MAX_INLINE_KB = 1, 200
PREVIEW_LINES = 20
PREVIEW_CHARS = 1500
MAX_INPUT_TEXT = 20 * 1024 * 1024     # one input read from input_path
MAX_OUTPUT_TEXT = 50 * 1024 * 1024    # one result written to a file
READ_DEFAULT_LINES = 200
READ_MAX_LINES = 5000
READ_DEFAULT_CHARS = 20_000
READ_MAX_CHARS = 100_000
USAGE_KEEP_DAYS = 62
PAGE_MARK = re.compile(r"^=== page (\d+) ===$", re.M)
CHAIN_NOTE = ("The full result is in the file at `path`. Read parts with devvy_read_output, or pass the path "
              "as input_path to another Devvy tool; do not paste it into the chat.")

# Per call: characters kept out of the context, and the call's own output folder.
_call: "contextvars.ContextVar[Optional[Dict[str, Any]]]" = contextvars.ContextVar("devvy_ai_output_call", default=None)


def begin_call() -> Dict[str, Any]:
    state = {"kept": 0, "dir": None, "files": 0}
    _call.set(state)
    return state


def _state() -> Dict[str, Any]:
    s = _call.get()
    return s if s is not None else begin_call()


def kept(chars: int, allow_negative: bool = False) -> None:
    """Count characters that stayed out of the model's context in this call (a correction may be negative)."""
    if chars > 0 or allow_negative:
        s = _state()
        s["kept"] = max(0, s["kept"] + int(chars))


def tokens(chars: int) -> int:
    return max(0, int(chars)) // 4


def inline_limit() -> int:
    """The longest result returned inline, in characters (ai-tools.json "inlineLimitKB")."""
    return int(M.read_settings().get("inline_limit_kb", DEFAULT_INLINE_KB)) * 1024


def parse_limit_kb(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return DEFAULT_INLINE_KB
    return int(min(MAX_INLINE_KB, max(MIN_INLINE_KB, value)))


def call_dir(folder: Optional[Path] = None) -> Path:
    s = _state()
    if folder is not None:
        s["dir"] = folder
    if s["dir"] is None or not s["dir"].is_dir():  # none yet, or the tool removed its empty one
        s["dir"] = M.output_dir()
    return s["dir"]


# ---------------------------------------------------------------------------------------------
# Summaries
# ---------------------------------------------------------------------------------------------

EXT = {"json": ".json", "csv": ".csv", "tsv": ".tsv", "yaml": ".yaml", "yml": ".yaml", "xml": ".xml", "sql": ".sql",
       "markdown": ".md", "md": ".md", "html": ".html", "javascript": ".js", "typescript": ".ts", "python": ".py",
       "toml": ".toml", "css": ".css", "ini": ".ini", "graphql": ".graphql", "text": ".txt", "plaintext": ".txt"}
CTYPE_EXT = (("json", ".json"), ("csv", ".csv"), ("tab-separated", ".tsv"), ("yaml", ".yaml"), ("xml", ".xml"),
             ("html", ".html"), ("javascript", ".js"), ("markdown", ".md"), ("sql", ".sql"))


def ext_for(language: Optional[str] = None, content_type: Optional[str] = None) -> str:
    if language and language.lower() in EXT:
        return EXT[language.lower()]
    ct = (content_type or "").lower()
    return next((e for k, e in CTYPE_EXT if k in ct), ".txt")


def _fmt(name: str) -> str:
    return os.path.splitext(name)[1].lower().lstrip(".")


def preview(text: str, limit: Optional[int] = None) -> str:
    cap = min(PREVIEW_CHARS, max(200, (limit or inline_limit()) // 2))
    lines = text.splitlines()[:PREVIEW_LINES]
    out = "\n".join(lines)
    return out if len(out) <= cap else out[:cap] + " …"


def summary(text: str, fmt: str = "", pages: Optional[int] = None) -> Dict[str, Any]:
    """Size, lines, and rows (CSV/TSV records after the header, JSON array items) or pages."""
    s: Dict[str, Any] = {"bytes": len(text.encode("utf-8")), "chars": len(text), "lines": text.count("\n") + (1 if text and not text.endswith("\n") else 0)}
    if fmt in ("csv", "tsv"):
        try:
            n = sum(1 for _ in csv.reader(io.StringIO(text), delimiter="\t" if fmt == "tsv" else ","))
            s["rows"] = max(0, n - 1)
        except csv.Error:
            pass
    elif fmt == "json":
        try:
            v = json.loads(text)
        except ValueError:
            v = None
        if isinstance(v, list):
            s["rows"] = len(v)
        elif isinstance(v, dict):
            lists = {k: len(x) for k, x in v.items() if isinstance(x, list)}
            if lists:
                s["items"] = lists
    if pages is not None:
        s["pages"] = pages
    return s


def describe(path: Path, text: str, pages: Optional[int] = None, shown: Optional[str] = None) -> Dict[str, Any]:
    """What a tool returns instead of `text`, which is saved at `path`."""
    pv = preview(text) if shown is None else shown
    kept(len(text) - len(pv))
    _state()["files"] += 1
    return {"path": str(path), **summary(text, _fmt(path.name), pages), "preview": pv, "note": CHAIN_NOTE}


def offload(text: str, filename: str, pages: Optional[int] = None, folder: Optional[Path] = None) -> Dict[str, Any]:
    """Write `text` into this call's output folder and describe it."""
    if len(text) > MAX_OUTPUT_TEXT:
        text = text[:MAX_OUTPUT_TEXT] + f"\n... (shortened: {len(text) - MAX_OUTPUT_TEXT} more characters)"
    info = M.save(folder or call_dir(), filename, text.encode("utf-8"))
    return describe(Path(info["path"]), text, pages)


def text_or_file(text: str, filename: str, pages: Optional[int] = None, folder: Optional[Path] = None) -> Any:
    """`text` itself when it is within the inline limit, else offload()."""
    return text if len(text) <= inline_limit() else offload(text, filename, pages, folder)


def generic(name: str, data: Any, text: str) -> Optional[Dict[str, Any]]:
    """A whole result (JSON) too long to return inline: saved as <tool>.json, described instead. Not when
    the tool already saved its long parts (what is left is their descriptions)."""
    if len(text) <= inline_limit() or _state()["files"]:
        return None
    info = offload(text, f"{name.removeprefix('devvy_')}-result.json")
    if isinstance(data, dict):
        small = {k: v for k, v in data.items() if isinstance(v, (int, float, bool)) or (isinstance(v, str) and len(v) <= 200)}
        if small:
            info["fields"] = small
    return {"result_file": info}


# ---------------------------------------------------------------------------------------------
# Inputs from files
# ---------------------------------------------------------------------------------------------

def read_text(path: Any, what: str = "input") -> str:
    """The text of a file named in input_path, under read_file's rules; counted as kept out."""
    p, data = M.read_file(path, what)
    if len(data) > MAX_INPUT_TEXT:
        raise ToolFailure(f"{p.name} is {len(data) // (1024 * 1024)} MB; text inputs from a file are at most {MAX_INPUT_TEXT // (1024 * 1024)} MB.")
    if b"\x00" in data[:8192]:
        raise ToolFailure(f"{p.name} is not a text file. Give binary files in `files` (for tools with file inputs).")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ToolFailure(f"{p.name} is not UTF-8 text.")
    kept(len(text))
    return text


# ---------------------------------------------------------------------------------------------
# Usage: how much stayed out of the context, per day (local only)
# ---------------------------------------------------------------------------------------------

_usage_lock = threading.Lock()


def usage_path() -> Path:
    return M.data_dir() / "ai-usage.json"


def _read_usage() -> Dict[str, Any]:
    try:
        raw = json.loads(usage_path().read_text("utf-8"))
    except (OSError, ValueError):
        raw = {}
    days = raw.get("days") if isinstance(raw, dict) else None
    return {"days": days if isinstance(days, dict) else {}}


def today() -> str:
    return time.strftime("%Y-%m-%d")


def record(tokens_saved: int, files: int = 0) -> Dict[str, Any]:
    """Add one call to today's total in ai-usage.json; returns today's entry."""
    day = today()
    with _usage_lock:
        u = _read_usage()
        d = u["days"].get(day) if isinstance(u["days"].get(day), dict) else {}
        entry = {"tokens_saved": int(d.get("tokens_saved") or 0) + max(0, int(tokens_saved)),
                 "calls": int(d.get("calls") or 0) + 1, "files": int(d.get("files") or 0) + max(0, int(files))}
        u["days"][day] = entry
        for old in sorted(u["days"])[:-USAGE_KEEP_DAYS]:
            del u["days"][old]
        p = usage_path()
        try:
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_name(f"{p.name}.{os.getpid()}.{threading.get_ident()}.tmp")
            tmp.write_text(json.dumps({"version": 1, **u}, indent=1, sort_keys=True), "utf-8")
            os.replace(tmp, p)
        except OSError:
            pass
        return entry


def usage_today() -> Dict[str, Any]:
    d = _read_usage()["days"].get(today())
    return {"date": today(), **({"tokens_saved": 0, "calls": 0, "files": 0} if not isinstance(d, dict) else d)}


# ---------------------------------------------------------------------------------------------
# devvy_read_output
# ---------------------------------------------------------------------------------------------

def output_root() -> Path:
    return (M.data_dir() / "ai-output").resolve()


def output_file(path: Any) -> Path:
    if not isinstance(path, str) or not path.strip():
        raise ToolFailure("Give the path a Devvy tool returned.")
    p = Path(os.path.expanduser(path.strip()))
    if not p.is_absolute():
        raise ToolFailure(f"{path} is not an absolute path. Give the path a Devvy tool returned.")
    try:
        real = p.resolve()
    except OSError:
        raise ToolFailure("No such file.")
    if output_root() not in real.parents:
        raise ToolFailure("devvy_read_output reads only files in Devvy's output folder (paths Devvy tools returned).")
    if not real.is_file():
        raise ToolFailure(f"{p} does not exist or is not a file (output files are kept for a week).")
    return real


def _cut(text: str, max_chars: int) -> Dict[str, Any]:
    return {"text": text} if len(text) <= max_chars else {"text": text[:max_chars], "truncated": True}


@tool("devvy_read_output", "Read part of a Devvy output file",
      "Read a slice of a file in Devvy's output folder: a result a Devvy tool saved there instead of returning "
      "it whole (the `path` in its result). By lines (`offset`, `limit`), by rows of a CSV or JSON array "
      "(`first_row`, `last_row`; a CSV slice keeps its header) or by pages of a PDF's text (`page`, `last_page`). "
      "Reads only files in that folder.",
      {"properties": {
          "path": _str(4096, description="A path a Devvy tool returned (in its output folder)."),
          "offset": {"type": "integer", "minimum": 0, "default": 0, "description": "Lines to skip from the start."},
          "limit": {"type": "integer", "minimum": 1, "maximum": READ_MAX_LINES, "default": READ_DEFAULT_LINES, "description": "Lines to return."},
          "first_row": {"type": "integer", "minimum": 1, "description": "First row (1 = the first after a CSV header, or the first JSON array item)."},
          "last_row": {"type": "integer", "minimum": 1},
          "page": {"type": "integer", "minimum": 1, "description": "First page, for a PDF's text."},
          "last_page": {"type": "integer", "minimum": 1},
          "max_chars": {"type": "integer", "minimum": 100, "maximum": READ_MAX_CHARS, "default": READ_DEFAULT_CHARS},
      }, "required": ["path"]}, read_only=True, idempotent=True)
async def read_output(a: Dict[str, Any]) -> Any:
    p = output_file(a.get("path"))
    if p.stat().st_size > MAX_OUTPUT_TEXT + 1024:
        raise ToolFailure(f"{p.name} is too large to read here.")
    raw = p.read_bytes()
    if b"\x00" in raw[:8192]:
        raise ToolFailure(f"{p.name} is not a text file; give its path to the user or to a tool that takes files.")
    text = raw.decode("utf-8", "replace")
    max_chars = int(a.get("max_chars") or READ_DEFAULT_CHARS)
    fmt = _fmt(p.name)
    out: Dict[str, Any] = {"path": str(p)}
    if a.get("page") or a.get("last_page"):
        marks = list(PAGE_MARK.finditer(text))
        if not marks:
            raise ToolFailure(f"{p.name} has no pages (only PDF text saved by devvy_pdf_text has).")
        nums = [int(m.group(1)) for m in marks]
        first = int(a.get("page") or nums[0])
        last = int(a.get("last_page") or first)
        if last < first:
            raise ToolFailure("last_page is before page.")
        chosen = [i for i, n in enumerate(nums) if first <= n <= last]
        if not chosen:
            raise ToolFailure(f"{p.name} holds pages {nums[0]} to {nums[-1]}.")
        start = marks[chosen[0]].start()
        end = marks[chosen[-1] + 1].start() if chosen[-1] + 1 < len(marks) else len(text)
        out.update(pages=[nums[chosen[0]], nums[chosen[-1]]], total_pages=len(nums), **_cut(text[start:end], max_chars))
        return out
    if a.get("first_row") or a.get("last_row"):
        first = int(a.get("first_row") or 1)
        last = int(a.get("last_row") or first + 99)
        if last < first:
            raise ToolFailure("last_row is before first_row.")
        if fmt in ("csv", "tsv"):
            delim = "\t" if fmt == "tsv" else ","
            rows = list(csv.reader(io.StringIO(text), delimiter=delim))
            header, body = (rows[0], rows[1:]) if rows else ([], [])
            buf = io.StringIO()
            w = csv.writer(buf, delimiter=delim, lineterminator="\n")
            w.writerow(header)
            w.writerows(body[first - 1:last])
            out.update(rows=[first, min(last, len(body))], total_rows=len(body), **_cut(buf.getvalue(), max_chars))
            return out
        if fmt == "json":
            try:
                v = json.loads(text)
            except ValueError:
                raise ToolFailure(f"{p.name} is not valid JSON; read it by lines.")
            if not isinstance(v, list):
                raise ToolFailure(f"{p.name} is not a JSON array; read it by lines.")
            out.update(rows=[first, min(last, len(v))], total_rows=len(v), **_cut(json.dumps(v[first - 1:last], ensure_ascii=False, indent=1), max_chars))
            return out
        raise ToolFailure("Rows work for CSV, TSV and JSON array files; read this one by lines.")
    lines = text.splitlines(keepends=True)
    offset = int(a.get("offset") or 0)
    limit = int(a.get("limit") or READ_DEFAULT_LINES)
    part = "".join(lines[offset:offset + limit])
    end = min(len(lines), offset + limit)
    out.update(lines=[offset + 1, end] if end > offset else [], total_lines=len(lines), **_cut(part, max_chars))
    if end < len(lines):
        out["next_offset"] = end
    return out
