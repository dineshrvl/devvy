"""An organisation's tool catalog, served by its hosted Devvy (the web app and backend that the
organisation deploys from its own repository). Every employee's desktop app subscribes to it and
receives new and updated tools in the app. Mounted only when DEVVY_CATALOG_DIR is set.

    GET  /api/catalog/                  {name, keyId, publicKey, tools, catalog}: what an admin needs to set up the apps
    GET  /api/catalog/catalog.json      the signed catalog ({"format": "devvy-tool-catalog", "version": 1, "token"})
    GET  /api/catalog/tools/<file>.zip  a tool package (devvy-tool pack: a zip with checksums.sha256)
    POST /api/catalog/publish           the zip as the body; Authorization: Bearer <DEVVY_CATALOG_PUBLISH_TOKEN>;
                                        optional X-Devvy-Sha256. `devvy-tool publish --to <url>` and the
                                        reusable GitHub workflow call it.

The catalog token has the same shape and key as company tool packs (docs/tool-packs.md), with its
own context ("devvy-studio-toolcatalog-v1."), so a catalog cannot pass as a pack or a licence. The
server signs it with DEVVY_CATALOG_PRIVATE_KEY / DEVVY_CATALOG_KEY_ID (devvy-tool keygen); the apps
verify it with the public key the admin added (Settings > Tool packs > Add company pack key), and
check each package's sha256 against it before installing. Publishing checks the package (checksums,
manifest) and refuses a version that is not newer than the one listed, unless
DEVVY_CATALOG_ALLOW_REPUBLISH=1.

Settings: DEVVY_CATALOG_DIR (where packages and the catalog live), DEVVY_CATALOG_NAME,
DEVVY_CATALOG_ORG, DEVVY_CATALOG_PUBLISH_TOKEN, DEVVY_CATALOG_PRIVATE_KEY, DEVVY_CATALOG_KEY_ID.
Public mode serves these paths (public_guard.py) when the catalog is on; nothing else changes.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

CONTEXT = b"devvy-studio-toolcatalog-v1."
FORMAT = "devvy-tool-catalog"
MAX_PACKAGE = 100 * 1024 * 1024
FILE = re.compile(r"^[a-z0-9][a-z0-9-]{1,47}-\d+\.\d+\.\d+[0-9A-Za-z.+-]*\.zip$")
CORS = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache"}

router = APIRouter(prefix="/catalog", tags=["catalog"])
_lock = threading.Lock()


def enabled() -> bool:
    return bool(os.environ.get("DEVVY_CATALOG_DIR"))


def folder() -> Path:
    d = Path(os.environ["DEVVY_CATALOG_DIR"])
    (d / "tools").mkdir(parents=True, exist_ok=True)
    return d


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64u(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _key():
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    raw, kid = os.environ.get("DEVVY_CATALOG_PRIVATE_KEY"), os.environ.get("DEVVY_CATALOG_KEY_ID")
    if not raw or not kid:
        raise HTTPException(503, "The catalog has no signing key: set DEVVY_CATALOG_PRIVATE_KEY and DEVVY_CATALOG_KEY_ID.")
    return Ed25519PrivateKey.from_private_bytes(unb64u(raw)), kid


def public_key() -> str:
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    key, _ = _key()
    return b64u(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw))


def sign(body: Dict[str, Any]) -> Dict[str, Any]:
    key, kid = _key()
    raw = json.dumps({**body, "typ": "toolcatalog", "kid": kid}, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return {"format": FORMAT, "version": 1, "token": f"{b64u(raw)}.{b64u(key.sign(CONTEXT + raw))}"}


def read_body() -> Dict[str, Any]:
    p = folder() / "catalog-body.json"
    try:
        body = json.loads(p.read_text("utf-8"))
    except (OSError, ValueError):
        body = {}
    body.setdefault("id", re.sub(r"[^a-z0-9-]", "-", (os.environ.get("DEVVY_CATALOG_ORG") or "company").lower())[:40] or "company")
    body["name"] = os.environ.get("DEVVY_CATALOG_NAME") or body.get("name") or "Company tools"
    body["org"] = os.environ.get("DEVVY_CATALOG_ORG") or body.get("org") or ""
    body.setdefault("tools", [])
    return body


def _cmp(a: str, b: str) -> int:
    from studio.toolhost import _cmp as cmp
    return cmp(a.split("+")[0], b.split("+")[0])


def publish(data: bytes, sha256: str = "") -> Dict[str, Any]:
    from studio.toolhost import ToolError, verify_zip
    if sha256 and hashlib.sha256(data).hexdigest() != sha256.lower():
        raise HTTPException(422, "The package's sha256 does not match X-Devvy-Sha256.")
    try:
        _, m, _ = verify_zip(data, require_checksums=True)
    except ToolError as e:
        raise HTTPException(422, str(e))
    with _lock:
        body = read_body()
        current = next((t for t in body["tools"] if t.get("id") == m["id"]), None)
        if current and _cmp(m["version"], current["version"]) <= 0 and os.environ.get("DEVVY_CATALOG_ALLOW_REPUBLISH") != "1":
            raise HTTPException(409, f"{m['id']} {current['version']} is in the catalog; publish a newer version (this is {m['version']}).")
        name = f"{m['id']}-{m['version']}.zip"
        (folder() / "tools" / name).write_bytes(data)
        entry = {"id": m["id"], "name": m["name"], "version": m["version"], "description": m.get("description") or "",
                 "category": m.get("category") or "my-tools", "icon": m.get("icon") or "Package",
                 "frontend": m["frontend"]["type"], "backend": m["backend"]["type"],
                 **({"owner": m["owner"]["name"]} if isinstance(m.get("owner"), dict) else {}),
                 "url": f"tools/{name}", "sha256": hashlib.sha256(data).hexdigest(), "size": len(data),
                 "released": time.strftime("%Y-%m-%d", time.gmtime())}
        body["tools"] = sorted([t for t in body["tools"] if t.get("id") != m["id"]] + [entry], key=lambda t: t["id"])
        body["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        signed = sign({k: v for k, v in body.items() if k not in ("typ", "kid")})
        (folder() / "catalog-body.json").write_text(json.dumps(body, indent=1), "utf-8")
        (folder() / "catalog.json").write_text(json.dumps(signed, indent=1), "utf-8")
    return {"ok": True, "tool": entry, "catalog": "catalog.json"}


@router.get("/")
@router.get("")
async def info():
    body = read_body()
    try:
        pub, kid = public_key(), os.environ.get("DEVVY_CATALOG_KEY_ID")
    except HTTPException:
        pub, kid = None, None
    return JSONResponse({"name": body["name"], "org": body["org"], "keyId": kid, "publicKey": pub,
                         "trustKey": f"{kid}:{pub}" if pub else None, "tools": len(body["tools"]), "catalog": "catalog.json"}, headers=CORS)


@router.get("/catalog.json")
async def catalog():
    p = folder() / "catalog.json"
    if not p.is_file():
        try:
            signed = sign({k: v for k, v in read_body().items() if k not in ("typ", "kid")} | {"updated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
        except HTTPException as e:
            raise HTTPException(e.status_code, e.detail)
        return JSONResponse(signed, headers=CORS)
    return FileResponse(p, media_type="application/json", headers=CORS)


@router.get("/tools/{name}")
async def package(name: str):
    if not FILE.match(name):
        raise HTTPException(404, "Not found")
    p = folder() / "tools" / name
    if not p.is_file():
        raise HTTPException(404, "Not found")
    return FileResponse(p, media_type="application/zip", headers=CORS)


@router.post("/publish")
async def publish_route(request: Request):
    token = os.environ.get("DEVVY_CATALOG_PUBLISH_TOKEN") or ""
    given = request.headers.get("authorization", "")
    if not token or not hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "Publishing needs the catalog's token (Authorization: Bearer …).")
    data = await request.body()
    if len(data) > MAX_PACKAGE:
        raise HTTPException(413, "The package is larger than 100 MB.")
    from starlette.concurrency import run_in_threadpool
    return await run_in_threadpool(publish, data, request.headers.get("x-devvy-sha256", ""))
