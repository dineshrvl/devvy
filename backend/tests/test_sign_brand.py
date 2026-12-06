"""The brand signing script makes tokens the app accepts (same body and context rules as brand.ts)."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from licensing import tokens  # noqa: E402
import sign_brand  # noqa: E402


def test_signs_a_verifiable_brand_and_refuses_bad_input():
    priv, pub = tokens.generate_keypair()
    token = sign_brand.sign({"org": "Acme Ltd", "name": "Acme Tools", "accent": "#2563eb", "hideDevvy": True}, priv, "k1")
    body_b64, sig_b64 = token.split(".")
    body = tokens.unb64u(body_b64)
    Ed25519PublicKey.from_public_bytes(tokens.unb64u(pub)).verify(tokens.unb64u(sig_b64), sign_brand.CONTEXT + body)
    assert json.loads(body) == {"org": "Acme Ltd", "name": "Acme Tools", "accent": "#2563eb", "hideDevvy": True, "typ": "brand", "kid": "k1"}
    for bad in ({"org": "A", "name": ""}, {"org": "A", "name": "B", "accent": "blue"},
                {"org": "A", "name": "B", "logo": "javascript:alert(1)"}, {"org": "A", "name": "B", "supportUrl": "http://x"}):
        with pytest.raises(ValueError):
            sign_brand.sign(bad, priv, "k1")
