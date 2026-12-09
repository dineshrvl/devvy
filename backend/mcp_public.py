"""
The hosted Devvy connector for Claude: a remote MCP server at https://mcp.thedevvy.com/mcp, phase 1
(no sign-in). Design and reasons: docs/design/claude-connector.md.

    POST   /mcp     JSON-RPC (Streamable HTTP, JSON replies, stateless)
    GET    /mcp     405: no server-to-client stream
    DELETE /mcp     405: there is no session to end
    GET    /health  for the container's health check (Caddy does not pass it on)

Run as its own process, never inside the engine or the public file-tool server:

    uvicorn mcp_public:app --port 8002 --no-access-log

What it offers: devvy_list_tools and devvy_run_tool, limited to the catalogue modes whose every input
is text and that need no engine (the list is derived from the catalogue's input kinds, so a mode
that takes a file is never offered), and devvy_status. All read-only. It reuses mcp_server's
catalogue code, argument checking and protocol helpers, and the local devvy_list_tools schema, but
registers none of the local tools and mounts nothing of the local server (mcp_server.install refuses
public mode, and that stays true).

The rule from public_guard.py holds: no one's data is kept, nothing reaches other machines, nothing
runs the caller's code.
- Each call runs the Node runner (studio/src/runner) under Node's permission model: it may read only
  its own file and the request, write nothing, start no process or worker; its network guard
  refuses every fetch and socket (no engine address is given), and the container has no route out
  (deploy/staging/compose.yml). 30 s per call, at most 1 MB of input, at most 150,000 characters of
  output (Claude's limit for claude.ai and Desktop), with a line saying it was cut.
- Rate limits are keyed on Mcp-Session-Id (issued at initialize; every Claude user arrives from
  Anthropic's addresses, so per-address limits would put them all in one bucket), plus a global cap
  on runner processes with a short queue and a daily ceiling on the runners' CPU time. initialize,
  tools/list and ping are never limited. Over a limit, the call answers a tool error (isError), which
  Claude can pass on, not an HTTP error.
- Logs carry the tool name, duration, byte counts and outcome only: never arguments or results
  (uvicorn's access log is off too, and Caddy keeps no access log for this host).
"""
from __future__ import annotations

import asyncio
import collections
import copy
import json
import logging
import os
import re
import resource
import shutil
import tempfile
import time
from typing import Any, Dict, List, Optional, Tuple

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

import mcp_server as M
from mcp_server import ToolFailure

log = logging.getLogger("devvy.mcp_public")

PATH = "/mcp"
MAX_BODY = 3_000_000            # one HTTP request: the inputs, escaped in JSON, and the JSON-RPC around them
MAX_INPUT = 1_000_000           # the text inputs and options of one call, UTF-8 bytes
MAX_OUTPUT = 150_000            # characters handed back to Claude
TIMEOUT_S = 30.0
MAX_BATCH = 10
MAX_TRACKED = 50_000            # sessions the limiter remembers (oldest forgotten first)


def _env_int(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, "") or default))
    except ValueError:
        return default


class Limits:
    """Read from the environment when the app starts (DEVVY_MCP_*; deploy/staging/compose.yml)."""

    def __init__(self) -> None:
        self.per_minute = _env_int("DEVVY_MCP_PER_MINUTE", 60)
        self.per_day = _env_int("DEVVY_MCP_PER_DAY", 1000)
        self.concurrency = _env_int("DEVVY_MCP_CONCURRENCY", 4)
        self.queue = _env_int("DEVVY_MCP_QUEUE", 32)
        self.queue_wait_s = float(_env_int("DEVVY_MCP_QUEUE_WAIT_S", 10))
        self.daily_cpu_s = float(_env_int("DEVVY_MCP_DAILY_CPU_S", 4 * 3600))


BUSY = "Devvy's hosted tools are busy right now; try again in a minute."


