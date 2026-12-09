"""
Devvy's tools for AI assistants: an MCP server (Model Context Protocol) in the local engine.

    POST /mcp     one JSON-RPC message (or a list of them), Streamable HTTP transport, JSON replies
    GET  /mcp     405: no server-to-client stream (the spec allows this)

AI agents in VS Code (Copilot agent mode), Cursor, Windsurf, Antigravity, Claude Desktop and Claude
Code call it to run Devvy's tools. VS Code is given the address and key by the Devvy extension
(an MCP server definition provider); the other editors start `devvy-engine --mcp-stdio`
(mcp_bridge.py), which reads the running engine's address and key from engine.json at run time, so
no key is written into their settings. See docs/guide/ai-assistants.md.

A small subset of MCP, written here rather than taken from the `mcp` package, whose dependencies
(a newer Starlette, OpenTelemetry, jsonschema) do not fit the engine's frozen base:
initialize, ping, tools/list, tools/call, and the initialized/cancelled notifications. Stateless:
no session id, every request stands alone.

Safety:
- Only on the local engine. Never on the public server (public_guard.py has no /mcp, and it is
  not mounted when DEVVY_PUBLIC=1) nor on a remote runner (DEVVY_ENGINE_REMOTE=1).
- The engine guard asks for the engine key on /mcp like everywhere else (X-Devvy-Key, or
  Authorization: Bearer for this path only). Web pages are refused even with a key (an http(s)
  Origin), and so are paired websites.
- Tools that reach the network or run code (OPT_IN) are off until the user turns them on in
  Devvy's settings, which the apps write to <data dir>/ai-tools.json ({"allow": [...]}). An
  {"enabled": false} there turns every tool off. A client whose own settings choose these tools
  (the Claude Desktop extension and the Claude Code plugin in integrations/) sends its choice in
  X-Devvy-AI-Allow through the stdio bridge; for that request it replaces the file's "allow"
  ("enabled": false there still turns everything off).
- Every tool carries MCP annotations (readOnlyHint, destructiveHint, openWorldHint) so the client
  asks before the ones that change or reach things.
- Results are written only into <data dir>/ai-output/; files are read from the paths given, up to
  MAX_FILE_BYTES. Request bodies, text inputs and results are size-capped.
- Token saving (ai_output.py): a result longer than the inline limit (ai-tools.json "inlineLimitKB",
  default 8 KB) is saved in ai-output and returned as its path, a preview and a summary;
  devvy_read_output reads slices of it, and text inputs take `input_path` instead of inline text.
- Secret values never come out: saved requests are shown with passwords, tokens, keys and
  cookies hidden, and secret variables are not resolved.
"""
from __future__ import annotations

import asyncio
import base64
import contextvars
import json
import logging
import os
import re
import secrets
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

log = logging.getLogger("devvy.mcp")

PATH = "/mcp"
SERVER_NAME = "devvy"
PROTOCOL_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
MAX_BODY = 8 * 1024 * 1024          # one JSON-RPC request
MAX_TEXT = 2 * 1024 * 1024          # one text argument
MAX_FILE_BYTES = 50 * 1024 * 1024   # one file read from disk
MAX_RESULT_TEXT = 200_000           # text handed back to the model
MAX_BATCH = 20
TOOL_TIMEOUT_S = 180
OUTPUT_KEEP_S = 7 * 24 * 3600

# Tools that reach the network or run code: off until the user allows them (devvy.ai.allowedTools).
OPT_IN: Dict[str, str] = {
    "devvy_http_request": "sends HTTP requests to any address",
    "devvy_run_workflow": "runs a saved workflow, whose steps may run code or shell commands and reach the network",
    "devvy_run_request": "sends one of the user's saved API requests",
    "devvy_run_my_tool": "runs a tool the user onboarded (its backend is a program, a service or a container)",
}
# Areas of the user's data AI tools may change, each off until allowed (devvy.ai.write; ai_author.py).
WRITE_AREAS = ("collections", "requests", "variables", "workflows", "mocks", "my_tools")
# What the user runs in VS Code to allow them (extension/src/aiTools.ts).
ALLOW_COMMAND = "Devvy: Let AI Make Changes…"

_SECRET_KEY = re.compile(r"pass(word|phrase)?|secret|token|api[-_]?key|apikey|^auth$|authoriz|cookie|private[-_]?key|credential|session|signature|client[-_]?cert", re.I)
_BEARER = re.compile(r"\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}", re.I)
HIDDEN = "[hidden by Devvy]"

_state: Dict[str, Any] = {"app": None}


def enabled_here() -> bool:
    """Mounted on the local engine and in development; never in public mode or on a remote runner."""
    return os.environ.get("DEVVY_PUBLIC") != "1" and os.environ.get("DEVVY_ENGINE_REMOTE") != "1"


def data_dir() -> Path:
    from connectors.paths import data_dir as dd
    return dd()


# ---------------------------------------------------------------------------------------------
# The user's choices (written by the apps)
# ---------------------------------------------------------------------------------------------

def settings_path() -> Path:
    return data_dir() / "ai-tools.json"


