"""The sync engine: links between a local document and a remote file, and the rules for moving
changes between them without ever overwriting one side's work silently.

A link remembers the remote revision and the content of both sides at the last sync (the "base").
- Only local changed  -> push (with a precondition on the remote revision).
- Only remote changed -> pull.
- Both changed        -> spreadsheets are merged cell by cell against the base; edits to different
  cells merge on their own, and cells edited on both sides are returned for the user to choose.
  Other files are returned as a conflict: keep local, keep remote, or save local as a copy.

This is sync, not live co-editing: other people's changes arrive at the next sync.
"""
from __future__ import annotations

import asyncio
import base64
import copy
import json
import os
import shutil
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import workbook as wbk
from .base import AuthError, BadRequest, Conflict, ConnectorError, NotFound, NotSupported, mime_for
from .google_sheets import GoogleSheets, type_text_cells
from .paths import connect_dir, write_private

HISTORY_MAX = 50
BACKUPS_MAX = 10
MAX_CONFLICTS_SHOWN = 500
MIN_INTERVAL = 30


class LocalMissing(ConnectorError):
    status, code = 409, "local_missing"


def _iso(ts: Optional[float]) -> Optional[str]:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if ts else None


def format_of_name(name: str) -> str:
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    return ext if ext in wbk.TABULAR else "binary"


