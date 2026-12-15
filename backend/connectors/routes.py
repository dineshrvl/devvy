"""HTTP routes under /api/connect. See docs/cloud-connections.md for the security model."""
from __future__ import annotations

import asyncio
import base64
import html
import json
import logging
import os
import re
import secrets as pysecrets
import time
import webbrowser
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import quote, urlparse

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.routing import APIRoute
from pydantic import BaseModel

from . import workbook as wbk
from .base import BadRequest, Conflict, ConnectorError, NotFound, NotSupported, mime_for
from .config import PROVIDERS, ConfigStore
from .google_sheets import GoogleSheets, plan, type_text_cells
from .oauth import OAuthManager, _connector_class
from .secrets_store import KeychainWaiting, SecretStore, start_fresh, unlock_legacy
from .sync import SyncEngine, format_of_name

logger = logging.getLogger(__name__)
MAX_UPLOAD = 2 * 1024 * 1024 * 1024
PICKER_TTL = 600
DEFAULT_ORIGINS = ("tauri://localhost", "http://tauri.localhost", "https://tauri.localhost")
_LOCAL_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")
_LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]", "::1"}


# -- services (one set per process; tests replace them) ---------------------------------------
class Services:
    def __init__(self, *, secrets: Optional[SecretStore] = None, directory=None, environ=None,
                 client_factory: Optional[Callable[[], httpx.AsyncClient]] = None, open_browser: Optional[Callable[[str], Any]] = None,
                 now=time.time, sleep=asyncio.sleep):
        self.secrets = secrets or SecretStore(directory=directory)
        self.config = ConfigStore(self.secrets, directory=directory, environ=environ)
        self._client: Optional[httpx.AsyncClient] = None
        self._client_factory = client_factory
        self.oauth = OAuthManager(self.config, self.secrets, self.client, directory=directory, now=now, sleep=sleep)
        if self.secrets.legacy_keys is None:
            self.secrets.legacy_keys = self._legacy_keys
        self.sync = SyncEngine(self.oauth, directory=directory, now=now)
        self.open_browser = open_browser or (lambda url: webbrowser.open(url, new=2))
        self.pickers: Dict[str, dict] = {}
        self.partial_writes: Dict[str, dict] = {}     # Google Sheet id -> a save that only partly arrived
        self.now = now

    def _legacy_keys(self) -> List[str]:
        """What an older version may have kept in the keychain, from the files on disk: each connected
        account's sign-in and the client secret of each provider set up with the user's own client ID."""
        keys = [f"refresh:{a['id']}" for a in self.oauth.accounts() if isinstance(a, dict) and a.get("id")]
        keys += [f"client-secret:{p}" for p, c in self.config._local().items() if isinstance(c, dict) and c.get("client_id")]
        return keys

    def client(self) -> httpx.AsyncClient:
        if self._client_factory:
            return self._client_factory()
        if self._client is None or self._client.is_closed:
            # httpx drops the Authorization header when a redirect leaves the provider's host.
            self._client = httpx.AsyncClient(follow_redirects=True, timeout=httpx.Timeout(60.0, connect=15.0))
        return self._client


_services: Optional[Services] = None


def get_services() -> Services:
    global _services
    if _services is None:
        _services = Services()
    return _services


def set_services(services: Optional[Services]) -> None:
    global _services
    _services = services


# -- who may call ---------------------------------------------------------------------------
def allowed_origin(origin: str) -> bool:
    extra = [o.strip() for o in os.environ.get("DEVVY_CONNECT_ORIGINS", "").split(",") if o.strip()]
    return origin in DEFAULT_ORIGINS or origin in extra or bool(_LOCAL_ORIGIN.match(origin))


