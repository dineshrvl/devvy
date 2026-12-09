"""Devvy's AI tools, part 2 (ai_author.py, ai_host.py): authoring and controlling Devvy, each tool allowed,
refused and undone, with the engine as the owner and with a stand-in for the VS Code extension."""
import json
import re
import socket
import threading
import time
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import ai_author
import ai_host
import mcp_server
from engine_guard import EngineGuard

KEY = "k" * 40
HDR = {"X-Devvy-Key": KEY, "Accept": "application/json, text/event-stream"}
STUDIO = Path(__file__).resolve().parents[2] / "studio"


def rpc(method, params=None, id_=1):
    return {"jsonrpc": "2.0", "method": method, "id": id_, **({"params": params} if params is not None else {})}


def _app():
    from collections_routes import router as collections_router
    from studio import studio_router
    app = FastAPI()
    app.include_router(collections_router, prefix="/api")
    app.include_router(studio_router, prefix="/api")
    assert mcp_server.install(app)
    return app


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("APP_MODE", "desktop")
    for k in ("DEVVY_SCHEDULES_DB", "DATABASE_URL", "DEVVY_PUBLIC", "DEVVY_ENGINE_REMOTE", "DEVVY_ENGINE_KEY"):
        monkeypatch.delenv(k, raising=False)
    ai_host.reset_for_tests()
    client = TestClient(EngineGuard(_app(), key=KEY, remote_mode=False, pairing_on=False), base_url="http://127.0.0.1:5000")
    yield client, tmp_path
    ai_host.reset_for_tests()


def call(client, name, args=None):
    r = client.post("/mcp", json=rpc("tools/call", {"name": name, "arguments": args or {}}), headers=HDR)
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    return res, (res.get("structuredContent") if not res["isError"] else res["content"][0]["text"])


def ok(client, name, args=None):
    res, data = call(client, name, args)
    assert not res["isError"], data
    return data


def refused(client, name, args, words):
    res, text = call(client, name, args)
    assert res["isError"], text
    assert re.search(words, text, re.I), text
    return text


def allow(tmp, write=(), tools=()):
    d = tmp / "data"
    d.mkdir(parents=True, exist_ok=True)
    (d / "ai-tools.json").write_text(json.dumps({"enabled": True, "allow": list(tools), "write": list(write)}))


class FakeHost:
    """Stands in for the Devvy extension (extension/src/aiHost.ts): answers the engine's jobs from memory."""

    def __init__(self):
        self.store = {}   # area -> {(kind, id): value}
        self.ui = []      # (action, params)
        self.stop = False
        self.t = threading.Thread(target=self.run, daemon=True)
        self.t.start()
        until(ai_host.connected)

    def records(self, area):
        return self.store.setdefault(area, {})

    def answer(self, action, p):
        if action == "records.list":
            return [{"kind": k, "id": i, "value": v} for (k, i), v in self.records(p["area"]).items()]
        if action == "records.get":
            return self.records(p["area"]).get((p["kind"], p["id"]))
        if action == "records.put":
            for op in p["ops"]:
                if op["value"] is None:
                    self.records(p["area"]).pop((op["kind"], op["id"]), None)
                else:
                    self.records(p["area"])[(op["kind"], op["id"])] = op["value"]
            return {"updated": int(time.time() * 1000)}
        if action == "status":
            return {"vscode": "test"}
        self.ui.append((action, p))
        if p.get("tool") == "no-such-tool":
            raise RuntimeError('Devvy has no tool called "no-such-tool".')
        return {"tab": p.get("tool") or p.get("kind") or "result"}

    def run(self):
        while not self.stop:
            for job in ai_host._poll_blocking("fakehost01", True, "test", 0.2):
                try:
                    ai_host._reply("fakehost01", job["id"], True, json.loads(json.dumps(self.answer(job["action"], job["params"]))), None)
                except Exception as e:
                    ai_host._reply("fakehost01", job["id"], False, None, str(e))

    def close(self):
        self.stop = True
        self.t.join(2)
        ai_host.reset_for_tests()


def until(fn, s=5.0):
    end = time.time() + s
    while time.time() < end:
        if fn():
            return
        time.sleep(0.02)
    raise AssertionError("timed out")


@pytest.fixture
def host(env):
    h = FakeHost()
    yield h
    h.close()


# ---- the tool list ----

