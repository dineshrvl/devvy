"""Dropbox (API v2)."""
from __future__ import annotations

import json
import posixpath
import re
from typing import Optional, Tuple
from urllib.parse import parse_qs, quote, unquote, urlparse

import httpx

from .base import (FILE, FOLDER, Account, AuthError, BadRequest, Conflict, Connector, ConnectorError, NotFound,
                   NotSupported, Page, PermissionDenied, QuotaExceeded, RateLimited, RemoteFile)

RPC = "https://api.dropboxapi.com/2"
CONTENT = "https://content.dropboxapi.com/2"


def web_url(path: str, is_folder: bool) -> str:
    if is_folder:
        return "https://www.dropbox.com/home" + quote(path)
    parent, name = posixpath.split(path)
    return "https://www.dropbox.com/home" + quote(parent if parent != "/" else "") + "?preview=" + quote(name)


def to_remote(e: dict) -> RemoteFile:
    is_folder = e.get(".tag") == "folder"
    path = e.get("path_display") or e.get("path_lower") or ""
    parent = posixpath.dirname(path) if path else None
    return RemoteFile(
        id=e.get("id") or path, name=e.get("name", ""), kind=FOLDER if is_folder else FILE, size=e.get("size"),
        modified=e.get("server_modified"), revision=e.get("rev"), web_url=web_url(path, is_folder) if path else None,
        parent_id=("" if parent == "/" else parent), path=path or None)


def _find(obj, key):
    """Look for `key` anywhere in a nested error body."""
    if isinstance(obj, dict):
        if key in obj:
            return obj[key]
        for v in obj.values():
            found = _find(v, key)
            if found is not None:
                return found
    return None


def api_arg(arg: dict) -> str:
    """JSON that is safe in an HTTP header, as Dropbox requires."""
    return json.dumps(arg).replace("\x7f", "\\u007f")


