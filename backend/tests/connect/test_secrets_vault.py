"""The vault (connectors/secrets_store.py): one keychain item for every secret of the engine, so
macOS asks at most once after an update; the old one-item-per-secret layout moved in once; and a
keychain that refuses or does not answer never hangs a request or asks twice at once."""
import threading
import time

import pytest

from connectors import secrets_store
from connectors.secrets_store import (VAULT_ACCOUNT, VAULT_SERVICE, KeychainDenied, KeychainWaiting, SecretStore)
from fakes import FakeKeyring

VAULT = (VAULT_SERVICE, VAULT_ACCOUNT)


def vault_reads(kr):
    return [r for r in kr.reads if r == VAULT]


def test_many_secrets_in_three_stores_read_the_keychain_once(tmp_path):
    kr = FakeKeyring()
    stores = [SecretStore(backend=kr, directory=tmp_path / d, service=s)
              for d, s in (("connect", "Devvy Studio Connections"), ("variables", "Devvy Studio Variables"), ("db", "Devvy Studio Databases"))]
    for d in ("connect", "variables", "db"):
        (tmp_path / d).mkdir()
    for n, store in enumerate(stores):
        for i in range(20):
            store.set(f"s{i}", f"value-{n}-{i}")
    assert set(kr.data) == {VAULT}

    # After an update: a new process (a new vault), the same keychain.
    secrets_store._vaults.clear()
    kr.reads.clear()
    again = [SecretStore(backend=kr, directory=tmp_path / d, service=s._service) for d, s in zip(("connect", "variables", "db"), stores)]
    assert kr.reads == []                                       # nothing is read before it is needed
    for n, store in enumerate(again):
        for i in range(20):
            assert store.get(f"s{i}") == f"value-{n}-{i}"
    assert kr.reads == [VAULT]                                  # one read, one prompt at most


def test_legacy_items_and_parts_move_into_the_vault_in_one_pass(tmp_path):
    kr = FakeKeyring()
    svc = "Devvy Studio Variables"
    kr.data[(svc, "a")] = "val:short"
    kr.data[(svc, "b")] = "parts:3"
    for i, part in enumerate(["x" * 1000, "y" * 1000, "z" * 10]):
        kr.data[(svc, f"b#{i}")] = part
    kr.data[(svc, "c")] = "plain"                              # very old entries had no prefix
    store = SecretStore(backend=kr, directory=tmp_path, service=svc)
    store.migrate(["a", "b", "c", "missing"])
    reads = [r for r in kr.reads if r[0] == svc]
    assert sorted(reads) == sorted([(svc, "a"), (svc, "b"), (svc, "b#0"), (svc, "b#1"), (svc, "b#2"), (svc, "c"), (svc, "missing")])
    assert set(kr.data) == {VAULT}                              # the old items are gone
    kr.reads.clear()
    assert store.get("a") == "short" and store.get("b") == "x" * 1000 + "y" * 1000 + "z" * 10 and store.get("c") == "plain"
    assert store.get("missing") is None
    assert kr.reads == []                                       # never looked up again
    secrets_store._vaults.clear()
    fresh = SecretStore(backend=kr, directory=tmp_path, service=svc)
    assert fresh.get("missing") is None and fresh.get("a") == "short"
    assert [r for r in kr.reads if r[0] == svc] == []          # remembered across restarts


def test_a_legacy_item_moves_in_on_first_get(tmp_path):
    kr = FakeKeyring()
    kr.data[("Devvy Studio Connections", "refresh:google:1")] = "val:tok"
    store = SecretStore(backend=kr, directory=tmp_path)
    assert store.get("refresh:google:1") == "tok"
    assert set(kr.data) == {VAULT}
    kr.reads.clear()
    assert store.get("refresh:google:1") == "tok" and kr.reads == []


def test_the_old_encrypted_file_moves_in(tmp_path):
    from cryptography.fernet import Fernet
    import json
    kr = FakeKeyring()
    key = Fernet.generate_key().decode()
    kr.data[("Devvy Studio Connections", "__file-key__")] = key
    (tmp_path / "secrets.enc").write_bytes(Fernet(key.encode()).encrypt(json.dumps({"refresh:google:1": "old"}).encode()))
    store = SecretStore(backend=kr, directory=tmp_path)
    assert store.get("refresh:google:1") == "old"
    assert not (tmp_path / "secrets.enc").exists() and set(kr.data) == {VAULT}


