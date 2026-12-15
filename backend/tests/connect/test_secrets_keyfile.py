"""macOS by default: the vault key is in a file in the user's folder and the engine never calls the keychain
on its own. Secrets of older versions wait for Unlock (read once, then kept under the key file) or Start fresh.

macOS is simulated by setting sys.platform to "darwin" (the `mac` fixture). The keychain is played by the
fake `security` script of test_mac_security_keychain.py and an in-memory keyring; in the tests where the
keychain must not be touched, both fail the test when called.
"""
import json
import os
import stat
import sys
import threading

import pytest
from cryptography.fernet import Fernet

import connectors.secrets_store as ss
from connectors.secrets_store import (CLI_ACCOUNT, CLI_SERVICE, FILE_MESSAGE, LEGACY_MESSAGE, VAULT_ACCOUNT,
                                      VAULT_SERVICE, LocalKeyFile, MacSecurityKeychain, SecretStore)
from fakes import FakeKeyring
from test_mac_security_keychain import OldKeyring, security  # noqa: F401 - the fake `security` fixture

CONN = "Devvy Studio Connections"
VARS = "Devvy Studio Variables"


class Forbidden:
    """A keychain that must never be asked."""
    priority = 1

    def __init__(self):
        self.calls = []

    def get_password(self, *a):
        self.calls.append(("get",) + a)
        raise AssertionError(f"the keychain was read: {a}")

    def set_password(self, *a):
        self.calls.append(("set",) + a[:2])
        raise AssertionError(f"the keychain was written: {a[:2]}")

    def delete_password(self, *a):
        self.calls.append(("delete",) + a)
        raise AssertionError(f"the keychain was asked to delete: {a}")


def restart():
    """A new engine process: nothing kept in memory."""
    ss._vaults.clear()
    ss._unlock_vault = None


@pytest.fixture
def mac(tmp_path, monkeypatch):
    """macOS, with the app data folder in tmp_path and no keychain allowed unless a test provides one."""
    monkeypatch.setattr(sys, "platform", "darwin")
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "appdata"))
    monkeypatch.delenv("DEVVY_SECRETS_BACKEND", raising=False)
    forbidden = Forbidden()
    monkeypatch.setattr(ss, "_default_backend", lambda: forbidden)
    runs = []
    real_run = ss.subprocess.run

    def spy(args, **kw):
        runs.append(args)
        return real_run(args, **kw)
    monkeypatch.setattr(ss.subprocess, "run", spy)
    restart()

    class M:
        keychain = forbidden
        security_runs = runs
        data = tmp_path / "appdata"
        key_file = tmp_path / "appdata" / "keys" / "vault.key"

        @staticmethod
        def use_keychain(kr):
            monkeypatch.setattr(ss, "_default_backend", lambda: kr)

        @staticmethod
        def no_keychain_calls():
            return forbidden.calls == [] and runs == []
    yield M
    restart()


def store(m, name, service=VARS, **kw):
    d = m.data / name
    d.mkdir(parents=True, exist_ok=True)
    return SecretStore(directory=d, service=service, **kw)


def old_vault(directory, key, secrets, checked=()):
    """A vault.enc as the previous version wrote it (its key was in the keychain)."""
    directory.mkdir(parents=True, exist_ok=True)
    body = {"secrets": secrets, "checked": sorted(checked)}
    (directory / "vault.enc").write_bytes(Fernet(key.encode()).encrypt(json.dumps(body).encode()))


# ---------------------------------------------------------------------------------- a new user

def test_a_new_user_gets_a_key_file_and_the_keychain_is_never_asked(mac):
    s = store(mac, "variables")
    st = s.status()
    assert st == {"kind": "encrypted-file", "persistent": True, "keychain": "not-used", "message": FILE_MESSAGE,
                  "legacy": False}
    assert s.set("token", "s3cr3t") == "encrypted-file"
    assert s.get("token") == "s3cr3t"
    assert mac.key_file.exists()
    assert stat.S_IMODE(mac.key_file.stat().st_mode) == 0o600
    assert stat.S_IMODE(mac.key_file.parent.stat().st_mode) == 0o700
    assert (mac.data / "variables" / "local-vault.enc").exists()
    assert not (mac.data / "variables" / "vault.enc").exists()
    assert b"s3cr3t" not in (mac.data / "variables" / "local-vault.enc").read_bytes()

    restart()                                                    # an update: a new engine
    again = store(mac, "variables")
    assert again.get("token") == "s3cr3t"
    again.delete("token")
    assert again.get("token") is None
    assert again.retry()["keychain"] == "not-used"               # Try again never asks either
    assert mac.no_keychain_calls()


