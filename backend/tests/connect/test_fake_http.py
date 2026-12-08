"""Whole flows through the app's own /api/connect routes, with the providers on a real HTTP server.

Each request leaves the backend over a socket to fake_http.FakeCloudServer, so retries, token refresh,
dropped connections and rate limits behave as they do on the network, not as a mock returns them.
Sign-in goes through the fake consent page and the app's own callback.
"""
import functools
import io

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from connectors import connect_router
from connectors import workbook as wb
from connectors.routes import set_services
from fake_http import FakeCloudServer, ToFakeCloud

BASE = "http://127.0.0.1:8001"


@pytest.fixture
def server(cloud):
    with FakeCloudServer(cloud) as s:
        yield s


@pytest.fixture
def app(env, cloud, server):
    env._client_factory = lambda: httpx.AsyncClient(transport=ToFakeCloud(server.base))
    set_services(env)
    api = FastAPI()
    api.include_router(connect_router, prefix="/api")
    with TestClient(api, base_url=BASE, follow_redirects=False) as c:
        c.env, c.cloud, c.server = env, cloud, server
        yield c
    set_services(None)


def sign_in(app, provider, user="ann"):
    """Press Connect, approve on the provider's consent page, land on the app's callback."""
    app.server.consent_user = user
    flow = app.post(f"/api/connect/{provider}/start", json={}).json()
    consent = httpx.get(app.server.browser_url(flow["auth_url"]), follow_redirects=False)
    assert consent.status_code == 302
    back = httpx.URL(consent.headers["location"])
    assert str(back).startswith(f"{BASE}/api/connect/{provider}/callback")
    page = app.get(back.raw_path.decode())
    assert page.status_code == 200 and "Connected" in page.text, page.text
    return app.get(f"/api/connect/flows/{flow['state']}").json()["account_id"]


def read(app, acct, fid):
    r = app.get("/api/connect/sheets/read", params={"account": acct, "id": fid})
    assert r.status_code == 200, r.text
    return r.json()


def cells(model, sheet):
    return next(s for s in model["sheets"] if s["name"] == sheet)["cells"]


def push(app, acct, fid, model, if_revision):
    return app.post("/api/connect/sheets/write", json={"account": acct, "id": fid, "workbook": model, "if_revision": if_revision})


def edited(model, sheet, addr, value):
    for s in model["sheets"]:
        if s["name"] == sheet:
            s["cells"][addr] = {"v": value}
    return model


@pytest.fixture
def budget(cloud):
    return cloud.s_add("Budget", {"Plan": {"A1": "Item", "B1": "Cost", "A2": "Rent", "B2": 1200, "A3": "Total", "B3": "=SUM(B2:B2)"},
                                  "Notes 2026": {"A1": "Zürich 😀"}})


# -- Google Sheets -------------------------------------------------------------------------------------
def test_connect_list_open_edit_push_and_pull_again(app, budget):
    acct = sign_in(app, "google")
    listed = app.get("/api/connect/files", params={"account": acct}).json()
    assert any(f["id"] == budget and f["native"] == "gsheet" for f in listed["items"])

    doc = read(app, acct, budget)
    assert [s["name"] for s in doc["workbook"]["sheets"]] == ["Plan", "Notes 2026"]           # tabs, in order
    plan = cells(doc["workbook"], "Plan")
    assert plan["B2"]["v"] == 1200 and plan["B3"]["f"] == "=SUM(B2:B2)"                          # formulas stay formulas
    assert cells(doc["workbook"], "Notes 2026")["A1"]["v"] == "Zürich 😀"

    model = edited(doc["workbook"], "Plan", "B2", 1350)
    r = push(app, acct, budget, model, doc["file"]["revision"])
    assert r.status_code == 200, r.text
    assert r.json()["cells"] == 1 and r.json()["revision"] != doc["file"]["revision"]
    again = read(app, acct, budget)
    assert cells(again["workbook"], "Plan")["B2"]["v"] == 1350
    assert cells(again["workbook"], "Plan")["B3"]["f"] == "=SUM(B2:B2)"
    assert again["file"]["revision"] == r.json()["revision"]