def guard(request: Request) -> None:
    """These routes act on the user's cloud accounts, so only the app itself may call them.

    - The request must be addressed to this machine (blocks DNS rebinding and any hosted deployment).
    - A browser page from another site is refused by its Origin (or Sec-Fetch-Site) header.
    The sign-in callback and the picker page are opened by the browser as ordinary pages; they are
    protected by their own one-time random values instead.
    """
    host = (request.headers.get("host") or "").lower()
    hostname = host.rsplit(":", 1)[0] if not host.endswith("]") else host
    base = urlparse(get_services().config.redirect_base()).hostname
    if hostname not in _LOCAL_HOSTS and hostname != (base or "").lower():
        raise HTTPException(403, "Cloud connections are available only from the app on this computer.")
    if getattr(request.scope.get("route"), "name", "") in ("oauth_callback", "picker_page"):
        return
    # The engine's key (engine_guard.py) is known only to the apps that started or found the engine:
    # the desktop app and the VS Code extension, whose pages have an origin of their own
    # (vscode-webview://...). A website paired with the engine (devvy_auth "pair") is not enough.
    if request.scope.get("devvy_auth") == "key":
        return
    origin = request.headers.get("origin")
    if origin is not None:
        if not allowed_origin(origin):
            raise HTTPException(403, "This page is not allowed to use cloud connections.")
    elif request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "This page is not allowed to use cloud connections.")