def test_every_store_shares_the_one_key_file(mac):
    stores = [store(mac, "connect", CONN), store(mac, "variables", VARS), store(mac, "databases", "Devvy Database Studio")]
    for n, s in enumerate(stores):
        s.set("k", f"v{n}")
    key = mac.key_file.read_text()
    restart()
    again = [store(mac, d, s._service) for d, s in zip(("connect", "variables", "databases"), stores)]
    assert [s.get("k") for s in again] == ["v0", "v1", "v2"]
    assert mac.key_file.read_text() == key
    assert list(mac.key_file.parent.iterdir()) == [mac.key_file]
    assert mac.no_keychain_calls()


def test_a_second_engine_making_the_key_at_the_same_moment_keeps_the_first(tmp_path):
    p = tmp_path / "keys" / "vault.key"
    a, b = LocalKeyFile(p), LocalKeyFile(p)
    a.set_password(VAULT_SERVICE, VAULT_ACCOUNT, "first")
    b.set_password(VAULT_SERVICE, VAULT_ACCOUNT, "second")
    assert b.get_password(VAULT_SERVICE, VAULT_ACCOUNT) == "first"
    assert a.get_password(CONN, "anything") is None              # nothing but the vault key, ever


def test_names_of_new_secrets_are_never_taken_for_old_ones(mac):
    accounts = []
    s = store(mac, "connect", CONN, legacy_keys=lambda: accounts)
    assert s.status()["legacy"] is False                         # nothing on disk at the first run
    accounts.append("refresh:google:1")                          # signed in since: not from an older version
    s.set("refresh:google:1", "tok")
    s.delete("refresh:google:1")
    assert s.status()["legacy"] is False
    assert mac.no_keychain_calls()


# ---------------------------------------------------------------------------- secrets of an older version

def test_an_old_vault_without_a_key_file_is_locked_legacy_and_nothing_asks(mac):
    old_vault(mac.data / "variables", Fernet.generate_key().decode(), {"a": "1"})
    s = store(mac, "variables")
    st = s.status()
    assert st["keychain"] == "locked-legacy" and st["legacy"] is True
    assert st["message"] == LEGACY_MESSAGE
    assert st["kind"] == "encrypted-file" and st["persistent"] is True
    assert s.get("a") is None                                    # waits for Unlock, never the keychain
    s.migrate(["a", "b"])
    s.set("new", "n")                                            # the app keeps working meanwhile
    assert s.get("new") == "n"
    assert s.status()["keychain"] == "locked-legacy"
    restart()
    assert store(mac, "variables").status()["keychain"] == "locked-legacy"
    assert mac.no_keychain_calls()


def test_names_listed_on_disk_make_a_store_locked_legacy(mac):
    s = store(mac, "connect", CONN, legacy_keys=lambda: ["refresh:google:1", "client-secret:google"])
    assert s.status()["keychain"] == "locked-legacy"
    assert json.loads((mac.data / "connect" / "legacy.json").read_text()) == {"keys": ["client-secret:google", "refresh:google:1"]}
    assert mac.no_keychain_calls()


