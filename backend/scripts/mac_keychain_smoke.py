"""macOS only: store and read a vault key through the real /usr/bin/security, as the engine does.

Uses a throwaway item name, so it never touches a real Devvy key, and removes it at the end.
Run in CI on the Mac build machines: `python scripts/mac_keychain_smoke.py`.
"""
import secrets
import subprocess
import sys

sys.path.insert(0, ".")
import connectors.secrets_store as ss  # noqa: E402


class NoOld:
    priority = 1

    def get_password(self, *_):
        return None


def main() -> int:
    if sys.platform != "darwin":
        print("skipped: not macOS")
        return 0
    ss.CLI_SERVICE = f"devvy-ci-{secrets.token_hex(4)}"
    kc = ss.MacSecurityKeychain(NoOld())
    try:
        assert kc.get_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT) is None, "a fresh item should not exist"
        key = secrets.token_urlsafe(32)
        kc.set_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT, key)
        assert kc.get_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT) == key, "read back a different key"
        kc.set_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT, key + "x")   # -U updates in place
        assert kc.get_password(ss.VAULT_SERVICE, ss.VAULT_ACCOUNT) == key + "x", "update did not apply"
        print("ok: /usr/bin/security keeps and returns the vault key")
        return 0
    finally:
        subprocess.run(["/usr/bin/security", "delete-generic-password", "-s", ss.CLI_SERVICE, "-a", ss.CLI_ACCOUNT],
                       capture_output=True)


if __name__ == "__main__":
    sys.exit(main())
