"""sign_toolpack.py: tokens it writes verify under the same rules as the app (studio/src/toolpacks/verify.ts).

The app side is checked by studio/src/toolpacks/toolpacks.test.ts, which verifies
studio/src/toolpacks/fixtures/python-signed.json, a token made by this script. The last test here
checks that fixture with the Python mirror, so both languages accept the very same bytes.
"""
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "sign_toolpack.py"
EXAMPLE = ROOT / "scripts" / "toolpack_example.json"
FIXTURE = ROOT.parent / "studio" / "src" / "toolpacks" / "fixtures" / "python-signed.json"

sys.path.insert(0, str(ROOT / "scripts"))
import sign_toolpack as st  # noqa: E402
from licensing.tokens import b64u, generate_keypair, unb64u  # noqa: E402


def run(args, env_extra, tmp_path):
    import os
    env = {**os.environ, **env_extra}
    return subprocess.run([sys.executable, str(SCRIPT), *args], env=env, capture_output=True, text=True, cwd=tmp_path)


def test_cli_signs_example_and_it_verifies(tmp_path):
    priv, pub = generate_keypair()
    out = tmp_path / "example.devvypack"
    r = run([str(EXAMPLE), "-o", str(out)], {"DEVVY_LICENSE_PRIVATE_KEY": priv, "DEVVY_LICENSE_KEY_ID": "t1"}, tmp_path)
    assert r.returncode == 0, r.stderr
    payload = st.verify_pack(out.read_text(), devvy_keys={"t1": pub})
    assert payload["typ"] == "toolpack" and payload["kid"] == "t1" and payload["id"] == "example"
    assert payload["tools"][0]["name"] == "Slugify (pack example)"


def test_tampered_unknown_key_and_wrong_context_are_rejected():
    priv, pub = generate_keypair()
    token = st.sign_pack(json.loads(EXAMPLE.read_text()), priv, "t1")
    body, sig = token.split(".")
    altered = json.loads(unb64u(body)); altered["minPlan"] = "community"
    with pytest.raises(st.PackError):
        st.verify_pack(f"{b64u(json.dumps(altered).encode())}.{sig}", devvy_keys={"t1": pub})
    with pytest.raises(st.PackError):
        st.verify_pack(token, devvy_keys={"other": pub})
    # A licence token (different context) is never a pack.
    from licensing import tokens
    licence = tokens.sign({"typ": "toolpack", **json.loads(EXAMPLE.read_text())}, priv, "t1")
    with pytest.raises(st.PackError):
        st.verify_pack(licence, devvy_keys={"t1": pub})


def test_org_pack_needs_org_key(tmp_path):
    devvy_priv, devvy_pub = generate_keypair()
    org_priv, org_pub = generate_keypair()
    pack = {**json.loads(EXAMPLE.read_text()), "channel": "org", "org": "Acme"}
    src = tmp_path / "org.json"; src.write_text(json.dumps(pack))
    r = run(["--org-key", str(src)], {"DEVVY_ORG_PACK_PRIVATE_KEY": org_priv, "DEVVY_ORG_PACK_KEY_ID": "acme-1"}, tmp_path)
    assert r.returncode == 0, r.stderr
    token = r.stdout.strip()
    assert st.verify_pack(token, devvy_keys={}, org_keys={"acme-1": org_pub})["org"] == "Acme"
    with pytest.raises(st.PackError):  # Devvy's keys do not vouch for org packs
        st.verify_pack(token, devvy_keys={"acme-1": org_pub}, org_keys={})
    # Devvy's key refuses to sign an org pack, and an org key refuses a public one.
    assert run([str(src)], {"DEVVY_LICENSE_PRIVATE_KEY": devvy_priv, "DEVVY_LICENSE_KEY_ID": "t1"}, tmp_path).returncode != 0
    assert run(["--org-key", str(EXAMPLE)], {"DEVVY_ORG_PACK_PRIVATE_KEY": org_priv, "DEVVY_ORG_PACK_KEY_ID": "acme-1"}, tmp_path).returncode != 0


def test_packs_may_not_ask_for_secrets_or_undeclared_network():
    priv, _ = generate_keypair()
    base = json.loads(EXAMPLE.read_text())
    with pytest.raises(st.PackError):
        st.sign_pack({**base, "tools": [{**base["tools"][0], "allowSecrets": True}]}, priv, "t1")
    with pytest.raises(st.PackError):
        st.sign_pack({**base, "tools": [{**base["tools"][0], "allowNetwork": True}]}, priv, "t1")
    st.sign_pack({**base, "permissions": {"network": True}, "tools": [{**base["tools"][0], "allowNetwork": True}]}, priv, "t1")


def test_keygen_prints_a_usable_company_key(tmp_path):
    r = run(["--keygen", "acme-1"], {}, tmp_path)
    assert r.returncode == 0
    line = next(l.strip() for l in r.stdout.splitlines() if l.strip().startswith("acme-1:"))
    assert len(unb64u(line.split(":", 1)[1])) == 32


def test_fixture_for_the_app_test_verifies_here_too():
    fx = json.loads(FIXTURE.read_text())
    payload = st.verify_pack(fx["token"], devvy_keys={fx["kid"]: fx["publicKey"]})
    assert payload["id"] == "example"
