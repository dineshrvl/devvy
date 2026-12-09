"""
`devvy-engine --mcp-stdio`: Devvy's AI tools for editors that start MCP servers as a command
(Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code).

It speaks MCP's stdio transport (one JSON-RPC message per line on stdin and stdout) and passes each
message to the running engine's /mcp endpoint (mcp_server.py). The engine's address and key are read
from engine.json at run time, every time the engine changes, so the editors' settings hold no key.
When no engine runs, it starts one for as long as it lives (`--owner mcp --parent-pid <this>`); the
desktop app and VS Code then use that engine, as they do each other's.

When the user changes which AI tools are allowed (<data dir>/ai-tools.json), it tells the editor
(notifications/tools/list_changed, and listChanged in its initialize answer), so a tool the user just
allowed appears without restarting the editor.

Standard library only: this runs before (and without) the server's packages are imported.

The environment variables DEVVY_AI_ALLOW and DEVVY_AI_WRITE, when set, name the opt-in tools and the
areas of the user's data this client allows (sent to the engine as X-Devvy-AI-Allow and
X-Devvy-AI-Write, which replace ai-tools.json's "allow" and "write" for this client).
"""
from __future__ import annotations

import json
import os
import secrets
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from typing import Callable, List, Optional

START_TIMEOUT_S = 90
CALL_TIMEOUT_S = 330


def log(msg: str) -> None:
    sys.stderr.write(f"devvy-mcp: {msg}\n")
    sys.stderr.flush()


def _names(value: Optional[str]) -> Optional[str]:
    """A comma-separated list from the environment, tidied; None when the variable is not set."""
    return None if value is None else ",".join(t.strip() for t in value.split(",") if t.strip())