class ConnectRoute(APIRoute):
    """Turns connector errors into JSON the app can show: {"detail": plain message, "code": ...}."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def wrapped(request: Request):
            try:
                return await handler(request)
            except ConnectorError as e:
                body: Dict[str, Any] = {"detail": e.message, "code": e.code}
                if isinstance(e, Conflict) and e.current is not None:
                    body["current"] = e.current.to_dict()
                return JSONResponse(status_code=e.status, content=body)
        return wrapped


router = APIRouter(prefix="/connect", tags=["connect"], route_class=ConnectRoute, dependencies=[Depends(guard)])


def svc() -> Services:
    return get_services()


async def _read_upload(file: Optional[UploadFile]) -> Optional[bytes]:
    if file is None:
        return None
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        raise BadRequest("Files over 2 GB are not supported.")
    return data


def _page(title: str, message: str, ok: bool) -> HTMLResponse:
    colour = "#15803d" if ok else "#b91c1c"
    body = (f"<!doctype html><html lang='en'><head><meta charset='utf-8'><title>{html.escape(title)}</title>"
            "<meta name='viewport' content='width=device-width, initial-scale=1'>"
            "<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f6f7f9;color:#111}"
            ".c{max-width:420px;padding:28px 32px;background:#fff;border:1px solid #e3e5e8;border-radius:14px}"
            f"h1{{font-size:18px;margin:0 0 8px;color:{colour}}}p{{margin:0;color:#444}}</style></head>"
            f"<body><div class='c'><h1>{html.escape(title)}</h1><p>{html.escape(message)}</p></div></body></html>")
    return HTMLResponse(body, status_code=200 if ok else 400,
                        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                                 "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


# -- providers and accounts -----------------------------------------------------------------
@router.get("/providers")
async def providers(s: Services = Depends(svc)):
    def work():
        # describe() reads client secrets: off the event loop, in case the keychain is asking.
        accounts = s.oauth.accounts()
        public = [{k: v for k, v in a.items() if k != "client_id"} for a in accounts]
        return [{**s.config.describe(p), "accounts": [a for a in public if a["provider"] == p]} for p in PROVIDERS]
    return {"providers": await run_in_threadpool(work), "storage": s.secrets.status()}


@router.post("/keychain/retry")
async def keychain_retry(s: Services = Depends(svc)):
    """"Try again" after a refused or unanswered keychain prompt (one prompt, one shared key)."""
    return await run_in_threadpool(s.secrets.retry)


def _all_stores(s: Services) -> List[Any]:
    """Every secure store of the engine (they share one key), this one first."""
    stores: List[Any] = [s.secrets]
    try:
        from studio.secrets_routes import engine_stores
        stores += [x for x in engine_stores() if x is not s.secrets]
    except Exception:  # noqa: BLE001 - the connections' own store is enough
        pass
    return stores


@router.post("/legacy/unlock")
async def legacy_unlock(s: Services = Depends(svc)):
    """macOS: the person pressed Unlock: what older versions kept in the keychain is read once."""
    def work():
        try:
            unlock_legacy(_all_stores(s))
        except KeychainWaiting:
            pass                       # the macOS prompt is still up: the status says so
    await run_in_threadpool(work)
    return s.secrets.status()


@router.post("/legacy/fresh")
async def legacy_fresh(s: Services = Depends(svc)):
    """macOS: Start fresh. The keychain is not asked; old files are kept as *.old."""
    await run_in_threadpool(start_fresh, _all_stores(s))
    return s.secrets.status()


class ConfigBody(BaseModel):
    client_id: str
    client_secret: Optional[str] = None
    api_key: Optional[str] = None
    app_id: Optional[str] = None
    tenant: Optional[str] = None
    scopes: Optional[str] = None
    sharepoint: Optional[bool] = None


@router.put("/providers/{provider}/config")
async def set_config(provider: str, body: ConfigBody, s: Services = Depends(svc)):
    values = body.model_dump(exclude_none=True)
    if body.client_secret is None:
        values.pop("client_secret", None)
    s.config.set_local(provider, values)
    return s.config.describe(provider)


@router.delete("/providers/{provider}/config")
async def clear_config(provider: str, s: Services = Depends(svc)):
    s.config.set_local(provider, None)
    return s.config.describe(provider)


class StartBody(BaseModel):
    open_browser: bool = True
    login_hint: Optional[str] = None


@router.post("/{provider}/start")
async def start(provider: str, body: StartBody, s: Services = Depends(svc)):
    flow = s.oauth.start(provider, body.login_hint)
    opened = False
    if body.open_browser:
        try:
            opened = bool(await asyncio.to_thread(s.open_browser, flow["auth_url"]))
        except Exception:
            opened = False
    return {**flow, "opened": opened}


@router.get("/{provider}/callback", name="oauth_callback", include_in_schema=False)
async def oauth_callback(provider: str, request: Request, s: Services = Depends(svc)):
    if provider not in PROVIDERS:
        return _page("Sign-in failed", "Unknown provider.", False)
    try:
        account = await s.oauth.complete(provider, dict(request.query_params))
    except ConnectorError as e:
        return _page("Sign-in failed", e.message, False)
    who = account.get("email") or account.get("name") or "your account"
    return _page("Connected", f"Devvy Studio is now connected to {who}. You can close this window and return to the app.", True)


@router.get("/flows/{state}")
async def flow_status(state: str, s: Services = Depends(svc)):
    return s.oauth.flow(state)


@router.get("/accounts")
async def accounts(s: Services = Depends(svc)):
    return {"accounts": [{k: v for k, v in a.items() if k != "client_id"} for a in s.oauth.accounts()]}


@router.delete("/accounts/{account_id}")
async def disconnect(account_id: str, s: Services = Depends(svc)):
    result = await s.oauth.disconnect(account_id)
    orphaned = [l["id"] for l in s.sync.links() if l["account_id"] == account_id]
    return {**result, "links": orphaned}


# -- files ----------------------------------------------------------------------------------
@router.get("/files")
async def list_files(account: str, folder: Optional[str] = None, page: Optional[str] = None, q: Optional[str] = None,
                     recent: bool = False, s: Services = Depends(svc)):
    conn = s.oauth.connector(account)
    if recent:
        return (await conn.recent()).to_dict()
    if q and q.strip():
        return (await conn.search(q, page)).to_dict()
    return (await conn.list(folder or None, page)).to_dict()


@router.get("/files/meta")
async def file_meta(account: str, id: str, s: Services = Depends(svc)):
    return (await s.oauth.connector(account).get(id)).to_dict()


class LinkBody(BaseModel):
    url: str
    account: Optional[str] = None


@router.post("/files/resolve-link")
async def resolve_link(body: LinkBody, s: Services = Depends(svc)):
    """Find the file a pasted web link points to, trying each connected account of the matching provider."""
    matches = [(p, fid) for p in PROVIDERS for fid in [_connector_class(p).parse_link(body.url)] if fid]
    if not matches:
        raise BadRequest("This is not a Google Drive, Google Sheets, OneDrive, SharePoint or Dropbox link.")
    provider, file_id = matches[0]
    candidates = [a for a in s.oauth.accounts() if a["provider"] == provider and (not body.account or a["id"] == body.account)]
    if not candidates:
        raise BadRequest(f"Connect a {PROVIDERS[provider].name} account first.")
    last: Optional[ConnectorError] = None
    for a in candidates:
        try:
            return {"account": a["id"], "file": (await s.oauth.connector(a["id"]).get(file_id)).to_dict()}
        except ConnectorError as e:
            last = e
    raise last or NotFound("The file could not be opened.")


def _export_name(meta, export: Optional[str]) -> str:
    ext = export or (meta.export_formats[0] if meta.native and meta.export_formats else None)
    return f"{meta.name}.{ext}" if ext and not meta.name.lower().endswith("." + ext) else meta.name


@router.get("/files/download")
async def download(account: str, id: str, export: Optional[str] = None, s: Services = Depends(svc)):
    data, meta = await s.oauth.connector(account).download(id, export)
    name = _export_name(meta, export)
    return Response(data, media_type=mime_for(name), headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}",
                                                              "Cache-Control": "no-store"})


@router.get("/files/open")
async def open_file(account: str, id: str, export: Optional[str] = None, s: Services = Depends(svc)):
    """The content together with the metadata (and revision) it belongs to, for opening as a document."""
    data, meta = await s.oauth.connector(account).download(id, export)
    return {"file": meta.to_dict(), "name": _export_name(meta, export), "content_b64": base64.b64encode(data).decode()}


@router.post("/files/upload")
async def upload(account: str = Form(...), name: str = Form(...), parent: Optional[str] = Form(None), file: UploadFile = File(...),
                 s: Services = Depends(svc)):
    name = name.strip()
    if not name or name in (".", ".."):
        raise BadRequest("Give the file a name.")
    data = await _read_upload(file)
    return (await s.oauth.connector(account).upload(parent or None, name, data, mime_for(name))).to_dict()


@router.post("/files/update")
async def update(account: str = Form(...), id: str = Form(...), if_revision: Optional[str] = Form(None), file: UploadFile = File(...),
                 s: Services = Depends(svc)):
    data = await _read_upload(file)
    conn = s.oauth.connector(account)
    try:
        return (await conn.update(id, data, if_revision or None)).to_dict()
    except Conflict as e:
        # Not a conflict when the cloud already holds these exact bytes: our own earlier save arrived
        # but its answer was lost (or a retried upload met the first one). Nothing would be overwritten.
        if e.current is not None and e.current.size is not None and e.current.size != len(data):
            raise
        try:
            now, meta = await conn.download(id)
        except ConnectorError:
            raise e
        if now != data:
            raise
        return meta.to_dict()


class FolderBody(BaseModel):
    account: str
    name: str
    parent: Optional[str] = None


@router.post("/files/folder")
async def create_folder(body: FolderBody, s: Services = Depends(svc)):
    if not body.name.strip():
        raise BadRequest("Give the folder a name.")
    return (await s.oauth.connector(body.account).create_folder(body.parent or None, body.name.strip())).to_dict()


class FileBody(BaseModel):
    account: str
    id: str
    name: Optional[str] = None
    public: bool = False


@router.post("/files/rename")
async def rename(body: FileBody, s: Services = Depends(svc)):
    if not (body.name or "").strip():
        raise BadRequest("Give the new name.")
    return (await s.oauth.connector(body.account).rename(body.id, body.name.strip())).to_dict()


@router.post("/files/delete")
async def delete(body: FileBody, s: Services = Depends(svc)):
    conn = s.oauth.connector(body.account)
    await conn.delete(body.id)
    return {"ok": True, "trash": conn.has_trash}


@router.post("/files/share")
async def share(body: FileBody, s: Services = Depends(svc)):
    return {"url": await s.oauth.connector(body.account).share_link(body.id, body.public), "public": body.public}


# -- Google Picker ----------------------------------------------------------------------------
class PickerBody(BaseModel):
    account: str
    open_browser: bool = True
    kind: str = "any"            # any, sheets, docs, slides


PICKER_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pick files for Devvy Studio</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f6f7f9;color:#111}
.c{max-width:440px;padding:28px 32px;background:#fff;border:1px solid #e3e5e8;border-radius:14px}h1{font-size:18px;margin:0 0 8px}p{margin:0;color:#444}</style>
</head><body><div class="c"><h1 id="t">Opening the Google file picker</h1>
<p id="m">Choose the files Devvy Studio may open. It gets access to those files only.</p></div>
<script type="application/json" id="cfg">__CFG__</script>
<script nonce="__NONCE__" src="https://apis.google.com/js/api.js"></script>
<script nonce="__NONCE__">
(function () {
  var cfg = JSON.parse(document.getElementById('cfg').textContent);
  function say(t, m) { document.getElementById('t').textContent = t; document.getElementById('m').textContent = m; }
  function send(body) {
    return fetch(cfg.result, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  function done(data) {
    if (data.action === google.picker.Action.PICKED) {
      var files = (data.docs || []).map(function (d) { return { id: d.id, name: d.name, mimeType: d.mimeType }; });
      send({ files: files }).then(function (r) {
        if (r.ok) say('Done', 'You can close this window and return to Devvy Studio.');
        else say('Something went wrong', 'The choice could not be sent to the app. Close this window and try again.');
      });
    } else if (data.action === google.picker.Action.CANCEL) {
      send({ cancelled: true });
      say('Cancelled', 'No files were chosen. You can close this window.');
    }
  }
  if (!window.gapi) { say('Could not load the Google picker', 'Check the internet connection and try again.'); return; }
  gapi.load('picker', function () {
    var view = new google.picker.DocsView(google.picker.ViewId[cfg.view] || google.picker.ViewId.DOCS)
      .setIncludeFolders(true).setSelectFolderEnabled(false).setMode(google.picker.DocsViewMode.LIST);
    new google.picker.PickerBuilder().setAppId(cfg.appId).setDeveloperKey(cfg.apiKey).setOAuthToken(cfg.token)
      .addView(view).enableFeature(google.picker.Feature.MULTISELECT_ENABLED).enableFeature(google.picker.Feature.SUPPORT_DRIVES)
      .setCallback(done).build().setVisible(true);
  });
})();
</script></body></html>"""
_VIEWS = {"any": "DOCS", "sheets": "SPREADSHEETS", "docs": "DOCUMENTS", "slides": "PRESENTATIONS"}


