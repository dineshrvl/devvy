"""Devvy's tools for AI assistants (mcp_server.py): MCP over Streamable HTTP on the local engine."""
import asyncio
import io
import json
import os
import shutil
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import mcp_server
from engine_guard import EngineGuard
from public_guard import PublicGuard

KEY = "k" * 40
HDR = {"X-Devvy-Key": KEY, "Accept": "application/json, text/event-stream"}


def rpc(method, params=None, id_=1):
    m = {"jsonrpc": "2.0", "method": method, "id": id_}
    if params is not None:
        m["params"] = params
    return m


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("APP_MODE", "desktop")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path}/devvy.db")
    monkeypatch.delenv("DEVVY_SCHEDULES_DB", raising=False)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_KEY", raising=False)
    from collections_routes import router as collections_router
    from studio import studio_router
    app = FastAPI()
    app.include_router(collections_router, prefix="/api")
    app.include_router(studio_router, prefix="/api")
    assert mcp_server.install(app)
    client = TestClient(EngineGuard(app, key=KEY, remote_mode=False, pairing_on=False), base_url="http://127.0.0.1:5000")
    return client, tmp_path


def call(client, name, args=None, headers=HDR):
    r = client.post("/mcp", json=rpc("tools/call", {"name": name, "arguments": args or {}}), headers=headers)
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    return res, (res.get("structuredContent") if not res["isError"] else res["content"][0]["text"])


def allow(tmp_path, *names, enabled=True, write=()):
    d = tmp_path / "data"
    d.mkdir(parents=True, exist_ok=True)
    (d / "ai-tools.json").write_text(json.dumps({"enabled": enabled, "allow": list(names), "write": list(write)}))


# ---- protocol ----

def test_initialize_ping_and_notifications(env):
    c, _ = env
    r = c.post("/mcp", json=rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}), headers=HDR)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/json")
    res = r.json()["result"]
    assert res["protocolVersion"] == "2025-06-18"
    assert res["capabilities"]["tools"] == {"listChanged": False}
    assert res["serverInfo"]["name"] == "devvy"
    # An unknown (newer) version gets the newest this server speaks.
    res = c.post("/mcp", json=rpc("initialize", {"protocolVersion": "2099-01-01"}), headers=HDR).json()["result"]
    assert res["protocolVersion"] == mcp_server.PROTOCOL_VERSIONS[0]
    assert c.post("/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"}, headers=HDR).status_code == 202
    assert c.post("/mcp", json=rpc("ping"), headers=HDR).json() == {"jsonrpc": "2.0", "id": 1, "result": {}}
    # Batches (2025-03-26 clients) get a list back.
    out = c.post("/mcp", json=[rpc("ping", id_=1), {"jsonrpc": "2.0", "method": "notifications/initialized"}, rpc("ping", id_=2)], headers=HDR).json()
    assert [m["id"] for m in out] == [1, 2]


def test_protocol_errors(env):
    c, _ = env
    assert c.post("/mcp", content=b"{nope", headers=HDR).json()["error"]["code"] == -32700
    assert c.post("/mcp", json=rpc("wat/now"), headers=HDR).json()["error"]["code"] == -32601
    assert c.post("/mcp", json={"id": 1, "method": "ping"}, headers=HDR).json()["error"]["code"] == -32600
    err = c.post("/mcp", json=rpc("tools/call", {"name": "devvy_nothing"}), headers=HDR).json()["error"]
    assert err["code"] == -32602 and "devvy_nothing" in err["message"]
    assert c.get("/mcp", headers=HDR).status_code == 405
    bad = c.post("/mcp", json=rpc("ping"), headers={**HDR, "MCP-Protocol-Version": "1999-01-01"})
    assert bad.status_code == 400