def read_settings() -> Dict[str, Any]:
    """{"enabled": bool, "allow": [tool names], "write": [areas], "inline_limit_kb": int}: missing or
    unreadable means on, nothing opted in, nothing writable, the default inline limit."""
    try:
        raw = json.loads(settings_path().read_text("utf-8"))
    except (OSError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    allow = raw.get("allow") if isinstance(raw.get("allow"), list) else []
    write = raw.get("write") if isinstance(raw.get("write"), list) else []
    import ai_output
    return {"enabled": raw.get("enabled") is not False, "allow": sorted({a for a in allow if isinstance(a, str) and a in OPT_IN}),
            "write": sorted({w for w in write if isinstance(w, str) and w in WRITE_AREAS}),
            "inline_limit_kb": ai_output.parse_limit_kb(raw.get("inlineLimitKB"))}


# The opt-in tools and writable areas the calling client chose in its own settings
# (X-Devvy-AI-Allow, X-Devvy-AI-Write), for this request.
ALLOW_HEADER = "x-devvy-ai-allow"
WRITE_HEADER = "x-devvy-ai-write"
_client_allow: "contextvars.ContextVar[Optional[List[str]]]" = contextvars.ContextVar("devvy_mcp_client_allow", default=None)
_client_write: "contextvars.ContextVar[Optional[List[str]]]" = contextvars.ContextVar("devvy_mcp_client_write", default=None)


def parse_allow(value: str) -> List[str]:
    """X-Devvy-AI-Allow: tool names separated by commas; names that are not opt-in tools are ignored."""
    return sorted({t.strip() for t in value.split(",") if t.strip() in OPT_IN})


def parse_write(value: str) -> List[str]:
    """X-Devvy-AI-Write: areas separated by commas; names that are not areas are ignored."""
    return sorted({t.strip() for t in value.split(",") if t.strip() in WRITE_AREAS})


def set_client_choice(headers: Any) -> None:
    """The client's own choice for this request, from its headers (None: use ai-tools.json)."""
    allow, write = headers.get(ALLOW_HEADER), headers.get(WRITE_HEADER)
    _client_allow.set(parse_allow(allow) if allow is not None else None)
    _client_write.set(parse_write(write) if write is not None else None)


def effective_settings() -> Dict[str, Any]:
    """The file's settings, with the client's own choice in place of "allow" and "write" when it sent one."""
    s = read_settings()
    allow, write = _client_allow.get(), _client_write.get()
    if allow is not None:
        s = {**s, "allow": list(allow), "client": True}
    if write is not None:
        s = {**s, "write": list(write), "client": True}
    return s


def tool_allowed(name: str, settings: Optional[Dict[str, Any]] = None) -> bool:
    s = settings or effective_settings()
    return s["enabled"] and (name not in OPT_IN or name in s["allow"])


# ---------------------------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------------------------

class ToolFailure(Exception):
    """An error the model can read and act on (returned as a tool result with isError)."""


def output_dir() -> Path:
    """A fresh folder under <data dir>/ai-output for one call's files; folders older than a week go."""
    root = data_dir() / "ai-output"
    root.mkdir(parents=True, exist_ok=True)
    now = time.time()
    try:
        for old in root.iterdir():
            if old.is_dir() and now - old.stat().st_mtime > OUTPUT_KEEP_S:
                shutil.rmtree(old, ignore_errors=True)
    except OSError:
        pass
    d = root / f"{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(3)}"
    d.mkdir()
    return d


def private_path(p: Path) -> bool:
    """Inside Devvy's data folder (engine.json with the key, accounts, licence, saved data), except
    the AI output folder."""
    try:
        real = p.resolve()
        data = data_dir().resolve()
    except OSError:
        return True
    if real == data or data in real.parents:
        return not (data / "ai-output" in real.parents)
    return False


def read_file(path: Any, what: str = "file") -> tuple:
    """(Path, bytes) of a file the model named, or ToolFailure."""
    if not isinstance(path, str) or not path.strip():
        raise ToolFailure(f"Give the {what} as an absolute path.")
    p = Path(os.path.expanduser(path.strip()))
    if not p.is_absolute():
        raise ToolFailure(f"{path} is not an absolute path. Give the full path to the {what}.")
    if not p.is_file():
        raise ToolFailure(f"{p} does not exist or is not a file.")
    if private_path(p):
        raise ToolFailure(f"{p} is in Devvy's own data folder, which AI tools may not read (it holds the engine key and accounts).")
    size = p.stat().st_size
    if size > MAX_FILE_BYTES:
        raise ToolFailure(f"{p.name} is {size // (1024 * 1024)} MB; the limit here is {MAX_FILE_BYTES // (1024 * 1024)} MB.")
    if size == 0:
        raise ToolFailure(f"{p.name} is empty.")
    return p, p.read_bytes()


def save(folder: Path, name: str, data: bytes) -> Dict[str, Any]:
    safe = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", os.path.basename(name or "output")) or "output"
    p = folder / safe
    stem, ext = os.path.splitext(safe)
    i = 2
    while p.exists():
        p = folder / f"{stem} ({i}){ext}"
        i += 1
    p.write_bytes(data)
    return {"path": str(p), "filename": p.name, "bytes": len(data)}


def cap_text(text: str, limit: int = MAX_RESULT_TEXT) -> str:
    return text if len(text) <= limit else text[:limit] + f"\n... (shortened: {len(text) - limit} more characters)"


def redact(value: Any, depth: int = 0) -> Any:
    """A copy with secret-looking values hidden: keys named like passwords, tokens or cookies, rows
    of {key|name, value} whose name is one, and Bearer/Basic credentials inside any text."""
    if depth > 40:
        return HIDDEN
    if isinstance(value, dict):
        label = value.get("key", value.get("name"))
        row_secret = isinstance(label, str) and bool(_SECRET_KEY.search(label))
        out = {}
        for k, v in value.items():
            if isinstance(k, str) and _SECRET_KEY.search(k) and isinstance(v, (str, int, float)) and v not in ("", None):
                out[k] = HIDDEN
            elif row_secret and k == "value" and v not in ("", None):
                out[k] = HIDDEN
            else:
                out[k] = redact(v, depth + 1)
        if value.get("secret") is True and "value" in out:
            out["value"] = HIDDEN
        return out
    if isinstance(value, list):
        return [redact(v, depth + 1) for v in value]
    if isinstance(value, str):
        return _BEARER.sub(lambda m: f"{m.group(1)} {HIDDEN}", value)
    return value


async def engine_call(method: str, path: str, **kw) -> Any:
    """Call one of this engine's own routes in-process, with its key, as the apps do."""
    import httpx
    app = _state["app"]
    if app is None:
        raise ToolFailure("The engine is not ready.")
    headers = dict(kw.pop("headers", {}) or {})
    key = os.environ.get("DEVVY_ENGINE_KEY")
    if key:
        headers["X-Devvy-Key"] = key
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1", timeout=TOOL_TIMEOUT_S) as c:
        r = await c.request(method, path, headers=headers, **kw)
    if r.status_code >= 400:
        try:
            detail = r.json().get("detail")
        except Exception:
            detail = None
        if not isinstance(detail, str):
            detail = json.dumps(detail) if detail else f"{r.status_code} {r.reason_phrase}"
        raise ToolFailure(detail)
    return r


# ---------------------------------------------------------------------------------------------
# The Node runner: Devvy's catalogue tools, headless (studio/src/runner/tools.ts)
# ---------------------------------------------------------------------------------------------

_catalog: Dict[str, Any] = {}


def _node_and_runner():
    from scheduling.execute import find_node, find_runner, RUNNER_MISSING
    node = find_node()
    if not node["ok"]:
        raise ToolFailure(f"{node['error']} Devvy runs its catalogue tools with Node.js.")
    runner = find_runner()
    if not runner:
        raise ToolFailure(RUNNER_MISSING)
    return node, runner


def _permission_flags(node: Dict[str, Any], out_dir: Path) -> List[str]:
    """Node's permission model: no child processes or workers, files written only into out_dir."""
    m = re.match(r"v?(\d+)\.", node.get("version") or "")
    major = int(m.group(1)) if m else 0
    if major >= 22:
        flag = "--permission"
    elif major >= 20:
        flag = "--experimental-permission"
    else:
        return []
    return [flag, "--allow-fs-read=*", f"--allow-fs-write={out_dir}"]


async def _runner(args: List[str], out_dir: Optional[Path], timeout_s: float) -> tuple:
    from scheduling.execute import _run_process
    from studio.exec_routes import without_engine_credentials
    node, runner = _node_and_runner()
    env = without_engine_credentials(dict(os.environ))
    url = os.environ.get("DEVVY_ENGINE_URL")
    if url and os.environ.get("DEVVY_ENGINE_KEY"):
        # The runner may call the engine's file tools only (tools.ts guardNetwork).
        env["DEVVY_ENGINE_URL"] = url
        env["DEVVY_ENGINE_KEY"] = os.environ["DEVVY_ENGINE_KEY"]
    flags = _permission_flags(node, out_dir) if out_dir else []
    argv = [node["path"], *flags, str(runner), *args]
    code, out, err, timed_out = await _run_process(argv, None, env, str(out_dir or tempfile.gettempdir()), timeout_s)
    if timed_out:
        raise ToolFailure(f"The tool took longer than {int(timeout_s)} s and was stopped.")
    return code, out, err


async def catalog() -> List[Dict[str, Any]]:
    """Every catalogue mode an AI may run, cached per runner file."""
    _, runner = _node_and_runner()
    stamp = (str(runner), runner.stat().st_mtime)
    if _catalog.get("stamp") != stamp:
        code, out, err = await _runner(["tools"], None, 60)
        try:
            items = json.loads(out.strip().splitlines()[-1])
        except (ValueError, IndexError):
            raise ToolFailure(f"Could not list Devvy's tools. {err.strip()[-300:]}")
        _catalog.update(stamp=stamp, items=items)
    return _catalog["items"]


def search_catalog(items: List[Dict[str, Any]], query: str = "", category: str = "", limit: int = 25) -> List[Dict[str, Any]]:
    words = [w for w in re.split(r"\s+", (query or "").lower().strip()) if w]
    cat = (category or "").lower().strip()
    scored = []
    for m in items:
        if cat and m.get("category") != cat:
            continue
        name = f"{m['name']} {m['toolName']}".lower()
        hay = " ".join([name, m["id"].replace("-", " "), m.get("description", ""), " ".join(m.get("keywords", []))]).lower()
        if words and not all(w in hay for w in words):
            continue
        mode_name, tool_name = m["name"].lower(), m["toolName"].lower()
        score = sum(3 * (w in mode_name) + 2 * (w in m["id"]) + (w in tool_name) + 1 for w in words)
        if words and " ".join(words) in m["id"].replace("-", " "):
            score += 5
        scored.append((-score, m["id"], m))
    scored.sort(key=lambda x: (x[0], x[1]))
    return [m for _, _, m in scored[:max(1, min(limit, 100))]]


# ---------------------------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------------------------

Handler = Callable[[Dict[str, Any]], Awaitable[Any]]
TOOLS: Dict[str, Dict[str, Any]] = {}


def tool(name: str, title: str, description: str, schema: Dict[str, Any], *, read_only: bool = False,
         destructive: bool = False, open_world: bool = False, idempotent: bool = False, area: Optional[str] = None):
    """`area`: the part of the user's data the tool changes, off until allowed (WRITE_AREAS). Tools whose
    description says so through ai_author._area_note get it from there."""
    def wrap(fn: Handler) -> Handler:
        TOOLS[name] = {
            "name": name, "title": title, "description": description,
            "inputSchema": {"type": "object", "additionalProperties": False, **schema},
            "annotations": {"title": title, "readOnlyHint": read_only, "destructiveHint": destructive,
                            "idempotentHint": idempotent, "openWorldHint": open_world},
            "handler": fn,
            "area": area or _area_of(description),
        }
        return fn
    return wrap


def _area_of(description: str) -> Optional[str]:
    m = re.search(r'off until the user allows "([a-z_]+)" in devvy\.ai\.write', description)
    return m.group(1) if m else None


def _str(maxlen: int = MAX_TEXT, **kw) -> Dict[str, Any]:
    return {"type": "string", "maxLength": maxlen, **kw}


# Ids that become part of an engine path: letters, digits, - and _ only (no "/", no "..").
ID_PATTERN = r"[A-Za-z0-9_-]{1,100}"

CATEGORIES = ["developer", "data", "text", "security", "pdf", "office", "files", "utilities", "media", "design", "social", "business", "api", "devops"]


@tool("devvy_list_tools", "Find Devvy tools",
      "Search Devvy's catalogue of about 300 offline developer and office tools (formatters, converters, "
      "encoders, generators, validators, CSV/JSON/YAML/XML/SQL, Excel/Word/PowerPoint conversions, PDF "
      "tools, hashes, JWT, regex, diff and more). Returns each match's id, what it does, its inputs "
      "(text inputs take strings, file inputs take absolute paths) and options with their allowed "
      "values. Then call devvy_run_tool with the id. Search with a few plain words such as "
      "\"json to csv\", \"format sql\" or \"merge pdf\".",
      {"properties": {
          "query": _str(200, description="Words to look for in tool names and descriptions. Empty lists the category."),
          "category": {"type": "string", "enum": CATEGORIES, "description": "Only tools in this category."},
          "limit": {"type": "integer", "minimum": 1, "maximum": 100, "default": 20},
      }}, read_only=True, idempotent=True)
async def list_tools_tool(a: Dict[str, Any]) -> Any:
    items = await catalog()
    found = search_catalog(items, a.get("query", ""), a.get("category", ""), int(a.get("limit") or 20))
    if not found:
        return {"tools": [], "note": "Nothing matched. Try fewer or other words, or no query with a category.",
                "categories": CATEGORIES}
    full = {"tools": [{k: v for k, v in m.items() if k not in ("keywords", "tool")} for m in found],
            "total_matches": len(found)}
    import ai_output
    if len(json.dumps(full, ensure_ascii=False, indent=1)) <= ai_output.inline_limit():
        return full
    # Many matches: a short line per tool here, every input and option in a file.
    short = [{"id": m["id"], "name": m["name"], "category": m.get("category"), "description": (m.get("description") or "")[:160],
              "inputs": [{"id": i["id"], "kind": i["kind"]} for i in m.get("inputs", [])],
              "options": [o["id"] for o in m.get("options", [])]} for m in found]
    details = ai_output.offload(json.dumps(full["tools"], ensure_ascii=False, indent=1), "tools.json")
    # What stays in the context is the short list, not the preview.
    ai_output.kept(len(details.pop("preview", "")) - len(json.dumps(short, ensure_ascii=False, indent=1)), allow_negative=True)
    details["note"] = ("Every match's inputs and options (allowed values, defaults) are in this file: read the one you "
                       "need with devvy_read_output (first_row/last_row), or search again with fewer results (limit).")
    return {"tools": short, "total_matches": len(found), "details_file": details}


@tool("devvy_run_tool", "Run a Devvy tool",
      "Run one Devvy catalogue tool by its id (from devvy_list_tools). Give text inputs in `inputs` "
      "({input id: text}) or, for text in a file, `input_paths` ({input id: absolute path}; `input_path` "
      "fills the first text input), files in `files` ({input id: [absolute paths]}) and settings in `options` "
      "({option id: value}); unnamed options keep their defaults. Short text results come back directly; "
      "long ones and files the tool makes are saved in Devvy's output folder and their paths returned "
      "(pass such a path as input_path to the next tool). Runs on this computer with no network access.",
      {"properties": {
          "tool": _str(120, description="The tool id from devvy_list_tools, for example json-to-csv."),
          "inputs": {"type": "object", "description": "Text inputs by id.", "additionalProperties": _str()},
          "input_path": _str(4096, description="Absolute path of a text file for the first text input, instead of inline text "
                                               "(for example a path a Devvy tool returned)."),
          "input_paths": {"type": "object", "description": "Text inputs read from files, by input id: absolute paths.",
                          "additionalProperties": _str(4096), "maxProperties": 20},
          "files": {"type": "object", "description": "File inputs by id: lists of absolute paths.",
                    "additionalProperties": {"type": "array", "items": _str(4096), "maxItems": 20}},
          "options": {"type": "object", "description": "Option values by id (see the tool's options)."},
      }, "required": ["tool"]}, read_only=True)
async def run_tool_tool(a: Dict[str, Any]) -> Any:
    import ai_output
    inputs = dict(a.get("inputs") or {})
    from_files = dict(a.get("input_paths") or {})
    if a.get("input_path"):
        mode = next((m for m in await catalog() if m["id"] == a["tool"]), None)
        first = next((i["id"] for i in (mode or {}).get("inputs", []) if i.get("kind") == "text"), None)
        if not first:
            raise ToolFailure(f'"{a["tool"]}" has no text input to fill from input_path. Search with devvy_list_tools.')
        from_files.setdefault(first, a["input_path"])
    for k, path in from_files.items():
        if k in inputs:
            raise ToolFailure(f'Give "{k}" as inline text or as a path, not both.')
        inputs[k] = ai_output.read_text(path, "input file")
    out = output_dir()
    ai_output.call_dir(out)
    req = {"tool": a["tool"], "inputs": inputs, "files": a.get("files") or {}, "options": a.get("options") or {}}
    for k, paths in (req["files"] or {}).items():
        for p in paths:
            read_file(p, "file")  # checked here, with a clear message, before the runner starts
    fd, req_path = tempfile.mkstemp(prefix="devvy-mcp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(req, f)
        code, stdout, err = await _runner(["tool", req_path, "--out", str(out), "--timeout", str(TOOL_TIMEOUT_S - 10)], out, TOOL_TIMEOUT_S)
    finally:
        try:
            os.unlink(req_path)
        except OSError:
            pass
    try:
        reply = json.loads(stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise ToolFailure(f"The tool stopped without a result. {err.strip()[-400:]}")
    if not reply.get("ok"):
        raise ToolFailure(reply.get("error") or "The tool failed.")
    for part in reply.get("text") or []:
        value = part.get("value") or ""
        name = f"{part.get('title') or reply.get('mode') or 'output'}{ai_output.ext_for(part.get('language'))}"
        saved = part.get("path")
        if saved and part.get("truncated") and Path(saved).resolve().parent == out.resolve():
            # The runner cut it short and saved it whole: point at that file.
            full = Path(saved).read_text("utf-8", "replace")
            for k in ("value", "truncated", "path", "chars"):
                part.pop(k, None)
            part["output"] = ai_output.describe(Path(saved), full)
            reply["files"] = [f for f in reply.get("files") or [] if f.get("path") != saved]
        elif len(value) > ai_output.inline_limit():
            part.pop("value", None)
            part["output"] = ai_output.offload(value, name, folder=out)
    if out.is_dir() and not any(out.iterdir()):
        shutil.rmtree(out, ignore_errors=True)
    return {k: v for k, v in reply.items() if k != "ok" and not (k == "files" and not v)}


@tool("devvy_convert_document", "Convert an Office document to PDF",
      "Convert a Word, PowerPoint, Excel or OpenDocument file (.docx, .doc, .pptx, .ppt, .xlsx, .xls, "
      ".odt, .odp, .ods, .rtf) to PDF with LibreOffice on this computer. Returns the path of the PDF in "
      "Devvy's output folder. For other conversions (Word to Markdown or HTML, Excel to CSV or JSON, "
      "Markdown to Word) search devvy_list_tools.",
      {"properties": {"path": _str(4096, description="Absolute path of the document.")}, "required": ["path"]},
      read_only=True)
async def convert_document(a: Dict[str, Any]) -> Any:
    p, data = read_file(a.get("path"), "document")
    r = await engine_call("POST", "/api/studio/office/to-pdf", files={"file": (p.name, data)})
    return save(output_dir(), p.stem + ".pdf", r.content)


@tool("devvy_pdf_text", "Read the text of a PDF",
      "Extract the text of a PDF, page by page. Short text comes back directly; long text is saved in Devvy's "
      "output folder and returned as its path, a preview and the page count (read pages with devvy_read_output). "
      "Scanned pages without a text layer come back empty: use the pdf-ocr-text tool through devvy_run_tool for those.",
      {"properties": {
          "path": _str(4096, description="Absolute path of the PDF."),
          "first_page": {"type": "integer", "minimum": 1, "default": 1},
          "last_page": {"type": "integer", "minimum": 1, "description": "Default: the last page."},
          "password": _str(1024, description="The PDF's password, if it has one."),
      }, "required": ["path"]}, read_only=True, idempotent=True)
async def pdf_text(a: Dict[str, Any]) -> Any:
    p, data = read_file(a.get("path"), "PDF")

    def go():
        import io
        from pypdf import PdfReader
        try:
            reader = PdfReader(io.BytesIO(data))
        except Exception as e:
            raise ToolFailure(f"{p.name} could not be read as a PDF ({e}).")
        if reader.is_encrypted:
            if not reader.decrypt(a.get("password") or ""):
                raise ToolFailure(f"{p.name} is password protected. Give its password.")
        n = len(reader.pages)
        first = max(1, int(a.get("first_page") or 1))
        last = min(n, int(a.get("last_page") or n))
        if first > n:
            raise ToolFailure(f"{p.name} has {n} pages.")
        pages, total = [], 0
        for i in range(first - 1, last):
            text = reader.pages[i].extract_text() or ""
            total += len(text)
            pages.append({"page": i + 1, "text": text})
            if total > ai_output.MAX_OUTPUT_TEXT:
                break
        returned = [pages[0]["page"], pages[-1]["page"]] if pages else []
        stopped = {"note": "Stopped early: the text is very long. Ask for later pages with first_page."} if total > ai_output.MAX_OUTPUT_TEXT else {}
        if total + 40 * len(pages) <= limit:
            return {"pages": n, "returned": returned, "text": pages, **stopped}
        # Long: the whole text goes to a file, with a marker line before each page.
        whole = "".join(f"=== page {pg['page']} ===\n{pg['text']}\n" for pg in pages)
        return {"pages": n, "returned": returned, "output": ai_output.offload(whole, p.stem + ".txt", pages=len(pages)), **stopped}
    import ai_output
    limit = ai_output.inline_limit()
    return await asyncio.to_thread(go)


@tool("devvy_image_convert", "Convert or compress an image",
      "Convert a picture to PNG, JPEG, WebP, AVIF or GIF, compress it, or resize it, on this computer. "
      "Reads JPEG, PNG, WebP, AVIF, GIF, BMP, TIFF and HEIC. Returns the new file's path in Devvy's "
      "output folder and its size.",
      {"properties": {
          "path": _str(4096, description="Absolute path of the image."),
          "format": {"type": "string", "enum": ["keep", "png", "jpeg", "webp", "avif", "gif"], "default": "keep"},
          "quality": {"type": "integer", "minimum": 1, "maximum": 100, "default": 82, "description": "For JPEG, WebP and AVIF."},
          "max_side": {"type": "integer", "minimum": 0, "maximum": 20000, "default": 0, "description": "Shrink so the longer side is at most this many pixels (0: keep the size)."},
          "target_kb": {"type": "number", "minimum": 0, "default": 0, "description": "Aim for a file of at most this many kilobytes (0: no target)."},
      }, "required": ["path"]}, read_only=True)
async def image_convert(a: Dict[str, Any]) -> Any:
    p, data = read_file(a.get("path"), "image")
    fmt = a.get("format") or "keep"
    form = {"format": "jpg" if fmt == "jpeg" else fmt, "quality": str(a.get("quality") or 82),
            "max_side": str(a.get("max_side") or 0), "target_kb": str(a.get("target_kb") or 0), "no_upscale": "true"}
    r = await engine_call("POST", "/api/studio/image/encode", files={"file": (p.name, data)}, data=form)
    ctype = r.headers.get("content-type", "")
    ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/avif": ".avif", "image/gif": ".gif"}.get(ctype.split(";")[0], p.suffix)
    info = save(output_dir(), p.stem + ext, r.content)
    info["original_bytes"] = len(data)
    return info


def _mock_view(m: Dict[str, Any]) -> Dict[str, Any]:
    base = os.environ.get("DEVVY_ENGINE_URL", "http://127.0.0.1:<engine port>")
    return {"id": m["id"], "name": m.get("name"), "enabled": m.get("enabled"), "expired": m.get("expired"),
            "expires_at": m.get("expires_at"), "url": f"{base}{m.get('path')}",
            "endpoints": [{k: e.get(k) for k in ("method", "path", "status", "content_type", "delay_ms", "note")} for e in m.get("endpoints", [])],
            **({"routes": [{"method": r.get("method"), "path": r.get("path"), "mode": r.get("mode"),
                            "responses": [{k: x.get(k) for k in ("status", "default", "logic", "rules")} for x in r.get("responses", [])]}
                           for r in m["routes"]]} if m.get("routes") else {})}


ENDPOINT_SCHEMA = {"type": "object", "additionalProperties": False, "properties": {
    "method": {"type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE", "ANY"], "default": "GET"},
    "path": _str(300, description="Path such as /users, /users/:id or /files/*."),
    "status": {"type": "integer", "minimum": 200, "maximum": 599, "default": 200},
    "content_type": {"type": "string", "enum": ["json", "text", "xml"], "default": "json"},
    "body": _str(1024 * 1024, description="Response body. Templates: {{params.id}}, {{query.x}}, {{body.name}}, {{method}}."),
    "headers": {"type": "object", "additionalProperties": _str(2000)},
    "delay_ms": {"type": "integer", "minimum": 0, "maximum": 30000, "default": 0},
    "note": _str(200),
}, "required": ["path"]}

# A route with several responses chosen by rules, for engines whose Mock API has them (mockapi/core.py
# version 2). Checked here for shape only; the Mock API checks the rest and says what is wrong.
RULE_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["target", "op"], "properties": {
    "target": {"type": "string", "enum": ["query", "header", "cookie", "param", "body", "method"]},
    "key": _str(200, description="Name, or for body a JSON path such as items or items[0].id."),
    "op": {"type": "string", "enum": ["equals", "not_equals", "contains", "regex", "exists", "missing"]},
    "value": _str(1000)}}
ROUTE_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["path", "responses"], "properties": {
    "method": {"type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "ANY"], "default": "GET"},
    "path": _str(300), "enabled": {"type": "boolean"}, "note": _str(200),
    "mode": {"type": "string", "enum": ["rules", "sequential", "random"], "default": "rules"},
    "responses": {"type": "array", "minItems": 1, "maxItems": 50, "items": {"type": "object", "additionalProperties": False, "properties": {
        "name": _str(120), "status": {"type": "integer", "minimum": 200, "maximum": 599},
        "content_type": {"type": "string", "enum": ["json", "text", "xml", "csv", "empty"]}, "headers": {"type": "object", "additionalProperties": _str(2000)},
        "body": _str(1024 * 1024), "delay_ms": {"type": "integer", "minimum": 0, "maximum": 30000},
        "default": {"type": "boolean", "description": "Answers when no other response's rules match."},
        "logic": {"type": "string", "enum": ["and", "or"]}, "rules": {"type": "array", "maxItems": 20, "items": RULE_SCHEMA}}}},
}}


@tool("devvy_mock_list", "List mock APIs",
      "List the local mock APIs in Devvy (fake HTTP endpoints served on this computer), with each "
      "mock's base URL and endpoints.", {"properties": {}}, read_only=True, idempotent=True)
async def mock_list(a: Dict[str, Any]) -> Any:
    r = await engine_call("GET", "/api/studio/mock/_manage/mocks")
    return {"mocks": [_mock_view(m) for m in r.json().get("mocks", [])]}


@tool("devvy_mock_create", "Create a mock API",
      "Create a local mock API: fake HTTP endpoints that answer on this computer (127.0.0.1 only) with "
      "the status and body you give, so an app can be built or tested before the real API exists. "
      "Returns the mock's base URL; call <url><endpoint path>. It shows in Devvy's Mock API screen. Give `endpoints` "
      "(one response each), or `routes` for several responses chosen by rules (for example a 400 when the body "
      "has no items): each route {method, path, mode, responses: [{status, body, default, logic, rules: [{target, key, "
      "op, value}]}]}. Undo with devvy_undo_last.",
      {"properties": {
          "name": _str(120, description="A name for the mock."),
          "endpoints": {"type": "array", "items": ENDPOINT_SCHEMA, "minItems": 1, "maxItems": 50},
          "routes": {"type": "array", "items": ROUTE_SCHEMA, "minItems": 1, "maxItems": 50},
          "expires_in_hours": {"type": "number", "minimum": 0, "maximum": 8760, "description": "Stop answering after this long (default: never)."},
      }, "required": ["name"]}, area="mocks")
async def mock_create(a: Dict[str, Any]) -> Any:
    import ai_author
    if not a.get("endpoints") and not a.get("routes"):
        raise ToolFailure("Give endpoints (or routes).")
    body: Dict[str, Any] = {"name": a["name"], "enabled": True, **{k: a[k] for k in ("endpoints", "routes") if a.get(k)}}
    if a.get("expires_in_hours"):
        from datetime import datetime, timedelta, timezone
        body["expires_at"] = (datetime.now(timezone.utc) + timedelta(hours=float(a["expires_in_hours"]))).isoformat()
    return await ai_author.mock_create_recorded(body)


@tool("devvy_mock_delete", "Delete a mock API",
      "Delete one local mock API by its id (from devvy_mock_list). Programs calling it then get 404. Needs confirm: true.",
      {"properties": {"id": {"type": "string", "pattern": "^[0-9a-f]{20}$"},
                      "confirm": {"type": "boolean", "description": "Must be true: the user agreed to delete it."}},
       "required": ["id", "confirm"]}, destructive=True, idempotent=True, area="mocks")
async def mock_delete(a: Dict[str, Any]) -> Any:
    import ai_author
    if a.get("confirm") is not True:
        raise ToolFailure("Deleting needs confirm: true. Ask the user first, then call again with confirm: true.")
    return await ai_author.mock_delete_recorded(a["id"])


@tool("devvy_collections", "Read saved Collections",
      "Read the user's Devvy Collections: saved requests and tool states, grouped in collections and "
      "folders. Without collection_id, lists the collections; with it, lists that collection's "
      "folders and items; with item_id, returns one saved item. Passwords, tokens, API keys and "
      "cookies are hidden.",
      {"properties": {"collection_id": _str(100, pattern=ID_PATTERN), "item_id": _str(100, pattern=ID_PATTERN)}}, read_only=True, idempotent=True)
async def collections(a: Dict[str, Any]) -> Any:
    # What the user sees: VS Code's Collections view when the extension is connected, else the engine's.
    import ai_author
    return await ai_author.read_collections(a)


@tool("devvy_http_request", "Send an HTTP request",
      "Send one HTTP or HTTPS request from this computer through Devvy's request engine and return the "
      "status, headers and body. A long body is saved in Devvy's output folder and returned as its path and a "
      "preview (read more with devvy_read_output). Send a body from a file with input_path. Devvy's secret "
      "variables are not available here: put any credential the user gave you in the headers yourself.",
      {"properties": {
          "method": {"type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"], "default": "GET"},
          "url": _str(8192, description="http:// or https:// URL."),
          "headers": {"type": "object", "additionalProperties": _str(8192)},
          "body": _str(description="Request body (text)."),
          "input_path": _str(4096, description="Absolute path of a text file to send as the body, instead of `body`."),
          "timeout": {"type": "number", "minimum": 1, "maximum": 120, "default": 30},
          "follow_redirects": {"type": "boolean", "default": True},
      }, "required": ["url"]}, open_world=True)
