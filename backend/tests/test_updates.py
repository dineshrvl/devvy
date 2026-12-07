from fastapi.testclient import TestClient

ADMIN = {"Authorization": "Bearer " + "a" * 30}


def _client(tmp_path, monkeypatch, smtp=False):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    monkeypatch.setenv("DEVVY_LICENSE_ADMIN_TOKEN", "a" * 30)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    from licensing import contact, mailer
    contact._recent.clear()
    sent = []
    if smtp:
        monkeypatch.setattr(mailer, "configured", lambda: True)
        monkeypatch.setattr(mailer, "send", lambda to, subject, body, reply_to="": sent.append((to, body)) or True)
    from licensing.app import app
    return TestClient(app), sent


def test_one_click_then_unsubscribe(tmp_path, monkeypatch):
    c, sent = _client(tmp_path, monkeypatch, smtp=True)
    r = c.post("/api/licensing/updates/subscribe", json={"email": "Asha@Example.com", "source": "footer", "elapsed_ms": 5000})
    assert r.json() == {"ok": True} and sent == []  # no confirmation email: subscribed at once
    rows = c.get("/api/licensing/admin/updates", headers=ADMIN).json()
    assert [x["email"] for x in rows] == ["asha@example.com"] and rows[0]["source"] == "footer"
    # Signing up again says the same thing and changes nothing.
    assert c.post("/api/licensing/updates/subscribe", json={"email": "asha@example.com", "elapsed_ms": 5000}).json() == {"ok": True}
    assert len(c.get("/api/licensing/admin/updates", headers=ADMIN).json()) == 1
    c.get(rows[0]["unsubscribe"].split("api.thedevvy.com")[1])
    assert c.get("/api/licensing/admin/updates", headers=ADMIN).json() == []


def test_earlier_unconfirmed_sign_ups_count(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    from licensing import server, updates
    with server._db() as con:
        con.execute("CREATE TABLE IF NOT EXISTS update_subscribers (email TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, source TEXT, created_at TEXT NOT NULL, confirm_sent_at TEXT, confirmed_at TEXT)")
        con.execute("INSERT INTO update_subscribers (email, token, created_at) VALUES ('old@example.com', 'tok', '2026-12-01T00:00:00Z')")
    assert [x["email"] for x in c.get("/api/licensing/admin/updates", headers=ADMIN).json()] == ["old@example.com"]
    assert "subscribed" in c.get("/api/licensing/updates/confirm?t=tok").text


def test_bots_floods_and_admin_guard(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    assert c.post("/api/licensing/updates/subscribe", json={"email": "x@example.com", "website": "spam"}).json() == {"ok": True}
    assert c.post("/api/licensing/updates/subscribe", json={"email": "x@example.com", "elapsed_ms": 200}).json() == {"ok": True}
    assert c.get("/api/licensing/admin/updates?confirmed=false", headers=ADMIN).json() == []
    assert c.get("/api/licensing/admin/updates").status_code == 401
    assert c.post("/api/licensing/updates/subscribe", json={"email": "nope"}).status_code == 422
    codes = [c.post("/api/licensing/updates/subscribe", json={"email": f"u{i}@example.com", "elapsed_ms": 5000}).status_code for i in range(11)]
    assert codes[:10] == [200] * 10 and codes[10] == 429
