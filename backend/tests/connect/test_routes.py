"""The HTTP routes, served by an app that includes only this router."""
import base64
import json
import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from connectors import connect_router, workbook as wb
from connectors.routes import set_services

BASE = "http://127.0.0.1:8001"


@pytest.fixture
def client(env, cloud):
    set_services(env)
    app = FastAPI()
    app.include_router(connect_router, prefix="/api")
    opened = []
    env.open_browser = lambda url: opened.append(url) or True
    with TestClient(app, base_url=BASE, follow_redirects=False) as c:
        c.opened, c.env, c.cloud = opened, env, cloud
        yield c
    set_services(None)


def sign_in(client, provider, user="ann"):
    flow = client.post(f"/api/connect/{provider}/start", json={}).json()
    code = client.cloud.authorize(flow["auth_url"], user=user)
    page = client.get(f"/api/connect/{provider}/callback", params={"code": code, "state": flow["state"]})
    assert page.status_code == 200 and "Connected" in page.text, page.text
    return client.get(f"/api/connect/flows/{flow['state']}").json()["account_id"]


# -- who may call ----------------------------------------------------------------------------------
def test_only_the_app_may_call(client):
    assert client.get("/api/connect/providers").status_code == 200
    for origin in ("tauri://localhost", "http://tauri.localhost", "http://localhost:5175", "http://127.0.0.1:8001"):
        assert client.get("/api/connect/providers", headers={"Origin": origin}).status_code == 200, origin
    for origin in ("https://evil.example", "null", "http://localhost.evil.example", "https://tauri.localhost.evil.example"):
        r = client.get("/api/connect/providers", headers={"Origin": origin})
        assert r.status_code == 403 and "not allowed" in r.json()["detail"], origin
    assert client.get("/api/connect/providers", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403    # e.g. an <img> on another site
    assert client.post("/api/connect/google/start", json={}, headers={"Origin": "https://evil.example"}).status_code == 403
    # A request that reached this server under another name (DNS rebinding, or a hosted deployment).
    assert client.get("/api/connect/providers", headers={"Host": "attacker.example"}).status_code == 403
    assert client.get("/api/connect/google/callback?state=x", headers={"Host": "attacker.example"}).status_code == 403


def test_pages_that_hold_the_engine_key_may_call(env, cloud):
    """VS Code's webviews have their own origin (vscode-webview://...) but send the engine key."""
    set_services(env)
    inner = FastAPI()
    inner.include_router(connect_router, prefix="/api")

    async def app(scope, receive, send):  # stands in for engine_guard: marks requests that had the key
        if scope["type"] == "http":
            headers = dict(scope.get("headers") or [])
            if headers.get(b"x-test-auth"):
                scope["devvy_auth"] = headers[b"x-test-auth"].decode()
        await inner(scope, receive, send)

    webview = "vscode-webview://1a2b3c4d5e6f"
    try:
        with TestClient(app, base_url=BASE) as c:
            assert c.get("/api/connect/providers", headers={"Origin": webview, "X-Test-Auth": "key"}).status_code == 200
            # Without the key, or with only a website pairing, the origin still decides.
            assert c.get("/api/connect/providers", headers={"Origin": webview}).status_code == 403
            assert c.get("/api/connect/providers", headers={"Origin": webview, "X-Test-Auth": "pair"}).status_code == 403
            assert c.get("/api/connect/providers", headers={"Origin": "https://evil.example", "X-Test-Auth": "pair"}).status_code == 403
    finally:
        set_services(None)


def test_providers_say_exactly_what_is_missing(client):
    client.env.environ.pop("DEVVY_GOOGLE_CLIENT_ID")
    client.env.environ.pop("DEVVY_GOOGLE_CLIENT_SECRET")
    body = client.get("/api/connect/providers").json()
    g = next(p for p in body["providers"] if p["provider"] == "google")
    assert g["configured"] is False and g["missing"] == ["DEVVY_GOOGLE_CLIENT_ID", "DEVVY_GOOGLE_CLIENT_SECRET"]
    assert g["redirect_uri"] == "http://127.0.0.1:8001/api/connect/google/callback" and len(g["setup"]) >= 4
    assert body["storage"] == {"kind": "encrypted-file", "persistent": True, "keychain": "unknown", "message": ""}
    assert client.post("/api/connect/keychain/retry").json()["keychain"] == "ready"      # "Try again"
    r = client.post("/api/connect/google/start", json={})
    assert r.status_code == 400 and r.json()["code"] == "not_configured" and "DEVVY_GOOGLE_CLIENT_ID" in r.json()["detail"]
    # "Use my own client ID"
    r = client.put("/api/connect/providers/google/config", json={"client_id": "mine.apps.googleusercontent.com", "client_secret": "s3cret"})
    assert r.json()["configured"] and r.json()["source"] == "local" and "s3cret" not in r.text
    assert "s3cret" not in client.get("/api/connect/providers").text
    assert client.delete("/api/connect/providers/google/config").json()["configured"] is False
    assert client.put("/api/connect/providers/box/config", json={"client_id": "x"}).status_code == 400


def test_sign_in_through_the_browser_and_back(client):
    flow = client.post("/api/connect/google/start", json={"open_browser": True}).json()
    assert flow["opened"] is True and client.opened == [flow["auth_url"]]           # the system browser, not a web view
    assert client.get(f"/api/connect/flows/{flow['state']}").json()["status"] == "pending"
    # The provider sends the browser back as an ordinary cross-site page load: allowed, and guarded by `state`.
    back = client.get("/api/connect/google/callback", params={"code": client.cloud.authorize(flow["auth_url"]), "state": flow["state"]},
                      headers={"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate"})
    assert back.status_code == 200 and "ann@gmail.test" in back.text
    account = client.get(f"/api/connect/flows/{flow['state']}").json()["account_id"]
    assert account == "google:perm-ann"
    listed = client.get("/api/connect/accounts").json()["accounts"]
    assert listed[0]["email"] == "ann@gmail.test" and listed[0]["storage"] == "encrypted-file"
    everything = client.get("/api/connect/providers").text + json.dumps(listed)
    assert "refresh-" not in everything and "access-" not in everything and "g-secret" not in everything


def test_callback_refuses_forged_and_failed_sign_ins(client):
    bad = client.get("/api/connect/google/callback", params={"code": "x", "state": "forged"})
    assert bad.status_code == 400 and "Sign-in failed" in bad.text and "not started by this app" in bad.text
    flow = client.post("/api/connect/google/start", json={"open_browser": False}).json()
    denied = client.get("/api/connect/google/callback", params={"error": "<script>alert(1)</script>", "state": flow["state"]})
    assert denied.status_code == 400 and "<script>" not in denied.text and "&lt;script&gt;" in denied.text
    assert "default-src 'none'" in denied.headers["content-security-policy"]
    assert client.get(f"/api/connect/flows/{flow['state']}").json()["status"] == "error"
    assert client.get("/api/connect/flows/unknown").json() == {"status": "unknown"}
    assert client.get("/api/connect/box/callback").status_code == 400


def test_disconnect(client):
    account = sign_in(client, "google")
    r = client.delete(f"/api/connect/accounts/{account}").json()
    assert r["revoked"] is True and client.get("/api/connect/accounts").json() == {"accounts": []}
    assert client.delete(f"/api/connect/accounts/{account}").status_code == 404


# -- files --------------------------------------------------------------------------------------------
def test_file_operations(client):
    account = sign_in(client, "dropbox")
    q = {"account": account}
    up = client.post("/api/connect/files/upload", data={**q, "name": "hello.txt"}, files={"file": ("hello.txt", b"hello")}).json()
    assert up["name"] == "hello.txt" and up["revision"] and up["size"] == 5
    folder = client.post("/api/connect/files/folder", json={**q, "name": "Team"}).json()
    assert folder["kind"] == "folder"
    listing = client.get("/api/connect/files", params=q).json()
    assert [(i["name"], i["kind"]) for i in listing["items"]] == [("Team", "folder"), ("hello.txt", "file")] and listing["next"] is None
    assert [i["name"] for i in client.get("/api/connect/files", params={**q, "q": "hell"}).json()["items"]] == ["hello.txt"]
    assert client.get("/api/connect/files/meta", params={**q, "id": up["id"]}).json()["name"] == "hello.txt"

    opened = client.get("/api/connect/files/open", params={**q, "id": up["id"]}).json()
    assert base64.b64decode(opened["content_b64"]) == b"hello" and opened["file"]["revision"] == up["revision"]
    dl = client.get("/api/connect/files/download", params={**q, "id": up["id"]})
    assert dl.content == b"hello" and "hello.txt" in dl.headers["content-disposition"] and dl.headers["content-type"].startswith("text/plain")

    ok = client.post("/api/connect/files/update", data={**q, "id": up["id"], "if_revision": up["revision"]}, files={"file": ("x", b"second")}).json()
    stale = client.post("/api/connect/files/update", data={**q, "id": up["id"], "if_revision": up["revision"]}, files={"file": ("x", b"third")})
    assert stale.status_code == 409 and stale.json()["code"] == "conflict" and stale.json()["current"]["revision"] == ok["revision"]
    assert client.cloud.d_entries["/hello.txt"]["content"] == b"second"

    assert client.post("/api/connect/files/rename", json={**q, "id": up["id"], "name": "hi.txt"}).json()["name"] == "hi.txt"
    assert client.post("/api/connect/files/share", json={**q, "id": up["id"]}).json() == {"url": "https://www.dropbox.com/home?preview=hi.txt", "public": False}
    assert client.post("/api/connect/files/share", json={**q, "id": up["id"], "public": True}).json()["public"] is True
    assert client.post("/api/connect/files/delete", json={**q, "id": up["id"]}).json() == {"ok": True, "trash": True}
    gone = client.get("/api/connect/files/meta", params={**q, "id": up["id"]})
    assert gone.status_code == 404 and gone.json()["code"] == "not_found"
    assert client.post("/api/connect/files/upload", data={**q, "name": " "}, files={"file": ("x", b"x")}).status_code == 400
    assert client.get("/api/connect/files", params={"account": "dropbox:nobody"}).status_code == 404


def test_export_names_and_paste_a_link(client):
    account = sign_in(client, "google")
    sid = client.cloud.s_add("Budget", {"S": {"A1": 1}})
    dl = client.get("/api/connect/files/download", params={"account": account, "id": sid, "export": "csv"})
    assert "Budget.csv" in dl.headers["content-disposition"] and dl.headers["content-type"].startswith("text/csv")
    assert client.get("/api/connect/files/open", params={"account": account, "id": sid}).json()["name"] == "Budget.xlsx"
    found = client.post("/api/connect/files/resolve-link", json={"url": f"https://docs.google.com/spreadsheets/d/{sid}000000000000/edit"})
    assert found.status_code == 404 and "picked" in found.json()["detail"]             # honest about per-file access
    long_id = client.cloud.s_add("Long", fid="1AbCdEfGhIjKlMnOpQrStUvWxYz")
    found = client.post("/api/connect/files/resolve-link", json={"url": f"https://docs.google.com/spreadsheets/d/{long_id}/edit#gid=0"}).json()
    assert found["account"] == account and found["file"]["native"] == "gsheet"
    assert client.post("/api/connect/files/resolve-link", json={"url": "https://example.com/x"}).status_code == 400
    r = client.post("/api/connect/files/resolve-link", json={"url": "https://www.dropbox.com/home/a.txt"})
    assert r.status_code == 400 and "Connect a Dropbox account first" in r.json()["detail"]


# -- Google Picker --------------------------------------------------------------------------------------
def test_google_picker_page(client):
    account = sign_in(client, "google")
    fid = client.cloud.s_add("Picked sheet")
    start = client.post("/api/connect/google/picker/start", json={"account": account, "kind": "sheets"}).json()
    assert client.opened[-1] == start["url"] and start["url"].startswith("http://127.0.0.1:8001/api/connect/google/picker/")
    sid = start["session"]
    assert client.get(f"/api/connect/google/picker/{sid}/status").json()["status"] == "pending"
    page = client.get(f"/api/connect/google/picker/{sid}")
    nonce = re.search(r"script-src 'nonce-([^']+)'", page.headers["content-security-policy"]).group(1)
    assert page.status_code == 200 and f'nonce="{nonce}"' in page.text and page.headers["cache-control"] == "no-store"
    cfg = json.loads(re.search(r'<script type="application/json" id="cfg">(.*?)</script>', page.text, re.S).group(1))
    assert cfg["apiKey"] == "g-api-key" and cfg["appId"] == "123456" and cfg["view"] == "SPREADSHEETS" and cfg["token"] in client.cloud.access
    assert client.get(f"/api/connect/google/picker/{sid}").status_code == 400                 # served once only
    assert client.post(f"/api/connect/google/picker/{sid}/result", json={"files": [{"id": fid, "name": "Picked sheet"}]},
                       headers={"Origin": "http://127.0.0.1:8001"}).json() == {"ok": True}
    done = client.get(f"/api/connect/google/picker/{sid}/status").json()
    assert done["status"] == "done" and done["files"][0]["id"] == fid and done["files"][0]["native"] == "gsheet"
    assert client.post(f"/api/connect/google/picker/{sid}/result", json={"files": []}).status_code == 400   # once
    assert client.post("/api/connect/google/picker/unknown/result", json={"files": []}).status_code == 404

    cancelled = client.post("/api/connect/google/picker/start", json={"account": account, "open_browser": False}).json()
    client.get(f"/api/connect/google/picker/{cancelled['session']}")
    client.post(f"/api/connect/google/picker/{cancelled['session']}/result", json={"cancelled": True})
    assert client.get(f"/api/connect/google/picker/{cancelled['session']}/status").json()["status"] == "cancelled"
    expired = client.post("/api/connect/google/picker/start", json={"account": account, "open_browser": False}).json()
    client.env.clock["t"] += 601
    assert client.get(f"/api/connect/google/picker/{expired['session']}").status_code == 400

    client.env.environ.pop("DEVVY_GOOGLE_API_KEY")
    r = client.post("/api/connect/google/picker/start", json={"account": account})
    assert r.status_code == 400 and "DEVVY_GOOGLE_API_KEY" in r.json()["detail"]


# -- Google Sheets ----------------------------------------------------------------------------------------
def test_sheets_read_write_and_push(client):
    account = sign_in(client, "google")
    fid = client.cloud.s_add("Budget", {"Plan": {"A1": "Item", "B1": 10}})
    read = client.get("/api/connect/sheets/read", params={"account": account, "id": fid}).json()
    assert read["workbook"]["sheets"][0]["cells"]["B1"]["v"] == 10 and read["file"]["revision"] == "v1"

    book = read["workbook"]
    book["sheets"][0]["cells"]["B1"] = {"v": 11}
    book["sheets"][0]["cells"]["C1"] = {"f": "=B1*2"}
    w = client.post("/api/connect/sheets/write", json={"account": account, "id": fid, "workbook": book, "if_revision": "v1"}).json()
    assert w["cells"] == 2 and w["revision"] == "v2" and client.cloud.s_values(fid, "Plan") == {"A1": "Item", "B1": 11, "C1": "=B1*2"}
    again = client.post("/api/connect/sheets/write", json={"account": account, "id": fid, "workbook": book, "if_revision": "v1"})
    assert again.status_code == 200 and again.json()["cells"] == 0 and again.json()["revision"] == "v2"    # already there: not a conflict
    book["sheets"][0]["cells"]["B1"] = {"v": 12}
    stale = client.post("/api/connect/sheets/write", json={"account": account, "id": fid, "workbook": book, "if_revision": "v1"})
    assert stale.status_code == 409 and stale.json()["current"]["revision"] == "v2"
    assert client.cloud.s_values(fid, "Plan")["B1"] == 11
    bad = client.post("/api/connect/sheets/write", json={"account": account, "id": fid, "workbook": {"sheets": [{"name": "X", "cells": {"1A": {}}}]}})
    assert bad.status_code == 400

    created = client.post("/api/connect/sheets/write", json={"account": account, "title": "New one", "workbook": {"sheets": [{"name": "S", "cells": {"A1": {"v": "hi"}}}]}}).json()
    assert client.cloud.g_files[created["id"]]["name"] == "New one" and client.cloud.s_values(created["id"], "S") == {"A1": "hi"}

    xlsx = wb.to_xlsx({"sheets": [{"name": "Sales", "cells": {"A1": {"v": "Region"}, "B1": {"v": 5}}}]})
    pushed = client.post("/api/connect/sheets/push", data={"account": account}, files={"file": ("Q1 sales.xlsx", xlsx)}).json()
    assert pushed["created"] and client.cloud.g_files[pushed["id"]]["name"] == "Q1 sales" and client.cloud.s_values(pushed["id"], "Sales") == {"A1": "Region", "B1": 5}
    # A CSV into one sheet of an existing spreadsheet: typed as if entered, other cells' formats kept.
    into = client.post("/api/connect/sheets/push", data={"account": account, "id": fid, "sheet": "Plan"}, files={"file": ("plan.csv", b"Item,12\nMore,TRUE\n")}).json()
    assert into["id"] == fid and client.cloud.s_values(fid, "Plan") == {"A1": "Item", "B1": 12.0, "A2": "More", "B2": True}
    replaced = client.post("/api/connect/sheets/push", data={"account": account, "id": fid}, files={"file": ("all.xlsx", xlsx)}).json()
    assert replaced["id"] == fid and [s["properties"]["title"] for s in client.cloud.g_sheets[fid]["sheets"]] == ["Sales"]
    assert client.post("/api/connect/sheets/push", data={"account": account}, files={"file": ("x.pdf", b"%PDF")}).status_code == 400

    conv = client.post("/api/connect/sheets/convert", files={"file": ("a.csv", b"a,b\n1,2\n")}).json()
    assert conv["workbook"]["sheets"][0]["cells"]["B2"] == {"v": "2"}
    ms = sign_in(client, "microsoft")
    assert client.get("/api/connect/sheets/read", params={"account": ms, "id": fid}).status_code == 400


# -- links --------------------------------------------------------------------------------------------------
def test_link_lifecycle_over_http(client, tmp_path):
    account = sign_in(client, "microsoft")
    iid = client.cloud.m_add("stock.xlsx", wb.to_xlsx({"sheets": [{"name": "S", "cells": {"A1": {"v": "qty"}, "B1": {"v": 3}}}]}))
    local = tmp_path / "stock.xlsx"
    spec = {"account": account, "local": {"kind": "file", "path": str(local)}, "initial": "pull", "remote_id": f"DRIVE1:{iid}"}
    made = client.post("/api/connect/links", data={"spec": json.dumps(spec)}).json()
    lid = made["link"]["id"]
    assert made["state"] == "linked" and local.exists() and client.get("/api/connect/links").json()["links"][0]["id"] == lid
    assert client.post(f"/api/connect/links/{lid}/status", data={}).json()["state"] == "in_sync"

    def cells(**c):
        return wb.to_xlsx({"sheets": [{"name": "S", "cells": {a: {"v": v} for a, v in c.items()}}]})
    local.write_bytes(cells(A1="qty", B1=4))
    client.cloud.m_touch(iid, cells(A1="qty", B1=9))
    conflict = client.post(f"/api/connect/links/{lid}/sync", data={"direction": "both"}).json()
    assert conflict["state"] == "conflict" and conflict["conflict"]["merge"]["conflicts"][0]["id"] == "S!B1"
    unresolved = client.post(f"/api/connect/links/{lid}/resolve", data={"strategy": "merge"})
    assert unresolved.status_code == 400 and "still need a choice" in unresolved.json()["detail"]
    merged = client.post(f"/api/connect/links/{lid}/resolve", data={"strategy": "merge", "choices": json.dumps({"S!B1": "local"}),
                                                                   "remote_revision": conflict["conflict"]["remote_revision"]}).json()
    assert merged["state"] == "merged" and wb.from_xlsx(client.cloud.m_items[iid]["content"])["sheets"][0]["cells"]["B1"]["v"] == 4

    patched = client.patch(f"/api/connect/links/{lid}", json={"paused": True, "interval": 300}).json()
    assert patched["paused"] and patched["auto"]["interval"] == 300 and client.get(f"/api/connect/links/{lid}").json()["paused"]
    assert client.post(f"/api/connect/links/{lid}/resolve", data={"strategy": "merge", "choices": "not json"}).status_code == 400
    assert client.delete(f"/api/connect/links/{lid}").json() == {"ok": True} and local.exists()
    assert client.get(f"/api/connect/links/{lid}").status_code == 404
    assert client.post("/api/connect/links", data={"spec": "nonsense"}).status_code == 400


def test_app_document_link_over_http(client):
    account = sign_in(client, "dropbox")
    spec = {"account": account, "local": {"kind": "app", "name": "notes.md"}, "initial": "push"}
    made = client.post("/api/connect/links", data={"spec": json.dumps(spec)}, files={"content": ("notes.md", b"# one")}).json()
    lid = made["link"]["id"]
    assert client.cloud.d_entries["/notes.md"]["content"] == b"# one"
    assert client.post(f"/api/connect/links/{lid}/sync", files={"content": ("notes.md", b"# two")}).json()["state"] == "pushed"
    assert client.post(f"/api/connect/links/{lid}/status", files={"content": ("notes.md", b"# two")}).json()["local_changed"] is False
    client.cloud.d_touch(made["link"]["remote_id"], b"# three")
    pulled = client.post(f"/api/connect/links/{lid}/sync", files={"content": ("notes.md", b"# two")}).json()
    assert pulled["state"] == "pulled" and base64.b64decode(pulled["content_b64"]) == b"# three"
    assert client.post(f"/api/connect/links/{lid}/ack", json={"pending": pulled["pending"]}).json()["state"] == "in_sync"
    assert client.post(f"/api/connect/links/{lid}/ack", json={"pending": pulled["pending"]}).status_code == 400
    gone = client.delete(f"/api/connect/accounts/{account}").json()
    assert gone["links"] == [lid]
    assert client.post(f"/api/connect/links/{lid}/sync", files={"content": ("notes.md", b"# three")}).json()["state"] == "reconnect"


def test_unlock_and_start_fresh_change_nothing_where_the_keychain_is_used(client):
    """Linux and Windows: old secrets move in by themselves, so there is nothing to unlock."""
    assert client.post("/api/connect/legacy/unlock").json()["keychain"] == "unknown"
    assert client.post("/api/connect/legacy/fresh").json()["keychain"] == "unknown"
