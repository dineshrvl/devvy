"""macOS only: the two ways the engine keeps its vault key, checked on a real Mac.

1. The default (key-file mode): a store keeps and reads secrets with its key in a file, and neither
   /usr/bin/security nor the keyring is ever called. Uses a throwaway data folder.
2. The opt-in (DEVVY_SECRETS_BACKEND=keychain): the key goes through the real /usr/bin/security.
   Uses a throwaway item name, so it never touches a real Devvy key, and removes it at the end.

Run in CI on the Mac build machines: `python scripts/mac_keychain_smoke.py`.
"""
import os
import secrets
import subprocess
import sys
import tempfile

sys.path.insert(0, ".")
import connectors.secrets_store as ss  # noqa: E402


class NoOld:
    priority = 1

    def get_password(self, *_):
        return None


class NoKeychain:
    priority = 1

    def __getattr__(self, name):
        raise AssertionError(f"key-file mode called the keychain ({name})")


def key_file_mode() -> None:
    assert ss.secrets_mode() == "file", "macOS should default to the key file"
    calls = []
    real_run, real_backend = subprocess.run, ss._default_backend

    def spy(args, **kw):
        calls.append(args)
        return real_run(args, **kw)
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["DEVVY_DATA_DIR"] = tmp
        subprocess.run, ss._default_backend = spy, NoKeychain
        try:
            store = ss.SecretStore(directory=ss.data_dir() / "smoke")
            (ss.data_dir() / "smoke").mkdir(exist_ok=True)
            store.set("token", "value-1")
            ss._vaults.clear()                             # a new engine process
            again = ss.SecretStore(directory=ss.data_dir() / "smoke")
            assert again.get("token") == "value-1", "read back a different value"
            assert again.status()["keychain"] == "not-used", again.status()
            assert oct(ss.key_file_path().stat().st_mode & 0o777) == "0o600", "the key file is not private"
        finally:
            subprocess.run, ss._default_backend = real_run, real_backend
            os.environ.pop("DEVVY_DATA_DIR", None)
            ss._vaults.clear()
    assert calls == [], f"key-file mode ran {calls}"
    print("ok: the default keeps secrets with a key file and never calls the keychain")


def security_tool() -> None:
    ss.CLI_SERVICE = f"devvy-ci-{secrets.token_hex(4)}"
    kc = ss.MacSecurityKeychain(NoOld())
    try:
        assert kc.get_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT) is None, "a fresh item should not exist"
        key = secrets.token_urlsafe(32)
        kc.set_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT, key)
        assert kc.get_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT) == key, "read back a different key"
        kc.set_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT, key + "x")   # -U updates in place
        assert kc.get_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT) == key + "x", "update did not apply"
        print("ok: /usr/bin/security keeps and returns the vault key (DEVVY_SECRETS_BACKEND=keychain)")
    finally:
        subprocess.run(["/usr/bin/security", "delete-generic-password", "-s", ss.CLI_SERVICE, "-a", ss.CLI_ACCOUNT],
                       capture_output=True)


def main() -> int:
    if sys.platform != "darwin":
        print("skipped: not macOS")
        return 0
    os.environ.pop("DEVVY_SECRETS_BACKEND", None)
    key_file_mode()
    security_tool()
    return 0


if __name__ == "__main__":
    sys.exit(main())