class SyncEngine:
    def __init__(self, oauth, directory: Optional[Path] = None, now=time.time):
        self.oauth = oauth
        self._dir = directory
        self._now = now
        self._locks: Dict[str, asyncio.Lock] = {}
        self._hash_cache: Dict[str, tuple] = {}

    # -- storage ------------------------------------------------------------------------
    def _root(self) -> Path:
        d = (self._dir or connect_dir()) / "links"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _ldir(self, link_id: str) -> Path:
        if not link_id or not all(c.isalnum() for c in link_id):
            raise NotFound("This link does not exist.")
        return self._root() / link_id

    def _load(self, link_id: str) -> dict:
        p = self._ldir(link_id) / "link.json"
        if not p.exists():
            raise NotFound("This link does not exist any more.")
        return json.loads(p.read_text(encoding="utf-8"))

    def _save(self, link: dict) -> None:
        d = self._ldir(link["id"])
        d.mkdir(parents=True, exist_ok=True)
        write_private(d / "link.json", json.dumps(link, indent=1).encode("utf-8"))

    def _lock(self, link_id: str) -> asyncio.Lock:
        return self._locks.setdefault(link_id, asyncio.Lock())

    @staticmethod
    def public(link: dict) -> dict:
        return {k: v for k, v in link.items() if not k.startswith("_")}

    def links(self) -> List[dict]:
        out = []
        for d in sorted(self._root().iterdir()):
            p = d / "link.json"
            if p.exists():
                try:
                    out.append(self.public(json.loads(p.read_text(encoding="utf-8"))))
                except Exception:
                    continue
        return sorted(out, key=lambda l: l.get("created") or 0)

    def get(self, link_id: str) -> dict:
        return self.public(self._load(link_id))

    def delete(self, link_id: str) -> None:
        """Forget the link. Neither the local document nor the remote file is touched."""
        d = self._ldir(link_id)
        if not d.exists():
            raise NotFound("This link does not exist any more.")
        shutil.rmtree(d, ignore_errors=True)
        self._hash_cache.pop(link_id, None)

    def update_settings(self, link_id: str, *, paused: Optional[bool] = None, interval: Optional[int] = None,
                        on_save: Optional[bool] = None) -> dict:
        link = self._load(link_id)
        if paused is not None:
            link["paused"] = bool(paused)
        auto = link.setdefault("auto", {"interval": 0, "on_save": False})
        if interval is not None:
            auto["interval"] = 0 if int(interval) <= 0 else max(MIN_INTERVAL, int(interval))
        if on_save is not None:
            auto["on_save"] = bool(on_save)
        self._save(link)
        return self.public(link)

    def _history(self, link: dict, action: str, detail: str = "") -> None:
        link.setdefault("history", []).insert(0, {"at": _iso(self._now()), "action": action, "detail": detail})
        del link["history"][HISTORY_MAX:]

    def _backup(self, link: dict, data: Optional[bytes], label: str = "local") -> Optional[str]:
        if data is None:
            return None
        d = self._ldir(link["id"]) / "backups"
        d.mkdir(parents=True, exist_ok=True)
        ext = Path(link["local"].get("path") or link["local"].get("name") or link["remote_name"]).suffix or ".bin"
        name = f"{datetime.fromtimestamp(self._now()).strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4]}-{label}{ext}"
        write_private(d / name, data)
        for old in sorted(d.iterdir())[:-BACKUPS_MAX]:
            old.unlink(missing_ok=True)
        return str(d / name)

    # -- the two sides ------------------------------------------------------------------
    @staticmethod
    def _tabular(link: dict) -> bool:
        return link["format"] in wbk.TABULAR

    @staticmethod
    def _text_mode(link: dict) -> bool:
        return link["mode"] == "gsheet" and link["format"] in ("csv", "tsv")

    def _local_model(self, link: dict, data: bytes) -> Optional[dict]:
        if not self._tabular(link):
            return None
        try:
            model = wbk.parse(data, link["format"])
        except Exception:
            return None
        if self._text_mode(link) and model["sheets"] and link.get("sheet"):
            model["sheets"][0]["name"] = link["sheet"]
        return model

    def _hash_local(self, link: dict, data: bytes) -> str:
        model = self._local_model(link, data)
        return wbk.model_hash(model, text_mode=self._text_mode(link)) if model is not None else wbk.bytes_hash(data)

    def _hash_remote(self, link: dict, payload: bytes, model: Optional[dict]) -> str:
        if link["mode"] == "gsheet":
            return wbk.model_hash(model, text_mode=self._text_mode(link))
        return self._hash_local(link, payload)

    def _read_local(self, link: dict, supplied: Optional[bytes]) -> bytes:
        if link["local"]["kind"] == "app":
            if supplied is None:
                raise BadRequest("Send the document's current content with this request.")
            return supplied
        p = Path(link["local"]["path"])
        if not p.is_file():
            raise LocalMissing(f"The local file {p.name} is missing. It may have been moved, renamed or deleted.")
        return p.read_bytes()

    def _local_hash_cached(self, link: dict, supplied: Optional[bytes]) -> Tuple[bytes, str]:
        data = self._read_local(link, supplied)
        if link["local"]["kind"] != "file":
            return data, self._hash_local(link, data)
        st = os.stat(link["local"]["path"])
        key = (st.st_mtime_ns, st.st_size)
        cached = self._hash_cache.get(link["id"])
        if cached and cached[0] == key:
            return data, cached[1]
        h = self._hash_local(link, data)
        self._hash_cache[link["id"]] = (key, h)
        return data, h

    def _write_local_file(self, link: dict, data: bytes) -> None:
        p = Path(link["local"]["path"])
        tmp = p.with_name(f".{p.name}.devvy-sync-{uuid.uuid4().hex[:6]}")
        try:
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_bytes(data)
            os.replace(tmp, p)
        except OSError as e:
            tmp.unlink(missing_ok=True)
            raise ConnectorError(f"Could not write {p.name}. Close it in other apps and check the folder still exists.",
                                 detail=type(e).__name__) from e
        self._hash_cache.pop(link["id"], None)

    def _project(self, link: dict, model: dict) -> dict:
        """A CSV linked to a Google spreadsheet follows one of its sheets."""
        if not self._text_mode(link):
            return model
        name = link.get("sheet")
        sheet = wbk.sheet_by_name(model, name) if name else None
        if sheet is None:
            if not model.get("sheets"):
                raise NotFound("The Google spreadsheet has no sheets.")
            if name:
                raise NotFound(f"The sheet '{name}' no longer exists in the Google spreadsheet. Unlink and link the file again.")
            sheet = model["sheets"][0]
        return {**model, "sheets": [sheet]}

    async def _remote_read(self, link: dict, conn) -> Tuple[bytes, Optional[dict], Optional[str]]:
        if link["mode"] == "gsheet":
            sheets = GoogleSheets(conn.session)
            before = (await conn.get(link["remote_id"])).revision
            model = await sheets.read(link["remote_id"])
            after = (await conn.get(link["remote_id"])).revision
            if after != before:                      # edited while reading: read once more
                model = await sheets.read(link["remote_id"])
                after = (await conn.get(link["remote_id"])).revision
            return b"", self._project(link, model), after
        data, meta = await conn.download(link["remote_id"])
        return data, self._local_model(link, data), meta.revision

    async def _write_gsheet(self, link: dict, conn, current: dict, target: dict, expect: Optional[str]) -> Tuple[Optional[str], dict]:
        """Returns (revision, model now in Google). The revision is None when the write could not be
        confirmed (someone edited at the same moment), which makes the next sync look again."""
        sheets = GoogleSheets(conn.session)
        if expect:
            head = await conn.get(link["remote_id"])
            if head.revision != expect:
                raise Conflict("The Google Sheet changed since it was last read.", current=head)
        await sheets.write(link["remote_id"], current, target)
        v1 = (await conn.get(link["remote_id"])).revision
        after = self._project(link, await sheets.read(link["remote_id"]))
        v2 = (await conn.get(link["remote_id"])).revision
        tm = self._text_mode(link)
        if v1 == v2 and wbk.model_hash(after, formats=False, text_mode=tm) == wbk.model_hash(target, formats=False, text_mode=tm):
            return v2, after
        return None, target

    # -- base ---------------------------------------------------------------------------
    def _base_local(self, link: dict) -> Optional[bytes]:
        p = self._ldir(link["id"]) / "base.local"
        return p.read_bytes() if p.exists() else None

    def _base_models(self, link: dict) -> Tuple[dict, dict]:
        """(base as the local side wrote it, base as the remote side held it)."""
        raw = self._base_local(link)
        bl = (self._local_model(link, raw) if raw is not None else None) or {"sheets": []}
        if link["mode"] == "gsheet":
            p = self._ldir(link["id"]) / "base.remote.json"
            br = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"sheets": []}
        else:
            br = bl
        return bl, br

    def _store_base(self, link: dict, prefix: str, local: bytes, remote_model: Optional[dict]) -> None:
        d = self._ldir(link["id"])
        d.mkdir(parents=True, exist_ok=True)
        write_private(d / f"{prefix}.local", local)
        if link["mode"] == "gsheet":
            write_private(d / f"{prefix}.remote.json", json.dumps(remote_model or {"sheets": []}).encode("utf-8"))

    def _commit(self, link: dict, *, local: bytes, remote_model: Optional[dict], revision: Optional[str], action: str,
                detail: str = "", prefix: str = "base") -> None:
        if prefix == "base":
            self._store_base(link, "base", local, remote_model)
        else:                                         # promote a pending result the app has now loaded
            d = self._ldir(link["id"])
            os.replace(d / "pending.local", d / "base.local")
            if (d / "pending.remote.json").exists():
                os.replace(d / "pending.remote.json", d / "base.remote.json")
        link["base_revision"] = revision
        link["base_local_hash"] = self._hash_local(link, local)
        link["base_remote_hash"] = (wbk.model_hash(remote_model or {"sheets": []}, text_mode=self._text_mode(link))
                                    if link["mode"] == "gsheet" else link["base_local_hash"])
        link["last_synced"] = _iso(self._now())
        link["last_checked"] = link["last_synced"]
        link["state"], link["last_error"] = "in_sync", None
        link.pop("_pending", None)
        self._history(link, action, detail)
        self._save(link)

    def _finish_local(self, link: dict, new_local: bytes, remote_model: Optional[dict], revision: Optional[str], action: str,
                      detail: str = "", extra: Optional[dict] = None) -> dict:
        """Put `new_local` into the local document and record the new base."""
        if link["local"]["kind"] == "file":
            self._write_local_file(link, new_local)
            self._commit(link, local=new_local, remote_model=remote_model, revision=revision, action=action, detail=detail)
            return self._result(link, action, extra=extra)
        # A document held by the app: hand the content over and wait for the app to confirm it
        # loaded it. Until then the old base stands, so a failed load can never push stale content.
        pending = uuid.uuid4().hex
        self._store_base(link, "pending", new_local, remote_model)
        link["_pending"] = {"id": pending, "revision": revision, "action": action, "detail": detail}
        self._save(link)
        return self._result(link, action, extra={**(extra or {}), "pending": pending,
                                                 "content_b64": base64.b64encode(new_local).decode()})

    def ack(self, link_id: str, pending: str) -> dict:
        link = self._load(link_id)
        p = link.get("_pending")
        if not p or p["id"] != pending:
            raise BadRequest("There is nothing waiting to be confirmed for this link.")
        d = self._ldir(link_id)
        local = (d / "pending.local").read_bytes()
        remote_model = json.loads((d / "pending.remote.json").read_text(encoding="utf-8")) if (d / "pending.remote.json").exists() else None
        self._commit(link, local=local, remote_model=remote_model, revision=p["revision"], action=p["action"], detail=p["detail"], prefix="pending")
        return self.public(link)

    def _result(self, link: dict, state: str, *, message: str = "", extra: Optional[dict] = None) -> dict:
        return {"state": state, "message": message, "link": self.public(link), **(extra or {})}

    def _note(self, link: dict, state: str, error: Optional[str] = None) -> None:
        link["state"], link["last_error"], link["last_checked"] = state, error, _iso(self._now())
        self._save(link)

    # -- create -------------------------------------------------------------------------
    async def create(self, **spec) -> dict:
        """Make a link. See `_create` for the arguments. A link that could not be set up leaves nothing behind."""
        made: Dict[str, str] = {}
        try:
            return await self._create(made, **spec)
        except Exception:
            if made.get("id"):
                shutil.rmtree(self._ldir(made["id"]), ignore_errors=True)
            raise

    async def _create(self, made: dict, *, account_id: str, local: dict, initial: str, remote_id: Optional[str] = None,
                      parent_id: Optional[str] = None, name: Optional[str] = None, as_gsheet: bool = False,
                      sheet: Optional[str] = None, content: Optional[bytes] = None, revision: Optional[str] = None,
                      overwrite_local: bool = False, fmt: Optional[str] = None) -> dict:
        acct = self.oauth.account(account_id)
        conn = self.oauth.connector(account_id)
        if local.get("kind") == "file":
            path = Path(str(local.get("path") or ""))
            if not path.is_absolute():
                raise BadRequest("Give the full path of the local file.")
            local = {"kind": "file", "path": str(path), "name": path.name}
        elif local.get("kind") == "app":
            local = {"kind": "app", "name": str(local.get("name") or name or "Untitled"), "doc": local.get("doc")}
        else:
            raise BadRequest("A link needs a local file path, or a document open in the app.")
        link: Dict[str, Any] = {
            "id": uuid.uuid4().hex, "account_id": account_id, "provider": acct["provider"], "local": local,
            "remote_id": remote_id, "remote_name": "", "remote_url": None, "mode": "file", "sheet": sheet,
            "format": fmt or format_of_name(local["name"]), "base_revision": None, "base_local_hash": None, "base_remote_hash": None,
            "last_synced": None, "last_checked": None, "last_error": None, "state": "new", "paused": False,
            "auto": {"interval": 0, "on_save": False}, "created": int(self._now()), "history": [],
        }
        made["id"] = link["id"]

        def source() -> bytes:
            if content is not None:
                return content
            if local["kind"] == "file":
                return self._read_local(link, None)
            raise BadRequest("Send the document's content to link it.")

        if initial == "push" and not remote_id:
            data = source()
            upload_name = name or local["name"]
            if as_gsheet:
                if acct["provider"] != "google":
                    raise NotSupported("Only a Google account can hold a Google Sheet.")
                if link["format"] not in wbk.TABULAR:
                    raise NotSupported("Only .xlsx, .csv and .tsv files can become a Google Sheet.")
                model = wbk.parse(data, link["format"])
                if link["format"] != "xlsx":
                    model = type_text_cells(model)
                    link["sheet"] = model["sheets"][0]["name"]
                title = upload_name.rsplit(".", 1)[0] if "." in upload_name else upload_name
                created = await GoogleSheets(conn.session).create(title, model)
                link.update(mode="gsheet", remote_id=created["id"])
                if parent_id:
                    await conn.move(created["id"], parent_id)
                _, rmodel, rev = await self._remote_read(link, conn)
                meta = await conn.get(created["id"])
                link.update(remote_name=meta.name, remote_url=meta.web_url)
                self._commit(link, local=data, remote_model=rmodel, revision=rev, action="linked", detail="Created a new Google Sheet")
            else:
                meta = await conn.upload(parent_id, upload_name, data, mime_for(upload_name))
                link.update(remote_id=meta.id, remote_name=meta.name, remote_url=meta.web_url)
                self._commit(link, local=data, remote_model=None, revision=meta.revision, action="linked", detail="Uploaded as a new file")
            return self._result(link, "linked")

        if not remote_id:
            raise BadRequest("Choose the cloud file to link to.")
        meta = await conn.get(remote_id)
        if meta.kind != "file":
            raise BadRequest("A folder cannot be linked to a document.")
        if meta.native == "gsheet":
            if link["format"] not in wbk.TABULAR:
                raise NotSupported("A Google Sheet can be linked to an .xlsx, .csv or .tsv document.")
            link["mode"] = "gsheet"
        elif meta.native:
            raise NotSupported("Google Docs and Slides can be downloaded and uploaded, but not kept in sync.")
        link.update(remote_id=meta.id, remote_name=meta.name, remote_url=meta.web_url)

        if initial == "adopt":
            # The app opened this remote file at `revision` and still holds exactly that content.
            if link["mode"] != "file" or content is None or not revision:
                raise BadRequest("Adopting needs the downloaded content and its revision, and works for ordinary files only.")
            self._commit(link, local=content, remote_model=None, revision=revision, action="linked", detail="Opened from the cloud")
            return self._result(link, "linked")
        if initial == "push":                          # replace an existing remote file with the local document
            data = source()
            self._save(link)
            if link["mode"] == "gsheet":
                _, rmodel, rev = await self._remote_read(link, conn)
                if self._text_mode(link) and not link.get("sheet"):
                    link["sheet"] = rmodel["sheets"][0]["name"]
                target = self._replacement(link, data, rmodel)
                rev2, after = await self._write_gsheet(link, conn, rmodel, target, rev)
                self._commit(link, local=data, remote_model=after, revision=rev2, action="linked", detail="Replaced the cloud version")
            else:
                new = await conn.update(meta.id, data, if_revision=meta.revision)
                self._commit(link, local=data, remote_model=None, revision=new.revision, action="linked", detail="Replaced the cloud version")
            return self._result(link, "linked")
        if initial != "pull":
            raise BadRequest("Choose whether to start from the cloud version or the local one.")
        if local["kind"] == "file" and Path(local["path"]).exists() and not overwrite_local:
            raise Conflict(f"{local['name']} already exists in that folder. Choose another name, or confirm replacing it.")
        payload, rmodel, rev = await self._remote_read(link, conn)
        if self._text_mode(link) and not link.get("sheet"):
            link["sheet"] = rmodel["sheets"][0]["name"]
        self._save(link)
        return self._finish_local(link, self._render_remote(link, payload, rmodel), rmodel, rev, "linked", "Downloaded the cloud version")

    def _render_remote(self, link: dict, payload: bytes, rmodel: Optional[dict]) -> bytes:
        if link["mode"] == "gsheet":
            return wbk.render(rmodel, link["format"], link.get("sheet"))
        return payload

    def _replacement(self, link: dict, local: bytes, rmodel: dict) -> dict:
        """The model that makes a Google Sheet equal to the local document."""
        lmodel = self._local_model(link, local)
        if lmodel is None:
            raise BadRequest("The local document could not be read as a spreadsheet.")
        if not self._text_mode(link):
            return lmodel
        # CSV carries text only: keep the sheet's formats, and send every differing cell as typed text.
        rsheet = rmodel["sheets"][0]
        lcells = lmodel["sheets"][0].get("cells", {})
        cells = {}
        for addr in set(lcells) | set(rsheet.get("cells", {})):
            rcell = rsheet["cells"].get(addr)
            keep = {k: copy.deepcopy(v) for k, v in (rcell or {}).items() if k in ("z", "s")}
            same_formula = bool(rcell and rcell.get("f") and addr in lcells
                                and wbk.norm_formula(str(lcells[addr].get("v") or "")) == wbk.norm_formula(str(rcell["f"])))
            if same_formula or wbk.display(lcells.get(addr)) == wbk.display(rcell):
                if rcell:
                    cells[addr] = rcell
            elif addr in lcells:
                cells[addr] = {**keep, "v": lcells[addr]["v"], "u": True}
            elif keep:
                cells[addr] = keep
        return {**rmodel, "sheets": [{**rsheet, "cells": cells}]}

    # -- status -------------------------------------------------------------------------
    async def status(self, link_id: str, local_bytes: Optional[bytes] = None, deep: bool = False) -> dict:
        async with self._lock(link_id):
            link = self._load(link_id)
            try:
                conn = self.oauth.connector(link["account_id"])
            except ConnectorError as e:
                self._note(link, "reconnect", e.message)
                return self._result(link, "reconnect", message=e.message)
            local_changed: Optional[bool] = None
            try:
                if link["local"]["kind"] == "file" or local_bytes is not None:
                    _, lh = self._local_hash_cached(link, local_bytes)
                    local_changed = lh != link.get("base_local_hash")
            except LocalMissing as e:
                self._note(link, "local_missing", e.message)
                return self._result(link, "local_missing", message=e.message)
            try:
                meta = await conn.get(link["remote_id"])
                remote_changed = not link.get("base_revision") or meta.revision != link["base_revision"]
                if remote_changed and deep:
                    payload, rmodel, rev = await self._remote_read(link, conn)
                    if self._hash_remote(link, payload, rmodel) == link.get("base_remote_hash"):
                        link["base_revision"], remote_changed = rev, False
            except NotFound as e:
                self._note(link, "remote_missing", e.message)
                return self._result(link, "remote_missing", message=e.message)
            except AuthError as e:
                self._note(link, "reconnect", e.message)
                return self._result(link, "reconnect", message=e.message)
            except ConnectorError as e:
                self._note(link, "error", e.message)
                return self._result(link, "error", message=e.message)
            if meta.name != link.get("remote_name"):
                link["remote_name"] = meta.name
            state = ("conflict" if local_changed and remote_changed else "local_changes" if local_changed
                     else "remote_changes" if remote_changed else "in_sync")
            self._note(link, state)
            return self._result(link, state, extra={"local_changed": local_changed, "remote_changed": remote_changed,
                                                    "remote": meta.to_dict()})

    # -- sync ---------------------------------------------------------------------------
    async def sync(self, link_id: str, local_bytes: Optional[bytes] = None, direction: str = "both") -> dict:
        if direction not in ("both", "pull", "push"):
            raise BadRequest("Direction must be both, pull or push.")
        async with self._lock(link_id):
            link = self._load(link_id)
            try:
                return await self._sync(link, local_bytes, direction)
            except LocalMissing as e:
                self._note(link, "local_missing", e.message)
                return self._result(link, "local_missing", message=e.message)
            except NotFound as e:
                state = "reconnect" if "not connected" in e.message else "remote_missing"
                self._note(link, state, e.message)
                return self._result(link, state, message=e.message)
            except AuthError as e:
                self._note(link, "reconnect", e.message)
                return self._result(link, "reconnect", message=e.message)
            except Conflict as e:
                # The remote changed between our read and our write. Nothing was written; look again.
                self._note(link, "remote_changes", e.message)
                return self._result(link, "retry", message="The cloud file changed while syncing. Sync again.")
            except ConnectorError as e:
                self._note(link, "error", e.message)
                raise

    async def _sync(self, link: dict, local_bytes: Optional[bytes], direction: str) -> dict:
        conn = self.oauth.connector(link["account_id"])
        local, lh = self._local_hash_cached(link, local_bytes)
        local_changed = lh != link.get("base_local_hash")
        meta = await conn.get(link["remote_id"])
        if meta.name != link.get("remote_name"):
            link["remote_name"] = meta.name
        remote_changed = not link.get("base_revision") or meta.revision != link["base_revision"]

        if not remote_changed:
            if not local_changed:
                self._note(link, "in_sync")
                return self._result(link, "in_sync")
            if direction == "pull":
                self._note(link, "local_changes")
                return self._result(link, "local_changes", message="The local document has changes that were not sent.")
            try:
                return await self._push(link, conn, local, link["base_revision"])
            except Conflict:
                pass                                   # changed since the check: handle as a remote change

        payload, rmodel, rev = await self._remote_read(link, conn)
        rh = self._hash_remote(link, payload, rmodel)
        if link.get("base_remote_hash") and rh == link["base_remote_hash"]:
            # Only something other than the content changed (a rename, sharing).
            link["base_revision"] = rev
            self._save(link)
            if not local_changed:
                self._note(link, "in_sync")
                return self._result(link, "in_sync")
            if direction == "pull":
                self._note(link, "local_changes")
                return self._result(link, "local_changes", message="The local document has changes that were not sent.")
            return await self._push(link, conn, local, rev)
        if not local_changed:
            if direction == "push":
                self._note(link, "remote_changes")
                return self._result(link, "remote_changes", message="The cloud file has changes that were not fetched.")
            return self._finish_local(link, self._render_remote(link, payload, rmodel), rmodel, rev, "pulled", "Fetched changes from the cloud")
        if link["mode"] == "file" and lh == rh:
            self._commit(link, local=local, remote_model=None, revision=rev, action="in_sync", detail="Both sides already had the same content")
            return self._result(link, "in_sync")

        merge = self._merge(link, local, rmodel) if direction == "both" else None
        if merge is not None and not merge["conflicts"]:
            return await self._apply_merge(link, conn, local, payload, rmodel, rev, merge)
        self._note(link, "conflict")
        return self._conflict(link, local, meta, rev, merge)

    def _merge(self, link: dict, local: bytes, rmodel: Optional[dict], choices: Optional[dict] = None,
               default: Optional[str] = None) -> Optional[dict]:
        if not self._tabular(link) or rmodel is None:
            return None
        lmodel = self._local_model(link, local)
        if lmodel is None:
            return None
        bl, br = self._base_models(link)
        return wbk.merge3(bl, lmodel, br, rmodel, choices=choices, default=default, text_mode=self._text_mode(link))

    def _conflict(self, link: dict, local: bytes, meta, rev: Optional[str], merge: Optional[dict], *, stale: bool = False) -> dict:
        info: Dict[str, Any] = {"remote_revision": rev, "remote_modified": meta.modified, "remote_name": meta.name,
                                "local_modified": None, "can_merge": merge is not None, "stale": stale}
        if link["local"]["kind"] == "file":
            try:
                info["local_modified"] = _iso(os.stat(link["local"]["path"]).st_mtime)
            except OSError:
                pass
        if merge is not None:
            info["merge"] = {"auto_local": merge["auto_local"], "auto_remote": merge["auto_remote"], "total": len(merge["conflicts"]),
                             "conflicts": merge["conflicts"][:MAX_CONFLICTS_SHOWN], "warnings": merge["warnings"]}
        return self._result(link, "conflict", message="Both the local document and the cloud file changed since the last sync.",
                            extra={"conflict": info})

    async def _push(self, link: dict, conn, local: bytes, expect: Optional[str]) -> dict:
        if link["mode"] == "gsheet":
            lmodel = self._local_model(link, local)
            if lmodel is None:
                raise BadRequest("The local document could not be read as a spreadsheet, so it was not sent.")
            bl, br = self._base_models(link)
            target = wbk.merge3(bl, lmodel, br, br, text_mode=self._text_mode(link))["model"]
            rev, after = await self._write_gsheet(link, conn, br, target, expect)
            self._commit(link, local=local, remote_model=after, revision=rev, action="pushed", detail="Sent local changes to the Google Sheet")
        else:
            meta = await conn.update(link["remote_id"], local, if_revision=expect, mime=mime_for(link["remote_name"]))
            self._commit(link, local=local, remote_model=None, revision=meta.revision, action="pushed", detail="Sent local changes to the cloud")
        return self._result(link, "pushed")

    async def _apply_merge(self, link: dict, conn, local: bytes, payload: bytes, rmodel: dict, rev: Optional[str], merge: dict,
                           extra: Optional[dict] = None) -> dict:
        merged = merge["model"]
        detail = f"Merged {merge['auto_local']} local and {merge['auto_remote']} cloud cell changes"
        chosen = sum(1 for c in merge["conflicts"] if c["choice"])
        if chosen:
            detail += f", {chosen} chosen by hand"
        if link["mode"] == "gsheet":
            rev2, after = await self._write_gsheet(link, conn, rmodel, merged, rev)
            new_local = wbk.render(after, link["format"], link.get("sheet"))
            remote_model: Optional[dict] = after
        else:
            new_local = wbk.patch_xlsx(payload, rmodel, merged) if link["format"] == "xlsx" else wbk.render(merged, link["format"])
            rev2 = (await conn.update(link["remote_id"], new_local, if_revision=rev, mime=mime_for(link["remote_name"]))).revision
            remote_model = None
        backup = self._backup(link, local)
        return self._finish_local(link, new_local, remote_model, rev2, "merged", detail,
                                  extra={**(extra or {}), "backup": backup, "warnings": merge["warnings"]})

    # -- resolving a conflict -----------------------------------------------------------
    async def resolve(self, link_id: str, strategy: str, *, local_bytes: Optional[bytes] = None, choices: Optional[dict] = None,
                      default: Optional[str] = None, remote_revision: Optional[str] = None) -> dict:
        if strategy not in ("keep_local", "keep_remote", "save_copy", "merge"):
            raise BadRequest("Choose keep local, keep remote, save a copy, or merge.")
        async with self._lock(link_id):
            link = self._load(link_id)
            try:
                return await self._resolve(link, strategy, local_bytes, choices, default, remote_revision)
            except Conflict:
                self._note(link, "conflict")
                return self._result(link, "retry", message="The cloud file changed again while this was being applied. Nothing was overwritten; sync again.")

    async def _resolve(self, link: dict, strategy: str, local_bytes, choices, default, remote_revision) -> dict:
        if True:
            conn = self.oauth.connector(link["account_id"])
            try:
                local: Optional[bytes] = self._read_local(link, local_bytes)
            except LocalMissing:
                if strategy != "keep_remote":
                    raise
                local = None
            meta = await conn.get(link["remote_id"])
            payload, rmodel, rev = await self._remote_read(link, conn)
            if remote_revision and rev != remote_revision:
                # The cloud file changed again while the user was deciding: show the new situation.
                return self._conflict(link, local or b"", meta, rev, self._merge(link, local, rmodel) if local else None, stale=True)

            if strategy == "keep_local":
                if link["mode"] == "gsheet":
                    rev2, after = await self._write_gsheet(link, conn, rmodel, self._replacement(link, local, rmodel), rev)
                    self._commit(link, local=local, remote_model=after, revision=rev2, action="kept_local", detail="Replaced the cloud version with the local one")
                else:
                    new = await conn.update(link["remote_id"], local, if_revision=rev, mime=mime_for(link["remote_name"]))
                    self._commit(link, local=local, remote_model=None, revision=new.revision, action="kept_local",
                                 detail="Replaced the cloud version with the local one")
                return self._result(link, "kept_local")

            if strategy == "merge":
                merge = self._merge(link, local, rmodel, choices, default)
                if merge is None:
                    raise NotSupported("Only spreadsheets (.xlsx, .csv, .tsv) can be merged cell by cell.")
                if merge["unresolved"]:
                    raise BadRequest(f"{merge['unresolved']} cells changed in both places still need a choice.")
                return await self._apply_merge(link, conn, local, payload, rmodel, rev, merge)

            extra: Dict[str, Any] = {}
            if strategy == "save_copy" and local is not None:
                stamp = datetime.fromtimestamp(self._now()).strftime("%Y-%m-%d %H%M")
                src = Path(link["local"].get("path") or link["local"]["name"])
                copy_name = f"{src.stem} (conflicted copy {stamp}){src.suffix}"
                if link["local"]["kind"] == "file":
                    target = src.with_name(copy_name)
                    n = 1
                    while target.exists():
                        n += 1
                        target = src.with_name(f"{src.stem} (conflicted copy {stamp} {n}){src.suffix}")
                    target.write_bytes(local)
                    extra["copy_path"] = str(target)
                else:
                    extra.update(copy_name=copy_name, copy_b64=base64.b64encode(local).decode())
            extra["backup"] = self._backup(link, local)
            return self._finish_local(link, self._render_remote(link, payload, rmodel), rmodel, rev,
                                      "saved_copy" if strategy == "save_copy" else "kept_remote",
                                      "Took the cloud version" + ("; the local version was saved as a copy" if strategy == "save_copy" else ""),
                                      extra=extra)
