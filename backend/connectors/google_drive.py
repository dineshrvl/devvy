"""Google Drive (API v3). Works with the per-file `drive.file` scope: the app reaches only files the
user picked with it or that it created. With the wider scopes the same code browses the whole Drive."""
from __future__ import annotations

import json
import re
import uuid
from typing import Optional, Tuple

import httpx

from .base import (FILE, FOLDER, Account, AuthError, BadRequest, Conflict, Connector, ConnectorError, NotFound,
                   NotSupported, Page, PermissionDenied, QuotaExceeded, RateLimited, RemoteFile, mime_for)

API = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3"
REVOKE = "https://oauth2.googleapis.com/revoke"
FOLDER_MIME = "application/vnd.google-apps.folder"
NATIVE = {
    "application/vnd.google-apps.spreadsheet": "gsheet",
    "application/vnd.google-apps.document": "gdoc",
    "application/vnd.google-apps.presentation": "gslides",
}
EXPORTS = {
    "gsheet": ["xlsx", "csv", "pdf", "ods", "tsv"],
    "gdoc": ["docx", "pdf", "odt", "rtf", "txt", "epub", "md"],
    "gslides": ["pptx", "pdf", "odp", "txt"],
}
FIELDS = "id,name,mimeType,size,modifiedTime,version,headRevisionId,webViewLink,parents,trashed,capabilities(canEdit)"
RATE_REASONS = {"rateLimitExceeded", "userRateLimitExceeded", "sharingRateLimitExceeded"}
DRIVE_FILE_HINT = (" With the per-file permission this app uses, it can open only files you picked with 'Pick from Google Drive' "
                   "or that it created.")
_LINK = re.compile(r"(?:/(?:spreadsheets|document|presentation|file|forms)/(?:u/\d+/)?d/|/folders/|[?&]id=)([A-Za-z0-9_-]{15,})")
_BARE = re.compile(r"^[A-Za-z0-9_-]{20,}$")


def to_remote(f: dict) -> RemoteFile:
    mime = f.get("mimeType")
    native = NATIVE.get(mime)
    is_folder = mime == FOLDER_MIME
    revision = f.get("headRevisionId") or (f"v{f['version']}" if f.get("version") is not None else None)
    return RemoteFile(
        id=f["id"], name=f.get("name", ""), kind=FOLDER if is_folder else FILE, mime=mime,
        size=int(f["size"]) if f.get("size") is not None else None, modified=f.get("modifiedTime"),
        revision=None if is_folder else revision, web_url=f.get("webViewLink"),
        parent_id=(f.get("parents") or [None])[0], native=native,
        can_edit=bool((f.get("capabilities") or {}).get("canEdit", True)),
        export_formats=EXPORTS.get(native, []) if native else [])


