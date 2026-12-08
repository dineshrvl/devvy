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


def test_line_breaks_in_the_form_do_not_break_the_email(tmp_path, monkeypatch):
    c, contact = _client(tmp_path, monkeypatch)
    monkeypatch.setenv("SMTP_HOST", "smtp.example")
    monkeypatch.setenv("SMTP_FROM", "Devvy <noreply@example.com>")
    monkeypatch.setenv("SMTP_STARTTLS", "0")
    sent = []

    class FakeSMTP:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def send_message(self, msg):
            sent.append(msg)
    from licensing import mailer
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    r = c.post("/api/licensing/contact", json={**MSG, "company": "Acme\r\nBcc: victim@example.com"})
    assert r.status_code == 200
    assert len(sent) == 1 and "\n" not in sent[0]["Subject"] and sent[0]["Bcc"] is None
