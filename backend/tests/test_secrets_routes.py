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
    assert not (tmp_path / "variables").exists() or list((tmp_path / "variables").iterdir()) == []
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
