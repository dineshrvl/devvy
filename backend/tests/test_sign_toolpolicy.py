"""sign_toolpolicy.py: signed tool policies verify under the same rules as the app (studio/src/access/signed.ts).

The app side is checked by studio/src/access/access.test.ts, which verifies
studio/src/access/fixtures/python-signed-policy.json, a token made by this script. The last test here
checks that fixture with the Python mirror, so both languages accept the very same bytes.
Regenerate it with: DEVVY_WRITE_FIXTURE=1 python -m pytest tests/test_sign_toolpolicy.py
"""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "sign_toolpolicy.py"
FIXTURE = ROOT.parent / "studio" / "src" / "access" / "fixtures" / "python-signed-policy.json"

sys.path.insert(0, str(ROOT / "scripts"))
import sign_toolpolicy as sp  # noqa: E402
from licensing.tokens import b64u, generate_keypair, unb64u  # noqa: E402

POLICY = {
    "format": "devvy-tool-policy", "version": 1, "name": "Acme roles",
    "roles": [
        {"id": "everyone", "name": "Everyone", "mode": "all"},
        {"id": "support", "name": "Support", "mode": "block", "categories": ["security"], "tools": ["jwt"]},
    ],
    "activeRole": "support",
}


def run(args, env_extra, tmp_path):
    env = {**os.environ, **env_extra}
    return subprocess.run([sys.executable, str(SCRIPT), *args], env=env, capture_output=True, text=True, cwd=tmp_path)


def test_cli_signs_an_exported_policy_and_it_verifies(tmp_path):
    priv, pub = generate_keypair()
    src, out = tmp_path / "policy.json", tmp_path / "acme.devvypolicy"
    src.write_text(json.dumps(POLICY))
    r = run([str(src), "--id", "acme-tools", "--version", "3", "--org", "Acme", "-o", str(out)],
            {"DEVVY_ORG_PACK_PRIVATE_KEY": priv, "DEVVY_ORG_PACK_KEY_ID": "acme-1"}, tmp_path)
    assert r.returncode == 0, r.stderr
    p = sp.verify_policy(out.read_text(), {"acme-1": pub})
    assert (p["typ"], p["kid"], p["id"], p["version"], p["org"]) == ("toolpolicy", "acme-1", "acme-tools", 3, "Acme")
    assert p["roles"][1]["tools"] == ["jwt"] and p["activeRole"] == "support"
    assert "format" not in p


def test_cli_needs_the_company_key_and_an_exported_policy(tmp_path):
    src = tmp_path / "policy.json"
    src.write_text(json.dumps(POLICY))
    env = {"DEVVY_ORG_PACK_PRIVATE_KEY": "", "DEVVY_ORG_PACK_KEY_ID": ""}
    r = run([str(src), "--id", "a", "--version", "1"], env, tmp_path)
    assert r.returncode != 0 and "DEVVY_ORG_PACK_PRIVATE_KEY" in r.stderr
    priv, _ = generate_keypair()
    src.write_text(json.dumps({**POLICY, "format": "devvy-tools"}))
    r = run([str(src), "--id", "a", "--version", "1"], {"DEVVY_ORG_PACK_PRIVATE_KEY": priv, "DEVVY_ORG_PACK_KEY_ID": "k"}, tmp_path)
    assert r.returncode != 0 and "devvy-tool-policy" in r.stderr


@pytest.mark.parametrize("change, why", [
    ({"roles": []}, "roles"),
    ({"roles": [{"id": "Bad Id", "name": "x", "mode": "all"}]}, "roles[0].id"),
    ({"roles": [{"id": "a", "name": "A", "mode": "everything"}]}, "mode"),
    ({"roles": [{"id": "a", "name": "A", "mode": "all"}, {"id": "a", "name": "B", "mode": "all"}]}, "used twice"),
    ({"roles": [{"id": "a", "name": "A", "mode": "block", "tools": ["<x>"]}]}, "roles[0].tools"),
    ({"activeRole": "nobody"}, "activeRole"),
    ({"lock": {"alg": "PBKDF2-SHA256", "iterations": 10, "salt": "x", "hash": "y"}}, "lock"),
])
def test_invalid_policies_are_refused(change, why):
    priv, _ = generate_keypair()
    with pytest.raises(sp.PolicyError, match=why.replace("[", r"\[").replace("]", r"\]")):
        sp.sign_policy({**POLICY, **change}, priv, "k", "acme", 1)


def test_bad_id_or_version_is_refused():
    priv, _ = generate_keypair()
    with pytest.raises(sp.PolicyError, match="slug"):
        sp.sign_policy(POLICY, priv, "k", "Acme Tools", 1)
    with pytest.raises(sp.PolicyError, match="whole number"):
        sp.sign_policy(POLICY, priv, "k", "acme", 0)


def test_tampered_unknown_key_and_other_contexts_are_rejected():
    priv, pub = generate_keypair()
    tok = sp.sign_policy(POLICY, priv, "k", "acme", 1, issued="2026-12-01")
    assert sp.verify_policy(tok, {"k": pub})["issued"] == "2026-12-01"
    with pytest.raises(sp.PolicyError, match="Unknown"):
        sp.verify_policy(tok, {"other": pub})
    body, sig = tok.split(".")
    altered = json.loads(unb64u(body))
    altered["roles"][1]["mode"] = "all"
    with pytest.raises(sp.PolicyError, match="altered"):
        sp.verify_policy(f"{b64u(json.dumps(altered).encode())}.{sig}", {"k": pub})
    # Signed with the pack context (a tool pack signature) it does not pass as a policy.
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    raw = unb64u(body)
    pack_sig = Ed25519PrivateKey.from_private_bytes(unb64u(priv)).sign(b"devvy-studio-toolpack-v1." + raw)
    with pytest.raises(sp.PolicyError, match="altered"):
        sp.verify_policy(f"{body}.{b64u(pack_sig)}", {"k": pub})


def test_fixture_for_the_app_verifies():
    if os.environ.get("DEVVY_WRITE_FIXTURE"):
        priv, pub = generate_keypair()
        tok = sp.sign_policy(POLICY, priv, "pytest-fixture", "acme-tools", 2, org="Acme", issued="2026-12-08")
        FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        FIXTURE.write_text(json.dumps({
            "_comment": "Made by backend/scripts/sign_toolpolicy.py with a throwaway key, to check the app verifies Python-signed policies. Regenerate: see backend/tests/test_sign_toolpolicy.py.",
            "kid": "pytest-fixture", "publicKey": pub, "token": tok,
        }, indent=2) + "\n")
    fx = json.loads(FIXTURE.read_text())
    p = sp.verify_policy(fx["token"], {fx["kid"]: fx["publicKey"]})
    assert p["id"] == "acme-tools" and p["version"] == 2
