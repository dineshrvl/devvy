"""OneDrive and SharePoint through Microsoft Graph. Excel workbooks are ordinary .xlsx files here."""
from __future__ import annotations

import base64
import re
from typing import List, Optional, Tuple
from urllib.parse import quote

import httpx

from .base import (FILE, FOLDER, Account, AuthError, BadRequest, Conflict, Connector, ConnectorError, NotFound,
                   NotSupported, Page, PermissionDenied, QuotaExceeded, RateLimited, RemoteFile)

GRAPH = "https://graph.microsoft.com/v1.0"
SELECT = "id,name,size,eTag,cTag,lastModifiedDateTime,webUrl,file,folder,package,parentReference,remoteItem"
_HOSTS = re.compile(r"^https://([a-z0-9-]+\.sharepoint\.com|[a-z0-9-]+-my\.sharepoint\.com|1drv\.ms|onedrive\.live\.com|[a-z0-9.-]*onedrive\.com)/", re.I)


def to_remote(item: dict) -> RemoteFile:
    src = item.get("remoteItem") or item
    ref = src.get("parentReference") or item.get("parentReference") or {}
    drive = ref.get("driveId")
    rid = f"{drive}:{src['id']}" if drive else src["id"]
    is_folder = "folder" in src
    return RemoteFile(
        id=rid, name=item.get("name") or src.get("name", ""), kind=FOLDER if is_folder else FILE,
        mime=(src.get("file") or {}).get("mimeType"), size=src.get("size"),
        modified=src.get("lastModifiedDateTime") or item.get("lastModifiedDateTime"),
        revision=None if is_folder else src.get("eTag"), web_url=src.get("webUrl") or item.get("webUrl"),
        parent_id=f"{drive}:{ref['id']}" if drive and ref.get("id") else ref.get("id"), path=ref.get("path"))