class DropboxConnector(Connector):
    provider = "dropbox"
    session_threshold = 32 * 1024 * 1024       # one request takes up to 150 MB; larger goes in parts
    chunk_size = 8 * 1024 * 1024

    # -- plumbing -----------------------------------------------------------------------
    @staticmethod
    def _error(resp: httpx.Response) -> ConnectorError:
        summary, body = "", {}
        try:
            body = resp.json()
            summary = str(body.get("error_summary") or "")
        except Exception:
            summary = resp.text[:200] if resp.status_code == 400 else ""
        s = resp.status_code
        if s == 401 and "missing_scope" in summary:
            scope = ((body.get("error") or {}).get("required_scope")) or "another permission"
            return PermissionDenied(f"The Dropbox app is missing the permission '{scope}'. Enable it in the Dropbox App Console "
                                    f"(or choose wider access in Connections) and connect again.")
        if s == 401:
            return AuthError("Dropbox no longer accepts this connection. Connect the account again.")
        if s == 429:
            return RateLimited("Dropbox is limiting requests from this account. Wait a minute and try again.")
        if s == 409:
            if "not_found" in summary:
                return NotFound("Dropbox could not find this file. It may have been moved or deleted.", detail=summary)
            if "conflict" in summary:
                return Conflict("The file changed in Dropbox since it was last read, or something with this name already exists.", detail=summary)
            if "insufficient_space" in summary or "insufficient_quota" in summary:
                return QuotaExceeded("The Dropbox storage is full.")
            if "no_write_permission" in summary or "access_denied" in summary or "no_permission" in summary:
                return PermissionDenied("Dropbox did not allow this. You may not have permission to change this file.", detail=summary)
            if "disallowed_name" in summary or "malformed_path" in summary:
                return BadRequest("Dropbox does not accept this file name.")
            if "incorrect_offset" in summary:
                return ConnectorError("The upload lost its place.", detail=f"incorrect_offset {_find(body, 'correct_offset')}")
            return ConnectorError("Dropbox could not do this.", detail=summary)
        if s == 400:
            return BadRequest(f"Dropbox rejected the request: {summary or 'bad request'}")
        return ConnectorError(f"Dropbox returned an error ({s}).", detail=summary)

    async def _rpc(self, endpoint: str, arg: Optional[dict], *, idempotent: bool = True) -> dict:
        kw = {"content": json.dumps(arg).encode(), "headers": {"Content-Type": "application/json"}} if arg is not None else {}
        resp = await self.session.request("POST", f"{RPC}/{endpoint}", idempotent=idempotent, **kw)
        if resp.status_code != 200:
            raise self._error(resp)
        return resp.json() if resp.content and resp.content != b"null" else {}

    async def _content(self, endpoint: str, arg: dict, data: bytes = b"", *, idempotent: bool = False) -> httpx.Response:
        resp = await self.session.request("POST", f"{CONTENT}/{endpoint}", content=data, idempotent=idempotent,
                                          headers={"Dropbox-API-Arg": api_arg(arg), "Content-Type": "application/octet-stream"})
        if resp.status_code != 200:
            raise self._error(resp)
        return resp

    async def _path_of(self, ref: Optional[str]) -> str:
        """A folder path for an id or path as this connector hands them out. '' is the root."""
        if not ref or ref == "/":
            return ""
        if ref.startswith("id:"):
            return (await self.get(ref)).path or ""
        return ref

    # -- interface ----------------------------------------------------------------------
    async def account(self) -> Account:
        a = await self._rpc("users/get_current_account", None)
        return Account(id=str(a.get("account_id") or ""), name=(a.get("name") or {}).get("display_name") or "", email=a.get("email") or "")

    async def list(self, folder_id: Optional[str] = None, page_token: Optional[str] = None, page_size: int = 200) -> Page:
        if page_token:
            data = await self._rpc("files/list_folder/continue", {"cursor": page_token})
        else:
            data = await self._rpc("files/list_folder", {"path": "" if folder_id in (None, "", "/") else folder_id,
                                                         "limit": max(1, min(page_size, 2000)), "include_deleted": False})
        items = [to_remote(e) for e in data.get("entries", []) if e.get(".tag") in ("file", "folder")]
        items.sort(key=lambda i: (i.kind != FOLDER, i.name.lower()))
        return Page(items, data.get("cursor") if data.get("has_more") else None)

    async def search(self, query: str, page_token: Optional[str] = None, page_size: int = 100) -> Page:
        if page_token:
            data = await self._rpc("files/search/continue_v2", {"cursor": page_token})
        else:
            data = await self._rpc("files/search_v2", {"query": query.strip(), "options": {"max_results": max(1, min(page_size, 1000)),
                                                                                           "file_status": "active"}})
        entries = [((m.get("metadata") or {}).get("metadata") or {}) for m in data.get("matches", [])]
        return Page([to_remote(e) for e in entries if e.get(".tag") in ("file", "folder")],
                    data.get("cursor") if data.get("has_more") else None)

    async def get(self, file_id: str) -> RemoteFile:
        if file_id.startswith("link:"):
            data = await self._rpc("sharing/get_shared_link_metadata", {"url": file_id[5:]})
            if not data.get("id") or not data.get("path_lower"):
                raise NotSupported("This shared link points to a file outside your Dropbox. Add it to your Dropbox first, then open it from there.")
            return await self.get(data["id"])
        return to_remote(await self._rpc("files/get_metadata", {"path": file_id}))

    async def download(self, file_id: str, export: Optional[str] = None) -> Tuple[bytes, RemoteFile]:
        if export:
            raise NotSupported("Dropbox does not convert files on download.")
        if file_id.startswith("link:"):
            file_id = (await self.get(file_id)).id
        resp = await self._content("files/download", {"path": file_id}, idempotent=True)
        try:
            meta = to_remote({".tag": "file", **json.loads(resp.headers.get("Dropbox-API-Result", "{}"))})
        except Exception:
            meta = await self.get(file_id)
        return resp.content, meta

    async def _commit(self, commit: dict, data: bytes) -> RemoteFile:
        if len(data) <= self.session_threshold:
            return to_remote({".tag": "file", **(await self._content("files/upload", commit, data)).json()})
        first = data[:self.chunk_size]
        sid = (await self._content("files/upload_session/start", {"close": False}, first)).json()["session_id"]
        offset, total = len(first), len(data)
        while total - offset > self.chunk_size:
            chunk = data[offset:offset + self.chunk_size]
            try:
                await self._content("files/upload_session/append_v2", {"cursor": {"session_id": sid, "offset": offset}, "close": False},
                                    chunk, idempotent=True)
                offset += len(chunk)
            except ConnectorError as e:
                correct = self._correct_offset(e)
                if correct is None:
                    raise
                offset = correct          # a repeated part had already arrived
        resp = await self._content("files/upload_session/finish", {"cursor": {"session_id": sid, "offset": offset}, "commit": commit},
                                   data[offset:])
        return to_remote({".tag": "file", **resp.json()})

    @staticmethod
    def _correct_offset(e: ConnectorError) -> Optional[int]:
        m = re.match(r"incorrect_offset (\d+)$", e.detail or "")
        return int(m.group(1)) if m else None

    async def upload(self, parent_id: Optional[str], name: str, data: bytes, mime: Optional[str] = None) -> RemoteFile:
        if "/" in name or "\\" in name:
            raise BadRequest("Dropbox file names cannot contain / or \\.")
        parent = await self._path_of(parent_id)
        return await self._commit({"path": f"{parent}/{name}", "mode": "add", "autorename": True, "mute": False}, data)

    async def update(self, file_id: str, data: bytes, if_revision: Optional[str] = None, mime: Optional[str] = None) -> RemoteFile:
        mode = {".tag": "update", "update": if_revision} if if_revision else "overwrite"
        try:
            return await self._commit({"path": file_id, "mode": mode, "autorename": False, "mute": False, "strict_conflict": bool(if_revision)}, data)
        except Conflict as e:
            try:
                e.current = await self.get(file_id)
            except ConnectorError:
                pass
            e.message = "The file changed in Dropbox since it was last read."
            raise

    async def create_folder(self, parent_id: Optional[str], name: str) -> RemoteFile:
        if "/" in name or "\\" in name:
            raise BadRequest("Dropbox folder names cannot contain / or \\.")
        parent = await self._path_of(parent_id)
        data = await self._rpc("files/create_folder_v2", {"path": f"{parent}/{name}", "autorename": False}, idempotent=False)
        return to_remote({".tag": "folder", **data.get("metadata", {})})

    async def rename(self, file_id: str, name: str) -> RemoteFile:
        if "/" in name or "\\" in name:
            raise BadRequest("Dropbox file names cannot contain / or \\.")
        current = await self.get(file_id)
        parent = posixpath.dirname(current.path or "/")
        data = await self._rpc("files/move_v2", {"from_path": current.path, "to_path": f"{'' if parent == '/' else parent}/{name}",
                                                 "autorename": False}, idempotent=False)
        return to_remote(data.get("metadata", {}))

    async def delete(self, file_id: str) -> None:
        await self._rpc("files/delete_v2", {"path": file_id}, idempotent=False)    # restorable from Deleted files

    async def share_link(self, file_id: str, public: bool = False) -> str:
        if not public:
            meta = await self.get(file_id)
            if not meta.web_url:
                raise NotSupported("Dropbox gave no web link for this file.")
            return meta.web_url
        try:
            return (await self._rpc("sharing/create_shared_link_with_settings", {"path": file_id}, idempotent=False))["url"]
        except ConnectorError as e:
            if "shared_link_already_exists" not in (e.detail or ""):
                raise
        links = (await self._rpc("sharing/list_shared_links", {"path": file_id, "direct_only": True})).get("links") or []
        if not links:
            raise ConnectorError("Dropbox says a shared link exists but did not return it.")
        return links[0]["url"]

    async def revoke(self, refresh_token: str) -> bool:
        await self._rpc("auth/token/revoke", None)       # ends this app's access token and its refresh token
        return True

    @classmethod
    def parse_link(cls, url: str) -> Optional[str]:
        url = url.strip()
        if url.startswith("id:"):
            return url
        u = urlparse(url)
        if u.scheme != "https" or u.hostname not in ("www.dropbox.com", "dropbox.com"):
            return None
        if u.path.startswith("/home"):
            folder = unquote(u.path[5:]).rstrip("/")
            preview = parse_qs(u.query).get("preview", [None])[0]
            return f"{folder}/{preview}" if preview else (folder or None)
        if re.match(r"^/(s|scl|sh)/", u.path):
            return "link:" + url
        return None
