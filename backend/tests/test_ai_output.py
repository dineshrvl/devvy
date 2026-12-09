"""Token saving for the local AI tools (ai_output.py): long results to files, devvy_read_output,
input_path, tokens_saved_estimate and the daily total in ai-usage.json."""
import base64
import io
import json
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import ai_output
import mcp_server
from engine_guard import EngineGuard

KEY = "k" * 40
HDR = {"X-Devvy-Key": KEY, "Accept": "application/json, text/event-stream"}


def rpc(method, params=None, id_=1):
    return {"jsonrpc": "2.0", "method": method, "id": id_, **({"params": params} if params is not None else {})}


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("APP_MODE", "desktop")
    for k in ("DEVVY_SCHEDULES_DB", "DATABASE_URL", "DEVVY_PUBLIC", "DEVVY_ENGINE_REMOTE", "DEVVY_ENGINE_KEY"):
        monkeypatch.delenv(k, raising=False)
    from studio import studio_router
    app = FastAPI()
    app.include_router(studio_router, prefix="/api")
    assert mcp_server.install(app)
    client = TestClient(EngineGuard(app, key=KEY, remote_mode=False, pairing_on=False), base_url="http://127.0.0.1:5000")
    return client, tmp_path


def settings(tmp_path, **kw):
    d = tmp_path / "data"
    d.mkdir(parents=True, exist_ok=True)
    (d / "ai-tools.json").write_text(json.dumps({"enabled": True, "allow": ["devvy_http_request"], "write": [], **kw}))


def call(client, name, args=None):
    r = client.post("/mcp", json=rpc("tools/call", {"name": name, "arguments": args or {}}), headers=HDR)
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    return res, (res.get("structuredContent") if not res["isError"] else res["content"][0]["text"])


def ok(client, name, args=None):
    res, data = call(client, name, args)
    assert not res["isError"], data
    return data