def test_tools_are_listed_with_annotations(env):
    c, tmp = env
    tools = {t["name"]: t for t in c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"]}
    for name in ("devvy_collection_save", "devvy_request_save", "devvy_variable_set", "devvy_workflow_save", "devvy_mock_update",
                 "devvy_my_tool_save", "devvy_open_tool", "devvy_open_saved", "devvy_show_result", "devvy_engine_status",
                 "devvy_undo_last", "devvy_requests", "devvy_variables", "devvy_workflows", "devvy_my_tools"):
        assert name in tools, name
        assert "area" not in tools[name]
    for name in ("devvy_collection_delete", "devvy_request_delete", "devvy_variable_delete", "devvy_workflow_delete",
                 "devvy_my_tool_delete", "devvy_mock_delete"):
        t = tools[name]
        assert t["annotations"]["destructiveHint"] is True, name
        assert "confirm" in t["inputSchema"]["required"], name
    for name in ("devvy_requests", "devvy_variables", "devvy_workflows", "devvy_my_tools", "devvy_engine_status"):
        assert tools[name]["annotations"]["readOnlyHint"] is True
    assert tools["devvy_request_save"]["annotations"]["readOnlyHint"] is False
    # Running a saved request is opt-in, like devvy_http_request.
    assert "devvy_run_request" not in tools
    allow(tmp, tools=["devvy_run_request"])
    tools = {t["name"] for t in c.post("/mcp", json=rpc("tools/list"), headers=HDR).json()["result"]["tools"]}
    assert "devvy_run_request" in tools


def test_every_write_tool_is_refused_until_its_area_is_allowed(env):
    c, tmp = env
    writes = {n: t["area"] for n, t in mcp_server.TOOLS.items() if t["area"]}
    assert set(writes.values()) == set(ai_author.AREAS) == set(mcp_server.WRITE_AREAS)
    for name, area in writes.items():
        text = refused(c, name, {}, r"off until the user allows it")
        assert f'"{area}"' in text and "devvy.ai.write" in text and "Let AI Make Changes" in text and "\n" not in text, text
    # Allowing one area does not allow another.
    allow(tmp, write=["collections"])
    refused(c, "devvy_workflow_save", {"workflow": {"name": "x", "steps": []}}, "devvy.ai.write")
    assert mcp_server.read_settings()["write"] == ["collections"]
    allow(tmp, write=["collections", "everything", 3])
    assert mcp_server.read_settings()["write"] == ["collections"]


# ---- Collections, owned by the engine (desktop app, no VS Code) ----

def test_collections_through_the_engine_with_undo(env):
    c, tmp = env
    allow(tmp, write=["collections"])
    col = ok(c, "devvy_collection_save", {"kind": "collection", "name": "Demo"})["collection"]
    fol = ok(c, "devvy_collection_save", {"kind": "folder", "name": "JSON", "collection_id": col["id"]})["folder"]
    item = ok(c, "devvy_collection_save", {"kind": "item", "name": "Pretty", "collection_id": col["id"], "folder_id": fol["id"],
                                          "mode": "json-formatter", "tool_id": "json-tools", "inputs": {"src": '{"a":1}'}})["item"]
    assert item["tool_data"]["format"] == "devvy.tab" and item["tool_data"]["values"]["json-formatter"]["input"]["src"] == '{"a":1}'
    # The engine's own routes (what the desktop app reads) have them.
    listed = c.get(f"/api/saved-items/list/{col['id']}", headers=HDR).json()["items"]
    assert [i["name"] for i in listed] == ["Pretty"]
    assert ok(c, "devvy_collections", {"collection_id": col["id"]})["items"][0]["folder_id"] == fol["id"]
    # Places are checked.
    refused(c, "devvy_collection_save", {"kind": "item", "name": "x", "collection_id": "nope", "mode": "a"}, "collection_id")
    refused(c, "devvy_collection_save", {"kind": "folder", "id": fol["id"], "name": "JSON", "collection_id": col["id"], "parent_folder_id": fol["id"]}, "inside itself")
    refused(c, "devvy_collection_save", {"kind": "collection", "name": "  "}, "needs a name")
    # Deleting needs confirm, and takes the folder's items with it.
    refused(c, "devvy_collection_delete", {"kind": "folder", "id": fol["id"], "confirm": False}, "confirm: true")
    gone = ok(c, "devvy_collection_delete", {"kind": "folder", "id": fol["id"], "confirm": True})
    assert gone["deleted"]["items"] == 1
    assert c.get(f"/api/saved-items/list/{col['id']}", headers=HDR).json()["items"] == []
    # Undo puts the folder and its item back, with the same ids.
    assert ok(c, "devvy_undo_last", {"preview": True})["would_undo"][0]["summary"] == 'Deleted folder "JSON"'
    assert ok(c, "devvy_undo_last")["undone"][0]["area"] == "collections"
    assert [i["id"] for i in c.get(f"/api/saved-items/list/{col['id']}", headers=HDR).json()["items"]] == [item["id"]]
    # A record the user changed since is left alone.
    c.put(f"/api/collections/{col['id']}/name", json={"name": "Mine now"}, headers=HDR)
    ok(c, "devvy_undo_last")  # the item
    ok(c, "devvy_undo_last")  # the folder
    out = ok(c, "devvy_undo_last")  # the collection, renamed by the user since
    assert out["undone"] == [] and "changed since" in out["not_undone"][0]["reason"]
    assert [x["name"] for x in ok(c, "devvy_collections")["collections"]] == ["Mine now"]
    assert ok(c, "devvy_undo_last")["note"] == "There is nothing to undo."


def test_the_undo_journal_is_private(env):
    c, tmp = env
    allow(tmp, write=["collections"])
    ok(c, "devvy_collection_save", {"kind": "collection", "name": "Demo"})
    p = tmp / "data" / "ai-undo.json"
    assert p.exists() and (p.stat().st_mode & 0o777) == 0o600
    refused(c, "devvy_pdf_text", {"path": str(p)}, "data folder")


def test_saved_requests_variables_and_my_tools_need_the_editor(env):
    c, tmp = env
    allow(tmp, write=list(ai_author.AREAS))
    for name, args in (("devvy_request_save", {"name": "x", "url": "https://a.test"}), ("devvy_variable_set", {"environment": "local", "key": "a", "value": "b"}),
                       ("devvy_my_tool_save", {"name": "x", "code": "return input"}), ("devvy_requests", {}), ("devvy_variables", {})):
        refused(c, name, args, "VS Code with the Devvy extension")
    refused(c, "devvy_open_tool", {"tool": "json-formatter"}, "VS Code with the Devvy extension")


# ---- through the editor (the extension's stand-in) ----

def test_collections_go_to_the_editor_when_it_is_connected(env, host):
    c, tmp = env
    allow(tmp, write=["collections"])
    col = ok(c, "devvy_collection_save", {"kind": "collection", "name": "In VS Code"})["collection"]
    assert host.records("collections")[("collection", col["id"])]["name"] == "In VS Code"
    assert c.get("/api/collections/list", headers=HDR).json()["collections"] == []  # not behind VS Code's back
    assert [x["name"] for x in ok(c, "devvy_collections")["collections"]] == ["In VS Code"]
    ok(c, "devvy_undo_last")
    assert host.records("collections") == {}


def test_saved_requests(env, host):
    c, tmp = env
    allow(tmp, write=["requests"])
    folder = ok(c, "devvy_request_save", {"kind": "folder", "name": "Orders"})["folder"]
    r = ok(c, "devvy_request_save", {"name": "List orders", "method": "GET", "url": "{{baseUrl}}/orders", "folder_id": folder["id"],
                                     "headers": {"Authorization": "Bearer {{token}}", "Accept": "application/json"}})["request"]
    assert r["folder_id"] == folder["id"] and r["method"] == "GET"
    stored = host.records("requests")[("request", r["id"])]
    assert stored["folderId"] == folder["id"] and stored["request"]["url"] == "{{baseUrl}}/orders"
    assert stored["request"]["preScript"] == "" and stored["request"]["authType"] == "none"
    assert [h["key"] for h in stored["request"]["headers"]] == ["Authorization", "Accept"]
    refused(c, "devvy_request_save", {"name": "x", "url": "file:///etc/passwd"}, "must start with")
    refused(c, "devvy_request_save", {"name": "x", "url": "https://a.test", "folder_id": "nope"}, "No folder")
    refused(c, "devvy_request_save", {"name": "x", "url": "https://a.test", "preScript": "x"}, "Unknown argument")
    # Reading hides credentials.
    host.records("requests")[("request", "abc123")] = {"id": "abc123", "name": "Secret", "folderId": None,
                                                        "request": {"url": "https://a.test", "headers": [{"key": "Authorization", "value": "Bearer abcdefgh12345"}]}}
    res, one = call(c, "devvy_requests", {"id": "abc123"})
    assert "abcdefgh12345" not in res["content"][0]["text"]
    assert {x["name"] for x in ok(c, "devvy_requests")["requests"]} == {"List orders", "Secret"}
    # Changing one keeps the rest of it.
    ok(c, "devvy_request_save", {"id": r["id"], "method": "POST", "body_type": "json", "body": '{"items": []}'})
    st = host.records("requests")[("request", r["id"])]["request"]
    assert st["method"] == "POST" and st["url"] == "{{baseUrl}}/orders" and st["bodyContent"] == '{"items": []}'
    # Deleting the folder takes its request; undo brings both back.
    refused(c, "devvy_request_delete", {"kind": "folder", "id": folder["id"]}, '"confirm" is required')
    assert ok(c, "devvy_request_delete", {"kind": "folder", "id": folder["id"], "confirm": True})["deleted"]["requests"] == 1
    assert ("request", r["id"]) not in host.records("requests")
    ok(c, "devvy_undo_last")
    assert host.records("requests")[("request", r["id"])]["request"]["method"] == "POST"
    ok(c, "devvy_undo_last")  # the change to POST
    assert host.records("requests")[("request", r["id"])]["request"]["method"] == "GET"


def test_variables_never_carry_secret_values(env, host):
    c, tmp = env
    allow(tmp, write=["variables"])
    host.records("variables")[("env", "default")] = {"id": "default", "name": "Default", "active": True}
    host.records("variables")[("var", "default/apiKey")] = {"key": "apiKey", "value": "", "secret": True, "sid": "v.1", "stored": "keychain"}
    host.records("variables")[("var", "default/legacy")] = {"key": "legacy", "value": "plain-secret-xyz", "secret": True}
    refused(c, "devvy_variable_set", {"environment": "local", "key": "baseUrl", "value": "http://localhost:4000"}, "create_environment")
    out = ok(c, "devvy_variable_set", {"environment": "local", "key": "baseUrl", "value": "http://localhost:4000", "create_environment": True})
    env_id = out["environment"]["id"]
    assert host.records("variables")[("var", f"{env_id}/baseUrl")] == {"key": "baseUrl", "value": "http://localhost:4000"}
    # A secret is only ever added empty, for the user to fill in.
    refused(c, "devvy_variable_set", {"environment": "local", "key": "token", "secret": True, "value": "abc"}, "leave value out")
    ok(c, "devvy_variable_set", {"environment": "local", "key": "token", "secret": True})
    assert host.records("variables")[("var", f"{env_id}/token")] == {"key": "token", "value": "", "secret": True}
    refused(c, "devvy_variable_set", {"environment": "Default", "key": "apiKey", "value": "x"}, "secret variable")
    refused(c, "devvy_variable_set", {"environment": "Default", "key": "apiKey", "secret": True}, "already exists")
    res, data = call(c, "devvy_variables", {})
    assert "plain-secret-xyz" not in res["content"][0]["text"]
    dflt = next(e for e in data["environments"] if e["name"] == "Default")
    assert dflt["active"] and {v["key"]: v["filled"] for v in dflt["variables"]} == {"apiKey": True, "legacy": True}
    refused(c, "devvy_variable_delete", {"environment": "Default", "key": "legacy", "confirm": True}, "secret with a value")
    refused(c, "devvy_variable_delete", {"environment": "Default", "confirm": True}, "secrets? with a value|are secrets")
    # The empty secret the AI added can go again; undo puts it back.
    ok(c, "devvy_variable_delete", {"environment": "local", "key": "token", "confirm": True})
    ok(c, "devvy_undo_last")
    assert ("var", f"{env_id}/token") in host.records("variables")
    # Undo of the first change removes the environment it created too.
    ok(c, "devvy_undo_last", {"count": 2})
    assert ("env", env_id) not in host.records("variables") and ("var", f"{env_id}/baseUrl") not in host.records("variables")
    assert "plain-secret-xyz" not in (tmp / "data" / "ai-undo.json").read_text()


WF = {"name": "Clean CSV", "steps": [
    {"id": "csv", "kind": "input", "name": "CSV", "settings": {"type": "text"}},
    {"id": "clean", "kind": "tool", "settings": {"tool": "csv-cleaner"}, "inputs": {"src": "{{inputs.csv}}"}},
    {"id": "out", "kind": "output"}],
    "edges": [{"from": {"step": "csv", "port": "value"}, "to": {"step": "clean", "port": "src"}},
              {"from": {"step": "clean", "port": "output"}, "to": {"step": "out", "port": "value"}}]}


def test_workflows_are_checked_against_the_model(env):
    c, tmp = env
    allow(tmp, write=["workflows"])
    bad = [
        ({**WF, "steps": [{"id": "a", "kind": "teleport"}]}, "must be one of"),
        ({**WF, "steps": [{"id": "1bad", "kind": "input"}]}, "expected form"),
        ({**WF, "steps": [{"id": "a", "kind": "input"}, {"id": "a", "kind": "output"}], "edges": []}, "unique"),
        ({**WF, "edges": [{"from": {"step": "csv", "port": "v"}, "to": {"step": "ghost", "port": "x"}}]}, "not in the workflow"),
        ({**WF, "edges": WF["edges"] + [{"from": {"step": "out", "port": "v"}, "to": {"step": "csv", "port": "x"}}]}, "cycle"),
        ({**WF, "steps": [{"id": "t", "kind": "tool", "settings": {}}], "edges": []}, "settings.tool"),
        ({**WF, "steps": [{"id": "t", "kind": "input", "body": {"steps": []}}], "edges": []}, "only foreach"),
        ({**WF, "allowSecrets": True}, "Unknown argument"),
        ({**WF, "steps": [{"id": "x", "kind": "input", "pinned": {"a": 1}}], "edges": []}, "Unknown argument"),
    ]
    for wf, words in bad:
        refused(c, "devvy_workflow_save", {"workflow": wf}, words)
    out = ok(c, "devvy_workflow_save", {"workflow": WF})["workflow"]
    assert out["needs_review"] and out["steps"] == 3
    # Without VS Code, the engine's saved data (what devvy_run_workflow and the desktop app read).
    stored = mcp_server._workflows()
    assert [w["id"] for w in stored] == [out["id"]] and stored[0]["needsReview"] is True and "allowSecrets" not in stored[0]
    got = ok(c, "devvy_workflows", {"id": out["id"]})
    assert [s["id"] for s in got["steps"]] == ["csv", "clean", "out"]
    assert "tool" in ok(c, "devvy_workflows")["step_kinds"]
    # A change keeps the user's own permission; the AI never grants it.
    ai_author.ENGINE._wf_put([{"kind": "workflow", "id": out["id"], "value": {**stored[0], "allowSecrets": True}}])
    ok(c, "devvy_workflow_save", {"workflow": {**WF, "id": out["id"], "name": "Clean CSV 2"}})
    assert mcp_server._workflows()[0]["allowSecrets"] is True and mcp_server._workflows()[0]["name"] == "Clean CSV 2"
    refused(c, "devvy_workflow_delete", {"id": out["id"], "confirm": False}, "confirm")
    ok(c, "devvy_workflow_delete", {"id": out["id"], "confirm": True})
    assert mcp_server._workflows() == []
    ok(c, "devvy_undo_last")
    assert mcp_server._workflows()[0]["name"] == "Clean CSV 2"


def test_workflows_through_the_editor_reach_the_engine_too(env, host):
    c, tmp = env
    allow(tmp, write=["workflows"])
    out = ok(c, "devvy_workflow_save", {"workflow": WF})["workflow"]
    assert host.records("workflows")[("workflow", out["id"])]["name"] == "Clean CSV"
    assert [w["id"] for w in mcp_server._workflows()] == [out["id"]]
    ok(c, "devvy_undo_last")
    assert host.records("workflows") == {} and mcp_server._workflows() == []


def test_workflow_step_kinds_match_the_app():
    if not (STUDIO / "src" / "workflows" / "steps").is_dir():
        pytest.skip("no studio checkout")
    kinds = []
    for f in sorted((STUDIO / "src" / "workflows" / "steps").glob("*.ts")):
        if not f.name.endswith(".test.ts"):
            kinds += re.findall(r"^\s*kind: '([^']+)', label: '", f.read_text(), re.M)
    assert sorted(kinds) == sorted(ai_author.WORKFLOW_STEP_KINDS)
    model = (STUDIO / "src" / "workflows" / "model.ts").read_text()
    assert "export const STEP_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;" in model


def test_mocks_update_delete_and_undo(env):
    c, tmp = env
    allow(tmp, write=["mocks"])
    m = ok(c, "devvy_mock_create", {"name": "Orders", "endpoints": [{"path": "/orders", "body": "[1,2,3]"}]})
    assert ok(c, "devvy_mock_update", {"id": m["id"], "name": "Orders v2", "endpoints": [{"path": "/orders", "body": "[1]"}]})["name"] == "Orders v2"
    assert c.get(f"/api/studio/mock/{m['id']}/orders").json() == [1]
    refused(c, "devvy_mock_update", {"id": "0" * 20}, "No such mock")
    ok(c, "devvy_undo_last")
    assert c.get(f"/api/studio/mock/{m['id']}/orders").json() == [1, 2, 3]
    ok(c, "devvy_mock_delete", {"id": m["id"], "confirm": True})
    assert ok(c, "devvy_mock_list")["mocks"] == []
    ok(c, "devvy_undo_last")
    (back,) = ok(c, "devvy_mock_list")["mocks"]
    assert back["name"] == "Orders" and back["id"] != m["id"]
    # The create: the mock it made came back under a new id, so that record is not the one it made: left alone.
    assert "changed since" in ok(c, "devvy_undo_last")["not_undone"][0]["reason"]
    assert [x["name"] for x in ok(c, "devvy_mock_list")["mocks"]] == ["Orders"]
    # Routes need an engine whose Mock API has rules; this one says so and keeps nothing.
    has_rules = hasattr(__import__("mockapi.core", fromlist=["Route"]), "Route")
    res, text = call(c, "devvy_mock_create", {"name": "R", "routes": [{"path": "/x", "responses": [{"status": 200, "default": True}]}]})
    if not has_rules:
        assert res["isError"] and "no response rules" in text
        assert all(x["name"] != "R" for x in ok(c, "devvy_mock_list")["mocks"])


def test_my_tools(env, host):
    c, tmp = env
    allow(tmp, write=["my_tools"])
    refused(c, "devvy_my_tool_save", {"name": "Up", "kind": "script"}, "needs code")
    refused(c, "devvy_my_tool_save", {"name": "W", "kind": "webapp", "webapp": {"url": "http://evil.test"}}, "https://")
    refused(c, "devvy_my_tool_save", {"name": "H", "kind": "http", "http": {"url": "ftp://x"}}, "must start with")
    refused(c, "devvy_my_tool_save", {"name": "U", "code": "x", "allowNetwork": True}, "Unknown argument")
    t = ok(c, "devvy_my_tool_save", {"name": "Upper", "code": "return input.toUpperCase()", "options": [{"id": "trim", "label": "Trim", "kind": "toggle"}]})["tool"]
    rec = host.records("my_tools")[("tool", t["id"])]
    assert rec["code"] == "return input.toUpperCase()" and "allowSecrets" not in rec and rec["kind"] == "script"
    h = ok(c, "devvy_my_tool_save", {"name": "Lookup", "kind": "http", "http": {"url": "https://api.test/{{input}}", "headers": {"X": "1"}}})["tool"]
    assert host.records("my_tools")[("tool", h["id"])]["http"]["headers"] == [{"name": "X", "value": "1"}]
    assert {x["name"] for x in ok(c, "devvy_my_tools")["tools"]} == {"Upper", "Lookup"}
    assert ok(c, "devvy_my_tools", {"id": t["id"]})["code"] == "return input.toUpperCase()"
    ok(c, "devvy_my_tool_delete", {"id": t["id"], "confirm": True})
    assert ("tool", t["id"]) not in host.records("my_tools")
    ok(c, "devvy_undo_last")
    assert ("tool", t["id"]) in host.records("my_tools")


# ---- control ----

def test_open_and_show_in_the_editor(env, host):
    c, tmp = env
    assert ok(c, "devvy_open_tool", {"tool": "json-formatter", "input": '{"a":1}', "options": {"indent": 4}})["opened"] == {"tab": "json-formatter"}
    assert host.ui[-1] == ("ui.openTool", {"tool": "json-formatter", "input": '{"a":1}', "options": {"indent": 4}})
    refused(c, "devvy_open_tool", {"tool": "no-such-tool"}, "no tool called")
    refused(c, "devvy_open_tool", {"tool": "../etc"}, "expected form")
    ok(c, "devvy_open_saved", {"kind": "request", "id": "abc"})
    assert host.ui[-1] == ("ui.openSaved", {"kind": "request", "id": "abc"})
    ok(c, "devvy_show_result", {"text": "hello", "language": "json", "title": "Result"})
    refused(c, "devvy_show_result", {}, "text or path")
    outside = tmp / "secret.txt"
    outside.write_text("x")
    refused(c, "devvy_show_result", {"path": str(outside)}, "output folder")
    refused(c, "devvy_show_result", {"path": str(tmp / "data" / "ai-output" / ".." / "ai-tools.json")}, "output folder")
    out = mcp_server.output_dir() / "r.txt"
    out.write_text("done")
    ok(c, "devvy_show_result", {"path": str(out)})
    assert host.ui[-1][1]["path"] == str(out.resolve())


def test_engine_status(env, host):
    c, tmp = env
    allow(tmp, write=["requests"], tools=["devvy_run_request"])
    s = ok(c, "devvy_engine_status")
    assert s["editor"]["connected"] and s["editor"]["vscode"] == {"vscode": "test"}
    assert s["ai"]["may_change"] == ["requests"] and "workflows" in s["ai"]["read_only"] and s["ai"]["allowed_tools"] == ["devvy_run_request"]
    assert s["engine"]["uptime_s"] >= 0 and "undo" in s


def test_the_host_channel_is_for_the_extension_only(env):
    c, _ = env
    body = {"client": "abcdefgh12", "focused": True, "wait": 0}
    assert c.post("/api/ai/host/poll", json=body).status_code == 401  # the engine key
    assert c.post("/api/ai/host/poll", json=body, headers={**HDR, "Origin": "https://evil.test"}).status_code == 403
    assert c.post("/api/ai/host/poll", json=body, headers={**HDR, "Origin": "vscode-webview://abc"}).status_code == 403
    assert c.post("/api/ai/host/poll", json={"client": "a/b"}, headers=HDR).status_code == 400
    assert c.post("/api/ai/host/poll", json=body, headers=HDR).json() == {"jobs": []}
    assert ai_host.connected()
    assert c.post("/api/ai/host/reply", json={"client": "abcdefgh12", "id": "nope", "ok": True}, headers=HDR).status_code == 404


def test_a_newer_poll_replaces_an_abandoned_one():
    # The extension aborts its poll when the engine or its settings change, and polls again at once.
    # A job must go to the new poll, not to the abandoned one whose answer nobody reads.
    ai_host.reset_for_tests()
    got = {}
    old = threading.Thread(target=lambda: got.setdefault("old", ai_host._poll_blocking("window-123", True, "Code", 5)))
    old.start()
    time.sleep(0.2)
    new = threading.Thread(target=lambda: got.setdefault("new", ai_host._poll_blocking("window-123", True, "Code", 5)))
    new.start()
    old.join(3)
    assert got.get("old") == [], "the older poll returns at once, with nothing"
    caller = threading.Thread(target=lambda: got.setdefault("call", _call_quietly()))
    caller.start()
    new.join(3)
    assert [j["action"] for j in got["new"]] == ["status"]
    assert ai_host._reply("window-123", got["new"][0]["id"], True, {"fine": True}, None)
    caller.join(3)
    assert got["call"] == {"fine": True}
    ai_host.reset_for_tests()


def _call_quietly():
    try:
        return ai_host._call_blocking("status", {}, 3)
    except Exception as e:  # pragma: no cover - shown by the assert
        return repr(e)


def test_run_saved_request_is_opt_in_and_never_fills_secrets(env, host):
    c, tmp = env
    host.records("variables")[("env", "e1")] = {"id": "e1", "name": "local", "active": True}
    host.records("variables")[("var", "e1/baseUrl")] = {"key": "baseUrl", "value": "http://127.0.0.1:9"}
    host.records("variables")[("var", "e1/token")] = {"key": "token", "value": "", "secret": True, "sid": "v.2", "stored": "keychain"}
    host.records("requests")[("request", "r1")] = {"id": "r1", "name": "Me", "folderId": None, "request": ai_author.request_state(
        {"name": "Me", "url": "{{baseUrl}}/me", "headers": {"Authorization": "Bearer {{token}}"}})}
    host.records("requests")[("request", "r2")] = {"id": "r2", "name": "Ghost", "folderId": None, "request": ai_author.request_state({"url": "{{nowhere}}/x"})}
    host.records("requests")[("request", "r3")] = {"id": "r3", "name": "Script", "folderId": None, "request": {**ai_author.request_state({"url": "https://a.test"}), "preScript": "x()"}}
    refused(c, "devvy_run_request", {"id": "r1"}, "off until the user allows it")
    allow(tmp, tools=["devvy_run_request"])
    refused(c, "devvy_run_request", {"id": "r1"}, "secret variable token")
    refused(c, "devvy_run_request", {"id": "r2"}, "No variable nowhere")
    refused(c, "devvy_run_request", {"id": "r3"}, "scripts")


# ---- the demo, end to end over real HTTP (docs/guide/ai-assistants.md "Try it") ----

def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def test_demo_flow_end_to_end(monkeypatch, tmp_path):
    import uvicorn
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("APP_MODE", "desktop")
    for k in ("DEVVY_SCHEDULES_DB", "DEVVY_PUBLIC", "DEVVY_ENGINE_REMOTE"):
        monkeypatch.delenv(k, raising=False)
    port = _free_port()
    url = f"http://127.0.0.1:{port}"
    monkeypatch.setenv("DEVVY_ENGINE_KEY", KEY)
    monkeypatch.setenv("DEVVY_ENGINE_URL", url)
    ai_host.reset_for_tests()
    app = _app()
    server = uvicorn.Server(uvicorn.Config(EngineGuard(app, key=KEY, remote_mode=False, pairing_on=False), host="127.0.0.1", port=port, log_level="warning"))
    th = threading.Thread(target=server.run, daemon=True)
    th.start()
    until(lambda: server.started, 10)
    host = FakeHost()
    try:
        http = httpx.Client(base_url=url, headers=HDR, timeout=60)

        def mcp(name, args):
            r = http.post("/mcp", json=rpc("tools/call", {"name": name, "arguments": args})).json()["result"]
            assert not r["isError"], r["content"][0]["text"]
            return r["structuredContent"]

        # Read-only at first: one line naming the command and the setting.
        r = http.post("/mcp", json=rpc("tools/call", {"name": "devvy_request_save", "arguments": {"kind": "folder", "name": "Orders"}})).json()["result"]
        assert r["isError"] and "Let AI Make Changes" in r["content"][0]["text"] and "\n" not in r["content"][0]["text"]
        allow(tmp_path, write=["requests", "variables", "mocks"], tools=["devvy_run_request"])

        # 1. An API collection "Orders" with GET and POST /orders against {{baseUrl}}, and an environment "local".
        folder = mcp("devvy_request_save", {"kind": "folder", "name": "Orders"})["folder"]
        get_ = mcp("devvy_request_save", {"name": "GET /orders", "method": "GET", "url": "{{baseUrl}}/orders", "folder_id": folder["id"]})["request"]
        mcp("devvy_request_save", {"name": "POST /orders", "method": "POST", "url": "{{baseUrl}}/orders", "folder_id": folder["id"],
                                   "body_type": "json", "body": '{"items": [{"sku": "A1", "qty": 1}]}'})
        mcp("devvy_variable_set", {"environment": "local", "key": "baseUrl", "value": "http://localhost:4000", "create_environment": True})
        assert len([k for k in host.records("requests") if k[0] == "request"]) == 2
        assert any(v.get("value") == "http://localhost:4000" for v in host.records("variables").values())

        # 2. A mock returning 3 sample orders (and, with an engine whose Mock API has rules, a 400 when there are no items).
        orders = json.dumps([{"id": i, "item": f"Order {i}"} for i in (1, 2, 3)])
        try:
            mock = mcp("devvy_mock_create", {"name": "Orders", "routes": [
                {"method": "GET", "path": "/orders", "responses": [{"status": 200, "body": orders, "default": True}]},
                {"method": "POST", "path": "/orders", "responses": [
                    {"status": 400, "body": '{"error": "items are required"}', "rules": [{"target": "body", "key": "items", "op": "missing"}]},
                    {"status": 201, "body": '{"id": 4}', "default": True}]}]})
        except AssertionError as e:
            assert "no response rules" in str(e)
            mock = mcp("devvy_mock_create", {"name": "Orders", "endpoints": [{"method": "GET", "path": "/orders", "body": orders},
                                                                             {"method": "POST", "path": "/orders", "status": 201, "body": '{"id": 4}'}]})

        import mockapi.core
        assert bool(mock.get("routes")) == hasattr(mockapi.core, "Route")
        if mock.get("routes"):
            assert http.post(f"{mock['url']}/orders", json={"note": "no items"}).status_code == 400
            assert http.post(f"{mock['url']}/orders", json={"items": [1]}).status_code == 201
        # 3. Run GET /orders against the mock (opt-in), pointing {{baseUrl}} at it for this run only.
        ran = mcp("devvy_run_request", {"id": get_["id"], "variables": {"baseUrl": mock["url"]}})
        assert ran["status"] == 200 and len(json.loads(ran["body"])) == 3

        # 4. Open the JSON formatter with that response.
        assert mcp("devvy_open_tool", {"tool": "json-formatter", "input": ran["body"]})["opened"]["tab"] == "json-formatter"
        assert host.ui[-1] == ("ui.openTool", {"tool": "json-formatter", "input": ran["body"]})

        # 5. Undo the last change: the mock goes.
        assert mcp("devvy_undo_last", {})["undone"][0]["summary"] == 'Created mock API "Orders"'
        assert mcp("devvy_mock_list", {})["mocks"] == []
        assert http.get(f"{mock['url']}/orders").status_code == 404
    finally:
        host.close()
        server.should_exit = True
        th.join(10)