def test_someone_else_edited_the_sheet_so_nothing_is_overwritten(app, cloud, budget):
    acct = sign_in(app, "google")
    doc = read(app, acct, budget)
    cloud.s_set(budget, "Plan", "A2", "Rent (new)")                                          # edited in Google Sheets
    r = push(app, acct, budget, edited(doc["workbook"], "Plan", "B2", 1), doc["file"]["revision"])
    assert r.status_code == 409 and r.json()["code"] == "conflict" and r.json()["current"]["id"] == budget
    assert cloud.s_values(budget, "Plan")["B2"] == 1200 and cloud.s_values(budget, "Plan")["A2"] == "Rent (new)"


def test_an_expired_access_token_is_refreshed_and_the_call_repeated(app, cloud, budget):
    acct = sign_in(app, "google")
    refreshes = len(cloud.token_calls)
    cloud.expire_access_tokens()                                                              # Google stops accepting it (401)
    doc = read(app, acct, budget)
    assert doc["workbook"]["sheets"][0]["name"] == "Plan"
    assert [c["grant_type"] for c in cloud.token_calls[refreshes:]] == ["refresh_token"]
    cloud.expire_access_tokens()
    r = push(app, acct, budget, edited(doc["workbook"], "Plan", "B2", 7), doc["file"]["revision"])
    assert r.status_code == 200 and cloud.s_values(budget, "Plan")["B2"] == 7


def test_a_revoked_connection_asks_to_connect_again(app, cloud, budget):
    acct = sign_in(app, "google")
    cloud.refresh.clear()                                                                     # access removed in the Google account
    cloud.expire_access_tokens()
    r = app.get("/api/connect/sheets/read", params={"account": acct, "id": budget})
    assert r.status_code == 401 and r.json()["code"] == "reconnect_required"
    assert "Connect the account again" in r.json()["detail"]
    assert next(a for a in app.get("/api/connect/accounts").json()["accounts"] if a["id"] == acct)["needs_reconnect"] is True
    # connecting again clears it
    assert sign_in(app, "google") == acct
    assert read(app, acct, budget)["workbook"]["sheets"][0]["name"] == "Plan"
    assert next(a for a in app.get("/api/connect/accounts").json()["accounts"] if a["id"] == acct)["needs_reconnect"] is False


def test_rate_limits_are_waited_out_and_then_reported_plainly(app, cloud, budget):
    acct = sign_in(app, "google")
    doc = read(app, acct, budget)
    too_many = lambda: httpx.Response(429, headers={"Retry-After": "3"}, json={"error": {"code": 429, "status": "RESOURCE_EXHAUSTED"}})  # noqa: E731
    is_write = lambda rq: rq.url.path.endswith(":batchUpdate")                                # noqa: E731
    cloud.fail += [(is_write, too_many()), (is_write, too_many())]
    r = push(app, acct, budget, edited(doc["workbook"], "Plan", "B2", 99), doc["file"]["revision"])
    assert r.status_code == 200 and cloud.s_values(budget, "Plan")["B2"] == 99
    assert app.env.sleeps[-2:] == [3.0, 3.0]                                                  # the waits Google asked for
    # a limit that does not lift: a clear message, and the sheet as it was
    doc = read(app, acct, budget)
    cloud.fail += [(is_write, too_many()) for _ in range(5)]
    r = push(app, acct, budget, edited(doc["workbook"], "Plan", "B2", 5), doc["file"]["revision"])
    assert r.status_code == 429 and r.json()["code"] == "rate_limited" and "Wait a minute" in r.json()["detail"]
    assert cloud.s_values(budget, "Plan")["B2"] == 99


def test_the_connection_drops_before_the_write_arrives(app, cloud, server, budget):
    acct = sign_in(app, "google")
    doc = read(app, acct, budget)
    server.drop(lambda rq: rq.url.path.endswith(":batchUpdate"), when="before")
    model = edited(doc["workbook"], "Plan", "B2", 1500)
    r = push(app, acct, budget, model, doc["file"]["revision"])
    assert r.status_code == 502 and "Could not reach the provider" in r.json()["detail"]
    assert cloud.s_values(budget, "Plan")["B2"] == 1200                                       # nothing was written
    r = push(app, acct, budget, model, doc["file"]["revision"])                               # Save again
    assert r.status_code == 200 and cloud.s_values(budget, "Plan")["B2"] == 1500