def _pdf(pages):
    """A PDF with one line of text per page (Helvetica), built by hand."""
    n = len(pages)
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [" + b" ".join(b"%d 0 R" % (4 + 2 * i) for i in range(n)) + b"] /Count %d >>" % n,
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for i, text in enumerate(pages):
        stream = f"BT /F1 10 Tf 40 720 Td ({text}) Tj ET".encode()
        objs.append(b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents %d 0 R /Resources << /Font << /F1 3 0 R >> >> >>" % (5 + 2 * i))
        objs.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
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


# ---- settings and summaries ----

def test_the_inline_limit_comes_from_ai_tools_json(env):
    _, tmp = env
    assert ai_output.inline_limit() == 8 * 1024
    settings(tmp, inlineLimitKB=2)
    assert ai_output.inline_limit() == 2048
    settings(tmp, inlineLimitKB=100000)
    assert ai_output.inline_limit() == ai_output.MAX_INLINE_KB * 1024
    settings(tmp, inlineLimitKB="lots")
    assert ai_output.inline_limit() == 8 * 1024
    settings(tmp, inlineLimitKB=0)
    assert ai_output.inline_limit() == 1024


def test_summaries_count_lines_rows_and_items():
    assert ai_output.summary("a,b\n1,2\n3,\"x\ny\"\n", "csv") == {"bytes": 16, "chars": 16, "lines": 4, "rows": 2}
    assert ai_output.summary("[1, 2, 3]", "json")["rows"] == 3
    assert ai_output.summary('{"tools": [1, 2], "n": 2}', "json")["items"] == {"tools": 2}
    assert ai_output.summary("x\ny", "txt", pages=7) == {"bytes": 3, "chars": 3, "lines": 2, "pages": 7}
    assert ai_output.ext_for("JSON") == ".json" and ai_output.ext_for(None, "text/csv; charset=utf-8") == ".csv"
    assert ai_output.ext_for("brainfuck") == ".txt"
    long = "\n".join(f"line {i}" for i in range(500))
    pv = ai_output.preview(long, 8192)
    assert pv.splitlines()[0] == "line 0" and len(pv.splitlines()) == ai_output.PREVIEW_LINES


# ---- long results go to files ----

def test_a_long_pdf_goes_to_a_file_and_is_read_by_pages(env):
    c, tmp = env
    settings(tmp, inlineLimitKB=1)
    f = tmp / "long.pdf"
    f.write_bytes(_pdf([f"Page {i} says " + "word " * 40 for i in range(1, 13)]))
    data = ok(c, "devvy_pdf_text", {"path": str(f)})
    assert "text" not in data
    out = data["output"]
    p = Path(out["path"])
    assert (tmp / "data" / "ai-output") in p.parents and p.suffix == ".txt"
    assert out["pages"] == 12 and out["lines"] >= 24 and "Page 1 says" in out["preview"]
    assert "devvy_read_output" in out["note"]
    assert data["tokens_saved_estimate"] > 0
    # Pages back, one range at a time.
    got = ok(c, "devvy_read_output", {"path": out["path"], "page": 3, "last_page": 4})
    assert got["pages"] == [3, 4] and got["total_pages"] == 12
    assert "Page 3 says" in got["text"] and "Page 4 says" in got["text"] and "Page 5" not in got["text"]
    assert got["tokens_saved_estimate"] == 0
    # A short PDF still comes back inline.
    settings(tmp)
    small = ok(c, "devvy_pdf_text", {"path": str(f), "first_page": 2, "last_page": 2})
    assert small["text"][0]["page"] == 2 and small["tokens_saved_estimate"] == 0


def test_a_long_http_body_goes_to_a_file(env, monkeypatch):
    c, tmp = env
    settings(tmp, inlineLimitKB=1)
    rows = [{"id": i, "name": f"user {i}"} for i in range(300)]
    body = json.dumps(rows).encode()
    sent = {}

    class R:
        def __init__(self, payload):
            self.payload = payload

        def json(self):
            return self.payload

    async def fake(method, path, **kw):
        sent.update(kw.get("json") or {})
        return R({"status": 200, "status_text": "OK", "url": "http://x/", "headers": [["Content-Type", "application/json"]],
                  "elapsed_ms": 3, "size": len(body), "body": base64.b64encode(body).decode()})
    monkeypatch.setattr(mcp_server, "engine_call", fake)
    data = ok(c, "devvy_http_request", {"url": "http://x/"})
    assert "body" not in data
    bf = data["body_file"]
    assert bf["path"].endswith(".json") and bf["rows"] == 300 and Path(bf["path"]).read_bytes() == body
    assert data["tokens_saved_estimate"] == (len(body) - len(bf["preview"])) // 4
    # Rows of a JSON array.
    got = ok(c, "devvy_read_output", {"path": bf["path"], "first_row": 11, "last_row": 12})
    assert json.loads(got["text"]) == rows[10:12] and got["total_rows"] == 300
    # The body can come from a file instead of the chat.
    src = tmp / "payload.json"
    src.write_text('{"hello": "world"}')
    data = ok(c, "devvy_http_request", {"url": "http://x/", "method": "POST", "input_path": str(src)})
    assert sent["body"] == '{"hello": "world"}'
    res, text = call(c, "devvy_http_request", {"url": "http://x/", "body": "a", "input_path": str(src)})
    assert res["isError"] and "not both" in text


def test_any_long_result_is_saved_whole(env, monkeypatch):
    c, tmp = env
    settings(tmp, inlineLimitKB=1)

    async def big(a):
        return {"items": [{"n": i, "text": "x" * 50} for i in range(100)], "total": 100}
    monkeypatch.setitem(mcp_server.TOOLS, "devvy_fake_list", {**mcp_server.TOOLS["devvy_mock_list"], "name": "devvy_fake_list", "handler": big})
    data = ok(c, "devvy_fake_list")
    rf = data["result_file"]
    assert rf["items"] == {"items": 100} and rf["fields"] == {"total": 100}
    whole = json.loads(Path(rf["path"]).read_text())
    assert len(whole["items"]) == 100
    assert data["tokens_saved_estimate"] > 1000
    # Read it by lines.
    got = ok(c, "devvy_read_output", {"path": rf["path"], "offset": 0, "limit": 3})
    assert got["lines"] == [1, 3] and got["next_offset"] == 3 and got["text"].startswith("{")


# ---- devvy_read_output reads only Devvy's output folder ----

def test_read_output_stays_in_the_output_folder(env):
    c, tmp = env
    data = tmp / "data"
    (data / "ai-output" / "x").mkdir(parents=True)
    (data / "engine.json").write_text('{"key": "s3cret"}')
    outside = tmp / "notes.txt"
    outside.write_text("hello")
    for p in (str(outside), str(data / "engine.json"), str(data / "ai-output" / "x" / ".." / ".." / "engine.json"), "relative.txt"):
        res, text = call(c, "devvy_read_output", {"path": p})
        assert res["isError"] and "s3cret" not in text, p
    link = data / "ai-output" / "x" / "link.txt"
    link.symlink_to(data / "engine.json")
    res, text = call(c, "devvy_read_output", {"path": str(link)})
    assert res["isError"] and "output folder" in text
    csvf = data / "ai-output" / "x" / "t.csv"
    csvf.write_text("a,b\n1,2\n3,4\n5,6\n")
    got = ok(c, "devvy_read_output", {"path": str(csvf), "first_row": 2, "last_row": 3})
    assert got["text"] == "a,b\n3,4\n5,6\n" and got["total_rows"] == 3
    got = ok(c, "devvy_read_output", {"path": str(csvf), "max_chars": 100, "limit": 1, "offset": 1})
    assert got["text"] == "1,2\n" and got["total_lines"] == 4
    res, text = call(c, "devvy_read_output", {"path": str(csvf), "page": 1})
    assert res["isError"] and "no pages" in text
    (data / "ai-output" / "x" / "b.bin").write_bytes(b"\x00\x01binary")
    res, text = call(c, "devvy_read_output", {"path": str(data / "ai-output" / "x" / "b.bin")})
    assert res["isError"] and "not a text file" in text


def test_input_path_follows_the_read_rules(env):
    c, tmp = env
    data = tmp / "data"
    data.mkdir(exist_ok=True)
    (data / "engine.json").write_text('{"key": "s3cret"}')
    with pytest.raises(mcp_server.ToolFailure, match="data folder"):
        ai_output.read_text(str(data / "engine.json"))
    with pytest.raises(mcp_server.ToolFailure, match="absolute"):
        ai_output.read_text("rel.txt")
    b = tmp / "bin.dat"
    b.write_bytes(b"\x00\x00\x00")
    with pytest.raises(mcp_server.ToolFailure, match="not a text file"):
        ai_output.read_text(str(b))
    (data / "ai-output" / "r").mkdir(parents=True)
    (data / "ai-output" / "r" / "ok.csv").write_text("﻿a,b\n")
    st = ai_output.begin_call()
    assert ai_output.read_text(str(data / "ai-output" / "r" / "ok.csv")) == "a,b\n"
    assert st["kept"] == 4


def test_every_result_says_what_it_saved_and_the_day_adds_up(env):
    c, tmp = env
    settings(tmp, inlineLimitKB=1)
    f = tmp / "long.pdf"
    f.write_bytes(_pdf(["word " * 60 for _ in range(6)]))
    first = ok(c, "devvy_pdf_text", {"path": str(f)})["tokens_saved_estimate"]
    second = ok(c, "devvy_pdf_text", {"path": str(f)})["tokens_saved_estimate"]
    assert first > 0 and second == first
    assert ok(c, "devvy_mock_list")["tokens_saved_estimate"] == 0
    u = json.loads((tmp / "data" / "ai-usage.json").read_text())
    today = u["days"][ai_output.today()]
    assert today == {"tokens_saved": first + second, "calls": 3, "files": 2}
    assert ai_output.usage_today()["tokens_saved"] == first + second
    # Old days are dropped; an unreadable file starts again.
    (tmp / "data" / "ai-usage.json").write_text(json.dumps({"days": {f"2000-01-{d:02d}": {"tokens_saved": 1} for d in range(1, 29)} | {f"2000-02-{d:02d}": {"tokens_saved": 1} for d in range(1, 29)} | {f"2000-03-{d:02d}": {"tokens_saved": 1} for d in range(1, 29)}}))
    ai_output.record(5)
    days = json.loads((tmp / "data" / "ai-usage.json").read_text())["days"]
    assert len(days) == ai_output.USAGE_KEEP_DAYS and ai_output.today() in days
    (tmp / "data" / "ai-usage.json").write_text("{broken")
    assert ai_output.record(7)["tokens_saved"] == 7


def test_read_output_is_listed_read_only(env):
    c, _ = env
    tools = {t["name"]: t for t in c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"]}
    t = tools["devvy_read_output"]
    assert t["annotations"]["readOnlyHint"] is True and t["annotations"]["destructiveHint"] is False
    assert "input_path" in tools["devvy_run_tool"]["inputSchema"]["properties"]
    assert "input_path" in tools["devvy_open_tool"]["inputSchema"]["properties"]


# ---- catalogue tools, through the Node runner ----

def _runner_ready():
    from scheduling.execute import find_node, find_runner
    return find_node()["ok"] and find_runner() is not None


@pytest.mark.skipif(not _runner_ready(), reason="needs Node.js 20+ and runner.mjs (cd studio && npm run build:runner)")
def test_catalogue_results_chain_through_paths(env):
    c, tmp = env
    settings(tmp, inlineLimitKB=1)
    rows = [{"id": i, "name": f"name {i}", "city": "Chennai"} for i in range(200)]
    src = tmp / "rows.json"
    src.write_text(json.dumps(rows))
    # JSON from a file to CSV: the CSV goes to a file, only a preview comes back.
    data = ok(c, "devvy_run_tool", {"tool": "json-to-csv", "input_path": str(src)})
    part = data["text"][0]
    assert "value" not in part
    out = part["output"]
    assert out["path"].endswith(".csv") and out["rows"] == 200 and out["preview"].startswith("id,name,city")
    assert data["tokens_saved_estimate"] >= (len(src.read_text()) + out["chars"] - len(out["preview"])) // 4 - 1
    # ...and straight into the next tool, without passing through the chat.
    back = ok(c, "devvy_run_tool", {"tool": "csv-to-json", "input_paths": {"src": out["path"]}})
    whole = json.loads(Path(back["text"][0]["output"]["path"]).read_text())
    assert len(whole) == 200 and str(whole[5]["id"]) == "5"
    # Rows of the CSV.
    got = ok(c, "devvy_read_output", {"path": out["path"], "first_row": 1, "last_row": 2})
    assert got["text"].replace("\r", "").splitlines() == ["id,name,city", "0,name 0,Chennai", "1,name 1,Chennai"]
    # Mistakes.
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "inputs": {"src": "[]"}, "input_paths": {"src": str(src)}})
    assert res["isError"] and "not both" in text
    res, text = call(c, "devvy_run_tool", {"tool": "json-to-csv", "input_path": str(tmp / "data" / "ai-tools.json")})
    assert res["isError"] and "data folder" in text
    # A short result stays inline, and no empty folder is left behind.
    settings(tmp)
    before = set((tmp / "data" / "ai-output").iterdir())
    data = ok(c, "devvy_run_tool", {"tool": "json-minifier", "inputs": {"src": '{ "a" : 1 }'}})
    assert data["text"][0]["value"] == '{"a":1}' and "files" not in data
    assert set((tmp / "data" / "ai-output").iterdir()) == before
    # Parts each short but long together: the whole result goes to a file (the run's empty folder is gone).
    settings(tmp, inlineLimitKB=1)
    src = json.dumps({"k": "v" * 900})
    data = ok(c, "devvy_run_tool", {"tool": "json-minifier", "inputs": {"src": src}})
    whole = json.loads(Path(data["result_file"]["path"]).read_text())
    assert whole["text"][0]["value"] == src.replace(" ", "")
    # Many search matches: a short list here, the details in a file.
    settings(tmp, inlineLimitKB=1)
    found = ok(c, "devvy_list_tools", {"query": "json", "limit": 30})
    assert found["tools"][0]["id"] and "details_file" in found
    details = json.loads(Path(found["details_file"]["path"]).read_text())
    assert {t["id"] for t in details} == {t["id"] for t in found["tools"]} and "options" in details[0]