def test_a_denied_legacy_item_is_asked_once_then_again_after_try_again(tmp_path):
    svc = "Devvy Studio Connections"
    kr = FakeKeyring(deny={"refresh:google:1"})
    kr.data[(svc, "refresh:google:1")] = "val:tok"
    kr.data[(svc, "refresh:google:2")] = "val:tok2"
    store = SecretStore(backend=kr, directory=tmp_path)
    store.migrate(["refresh:google:1", "refresh:google:2"])    # keeps going past the refusal
    assert store.get("refresh:google:2") == "tok2"
    for _ in range(3):
        with pytest.raises(KeychainDenied):
            store.get("refresh:google:1")
    assert kr.reads.count((svc, "refresh:google:1")) == 1      # no loop of prompts
    assert store.keychain == "denied" and "Try again" in store.message
    assert (svc, "refresh:google:1") in kr.data                 # kept until it can be read
    kr.deny.clear()
    store.retry()
    assert store.get("refresh:google:1") == "tok" and store.keychain == "ready"
    assert set(kr.data) == {VAULT}


def test_a_denied_vault_key_fails_clearly_and_try_again_asks_again(tmp_path):
    kr = FakeKeyring()
    store = SecretStore(backend=kr, directory=tmp_path)
    store.set("k", "v")
    secrets_store._vaults.clear()                               # an update: a new process
    kr.deny.add(VAULT_ACCOUNT)
    kr.reads.clear()
    store = SecretStore(backend=kr, directory=tmp_path)
    with pytest.raises(KeychainDenied) as e:
        store.get("k")
    assert e.value.status_code == 503 and "Always Allow" in e.value.message
    with pytest.raises(KeychainDenied):
        store.get("k")
    assert len(vault_reads(kr)) == 1                           # refused once, not asked again
    assert store.kind == "memory" and not store.persistent and store.keychain == "denied"
    kr.deny.clear()
    assert store.retry()["keychain"] == "ready"
    assert store.get("k") == "v" and len(vault_reads(kr)) == 2


def test_a_prompt_nobody_answers_times_out_without_a_second_prompt(tmp_path, monkeypatch):
    monkeypatch.setattr(secrets_store, "TIMEOUT", 0.2)
    kr = FakeKeyring()
    SecretStore(backend=kr, directory=tmp_path).set("k", "v")
    secrets_store._vaults.clear()
    gate = threading.Event()
    kr.gate = gate
    kr.reads.clear()
    store = SecretStore(backend=kr, directory=tmp_path)
    t0 = time.monotonic()
    with pytest.raises(KeychainWaiting) as e:
        store.get("k")
    assert time.monotonic() - t0 < 2 and "answer the macOS prompt" in e.value.message
    assert store.keychain == "waiting"
    with pytest.raises(KeychainWaiting):
        store.get("k")
    assert kr.reads == [VAULT]                                  # the same prompt, not a second one
    gate.set()                                                  # the person presses Always Allow
    kr.gate = None
    deadline = time.monotonic() + 5
    while store.keychain == "waiting" and time.monotonic() < deadline:
        time.sleep(0.01)
    assert store.get("k") == "v" and kr.reads == [VAULT]


def test_concurrent_callers_share_one_keychain_read(tmp_path):
    kr = FakeKeyring()
    SecretStore(backend=kr, directory=tmp_path).set("k", "v")
    secrets_store._vaults.clear()
    gate = threading.Event()
    kr.gate = gate
    kr.reads.clear()
    store = SecretStore(backend=kr, directory=tmp_path)
    results = []
    threads = [threading.Thread(target=lambda: results.append(store.get("k"))) for _ in range(8)]
    for t in threads:
        t.start()
    time.sleep(0.2)
    gate.set()
    for t in threads:
        t.join(5)
    assert results == ["v"] * 8 and kr.reads == [VAULT]


def test_on_the_event_loop_the_wait_is_short(tmp_path, monkeypatch):
    import asyncio
    monkeypatch.setattr(secrets_store, "LOOP_WAIT", 0.1)
    kr = FakeKeyring()
    SecretStore(backend=kr, directory=tmp_path).set("k", "v")
    secrets_store._vaults.clear()
    gate = threading.Event()
    kr.gate = gate
    store = SecretStore(backend=kr, directory=tmp_path)

    async def call():
        return store.get("k")
    t0 = time.monotonic()
    with pytest.raises(KeychainWaiting):
        asyncio.run(call())
    assert time.monotonic() - t0 < 2
    gate.set()


def test_nothing_is_read_from_the_keychain_when_a_store_is_made(tmp_path):
    kr = FakeKeyring()
    store = SecretStore(backend=kr, directory=tmp_path)
    assert store.kind == "encrypted-file" and store.keychain == "unknown"
    assert kr.reads == [] and kr.writes == []