def test_tools_list_has_schemas_and_annotations_and_hides_opt_in_tools(env):
    c, tmp = env
    tools = {t["name"]: t for t in c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"]}
    for name in ("devvy_list_tools", "devvy_run_tool", "devvy_convert_document", "devvy_pdf_text", "devvy_image_convert",
                 "devvy_mock_list", "devvy_mock_create", "devvy_mock_delete", "devvy_collections"):
        assert name in tools, name
        t = tools[name]
        assert t["description"] and t["inputSchema"]["type"] == "object"
        assert set(t["annotations"]) >= {"readOnlyHint", "destructiveHint", "openWorldHint"}
        assert "handler" not in t
    assert tools["devvy_mock_delete"]["annotations"]["destructiveHint"] is True
    assert tools["devvy_pdf_text"]["annotations"]["readOnlyHint"] is True
    # Network and code tools are off until the user allows them.
    assert "devvy_http_request" not in tools and "devvy_run_workflow" not in tools
    allow(tmp, "devvy_http_request", "not_a_tool")
    tools = {t["name"]: t for t in c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"]}
    assert tools["devvy_http_request"]["annotations"]["openWorldHint"] is True
    assert "devvy_run_workflow" not in tools
    assert mcp_server.read_settings()["allow"] == ["devvy_http_request"]


def test_opt_in_tools_are_refused_until_allowed(env, monkeypatch):
    c, tmp = env
    res, text = call(c, "devvy_http_request", {"url": "http://127.0.0.1:9/"})
    assert res["isError"] and "devvy.ai.allowedTools" in text
    res, text = call(c, "devvy_run_workflow", {})
    assert res["isError"] and "off until the user allows it" in text
    # Everything off.
    allow(tmp, "devvy_http_request", enabled=False)
    assert c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"] == []
    res, text = call(c, "devvy_mock_list")
    assert res["isError"] and "turned off" in text


# ---- who may call it ----

def test_the_engine_key_is_required(env):
    c, _ = env
    assert c.post("/mcp", json=rpc("ping")).status_code == 401
    assert c.post("/mcp", json=rpc("ping"), headers={"X-Devvy-Key": "wrong"}).status_code == 401
    assert c.post("/mcp", json=rpc("ping"), headers={"Authorization": f"Bearer {KEY}"}).status_code == 200
    assert c.post("/mcp", json=rpc("ping"), headers={"Authorization": "Bearer wrong"}).status_code == 401
    # Bearer is only for /mcp: the rest of the engine still wants X-Devvy-Key.
    assert c.get("/api/studio/mock/_manage/mocks", headers={"Authorization": f"Bearer {KEY}"}).status_code == 401
    # DNS rebinding: a foreign Host is refused before anything else.
    assert c.post("/mcp", json=rpc("ping"), headers={**HDR, "Host": "evil.test"}).status_code == 421


def test_web_pages_and_paired_sites_are_refused_even_with_the_key(env):
    c, _ = env
    for origin in ("https://evil.test", "http://127.0.0.1:3000", "null"):
        assert c.post("/mcp", json=rpc("ping"), headers={**HDR, "Origin": origin}).status_code == 403
    assert c.post("/mcp", json=rpc("ping"), headers={**HDR, "Origin": "vscode-file://vscode-app"}).status_code == 200

    async def paired(scope, receive, send):
        scope["devvy_auth"] = "pair"
        return await mcp_server._state["app"](scope, receive, send)
    pc = TestClient(paired, base_url="http://127.0.0.1:5000")
    assert pc.post("/mcp", json=rpc("ping")).status_code == 403


def test_never_on_the_public_server_or_a_remote_runner(monkeypatch):
    app = FastAPI()
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert mcp_server.install(app) is False
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert mcp_server.install(app) is False
    assert not any(getattr(r, "path", "") == "/mcp" for r in app.routes)
    # Even if it were mounted, the public guard's allowlist has no /mcp, whatever DEVVY_PUBLIC_ALLOW says.
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE")
    inner = FastAPI()
    mcp_server.install(inner)
    pub = TestClient(PublicGuard(inner, allow=["media", "pdf", "mcp", "office"], uploads_per_hour=0))
    assert pub.post("/mcp", json=rpc("ping")).status_code == 404
    assert pub.post("/mcp/", json=rpc("ping")).status_code == 404


def test_the_real_server_mounts_it_only_off_the_public_server():
    import server
    assert any(getattr(r, "path", "") == "/mcp" for r in server.app.routes) == (os.environ.get("DEVVY_PUBLIC") != "1")


# ---- size caps and arguments ----

def test_size_caps(env, monkeypatch):
    c, tmp = env
    allow(tmp, write=["mocks"])
    big = json.dumps(rpc("ping")).encode() + b" " * (mcp_server.MAX_BODY + 1)
    assert c.post("/mcp", content=big, headers={**HDR, "Content-Type": "application/json"}).status_code == 413
    res, text = call(c, "devvy_list_tools", {"query": "x" * 300})
    assert res["isError"] and "too long" in text
    res, text = call(c, "devvy_mock_create", {"name": "m", "endpoints": [{"path": "/a"}] * 51})
    assert res["isError"] and "too many" in text
    res, text = call(c, "devvy_pdf_text", {"path": "relative.pdf"})
    assert res["isError"] and "absolute" in text
    res, text = call(c, "devvy_pdf_text", {"path": "/x.pdf", "surprise": 1})
    assert res["isError"] and 'Unknown argument "surprise"' in text
    res, text = call(c, "devvy_pdf_text", {})
    assert res["isError"] and '"path" is required' in text
    monkeypatch.setattr(mcp_server, "MAX_FILE_BYTES", 10)
    f = env[1] / "big.pdf"
    f.write_bytes(b"%PDF-" + b"0" * 100)
    res, text = call(c, "devvy_pdf_text", {"path": str(f)})
    assert res["isError"] and "limit" in text


# ---- tools ----

def _pdf(text: str) -> bytes:
    """A one-page PDF whose page says `text` (Helvetica), built by hand."""
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(out.tell())
        out.write(b"%d 0 obj\n" % i + o + b"\nendobj\n")
    xref = out.tell()
    out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
    for off in offsets:
        out.write(b"%010d 00000 n \n" % off)
    out.write(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref))
    return out.getvalue()


def test_pdf_text(env):
    c, tmp = env
    f = tmp / "hello.pdf"
    f.write_bytes(_pdf("Hello from Devvy"))
    res, data = call(c, "devvy_pdf_text", {"path": str(f)})
    assert not res["isError"], data
    assert data["pages"] == 1 and "Hello from Devvy" in data["text"][0]["text"]
    assert json.loads(res["content"][0]["text"])["pages"] == 1
    (tmp / "not.pdf").write_bytes(b"hello")
    res, text = call(c, "devvy_pdf_text", {"path": str(tmp / "not.pdf")})
    assert res["isError"] and "could not be read as a PDF" in text


def test_image_convert_writes_only_into_the_output_folder(env):
    c, tmp = env
    from PIL import Image
    src = tmp / "red.png"
    Image.new("RGB", (400, 300), (200, 10, 10)).save(src)
    res, data = call(c, "devvy_image_convert", {"path": str(src), "format": "jpeg", "max_side": 100})
    assert not res["isError"], data
    out = Path(data["path"])
    assert out.parent.parent == tmp / "data" / "ai-output" and out.suffix == ".jpg"
    with Image.open(out) as im:
        assert im.format == "JPEG" and max(im.size) == 100
    res, text = call(c, "devvy_image_convert", {"path": str(src), "format": "bmp"})
    assert res["isError"] and "must be one of" in text


def test_mocks_round_trip(env):
    c, tmp = env
    # Creating mocks changes the user's data: off until "mocks" is allowed (devvy.ai.write), in one line.
    res, text = call(c, "devvy_mock_create", {"name": "Users", "endpoints": [{"path": "/x"}]})
    assert res["isError"] and "devvy.ai.write" in text and "Let AI Make Changes" in text and "\n" not in text
    allow(tmp, write=["mocks"])
    res, made = call(c, "devvy_mock_create", {"name": "Users", "endpoints": [{"path": "/users/:id", "body": '{"id": "{{params.id}}"}'}]})
    assert not res["isError"], made
    assert len(made["id"]) == 20 and made["url"].endswith(f"/api/studio/mock/{made['id']}")
    # The mock answers (without the key: the engine lets local programs call mocks).
    r = c.get(f"/api/studio/mock/{made['id']}/users/7")
    assert r.status_code == 200 and r.json() == {"id": "7"}
    _, listed = call(c, "devvy_mock_list")
    assert [m["id"] for m in listed["mocks"]] == [made["id"]]
    res, text = call(c, "devvy_mock_delete", {"id": made["id"]})
    assert res["isError"] and "confirm" in text
    res, gone = call(c, "devvy_mock_delete", {"id": made["id"], "confirm": True})
    assert gone["deleted"] == made["id"] and gone["undo_id"]
    res, text = call(c, "devvy_mock_delete", {"id": made["id"], "confirm": True})
    assert res["isError"] and "No such mock" in text
    res, text = call(c, "devvy_mock_create", {"name": "Bad", "endpoints": [{"path": "/a/../b"}]})
    assert res["isError"]


def test_collections_hide_secrets(env):
    c, _ = env
    col = c.post("/api/collections/create", json={"name": "API"}, headers=HDR).json()
    item = c.post("/api/saved-items/create", headers=HDR, json={
        "name": "Get me", "tool_id": "rest", "collection_id": col["id"],
        "tool_data": {"url": "https://api.test/me", "headers": [{"key": "Authorization", "value": "Bearer abcdef123456"}, {"key": "Accept", "value": "json"}],
                      "auth": {"type": "basic", "password": "hunter2"}, "apiKey": "sk-123", "note": "call with Bearer zzzzzzzzzz"}}).json()
    _, cols = call(c, "devvy_collections")
    assert [x["name"] for x in cols["collections"]] == ["API"]
    _, items = call(c, "devvy_collections", {"collection_id": col["id"]})
    assert [i["name"] for i in items["items"]] == ["Get me"]
    res, one = call(c, "devvy_collections", {"item_id": item["id"]})
    text = res["content"][0]["text"]
    for secret in ("abcdef123456", "hunter2", "sk-123", "zzzzzzzzzz"):
        assert secret not in text
    data = one["tool_data"]
    assert data["headers"][1]["value"] == "json" and data["url"] == "https://api.test/me"


def test_ids_cannot_reach_other_engine_routes(env):
    c, _ = env
    for bad in ("../studio/store", "x/../../studio/secrets", "a b", "%2e%2e"):
        res, text = call(c, "devvy_collections", {"item_id": bad})
        assert res["isError"] and "expected form" in text, bad
        res, text = call(c, "devvy_collections", {"collection_id": bad})
        assert res["isError"], bad


def test_devvy_data_folder_is_not_readable(env):
    c, tmp = env
    data = tmp / "data"
    data.mkdir(exist_ok=True)
    (data / "engine.json").write_text('{"key": "s3cret"}')
    res, text = call(c, "devvy_pdf_text", {"path": str(data / "engine.json")})
    assert res["isError"] and "data folder" in text and "s3cret" not in text
    link = tmp / "innocent.pdf"
    link.symlink_to(data / "engine.json")
    res, text = call(c, "devvy_pdf_text", {"path": str(link)})
    assert res["isError"] and "data folder" in text
    # Devvy's own output folder is fine (a tool's result fed to the next tool).
    out = data / "ai-output" / "x"
    out.mkdir(parents=True)
    (out / "a.pdf").write_bytes(_pdf("chained"))
    res, data_ = call(c, "devvy_pdf_text", {"path": str(out / "a.pdf")})
    assert not res["isError"] and "chained" in data_["text"][0]["text"]


def test_redact():
    r = mcp_server.redact({"token": "abc", "rows": [{"name": "X-Api-Key", "value": "v"}, {"name": "q", "value": "ok"}],
                           "vars": [{"key": "A", "value": "s", "secret": True}], "author": "me", "n": {"password": ""}})
    assert r["token"] == mcp_server.HIDDEN and r["rows"][0]["value"] == mcp_server.HIDDEN and r["rows"][1]["value"] == "ok"
    assert r["vars"][0]["value"] == mcp_server.HIDDEN and r["author"] == "me" and r["n"] == {"password": ""}


def test_a_client_can_choose_its_own_opt_in_tools(env):
    """X-Devvy-AI-Allow (sent by the stdio bridge for the Claude extension and plugin) replaces the
    file's "allow" for that client; "enabled": false in the file still turns everything off."""
    c, tmp = env
    names = lambda h: {t["name"] for t in c.post("/mcp", json=rpc("tools/list"), headers=h).json()["result"]["tools"]}
    with_http = {**HDR, "X-Devvy-AI-Allow": "devvy_http_request, devvy_run_tool, nope"}
    assert "devvy_http_request" in names(with_http) and "devvy_run_workflow" not in names(with_http)
    # The client's choice does not leak to the next request without the header.
    assert "devvy_http_request" not in names(HDR)
    # The file allows it, but this client said no (an empty header).
    allow(tmp, "devvy_http_request", "devvy_run_workflow")
    none = {**HDR, "X-Devvy-AI-Allow": ""}
    assert not ({"devvy_http_request", "devvy_run_workflow"} & names(none))
    res, text = call(c, "devvy_run_workflow", {}, headers=none)
    assert res["isError"] and "this assistant's settings" in text
    # Batches use the header too.
    out = c.post("/mcp", json=[rpc("tools/list", id_=1)], headers=with_http).json()
    assert "devvy_http_request" in {t["name"] for t in out[0]["result"]["tools"]}
    # Writable areas likewise: X-Devvy-AI-Write replaces the file's "write" for that client.
    mock = {"name": "m", "endpoints": [{"path": "/a"}]}
    res, text = call(c, "devvy_mock_create", mock, headers={**HDR, "X-Devvy-AI-Write": ""})
    assert res["isError"] and "this assistant's settings" in text
    res, data_ = call(c, "devvy_mock_create", mock, headers={**HDR, "X-Devvy-AI-Write": "mocks, nope"})
    assert not res["isError"], data_
    res, text = call(c, "devvy_mock_create", mock)  # the file allows no writes
    assert res["isError"] and "devvy.ai.write" in text
    # The same choice reaches the authoring layer (ai_author.change) and the status tool.
    cols = {**HDR, "X-Devvy-AI-Write": "collections"}
    res, data_ = call(c, "devvy_collection_save", {"kind": "collection", "name": "Demo"}, headers=cols)
    assert not res["isError"], data_
    res, status = call(c, "devvy_engine_status", {}, headers=cols)
    assert status["ai"]["may_change"] == ["collections"], status
    allow(tmp, enabled=False)
    res, text = call(c, "devvy_pdf_text", {"path": "/x.pdf"}, headers=with_http)
    assert res["isError"] and "turned off" in text
    assert mcp_server.parse_allow(" devvy_run_workflow ,x,") == ["devvy_run_workflow"]
    assert mcp_server.parse_write("mocks,requests,secrets") == ["mocks", "requests"]


def test_settings_file_is_forgiving(env):
    _, tmp = env
    assert mcp_server.read_settings() == {"enabled": True, "allow": [], "write": [], "inline_limit_kb": 8}
    (tmp / "data").mkdir(exist_ok=True)
    (tmp / "data" / "ai-tools.json").write_text("[not json")
    assert mcp_server.read_settings() == {"enabled": True, "allow": [], "write": [], "inline_limit_kb": 8}
    (tmp / "data" / "ai-tools.json").write_text('{"allow": "devvy_http_request"}')
    assert mcp_server.read_settings()["allow"] == []


# ---- the catalogue tools, through the Node runner (studio: npm run build:runner) ----

def _runner_ready():
    from scheduling.execute import find_node, find_runner
    return find_node()["ok"] and find_runner() is not None


needs_runner = pytest.mark.skipif(not _runner_ready(), reason="needs Node.js 20+ and runner.mjs (cd studio && npm run build:runner)")


@needs_runner
def test_list_and_run_catalogue_tools(env):
    c, tmp = env
    res, found = call(c, "devvy_list_tools", {"query": "json to csv"})
    assert not res["isError"], found
    ids = [t["id"] for t in found["tools"]]
    assert "json-to-csv" in ids
    t = next(x for x in found["tools"] if x["id"] == "json-to-csv")
    assert t["inputs"] and t["inputs"][0]["kind"] == "text"
    res, out = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {t["inputs"][0]["id"]: '[{"a":1,"b":"x"},{"a":2,"b":"y"}]'}})
    assert not res["isError"], out
    assert out["text"][0]["value"].replace("\r\n", "\n").startswith("a,b\n1,x\n2,y")
    # A tool that makes a file: saved in the output folder.
    res, out = call(c, "devvy_run_tool", {"tool": "json-to-xlsx", "inputs": {"src": '[{"a":1}]'}})
    assert not res["isError"], out
    f = Path(out["files"][0]["path"])
    assert f.is_file() and f.suffix == ".xlsx" and (tmp / "data" / "ai-output") in f.parents
    # Mistakes come back as plain messages the model can act on.
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"nope": "1"}})
    assert res["isError"] and "has no text input" in text
    res, text = call(c, "devvy_run_tool", {"tool": "no-such-tool"})
    assert res["isError"] and "devvy_list_tools" in text
    res, text = call(c, "devvy_run_tool", {"tool": "csv-formatter", "files": {"file": [str(tmp / "missing.csv")]}})
    assert res["isError"] and "does not exist" in text
    # Desktop-only screens (a shell) are not runnable this way.
    res, text = call(c, "devvy_run_tool", {"tool": "shell-executor"})
    assert res["isError"]


