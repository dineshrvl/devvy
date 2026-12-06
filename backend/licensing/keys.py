"""Licence keys customers type: DVY-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX.

125 random bits in Crockford base32 (no I, L, O, U), with the last character acting as a
checksum so a typo is caught before the server is asked. Only a hash is stored.
"""
import hashlib
import secrets

ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
PREFIX = "DVY"
_GROUPS = 5
_GROUP_LEN = 5


def _checksum(body: str) -> str:
    digest = hashlib.sha256(("devvy-key:" + body).encode()).digest()
    return ALPHABET[digest[0] % 32]


def generate() -> str:
    body = "".join(secrets.choice(ALPHABET) for _ in range(_GROUPS * _GROUP_LEN - 1))
    full = body + _checksum(body)
    return PREFIX + "-" + "-".join(full[i:i + _GROUP_LEN] for i in range(0, len(full), _GROUP_LEN))


def normalise(key: str) -> str:
    """Upper-case, strip separators and map look-alike characters. Returns '' if hopeless."""
    raw = "".join(ch for ch in key.upper() if ch.isalnum())
    if raw.startswith(PREFIX):
        raw = raw[len(PREFIX):]
    raw = raw.replace("O", "0").replace("I", "1").replace("L", "1").replace("U", "V")
    if len(raw) != _GROUPS * _GROUP_LEN or any(ch not in ALPHABET for ch in raw):
        return ""
    return PREFIX + "-" + "-".join(raw[i:i + _GROUP_LEN] for i in range(0, len(raw), _GROUP_LEN))


def is_well_formed(key: str) -> bool:
    n = normalise(key)
    if not n:
        return False
    raw = n[len(PREFIX):].replace("-", "")
    return _checksum(raw[:-1]) == raw[-1]


def digest(key: str) -> str:
    """What the server stores instead of the key itself."""
    return hashlib.sha256(("devvy-key-store:" + normalise(key)).encode()).hexdigest()


def hint(key: str) -> str:
    """Safe to show in lists and emails: DVY-…-ABCDE."""
    n = normalise(key)
    return f"{PREFIX}-…-{n[-_GROUP_LEN:]}" if n else ""
