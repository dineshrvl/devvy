from fastapi.testclient import TestClient


def _client(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    monkeypatch.setenv("DEVVY_LICENSE_ADMIN_TOKEN", "a" * 30)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    from licensing import contact
    contact._recent.clear()
    from licensing.app import app
    return TestClient(app), contact


MSG = {"topic": "enterprise", "name": "Asha", "email": "asha@example.com", "company": "Acme", "size": "51-250",
       "message": "We want a quote for 120 people.", "elapsed_ms": 9000}


def test_contact_form_stores_the_message(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    assert c.post("/api/licensing/contact", json=MSG).json() == {"ok": True}
    rows = c.get("/api/licensing/admin/contacts", headers={"Authorization": "Bearer " + "a" * 30}).json()
    assert rows[0]["company"] == "Acme" and rows[0]["size"] == "51-250" and rows[0]["emailed"] == 0
    assert c.get("/api/licensing/admin/contacts").status_code == 401


def test_contact_form_drops_bots_and_limits_floods(tmp_path, monkeypatch):
    c, _ = _client(tmp_path, monkeypatch)
    assert c.post("/api/licensing/contact", json={**MSG, "website": "http://spam"}).json() == {"ok": True}
    assert c.post("/api/licensing/contact", json={**MSG, "elapsed_ms": 300}).json() == {"ok": True}
    rows = c.get("/api/licensing/admin/contacts", headers={"Authorization": "Bearer " + "a" * 30}).json()
    assert rows == []
    codes = [c.post("/api/licensing/contact", json=MSG).status_code for _ in range(6)]
    assert codes[:5] == [200] * 5 and codes[5] == 429
    assert c.post("/api/licensing/contact", json={**MSG, "email": "nope"}).status_code == 422