def test_the_connection_drops_after_google_applied_the_write(app, cloud, server, budget):
    """The answer is lost, not the write. Saving the same content again is not a conflict with oneself."""
    acct = sign_in(app, "google")
    doc = read(app, acct, budget)
    server.drop(lambda rq: rq.url.path.endswith(":batchUpdate"), when="after")
    model = edited(doc["workbook"], "Plan", "B2", 1500)
    r = push(app, acct, budget, model, doc["file"]["revision"])
    assert r.status_code == 502 and "Could not reach the provider" in r.json()["detail"]
    assert cloud.s_values(budget, "Plan")["B2"] == 1500                                       # it did arrive
    r = push(app, acct, budget, model, doc["file"]["revision"])
    assert r.status_code == 200, r.text
    assert r.json()["cells"] == 0 and r.json()["revision"] == read(app, acct, budget)["file"]["revision"]
    # ...but a different edit on top of a revision that has moved on is still a conflict
    r = push(app, acct, budget, edited(model, "Plan", "B2", 1), doc["file"]["revision"])
    assert r.status_code == 409


def test_a_large_sheet_with_several_tabs_goes_both_ways(app, cloud, budget):
    acct = sign_in(app, "google")
    doc = read(app, acct, budget)
    big = {f"A{r}": r for r in range(1, 30_001)} | {f"B{r}": f"row {r}" for r in range(1, 30_001)}
    doc["workbook"]["sheets"].append({"name": "Data", "cells": {k: {"v": v} for k, v in big.items()}})
    doc["workbook"]["sheets"][0]["cells"]["C1"] = {"f": "=SUM(Data!A1:A30000)"}
    r = push(app, acct, budget, doc["workbook"], doc["file"]["revision"])
    assert r.status_code == 200, r.text
    assert r.json()["cells"] == 60_001 and r.json()["calls"] >= 2                             # split into several calls
    back = read(app, acct, budget)
    data = cells(back["workbook"], "Data")
    assert len(data) == 60_000 and data["A30000"]["v"] == 30_000 and data["B12345"]["v"] == "row 12345"
    assert cells(back["workbook"], "Plan")["C1"]["f"] == "=SUM(Data!A1:A30000)"


def test_a_large_save_that_only_partly_arrives_says_so_and_saving_again_finishes_it(app, cloud, server, budget):
    acct = sign_in(app, "google")
    doc = read(app, acct, budget)
    rev = doc["file"]["revision"]
    doc["workbook"]["sheets"].append({"name": "Data", "cells": {f"A{r}": {"v": r} for r in range(1, 60_001)}})
    calls = []
    server.drop(lambda rq: rq.url.path.endswith(":batchUpdate") and len(calls.append(1) or calls) == 2, when="before")
    r = push(app, acct, budget, doc["workbook"], rev)
    assert r.status_code == 502
    assert "Only part of the changes reached the Google Sheet (1 of 2 steps)" in r.json()["detail"] and "Save again" in r.json()["detail"]
    assert cloud.s_values(budget, "Data") == {}            # the first step (adding the sheet) is in Google, its cells are not
    r = push(app, acct, budget, doc["workbook"], rev)                                         # Save again, same starting revision
    assert r.status_code == 200, r.text
    assert len(cloud.s_values(budget, "Data")) == 60_000 and cloud.s_values(budget, "Plan")["B2"] == 1200

    # If someone else edits between the two, Save again is a conflict instead
    doc = read(app, acct, budget)
    rev = doc["file"]["revision"]
    doc["workbook"]["sheets"].append({"name": "More", "cells": {f"A{r_}": {"v": -r_} for r_ in range(1, 60_001)}})
    calls.clear()
    server.drop(lambda rq: rq.url.path.endswith(":batchUpdate") and len(calls.append(1) or calls) == 2, when="before")
    assert push(app, acct, budget, doc["workbook"], rev).status_code == 502
    cloud.s_set(budget, "Plan", "A2", "Edited by someone")
    assert push(app, acct, budget, doc["workbook"], rev).status_code == 409
    assert cloud.s_values(budget, "Plan")["A2"] == "Edited by someone"