def test_unlock_reads_the_old_key_from_the_security_tool_then_never_again(mac, security):  # noqa: F811
    key = Fernet.generate_key().decode()
    old_vault(mac.data / "variables", key, {"a": "1", "b": "2"})
    old_vault(mac.data / "connect", key, {"refresh:google:1": "tok"})
    old = OldKeyring()
    kc = MacSecurityKeychain(old, bin_path=security.bin)
    kc._cli_set(key)                                             # an earlier version already moved the key there
    mac.use_keychain(kc)
    v, c = store(mac, "variables"), store(mac, "connect", CONN)
    assert v.status()["keychain"] == c.status()["keychain"] == "locked-legacy"
    mac.security_runs.clear()

    ss.unlock_legacy([v, c])
    assert old.reads == 0                                        # the security tool's item: no prompt at all
    reads = [r for r in mac.security_runs if "find-generic-password" in r]
    assert len(reads) == 1                                       # one read for every store
    assert v.get("a") == "1" and v.get("b") == "2" and c.get("refresh:google:1") == "tok"
    assert mac.key_file.exists()
    assert not (mac.data / "variables" / "vault.enc").exists() and not (mac.data / "connect" / "vault.enc").exists()
    assert v.status()["keychain"] == "not-used" and v.status()["legacy"] is False

    restart()                                                    # the next run: the keychain is never asked
    mac.security_runs.clear()
    forbidden = Forbidden()
    mac.use_keychain(forbidden)
    again = store(mac, "variables")
    assert again.get("a") == "1" and again.status()["keychain"] == "not-used"
    assert forbidden.calls == [] and mac.security_runs == []


def test_unlock_falls_back_to_the_engines_own_item_and_writes_nothing_to_the_keychain(mac, security):  # noqa: F811
    key = Fernet.generate_key().decode()
    old_vault(mac.data / "variables", key, {"a": "1"})
    old = OldKeyring({(VAULT_SERVICE, VAULT_ACCOUNT): key})
    mac.use_keychain(MacSecurityKeychain(old, bin_path=security.bin))
    s = store(mac, "variables")
    ss.unlock_legacy([s])
    assert s.get("a") == "1"
    assert old.reads == 1                                        # the one prompt the person asked for
    assert security.db() == {}                                   # nothing new in the keychain
    assert not any("add-generic-password" in " ".join(r) for r in mac.security_runs)


def test_values_saved_or_deleted_while_locked_win_over_old_ones(mac):
    key = Fernet.generate_key().decode()
    old_vault(mac.data / "variables", key, {"a": "old-a", "b": "old-b", "c": "old-c"})
    s = store(mac, "variables")
    s.set("a", "new-a")
    s.delete("b")
    kr = FakeKeyring()
    kr.data[(VAULT_SERVICE, VAULT_ACCOUNT)] = key
    mac.use_keychain(kr)
    ss.unlock_legacy([s])
    assert (s.get("a"), s.get("b"), s.get("c")) == ("new-a", None, "old-c")


def test_unlock_reads_per_secret_items_named_on_disk(mac):
    """The oldest layout: one keychain item per secret (long ones in parts), no file at all."""
    kr = FakeKeyring()
    kr.data[(CONN, "refresh:google:1")] = "val:tok-1"
    kr.data[(CONN, "refresh:dropbox:2")] = "parts:2"
    kr.data[(CONN, "refresh:dropbox:2#0")] = "abc"
    kr.data[(CONN, "refresh:dropbox:2#1")] = "def"
    kr.data[(CONN, "unlisted")] = "val:never read"
    names = ["refresh:google:1", "refresh:dropbox:2", "client-secret:microsoft"]
    s = store(mac, "connect", CONN, legacy_keys=lambda: names)
    assert s.status()["keychain"] == "locked-legacy"
    assert s.get("refresh:google:1") is None
    mac.use_keychain(kr)
    ss.unlock_legacy([s])
    assert s.get("refresh:google:1") == "tok-1"
    assert s.get("refresh:dropbox:2") == "abcdef"
    assert s.get("client-secret:microsoft") is None
    assert (CONN, "unlisted") not in kr.reads
    assert s.status()["keychain"] == "not-used"
    assert (CONN, "refresh:google:1") in kr.data                 # old items are left as they are
    kr.reads.clear()
    restart()
    again = store(mac, "connect", CONN, legacy_keys=lambda: names)
    assert again.get("refresh:dropbox:2") == "abcdef" and again.status()["legacy"] is False
    assert kr.reads == []