@router.post("/google/picker/start")
async def picker_start(body: PickerBody, s: Services = Depends(svc)):
    acct = s.oauth.account(body.account)
    if acct["provider"] != "google":
        raise BadRequest("The file picker is for Google accounts.")
    cfg = s.config.require("google")
    if not (cfg.api_key and cfg.app_id):
        raise NotSupported("Picking existing Google files needs a Google API key and the project number. "
                           "Set DEVVY_GOOGLE_API_KEY and DEVVY_GOOGLE_APP_ID, or add them with your own client ID in Connections.")
    for sid in [k for k, v in s.pickers.items() if s.now() - v["created"] > PICKER_TTL * 2]:
        del s.pickers[sid]
    sid = pysecrets.token_urlsafe(32)
    s.pickers[sid] = {"account": body.account, "created": s.now(), "status": "pending", "files": [], "view": _VIEWS.get(body.kind, "DOCS")}
    url = f"{s.config.redirect_base()}/api/connect/google/picker/{sid}"
    opened = False
    if body.open_browser:
        try:
            opened = bool(await asyncio.to_thread(s.open_browser, url))
        except Exception:
            opened = False
    return {"session": sid, "url": url, "opened": opened, "expires_in": PICKER_TTL}


def _picker(s: Services, sid: str) -> dict:
    p = s.pickers.get(sid)
    if not p or s.now() - p["created"] > PICKER_TTL:
        raise NotFound("This file picker has expired. Start it again from the app.")
    return p


