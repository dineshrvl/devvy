"""The hosted Claude connector (mcp_public.py): only the text tools, file modes refused, limits, rate
limits per session that never touch the handshake, and nothing of the arguments or results logged."""
import asyncio
import json
import logging
import os
import subprocess

import pytest
from fastapi.testclient import TestClient

import mcp_public
import mcp_server

HDR = {"Accept": "application/json, text/event-stream"}
SECRET = "do-not-log-7f3a9c"


def rpc(method, params=None, id_=1):
    return {"jsonrpc": "2.0", "method": method, "id": id_, **({"params": params} if params is not None else {})}


class Lim(mcp_public.Limits):
    def __init__(self, **kw):
        super().__init__()
        self.__dict__.update(kw)


def client(**limits):
    return TestClient(mcp_public.create_app(Lim(**limits)), base_url="https://mcp.thedevvy.com")


def session(c):
    r = c.post("/mcp", json=rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}), headers=HDR)
    assert r.status_code == 200
    sid = r.headers["mcp-session-id"]
    assert len(sid) >= 24
    return {**HDR, "Mcp-Session-Id": sid}


def call(c, name, args=None, headers=HDR):
    r = c.post("/mcp", json=rpc("tools/call", {"name": name, "arguments": args or {}}), headers=headers)
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    return res, res["content"][0]["text"]


@pytest.fixture(autouse=True)
def fresh_catalog(monkeypatch):
    monkeypatch.setattr(mcp_public, "_catalog", {})


def fake_runner(monkeypatch, items=None, reply=None):
    """The runner stood in for: the catalogue and one reply, and the argv each call used."""
    seen = []
    items = items or [
        {"id": "json-to-csv", "name": "JSON to CSV", "toolName": "JSON", "category": "data", "description": "JSON to CSV",
         "keywords": [], "inputs": [{"id": "src", "kind": "text"}], "options": [], "engine": False},
        {"id": "csv-formatter", "name": "CSV formatter", "toolName": "CSV", "category": "data", "description": "Format CSV",
         "keywords": [], "inputs": [{"id": "src", "kind": "text"}, {"id": "file", "kind": "file"}], "options": [], "engine": False},
        {"id": "pdf-merge", "name": "Merge PDFs", "toolName": "PDF", "category": "pdf", "description": "Merge",
         "keywords": [], "inputs": [{"id": "files", "kind": "file"}], "options": [], "engine": True},
        {"id": "word-to-markdown", "name": "Word to Markdown", "toolName": "Word", "category": "office", "description": "Word",
         "keywords": [], "inputs": [{"id": "src", "kind": "text"}], "options": [], "engine": True},
    ]

    async def run(argv, timeout_s):
        seen.append(argv)
        if argv[-1] == "tools":
            return 0, json.dumps(items) + "\n", ""
        return 0, json.dumps(reply or {"ok": True, "mode": "json-to-csv", "ms": 1, "text": [{"value": "a\n1", "language": "csv"}]}) + "\n", ""
    monkeypatch.setattr(mcp_public, "_run", run)
    monkeypatch.setattr(mcp_public.M, "_node_and_runner", lambda: ({"path": "/usr/bin/node", "version": "v22.23.5"}, "/app/runner.mjs"))
    return seen


# ---- what it offers ----

def test_only_the_text_tools_are_listed_with_their_annotations():
    c = client()
    tools = c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"]
    assert [t["name"] for t in tools] == ["devvy_list_tools", "devvy_run_tool", "devvy_status"]
    for t in tools:
        a = t["annotations"]
        assert t["title"] and a["title"] == t["title"]
        assert a["readOnlyHint"] is True and a["destructiveHint"] is False and a["openWorldHint"] is False
        assert t["inputSchema"]["type"] == "object" and t["inputSchema"]["additionalProperties"] is False
    run = next(t for t in tools if t["name"] == "devvy_run_tool")
    assert set(run["inputSchema"]["properties"]) == {"tool", "inputs", "options"}
    assert "path" not in run["description"].lower() and "this computer" not in run["description"]
    # The local tool table is untouched and none of its other tools is reachable here.
    assert "files" in mcp_server.TOOLS["devvy_run_tool"]["inputSchema"]["properties"]
    for name in ("devvy_http_request", "devvy_pdf_text", "devvy_mock_create", "devvy_read_output", "devvy_engine_status"):
        r = c.post("/mcp", json=rpc("tools/call", {"name": name, "arguments": {}}), headers=HDR).json()
        assert r["error"]["code"] == -32602, name