class Limiter:
    """In memory, for one process (docs/design/claude-connector.md §3: a second server needs a shared store)."""

    def __init__(self, limits: Limits) -> None:
        self.limits = limits
        self.sessions: "collections.OrderedDict[str, Dict[str, Any]]" = collections.OrderedDict()
        self.running = 0
        self.waiting = 0
        self._sem = asyncio.Semaphore(limits.concurrency)
        self._cpu_day = ""
        self._cpu_base = 0.0

    @staticmethod
    def _children_cpu() -> float:
        r = resource.getrusage(resource.RUSAGE_CHILDREN)
        return r.ru_utime + r.ru_stime

    def cpu_used_today(self) -> float:
        day = time.strftime("%Y-%m-%d", time.gmtime())
        if day != self._cpu_day:
            self._cpu_day, self._cpu_base = day, self._children_cpu()
        return self._children_cpu() - self._cpu_base

    def check_session(self, key: str, now: Optional[float] = None) -> Optional[str]:
        """None when this call may go ahead (and counts it), else the message for Claude."""
        now = time.time() if now is None else now
        day = time.strftime("%Y-%m-%d", time.gmtime(now))
        s = self.sessions.get(key)
        if s is None:
            s = self.sessions[key] = {"minute": collections.deque(), "day": day, "count": 0}
            while len(self.sessions) > MAX_TRACKED:
                self.sessions.popitem(last=False)
        else:
            self.sessions.move_to_end(key)
        if s["day"] != day:
            s["day"], s["count"] = day, 0
        q = s["minute"]
        while q and q[0] <= now - 60:
            q.popleft()
        if s["count"] >= self.limits.per_day:
            return (f"This conversation has used Devvy's hosted tools {self.limits.per_day} times today, the daily limit. "
                    "It resets at midnight UTC. Devvy on the user's own computer has no such limit.")
        if len(q) >= self.limits.per_minute:
            return f"This conversation has used Devvy's hosted tools {self.limits.per_minute} times in the last minute; try again in a minute."
        q.append(now)
        s["count"] += 1
        return None

    async def slot(self) -> bool:
        """Wait for one of the runner slots (False: the queue is full or the wait was too long)."""
        if self.cpu_used_today() >= self.limits.daily_cpu_s:
            return False
        if self._sem.locked() and self.waiting >= self.limits.queue:
            return False
        self.waiting += 1
        try:
            await asyncio.wait_for(self._sem.acquire(), timeout=self.limits.queue_wait_s)
        except asyncio.TimeoutError:
            return False
        finally:
            self.waiting -= 1
        self.running += 1
        return True

    def release(self) -> None:
        self.running -= 1
        self._sem.release()


# ---------------------------------------------------------------------------------------------
# The Node runner, locked down
# ---------------------------------------------------------------------------------------------

def _node_major(node: Dict[str, Any]) -> int:
    m = re.match(r"v?(\d+)\.", node.get("version") or "")
    return int(m.group(1)) if m else 0


def runner_argv(node: Dict[str, Any], runner: Any, readable: List[str], args: List[str]) -> List[str]:
    """node with the permission model: read only `readable`, write nothing, no child processes,
    workers, native add-ons or WASI. Refuses a Node.js without the permission model."""
    major = _node_major(node)
    if major >= 22:
        flag = "--permission"
    elif major >= 20:
        flag = "--experimental-permission"
    else:
        raise ToolFailure("Devvy's hosted tools are not available right now.")
    return [node["path"], flag, *[f"--allow-fs-read={p}" for p in readable], str(runner), *args]


def runner_env() -> Dict[str, str]:
    """Nothing of this process's environment: no engine address (so the runner's network guard refuses
    everything), no credentials."""
    return {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8", "NODE_ENV": "production",
            "HOME": tempfile.gettempdir(), "TMPDIR": tempfile.gettempdir()}


async def _run(argv: List[str], timeout_s: float) -> Tuple[Optional[int], str, str]:
    from scheduling.execute import _run_process
    code, out, err, timed_out = await _run_process(argv, None, runner_env(), tempfile.gettempdir(), timeout_s)
    if timed_out:
        raise ToolFailure(f"The tool took longer than {int(timeout_s)} s and was stopped.")
    return code, out, err


_catalog: Dict[str, Any] = {}


def text_only(mode: Dict[str, Any]) -> bool:
    """A mode the hosted connector may run: every input is text, and it needs no engine."""
    inputs = mode.get("inputs") or []
    return bool(inputs) and all(i.get("kind") == "text" for i in inputs) and not mode.get("engine")


async def catalog() -> List[Dict[str, Any]]:
    """The text-only modes, read once from the runner."""
    if "items" not in _catalog:
        node, runner = M._node_and_runner()
        code, out, err = await _run(runner_argv(node, runner, [str(runner)], ["tools"]), 60)
        try:
            items = json.loads(out.strip().splitlines()[-1])
        except (ValueError, IndexError):
            log.error("could not list the catalogue (exit %s)", code)
            raise ToolFailure("Devvy's hosted tools are not available right now.")
        _catalog["items"] = [m for m in items if text_only(m)]
        _catalog["ids"] = {m["id"] for m in _catalog["items"]}
    return _catalog["items"]