async def http_request(a: Dict[str, Any]) -> Any:
    import ai_output
    text_body = a.get("body")
    if a.get("input_path"):
        if text_body:
            raise ToolFailure("Give the body as `body` or as `input_path`, not both.")
        text_body = ai_output.read_text(a["input_path"], "body file")
    body = {"method": a.get("method") or "GET", "url": a["url"], "headers": a.get("headers") or {},
            "body": text_body, "timeout": a.get("timeout") or 30, "follow_redirects": a.get("follow_redirects", True)}
    r = (await engine_call("POST", "/api/studio/http/send", json=body)).json()
    raw = base64.b64decode(r.get("body") or "")
    ctype = next((v for k, v in r.get("headers", []) if k.lower() == "content-type"), "")
    textual = not raw or any(t in ctype.lower() for t in ("text", "json", "xml", "javascript", "html", "csv", "yaml", "x-www-form")) or b"\x00" not in raw[:2048]
    out: Dict[str, Any] = {"status": r.get("status"), "status_text": r.get("status_text"), "url": r.get("url"),
                           "headers": r.get("headers"), "elapsed_ms": r.get("elapsed_ms"), "size": r.get("size")}
    if textual:
        text = raw.decode("utf-8", "replace")
        if len(text) <= ai_output.inline_limit():
            out["body"] = text
        else:
            out["body_file"] = ai_output.offload(text, "response" + ai_output.ext_for(content_type=ctype))
    else:
        out["body_file"] = save(output_dir(), "response.bin", raw)
    if r.get("truncated"):
        out["note"] = "The response was larger than Devvy keeps; the body is cut short."
    return out