def test_unlock_follows_the_old_index_and_joins_it_with_the_new_one(mac):
    kr = FakeKeyring()
    kr.data[(VARS, "__index__")] = "val:" + json.dumps(["v.one", "v.two"])
    kr.data[(VARS, "v.one")] = "val:1"
    kr.data[(VARS, "v.two")] = "val:2"
    s = store(mac, "variables", legacy_keys=lambda: ["__index__", "v.one"], index_key="__index__")
    s.set("v.new", "n")
    s.set("__index__", json.dumps(["v.new"]))
    mac.use_keychain(kr)
    ss.unlock_legacy([s])
    assert json.loads(s.get("__index__")) == ["v.new", "v.one", "v.two"]
    assert (s.get("v.one"), s.get("v.two"), s.get("v.new")) == ("1", "2", "n")


def test_the_oldest_encrypted_file_is_unlocked_too(mac):
    fk = Fernet.generate_key().decode()
    d = mac.data / "connect"
    d.mkdir(parents=True)
    (d / "secrets.enc").write_bytes(Fernet(fk.encode()).encrypt(json.dumps({"refresh:a": "t"}).encode()))
    kr = FakeKeyring()
    kr.data[(CONN, "__file-key__")] = fk
    s = store(mac, "connect", CONN)
    assert s.status()["keychain"] == "locked-legacy"
    mac.use_keychain(kr)
    ss.unlock_legacy([s])
    assert s.get("refresh:a") == "t" and not (d / "secrets.enc").exists()


def test_a_refused_unlock_changes_nothing_and_can_be_tried_again(mac):
    key = Fernet.generate_key().decode()
    old_vault(mac.data / "variables", key, {"a": "1"})
    kr = FakeKeyring(deny=[VAULT_ACCOUNT])
    kr.data[(VAULT_SERVICE, VAULT_ACCOUNT)] = key
    mac.use_keychain(kr)
    s = store(mac, "variables")
    ss.unlock_legacy([s])
    st = s.status()
    assert st["keychain"] == "denied" and st["legacy"] is True and "Start fresh" in st["message"]
    assert (mac.data / "variables" / "vault.enc").exists()
    kr.deny.clear()
    ss.unlock_legacy([s])
    assert s.get("a") == "1" and s.status()["keychain"] == "not-used"


def test_a_prompt_nobody_answers_says_waiting_and_the_answer_is_kept(mac, monkeypatch):
    monkeypatch.setattr(ss, "TIMEOUT", 0.2)
    key = Fernet.generate_key().decode()
    old_vault(mac.data / "variables", key, {"a": "1"})
    gate = threading.Event()
    kr = FakeKeyring(gate=gate)
    kr.data[(VAULT_SERVICE, VAULT_ACCOUNT)] = key
    mac.use_keychain(kr)
    s = store(mac, "variables")
    with pytest.raises(ss.KeychainWaiting):
        ss.unlock_legacy([s])
    assert s.status()["keychain"] == "waiting"
    with pytest.raises(ss.KeychainWaiting):
        ss.unlock_legacy([s])                                    # a second press joins the first
    gate.set()                                                   # the person answers
    for _ in range(100):
        if not ss._unlocking():
            break
        threading.Event().wait(0.02)
    assert len(kr.reads) == 1
    assert s.get("a") == "1" and s.status()["keychain"] == "not-used"


def test_start_fresh_keeps_the_old_files_and_never_asks(mac):
    key = Fernet.generate_key().decode()
    old_vault(mac.data / "variables", key, {"a": "1"})
    (mac.data / "variables" / "vault.enc.old").write_bytes(b"an earlier start fresh")
    s = store(mac, "variables", legacy_keys=lambda: ["__index__", "v.one"])
    s.set("kept", "k")
    assert s.status()["keychain"] == "locked-legacy"
    ss.start_fresh([s])
    assert s.status()["keychain"] == "not-used"
    assert (mac.data / "variables" / "vault.enc.old.2").exists()
    assert not (mac.data / "variables" / "vault.enc").exists()
    assert s.get("kept") == "k" and s.get("a") is None
    restart()
    assert store(mac, "variables", legacy_keys=lambda: ["__index__", "v.one"]).status()["legacy"] is False
    assert mac.no_keychain_calls()


# ---------------------------------------------------------------------------- opt-in keychain, other systems

