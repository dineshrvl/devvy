"""Secret variable values in the keychain (studio/secrets_routes.py): put, read all, delete, long
values split for Windows Credential Manager, the encrypted-file and memory fallbacks, nothing in the
log, and never on the public server or a remote runner."""
import logging
import os
import sqlite3
import sys

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "connect"))

from connectors.secrets_store import SERVICE as CONNECTIONS, SecretStore  # noqa: E402
from fakes import FakeKeyring  # noqa: E402
from public_guard import NEVER_PUBLIC, PublicGuard  # noqa: E402
from studio import secrets_routes, store_routes  # noqa: E402


def make_app():
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(secrets_routes.router)
    api.include_router(store_routes.router)
    app.include_router(api)
    return app


@pytest.fixture
def kr():
    return FakeKeyring()


@pytest.fixture
def client(tmp_path, monkeypatch, kr):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path / 'devvy.db'}")
    secrets_routes.set_store_for_tests(SecretStore(backend=kr, directory=tmp_path / "variables", service=secrets_routes.SERVICE))
    yield TestClient(make_app())
    secrets_routes.set_store_for_tests(None)


def test_put_read_all_and_delete(client, kr, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    r = client.post("/api/studio/secrets", json={"put": {"s_abc": "tok-123", "s_def": "pw-456"}}).json()
    assert r["kind"] == "keychain" and r["persistent"] is True
    assert r["stored"] == {"s_abc": "keychain", "s_def": "keychain"}
    got = client.get("/api/studio/secrets").json()
    assert got == {"kind": "keychain", "persistent": True, "values": {"s_abc": "tok-123", "s_def": "pw-456"}}
    # A service of its own, apart from cloud sign-ins.
    assert {svc for svc, _ in kr.data} == {secrets_routes.SERVICE} and secrets_routes.SERVICE != CONNECTIONS
    # Only the list of ids is kept on disk (never a value), readable by the user alone.
    assert sorted(p.name for p in (tmp_path / "variables").iterdir()) == ["index.json"]
    assert "tok-123" not in (tmp_path / "variables" / "index.json").read_text()
    assert client.delete("/api/studio/secrets/s_abc").json() == {"ok": True}
    client.post("/api/studio/secrets", json={"delete": ["s_def"]})
    assert client.get("/api/studio/secrets").json()["values"] == {}
    assert kr.data == {}
    assert "tok-123" not in caplog.text and "pw-456" not in caplog.text


def test_long_values_are_split_for_windows_credential_manager(tmp_path, monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    kr = FakeKeyring(limit=1200)          # Windows allows about 1280 characters per entry
    secrets_routes.set_store_for_tests(SecretStore(backend=kr, directory=tmp_path, service=secrets_routes.SERVICE))
    try:
        c = TestClient(make_app())
        big = "k" * 5000
        assert c.post("/api/studio/secrets", json={"put": {"cert": big}}).json()["stored"] == {"cert": "keychain"}
        assert max(len(v) for v in kr.data.values()) <= 1200
        assert c.get("/api/studio/secrets").json()["values"] == {"cert": big}
        c.delete("/api/studio/secrets/cert")
        assert kr.data == {}
    finally:
        secrets_routes.set_store_for_tests(None)


def test_encrypted_file_when_the_keychain_refuses_and_memory_without_one(tmp_path, monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    secrets_routes.set_store_for_tests(SecretStore(backend=FakeKeyring(limit=60), directory=tmp_path, service=secrets_routes.SERVICE))
    try:
        c = TestClient(make_app())
        r = c.post("/api/studio/secrets", json={"put": {"a": "v" * 200}}).json()
        assert r["stored"] == {"a": "encrypted-file"} and r["kind"] == "encrypted-file"
        assert b"vvvv" not in (tmp_path / "secrets.enc").read_bytes()
        assert c.get("/api/studio/secrets").json()["values"] == {"a": "v" * 200}
        secrets_routes.set_store_for_tests(SecretStore(backend=None, directory=tmp_path / "m", service=secrets_routes.SERVICE))
        r = c.post("/api/studio/secrets", json={"put": {"a": "x"}}).json()
        assert r == {"kind": "memory", "persistent": False, "stored": {"a": "memory"}}
        assert not (tmp_path / "m").exists()
    finally:
        secrets_routes.set_store_for_tests(None)


def test_bad_ids_and_sizes(client, monkeypatch):
    assert client.post("/api/studio/secrets", json={"put": {"../x": "v"}}).status_code == 422
    assert client.post("/api/studio/secrets", json={"put": {"__index__": "v"}}).status_code == 422
    monkeypatch.setattr(secrets_routes, "MAX_VALUE", 10)
    assert client.post("/api/studio/secrets", json={"put": {"a": "x" * 11}}).status_code == 413


def test_never_on_the_public_server_or_a_remote_runner(client, monkeypatch):
    assert "secrets" in NEVER_PUBLIC
    guarded = TestClient(PublicGuard(make_app(), allow=["secrets", "store", "media"]))
    for method, path in [("get", "/api/studio/secrets"), ("post", "/api/studio/secrets"), ("delete", "/api/studio/secrets/a")]:
        r = getattr(guarded, method)(path, **({"json": {}, "headers": {"content-length": "2"}} if method == "post" else {}))
        assert r.status_code == 404
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert client.get("/api/studio/secrets").status_code == 404
    assert client.post("/api/studio/secrets", json={"put": {"a": "b"}}).status_code == 404
    assert client.delete("/api/studio/secrets/a").status_code == 404
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert client.get("/api/studio/secrets").status_code == 404


def test_export_only_when_asked_for_and_never_logged(client, monkeypatch, caplog):
    """POST /secrets/export (#37): the values for an export file, only with include_values."""
    caplog.set_level(logging.DEBUG)
    client.post("/api/studio/secrets", json={"put": {"s_a": "tok-export-1", "s_b": "pw-export-2"}})
    assert client.post("/api/studio/secrets/export", json={}).status_code == 400
    assert client.post("/api/studio/secrets/export", json={"include_values": False}).status_code == 400
    r = client.post("/api/studio/secrets/export", json={"include_values": True}).json()
    assert r["values"] == {"s_a": "tok-export-1", "s_b": "pw-export-2"} and r["count"] == 2 and r["kind"] == "keychain"
    assert "tok-export-1" not in caplog.text and "pw-export-2" not in caplog.text
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert client.post("/api/studio/secrets/export", json={"include_values": True}).status_code == 404
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert client.post("/api/studio/secrets/export", json={"include_values": True}).status_code == 404


def test_compact_leaves_no_old_values_in_the_database_file(client, tmp_path):
    secret = "plain-text-secret-0123456789"
    env = [{"id": "default", "vars": [{"key": "token", "value": secret, "secret": True}]}]
    client.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy-studio-v2", "value": {"envs": env}, "updated": 1}]})
    env[0]["vars"][0].update(value="", sid="s1", stored="keychain")
    client.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy-studio-v2", "value": {"envs": env}, "updated": 2}]})
    assert client.post("/api/studio/store/compact").json() == {"ok": True}
    data = b"".join(p.read_bytes() for p in tmp_path.iterdir() if p.name.startswith("devvy.db"))
    assert secret.encode() not in data
    con = sqlite3.connect(str(tmp_path / "devvy.db"))
    assert con.execute("SELECT count(*) FROM devvy_app_store").fetchone()[0] == 1


class CountingKeyring(FakeKeyring):
    """Counts every time the keychain is opened (where the system may ask for a password)."""
    def __init__(self, **kw):
        super().__init__(**kw)
        self.opened = 0

    def get_password(self, service, name):
        self.opened += 1
        return super().get_password(service, name)

    def set_password(self, service, name, value):
        self.opened += 1
        return super().set_password(service, name, value)


def test_no_secrets_means_the_keychain_is_never_opened(tmp_path, monkeypatch):
    """Starting the app with no secret values must not open the keychain: no password prompt."""
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    kr = CountingKeyring()
    monkeypatch.setattr("connectors.secrets_store._default_backend", lambda: kr)
    secrets_routes.set_store_for_tests(None)
    try:
        c = TestClient(make_app())
        for _ in range(3):  # every start of the app reads the values
            assert c.get("/api/studio/secrets").json() == {"kind": "keychain", "persistent": True, "values": {}}
        assert kr.opened == 0
        # Once a value is saved, the keychain is used for it, and the next start reads it from there.
        c.post("/api/studio/secrets", json={"put": {"s_1": "v"}})
        assert kr.opened > 0
        assert c.get("/api/studio/secrets").json()["values"] == {"s_1": "v"}
        # Removing the last value returns to never opening it.
        c.delete("/api/studio/secrets/s_1")
        kr.opened = 0
        assert c.get("/api/studio/secrets").json()["values"] == {}
        assert kr.opened == 0
    finally:
        secrets_routes.set_store_for_tests(None)


def test_an_older_version_list_in_the_keychain_is_read_once(tmp_path, monkeypatch):
    """Upgrading: the list an older version kept in the keychain is read once, then from the file."""
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    kr = CountingKeyring()
    kr.data[(secrets_routes.SERVICE, "__index__")] = '["s_old"]'
    kr.data[(secrets_routes.SERVICE, "s_old")] = "kept"
    secrets_routes.set_store_for_tests(SecretStore(backend=kr, directory=tmp_path / "v", service=secrets_routes.SERVICE))
    try:
        c = TestClient(make_app())
        assert c.get("/api/studio/secrets").json()["values"] == {"s_old": "kept"}
        assert (tmp_path / "v" / "index.json").read_text() == '["s_old"]'
        kr.opened = 0
        assert c.get("/api/studio/secrets").json()["values"] == {"s_old": "kept"}
        assert kr.opened == 1  # the value itself, not the list
        # The keychain's copy of the list is kept for the older version.
        c.post("/api/studio/secrets", json={"put": {"s_new": "x"}})
        assert secrets_routes.secret_store().get("__index__") == '["s_new", "s_old"]'
    finally:
        secrets_routes.set_store_for_tests(None)