class MicrosoftConnector(Connector):
    provider = "microsoft"
    simple_limit = 4 * 1024 * 1024
    chunk_size = 10 * 1024 * 1024      # must be a multiple of 320 KiB
    max_resumes = 5

    @property
    def sharepoint(self) -> bool:
        return bool(getattr(self.config, "sharepoint", False))

    # -- plumbing -----------------------------------------------------------------------
    @staticmethod
    def _error(resp: httpx.Response) -> ConnectorError:
        code, message = "", ""
        try:
            err = resp.json().get("error") or {}
            code, message = str(err.get("code") or ""), str(err.get("message") or "")
        except Exception:
            pass
        s = resp.status_code
        if s == 401:
            return AuthError("Microsoft no longer accepts this connection. Connect the account again.")
        if s == 403:
            return PermissionDenied("Microsoft did not allow this. You may not have permission for this file, or your organisation blocks it.", detail=message)
        if s == 404:
            return NotFound("Microsoft could not find this file. It may have been moved or deleted.", detail=message)
        if s == 409:
            return Conflict("Something with this name already exists there." if code == "nameAlreadyExists"
                            else "The file changed in OneDrive since it was last read.", detail=message)
        if s == 412:
            return Conflict("The file changed in OneDrive since it was last read.", detail=message)
        if s == 423:
            return ConnectorError("The file is locked, usually because it is open in Excel or another app. Close it there and try again.", detail=message)
        if s == 429:
            return RateLimited("Microsoft is limiting requests from this account. Wait a minute and try again.")
        if s == 507:
            return QuotaExceeded("The OneDrive storage is full.")
        if s == 400:
            return BadRequest(f"Microsoft rejected the request: {message or code or 'bad request'}")
        return ConnectorError(f"Microsoft returned an error ({s}).", detail=message)

    async def _call(self, method: str, url: str, *, ok=(200, 201, 202, 204), **kw) -> httpx.Response:
        resp = await self.session.request(method, url, **kw)
        if resp.status_code not in ok:
            raise self._error(resp)
        return resp

    @staticmethod
    def _item(file_id: Optional[str]) -> str:
        """The Graph path of an item id as this connector hands them out."""
        if not file_id or file_id == "root":
            return f"{GRAPH}/me/drive/root"
        if file_id.startswith("drive:"):
            return f"{GRAPH}/drives/{quote(file_id[6:], safe='!')}/root"
        if file_id.startswith("share:"):
            return f"{GRAPH}/shares/{quote(file_id[6:], safe='!')}/driveItem"
        if ":" in file_id:
            drive, item = file_id.split(":", 1)
            return f"{GRAPH}/drives/{quote(drive, safe='!')}/items/{quote(item, safe='!')}"
        return f"{GRAPH}/me/drive/items/{quote(file_id, safe='!')}"

    async def _page(self, url: str, params: Optional[dict], convert=to_remote) -> Page:
        data = (await self._call("GET", url, params=params)).json()
        return Page([convert(i) for i in data.get("value", [])], data.get("@odata.nextLink"))

    @staticmethod
    def _check_next(page_token: str) -> str:
        if not page_token.startswith(GRAPH + "/"):
            raise BadRequest("That page link is not from Microsoft Graph.")
        return page_token

    # -- interface ----------------------------------------------------------------------
    async def account(self) -> Account:
        u = (await self._call("GET", f"{GRAPH}/me", params={"$select": "id,displayName,mail,userPrincipalName"})).json()
        return Account(id=str(u.get("id") or ""), name=u.get("displayName") or "", email=u.get("mail") or u.get("userPrincipalName") or "")

    async def list(self, folder_id: Optional[str] = None, page_token: Optional[str] = None, page_size: int = 200) -> Page:
        if page_token:
            convert = self._site if folder_id == "sites" else self._drive if (folder_id or "").startswith("site:") else to_remote
            return await self._page(self._check_next(page_token), None, convert)
        params = {"$select": SELECT, "$top": max(1, min(page_size, 999))}
        if folder_id == "shared":
            return await self._page(f"{GRAPH}/me/drive/sharedWithMe", None)
        if folder_id == "sites" or (folder_id or "").startswith("site:"):
            if not self.sharepoint:
                raise PermissionDenied("SharePoint sites are off. Turn on the SharePoint option for Microsoft in Connections and connect again.")
            if folder_id == "sites":
                return await self._page(f"{GRAPH}/sites", {"search": "*", "$select": "id,displayName,name,webUrl"}, self._site)
            return await self._page(f"{GRAPH}/sites/{quote(folder_id[5:], safe=',')}/drives", {"$select": "id,name,webUrl"}, self._drive)
        return await self._page(f"{self._item(folder_id)}/children", params)

    @staticmethod
    def _site(s: dict) -> RemoteFile:
        return RemoteFile(id=f"site:{s['id']}", name=s.get("displayName") or s.get("name") or "Site", kind=FOLDER, web_url=s.get("webUrl"))

    @staticmethod
    def _drive(d: dict) -> RemoteFile:
        return RemoteFile(id=f"drive:{d['id']}", name=d.get("name") or "Documents", kind=FOLDER, web_url=d.get("webUrl"))

    async def search(self, query: str, page_token: Optional[str] = None, page_size: int = 100) -> Page:
        if page_token:
            return await self._page(self._check_next(page_token), None)
        q = quote(query.strip().replace("'", "''"), safe="")
        return await self._page(f"{GRAPH}/me/drive/root/search(q='{q}')", {"$select": SELECT, "$top": max(1, min(page_size, 200))})

    async def recent(self, page_size: int = 30) -> Page:
        try:
            page = await self._page(f"{GRAPH}/me/drive/recent", {"$top": page_size})
            return Page([i for i in page.items if i.kind == FILE], None)
        except ConnectorError:
            return Page([])       # Microsoft is retiring this endpoint; recent files are a convenience only

    async def get(self, file_id: str) -> RemoteFile:
        return to_remote((await self._call("GET", self._item(file_id), params={"$select": SELECT})).json())

    async def download(self, file_id: str, export: Optional[str] = None) -> Tuple[bytes, RemoteFile]:
        meta = await self.get(file_id)
        if meta.kind == FOLDER:
            raise BadRequest("A folder cannot be downloaded as a file.")
        url = f"{self._item(meta.id)}/content"
        params = None
        if export:
            if export.lower() != "pdf":
                raise NotSupported("OneDrive can convert files to PDF only.")
            params = {"format": "pdf"}
        resp = await self._call("GET", url, params=params, ok=(200, 302))
        if resp.status_code == 302:
            # A short-lived, pre-authorised download address: fetched without the access token.
            resp = await self.session.request("GET", resp.headers["Location"], auth=False)
            if resp.status_code != 200:
                raise ConnectorError("The download from OneDrive failed. Try again.")
        return resp.content, meta

    async def _chunked(self, session_url: str, data: bytes) -> RemoteFile:
        total, offset, resumes = len(data), 0, 0
        while True:
            end = min(offset + self.chunk_size, total)
            try:
                resp = await self.session.request("PUT", session_url, auth=False, content=data[offset:end], idempotent=False,
                                                  headers={"Content-Range": f"bytes {offset}-{end - 1}/{total}"})
                status = resp.status_code
            except ConnectorError:
                resp, status = None, 503
            if status in (200, 201):
                return to_remote(resp.json())
            if status == 202:
                offset = self._expected(resp.json(), end)
                continue
            if status in (416, 500, 502, 503, 504) and resumes < self.max_resumes:
                resumes += 1
                await self.session._sleep(self.session._delay(resumes, None))
                probe = await self.session.request("GET", session_url, auth=False)
                if probe.status_code == 200:
                    offset = self._expected(probe.json(), offset)
                    continue
                raise self._error(probe)
            if resp is not None and status in (409, 412):
                raise self._error(resp)
            if status == 404:
                raise ConnectorError("The upload session expired. Try the upload again.")
            raise self._error(resp) if resp is not None else ConnectorError("The upload was interrupted. Try again.")

    @staticmethod
    def _expected(body: dict, fallback: int) -> int:
        ranges: List[str] = body.get("nextExpectedRanges") or []
        try:
            return int(ranges[0].split("-")[0])
        except Exception:
            return fallback

    async def upload(self, parent_id: Optional[str], name: str, data: bytes, mime: Optional[str] = None) -> RemoteFile:
        if re.search(r'[\\/:*?"<>|]', name):
            raise BadRequest('OneDrive file names cannot contain \\ / : * ? " < > or |.')
        target = f"{self._item(parent_id)}:/{quote(name, safe='')}:"
        if len(data) <= self.simple_limit:
            resp = await self._call("PUT", f"{target}/content", params={"@microsoft.graph.conflictBehavior": "rename"},
                                    content=data, headers={"Content-Type": mime or "application/octet-stream"}, idempotent=False)
            return to_remote(resp.json())
        start = await self._call("POST", f"{target}/createUploadSession", idempotent=False,
                                 json={"item": {"@microsoft.graph.conflictBehavior": "rename"}})
        return await self._chunked(start.json()["uploadUrl"], data)

    async def update(self, file_id: str, data: bytes, if_revision: Optional[str] = None, mime: Optional[str] = None) -> RemoteFile:
        headers = {"If-Match": if_revision} if if_revision else {}
        try:
            if len(data) <= self.simple_limit:
                resp = await self._call("PUT", f"{self._item(file_id)}/content", content=data, idempotent=bool(if_revision),
                                        headers={**headers, "Content-Type": mime or "application/octet-stream"})
                return to_remote(resp.json())
            start = await self._call("POST", f"{self._item(file_id)}/createUploadSession", headers=headers, idempotent=False,
                                     json={"item": {"@microsoft.graph.conflictBehavior": "replace"}})
            return await self._chunked(start.json()["uploadUrl"], data)
        except Conflict as e:
            try:
                e.current = await self.get(file_id)
            except ConnectorError:
                pass
            raise

    async def create_folder(self, parent_id: Optional[str], name: str) -> RemoteFile:
        resp = await self._call("POST", f"{self._item(parent_id)}/children", idempotent=False,
                                json={"name": name, "folder": {}, "@microsoft.graph.conflictBehavior": "fail"})
        return to_remote(resp.json())

    async def rename(self, file_id: str, name: str) -> RemoteFile:
        return to_remote((await self._call("PATCH", self._item(file_id), json={"name": name}, idempotent=True)).json())

    async def delete(self, file_id: str) -> None:
        await self._call("DELETE", self._item(file_id))      # to the recycle bin

    async def share_link(self, file_id: str, public: bool = False) -> str:
        if public:
            resp = await self._call("POST", f"{self._item(file_id)}/createLink", json={"type": "view", "scope": "anonymous"}, idempotent=True)
            return resp.json()["link"]["webUrl"]
        meta = await self.get(file_id)
        if not meta.web_url:
            raise NotSupported("Microsoft gave no web link for this file.")
        return meta.web_url

    async def revoke(self, refresh_token: str) -> bool:
        return False      # Microsoft offers no endpoint to revoke one app's refresh token

    @classmethod
    def parse_link(cls, url: str) -> Optional[str]:
        url = url.strip()
        if not _HOSTS.match(url):
            return None
        return "share:u!" + base64.urlsafe_b64encode(url.encode()).decode().rstrip("=")