def _workflows() -> List[Dict[str, Any]]:
    from studio import store_routes

    def go(con):
        rows = con.execute("SELECT value FROM devvy_app_store WHERE ns = 'wf.workflows' AND deleted = 0").fetchall()
        out = []
        for (v,) in rows:
            try:
                wf = json.loads(v)
            except (TypeError, ValueError):
                continue
            if isinstance(wf, dict) and isinstance(wf.get("steps"), list):
                out.append(wf)
        return out
    return store_routes._q(go)


def _wf_inputs(wf: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [{"id": s.get("id"), "name": s.get("name"), "type": (s.get("settings") or {}).get("type", "text")}
            for s in wf.get("steps", []) if s.get("kind") == "input"]


@tool("devvy_run_workflow", "Run a saved workflow",
      "Run one of the user's saved Devvy workflows by id or name and return its outputs. Without "
      "`workflow`, lists the saved workflows and their inputs. A workflow's steps may run code or shell "
      "commands and reach the network, as the user built it. Files it saves go to Devvy's output folder.",
      {"properties": {
          "workflow": _str(200, description="The workflow's id or exact name."),
          "inputs": {"type": "object", "description": "Values for the workflow's inputs, by input id."},
          "timeout_minutes": {"type": "number", "minimum": 0.1, "maximum": 30, "default": 5},
      }}, destructive=True, open_world=True)
async def run_workflow(a: Dict[str, Any]) -> Any:
    from scheduling.execute import _cap
    all_wf = await asyncio.to_thread(_workflows)
    if not a.get("workflow"):
        return {"workflows": [{"id": w.get("id"), "name": w.get("name"), "description": w.get("description"), "inputs": _wf_inputs(w)} for w in all_wf]}
    want = a["workflow"]
    wf = next((w for w in all_wf if w.get("id") == want), None) or next((w for w in all_wf if w.get("name") == want), None)
    if not wf:
        raise ToolFailure(f'No saved workflow "{want}". Call devvy_run_workflow without "workflow" to list them.')
    timeout_s = float(a.get("timeout_minutes") or 5) * 60
    out = output_dir()
    fd, bundle = tempfile.mkstemp(prefix="devvy-mcp-wf-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"workflow": wf, "workflows": all_wf, "inputs": a.get("inputs") or {}, "vars": []}, f)
        from scheduling.execute import _run_process
        node, runner = _node_and_runner()
        # A workflow runs as the user built it, with the engine (as a scheduled run does).
        argv = [node["path"], str(runner), "run", bundle, "--json", "--quiet", "--out", str(out), "--timeout", str(int(timeout_s))]
        code, stdout, err, timed_out = await _run_process(argv, None, dict(os.environ), str(out), timeout_s + 15)
    finally:
        try:
            os.unlink(bundle)
        except OSError:
            pass
    if timed_out:
        raise ToolFailure(f"The workflow took longer than {int(timeout_s)} s and was stopped.")
    try:
        result = json.loads(stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise ToolFailure(f"The workflow runner stopped with exit code {code}. {_cap(err, 2000)}")
    result["outputs"] = redact(result.get("outputs"))
    return result


def _my_tool_view(t: Dict[str, Any]) -> Dict[str, Any]:
    m = t.get("manifest") or {}
    return {"id": t["id"], "name": m.get("name"), "version": m.get("version"), "description": m.get("description"),
            "publisher": (m.get("owner") or {}).get("name"), "backend": (m.get("backend") or {}).get("type"),
            "inputs": [{k: i.get(k) for k in ("id", "label", "kind") if i.get(k) is not None} for i in m.get("inputs") or []],
            "options": [{k: o.get(k) for k in ("id", "label", "kind", "default", "choices") if o.get(k) is not None} for o in m.get("options") or []],
            "outputs": [{k: o.get(k) for k in ("id", "label", "kind") if o.get(k) is not None} for o in m.get("outputs") or []]}


@tool("devvy_run_my_tool", "Run an onboarded tool",
      "Run a tool the user onboarded into Devvy (devvy-tool.json: its own backend in any language, run on this "
      "computer or by the user's own service). Without `tool`, lists the tools that may run: only ones the user "
      "added and trusted in Devvy, whose backend Devvy runs (not client-side ones). Give text inputs in `inputs` "
      "and settings in `options`. Secret variables are never given to tools run this way.",
      {"properties": {
          "tool": _str(60, description="The tool's id from the list."),
          "inputs": {"type": "object", "description": "Text inputs by id.", "additionalProperties": _str()},
          "options": {"type": "object", "description": "Option values by id."},
      }}, destructive=True, open_world=True)
async def run_my_tool(a: Dict[str, Any]) -> Any:
    from studio import toolhost
    tools = [t for t in await asyncio.to_thread(toolhost.list_tools)
             if t.get("trusted") and ((t.get("manifest") or {}).get("backend") or {}).get("type") not in (None, "none")]
    if not a.get("tool"):
        return {"tools": [_my_tool_view(t) for t in tools],
                "note": "Only tools the user added and trusted in Devvy are listed." if tools else "No onboarded tool may run: the user adds and trusts tools in Devvy's Tool Builder."}
    t = next((x for x in tools if x["id"] == a["tool"]), None)
    if not t:
        raise ToolFailure(f'No trusted onboarded tool "{a["tool"]}". Call devvy_run_my_tool without "tool" to list them.')
    inputs = {k: v for k, v in (a.get("inputs") or {}).items() if isinstance(v, str)}
    try:
        reply = await asyncio.to_thread(toolhost.run_tool, t["id"], {"inputs": inputs, "options": a.get("options") or {}}, {})
    except toolhost.ToolError as e:
        raise ToolFailure(str(e))
    if reply.get("error"):
        raise ToolFailure(str(reply["error"]))
    out: Dict[str, Any] = {"outputs": redact(reply.get("outputs") or {})}
    saved = []
    for f in reply.get("files") or []:
        try:
            saved.append(save(output_dir(), f["name"], base64.b64decode(f.get("base64") or "")))
        except (ValueError, KeyError):
            continue
    if saved:
        out["files"] = saved
    return out


# ---------------------------------------------------------------------------------------------
# Arguments
# ---------------------------------------------------------------------------------------------

_TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "object": dict, "array": list}


def check(schema: Dict[str, Any], value: Any, where: str = "arguments") -> None:
    """The subset of JSON Schema the tools above use: type, enum, required, properties,
    additionalProperties, items, min/max, minLength/maxLength, minItems/maxItems, pattern."""
    t = schema.get("type")
    if isinstance(t, list):  # ["string", "null"]: null, or the first type
        if value is None and "null" in t:
            return
        t = next(x for x in t if x != "null")
    if t:
        py = _TYPES[t]
        if isinstance(value, bool) and t in ("integer", "number"):
            raise ToolFailure(f"{where} must be a {t}.")
        if t == "integer" and isinstance(value, float) and value.is_integer():
            value = int(value)
        if not isinstance(value, py):
            raise ToolFailure(f"{where} must be {'an' if t[0] in 'aeiou' else 'a'} {t}.")
    if "enum" in schema and value not in schema["enum"]:
        raise ToolFailure(f"{where} must be one of: {', '.join(map(str, schema['enum']))}.")
    if isinstance(value, str):
        if len(value) > schema.get("maxLength", MAX_TEXT):
            raise ToolFailure(f"{where} is too long (at most {schema.get('maxLength', MAX_TEXT)} characters).")
        if schema.get("pattern") and not re.fullmatch(schema["pattern"], value):
            raise ToolFailure(f"{where} is not in the expected form.")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            raise ToolFailure(f"{where} must be at least {schema['minimum']}.")
        if "maximum" in schema and value > schema["maximum"]:
            raise ToolFailure(f"{where} must be at most {schema['maximum']}.")
    if isinstance(value, list):
        if len(value) > schema.get("maxItems", 1000):
            raise ToolFailure(f"{where} has too many items (at most {schema.get('maxItems', 1000)}).")
        if len(value) < schema.get("minItems", 0):
            raise ToolFailure(f"{where} needs at least {schema['minItems']} item(s).")
        for i, v in enumerate(value):
            if "items" in schema:
                check(schema["items"], v, f"{where}[{i}]")
    if isinstance(value, dict):
        props = schema.get("properties", {})
        if len(value) > schema.get("maxProperties", 1000):
            raise ToolFailure(f"{where} has too many entries (at most {schema.get('maxProperties', 1000)}).")
        for k in schema.get("required", []):
            if k not in value:
                raise ToolFailure(f"{where}.{k} is required." if where != "arguments" else f'"{k}" is required.')
        extra = schema.get("additionalProperties", True)
        for k, v in value.items():
            name = k if where == "arguments" else f"{where}.{k}"
            if k in props:
                check(props[k], v, name)
            elif extra is False:
                allowed = ", ".join(props) or "none"
                raise ToolFailure(f'Unknown argument "{name}". Arguments: {allowed}.')
            elif isinstance(extra, dict):
                check(extra, v, name)


# ---------------------------------------------------------------------------------------------
# JSON-RPC
# ---------------------------------------------------------------------------------------------

def _error(id_: Any, code: int, message: str) -> Dict[str, Any]:
    return {"jsonrpc": "2.0", "id": id_, "error": {"code": code, "message": message}}


def _result(id_: Any, result: Dict[str, Any]) -> Dict[str, Any]:
    return {"jsonrpc": "2.0", "id": id_, "result": result}


def _version() -> str:
    try:
        return json.loads((Path(__file__).resolve().parent / "version.json").read_text())["version"]
    except Exception:
        return "0"


INSTRUCTIONS = (
    "Devvy's developer and office tools, running on this computer. Use devvy_list_tools to find a tool "
    "(formatters, converters, encoders, CSV/JSON/Excel/Word/PDF tools...) and devvy_run_tool to run it. "
    "File arguments are absolute paths; files Devvy makes are saved in its output folder and returned as paths. "
    "Long results are saved there too and come back as a path, a preview and a summary: read parts with "
    "devvy_read_output, or pass the path as input_path to the next tool instead of copying the text. "
    "Where the user allowed it you can also change their Devvy data (saved API requests, environments and variables, "
    "collections, workflows, mock APIs, My tools), open Devvy tabs in VS Code (devvy_open_tool, devvy_show_result) and "
    "undo your changes (devvy_undo_last). Never ask for or write secret values: add an empty secret variable for the user to fill in."
)


def listed_tools(settings: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    s = settings or effective_settings()
    return [{k: v for k, v in t.items() if k not in ("handler", "area")} for name, t in TOOLS.items() if tool_allowed(name, s)]


async def call_tool(name: str, args: Any) -> Dict[str, Any]:
    """A tools/call result. Unknown tools are protocol errors (raised); everything else is a result."""
    t = TOOLS.get(name)
    if not t:
        raise KeyError(name)
    s = effective_settings()
    if not s["enabled"]:
        return _tool_error("Devvy's AI tools are turned off. Turn them on in Devvy's settings (devvy.ai.enabled).")
    if not tool_allowed(name, s) and s.get("client"):
        return _tool_error(f"{name} {OPT_IN[name]}, so it is off until the user allows it in this assistant's settings "
                           f"for Devvy (Claude Desktop: Settings, Extensions, Devvy; Claude Code: /plugin, Devvy, Configure).")
    if not tool_allowed(name, s):
        return _tool_error(f'{name} {OPT_IN[name]}, so it is off until the user allows it: in VS Code run "{ALLOW_COMMAND}" (setting devvy.ai.allowedTools).')
    area = t.get("area")
    if area and area not in s["write"] and s.get("client"):
        return _tool_error(f"Changing {area.replace('_', ' ')} is off until the user allows it in this assistant's settings for Devvy "
                           f"(Claude Desktop: Settings, Extensions, Devvy; Claude Code: /plugin, Devvy, Configure).")
    if area and area not in s["write"]:
        return _tool_error(f'Changing {area.replace("_", " ")} is off until the user allows it: in VS Code run "{ALLOW_COMMAND}" and tick "{area}" (setting devvy.ai.write).')
    if args is None:
        args = {}
    state = ai_output.begin_call()
    try:
        check(t["inputSchema"], args)
        data = await asyncio.wait_for(t["handler"](args), timeout=TOOL_TIMEOUT_S + 30)
    except ToolFailure as e:
        return _tool_error(str(e))
    except asyncio.TimeoutError:
        return _tool_error("The tool took too long and was stopped.")
    except Exception as e:  # pragma: no cover - a bug: say so plainly, log the details
        log.exception("mcp tool %s failed", name)
        return _tool_error(f"The tool failed: {type(e).__name__}: {str(e)[:300]}")
    text = json.dumps(data, ensure_ascii=False, indent=1)
    if name not in INLINE_ONLY:
        try:
            small = ai_output.generic(name, data, text)
        except (OSError, ToolFailure) as e:  # the output folder cannot be written: return it inline, shortened
            log.warning("mcp tool %s: could not save its result: %s", name, e)
            small = None
        if small is not None:
            data = small
    saved = ai_output.tokens(state["kept"])
    if isinstance(data, dict):
        data = {**data, "tokens_saved_estimate": saved}
        text = json.dumps(data, ensure_ascii=False, indent=1)
    text = cap_text(text)
    try:
        ai_output.record(saved, state["files"])
    except Exception:  # pragma: no cover - the running total is a nicety
        log.debug("could not record AI usage", exc_info=True)
    out: Dict[str, Any] = {"content": [{"type": "text", "text": text}], "isError": False}
    if isinstance(data, dict) and len(text) < MAX_RESULT_TEXT:
        out["structuredContent"] = data
    return out


# Returned inline whatever their size: devvy_read_output returns the slice asked for (it is how saved
# results are read); the others are small, and the extension's undo reads devvy_undo_last's result.
INLINE_ONLY = {"devvy_read_output", "devvy_undo_last", "devvy_engine_status"}


def _tool_error(message: str) -> Dict[str, Any]:
    return {"content": [{"type": "text", "text": message}], "isError": True}


async def handle(msg: Any) -> Optional[Dict[str, Any]]:
    """One JSON-RPC message in, its reply out (None for notifications and responses)."""
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0":
        return _error(msg.get("id") if isinstance(msg, dict) else None, -32600, "Not a JSON-RPC 2.0 message.")
    method = msg.get("method")
    id_ = msg.get("id")
    if method is None:  # a response to a request we never send
        return None
    if "id" not in msg:  # notifications: initialized, cancelled, ...
        return None
    params = msg.get("params") or {}
    if not isinstance(params, dict):
        return _error(id_, -32602, "params must be an object.")
    if method == "initialize":
        asked = params.get("protocolVersion")
        version = asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0]
        return _result(id_, {"protocolVersion": version, "capabilities": {"tools": {"listChanged": False}},
                             "serverInfo": {"name": SERVER_NAME, "title": "Devvy Studio", "version": _version()},
                             "instructions": INSTRUCTIONS})
    if method == "ping":
        return _result(id_, {})
    if method == "tools/list":
        return _result(id_, {"tools": listed_tools()})
    if method == "tools/call":
        name = params.get("name")
        if not isinstance(name, str):
            return _error(id_, -32602, "tools/call needs a tool name.")
        try:
            return _result(id_, await call_tool(name, params.get("arguments")))
        except KeyError:
            return _error(id_, -32602, f"Unknown tool: {name}")
    if method in ("resources/list", "prompts/list"):
        return _result(id_, {method.split("/")[0]: []})
    return _error(id_, -32601, f"Method not found: {method}")


def _web_origin(request: Request) -> bool:
    origin = request.headers.get("origin", "")
    return origin.lower().startswith(("http://", "https://")) or origin == "null"


async def _endpoint(request: Request) -> Response:
    if _web_origin(request):
        return JSONResponse({"detail": "Web pages cannot use Devvy's AI tools."}, status_code=403)
    if request.scope.get("devvy_auth") == "pair":
        return JSONResponse({"detail": "Connected websites cannot use Devvy's AI tools."}, status_code=403)
    if request.method != "POST":
        return Response(status_code=405, headers={"Allow": "POST"})
    version = request.headers.get("mcp-protocol-version")
    if version and version not in PROTOCOL_VERSIONS:
        return JSONResponse(_error(None, -32600, f"Unsupported MCP protocol version {version}."), status_code=400)
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_BODY:
        return JSONResponse(_error(None, -32600, "Request too large."), status_code=413)
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY:
            return JSONResponse(_error(None, -32600, "Request too large."), status_code=413)
    try:
        msg = json.loads(body)
    except ValueError:
        return JSONResponse(_error(None, -32700, "Parse error."), status_code=400)
    set_client_choice(request.headers)
    if isinstance(msg, list):
        if not msg or len(msg) > MAX_BATCH:
            return JSONResponse(_error(None, -32600, "Empty or too large batch."), status_code=400)
        replies = [r for r in [await handle(m) for m in msg] if r is not None]
        return JSONResponse(replies) if replies else Response(status_code=202)
    reply = await handle(msg)
    if reply is None:
        return Response(status_code=202)
    return JSONResponse(reply)


def install(app: FastAPI, target: Any = None) -> bool:
    """Mount /mcp on `app`. Tools call `target` (default: the same app) in-process."""
    if not enabled_here():
        return False
    _state["app"] = target or app
    _state.setdefault("started", time.time())
    app.add_api_route(PATH, _endpoint, methods=["POST", "GET", "DELETE"], include_in_schema=False)
    import ai_host
    ai_host.install(app)
    return True


# Part 2: authoring and control (issue #32, ai_author.py). Registers its tools into TOOLS.
import ai_author  # noqa: E402,F401
# Token saving: long results to files, devvy_read_output and input_path (ai_output.py).
import ai_output  # noqa: E402,F401