class GoogleDriveConnector(Connector):
    provider = "google"
    atomic_precondition = False       # Drive v3 has no If-Match; the revision is checked just before writing
    resumable_threshold = 5 * 1024 * 1024
    chunk_size = 8 * 1024 * 1024      # must be a multiple of 256 KiB
    max_resumes = 5

    @property
    def minimal(self) -> bool:
        return getattr(self.config, "scope_mode", "minimal") != "full"

    # -- plumbing -----------------------------------------------------------------------
    @staticmethod
    def _error(resp: httpx.Response) -> ConnectorError:
        reason, message = "", ""
        try:
            err = resp.json().get("error") or {}
            if isinstance(err, dict):
                message = str(err.get("message") or "")
                reason = str(((err.get("errors") or [{}])[0]).get("reason") or err.get("status") or "")
        except Exception:
            pass
        s = resp.status_code
        if s == 401:
            return AuthError("Google no longer accepts this connection. Connect the account again.")
        if s == 403 and reason in RATE_REASONS or s == 429:
            return RateLimited("Google is limiting requests from this account. Wait a minute and try again.")
        if s == 403 and reason in ("storageQuotaExceeded", "teamDriveFileLimitExceeded"):
            return QuotaExceeded("The Google Drive storage is full.")
        if s == 403 and reason == "exportSizeLimitExceeded":
            return NotSupported("This file is larger than Google's 10 MB limit for converted downloads.")
        if s == 403:
            return PermissionDenied("Google did not allow this." + DRIVE_FILE_HINT, detail=message)
        if s == 404:
            return NotFound("Google could not find this file, or this app has no access to it." + DRIVE_FILE_HINT, detail=message)
        if s == 412:
            return Conflict("The file changed in Google Drive since it was last read.")
        if s == 400:
            return BadRequest(f"Google rejected the request: {message or 'bad request'}")
        return ConnectorError(f"Google Drive returned an error ({s}).", detail=message)

    async def _call(self, method: str, url: str, *, ok=(200, 201, 204), idempotent: Optional[bool] = None, **kw) -> httpx.Response:
        """Google reports rate limits as 403 with a reason; those are retried like a 429."""
        for attempt in range(5):
            resp = await self.session.request(method, url, idempotent=idempotent, **kw)
            if resp.status_code in ok:
                return resp
            err = self._error(resp)
            if isinstance(err, RateLimited) and resp.status_code == 403 and attempt < 4:
                await self.session._sleep(self.session._delay(attempt, None))
                continue
            raise err
        raise RateLimited("Google is limiting requests from this account. Wait a minute and try again.")

    @staticmethod
    def _esc(text: str) -> str:
        return text.replace("\\", "\\\\").replace("'", "\\'")

    async def _list(self, q: str, page_token: Optional[str], page_size: int, order: str = "folder,name_natural") -> Page:
        params = {"q": q, "fields": f"nextPageToken,files({FIELDS})", "pageSize": max(1, min(page_size, 1000)),
                  "orderBy": order, "supportsAllDrives": "true", "includeItemsFromAllDrives": "true"}
        if page_token:
            params["pageToken"] = page_token
        data = (await self._call("GET", f"{API}/files", params=params)).json()
        return Page([to_remote(f) for f in data.get("files", [])], data.get("nextPageToken"))

    # -- interface ----------------------------------------------------------------------
    async def account(self) -> Account:
        data = (await self._call("GET", f"{API}/about", params={"fields": "user(displayName,emailAddress,permissionId)"})).json()
        u = data.get("user") or {}
        return Account(id=str(u.get("permissionId") or u.get("emailAddress") or ""), name=u.get("displayName") or "",
                       email=u.get("emailAddress") or "")

    async def list(self, folder_id: Optional[str] = None, page_token: Optional[str] = None, page_size: int = 200) -> Page:
        if folder_id == "shared":
            return await self._list("sharedWithMe and trashed=false", page_token, page_size)
        if not folder_id and self.minimal:
            # Per-file access has no folder tree to walk: show everything the app may open.
            return await self._list("trashed=false", page_token, page_size, "folder,modifiedTime desc")
        return await self._list(f"'{self._esc(folder_id or 'root')}' in parents and trashed=false", page_token, page_size)

    async def search(self, query: str, page_token: Optional[str] = None, page_size: int = 100) -> Page:
        return await self._list(f"name contains '{self._esc(query.strip())}' and trashed=false", page_token, page_size, "modifiedTime desc")

    async def recent(self, page_size: int = 30) -> Page:
        return await self._list(f"trashed=false and mimeType!='{FOLDER_MIME}'", None, page_size, "modifiedTime desc")

    async def get(self, file_id: str) -> RemoteFile:
        return to_remote((await self._call("GET", f"{API}/files/{file_id}",
                                           params={"fields": FIELDS, "supportsAllDrives": "true"})).json())

    async def download(self, file_id: str, export: Optional[str] = None) -> Tuple[bytes, RemoteFile]:
        meta = await self.get(file_id)
        if meta.kind == FOLDER:
            raise BadRequest("A folder cannot be downloaded as a file.")
        if meta.native:
            ext = (export or meta.export_formats[0]).lower()
            if ext not in meta.export_formats:
                raise NotSupported(f"Google cannot convert this file to .{ext}. Available: {', '.join(meta.export_formats)}.")
            mime = "text/markdown" if ext == "md" else mime_for("x." + ext)
            resp = await self._call("GET", f"{API}/files/{file_id}/export", params={"mimeType": mime})
            return resp.content, meta
        if meta.mime and meta.mime.startswith("application/vnd.google-apps."):
            raise NotSupported("This kind of Google file (form, drawing, site or shortcut) cannot be downloaded.")
        resp = await self._call("GET", f"{API}/files/{file_id}", params={"alt": "media", "supportsAllDrives": "true"})
        return resp.content, meta

    async def _send(self, method: str, url: str, metadata: dict, data: bytes, mime: str) -> RemoteFile:
        params = {"fields": FIELDS, "supportsAllDrives": "true"}
        if len(data) <= self.resumable_threshold:
            boundary = "devvy" + uuid.uuid4().hex
            body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{json.dumps(metadata)}\r\n"
                    f"--{boundary}\r\nContent-Type: {mime}\r\n\r\n").encode() + data + f"\r\n--{boundary}--".encode()
            resp = await self._call(method, url, params={**params, "uploadType": "multipart"}, content=body, idempotent=False,
                                    headers={"Content-Type": f"multipart/related; boundary={boundary}"})
            return to_remote(resp.json())
        total = len(data)
        start = await self._call(method, url, params={**params, "uploadType": "resumable"}, json=metadata, idempotent=False,
                                 headers={"X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(total)})
        session_uri = start.headers.get("Location")
        if not session_uri:
            raise ConnectorError("Google did not start the upload.")
        if not session_uri.lower().startswith("https://"):
            raise ConnectorError("Google answered with an upload address that is not https.")
        # The session URI is pre-authorised: it carries its own upload id, so the access token is not sent.
        offset, resumes, stalls = 0, 0, 0

        def advance(resp: httpx.Response) -> int:
            """The next offset from a 308. No Range means nothing has arrived yet. Fails when the
            upload stops moving forward, so a server answering 308 forever cannot keep us here."""
            nonlocal stalls
            nxt = self._next_offset(resp)
            if nxt > total:
                raise ConnectorError("Google reported more data than was sent. Try the upload again.")
            stalls = stalls + 1 if nxt <= offset else 0
            if stalls > self.max_resumes:
                raise ConnectorError("Google stopped accepting the upload. Try again.")
            return nxt

        while True:
            end = min(offset + self.chunk_size, total)
            try:
                resp = await self.session.request("PUT", session_uri, auth=False, content=data[offset:end], idempotent=False,
                                                  headers={"Content-Range": f"bytes {offset}-{end - 1}/{total}"})
                status = resp.status_code
            except ConnectorError:
                resp, status = None, 503
            if status in (200, 201):
                return to_remote(resp.json())
            if status == 308:
                offset = advance(resp)
                continue
            if status in (500, 502, 503, 504) and resumes < self.max_resumes:
                # Ask how much arrived, then carry on from there.
                resumes += 1
                await self.session._sleep(self.session._delay(resumes, None))
                probe = await self.session.request("PUT", session_uri, auth=False, headers={"Content-Range": f"bytes */{total}"},
                                                   idempotent=True)
                if probe.status_code in (200, 201):
                    return to_remote(probe.json())
                if probe.status_code == 308:
                    offset = self._next_offset(probe)
                    if offset > total:
                        raise ConnectorError("Google reported more data than was sent. Try the upload again.")
                    continue
                raise self._error(probe)
            if status == 404:
                raise ConnectorError("The upload session expired. Try the upload again.")
            raise self._error(resp) if resp is not None else ConnectorError("The upload was interrupted. Try again.")

    @staticmethod
    def _next_offset(resp: httpx.Response) -> int:
        """Where to continue after a 308: the end of the Range Google holds, or 0 when it sent none
        (nothing has been stored yet, as Google documents)."""
        m = re.match(r"bytes=0-(\d+)$", resp.headers.get("Range", "").strip())
        return int(m.group(1)) + 1 if m else 0

    async def upload(self, parent_id: Optional[str], name: str, data: bytes, mime: Optional[str] = None) -> RemoteFile:
        metadata = {"name": name}
        if parent_id and parent_id != "shared":
            metadata["parents"] = [parent_id]
        return await self._send("POST", f"{UPLOAD}/files", metadata, data, mime or mime_for(name))

    async def update(self, file_id: str, data: bytes, if_revision: Optional[str] = None, mime: Optional[str] = None) -> RemoteFile:
        current = await self.get(file_id)
        if current.native:
            raise NotSupported("A Google Docs, Sheets or Slides file cannot be replaced with file bytes. "
                               "Google Sheets are updated through the Google Sheets screen.")
        if if_revision and current.revision != if_revision:
            raise Conflict("The file changed in Google Drive since it was last read.", current=current)
        return await self._send("PATCH", f"{UPLOAD}/files/{file_id}", {}, data, mime or current.mime or mime_for(current.name))

    async def create_folder(self, parent_id: Optional[str], name: str) -> RemoteFile:
        body = {"name": name, "mimeType": FOLDER_MIME}
        if parent_id:
            body["parents"] = [parent_id]
        return to_remote((await self._call("POST", f"{API}/files", params={"fields": FIELDS, "supportsAllDrives": "true"},
                                           json=body, idempotent=False)).json())

    async def _patch(self, file_id: str, body: dict, **params) -> RemoteFile:
        return to_remote((await self._call("PATCH", f"{API}/files/{file_id}", json=body, idempotent=True,
                                           params={"fields": FIELDS, "supportsAllDrives": "true", **params})).json())

    async def rename(self, file_id: str, name: str) -> RemoteFile:
        return await self._patch(file_id, {"name": name})

    async def move(self, file_id: str, parent_id: str) -> RemoteFile:
        current = await self.get(file_id)
        extra = {"removeParents": current.parent_id} if current.parent_id else {}
        return await self._patch(file_id, {}, addParents=parent_id, **extra)

    async def delete(self, file_id: str) -> None:
        await self._patch(file_id, {"trashed": True})       # to the Drive bin, restorable for 30 days

    async def share_link(self, file_id: str, public: bool = False) -> str:
        if public:
            await self._call("POST", f"{API}/files/{file_id}/permissions", params={"supportsAllDrives": "true"},
                             json={"role": "reader", "type": "anyone"}, idempotent=True)
        meta = await self.get(file_id)
        if not meta.web_url:
            raise NotSupported("Google gave no web link for this file.")
        return meta.web_url

    async def revoke(self, refresh_token: str) -> bool:
        resp = await self.session.request("POST", REVOKE, auth=False, data={"token": refresh_token}, idempotent=True)
        # 400 invalid_token means it was already revoked, which is the result we want.
        return resp.status_code in (200, 400)

    @classmethod
    def parse_link(cls, url: str) -> Optional[str]:
        url = url.strip()
        if _BARE.match(url):
            return url
        if not re.match(r"^https://(docs|drive|sheets)\.google\.com/", url):
            return None
        m = _LINK.search(url)
        return m.group(1) if m else None