def test_the_keychain_opt_in_on_macos_uses_the_security_tool(mac, security, monkeypatch):  # noqa: F811
    monkeypatch.setenv("DEVVY_SECRETS_BACKEND", "keychain")
    old = OldKeyring()
    mac.use_keychain(MacSecurityKeychain(old, bin_path=security.bin))
    s = store(mac, "variables")
    s.set("a", "1")
    assert f"{CLI_SERVICE}/{CLI_ACCOUNT}" in security.db()
    assert (mac.data / "variables" / "vault.enc").exists() and not mac.key_file.exists()
    assert "legacy" not in s.status()
    restart()                                                    # an update: only the security tool is asked
    old.reads = 0
    mac.use_keychain(MacSecurityKeychain(old, bin_path=security.bin))
    assert store(mac, "variables").get("a") == "1"
    assert old.reads == 0


def test_turning_the_opt_in_on_later_brings_the_key_file_secrets_along(mac, monkeypatch):
    s = store(mac, "variables")
    s.set("a", "1")
    monkeypatch.setenv("DEVVY_SECRETS_BACKEND", "keychain")
    kr = FakeKeyring()
    mac.use_keychain(kr)
    restart()
    again = store(mac, "variables")
    assert again.get("a") == "1"
    assert not (mac.data / "variables" / "local-vault.enc").exists()
    assert set(kr.data) == {(VAULT_SERVICE, VAULT_ACCOUNT)}


@pytest.mark.parametrize("platform", ["linux", "win32"])
def test_linux_and_windows_keep_the_keychain(tmp_path, monkeypatch, platform):
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "appdata"))
    monkeypatch.delenv("DEVVY_SECRETS_BACKEND", raising=False)
    kr = FakeKeyring()
    monkeypatch.setattr(ss, "_default_backend", lambda: kr)
    restart()
    try:
        s = SecretStore(directory=tmp_path / "v", service=VARS)
        (tmp_path / "v").mkdir()
        s.set("a", "1")
        assert set(kr.data) == {(VAULT_SERVICE, VAULT_ACCOUNT)}
        assert (tmp_path / "v" / "vault.enc").exists()
        assert not (tmp_path / "appdata" / "keys").exists()
        assert s.status() == {"kind": "encrypted-file", "persistent": True, "keychain": "ready", "message": ""}
        assert ss.secrets_mode() == "keychain"
    finally:
        restart()


def test_the_mode_can_be_chosen(monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")
    monkeypatch.delenv("DEVVY_SECRETS_BACKEND", raising=False)
    assert ss.secrets_mode() == "file"
    monkeypatch.setenv("DEVVY_SECRETS_BACKEND", "Keychain")
    assert ss.secrets_mode() == "keychain"
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("DEVVY_SECRETS_BACKEND", "file")
    assert ss.secrets_mode() == "file"


def test_the_key_never_shows_in_the_status_or_the_log(mac, caplog):
    s = store(mac, "variables")
    s.set("a", "very-secret-value")
    key = mac.key_file.read_text()
    text = json.dumps(s.status()) + caplog.text
    assert key not in text and "very-secret-value" not in text
    assert os.path.getsize(mac.key_file) == len(key)


def test_the_connections_screen_offers_unlock_and_it_works(mac):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from connectors import connect_router
    from connectors.routes import Services, set_services
    from studio import secrets_routes
    d = mac.data / "connect"
    d.mkdir(parents=True)
    (d / "accounts.json").write_text(json.dumps([{"id": "google:1", "provider": "google"}]))
    kr = FakeKeyring()
    kr.data[(CONN, "refresh:google:1")] = "val:tok"
    services = Services(directory=d)
    set_services(services)
    secrets_routes.set_engine_stores_for_tests(lambda: [])
    app = FastAPI()
    app.include_router(connect_router, prefix="/api")
    try:
        with TestClient(app, base_url="http://127.0.0.1:8001") as c:
            storage = c.get("/api/connect/providers").json()["storage"]
            assert storage["keychain"] == "locked-legacy" and storage["legacy"] is True
            assert mac.no_keychain_calls()
            mac.use_keychain(kr)
            assert c.post("/api/connect/legacy/unlock").json()["keychain"] == "not-used"
            assert services.secrets.get("refresh:google:1") == "tok"
    finally:
        set_services(None)
        secrets_routes.set_engine_stores_for_tests(None)
