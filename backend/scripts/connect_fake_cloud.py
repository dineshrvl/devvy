#!/usr/bin/env python3
"""Cloud connections against fake Google, Microsoft and Dropbox servers on this computer. For development and tests only.

    cd backend && python3 scripts/connect_fake_cloud.py [--port 8001] [--cloud-port 0]

Serves the app's /api/connect routes on http://127.0.0.1:<port> (the address the studio uses by default).
Every provider call goes to tests/connect/fake_http.FakeCloudServer instead of the internet, with
seeded files: a Google Sheet "Budget" (two tabs, a formula), "Big sheet" (20,000 rows), Budget.xlsx in
OneDrive and in Dropbox. "Connect" approves at once on the fake consent page. Tokens are kept in a
temporary folder, never in the keychain.

Make the fake misbehave while the app runs (JSON body; `match` is a substring of the request URL):
    POST /fake/fail   {"match": ":batchUpdate", "status": 429, "retry_after": 2, "times": 1}
    POST /fake/drop   {"match": ":batchUpdate", "when": "before" | "after"}
    POST /fake/expire                          access tokens stop working (the app refreshes them)
    POST /fake/revoke                          refresh tokens stop working too (the app asks to connect again)
    POST /fake/edit   {"sheet": "Plan", "cell": "B2", "value": 5}    someone else edits "Budget"
    GET  /fake/state                           the Budget sheet's values

Nothing here is part of the app: production builds never load tests/, so they cannot be pointed elsewhere.
"""
from __future__ import annotations

import argparse
import os
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / "tests" / "connect")]


def build(port: int, cloud_port: int = 0):
    import httpx
    from fastapi import Body, FastAPI
    from fastapi.middleware.cors import CORSMiddleware

    from connectors import connect_router
    from connectors.routes import Services, set_services
    from connectors.secrets_store import SecretStore
    from connectors import workbook as wb
    from fake_http import FakeCloudServer, ToFakeCloud
    from fakes import FakeCloud, FakeKeyring

    cloud = FakeCloud()
    server = FakeCloudServer(cloud, port=cloud_port).start()
    budget = cloud.s_add("Budget", {"Plan": {"A1": "Item", "B1": "Cost", "A2": "Rent", "B2": 1200, "A3": "Power", "B3": 80,
                                             "A4": "Total", "B4": "=SUM(B2:B3)"},
                                    "Notes": {"A1": "Zürich 😀", "A2": "second tab"}}, fid="1BudgetFakeSheet0000000000000000000000000000")
    cloud.s_add("Big sheet", {"Data": {f"{c}{r}": (r if c == "A" else f"row {r}") for r in range(1, 20_001) for c in "AB"}}, fid="1BigFakeSheet000000000000000000000000000000")
    book = wb.to_xlsx({"sheets": [{"name": "Sheet1", "cells": {"A1": {"v": "Total"}, "B1": {"v": 1}}}]})
    cloud.m_add("Budget.xlsx", book)
    cloud.d_add("/Budget.xlsx", book)

    data = Path(tempfile.mkdtemp(prefix="devvy-fake-cloud-"))
    os.environ["DEVVY_DATA_DIR"] = str(data)
    environ = {"DEVVY_GOOGLE_CLIENT_ID": "g-client", "DEVVY_GOOGLE_CLIENT_SECRET": "g-secret",
               "DEVVY_MICROSOFT_CLIENT_ID": "m-client", "DEVVY_DROPBOX_CLIENT_ID": "d-client",
               "DEVVY_CONNECT_REDIRECT_BASE": f"http://127.0.0.1:{port}"}

    def open_browser(url: str) -> bool:
        # What the user's browser does: show the consent page (approves at once) and follow it back to the app.
        consent = httpx.get(server.browser_url(url), follow_redirects=False)
        import threading
        threading.Thread(target=lambda: httpx.get(consent.headers["location"], timeout=30), daemon=True).start()
        return True

    services = Services(secrets=SecretStore(backend=FakeKeyring(), directory=data), directory=data, environ=environ,
                        client_factory=lambda: httpx.AsyncClient(transport=ToFakeCloud(server.base)), open_browser=open_browser)
    set_services(services)

    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$", allow_methods=["*"],
                       allow_headers=["*"])
    app.include_router(connect_router, prefix="/api")

    def matcher(match: str):
        return lambda rq: match in str(rq.url)

    @app.post("/fake/fail")
    def fail(body: dict = Body(...)):
        headers = {"Retry-After": str(body["retry_after"])} if body.get("retry_after") is not None else {}
        for _ in range(int(body.get("times", 1))):
            cloud.fail.append((matcher(body["match"]), httpx.Response(int(body.get("status", 429)), headers=headers,
                                                                      json={"error": {"code": int(body.get("status", 429))}})))
        return {"ok": True}

    @app.post("/fake/drop")
    def drop(body: dict = Body(...)):
        server.drop(matcher(body["match"]), body.get("when", "before"))
        return {"ok": True}

    @app.post("/fake/expire")
    def expire():
        cloud.expire_access_tokens()
        return {"ok": True}

    @app.post("/fake/revoke")
    def revoke():
        cloud.refresh.clear()
        cloud.expire_access_tokens()
        return {"ok": True}

    @app.post("/fake/edit")
    def edit(body: dict = Body(...)):
        with server.lock:
            cloud.s_set(budget, body.get("sheet", "Plan"), body["cell"], body.get("value"))
        return {"ok": True}

    @app.get("/fake/state")
    def state():
        return {s["properties"]["title"]: cloud.s_values(budget, s["properties"]["title"]) for s in cloud.g_sheets[budget]["sheets"]}

    return app, server, data


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--port", type=int, default=8001)
    ap.add_argument("--cloud-port", type=int, default=0)
    a = ap.parse_args()
    import uvicorn
    app, server, data = build(a.port, a.cloud_port)
    print(f"Fake cloud on {server.base}; /api/connect on http://127.0.0.1:{a.port}; app data in {data}", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
