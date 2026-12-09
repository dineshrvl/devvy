"""`devvy-engine --mcp-stdio` (mcp_bridge.py): MCP over stdio for editors, through the real engine."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

import mcp_bridge

BACKEND = Path(__file__).resolve().parent.parent


def _lines(proc, n, timeout=120):
    out = []
    deadline = time.time() + timeout
    while len(out) < n and time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        out.append(json.loads(line))
    return out


@pytest.mark.skipif(os.name == "nt", reason="POSIX process handling")
def test_stdio_bridge_starts_an_engine_and_answers(tmp_path):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DEVVY_")}
    env.update(DEVVY_DATA_DIR=str(tmp_path / "data"), DEVVY_PAIR="0", PYTHONUNBUFFERED="1")
    proc = subprocess.Popen([sys.executable, str(BACKEND / "engine.py"), "--mcp-stdio"], cwd=str(tmp_path),
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env)
    try:
        msgs = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "pytest", "version": "1"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
        ]
        for m in msgs:
            proc.stdin.write((json.dumps(m) + "\n").encode())
        proc.stdin.flush()
        [init] = _lines(proc, 1)
        assert init["id"] == 1 and init["result"]["serverInfo"]["name"] == "devvy"
        # The engine it started wrote engine.json (with the key: never in the editor's settings).
        info = json.loads((tmp_path / "data" / "engine.json").read_text())
        assert info["owner"] == "mcp" and info["key"]
        for m in ({"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
                  {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "devvy_mock_list", "arguments": {}}},
                  {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "devvy_http_request", "arguments": {"url": "http://127.0.0.1:9"}}}):
            proc.stdin.write((json.dumps(m) + "\n").encode())
        proc.stdin.flush()
        got = {m["id"]: m for m in _lines(proc, 3)}
        assert "devvy_run_tool" in [t["name"] for t in got[2]["result"]["tools"]]
        assert got[3]["result"]["isError"] is False and got[3]["result"]["structuredContent"] == {"mocks": []}
        assert got[4]["result"]["isError"] is True  # off until the user allows it
        proc.stdin.close()
        assert proc.wait(timeout=30) == 0
        # The engine it started goes with it.
        deadline = time.time() + 20
        while (tmp_path / "data" / "engine.json").exists() and time.time() < deadline:
            time.sleep(0.3)
        assert not (tmp_path / "data" / "engine.json").exists()
    finally:
        if proc.poll() is None:
            proc.kill()


class _Out:
    def __init__(self):
        self.data = b""

    def write(self, b):
        self.data += b

    def flush(self):
        pass


def test_bridge_reports_a_missing_engine_as_a_json_rpc_error():
    out = _Out()
    b = mcp_bridge.Bridge([], read_info=lambda: None, answers=lambda u: False, out=out, start_engine=False)
    b.handle(b'{"jsonrpc":"2.0","id":7,"method":"ping"}')
    b.handle(b'{"jsonrpc":"2.0","method":"notifications/initialized"}')  # a notification gets no reply
    b.handle(b"{bad")
    replies = [json.loads(line) for line in out.data.decode().splitlines()]
    assert replies[0]["id"] == 7 and "not running" in replies[0]["error"]["message"]
    assert replies[1]["error"]["code"] == -32700
    assert len(replies) == 2


def test_bridge_sends_the_clients_own_opt_in_choice(monkeypatch):
    """DEVVY_AI_ALLOW (set by the Claude extension and plugin) goes to the engine as X-Devvy-AI-Allow."""
    seen = []

    class _Resp:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'{"jsonrpc":"2.0","id":1,"result":{}}'

    def fake_urlopen(req, timeout=None):
        seen.append(req.get_header("X-devvy-ai-allow"))
        return _Resp()

    monkeypatch.setattr(mcp_bridge.urllib.request, "urlopen", fake_urlopen)
    info = {"url": "http://127.0.0.1:1", "key": "k"}
    for value, expected in (("devvy_http_request, ,devvy_run_workflow", "devvy_http_request,devvy_run_workflow"), ("", "")):
        monkeypatch.setenv("DEVVY_AI_ALLOW", value)
        b = mcp_bridge.Bridge([], read_info=lambda: info, answers=lambda u: True, out=_Out(), start_engine=False)
        b.handle(b'{"jsonrpc":"2.0","id":1,"method":"ping"}')
        assert seen[-1] == expected
    monkeypatch.delenv("DEVVY_AI_ALLOW")
    b = mcp_bridge.Bridge([], read_info=lambda: info, answers=lambda u: True, out=_Out(), start_engine=False)
    b.handle(b'{"jsonrpc":"2.0","id":1,"method":"ping"}')
    assert seen[-1] is None  # no header: the engine uses ai-tools.json
