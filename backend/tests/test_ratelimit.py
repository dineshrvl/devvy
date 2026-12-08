"""The shared caller-address helper and the bounded rate limiter (ratelimit.py), and their use by
the licence server's throttles."""
from fastapi.testclient import TestClient

import ratelimit
from ratelimit import Limiter, client_ip


def scope(xff=None, peer="172.18.0.2"):
    headers = [(b"x-forwarded-for", xff.encode())] if xff is not None else []
    return {"headers": headers, "client": (peer, 1234)}


def test_address_is_the_last_public_forwarded_entry():
    assert client_ip(scope("6.6.6.6, 9.9.9.9"), True) == "9.9.9.9"
    assert client_ip(scope("6.6.6.6, 9.9.9.9, 172.18.0.1"), True) == "9.9.9.9"
    # Entries that are not addresses are skipped, not taken as the caller.
    assert client_ip(scope("9.9.9.9, not-an-ip"), True) == "9.9.9.9"
    assert client_ip(scope("garbage"), True) == "172.18.0.2"
    # Only private entries: the one our proxy saw last.
    assert client_ip(scope("10.0.0.9, 192.168.1.4"), True) == "192.168.1.4"
    # Without a trusted proxy the header is ignored.
    assert client_ip(scope("9.9.9.9"), False) == "172.18.0.2"
    assert client_ip({"headers": []}, True) == "unknown"


def test_limiter_counts_per_key_and_waits():
    now = [0.0]
    lim = Limiter(2, 60, clock=lambda: now[0])
    assert lim.hit("a") is None and lim.hit("a") is None
    assert lim.hit("a") == 61
    assert lim.hit("b") is None
    now[0] = 61
    assert lim.hit("a") is None


def test_limiter_forgets_idle_keys():
    now = [0.0]
    lim = Limiter(5, 10, clock=lambda: now[0])
    for i in range(100):
        lim.hit(f"k{i}")
    assert len(lim) == 100
    now[0] = 30
    lim.hit("fresh")
    assert len(lim) == 1


def test_a_full_table_drops_the_oldest_keys_not_everyone():
    now = [0.0]
    lim = Limiter(1, 3600, max_keys=3, clock=lambda: now[0])
    lim.hit("busy")
    for k in ("x", "y"):
        lim.hit(k)
    lim.hit("busy")  # refused, but used most recently
    lim.hit("z")     # over the cap: the least recently used ("x") goes
    assert len(lim) == 3
    assert lim.hit("busy") is not None  # still limited: the table was not wiped
    assert lim.hit("x") is None          # forgotten, so counted afresh


def test_licence_throttles_key_on_the_forwarded_address(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    from licensing import server
    from licensing.app import app
    server._attempts.clear()
    c = TestClient(app)
    # A caller cannot reset its own limit by sending a new left-most address each time.
    codes = [c.post("/api/licensing/devices", json={"key": "nope"},
                    headers={"x-forwarded-for": f"1.2.3.{i}, 9.9.9.9"}).status_code for i in range(21)]
    assert codes[:20] == [400] * 20 and codes[20] == 429
    # Another caller (another proxy-appended address) is not affected.
    assert c.post("/api/licensing/devices", json={"key": "nope"}, headers={"x-forwarded-for": "8.8.4.4"}).status_code == 400


def test_contact_limit_ignores_spoofed_left_most_entries(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_LICENSE_DB", str(tmp_path / "l.db"))
    monkeypatch.delenv("SMTP_HOST", raising=False)
    from licensing import contact
    from licensing.app import app
    contact._recent.clear()
    c = TestClient(app)
    msg = {"topic": "other", "name": "A", "email": "a@example.com", "message": "Hello there", "elapsed_ms": 9000}
    codes = [c.post("/api/licensing/contact", json=msg, headers={"x-forwarded-for": f"5.5.5.{i}, 9.9.9.9"}).status_code
             for i in range(6)]
    assert codes == [200] * 5 + [429]
    assert isinstance(contact._recent, ratelimit.Limiter)
