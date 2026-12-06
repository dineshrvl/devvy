#!/usr/bin/env python3
"""Sign a tool pack for Devvy Studio.

A pack is a JSON file (see toolpack_example.json and docs/tool-packs.md). Signing produces a
token, base64url(body).base64url(signature), Ed25519 over b"devvy-studio-toolpack-v1." + body,
the same shape as licence tokens but with its own context.

Public packs (channel "public") are signed with Devvy's key, the same one licences use:
    DEVVY_LICENSE_PRIVATE_KEY=... DEVVY_LICENSE_KEY_ID=k1 \
        python scripts/sign_toolpack.py pack.json -o website/public/packs/<id>-<version>.devvypack

Company packs (channel "org") are signed with the company's own key:
    python scripts/sign_toolpack.py --keygen acme-1        # once: prints the key pair
    DEVVY_ORG_PACK_PRIVATE_KEY=... DEVVY_ORG_PACK_KEY_ID=acme-1 \
        python scripts/sign_toolpack.py --org-key pack.json -o acme-tools.devvypack

Without -o the token is printed.
"""
import argparse
import json
import os
import re
import sys
from datetime import date
from pathlib import Path
from typing import Dict, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from cryptography.exceptions import InvalidSignature  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey  # noqa: E402

from licensing.tokens import b64u, generate_keypair, public_keys, unb64u  # noqa: E402

CONTEXT = b"devvy-studio-toolpack-v1."
_SEMVER = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}")
_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")


class PackError(Exception):
    pass


def check_pack(p: dict) -> None:
    """The same rules the app applies (studio/src/toolpacks/verify.ts validatePack)."""
    def bad(why: str):
        raise PackError(f"This tool pack is not valid: {why}.")
    if p.get("typ") != "toolpack":
        bad("it is not a tool pack")
    if not isinstance(p.get("id"), str) or not _SLUG.match(p["id"]):
        bad("bad id")
    if not isinstance(p.get("name"), str) or not p["name"].strip():
        bad("no name")
    if not isinstance(p.get("version"), str) or not _SEMVER.match(p["version"]):
        bad("the version is not semver")
    if not isinstance(p.get("released"), str) or not _DATE.match(p["released"]):
        bad("no release date")
    if p.get("channel") not in ("public", "org"):
        bad("unknown channel")
    if p.get("minPlan") not in ("community", "pro", "enterprise"):
        bad("unknown plan")
    if "freeFrom" in p and not (isinstance(p["freeFrom"], str) and _DATE.match(p["freeFrom"])):
        bad("freeFrom is not a date")
    tools = p.get("tools")
    if not isinstance(tools, list) or not tools or len(tools) > 200:
        bad("no tools")
    network = (p.get("permissions") or {}).get("network") is True
    seen = set()
    for t in tools:
        if not isinstance(t, dict) or not isinstance(t.get("id"), str) or not _SLUG.match(t["id"]):
            bad("a tool has a bad id")
        if t["id"] in seen:
            bad(f'tool id "{t["id"]}" appears twice')
        seen.add(t["id"])
        if not isinstance(t.get("name"), str) or not isinstance(t.get("code"), str):
            bad(f'tool "{t["id"]}" is incomplete')
        if "allowSecrets" in t:
            bad(f'tool "{t["id"]}" asks for secrets, which packs may never have')
        if t.get("allowNetwork") and not network:
            bad(f'tool "{t["id"]}" uses the network but the pack does not declare it')


def sign_pack(pack: dict, private_key_b64: str, kid: str) -> str:
    body_obj = {**pack, "typ": "toolpack", "kid": kid}
    check_pack(body_obj)
    body = json.dumps(body_obj, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode("utf-8")
    key = Ed25519PrivateKey.from_private_bytes(unb64u(private_key_b64))
    return f"{b64u(body)}.{b64u(key.sign(CONTEXT + body))}"


def verify_pack(token: str, devvy_keys: Optional[Dict[str, str]] = None, org_keys: Optional[Dict[str, str]] = None) -> dict:
    """Mirror of the app's verifyPack: public packs need a Devvy key, org packs an org key."""
    devvy_keys = public_keys() if devvy_keys is None else devvy_keys
    try:
        body_b64, sig_b64 = token.strip().split(".")
        body = unb64u(body_b64)
        payload = json.loads(body)
        sig = unb64u(sig_b64)
    except Exception as e:
        raise PackError("This is not a valid tool pack.") from e
    if not isinstance(payload, dict) or payload.get("typ") != "toolpack":
        raise PackError("This is not a tool pack.")
    keys = (org_keys or {}) if payload.get("channel") == "org" else devvy_keys
    pub = keys.get(str(payload.get("kid", "")))
    if not pub:
        raise PackError("Unknown signing key.")
    try:
        Ed25519PublicKey.from_public_bytes(unb64u(pub)).verify(sig, CONTEXT + body)
    except (InvalidSignature, ValueError) as e:
        raise PackError("This tool pack has been altered or is not genuine.") from e
    check_pack(payload)
    return payload


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Sign a Devvy Studio tool pack.")
    ap.add_argument("pack", nargs="?", help="pack JSON file")
    ap.add_argument("-o", "--out", help="write the token here instead of printing it")
    ap.add_argument("--org-key", action="store_true", help="sign with DEVVY_ORG_PACK_PRIVATE_KEY / DEVVY_ORG_PACK_KEY_ID (company packs)")
    ap.add_argument("--keygen", metavar="KID", help="create a company pack key pair and print it")
    a = ap.parse_args(argv)

    if a.keygen:
        if not re.match(r"^[A-Za-z0-9_.-]{1,64}$", a.keygen):
            ap.error("key id: letters, digits, . _ - only")
        private, public = generate_keypair()
        print("Give this to your team (Settings > Tool packs > Add company pack key):\n")
        print(f"  {a.keygen}:{public}\n")
        print("Keep this secret, for signing only:\n")
        print(f"  DEVVY_ORG_PACK_KEY_ID={a.keygen}")
        print(f"  DEVVY_ORG_PACK_PRIVATE_KEY={private}")
        return 0
    if not a.pack:
        ap.error("give a pack JSON file, or --keygen")

    pack = json.loads(Path(a.pack).read_text(encoding="utf-8"))
    pack.pop("kid", None)
    pack.setdefault("released", date.today().isoformat())
    if a.org_key:
        priv, kid = os.environ.get("DEVVY_ORG_PACK_PRIVATE_KEY"), os.environ.get("DEVVY_ORG_PACK_KEY_ID")
        if pack.get("channel") != "org":
            sys.exit('An org key signs company packs only: set "channel": "org".')
    else:
        priv, kid = os.environ.get("DEVVY_LICENSE_PRIVATE_KEY"), os.environ.get("DEVVY_LICENSE_KEY_ID")
        if pack.get("channel") != "public":
            sys.exit('Devvy\'s key signs public packs only: set "channel": "public", or use --org-key.')
    if not priv or not kid:
        sys.exit("Set the private key and key id in the environment (see --help).")
    try:
        token = sign_pack(pack, priv, kid)
    except PackError as e:
        sys.exit(str(e))
    if a.out:
        Path(a.out).write_text(token + "\n", encoding="utf-8")
        print(f"Signed {pack['id']} {pack['version']} -> {a.out}", file=sys.stderr)
    else:
        print(token)
    return 0


if __name__ == "__main__":
    sys.exit(main())