def cut(text: str, total: Optional[int] = None, reserve: int = 0) -> str:
    """At most MAX_OUTPUT - reserve characters, the last line saying it was cut when it was (`total`: the
    whole result's length, when the runner already cut it)."""
    total = max(total or 0, len(text))
    budget = MAX_OUTPUT - reserve
    if total <= budget:
        return text
    line = (f"\n\n[Cut: the result is {total:,} characters and Devvy's hosted tools return at most "
            f"{MAX_OUTPUT:,}. Devvy on the user's computer returns the whole result.]")
    return text[:max(0, budget - len(line))] + line


# ---------------------------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------------------------

def _annotations(title: str) -> Dict[str, Any]:
    return {"title": title, "readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False}


def _run_schema() -> Dict[str, Any]:
    """The local devvy_run_tool's schema without file inputs or paths, and with this server's input cap."""
    s = copy.deepcopy(M.TOOLS["devvy_run_tool"]["inputSchema"])
    for k in ("files", "input_path", "input_paths"):
        s["properties"].pop(k, None)
    s["properties"]["inputs"]["additionalProperties"]["maxLength"] = MAX_INPUT
    s["properties"]["inputs"]["maxProperties"] = 20
    s["properties"]["options"]["maxProperties"] = 50
    return s


TOOLS: Dict[str, Dict[str, Any]] = {
    "devvy_list_tools": {
        "title": "Find Devvy tools",
        "description": (
            "Search Devvy's catalogue of text tools: formatters, converters, validators, encoders and decoders, "
            "hashes, generators and more for JSON, CSV, YAML, XML, SQL, HTML, Markdown, URLs, Base64, JWT, "
            "timestamps and other text. Returns each match's id, what it does, its text inputs and its options "
            "with their allowed values. Then call devvy_run_tool with the id. Search with a few plain words such "
            "as \"json to csv\", \"format sql\" or \"jwt decode\"."),
        "inputSchema": copy.deepcopy(M.TOOLS["devvy_list_tools"]["inputSchema"]),
    },
    "devvy_run_tool": {
        "title": "Run a Devvy tool",
        "description": (
            "Run one Devvy text tool by its id (from devvy_list_tools). Give text inputs in `inputs` "
            "({input id: text}) and settings in `options` ({option id: value}); unnamed options keep their "
            "defaults. Returns the result as text. Runs on Devvy's server with no network access and keeps "
            "nothing; inputs up to 1 MB, results up to 150,000 characters."),
        "inputSchema": _run_schema(),
    },
    "devvy_status": {
        "title": "Devvy connector status",
        "description": "The version of Devvy's hosted connector, how many tools it offers and its limits.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {}},
    },
}
for _name, _t in TOOLS.items():
    _t["name"] = _name
    _t["annotations"] = _annotations(_t["title"])


async def list_tools(a: Dict[str, Any]) -> Dict[str, Any]:
    items = await catalog()
    found = M.search_catalog(items, a.get("query", ""), a.get("category", ""), int(a.get("limit") or 20))
    if not found:
        return {"tools": [], "note": "Nothing matched. Try fewer or other words, or no query with a category.",
                "categories": M.CATEGORIES}
    return {"tools": [{k: v for k, v in m.items() if k not in ("keywords", "tool", "engine")} for m in found],
            "total_matches": len(found)}


async def run_tool(a: Dict[str, Any], limiter: Limiter) -> Tuple[str, Dict[str, Any]]:
    await catalog()
    if a["tool"] not in _catalog["ids"]:
        raise ToolFailure(f'No text tool "{a["tool"]}" here. Search with devvy_list_tools. Tools that take files '
                          "run in Devvy on the user's computer.")
    req = {"tool": a["tool"], "inputs": a.get("inputs") or {}, "options": a.get("options") or {}}
    size = len(json.dumps(req["inputs"], ensure_ascii=False).encode()) + len(json.dumps(req["options"]).encode())
    if size > MAX_INPUT:
        raise ToolFailure(f"The inputs are {size:,} bytes; Devvy's hosted tools take at most {MAX_INPUT:,}. "
                          "Devvy on the user's computer takes larger inputs.")
    if not await limiter.slot():
        raise ToolFailure(BUSY)
    folder = tempfile.mkdtemp(prefix="devvy-mcp-")
    try:
        path = os.path.join(folder, "request.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(req, f)
        node, runner = M._node_and_runner()
        argv = runner_argv(node, runner, [str(runner), path],
                           ["tool", path, "--no-files", "--max-text", str(MAX_OUTPUT + 1), "--timeout", str(int(TIMEOUT_S) - 2)])
        code, stdout, _ = await _run(argv, TIMEOUT_S)
    finally:
        limiter.release()
        shutil.rmtree(folder, ignore_errors=True)
    try:
        reply = json.loads(stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise ToolFailure("The tool stopped without a result.")
    if not reply.get("ok"):
        raise ToolFailure(str(reply.get("error") or "The tool failed.")[:2000])
    parts = reply.get("text") or []
    if len(parts) == 1 and not parts[0].get("title"):
        text = parts[0].get("value", "")
    else:
        text = "\n\n".join(f"## {p['title']}\n{p.get('value', '')}" if p.get("title") else p.get("value", "") for p in parts)
    total = len(text) + sum(int(p.get("chars") or 0) - len(p.get("value", "")) for p in parts if p.get("truncated"))
    skipped = reply.get("skipped") or []
    note = ""
    if skipped:
        names = ", ".join(f"{s['filename']} ({s['bytes']:,} bytes)" for s in skipped)
        note = (f"[This tool made a file ({names}), which the hosted connector cannot return. "
                "Devvy on the user's computer saves it.]")
    text = cut(text, total, reserve=len(note) + 2)
    text = note + ("\n\n" + text if text and note else text)
    meta = {"tool": reply.get("mode") or a["tool"], "ms": reply.get("ms"),
            "parts": [{k: p[k] for k in ("title", "language") if p.get(k)} for p in parts],
            **({"files_not_returned": [s["filename"] for s in skipped]} if skipped else {}),
            "cut": total > MAX_OUTPUT - len(note)}
    return text, meta


async def status(a: Dict[str, Any], limiter: Limiter) -> Dict[str, Any]:
    try:
        count: Optional[int] = len(await catalog())
    except ToolFailure:
        count = None
    lim = limiter.limits
    return {"server": "Devvy hosted connector", "version": M._version(), "tools_available": count,
            "limits": {"calls_per_minute": lim.per_minute, "calls_per_day": lim.per_day, "timeout_s": int(TIMEOUT_S),
                       "max_input_bytes": MAX_INPUT, "max_output_chars": MAX_OUTPUT},
            "privacy": "Arguments and results are not stored or logged.", "documentation": "https://thedevvy.com/ai/"}


# ---------------------------------------------------------------------------------------------
# JSON-RPC
# ---------------------------------------------------------------------------------------------

INSTRUCTIONS = (
    "Devvy's text tools (formatters, converters, validators, encoders, hashes and more), run on Devvy's server "
    "with no network access; nothing is stored. Use devvy_list_tools to find a tool and devvy_run_tool to run it. "
    "Tools that take files are not offered here; they run in Devvy on the user's computer."
)


def listed() -> List[Dict[str, Any]]:
    return [{k: t[k] for k in ("name", "title", "description", "inputSchema", "annotations")} for t in TOOLS.values()]


def _tool_error(message: str) -> Dict[str, Any]:
    return {"content": [{"type": "text", "text": message}], "isError": True}


async def call_tool(name: str, args: Any, key: str, limiter: Limiter) -> Dict[str, Any]:
    t = TOOLS.get(name)
    if not t:
        raise KeyError(name)
    started = time.monotonic()
    outcome, out_chars = "ok", 0
    try:
        if args is None:
            args = {}
        M.check(t["inputSchema"], args)
        if name == "devvy_status":
            data = await status(args, limiter)
            text = json.dumps(data, indent=1)
            result = {"content": [{"type": "text", "text": text}], "structuredContent": data, "isError": False}
        else:
            refused = limiter.check_session(key)
            if refused:
                outcome = "limited"
                return _tool_error(refused)
            if name == "devvy_list_tools":
                data = await list_tools(args)
                text = cut(json.dumps(data, ensure_ascii=False, indent=1))
                result = {"content": [{"type": "text", "text": text}], "isError": False}
                if len(text) <= MAX_OUTPUT:
                    result["structuredContent"] = data
            else:
                text, meta = await run_tool(args, limiter)
                result = {"content": [{"type": "text", "text": text}], "structuredContent": meta, "isError": False}
        out_chars = len(text)
        return result
    except ToolFailure as e:
        outcome = "busy" if str(e) == BUSY else "refused"
        return _tool_error(str(e))
    except Exception as e:  # a bug: no details reach the log (they could hold the arguments)
        outcome = f"error {type(e).__name__}"
        return _tool_error("The tool failed. Try again, or use Devvy on the user's computer.")
    finally:
        # Never the arguments or the result: the tool's name, how long, how big, and how it went.
        log.info("call tool=%s ms=%d in_bytes=%d out_chars=%d outcome=%s", name, (time.monotonic() - started) * 1000,
                 len(json.dumps(args, ensure_ascii=False).encode()) if args is not None else 0, out_chars, outcome)


async def handle(msg: Any, key: str, limiter: Limiter) -> Optional[Dict[str, Any]]:
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0":
        return M._error(msg.get("id") if isinstance(msg, dict) else None, -32600, "Not a JSON-RPC 2.0 message.")
    method = msg.get("method")
    id_ = msg.get("id")
    if method is None or "id" not in msg:  # responses and notifications
        return None
    params = msg.get("params") or {}
    if not isinstance(params, dict):
        return M._error(id_, -32602, "params must be an object.")
    if method == "initialize":
        asked = params.get("protocolVersion")
        return M._result(id_, {"protocolVersion": asked if asked in M.PROTOCOL_VERSIONS else M.PROTOCOL_VERSIONS[0],
                               "capabilities": {"tools": {"listChanged": False}},
                               "serverInfo": {"name": "devvy", "title": "Devvy", "version": M._version()},
                               "instructions": INSTRUCTIONS})
    if method == "ping":
        return M._result(id_, {})
    if method == "tools/list":
        return M._result(id_, {"tools": listed()})
    if method == "tools/call":
        name = params.get("name")
        if not isinstance(name, str):
            return M._error(id_, -32602, "tools/call needs a tool name.")
        try:
            return M._result(id_, await call_tool(name, params.get("arguments"), key, limiter))
        except KeyError:
            return M._error(id_, -32602, f"Unknown tool: {name}")
    if method in ("resources/list", "prompts/list"):
        return M._result(id_, {method.split("/")[0]: []})
    return M._error(id_, -32601, f"Method not found: {method}")


SESSION_HEADER = "mcp-session-id"
SESSION_ID = re.compile(r"^[\x21-\x7e]{1,128}$")


def rate_key(request: Request) -> str:
    """The session id Claude sends back (issued at initialize); without one, the caller's address."""
    sid = request.headers.get(SESSION_HEADER, "")
    if SESSION_ID.match(sid):
        return "s:" + sid
    return "ip:" + (request.client.host if request.client else "?")


def create_app(limits: Optional[Limits] = None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    limiter = Limiter(limits or Limits())
    app.state.limiter = limiter

    @app.get("/health", include_in_schema=False)
    async def health() -> Dict[str, Any]:
        return {"ok": True, "version": M._version()}

    async def endpoint(request: Request) -> Response:
        if request.method != "POST":
            return Response(status_code=405, headers={"Allow": "POST"})
        version = request.headers.get("mcp-protocol-version")
        if version and version not in M.PROTOCOL_VERSIONS:
            return JSONResponse(M._error(None, -32600, f"Unsupported MCP protocol version {version}."), status_code=400)
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > MAX_BODY:
            return JSONResponse(M._error(None, -32600, "Request too large."), status_code=413)
        body = b""
        async for chunk in request.stream():
            body += chunk
            if len(body) > MAX_BODY:
                return JSONResponse(M._error(None, -32600, "Request too large."), status_code=413)
        try:
            msg = json.loads(body)
        except ValueError:
            return JSONResponse(M._error(None, -32700, "Parse error."), status_code=400)
        key = rate_key(request)
        headers: Dict[str, str] = {}
        if isinstance(msg, dict) and msg.get("method") == "initialize" and not request.headers.get(SESSION_HEADER):
            # Only a key for the rate limiter: nothing is stored under it, and any id is accepted later.
            headers["Mcp-Session-Id"] = __import__("secrets").token_urlsafe(24)
        if isinstance(msg, list):
            if not msg or len(msg) > MAX_BATCH:
                return JSONResponse(M._error(None, -32600, "Empty or too large batch."), status_code=400)
            replies = [r for r in [await handle(m, key, limiter) for m in msg] if r is not None]
            return JSONResponse(replies, headers=headers) if replies else Response(status_code=202)
        reply = await handle(msg, key, limiter)
        if reply is None:
            return Response(status_code=202)
        return JSONResponse(reply, headers=headers)

    app.add_api_route(PATH, endpoint, methods=["POST", "GET", "DELETE"], include_in_schema=False)
    return app


def _configure_logging() -> None:
    """One line per call on stderr (the container's log), from this module only."""
    if not log.handlers:
        h = logging.StreamHandler()
        h.setFormatter(logging.Formatter("%(asctime)s %(name)s %(message)s"))
        log.addHandler(h)
    log.setLevel(logging.INFO)


_configure_logging()
app = create_app()


if __name__ == "__main__":  # python mcp_public.py [port]
    import sys
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8002, access_log=False)
