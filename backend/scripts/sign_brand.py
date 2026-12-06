"""
Sign a company's branding file for white-labelling (Enterprise). See studio/src/platform/brand.ts.

    DEVVY_LICENSE_PRIVATE_KEY=... DEVVY_LICENSE_KEY_ID=k1 \
      python scripts/sign_brand.py brand.json --logo logo.svg > acme.brand

brand.json: {"org": "Acme Ltd", "name": "Acme Tools", "accent": "#2563eb",
             "hideDevvy": true, "supportUrl": "https://help.acme.example"}
The customer imports acme.brand in Settings > Branding (needs their Enterprise licence),
or we build it in with VITE_BRAND_TOKEN for a custom-branded build.
"""
import argparse
import base64
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402
from licensing.tokens import b64u, unb64u  # noqa: E402

CONTEXT = b"devvy-studio-brand-v1."


def check(b: dict) -> None:
    def bad(why):
        raise ValueError(f"Branding file not valid: {why}.")
    if not str(b.get("org", "")).strip():
        bad("no org")
    if not str(b.get("name", "")).strip() or len(b["name"]) > 40:
        bad("name missing or longer than 40 characters")
    if "accent" in b and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(b["accent"])):
        bad("accent must be #rrggbb")
    if "logo" in b and (not re.fullmatch(r"data:image/(svg\+xml|png);base64,[A-Za-z0-9+/=]+", b["logo"]) or len(b["logo"]) > 140_000):
        bad("logo must be a PNG or SVG data URL under 100 KB")
    if "supportUrl" in b and not str(b["supportUrl"]).startswith("https://"):
        bad("supportUrl must be https")


def sign(brand: dict, private_key_b64: str, kid: str) -> str:
    body = {**brand, "typ": "brand", "kid": kid}
    check(body)
    raw = json.dumps(body, separators=(",", ":"), sort_keys=True).encode("utf-8")
    key = Ed25519PrivateKey.from_private_bytes(unb64u(private_key_b64))
    return f"{b64u(raw)}.{b64u(key.sign(CONTEXT + raw))}"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("brand", help="brand JSON file")
    ap.add_argument("--logo", help="PNG or SVG file to embed as the logo")
    a = ap.parse_args(argv)
    brand = json.loads(Path(a.brand).read_text(encoding="utf-8"))
    if a.logo:
        data = Path(a.logo).read_bytes()
        kind = "svg+xml" if a.logo.lower().endswith(".svg") else "png"
        brand["logo"] = f"data:image/{kind};base64,{base64.b64encode(data).decode()}"
    priv, kid = os.environ.get("DEVVY_LICENSE_PRIVATE_KEY"), os.environ.get("DEVVY_LICENSE_KEY_ID")
    if not priv or not kid:
        print("Set DEVVY_LICENSE_PRIVATE_KEY and DEVVY_LICENSE_KEY_ID.", file=sys.stderr)
        return 2
    print(sign(brand, priv, kid))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