class Bridge:
    def __init__(self, engine_cmd: List[str], read_info: Callable[[], Optional[dict]], answers: Callable[[str], bool],
                 out=None, start_engine: bool = True, settings_file: Optional[str] = None):
        self.engine_cmd = engine_cmd
        self.read_info = read_info
        self.answers = answers
        self.out = out or sys.stdout.buffer
        self.start_engine = start_engine
        self.info: Optional[dict] = None
        self.child: Optional[subprocess.Popen] = None
        self.lock = threading.Lock()       # finding or starting the engine
        self.write_lock = threading.Lock()  # one line at a time on stdout
        # DEVVY_AI_ALLOW: the opt-in tools this client's own settings allow (comma-separated), set by
        # the Claude Desktop extension and the Claude Code plugin (integrations/). When it is set, the
        # engine uses it instead of ai-tools.json's "allow" for this client (mcp_server.py).
        # DEVVY_AI_WRITE likewise names the areas of the user's data it may change (X-Devvy-AI-Write).
        self.allow = _names(os.environ.get("DEVVY_AI_ALLOW"))
        self.write_areas = _names(os.environ.get("DEVVY_AI_WRITE"))
        self.settings_file = settings_file
        self.initialized = False

    # ---- the engine ----

    def engine(self, fresh: bool = False) -> dict:
        with self.lock:
            if self.info and not fresh:
                return self.info
            info = self.read_info()
            if info and self.answers(info.get("url", "")):
                self.info = info
                return info
            if not self.start_engine:
                raise RuntimeError("Devvy's engine is not running. Open VS Code with the Devvy extension, or the Devvy app.")
            self.info = self._start()
            return self.info

    def _start(self) -> dict:
        log("no Devvy engine is running; starting one")
        env = {**os.environ, "DEVVY_ENGINE_KEY": secrets.token_urlsafe(32)}
        argv = self.engine_cmd + ["--port", "0", "--owner", "mcp", "--parent-pid", str(os.getpid())]
        kw = {"creationflags": 0x08000000} if os.name == "nt" else {}
        child = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, **kw)
        deadline = time.time() + START_TIMEOUT_S
        ready = False
        while time.time() < deadline and not ready:
            line = child.stdout.readline()
            if not line:
                break
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            ready = bool(isinstance(msg, dict) and (msg.get("ready") or msg.get("already_running")))
        if not ready:
            child.kill()
            raise RuntimeError("Devvy's engine did not start. Open VS Code with the Devvy extension, or the Devvy app, to set it up.")
        # Keep reading its output so it never blocks on a full pipe.
        threading.Thread(target=lambda: [None for _ in iter(child.stdout.readline, b"")], daemon=True).start()
        self.child = child
        for _ in range(50):
            info = self.read_info()
            if info and self.answers(info.get("url", "")):
                return info
            time.sleep(0.2)
        raise RuntimeError("Devvy's engine started but does not answer.")

    # ---- messages ----

    def post(self, body: bytes, info: dict) -> tuple:
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream",
                   "X-Devvy-Key": info.get("key", "")}
        if self.allow is not None:
            headers["X-Devvy-AI-Allow"] = self.allow
        if self.write_areas is not None:
            headers["X-Devvy-AI-Write"] = self.write_areas
        req = urllib.request.Request(info["url"].rstrip("/") + "/mcp", data=body, method="POST", headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=CALL_TIMEOUT_S) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def handle(self, line: bytes) -> None:
        try:
            msg = json.loads(line)
        except ValueError:
            return self.write({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error."}})
        id_ = msg.get("id") if isinstance(msg, dict) else None
        try:
            try:
                status, body = self.post(line, self.engine())
            except (urllib.error.URLError, ConnectionError, OSError):
                # The engine went away or moved (a restart, an update): find it again once.
                status, body = self.post(line, self.engine(fresh=True))
            if status == 401:
                status, body = self.post(line, self.engine(fresh=True))
        except Exception as e:
            if id_ is not None:
                self.write({"jsonrpc": "2.0", "id": id_, "error": {"code": -32603, "message": str(e)}})
            return
        if status == 202 or not body:
            return
        try:
            reply = json.loads(body)
        except ValueError:
            reply = None
        if isinstance(reply, (dict, list)) and (status == 200 or "jsonrpc" in (reply if isinstance(reply, dict) else {})):
            if self.settings_file and isinstance(msg, dict) and msg.get("method") == "initialize" and isinstance(reply, dict):
                tools = ((reply.get("result") or {}).get("capabilities") or {}).get("tools")
                if isinstance(tools, dict):
                    tools["listChanged"] = True
                    self.initialized = True
            return self.write(reply)
        if id_ is not None:
            detail = reply.get("detail") if isinstance(reply, dict) else None
            self.write({"jsonrpc": "2.0", "id": id_, "error": {"code": -32603, "message": detail or f"Devvy's engine answered {status}."}})

    def write(self, msg) -> None:
        data = json.dumps(msg, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\n"
        with self.write_lock:
            self.out.write(data)
            self.out.flush()

    def _stamp(self):
        try:
            st = os.stat(self.settings_file)
            return (st.st_mtime_ns, st.st_size)
        except (OSError, TypeError):
            return None

    def watch_settings(self, every: float = 2.0, stop: Optional[threading.Event] = None) -> None:
        """Tell the editor when the allowed tools change (ai-tools.json is rewritten by the apps)."""
        last = self._stamp()
        stop = stop or threading.Event()
        while not stop.wait(every):
            now = self._stamp()
            if now != last:
                last = now
                if self.initialized:
                    self.write({"jsonrpc": "2.0", "method": "notifications/tools/list_changed"})

    def serve(self, stdin=None) -> int:
        stdin = stdin or sys.stdin.buffer
        if self.settings_file:
            threading.Thread(target=self.watch_settings, daemon=True).start()
        threads = []
        for line in iter(stdin.readline, b""):
            line = line.strip()
            if not line:
                continue
            # Each request in its own thread: a long tool run does not hold up a ping or a cancel.
            t = threading.Thread(target=self.handle, args=(line,), daemon=True)
            t.start()
            threads.append(t)
            threads = [x for x in threads if x.is_alive()]
        for t in threads:
            t.join(timeout=CALL_TIMEOUT_S)
        if self.child and self.child.poll() is None:
            self.child.terminate()
        return 0


def main(engine_cmd: List[str], read_info, answers, settings_file: Optional[str] = None) -> int:
    return Bridge(engine_cmd, read_info, answers, settings_file=settings_file).serve()
