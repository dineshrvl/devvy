"""macOS: the vault key is kept by /usr/bin/security, so updates of the engine stop asking for it.

A stand-in `security` script plays the real one: it keeps items in a JSON file, exits 44 when an item is
missing, reads `security -i` commands from stdin, and records every call so the tests can check that the
key never appears on a command line.
"""
import json
import os
import stat
import sys
import textwrap

import pytest

from connectors.secrets_store import (CLI_ACCOUNT, CLI_SERVICE, VAULT_ACCOUNT, VAULT_SERVICE,
                                      MacSecurityKeychain, SecretStore)

FAKE = textwrap.dedent('''\
    #!{py}
    import json, os, shlex, sys
    db_path, log_path = os.environ["FAKE_SEC_DB"], os.environ["FAKE_SEC_LOG"]
    db = json.load(open(db_path)) if os.path.exists(db_path) else {{}}
    def opt(args, name):
        return args[args.index(name) + 1] if name in args else None
    def run(args):
        with open(log_path, "a") as f:
            f.write(json.dumps(args) + "\\n")
        if os.environ.get("FAKE_SEC_DENY"):
            return 51
        if args[0] == "find-generic-password":
            k = opt(args, "-s") + "/" + opt(args, "-a")
            if k not in db:
                return 44
            print(db[k])
            return 0
        if args[0] == "add-generic-password":
            db[opt(args, "-s") + "/" + opt(args, "-a")] = opt(args, "-w")
            json.dump(db, open(db_path, "w"))
            return 0
        return 1
    if sys.argv[1:] == ["-i"]:
        code = 0
        for line in sys.stdin:
            if line.strip():
                code = run(shlex.split(line)) or code
        sys.exit(code)
    sys.exit(run(sys.argv[1:]))
''')


class OldKeyring:
    """The keyring backend: the engine's own items. Counts reads, as each one is a prompt after an update."""

    def __init__(self, items=None):
        self.items = dict(items or {})
        self.reads = 0
        self.priority = 1

    def get_password(self, service, account):
        self.reads += 1
        return self.items.get((service, account))

    def set_password(self, service, account, value):
        self.items[(service, account)] = value

    def delete_password(self, service, account):
        self.items.pop((service, account), None)


@pytest.fixture
def security(tmp_path, monkeypatch):
    path = tmp_path / "security"
    path.write_text(FAKE.format(py=sys.executable))
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("FAKE_SEC_DB", str(tmp_path / "db.json"))
    monkeypatch.setenv("FAKE_SEC_LOG", str(tmp_path / "log.jsonl"))
    monkeypatch.delenv("FAKE_SEC_DENY", raising=False)

    class S:
        bin = str(path)

        @staticmethod
        def db():
            p = tmp_path / "db.json"
            return json.loads(p.read_text()) if p.exists() else {}

        @staticmethod
        def argv_log():
            p = tmp_path / "log.jsonl"
            return p.read_text() if p.exists() else ""
    return S


def test_new_key_is_made_by_the_security_tool_and_never_on_a_command_line(security):
    old = OldKeyring()
    kc = MacSecurityKeychain(old, bin_path=security.bin)
    assert kc.get_password(VAULT_SERVICE, VAULT_ACCOUNT) is None
    kc.set_password(VAULT_SERVICE, VAULT_ACCOUNT, "abcDEF123_-=")
    assert security.db() == {f"{CLI_SERVICE}/{CLI_ACCOUNT}": "abcDEF123_-="}
    assert old.items == {}                               # nothing in the engine's own items
    assert kc.get_password(VAULT_SERVICE, VAULT_ACCOUNT) == "abcDEF123_-="


def test_the_old_key_moves_over_once_then_the_engine_is_never_asked_again(security):
    old = OldKeyring({(VAULT_SERVICE, VAULT_ACCOUNT): "oldKey123="})
    kc = MacSecurityKeychain(old, bin_path=security.bin)
    assert kc.get_password(VAULT_SERVICE, VAULT_ACCOUNT) == "oldKey123="
    assert old.reads == 1                                # the one last prompt
    assert security.db()[f"{CLI_SERVICE}/{CLI_ACCOUNT}"] == "oldKey123="
    # The next run (a new engine build): only the security tool is asked.
    again = MacSecurityKeychain(old, bin_path=security.bin)
    for _ in range(3):
        assert again.get_password(VAULT_SERVICE, VAULT_ACCOUNT) == "oldKey123="
    assert old.reads == 1


def test_key_passes_through_stdin_not_argv(security):
    kc = MacSecurityKeychain(OldKeyring(), bin_path=security.bin)
    kc.set_password(VAULT_SERVICE, VAULT_ACCOUNT, "secretKEY987=")
    # The top-level call is ["-i"]; the key only reaches the tool on stdin.
    import subprocess
    calls = []
    real = subprocess.run

    def spy(args, **kw):
        calls.append(args)
        return real(args, **kw)
    subprocess.run = spy
    try:
        kc.set_password(VAULT_SERVICE, VAULT_ACCOUNT, "secretKEY987=")
    finally:
        subprocess.run = real
    assert calls and all("secretKEY987=" not in " ".join(c) for c in calls)


def test_other_items_still_use_the_keyring_backend(security):
    old = OldKeyring({("Devvy Studio Connections", "legacy"): "v"})
    kc = MacSecurityKeychain(old, bin_path=security.bin)
    assert kc.get_password("Devvy Studio Connections", "legacy") == "v"
    kc.set_password("svc", "acc", "x")
    kc.delete_password("Devvy Studio Connections", "legacy")
    assert old.items == {("svc", "acc"): "x"}
    assert security.db() == {}


def test_a_refusal_is_an_error_not_a_missing_key(security, monkeypatch):
    monkeypatch.setenv("FAKE_SEC_DENY", "1")
    kc = MacSecurityKeychain(OldKeyring(), bin_path=security.bin)
    with pytest.raises(RuntimeError):
        kc.get_password(VAULT_SERVICE, VAULT_ACCOUNT)


def test_odd_values_are_refused_before_reaching_the_tool(security):
    kc = MacSecurityKeychain(OldKeyring(), bin_path=security.bin)
    for bad in ["", "has space", "quote\"", "nl\nx"]:
        with pytest.raises(ValueError):
            kc.set_password(VAULT_SERVICE, VAULT_ACCOUNT, bad)


def test_a_store_on_this_keychain_keeps_and_reads_secrets(security, tmp_path):
    kc = MacSecurityKeychain(OldKeyring(), bin_path=security.bin)
    store = SecretStore(backend=kc, directory=tmp_path / "store")
    store.set("token", "s3cr3t")
    again = SecretStore(backend=MacSecurityKeychain(OldKeyring(), bin_path=security.bin), directory=tmp_path / "store")
    assert again.get("token") == "s3cr3t"


def test_old_items_are_moved_but_never_deleted_on_macos(security, tmp_path):
    """Deleting an old item can raise its own password prompt on macOS, so it is left in place (and never read again)."""
    old = OldKeyring({("Devvy Studio Connections", "legacy"): "val:v1"})
    kc = MacSecurityKeychain(old, bin_path=security.bin)
    store = SecretStore(backend=kc, directory=tmp_path / "s", service="Devvy Studio Connections")
    assert store.get("legacy") == "v1"
    assert ("Devvy Studio Connections", "legacy") in old.items      # not deleted
    reads = old.reads
    again = SecretStore(backend=MacSecurityKeychain(old, bin_path=security.bin), directory=tmp_path / "s",
                        service="Devvy Studio Connections")
    assert again.get("legacy") == "v1"
    assert old.reads == reads                                         # the next run asks the old item nothing