@router.get("/google/picker/{sid}", name="picker_page", include_in_schema=False)
async def picker_page(sid: str, s: Services = Depends(svc)):
    p = s.pickers.get(sid)
    if not p or s.now() - p["created"] > PICKER_TTL or p["status"] != "pending":
        return _page("This link has expired", "Start the file picker again from Devvy Studio.", False)
    p["status"] = "open"                 # the page (which carries a short-lived access token) is served once
    try:
        cfg = s.config.require("google")
        token = await s.oauth.access_token(p["account"])
    except ConnectorError as e:
        return _page("The file picker could not start", e.message, False)
    nonce = pysecrets.token_urlsafe(16)
    data = json.dumps({"token": token, "apiKey": cfg.api_key, "appId": cfg.app_id, "view": p["view"],
                       "result": f"/api/connect/google/picker/{sid}/result"}).replace("<", "\\u003c")
    page = PICKER_HTML.replace("__CFG__", data).replace("__NONCE__", nonce)
    csp = (f"default-src 'none'; script-src 'nonce-{nonce}' 'strict-dynamic' https://apis.google.com https://www.gstatic.com; "
           "style-src 'unsafe-inline' https://www.gstatic.com https://fonts.googleapis.com; font-src https://fonts.gstatic.com; "
           "frame-src https://docs.google.com https://drive.google.com https://accounts.google.com https://content.googleapis.com; "
           "connect-src 'self' https://*.googleapis.com; img-src https: data:; base-uri 'none'; form-action 'none'")
    return HTMLResponse(page, headers={"Cache-Control": "no-store", "Referrer-Policy": "strict-origin", "Content-Security-Policy": csp,
                                       "X-Content-Type-Options": "nosniff"})


