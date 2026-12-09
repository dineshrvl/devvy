"""Request a tool: POST /api/licensing/requests from the website and the apps."""
from fastapi.testclient import TestClient

ADMIN = {"Authorization": "Bearer " + "a" * 30}
REQ = {"tool": "CSV to Parquet", "detail": "Keep the column types.", "email": "asha@example.com", "notify": True,
       "plan": "pro", "source": "vscode", "elapsed_ms": 5000}


def _client(tmp_path, monkeypatch, smtp=False):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    monkeypatch.setenv("DEVVY_LICENSE_ADMIN_TOKEN", "a" * 30)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.delenv("REQUESTS_TO", raising=False)
    from licensing import contact, mailer
    contact._recent.clear()
    sent = []
    if smtp:
        monkeypatch.setattr(mailer, "send", lambda to, subject, body, reply_to="": sent.append((to, subject, body, reply_to)) or True)
    from licensing.app import app
    return TestClient(app), sent


def _rows(c):
    return c.get("/api/licensing/admin/requests", headers=ADMIN).json()


def test_request_is_stored_and_emailed(tmp_path, monkeypatch):
    c, sent = _client(tmp_path, monkeypatch, smtp=True)
    assert c.post("/api/licensing/requests", json=REQ).json() == {"ok": True}
    rows = _rows(c)
    assert len(rows) == 1
    r = rows[0]
    assert (r["tool"], r["email"], r["notify"], r["plan"], r["source"], r["emailed"]) == ("CSV to Parquet", "asha@example.com", 1, "pro", "vscode", 1)
    to, subject, body, reply_to = sent[0]
    assert to == "admin@thedevvy.com" and "CSV to Parquet" in subject and reply_to == "asha@example.com"
    assert "Keep the column types." in body and "Tell them when it is ready: yes" in body
    assert c.get("/api/licensing/admin/requests").status_code == 401


def test_email_is_optional_and_notify_needs_one(tmp_path, monkeypatch):
    c, sent = _client(tmp_path, monkeypatch, smtp=True)
    body = {**REQ, "email": "", "notify": True, "plan": "community", "source": "nonsense"}
    assert c.post("/api/licensing/requests", json=body).status_code == 200
    r = _rows(c)[0]
    assert r["email"] == "" and r["notify"] == 0 and r["plan"] == "free" and r["source"] == "web"
    assert sent[0][3] == ""


def test_validation(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    assert c.post("/api/licensing/requests", json={**REQ, "tool": " "}).status_code == 422
    assert c.post("/api/licensing/requests", json={**REQ, "tool": "x" * 121}).status_code == 422
    assert c.post("/api/licensing/requests", json={**REQ, "detail": "x" * 1501}).status_code == 422
    assert c.post("/api/licensing/requests", json={**REQ, "email": "nope"}).status_code == 422
    assert c.post("/api/licensing/requests", json={"detail": "no tool"}).status_code == 422
    assert _rows(c) == []


def test_bots_dropped_and_floods_limited(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    assert c.post("/api/licensing/requests", json={**REQ, "website": "http://spam"}).json() == {"ok": True}
    assert c.post("/api/licensing/requests", json={**REQ, "elapsed_ms": 200}).json() == {"ok": True}
    assert _rows(c) == []
    codes = [c.post("/api/licensing/requests", json=REQ).status_code for _ in range(6)]
    assert codes[:5] == [200] * 5 and codes[5] == 429
    # The limit is its own: the contact form still works from the same address.
    msg = {"topic": "other", "name": "Asha", "email": "asha@example.com", "message": "Hello there.", "elapsed_ms": 9000}
    assert c.post("/api/licensing/contact", json=msg).status_code == 200


def test_line_breaks_do_not_reach_the_subject(tmp_path, monkeypatch):
    c, sent = _client(tmp_path, monkeypatch, smtp=True)
    c.post("/api/licensing/requests", json={**REQ, "tool": "Thing\r\nBcc: victim@example.com"})
    assert "\n" not in sent[0][1] and "\r" not in sent[0][1]


def test_apps_may_post_from_any_origin(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    pre = c.options("/api/licensing/requests", headers={"Origin": "vscode-webview://abc", "Access-Control-Request-Method": "POST",
                                                        "Access-Control-Request-Headers": "content-type"})
    assert pre.status_code == 200 and pre.headers["access-control-allow-origin"] == "*"
    r = c.post("/api/licensing/requests", json=REQ, headers={"Origin": "tauri://localhost"})
    assert r.headers["access-control-allow-origin"] == "*" and "access-control-allow-credentials" not in r.headers
    # Other licence routes keep the website-only rules.
    pre = c.options("/api/licensing/activate", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert pre.headers.get("access-control-allow-origin") != "*"
