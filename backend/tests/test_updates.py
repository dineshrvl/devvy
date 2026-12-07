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


def test_double_opt_in_then_unsubscribe(tmp_path, monkeypatch):
    c, sent = _client(tmp_path, monkeypatch, smtp=True)
    r = c.post("/api/licensing/updates/subscribe", json={"email": "Asha@Example.com", "source": "footer", "elapsed_ms": 5000})
    assert r.json() == {"ok": True, "confirm_by_email": True}
    assert sent[0][0] == "asha@example.com" and "/updates/confirm?t=" in sent[0][1]
    assert c.get("/api/licensing/admin/updates", headers=ADMIN).json() == []  # not confirmed yet
    token = sent[0][1].split("confirm?t=")[1].split()[0]
    assert "subscribed" in c.get(f"/api/licensing/updates/confirm?t={token}").text
    rows = c.get("/api/licensing/admin/updates", headers=ADMIN).json()
    assert [x["email"] for x in rows] == ["asha@example.com"] and rows[0]["source"] == "footer"
    # Signing up again once confirmed sends nothing and says the same thing.
    assert c.post("/api/licensing/updates/subscribe", json={"email": "asha@example.com", "elapsed_ms": 5000}).json()["ok"]
    assert len(sent) == 1
    c.get(rows[0]["unsubscribe"].split("api.thedevvy.com")[1])
    assert c.get("/api/licensing/admin/updates", headers=ADMIN).json() == []
    assert "expired" in c.get(f"/api/licensing/updates/confirm?t={token}").text


def test_without_smtp_waits_then_sends(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    r = c.post("/api/licensing/updates/subscribe", json={"email": "b@example.com", "elapsed_ms": 5000})
    assert r.json() == {"ok": True, "confirm_by_email": False}
    assert c.post("/api/licensing/admin/updates/send-confirmations", headers=ADMIN).status_code == 409
    assert [x["email"] for x in c.get("/api/licensing/admin/updates?confirmed=false", headers=ADMIN).json()] == ["b@example.com"]
    from licensing import mailer
    sent = []
    monkeypatch.setattr(mailer, "configured", lambda: True)
    monkeypatch.setattr(mailer, "send", lambda to, s, b, reply_to="": sent.append(to) or True)
    assert c.post("/api/licensing/admin/updates/send-confirmations", headers=ADMIN).json() == {"sent": 1}
    assert c.post("/api/licensing/admin/updates/send-confirmations", headers=ADMIN).json() == {"sent": 0}
    assert sent == ["b@example.com"]


def test_bots_floods_and_admin_guard(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    assert c.post("/api/licensing/updates/subscribe", json={"email": "x@example.com", "website": "spam"}).json() == {"ok": True}
    assert c.post("/api/licensing/updates/subscribe", json={"email": "x@example.com", "elapsed_ms": 200}).json() == {"ok": True}
    assert c.get("/api/licensing/admin/updates?confirmed=false", headers=ADMIN).json() == []
    assert c.get("/api/licensing/admin/updates").status_code == 401
    assert c.post("/api/licensing/updates/subscribe", json={"email": "nope"}).status_code == 422
    codes = [c.post("/api/licensing/updates/subscribe", json={"email": f"u{i}@example.com", "elapsed_ms": 5000}).status_code for i in range(11)]
    assert codes[:10] == [200] * 10 and codes[10] == 429
