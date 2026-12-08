#!/usr/bin/env python3
"""Sign a tool access policy for Devvy Studio (Enterprise).

A policy says which tools each role may use on a device (Settings > Tool access; see
docs/guide/tool-access.md). Export it from the app (Export policy), then sign it with the company
pack key, the same key that signs company tool packs (sign_toolpack.py --keygen):

    DEVVY_ORG_PACK_PRIVATE_KEY=... DEVVY_ORG_PACK_KEY_ID=acme-1 \\
        python scripts/sign_toolpolicy.py devvy-tool-policy.json --id acme-tools --version 3 \\
        --org Acme -o acme-tools-3.devvypolicy

The token is base64url(body).base64url(signature), Ed25519 over b"devvy-studio-toolpolicy-v1." + body,
a context of its own so a policy can never pass as a tool pack or a licence. Devices that added the
company key apply it locked; only a newer --version of the same --id signed with the same key
replaces it. Without -o the token is printed.
"""
import argparse
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from cryptography.exceptions import InvalidSignature  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey  # noqa: E402

from licensing.tokens import b64u, unb64u  # noqa: E402

CONTEXT = b"devvy-studio-toolpolicy-v1."
_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
_ITEM = re.compile(r"^[\w.@-]{1,120}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}")


class PolicyError(Exception):
    pass


def check_policy(p: dict) -> None:
    """The same rules the app applies (studio/src/access/policy.ts readPolicyBody, access/signed.ts)."""
    def bad(why: str):
        raise PolicyError(f"This tool policy is not valid: {why}.")
    if p.get("typ") != "toolpolicy":
        bad("it is not a tool policy")
    if not isinstance(p.get("id"), str) or not _SLUG.match(p["id"]):
        bad("id must be a lowercase slug")
    if not isinstance(p.get("version"), int) or isinstance(p.get("version"), bool) or p["version"] < 1:
        bad("version must be a whole number from 1")
    if not isinstance(p.get("issued"), str) or not _DATE.match(p["issued"]):
        bad("issued must be a date")
    roles = p.get("roles")
    if not isinstance(roles, list) or not roles or len(roles) > 100:
        bad("roles must be a list of 1 to 100 roles")
    seen = set()
    for i, r in enumerate(roles):
        if not isinstance(r, dict) or not isinstance(r.get("id"), str) or not _SLUG.match(r["id"]):
            bad(f"roles[{i}].id must be a lowercase slug")
        if r["id"] in seen:
            bad(f'roles[{i}].id "{r["id"]}" is used twice')
        seen.add(r["id"])
        if not isinstance(r.get("name"), str) or not r["name"].strip() or len(r["name"]) > 60:
            bad(f"roles[{i}].name must be 1 to 60 characters")
        if r.get("mode") not in ("all", "allow", "block"):
            bad(f'roles[{i}].mode must be "all", "allow" or "block"')
        for k in ("categories", "tools"):
            v = r.get(k, [])
            if not isinstance(v, list) or len(v) > 2000 or not all(isinstance(x, str) and _ITEM.match(x) for x in v):
                bad(f"roles[{i}].{k} must be a list of ids")
    if "activeRole" in p and p["activeRole"] not in seen:
        bad("activeRole must be the id of one of the roles")
    lock = p.get("lock")
    if lock is not None:
        if not isinstance(lock, dict) or lock.get("alg") != "PBKDF2-SHA256" or not isinstance(lock.get("iterations"), int) \
                or lock["iterations"] < 100_000 or not isinstance(lock.get("salt"), str) or not isinstance(lock.get("hash"), str):
            bad("lock must be an admin lock exported by Devvy")


def sign_policy(policy: dict, private_key_b64: str, kid: str, policy_id: str, version: int, org: str = "", issued: str = "") -> str:
    body_obj = {k: v for k, v in policy.items() if k not in ("format", "version", "$schema", "kid", "typ", "id", "issued", "org")}
    body_obj.update({"typ": "toolpolicy", "kid": kid, "id": policy_id, "version": version, "issued": issued or date.today().isoformat()})
    if org:
        body_obj["org"] = org
    check_policy(body_obj)
    body = json.dumps(body_obj, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode("utf-8")
    key = Ed25519PrivateKey.from_private_bytes(unb64u(private_key_b64))
    return f"{b64u(body)}.{b64u(key.sign(CONTEXT + body))}"


def verify_policy(token: str, keys: dict) -> dict:
    """Mirror of the app's verifyPolicyToken: the company key must be one the device added."""
    try:
        body_b64, sig_b64 = token.strip().split(".")
        body = unb64u(body_b64)
        payload = json.loads(body)
        sig = unb64u(sig_b64)
    except Exception as e:
        raise PolicyError("This is not a signed tool policy.") from e
    if not isinstance(payload, dict) or payload.get("typ") != "toolpolicy":
        raise PolicyError("This is not a signed tool policy.")
    pub = keys.get(str(payload.get("kid", "")))
    if not pub:
        raise PolicyError("Unknown signing key.")
    try:
        Ed25519PublicKey.from_public_bytes(unb64u(pub)).verify(sig, CONTEXT + body)
    except (InvalidSignature, ValueError) as e:
        raise PolicyError("This tool policy has been altered or is not genuine.") from e
    check_policy(payload)
    return payload


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Sign a Devvy Studio tool access policy with the company pack key.")
    ap.add_argument("policy", help="policy JSON exported from Settings > Tool access")
    ap.add_argument("--id", required=True, help="a slug naming this policy, the same for every edition")
    ap.add_argument("--version", required=True, type=int, help="edition number: higher than the last one you signed")
    ap.add_argument("--org", default="", help="your organisation's name, shown in Settings")
    ap.add_argument("-o", "--out", help="write the token here instead of printing it")
    a = ap.parse_args(argv)
    priv, kid = os.environ.get("DEVVY_ORG_PACK_PRIVATE_KEY"), os.environ.get("DEVVY_ORG_PACK_KEY_ID")
    if not priv or not kid:
        sys.exit("Set DEVVY_ORG_PACK_PRIVATE_KEY and DEVVY_ORG_PACK_KEY_ID (sign_toolpack.py --keygen makes them).")
    policy = json.loads(Path(a.policy).read_text(encoding="utf-8"))
    if policy.get("format") != "devvy-tool-policy":
        sys.exit('This is not a policy exported by Devvy ("format": "devvy-tool-policy").')
    try:
        token = sign_policy(policy, priv, kid, a.id, a.version, a.org)
    except PolicyError as e:
        sys.exit(str(e))
    if a.out:
        Path(a.out).write_text(token + "\n", encoding="utf-8")
        print(f"Signed {a.id} version {a.version} -> {a.out}", file=sys.stderr)
    else:
        print(token)
    return 0


if __name__ == "__main__":
    sys.exit(main())