def test_the_allowed_modes_come_from_the_catalogues_input_kinds(monkeypatch):
    fake_runner(monkeypatch)
    c = client()
    res, text = call(c, "devvy_list_tools", {"query": ""})
    ids = [t["id"] for t in res["structuredContent"]["tools"]]
    assert ids == ["json-to-csv"]
    assert "engine" not in res["structuredContent"]["tools"][0]
    for refused in ("csv-formatter", "pdf-merge", "word-to-markdown", "no-such-tool"):
        res, text = call(c, "devvy_run_tool", {"tool": refused, "inputs": {"src": "x"}})
        assert res["isError"] and "devvy_list_tools" in text, refused
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "files": {"file": ["/etc/passwd"]}})
    assert res["isError"] and 'Unknown argument "files"' in text
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "input_path": "/etc/passwd"})
    assert res["isError"] and 'Unknown argument "input_path"' in text
    assert mcp_public.text_only({"inputs": [{"kind": "text"}], "engine": False})
    assert not mcp_public.text_only({"inputs": [], "engine": False})


def test_a_run_is_locked_down(monkeypatch):
    seen = fake_runner(monkeypatch)
    c = client()
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": '[{"a":1}]'}})
    assert not res["isError"] and text == "a\n1"
    argv = seen[-1]
    assert argv[1] == "--permission"
    reads = [a for a in argv if a.startswith("--allow-fs-read=")]
    assert reads[0] == "--allow-fs-read=/app/runner.mjs" and reads[1].endswith("request.json") and len(reads) == 2
    assert not [a for a in argv if a.startswith(("--allow-fs-write", "--allow-child-process", "--allow-worker", "--allow-addons", "--allow-wasi"))]
    assert "--no-files" in argv and argv[argv.index("--max-text") + 1] == str(mcp_public.MAX_OUTPUT + 1)
    # The request file is gone after the call.
    assert not os.path.exists(reads[1].split("=", 1)[1])
    env = mcp_public.runner_env()
    assert not [k for k in env if k.startswith("DEVVY")] and set(env) <= {"PATH", "LANG", "NODE_ENV", "HOME", "TMPDIR"}
    with pytest.raises(mcp_server.ToolFailure):
        mcp_public.runner_argv({"path": "node", "version": "v18.0.0"}, "r.mjs", [], ["tools"])


def test_status():
    c = client()
    res, _ = call(c, "devvy_status")
    s = res["structuredContent"]
    assert s["version"] == mcp_server._version() and s["limits"]["max_output_chars"] == 150_000


# ---- limits ----

def test_input_and_output_limits(monkeypatch):
    fake_runner(monkeypatch)
    c = client()
    big = "x" * 600_000
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": big, "other": big}})
    assert res["isError"] and "at most 1,000,000" in text
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "x" * 1_000_001}})
    assert res["isError"] and "too long" in text
    r = c.post("/mcp", content=b'{"jsonrpc": "2.0"' + b" " * mcp_public.MAX_BODY + b"}", headers={**HDR, "Content-Type": "application/json"})
    assert r.status_code == 413
    # Long output: cut, with a line saying so, within Claude's 150,000 characters.
    fake_runner(monkeypatch, reply={"ok": True, "mode": "json-to-csv", "ms": 1,
                                    "text": [{"value": "y" * 150_001, "truncated": True, "chars": 400_000}]})
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "[]"}})
    assert not res["isError"] and len(text) <= 150_000
    assert text.endswith("Devvy on the user's computer returns the whole result.]") and "400,000 characters" in text
    assert res["structuredContent"]["cut"] is True
    # A file the tool made is named, not returned.
    fake_runner(monkeypatch, reply={"ok": True, "mode": "json-to-csv", "ms": 1, "text": [],
                                    "skipped": [{"filename": "out.xlsx", "mime": "x", "bytes": 1234}]})
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "[]"}})
    assert "out.xlsx" in text and res["structuredContent"]["files_not_returned"] == ["out.xlsx"]
    assert len(mcp_public.cut("z" * 10)) == 10


