"""Token storage: an encrypted vault whose key is one keychain item, memory without a keychain, never plain text."""
import json

import pytest

from connectors.base import BadRequest, NotConfigured
from connectors.config import ConfigStore
from connectors.secrets_store import SERVICE, VAULT_ACCOUNT, VAULT_SERVICE, SecretStore
from fakes import FakeKeyring


VAULT = (VAULT_SERVICE, VAULT_ACCOUNT)


def test_secret_goes_to_the_vault_with_one_keychain_item(tmp_path):
    kr = FakeKeyring()
    store = SecretStore(backend=kr, directory=tmp_path)
    assert store.set("refresh:google:1", "tok") == "encrypted-file"
    assert store.get("refresh:google:1") == "tok"
    assert store.kind == "encrypted-file" and store.persistent and store.keychain == "ready"
    assert set(kr.data) == {VAULT}                              # one keychain item, whatever is stored
    assert b"tok" not in (tmp_path / "vault.enc").read_bytes()
    store.delete("refresh:google:1")
    assert store.get("refresh:google:1") is None and not (tmp_path / "vault.enc").exists()


def test_long_secrets_need_no_parts(tmp_path):
    kr = FakeKeyring(limit=1200)                               # like Windows Credential Manager
    store = SecretStore(backend=kr, directory=tmp_path)
    secret = "r" * 3500
    assert store.set("refresh:microsoft:1", secret) == "encrypted-file"
    assert set(kr.data) == {VAULT}
    assert store.get("refresh:microsoft:1") == secret
    store.set("refresh:microsoft:1", "short")
    assert store.get("refresh:microsoft:1") == "short"


def test_the_vault_survives_a_restart_and_is_useless_without_the_key(tmp_path):
    kr = FakeKeyring()
    store = SecretStore(backend=kr, directory=tmp_path)
    secret = "refresh-token-" + "x" * 500
    assert store.set("refresh:google:1", secret) == "encrypted-file"
    raw = (tmp_path / "vault.enc").read_bytes()
    assert secret.encode() not in raw and b"refresh-token" not in raw
    assert (tmp_path / "vault.enc").stat().st_mode & 0o077 == 0
    assert SecretStore(backend=kr, directory=tmp_path).get("refresh:google:1") == secret      # survives a restart
    assert SecretStore(backend=FakeKeyring(), directory=tmp_path).get("refresh:google:1") is None   # useless without the key
    store.delete("refresh:google:1")
    assert not (tmp_path / "vault.enc").exists()


def test_without_a_keychain_nothing_is_written(tmp_path):
    store = SecretStore(backend=None, directory=tmp_path)
    assert store.set("refresh:google:1", "tok") == "memory"
    assert store.get("refresh:google:1") == "tok" and not store.persistent and store.kind == "memory"
    assert list(tmp_path.iterdir()) == []
    assert SecretStore(backend=None, directory=tmp_path).get("refresh:google:1") is None


def test_a_locked_keychain_keeps_the_secret_in_memory_only(tmp_path):
    store = SecretStore(backend=FakeKeyring(broken=True), directory=tmp_path)
    assert store.set("k", "v") == "memory"
    assert store.get("k") == "v"
    assert store.kind == "memory" and store.keychain == "denied"
    assert list(tmp_path.iterdir()) == []


def test_config_env_local_and_missing(tmp_path):
    secrets = SecretStore(backend=FakeKeyring(), directory=tmp_path)
    cfg = ConfigStore(secrets, directory=tmp_path, environ={})
    d = cfg.describe("google")
    assert not d["configured"] and d["missing"] == ["DEVVY_GOOGLE_CLIENT_ID", "DEVVY_GOOGLE_CLIENT_SECRET"]
    assert d["redirect_uri"] == "http://127.0.0.1:8001/api/connect/google/callback"
    with pytest.raises(NotConfigured, match="DEVVY_GOOGLE_CLIENT_ID"):
        cfg.require("google")

    env = ConfigStore(secrets, directory=tmp_path, environ={"DEVVY_GOOGLE_CLIENT_ID": "env-id"})
    with pytest.raises(NotConfigured, match="client secret"):
        env.require("google")
    env = ConfigStore(secrets, directory=tmp_path, environ={"DEVVY_GOOGLE_CLIENT_ID": "env-id", "DEVVY_GOOGLE_CLIENT_SECRET": "s",
                                                           "DEVVY_MICROSOFT_CLIENT_ID": "ms", "DEVVY_MICROSOFT_SHAREPOINT": "1",
                                                           "DEVVY_CONNECT_REDIRECT_BASE": "http://localhost:8001/"})
    g = env.require("google")
    assert (g.client_id, g.source, g.scopes) == ("env-id", "env", ["https://www.googleapis.com/auth/drive.file"])
    ms = env.require("microsoft")
    assert ms.scopes == ["Files.ReadWrite", "offline_access", "User.Read", "Sites.ReadWrite.All"] and ms.client_secret is None
    assert env.redirect_uri("microsoft") == "http://localhost:8001/api/connect/microsoft/callback"

    # "Use my own client ID" wins over the environment; the secret goes to the keychain, not the file.
    env.set_local("google", {"client_id": "my-id", "client_secret": "my-secret", "scopes": "full", "api_key": "k", "app_id": "1"})
    mine = env.require("google")
    assert (mine.client_id, mine.client_secret, mine.source, mine.scope_mode) == ("my-id", "my-secret", "local", "full")
    assert "https://www.googleapis.com/auth/spreadsheets" in mine.scopes
    saved = (tmp_path / "config.json").read_text()
    assert "my-secret" not in saved and json.loads(saved)["google"]["client_id"] == "my-id"
    assert "my-secret" not in json.dumps(env.describe("google")) and env.describe("google")["has_secret"]
    env.set_local("google", None)
    assert env.require("google").client_id == "env-id" and secrets.get("client-secret:google") is None
    with pytest.raises(BadRequest):
        env.set_local("google", {"client_id": "has space"})
    with pytest.raises(BadRequest):
        env.describe("box")


def test_dropbox_needs_no_secret(tmp_path):
    cfg = ConfigStore(SecretStore(backend=FakeKeyring(), directory=tmp_path), directory=tmp_path, environ={"DEVVY_DROPBOX_CLIENT_ID": "d"})
    d = cfg.require("dropbox")
    assert d.client_secret is None and "files.content.write" in d.scopes and "sharing.write" not in d.scopes
    assert SERVICE


def test_private_files_are_written_atomically_through_a_new_temporary_file(tmp_path):
    import os
    import sys
    from connectors.paths import write_private
    target = tmp_path / "secrets.enc"
    # A file or link waiting at the old fixed temporary name is neither followed nor reused.
    decoy = tmp_path / "elsewhere"
    decoy.write_bytes(b"keep")
    try:
        os.symlink(decoy, tmp_path / "secrets.enc.tmp")
    except (OSError, AttributeError, NotImplementedError):
        pass
    write_private(target, b"one")
    write_private(target, b"two")
    assert target.read_bytes() == b"two" and decoy.read_bytes() == b"keep"
    assert [p.name for p in tmp_path.iterdir() if p.name.startswith(".secrets.enc")] == []
    if sys.platform != "win32":
        assert (target.stat().st_mode & 0o777) == 0o600