def test_a_csv_sent_into_one_tab_keeps_the_other_tabs(app, cloud, budget):
    acct = sign_in(app, "google")
    rev = read(app, acct, budget)["file"]["revision"]
    csv = "Item,Cost\nRent,1300\nPower,80\nTotal,=SUM(B2:B3)\n".encode()
    r = app.post("/api/connect/sheets/push", data={"account": acct, "id": budget, "sheet": "Plan", "if_revision": rev},
                 files={"file": ("plan.csv", io.BytesIO(csv), "text/csv")})
    assert r.status_code == 200, r.text
    vals = cloud.s_values(budget, "Plan")
    assert vals["B2"] == 1300 and vals["A3"] == "Power" and vals["B3"] == 80                  # typed as Google would
    assert cloud.s_values(budget, "Notes 2026") == {"A1": "Zürich 😀"}
    assert vals["B4"] == "=SUM(B2:B3)"
    # The same file again changes nothing, and its formula is not sent again as if it had changed
    rev = read(app, acct, budget)["file"]["revision"]
    r = app.post("/api/connect/sheets/push", data={"account": acct, "id": budget, "sheet": "Plan", "if_revision": rev},
                 files={"file": ("plan.csv", io.BytesIO(csv), "text/csv")})
    assert r.status_code == 200 and r.json()["cells"] == 0 and r.json()["calls"] == 0


# -- the same paths for OneDrive / SharePoint and Dropbox ----------------------------------------------
@functools.lru_cache(maxsize=None)          # the same bytes for the same value, as the app sends them again
def _xlsx(value):
    return wb.to_xlsx({"sheets": [{"name": "Sheet1", "cells": {"A1": {"v": "Total"}, "B1": {"v": value}}}]})


@pytest.mark.parametrize("provider", ["microsoft", "dropbox"])
def test_files_open_save_conflict_expiry_rate_limit_and_drops(app, cloud, server, provider):
    acct = sign_in(app, provider)
    if provider == "microsoft":
        fid = cloud.m_add("Budget.xlsx", _xlsx(1))
        is_upload = lambda rq: rq.method == "PUT" and "/content" in rq.url.path                # noqa: E731
    else:
        fid = cloud.d_add("/Budget.xlsx", _xlsx(1))
        is_upload = lambda rq: rq.url.path.endswith("/files/upload")                           # noqa: E731
    meta = app.get("/api/connect/files/meta", params={"account": acct, "id": fid}).json()
    opened = app.get("/api/connect/files/download", params={"account": acct, "id": fid})
    assert opened.status_code == 200 and wb.parse(opened.content, "xlsx")["sheets"][0]["cells"]["B1"]["v"] == 1

    def save(value, rev):
        return app.post("/api/connect/files/update", data={"account": acct, "id": fid, **({"if_revision": rev} if rev else {})},
                        files={"file": ("Budget.xlsx", io.BytesIO(_xlsx(value)), "application/octet-stream")})

    cloud.expire_access_tokens()                                                              # refresh, then the call again
    r = save(2, meta["revision"])
    assert r.status_code == 200, r.text
    rev = r.json()["revision"]
    assert r.json()["revision"] != meta["revision"]

    r = save(3, meta["revision"])                                                             # stale revision: a conflict
    assert r.status_code == 409 and r.json()["code"] == "conflict"

    too_many = httpx.Response(429, headers={"Retry-After": "2"}, json={"error": "too_many_requests"})
    cloud.fail.append((is_upload, too_many))
    r = save(4, rev)
    assert r.status_code == 200 and 2.0 in app.env.sleeps
    rev = r.json()["revision"]

    def cloud_value():
        now = app.get("/api/connect/files/download", params={"account": acct, "id": fid}).content
        return wb.parse(now, "xlsx")["sheets"][0]["cells"]["B1"]["v"]

    # The connection drops before the upload arrives.
    server.drop(is_upload, when="before")
    r = save(5, rev)
    if provider == "microsoft":
        assert r.status_code == 200                       # an upload with If-Match is safe to repeat, and is repeated
    else:
        assert r.status_code == 502 and "Could not reach the provider" in r.json()["detail"]
        assert cloud_value() == 4                         # unchanged, not half-written
        r = save(5, rev)                                  # Save again
        assert r.status_code == 200
    rev = r.json()["revision"]
    assert cloud_value() == 5

    # The upload arrives but the answer is lost: the same save again (or the automatic repeat) is not a conflict.
    server.drop(is_upload, when="after")
    r = save(6, rev)
    if provider == "dropbox":
        assert r.status_code == 502
        r = save(6, rev)
    assert r.status_code == 200, r.text
    assert cloud_value() == 6
    assert save(7, rev).status_code == 409                # different content on a stale revision still is one

    cloud.refresh.clear()
    cloud.expire_access_tokens()
    r = app.get("/api/connect/files/meta", params={"account": acct, "id": fid})
    assert r.status_code == 401 and r.json()["code"] == "reconnect_required"
