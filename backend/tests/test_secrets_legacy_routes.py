"""macOS (key-file mode): what tells the engine an older version may have left secrets in the keychain, read
from files on disk only, and the Unlock / Start fresh routes for every store (variables, databases, cloud
connections)."""
import json
import os
import sys

import pytest
from cryptography.fernet import Fernet
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "connect"))

import connectors.secrets_store as ss  # noqa: E402
from connectors.secrets_store import VAULT_ACCOUNT, VAULT_SERVICE, SecretStore  # noqa: E402
from fakes import FakeKeyring  # noqa: E402
from studio import db_routes, secrets_routes, store_routes  # noqa: E402


class Forbidden:
    priority = 1

    def __init__(self):
        self.calls = []

    def get_password(self, *a):
        self.calls.append(a)
        raise AssertionError("the keychain was read")

    set_password = delete_password = get_password


@pytest.fixture
def mac(tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "appdata"))
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path / 'devvy.db'}")
    monkeypatch.delenv("DEVVY_SECRETS_BACKEND", raising=False)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    forbidden = Forbidden()
    monkeypatch.setattr(ss, "_default_backend", lambda: forbidden)
    ss._vaults.clear()
    ss._unlock_vault = None
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(secrets_routes.router)
    api.include_router(store_routes.router)
    app.include_router(api)
    client = TestClient(app)

    def stores():
        return [secrets_routes.secret_store(), db_routes.secret_store()]
    secrets_routes.set_store_for_tests(None)
    db_routes.set_store_for_tests(None)
    secrets_routes.set_engine_stores_for_tests(stores)
    client.forbidden = forbidden
    client.data = tmp_path / "appdata"
    client.use_keychain = lambda kr: monkeypatch.setattr(ss, "_default_backend", lambda: kr)
    yield client
    secrets_routes.set_store_for_tests(None)
    db_routes.set_store_for_tests(None)
    secrets_routes.set_engine_stores_for_tests(None)
    ss._vaults.clear()
    ss._unlock_vault = None


def save_app_data(client, key, value):
    """What the app saves in the engine's database (a window's localStorage item, as text)."""
    r = client.post("/api/studio/store", json={"items": [{"ns": "ls", "key": key, "value": json.dumps(value), "updated": 1}]})
    assert r.status_code == 200


ENVS = [{"id": "e1", "name": "Dev", "vars": [
    {"key": "token", "value": "", "secret": True, "sid": "v.old1", "stored": "keychain"},
    {"key": "plain", "value": "x"},
    {"key": "vscode", "value": "", "secret": True, "sid": "v.host1", "stored": "host"}]}]
CONNS = [{"id": "db_pg", "kind": "postgres"}, {"id": "db_lite", "kind": "sqlite", "ssh": {"enabled": False}},
         {"id": "db_tun", "kind": "duckdb", "ssh": {"enabled": True}}]


def test_a_new_user_is_never_asked_anything(mac):
    st = mac.get("/api/studio/secrets/keychain").json()
    assert st["keychain"] == "not-used" and st["legacy"] is False and "user folder" in st["message"]
    assert mac.post("/api/studio/secrets", json={"put": {"v.a": "1"}}).json()["kind"] == "encrypted-file"
    assert mac.get("/api/studio/secrets").json()["values"] == {"v.a": "1"}
    assert mac.forbidden.calls == []


def test_secret_variables_and_db_connections_on_disk_are_seen_without_the_keychain(mac):
    save_app_data(mac, "devvy-envs", ENVS)
    save_app_data(mac, db_routes.CONNECTIONS_KEY, CONNS)
    assert secrets_routes._legacy_keys() == ["__index__", "v.old1"]
    assert db_routes._legacy_keys() == ["conn:db_pg", "conn:db_tun"]
    r = mac.get("/api/studio/secrets")
    assert r.status_code == 200 and r.json()["keychain"] == "locked-legacy" and r.json()["values"] == {}
    assert db_routes.secret_store().status()["keychain"] == "locked-legacy"
    assert mac.forbidden.calls == []


def test_unlock_moves_every_store_under_the_key_file(mac):
    save_app_data(mac, "devvy-envs", ENVS)
    save_app_data(mac, db_routes.CONNECTIONS_KEY, CONNS)
    key = Fernet.generate_key().decode()
    d = mac.data / "databases"
    d.mkdir(parents=True)
    (d / "vault.enc").write_bytes(Fernet(key.encode()).encrypt(json.dumps(
        {"secrets": {"conn:db_pg": json.dumps({"password": "pg-pw"})}, "checked": []}).encode()))
    kr = FakeKeyring()
    kr.data[(VAULT_SERVICE, VAULT_ACCOUNT)] = key
    kr.data[(secrets_routes.SERVICE, "__index__")] = 'val:["v.old1"]'
    kr.data[(secrets_routes.SERVICE, "v.old1")] = "val:tok"
    mac.use_keychain(kr)
    r = mac.post("/api/studio/secrets/legacy/unlock").json()
    assert r["keychain"] == "not-used" and all(s["legacy"] is False for s in r["stores"])
    assert mac.get("/api/studio/secrets").json()["values"] == {"v.old1": "tok"}
    assert db_routes.load_secrets("db_pg") == {"password": "pg-pw"}
    assert not (d / "vault.enc").exists()


def test_start_fresh_for_every_store(mac):
    save_app_data(mac, "devvy-envs", ENVS)
    d = mac.data / "databases"
    d.mkdir(parents=True)
    (d / "vault.enc").write_bytes(b"old")
    r = mac.post("/api/studio/secrets/legacy/fresh").json()
    assert r["keychain"] == "not-used" and all(s["legacy"] is False for s in r["stores"])
    assert (d / "vault.enc.old").read_bytes() == b"old"
    assert mac.forbidden.calls == []


def test_the_legacy_routes_are_never_on_the_public_server(mac, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert mac.post("/api/studio/secrets/legacy/unlock").status_code in (403, 404)
    assert mac.post("/api/studio/secrets/legacy/fresh").status_code in (403, 404)


def test_cloud_connections_name_their_accounts_and_client_secrets(tmp_path, monkeypatch):
    from connectors.routes import Services
    d = tmp_path / "connect"
    d.mkdir()
    (d / "accounts.json").write_text(json.dumps([{"id": "google:1", "provider": "google"}]))
    (d / "config.json").write_text(json.dumps({"microsoft": {"client_id": "abc"}}))
    s = Services(secrets=SecretStore(backend=FakeKeyring(), directory=d), directory=d)
    assert sorted(s.secrets.legacy_keys()) == ["client-secret:microsoft", "refresh:google:1"]