def test_a_slow_run_is_stopped():
    node = mcp_server.shutil.which("node")
    if not node:
        pytest.skip("needs Node.js")
    with pytest.raises(mcp_server.ToolFailure, match="longer than"):
        asyncio.run(mcp_public._run([node, "-e", "setTimeout(() => {}, 10000)"], 0.5))


def test_sessions_are_rate_limited_but_the_handshake_never_is(monkeypatch):
    fake_runner(monkeypatch)
    c = client(per_minute=3, per_day=5)
    a = session(c)
    for _ in range(3):
        res, _ = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "[]"}}, headers=a)
        assert not res["isError"]
    res, text = call(c, "devvy_list_tools", {"query": "csv"}, headers=a)
    assert res["isError"] and "in the last minute" in text  # a tool error, not an HTTP error
    # The handshake, listing and ping go on regardless.
    for i in range(50):
        assert c.post("/mcp", json=rpc("initialize", {"protocolVersion": "2025-06-18"}, id_=i), headers=a).status_code == 200
        assert "tools" in c.post("/mcp", json=rpc("tools/list", id_=i), headers=a).json()["result"]
        assert c.post("/mcp", json=rpc("ping", id_=i), headers=a).json()["result"] == {}
        assert c.post("/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"}, headers=a).status_code == 202
    res, _ = call(c, "devvy_status", headers=a)
    assert not res["isError"]
    # Another conversation has its own allowance.
    b = session(c)
    res, _ = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "[]"}}, headers=b)
    assert not res["isError"]
    # Per minute, then per day (time moved on by hand).
    lim = mcp_public.Limiter(Lim(per_minute=2, per_day=3))
    assert lim.check_session("s", 1000) is None and lim.check_session("s", 1001) is None
    assert "last minute" in lim.check_session("s", 1002)
    assert lim.check_session("s", 1070) is None
    assert "daily limit" in lim.check_session("s", 1200)
    assert lim.check_session("s", 1000 + 86400) is None
    # Without a session id, the caller's address is the key.
    assert mcp_public.rate_key(type("R", (), {"headers": {}, "client": type("C", (), {"host": "1.2.3.4"})()})()) == "ip:1.2.3.4"


def test_the_runner_slots_are_capped_with_a_short_queue(monkeypatch):
    async def go():
        lim = mcp_public.Limiter(Lim(concurrency=1, queue=1, queue_wait_s=0.2))
        assert await lim.slot()
        waiter = asyncio.ensure_future(lim.slot())
        await asyncio.sleep(0.05)
        assert lim.waiting == 1
        assert await lim.slot() is False  # the queue is full: refused at once
        assert await waiter is False      # waited too long
        lim.release()
        assert await lim.slot()
        lim.release()
        monkeypatch.setattr(lim, "cpu_used_today", lambda: lim.limits.daily_cpu_s + 1)
        assert await lim.slot() is False  # the day's CPU is used up
    asyncio.run(go())
    fake_runner(monkeypatch)
    c = client()

    async def no_slot():
        return False
    monkeypatch.setattr(c.app.state.limiter, "slot", no_slot)
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "[]"}})
    assert res["isError"] and text == mcp_public.BUSY


# ---- transport ----

def test_transport():
    c = client()
    assert c.get("/mcp", headers=HDR).status_code == 405
    assert c.delete("/mcp", headers=HDR).status_code == 405
    assert c.post("/mcp", content=b"{nope", headers=HDR).json()["error"]["code"] == -32700
    assert c.post("/mcp", json=rpc("ping"), headers={**HDR, "MCP-Protocol-Version": "1999-01-01"}).status_code == 400
    assert c.get("/health").json()["ok"] is True
    assert c.get("/docs").status_code == 404 and c.get("/openapi.json").status_code == 404
    # A client that already has a session id is not given another.
    r = c.post("/mcp", json=rpc("initialize", {}), headers={**HDR, "Mcp-Session-Id": "abc"})
    assert "mcp-session-id" not in r.headers
    out = c.post("/mcp", json=[rpc("ping", id_=1), rpc("ping", id_=2)], headers=HDR).json()
    assert [m["id"] for m in out] == [1, 2]
    # The local server's own route set is not here.
    paths = {getattr(r, "path", "") for r in c.app.routes}
    assert paths == {"/mcp", "/health"}