class PickerResult(BaseModel):
    files: List[dict] = []
    cancelled: bool = False


@router.post("/google/picker/{sid}/result")
async def picker_result(sid: str, body: PickerResult, s: Services = Depends(svc)):
    p = _picker(s, sid)
    if p["status"] != "open":
        raise BadRequest("This file picker was already used.")
    p["status"] = "cancelled" if body.cancelled else "done"
    p["files"] = [{"id": str(f.get("id"))[:200], "name": str(f.get("name") or "")[:500]} for f in body.files[:200] if f.get("id")]
    return {"ok": True}


@router.get("/google/picker/{sid}/status")
async def picker_status(sid: str, s: Services = Depends(svc)):
    p = _picker(s, sid)
    files = []
    if p["status"] == "done":
        conn = s.oauth.connector(p["account"])
        for f in p["files"]:
            try:
                files.append((await conn.get(f["id"])).to_dict())
            except ConnectorError:
                continue
    return {"status": p["status"], "account": p["account"], "files": files}


# -- Google Sheets ----------------------------------------------------------------------------
def _google(s: Services, account: str):
    if s.oauth.account(account)["provider"] != "google":
        raise BadRequest("Choose a Google account for Google Sheets.")
    return s.oauth.connector(account)


@router.get("/sheets/read")
async def sheets_read(account: str, id: str, s: Services = Depends(svc)):
    conn = _google(s, account)
    meta = await conn.get(id)
    if meta.native != "gsheet":
        raise BadRequest("This file is not a Google Sheet. Open it from Cloud Files instead.")
    model = await GoogleSheets(conn.session).read(id)
    return {"file": meta.to_dict(), "workbook": model}


class SheetsWrite(BaseModel):
    account: str
    workbook: dict
    id: Optional[str] = None
    title: Optional[str] = None
    parent: Optional[str] = None
    if_revision: Optional[str] = None


def _check_model(model: dict) -> dict:
    sheets = model.get("sheets")
    if not isinstance(sheets, list) or not sheets:
        raise BadRequest("The workbook has no sheets.")
    names = set()
    for sh in sheets:
        if not isinstance(sh, dict) or not str(sh.get("name") or "").strip() or not isinstance(sh.get("cells", {}), dict):
            raise BadRequest("The workbook is not in the expected shape.")
        if sh["name"] in names:
            raise BadRequest(f"Two sheets are named '{sh['name']}'.")
        names.add(sh["name"])
        sh.setdefault("cells", {})
        for addr in sh["cells"]:
            wbk.rc(addr)
    return model


def _only_ours(before: dict, sent: dict, now: dict) -> bool:
    """True when every sheet and cell of `now` is as it was in `before` or as `sent` made it."""
    def sheets(m):
        return {sh["name"]: sh.get("cells", {}) for sh in m.get("sheets", [])}
    b, s, n = sheets(before), sheets(sent), sheets(now)
    if any(name not in b and name not in s for name in n):
        return False
    for name in set(b) | set(s) | set(n):
        bc, sc, nc = b.get(name, {}), s.get(name, {}), n.get(name, {})
        for addr in set(bc) | set(sc) | set(nc):
            text = bool((sc.get(addr) or {}).get("u"))          # sent as typed text: compare what is shown
            here, was, ours = ((wbk.content_of(c, text_mode=text), wbk.format_of(c)) for c in (nc.get(addr), bc.get(addr), sc.get(addr)))
            if here != was and here != ours:
                return False
    return True


