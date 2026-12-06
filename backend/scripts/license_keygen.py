#!/usr/bin/env python3
"""Create a licence signing key pair.

The PUBLIC key is written into licensing/public_keys.json and ships with every build.
The PRIVATE key is printed once: put it in the licence server's environment as
DEVVY_LICENSE_PRIVATE_KEY (with DEVVY_LICENSE_KEY_ID). Never commit it. Anyone who has it
can mint licences.

Usage:  python scripts/license_keygen.py [key-id]        (default key id: k1)
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from licensing import tokens  # noqa: E402

kid = sys.argv[1] if len(sys.argv) > 1 else "k1"
f = Path(__file__).resolve().parent.parent / "licensing" / "public_keys.json"
data = json.loads(f.read_text()) if f.exists() else {"keys": {}}
if kid in data["keys"]:
    sys.exit(f"Key id '{kid}' already exists. Choose a new id to rotate; old ids must stay so existing licences keep working.")
private, public = tokens.generate_keypair()
data["keys"][kid] = public
f.write_text(json.dumps(data, indent=2) + "\n")
print(f"Public key '{kid}' written to {f}")
print("\nSet these on the licence server and nowhere else:\n")
print(f"DEVVY_LICENSE_KEY_ID={kid}")
print(f"DEVVY_LICENSE_PRIVATE_KEY={private}")