# ---- privacy ----

def test_nothing_of_the_arguments_or_results_is_logged(monkeypatch, caplog, capsys):
    fake_runner(monkeypatch, reply={"ok": True, "mode": "json-to-csv", "ms": 1, "text": [{"value": f"result {SECRET}"}]})
    caplog.set_level(logging.DEBUG)
    c = client(per_minute=1)
    h = session(c)
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": SECRET}, "options": {"o": SECRET}}, headers=h)
    assert SECRET in text  # the caller gets the result...
    call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": SECRET}}, headers=h)  # over the limit
    call(c, "devvy_list_tools", {"query": SECRET, "nope": SECRET})  # refused by the schema

    async def boom(*a, **k):
        raise RuntimeError(SECRET)
    monkeypatch.setattr(mcp_public, "run_tool", boom)
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": SECRET}})
    assert res["isError"] and SECRET not in text
    out = capsys.readouterr()
    logged = caplog.text + out.out + out.err
    assert "tool=devvy_run_tool" in logged and "outcome=limited" in logged and "outcome=error RuntimeError" in logged
    assert SECRET not in logged  # ...the log never does


# ---- the real runner, where it is built ----

def _runner_ready():
    from scheduling.execute import find_node, find_runner
    n = find_node()
    return n["ok"] and find_runner() is not None and mcp_public._node_major(n) >= 20


needs_runner = pytest.mark.skipif(not _runner_ready(), reason="needs Node.js 20+ and runner.mjs (cd studio && npm run build:runner)")


@needs_runner
def test_real_runs(tmp_path):
    temp_folders = lambda: {p for p in os.listdir(mcp_public.tempfile.gettempdir()) if p.startswith("devvy-mcp-")}
    before = temp_folders()
    c = client()
    h = session(c)
    res, _ = call(c, "devvy_status", headers=h)
    assert res["structuredContent"]["tools_available"] > 50
    res, text = call(c, "devvy_list_tools", {"query": "json to csv"}, headers=h)
    found = res["structuredContent"]["tools"]
    assert "json-to-csv" in [t["id"] for t in found]
    assert all(i["kind"] == "text" for t in found for i in t["inputs"])
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": '[{"a":1,"b":"x"}]'}}, headers=h)
    assert not res["isError"], text
    assert text.replace("\r\n", "\n") == "a,b\n1,x"
    res, text = call(c, "devvy_run_tool", {"tool": "json-formatter", "inputs": {"src": "{oops"}}, headers=h)
    assert res["isError"] or "error" in text.lower()
    # Modes with file inputs are not offered and do not run.
    res, text = call(c, "devvy_run_tool", {"tool": "csv-formatter", "inputs": {"src": "a,b"}}, headers=h)
    assert res["isError"] and "devvy_list_tools" in text
    # Nothing is left in the temp folder.
    assert temp_folders() == before


@needs_runner
def test_the_sandbox_refuses_writes_and_processes(tmp_path):
    from scheduling.execute import find_node
    node = find_node()
    script = tmp_path / "probe.mjs"
    target = tmp_path / "written.txt"
    script.write_text(
        "import fs from 'node:fs'; import cp from 'node:child_process';\n"
        "const r = {};\n"
        f"try {{ fs.writeFileSync({json.dumps(str(target))}, 'x'); r.write = 'yes'; }} catch (e) {{ r.write = e.code; }}\n"
        "try { cp.execFileSync('true'); r.spawn = 'yes'; } catch (e) { r.spawn = e.code; }\n"
        "try { fs.readFileSync('/etc/hostname'); r.read = 'yes'; } catch (e) { r.read = e.code; }\n"
        "console.log(JSON.stringify(r));\n")
    argv = mcp_public.runner_argv(node, script, [str(script)], [])
    out = subprocess.run(argv, capture_output=True, text=True, timeout=30, env=mcp_public.runner_env())
    r = json.loads(out.stdout.strip().splitlines()[-1])
    assert r == {"write": "ERR_ACCESS_DENIED", "spawn": "ERR_ACCESS_DENIED", "read": "ERR_ACCESS_DENIED"}, out.stderr
    assert not target.exists()