async def _sheet_write(s: Services, conn, file_id: str, target: dict, if_revision: Optional[str]) -> dict:
    sheets = GoogleSheets(conn.session)
    head = await conn.get(file_id)
    if head.native != "gsheet":
        raise BadRequest("This file is not a Google Sheet.")
    current = await sheets.read(file_id)
    wanted = target(current) if callable(target) else target
    if if_revision and head.revision != if_revision:
        # The sheet already holding exactly this content is not a conflict: usually our own earlier
        # save arrived but its answer was lost on the way back. Nor is the rest of a save of ours that
        # only partly arrived, as long as every cell is either as it was or as that save sent it.
        # Anything else would overwrite someone.
        p = plan(current, wanted)
        if not (p["requests"] or p["values"]):
            s.partial_writes.pop(file_id, None)
            return {"id": file_id, "url": head.web_url, "revision": head.revision, "file": head.to_dict(), "cells": 0, "calls": 0}
        part = s.partial_writes.get(file_id)
        if not (part and part["since"] == if_revision and _only_ours(part["before"], part["sent"], current)):
            raise Conflict("The Google Sheet changed since it was last read.", current=head)
    try:
        stats = await sheets.write(file_id, current, wanted)
    except ConnectorError as e:
        if getattr(e, "partial", False) and if_revision:
            prior = s.partial_writes.get(file_id)
            before = prior["before"] if prior and prior["since"] == if_revision else current
            s.partial_writes[file_id] = {"since": if_revision, "before": before, "sent": wanted}
        raise
    s.partial_writes.pop(file_id, None)
    after = await conn.get(file_id)
    return {"id": file_id, "url": after.web_url, "revision": after.revision, "file": after.to_dict(), **stats}


@router.post("/sheets/write")
async def sheets_write(body: SheetsWrite, s: Services = Depends(svc)):
    """Make a Google Sheet equal to `workbook` (only differing cells are sent), or create a new one."""
    conn = _google(s, body.account)
    try:
        model = _check_model(body.workbook)
    except ValueError as e:
        raise BadRequest(str(e))
    if body.id:
        return await _sheet_write(s, conn, body.id, model, body.if_revision)
    created = await GoogleSheets(conn.session).create((body.title or "Untitled spreadsheet").strip(), model)
    if body.parent:
        await conn.move(created["id"], body.parent)
    meta = await conn.get(created["id"])
    return {**created, "revision": meta.revision, "file": meta.to_dict()}


@router.post("/sheets/push")
async def sheets_push(account: str = Form(...), file: UploadFile = File(...), id: Optional[str] = Form(None),
                      title: Optional[str] = Form(None), parent: Optional[str] = Form(None), sheet: Optional[str] = Form(None),
                      if_revision: Optional[str] = Form(None), s: Services = Depends(svc)):
    """Send a local .xlsx, .csv or .tsv to a Google Sheet: into an existing one, or as a new one."""
    conn = _google(s, account)
    data = await _read_upload(file)
    fmt = format_of_name(file.filename or "")
    if fmt == "binary":
        raise NotSupported("Choose an .xlsx, .csv or .tsv file.")
    try:
        model = wbk.parse(data, fmt)
    except Exception:
        raise BadRequest("The file could not be read as a spreadsheet.")
    if not id:
        if fmt != "xlsx":
            model = type_text_cells(model)
            model["sheets"][0]["name"] = (sheet or "Sheet1").strip() or "Sheet1"
        name = (title or (file.filename or "Untitled").rsplit(".", 1)[0]).strip() or "Untitled"
        created = await GoogleSheets(conn.session).create(name, model)
        if parent:
            await conn.move(created["id"], parent)
        meta = await conn.get(created["id"])
        return {**created, "revision": meta.revision, "file": meta.to_dict(), "created": True}
    if fmt == "xlsx":
        return await _sheet_write(s, conn, id, model, if_revision or None)

    def target(current: dict) -> dict:
        link = {"mode": "gsheet", "format": fmt, "sheet": sheet or None}
        projected = s.sync._project(link, current)
        link["sheet"] = projected["sheets"][0]["name"]
        one = s.sync._replacement(link, data, projected)["sheets"][0]
        # Only that sheet changes: the spreadsheet's other sheets stay as they are.
        return {**current, "sheets": [one if sh["name"] == one["name"] else sh for sh in current["sheets"]]}
    return await _sheet_write(s, conn, id, target, if_revision or None)