def test_in_process_calls_carry_the_engine_key(monkeypatch, tmp_path):
    """As in the engine: the guard is middleware on the same app the tools call back into."""
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("DEVVY_ENGINE_KEY", KEY)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    from studio import studio_router
    app = FastAPI()
    app.include_router(studio_router, prefix="/api")
    app.add_middleware(EngineGuard, key=KEY, remote_mode=False, pairing_on=False)
    mcp_server.install(app)
    c = TestClient(app, base_url="http://127.0.0.1:5000")
    res, data = call(c, "devvy_mock_list")
    assert not res["isError"] and data == {"mocks": [], "tokens_saved_estimate": 0}
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "another")  # the tools' own calls are refused with a wrong key
    res, text = call(c, "devvy_mock_list")
    assert res["isError"] and "did not come from a Devvy app" in text


# ---- free for everyone ----

def test_mcp_works_without_a_licence(monkeypatch, tmp_path):
    """The MCP server is free: with the licence middleware on and no licence, it answers."""
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.delenv("DEVVY_EDITION_UNLOCKED", raising=False)
    from licensing import client as license_client, policy
    assert license_client.evaluate()["plan"] == "community"
    assert "mcp" in license_client.evaluate()["features"]
    assert policy.route_plan("/mcp") == "community"
    app = FastAPI()
    app.middleware("http")(license_client.enforce)
    assert mcp_server.install(app)
    client = TestClient(EngineGuard(app, key=KEY, remote_mode=False, pairing_on=False), base_url="http://127.0.0.1:5000")
    r = client.post("/mcp", json=rpc("tools/list"), headers=HDR)
    assert r.status_code == 200 and r.json()["result"]["tools"]