@router.post("/sheets/convert")
async def sheets_convert(file: UploadFile = File(...)):
    """Read an .xlsx, .csv or .tsv into the neutral workbook model (no account involved)."""
    data = await _read_upload(file)
    fmt = format_of_name(file.filename or "")
    if fmt == "binary":
        raise NotSupported("Choose an .xlsx, .csv or .tsv file.")
    try:
        return {"workbook": wbk.parse(data, fmt)}
    except Exception:
        raise BadRequest("The file could not be read as a spreadsheet.")


# -- links ------------------------------------------------------------------------------------
@router.get("/links")
async def links(s: Services = Depends(svc)):
    return {"links": s.sync.links()}


@router.post("/links")
async def create_link(spec: str = Form(...), content: Optional[UploadFile] = File(None), s: Services = Depends(svc)):
    """`spec` is JSON: {account, local: {kind: "file", path} | {kind: "app", name}, initial: "pull" | "push" | "adopt",
    remote_id?, parent?, name?, as_gsheet?, sheet?, revision?, overwrite_local?, format?}."""
    try:
        v = json.loads(spec)
        assert isinstance(v, dict) and isinstance(v.get("local"), dict)
    except Exception:
        raise BadRequest("The link request is not valid.")
    return await s.sync.create(
        account_id=str(v.get("account") or ""), local=v["local"], initial=str(v.get("initial") or ""),
        remote_id=v.get("remote_id") or None, parent_id=v.get("parent") or None, name=v.get("name") or None,
        as_gsheet=bool(v.get("as_gsheet")), sheet=v.get("sheet") or None, content=await _read_upload(content),
        revision=v.get("revision") or None, overwrite_local=bool(v.get("overwrite_local")), fmt=v.get("format") or None)


@router.get("/links/{link_id}")
async def get_link(link_id: str, s: Services = Depends(svc)):
    return s.sync.get(link_id)


class LinkSettings(BaseModel):
    paused: Optional[bool] = None
    interval: Optional[int] = None
    on_save: Optional[bool] = None


@router.patch("/links/{link_id}")
async def patch_link(link_id: str, body: LinkSettings, s: Services = Depends(svc)):
    return s.sync.update_settings(link_id, paused=body.paused, interval=body.interval, on_save=body.on_save)


@router.delete("/links/{link_id}")
async def delete_link(link_id: str, s: Services = Depends(svc)):
    s.sync.delete(link_id)
    return {"ok": True}


@router.post("/links/{link_id}/status")
async def link_status(link_id: str, deep: bool = Form(False), content: Optional[UploadFile] = File(None), s: Services = Depends(svc)):
    return await s.sync.status(link_id, await _read_upload(content), deep)


@router.post("/links/{link_id}/sync")
async def link_sync(link_id: str, direction: str = Form("both"), content: Optional[UploadFile] = File(None), s: Services = Depends(svc)):
    return await s.sync.sync(link_id, await _read_upload(content), direction)


@router.post("/links/{link_id}/resolve")
async def link_resolve(link_id: str, strategy: str = Form(...), choices: str = Form("{}"), default: Optional[str] = Form(None),
                       remote_revision: Optional[str] = Form(None), content: Optional[UploadFile] = File(None), s: Services = Depends(svc)):
    try:
        picked = json.loads(choices)
        assert isinstance(picked, dict)
    except Exception:
        raise BadRequest("The choices are not valid.")
    return await s.sync.resolve(link_id, strategy, local_bytes=await _read_upload(content), choices=picked,
                                default=default if default in ("local", "remote") else None, remote_revision=remote_revision or None)


class AckBody(BaseModel):
    pending: str


@router.post("/links/{link_id}/ack")
async def link_ack(link_id: str, body: AckBody, s: Services = Depends(svc)):
    return s.sync.ack(link_id, body.pending)
