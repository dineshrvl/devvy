"""
Devvy's AI tools, part 2 (issue #32): author and control Devvy from the editor's AI.

Registered into mcp_server.TOOLS (same protocol, key, origin checks, schemas and size caps):

- Author: Collections (collections, folders, saved items), API Collections (saved requests and
  folders), environment variables (never a secret value: only an empty secret the user fills in),
  workflows (checked against the app's workflow model), mock APIs (thin wrappers over the engine's
  mock routes) and My tools (the Tool Builder's tools).
- Control: open a tool in a Devvy tab with its inputs filled in, open a saved item, request or
  workflow, show a result in a tab, run a saved request (opt-in), and the engine's status.

Who writes. Every change goes through the code that owns the data, so open screens update and
nothing is written behind their backs:
- With VS Code and the Devvy extension connected (ai_host.py), everything but mock APIs is written
  by the extension: the Collections and API Collections views, the app's saved state (variables,
  My tools) and workflows, which it passes on to every open Devvy view.
- Without it (the desktop app alone), the engine writes what it owns itself: Collections (its
  database, which the desktop app reads) and workflows (its saved data, newer wins per workflow, so
  the app picks them up when it next loads). Saved requests, variables and My tools live in the
  app's own saved state, which an open app would write over; they need VS Code with Devvy open.
- Mock APIs always through the engine's own routes (studio/mock_routes.py).

Safety:
- Read-only until the user allows an area: devvy.ai.write in VS Code, written to ai-tools.json as
  {"write": [...areas]}. Each write tool names its area and is refused until it is listed.
- Every change is recorded (<data dir>/ai-undo.json, which AI tools cannot read): what each record
  was before and after. devvy_undo_last (and "Devvy: Undo the AI's Last Change") puts the records
  back, but only those still as the AI left them; anything the user changed since is left alone.
- Deletes need `confirm: true` and their tools are marked destructive.
- Secret values never come out and never go in: secret variables are listed without their values,
  the AI may only add an empty secret for the user to fill in, and it cannot change or delete a
  secret that holds a value. Device permissions (a workflow's or tool's access to secrets or the
  network) are never set by the AI. AI-made workflows are marked for review.
- Every argument is checked against the tool's schema (mcp_server.check), and records against the
  app's shapes, with size caps.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import ai_host
import mcp_server as M
from mcp_server import ID_PATTERN, ToolFailure, _str, tool

# ---------------------------------------------------------------------------------------------
# Areas the user allows writing to (devvy.ai.write)
# ---------------------------------------------------------------------------------------------

AREAS: Dict[str, str] = {
    "collections": "Collections (saved tool tabs, collections and folders)",
    "requests": "API Collections (saved API requests and their folders)",
    "variables": "environments and variables (never secret values)",
    "workflows": "workflows",
    "mocks": "mock APIs",
    "my_tools": "My tools (the Tool Builder)",
}

UNDO_KEEP = 50
MAX_RECORD = 2 * 1024 * 1024
ITEM_ID = r"[A-Za-z0-9_-]{1,100}"
TOOL_SLUG = r"@?[A-Za-z0-9_.-]{1,120}"
VAR_KEY = r"[A-Za-z_][A-Za-z0-9_.-]{0,99}"
MY_TOOL_ID = r"(?!.*\.\.)[A-Za-z0-9_-][A-Za-z0-9_.-]{0,119}"
CONFIRM = {"type": "boolean", "description": "Must be true: the user agreed to delete it."}


def _area_note(area: str) -> str:
    return f' Changes {AREAS[area]}; off until the user allows "{area}" in devvy.ai.write. Undo with devvy_undo_last.'


def _need_confirm(a: Dict[str, Any]) -> None:
    if a.get("confirm") is not True:
        raise ToolFailure("Deleting needs confirm: true. Ask the user first, then call again with confirm: true.")


def _size(value: Any, what: str, limit: int = MAX_RECORD) -> None:
    if len(json.dumps(value, ensure_ascii=False)) > limit:
        raise ToolFailure(f"{what} is too large (at most {limit // 1024} KB).")


def _same(a: Any, b: Any) -> bool:
    return json.dumps(a, sort_keys=True, ensure_ascii=False) == json.dumps(b, sort_keys=True, ensure_ascii=False)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ms() -> int:
    return int(time.time() * 1000)


# ---------------------------------------------------------------------------------------------
# Owners: where an area's records are kept
# ---------------------------------------------------------------------------------------------

Op = Dict[str, Any]  # {"kind", "id", "value" (None: delete)}


class Owner:
    name = ""

    async def list(self, area: str) -> List[Op]:
        raise NotImplementedError

    async def get(self, area: str, kind: str, rid: str) -> Optional[Dict[str, Any]]:
        raise NotImplementedError

    async def put(self, area: str, ops: List[Op]) -> Dict[str, Any]:
        raise NotImplementedError


class EditorOwner(Owner):
    """The Devvy extension in VS Code (extension/src/aiHost.ts), through ai_host."""
    name = "editor"

    async def _call(self, action: str, params: Dict[str, Any]) -> Any:
        try:
            return await ai_host.call(action, params)
        except ai_host.HostUnavailable as e:
            raise ToolFailure(f"{e} Open VS Code with the Devvy extension and try again.")
        except RuntimeError as e:
            raise ToolFailure(str(e))

    async def list(self, area):
        out = await self._call("records.list", {"area": area})
        return [r for r in out if isinstance(r, dict)] if isinstance(out, list) else []

    async def get(self, area, kind, rid):
        v = await self._call("records.get", {"area": area, "kind": kind, "id": rid})
        return v if isinstance(v, dict) else None

    async def put(self, area, ops):
        r = await self._call("records.put", {"area": area, "ops": ops})
        return r if isinstance(r, dict) else {}


class EngineOwner(Owner):
    """The engine's own stores: Collections (collections_routes.py), workflows (the app store) and mocks."""
    name = "engine"

    # ---- Collections: the engine's database, as collections_routes.py keeps it ----
    TABLES = {"collection": "collections", "folder": "folders", "item": "saved_items"}

    def _col_q(self, fn):
        if os.environ.get("APP_MODE") != "desktop":
            raise ToolFailure("Collections are kept by the Devvy app here. Open VS Code with the Devvy extension, or the desktop app.")
        import collections_routes as C
        return C._q(fn)

    def _col_rows(self, kind: Optional[str] = None, rid: Optional[str] = None) -> List[Op]:
        import collections_routes as C

        def go(con):
            out = []
            for k, table in self.TABLES.items():
                if kind and k != kind:
                    continue
                sql = f"SELECT * FROM {table} WHERE user_id = ?" + (" AND id = ?" if rid else "")
                for r in con.execute(sql, (C.DESKTOP_USER, rid) if rid else (C.DESKTOP_USER,)).fetchall():
                    d = C._row(r)
                    d.pop("user_id", None)
                    out.append({"kind": k, "id": d["id"], "value": d})
            return out
        return self._col_q(go)

    def _col_put(self, ops: List[Op]) -> None:
        import collections_routes as C

        def created(v):
            try:
                return datetime.fromisoformat(str(v.get("created_at"))).astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")
            except (TypeError, ValueError):
                return C._now()

        def go(con):
            for op in ops:
                table, v, u = self.TABLES[op["kind"]], op["value"], C.DESKTOP_USER
                if v is None:
                    con.execute(f"DELETE FROM {table} WHERE id = ? AND user_id = ?", (op["id"], u))
                elif op["kind"] == "collection":
                    con.execute("INSERT OR REPLACE INTO collections (id, user_id, name, description, created_at) VALUES (?,?,?,?,?)",
                                (op["id"], u, v["name"], v.get("description") or "", created(v)))
                elif op["kind"] == "folder":
                    con.execute("INSERT OR REPLACE INTO folders (id, user_id, collection_id, name, parent_folder_id, created_at) VALUES (?,?,?,?,?,?)",
                                (op["id"], u, v["collection_id"], v["name"], v.get("parent_folder_id"), created(v)))
                else:
                    con.execute("INSERT OR REPLACE INTO saved_items (id, user_id, collection_id, folder_id, name, tool_id, data, created_at) VALUES (?,?,?,?,?,?,?,?)",
                                (op["id"], u, v["collection_id"], v.get("folder_id"), v["name"], v["tool_id"], json.dumps(v.get("tool_data") or {}), created(v)))
        self._col_q(go)

    # ---- workflows: the app's saved data on this computer (studio/store_routes.py) ----
    def _wf_rows(self, rid: Optional[str] = None) -> List[Op]:
        from studio import store_routes as S

        def go(con):
            sql = "SELECT key, value FROM devvy_app_store WHERE ns = 'wf.workflows' AND deleted = 0" + (" AND key = ?" if rid else "")
            out = []
            for k, v in con.execute(sql, (rid,) if rid else ()).fetchall():
                try:
                    wf = json.loads(v)
                except (TypeError, ValueError):
                    continue
                if isinstance(wf, dict):
                    out.append({"kind": "workflow", "id": k, "value": wf})
            return out
        return S._q(go)

    def _wf_put(self, ops: List[Op], updated: Optional[float] = None) -> float:
        from studio import store_routes as S

        def go(con):
            t = float(updated or _ms())
            for op in ops:
                cur = con.execute("SELECT updated, value FROM devvy_app_store WHERE ns = 'wf.workflows' AND key = ?", (op["id"],)).fetchone()
                stamp = max(t, (cur[0] + 1) if cur else 0)
                value = op["value"]
                if value is not None and "allowSecrets" not in value and cur and cur[1]:
                    # The user's own grant stays (VS Code's copy leaves it out of what the AI reads).
                    try:
                        if json.loads(cur[1]).get("allowSecrets") is True:
                            value = {**value, "allowSecrets": True}
                    except (ValueError, AttributeError):
                        pass
                text = None if value is None else json.dumps(value, separators=(",", ":"))
                con.execute("""INSERT INTO devvy_app_store (ns, key, value, updated, deleted) VALUES ('wf.workflows', ?, ?, ?, ?)
                               ON CONFLICT(ns, key) DO UPDATE SET value=excluded.value, updated=excluded.updated, deleted=excluded.deleted""",
                            (op["id"], text, stamp, 1 if text is None else 0))
            return t
        return S._q(go)

    # ---- mocks: the engine's routes (the Mock API keeps its own data) ----
    async def _mocks(self) -> List[Op]:
        r = await M.engine_call("GET", "/api/studio/mock/_manage/mocks")
        return [{"kind": "mock", "id": m["id"], "value": _mock_record(m)} for m in r.json().get("mocks", [])]

    async def _mock_put(self, ops: List[Op]) -> Dict[str, Any]:
        made = {}
        existing = {o["id"] for o in await self._mocks()}
        for op in ops:
            if op["value"] is None:
                if op["id"] in existing:
                    await M.engine_call("DELETE", f"/api/studio/mock/_manage/mocks/{op['id']}")
            elif op["id"] in existing:
                await M.engine_call("PUT", f"/api/studio/mock/_manage/mocks/{op['id']}", json=op["value"])
            else:
                # The Mock API gives every new mock its own id; a mock put back after a delete gets a new one.
                r = await M.engine_call("POST", "/api/studio/mock/_manage/mocks", json=op["value"])
                made[op["id"]] = r.json()["id"]
        return {"ids": made}

    async def list(self, area):
        if area == "collections":
            return await asyncio.to_thread(self._col_rows)
        if area == "workflows":
            return await asyncio.to_thread(self._wf_rows)
        if area == "mocks":
            return await self._mocks()
        raise ToolFailure(_needs_editor(area))

    async def get(self, area, kind, rid):
        if area == "mocks":
            rows = await self._mocks()
        elif area == "collections":
            rows = await asyncio.to_thread(self._col_rows, kind, rid)
        elif area == "workflows":
            rows = await asyncio.to_thread(self._wf_rows, rid)
        else:
            raise ToolFailure(_needs_editor(area))
        return next((r["value"] for r in rows if r["kind"] == kind and r["id"] == rid), None)

    async def put(self, area, ops):
        if area == "collections":
            await asyncio.to_thread(self._col_put, ops)
            return {}
        if area == "workflows":
            return {"updated": await asyncio.to_thread(self._wf_put, ops)}
        if area == "mocks":
            return await self._mock_put(ops)
        raise ToolFailure(_needs_editor(area))


def _needs_editor(area: str) -> str:
    return (f"{AREAS[area][0].upper()}{AREAS[area][1:]} are kept by the Devvy app itself, which would write over a change made "
            "behind its back. Open VS Code with the Devvy extension (it passes the change to every open Devvy view) and try again.")


EDITOR, ENGINE = EditorOwner(), EngineOwner()


def owner_for(area: str) -> Owner:
    if area == "mocks":
        return ENGINE
    if ai_host.connected():
        return EDITOR
    if area in ("collections", "workflows"):
        return ENGINE
    raise ToolFailure(_needs_editor(area))


def owner_named(name: str) -> Owner:
    if name == "editor":
        if not ai_host.connected():
            raise ToolFailure("This change was made through VS Code: open VS Code with the Devvy extension to undo it.")
        return EDITOR
    return ENGINE


# ---------------------------------------------------------------------------------------------
# The undo journal
# ---------------------------------------------------------------------------------------------

def undo_path() -> Path:
    return M.data_dir() / "ai-undo.json"


def _journal() -> List[Dict[str, Any]]:
    try:
        raw = json.loads(undo_path().read_text("utf-8"))
        return [e for e in raw.get("entries", []) if isinstance(e, dict)]
    except (OSError, ValueError, AttributeError):
        return []


def _save_journal(entries: List[Dict[str, Any]]) -> None:
    p = undo_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f"{p.name}.{os.getpid()}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "entries": entries[-UNDO_KEEP:]}, f)
    os.replace(tmp, p)


_journal_lock = asyncio.Lock()


async def change(tool_name: str, area: str, summary: str, ops: List[Op]) -> Dict[str, Any]:
    """Write `ops` through the area's owner and record an undo entry. Returns {records, undo_id}."""
    if area not in M.effective_settings()["write"]:
        raise ToolFailure(f'Changing {AREAS[area]} is off until the user allows it: in VS Code run "{M.ALLOW_COMMAND}" and tick "{area}" '
                          f"(setting devvy.ai.write).")
    for op in ops:
        if op["value"] is not None:
            _size(op["value"], f"The {op['kind']}")
    owner = owner_for(area)
    before = [await owner.get(area, op["kind"], op["id"]) for op in ops]
    result = await owner.put(area, ops)
    new_ids = (result or {}).get("ids") or {}
    after = [await owner.get(area, op["kind"], new_ids.get(op["id"], op["id"])) for op in ops]
    if area == "workflows" and owner is EDITOR:
        # The engine's copy too, so devvy_run_workflow and scheduled runs see the change at once.
        await asyncio.to_thread(ENGINE._wf_put, [{"kind": "workflow", "id": op["id"], "value": a} for op, a in zip(ops, after)], result.get("updated"))
    entry = {"id": secrets.token_hex(6), "at": time.time(), "tool": tool_name, "area": area, "owner": owner.name, "summary": summary,
             "ops": [{"kind": op["kind"], "id": new_ids.get(op["id"], op["id"]), "before": b, "after": a} for op, b, a in zip(ops, before, after)]}
    async with _journal_lock:
        entries = await asyncio.to_thread(_journal)
        entries.append(entry)
        await asyncio.to_thread(_save_journal, entries)
    return {"records": after, "undo_id": entry["id"]}


async def undo(count: int = 1, preview: bool = False) -> Dict[str, Any]:
    async with _journal_lock:
        entries = await asyncio.to_thread(_journal)
        if not entries:
            return {"undone": [], "note": "There is nothing to undo."}
        picked = entries[-count:][::-1]
        if preview:
            return {"would_undo": [{"summary": e["summary"], "area": e["area"], "at": e["at"]} for e in picked]}
        done, skipped = [], []
        for e in picked:
            owner = owner_named(e["owner"])
            changed_since = []
            for op in e["ops"]:
                now = await owner.get(e["area"], op["kind"], op["id"])
                if not _same(now, op["after"]):
                    changed_since.append(f"{op['kind']} {op['id']}")
            if changed_since:
                skipped.append({"summary": e["summary"], "reason": f"changed since by someone else ({', '.join(changed_since[:5])}), so it was left as it is"})
            else:
                await owner.put(e["area"], [{"kind": op["kind"], "id": op["id"], "value": op["before"]} for op in reversed(e["ops"])])
                if e["area"] == "workflows" and owner is EDITOR:
                    await asyncio.to_thread(ENGINE._wf_put, [{"kind": "workflow", "id": op["id"], "value": op["before"]} for op in e["ops"]])
                done.append({"summary": e["summary"], "area": e["area"]})
            entries = [x for x in entries if x["id"] != e["id"]]
        await asyncio.to_thread(_save_journal, entries)
    out: Dict[str, Any] = {"undone": done}
    if skipped:
        out["not_undone"] = skipped
    out["left"] = len(entries)
    return out


@tool("devvy_undo_last", "Undo the AI's last changes",
      "Undo the last change (or the last `count` changes) that AI tools made to the user's Devvy data: collections, saved "
      "requests, variables, workflows, mock APIs or My tools. A record the user changed since is left as it is. With "
      "preview: true, only says what would be undone.",
      {"properties": {"count": {"type": "integer", "minimum": 1, "maximum": 20, "default": 1},
                      "preview": {"type": "boolean", "default": False}}}, destructive=True)
async def undo_last(a: Dict[str, Any]) -> Any:
    return await undo(int(a.get("count") or 1), a.get("preview") is True)


# ---------------------------------------------------------------------------------------------
# Collections (the app's collections of saved tool tabs)
# ---------------------------------------------------------------------------------------------

async def _collections_data() -> Dict[str, List[Dict[str, Any]]]:
    rows = await owner_for("collections").list("collections")
    out: Dict[str, List[Dict[str, Any]]] = {"collection": [], "folder": [], "item": []}
    for r in rows:
        if r.get("kind") in out and isinstance(r.get("value"), dict):
            out[r["kind"]].append(r["value"])
    return out


async def read_collections(a: Dict[str, Any]) -> Any:
    """devvy_collections (mcp_server.py) reads through the owner too: VS Code's views, else the engine."""
    d = await _collections_data()
    if a.get("item_id"):
        it = next((i for i in d["item"] if i.get("id") == a["item_id"]), None)
        if not it:
            raise ToolFailure("Saved item not found")
        return M.redact(it)
    if a.get("collection_id"):
        cid = a["collection_id"]
        if not any(c.get("id") == cid for c in d["collection"]):
            raise ToolFailure("Collection not found")
        return {"folders": [{k: f.get(k) for k in ("id", "name", "parent_folder_id")} for f in d["folder"] if f.get("collection_id") == cid],
                "items": [{k: i.get(k) for k in ("id", "name", "tool_id", "folder_id", "description")} for i in d["item"] if i.get("collection_id") == cid]}
    return {"collections": [{k: c.get(k) for k in ("id", "name", "description", "created_at")} for c in d["collection"]]}


async def _tool_data(a: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    """tool_id and tool_data for a saved item: given as is, or built from a mode with inputs and options."""
    if a.get("tool_data") is not None:
        if not a.get("tool_id"):
            raise ToolFailure("tool_data needs tool_id (the screen it was saved from).")
        _size(a["tool_data"], "tool_data", 1024 * 1024)
        return a["tool_id"], a["tool_data"]
    mode = a.get("mode") or a.get("tool_id")
    if not mode:
        raise ToolFailure("A saved item needs mode (a tool id from devvy_list_tools) or tool_id with tool_data.")
    tool_id = a.get("tool_id") or mode
    try:
        found = next((m for m in await M.catalog() if m["id"] == mode), None)
    except ToolFailure:
        found = None
    if found:
        tool_id = found["tool"]
        known_in = {i["id"] for i in found.get("inputs", []) if i.get("kind") == "text"}
        bad = [k for k in (a.get("inputs") or {}) if k not in known_in]
        if bad:
            raise ToolFailure(f"{mode} has no text input {', '.join(bad)}. Its inputs: {', '.join(sorted(known_in)) or 'none'}.")
    values = {mode: {"input": dict(a.get("inputs") or {}), "opt": dict(a.get("options") or {})}}
    return tool_id, {"format": "devvy.tab", "version": 1, "modeId": mode, "values": values}


@tool("devvy_collection_save", "Save to Collections",
      "Create or change a collection, a folder or a saved item in the user's Devvy Collections (the Collections view). "
      "Without id it creates one; with id it changes that one (only the fields given). A saved item is a tool tab: give "
      "`mode` (a tool id from devvy_list_tools) with `inputs` and `options`, and it opens with them filled in."
      + _area_note("collections"),
      {"properties": {
          "kind": {"type": "string", "enum": ["collection", "folder", "item"]},
          "id": _str(100, pattern=ITEM_ID, description="To change an existing one."),
          "name": _str(200),
          "description": _str(2000),
          "collection_id": _str(100, pattern=ITEM_ID, description="For a folder or item: its collection."),
          "parent_folder_id": _str(100, pattern=ITEM_ID, description="For a folder: the folder it is in."),
          "folder_id": _str(100, pattern=ITEM_ID, description="For an item: its folder (none: the collection's top)."),
          "mode": _str(120, pattern=TOOL_SLUG, description="For an item: the tool id (from devvy_list_tools)."),
          "inputs": {"type": "object", "additionalProperties": _str(), "description": "For an item: text inputs by id."},
          "options": {"type": "object", "description": "For an item: options by id."},
          "tool_id": _str(120, pattern=TOOL_SLUG, description="For an item: the screen, when giving tool_data."),
          "tool_data": {"type": "object", "description": "For an item: the saved state as the app stores it (advanced)."},
      }, "required": ["kind"]}, idempotent=False)
async def collection_save(a: Dict[str, Any]) -> Any:
    kind = a["kind"]
    d = await _collections_data()
    by = {k: {r["id"]: r for r in v} for k, v in d.items()}
    old = by[kind].get(a["id"]) if a.get("id") else None
    if a.get("id") and not old:
        raise ToolFailure(f"No {kind} {a['id']}.")
    rec: Dict[str, Any] = dict(old) if old else {"id": str(uuid.uuid4()), "created_at": _now_iso()}
    for k in ("name", "description"):
        if k in a:
            rec[k] = a[k].strip() if k == "name" else a[k]
    if not (rec.get("name") or "").strip():
        raise ToolFailure(f"A {kind} needs a name.")
    if kind == "collection":
        rec.setdefault("description", "")
    elif kind == "folder":
        rec["collection_id"] = a.get("collection_id", rec.get("collection_id"))
        rec["parent_folder_id"] = a.get("parent_folder_id", rec.get("parent_folder_id"))
    else:
        rec["collection_id"] = a.get("collection_id", rec.get("collection_id"))
        rec["folder_id"] = a.get("folder_id", rec.get("folder_id"))
        if not old or any(k in a for k in ("mode", "inputs", "options", "tool_id", "tool_data")):
            if old and not (a.get("mode") or a.get("tool_id")):
                a = {**a, "mode": (old.get("tool_data") or {}).get("modeId") or old.get("tool_id")}
            rec["tool_id"], rec["tool_data"] = await _tool_data(a)
        rec.setdefault("description", "")
    if kind != "collection":
        cid = rec.get("collection_id")
        if cid not in by["collection"]:
            raise ToolFailure("Give collection_id: an existing collection (devvy_collections lists them).")
        fid = rec.get("parent_folder_id" if kind == "folder" else "folder_id")
        if fid:
            f = by["folder"].get(fid)
            if not f or f.get("collection_id") != cid:
                raise ToolFailure(f"Folder {fid} is not in that collection.")
            if kind == "folder":
                p, seen = f, set()
                while p and p["id"] not in seen:
                    if p["id"] == rec["id"]:
                        raise ToolFailure("A folder cannot go inside itself.")
                    seen.add(p["id"])
                    p = by["folder"].get(p.get("parent_folder_id") or "")
    verb = "Changed" if old else "Created"
    out = await change("devvy_collection_save", "collections", f'{verb} {kind} "{rec["name"]}"', [{"kind": kind, "id": rec["id"], "value": rec}])
    return {kind: M.redact(out["records"][0]), "undo_id": out["undo_id"]}


@tool("devvy_collection_delete", "Delete from Collections",
      "Delete a collection (with its folders and saved items), a folder (with what is in it) or a saved item from the "
      "user's Devvy Collections. Needs confirm: true." + _area_note("collections"),
      {"properties": {"kind": {"type": "string", "enum": ["collection", "folder", "item"]},
                      "id": _str(100, pattern=ITEM_ID), "confirm": CONFIRM}, "required": ["kind", "id", "confirm"]},
      destructive=True, idempotent=True)
async def collection_delete(a: Dict[str, Any]) -> Any:
    _need_confirm(a)
    d = await _collections_data()
    kind, rid = a["kind"], a["id"]
    target = next((r for r in d[kind] if r["id"] == rid), None)
    if not target:
        raise ToolFailure(f"No {kind} {rid}.")
    if kind == "collection":
        folders = [f["id"] for f in d["folder"] if f.get("collection_id") == rid]
        items = [i["id"] for i in d["item"] if i.get("collection_id") == rid]
    elif kind == "folder":
        gone, grew = {rid}, True
        while grew:
            grew = False
            for f in d["folder"]:
                if f.get("parent_folder_id") in gone and f["id"] not in gone:
                    gone.add(f["id"])
                    grew = True
        folders = sorted(gone - {rid})
        items = [i["id"] for i in d["item"] if i.get("folder_id") in gone]
    else:
        folders, items = [], []
    ops = [{"kind": "item", "id": i, "value": None} for i in items] + [{"kind": "folder", "id": f, "value": None} for f in folders]
    ops.append({"kind": kind, "id": rid, "value": None})
    out = await change("devvy_collection_delete", "collections", f'Deleted {kind} "{target.get("name")}"', ops)
    return {"deleted": {"kind": kind, "id": rid, "folders": len(folders), "items": len(items)}, "undo_id": out["undo_id"]}


# ---------------------------------------------------------------------------------------------
# API Collections (the API Client's saved requests)
# ---------------------------------------------------------------------------------------------

METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
BODY_TYPES = ["none", "json", "text", "xml", "form", "graphql"]


def _row(k: str, v: str) -> Dict[str, Any]:
    return {"id": secrets.token_hex(5), "key": k, "value": v, "enabled": True}


def request_state(a: Dict[str, Any], old: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """A request as the API Client keeps it (studio/src/legacy/api/rest-model.ts defaultState), from the AI's fields."""
    s: Dict[str, Any] = dict(old) if old else {
        "name": "", "method": "GET", "url": "", "params": [_row("", "")], "headers": [_row("", "")],
        "authType": "none", "authMeta": {"username": "", "keyName": "X-API-Key", "keyIn": "header", "tokenUrl": "", "clientId": "", "scope": "",
                                         "clientAuth": "body", "awsRegion": "us-east-1", "awsService": "execute-api", "grant": "client_credentials",
                                         "authUrl": "", "deviceUrl": "", "issuer": "", "audience": "", "redirectUri": "", "usePkce": True},
        "bodyType": "json", "bodyContent": "", "form": [_row("", "")], "multipart": [_row("", "")], "binaryName": "",
        "graphqlQuery": "query {\n  \n}", "graphqlVariables": "{}", "graphqlOperation": "",
        "tests": [], "options": {"timeout": 30, "follow": True, "verifyTls": True, "engine": "auto", "sendCookies": True, "http2": False},
        "preScript": "", "postScript": "", "extract": [],
    }
    if "name" in a:
        s["name"] = a["name"]
    if "method" in a:
        s["method"] = a["method"]
    if "url" in a:
        s["url"] = a["url"]
    if "headers" in a:
        s["headers"] = [_row(k, v) for k, v in a["headers"].items()] or [_row("", "")]
    if "params" in a:
        s["params"] = [_row(k, v) for k, v in a["params"].items()] or [_row("", "")]
    if "body_type" in a:
        s["bodyType"] = a["body_type"]
    if "body" in a:
        if s["bodyType"] == "form":
            try:
                form = json.loads(a["body"])
            except ValueError:
                raise ToolFailure("For body_type form, give body as a JSON object of fields.")
            if not isinstance(form, dict):
                raise ToolFailure("For body_type form, give body as a JSON object of fields.")
            s["form"] = [_row(str(k), str(v)) for k, v in form.items()] or [_row("", "")]
        elif s["bodyType"] == "graphql":
            s["graphqlQuery"] = a["body"]
        else:
            s["bodyContent"] = a["body"]
    if "graphql_variables" in a:
        s["graphqlVariables"] = a["graphql_variables"]
    return s


async def _requests_data() -> Dict[str, Dict[str, Dict[str, Any]]]:
    rows = await owner_for("requests").list("requests")
    out: Dict[str, Dict[str, Dict[str, Any]]] = {"folder": {}, "request": {}}
    for r in rows:
        if r.get("kind") in out and isinstance(r.get("value"), dict):
            out[r["kind"]][r["id"]] = r["value"]
    return out


def _request_line(r: Dict[str, Any]) -> Dict[str, Any]:
    req = r.get("request") or {}
    return {"id": r.get("id"), "name": r.get("name"), "kind": r.get("kind") or "http", "folder_id": r.get("folderId"),
            "method": req.get("method"), "url": M.redact(req.get("url"))}


@tool("devvy_requests", "Read saved API requests",
      "List the user's saved API requests (the API Collections view: the API Client's saved requests, gRPC steps, "
      "WebSocket and SSE items) with their folders, or read one by id. Passwords, tokens, keys and cookies are hidden.",
      {"properties": {"id": _str(100, pattern=ITEM_ID)}}, read_only=True, idempotent=True)
async def requests_read(a: Dict[str, Any]) -> Any:
    d = await _requests_data()
    if a.get("id"):
        r = d["request"].get(a["id"])
        if not r:
            raise ToolFailure("Saved request not found.")
        return M.redact(r)
    return {"folders": [{"id": f["id"], "name": f.get("name")} for f in d["folder"].values()],
            "requests": [_request_line(r) for r in d["request"].values()]}


@tool("devvy_request_save", "Save an API request",
      "Create or change a saved HTTP request (or a folder) in the user's API Collections, where the API Client opens it. "
      "Without id it creates one; with id it changes the fields given. Put credentials as {{variable}} references (for "
      "example a header Authorization: Bearer {{token}}), never the secret itself. Scripts cannot be set here."
      + _area_note("requests"),
      {"properties": {
          "kind": {"type": "string", "enum": ["request", "folder"], "default": "request"},
          "id": _str(100, pattern=ITEM_ID),
          "name": _str(200),
          "folder_id": {"type": ["string", "null"], "maxLength": 100, "description": "Folder id; null for no folder."},
          "method": {"type": "string", "enum": METHODS},
          "url": _str(8192),
          "headers": {"type": "object", "additionalProperties": _str(8192), "maxProperties": 100},
          "params": {"type": "object", "additionalProperties": _str(8192), "maxProperties": 100, "description": "Query parameters."},
          "body_type": {"type": "string", "enum": BODY_TYPES},
          "body": _str(1024 * 1024, description="Text body; for form a JSON object of fields; for graphql the query."),
          "graphql_variables": _str(256 * 1024),
      }}, idempotent=False)
async def request_save(a: Dict[str, Any]) -> Any:
    kind = a.get("kind") or "request"
    d = await _requests_data()
    old = d[kind].get(a["id"]) if a.get("id") else None
    if a.get("id") and not old:
        raise ToolFailure(f"No saved {kind} {a['id']}.")
    rid = old["id"] if old else secrets.token_hex(8)
    if kind == "folder":
        name = (a.get("name") or (old or {}).get("name") or "").strip()
        if not name:
            raise ToolFailure("A folder needs a name.")
        rec = {**(old or {}), "id": rid, "name": name}
    else:
        if old and (old.get("kind") or "http") != "http":
            raise ToolFailure("Only HTTP requests can be changed here; open gRPC, WebSocket and SSE items in Devvy.")
        if not old and not a.get("url"):
            raise ToolFailure("A new request needs a url.")
        if "url" in a and not re.match(r"^(https?://|\{\{)", a["url"].strip(), re.I):
            raise ToolFailure("The url must start with http://, https:// or a {{variable}}.")
        state = request_state(a, (old or {}).get("request"))
        name = (a.get("name") or (old or {}).get("name") or state.get("name") or f'{state["method"]} {state["url"]}')[:200]
        state["name"] = name
        folder = a["folder_id"] if "folder_id" in a else (old or {}).get("folderId")
        if folder and folder not in d["folder"]:
            raise ToolFailure(f"No folder {folder} (devvy_requests lists them).")
        rec = {**(old or {}), "id": rid, "name": name, "folderId": folder or None, "request": state}
    verb = "Changed" if old else "Saved"
    out = await change("devvy_request_save", "requests", f'{verb} {"request" if kind == "request" else "request folder"} "{rec["name"]}"',
                       [{"kind": kind, "id": rid, "value": rec}])
    v = out["records"][0] or rec
    return {kind: _request_line(v) if kind == "request" else v, "undo_id": out["undo_id"]}


@tool("devvy_request_delete", "Delete a saved API request",
      "Delete a saved request, or a folder with the requests in it, from the user's API Collections. Needs confirm: true."
      + _area_note("requests"),
      {"properties": {"kind": {"type": "string", "enum": ["request", "folder"], "default": "request"},
                      "id": _str(100, pattern=ITEM_ID), "confirm": CONFIRM}, "required": ["id", "confirm"]},
      destructive=True, idempotent=True)
async def request_delete(a: Dict[str, Any]) -> Any:
    _need_confirm(a)
    kind = a.get("kind") or "request"
    d = await _requests_data()
    target = d[kind].get(a["id"])
    if not target:
        raise ToolFailure(f"No saved {kind} {a['id']}.")
    ops = [{"kind": "request", "id": r["id"], "value": None} for r in d["request"].values() if kind == "folder" and r.get("folderId") == a["id"]]
    ops.append({"kind": kind, "id": a["id"], "value": None})
    out = await change("devvy_request_delete", "requests", f'Deleted {kind} "{target.get("name")}"', ops)
    return {"deleted": {"kind": kind, "id": a["id"], "requests": len(ops) - (1 if kind == "folder" else 0)}, "undo_id": out["undo_id"]}


# ---------------------------------------------------------------------------------------------
# Environments and variables (never a secret value)
# ---------------------------------------------------------------------------------------------

def _filled_secret(v: Optional[Dict[str, Any]]) -> bool:
    """A secret that holds a value (or points at one kept in the keychain)."""
    return bool(v and v.get("secret") and (v.get("sid") or v.get("stored") or v.get("value")))


async def _variables_data() -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    rows = await owner_for("variables").list("variables")
    envs = [r["value"] for r in rows if r.get("kind") == "env" and isinstance(r.get("value"), dict)]
    vars_ = {r["id"]: r["value"] for r in rows if r.get("kind") == "var" and isinstance(r.get("value"), dict)}
    return envs, vars_


def _find_env(envs: List[Dict[str, Any]], ref: str) -> Optional[Dict[str, Any]]:
    return next((e for e in envs if e.get("id") == ref), None) or next((e for e in envs if str(e.get("name", "")).lower() == ref.lower()), None)


def _var_view(v: Dict[str, Any]) -> Dict[str, Any]:
    if v.get("secret"):
        return {"key": v.get("key"), "secret": True, "value": M.HIDDEN if _filled_secret(v) else "", "filled": _filled_secret(v)}
    return M.redact({"key": v.get("key"), "value": v.get("value", "")})


@tool("devvy_variables", "Read environments and variables",
      "List the user's Devvy environments and their variables ({{name}} in requests, tools and workflows). Secret variables "
      "are listed by name only: their values never leave Devvy. Values whose names look like credentials are hidden too.",
      {"properties": {"environment": _str(100, description="Only this environment (id or name).")}}, read_only=True, idempotent=True)
async def variables_read(a: Dict[str, Any]) -> Any:
    envs, vars_ = await _variables_data()
    if a.get("environment"):
        e = _find_env(envs, a["environment"])
        if not e:
            raise ToolFailure(f"No environment {a['environment']}.")
        envs = [e]
    return {"environments": [{"id": e.get("id"), "name": e.get("name"), "active": e.get("active") is True,
                              "variables": [_var_view(v) for k, v in vars_.items() if k.split("/", 1)[0] == e.get("id")]} for e in envs]}


@tool("devvy_variable_set", "Set a variable",
      "Set a variable in one of the user's Devvy environments, creating the environment when create_environment is true. "
      "For a credential, set secret: true with no value: Devvy adds an empty secret that the user fills in in Devvy's "
      "Variables, and its value never reaches you. Secrets that hold a value cannot be changed here." + _area_note("variables"),
      {"properties": {
          "environment": _str(100, description="Environment id or name."),
          "key": _str(100, pattern=VAR_KEY, description="The variable's name, used as {{name}}."),
          "value": _str(64 * 1024, description="The value (not for secrets)."),
          "secret": {"type": "boolean", "default": False, "description": "Add an empty secret for the user to fill in."},
          "create_environment": {"type": "boolean", "default": False},
      }, "required": ["environment", "key"]}, idempotent=True)
async def variable_set(a: Dict[str, Any]) -> Any:
    envs, vars_ = await _variables_data()
    env = _find_env(envs, a["environment"])
    ops: List[Op] = []
    if not env:
        if a.get("create_environment") is not True:
            raise ToolFailure(f'No environment "{a["environment"]}". Set create_environment: true to create it.')
        name = a["environment"].strip()[:100]
        if not name:
            raise ToolFailure("The environment needs a name.")
        env = {"id": secrets.token_hex(4), "name": name}
        ops.append({"kind": "env", "id": env["id"], "value": env})
    vid = f'{env["id"]}/{a["key"]}'
    cur = vars_.get(vid)
    if a.get("secret"):
        if "value" in a and a["value"] != "":
            raise ToolFailure("Secrets are filled in by the user in Devvy, never by AI tools: leave value out.")
        if cur and (cur.get("secret") or cur.get("value")):
            raise ToolFailure(f"{a['key']} already exists. A secret is only added as a new, empty variable.")
        new = {"key": a["key"], "value": "", "secret": True}
    else:
        if _filled_secret(cur) or (cur and cur.get("secret")):
            raise ToolFailure(f"{a['key']} is a secret variable: the user changes it in Devvy's Variables.")
        if "value" not in a:
            raise ToolFailure("Give the value.")
        new = {**(cur or {}), "key": a["key"], "value": a["value"]}
        new.pop("secret", None)
    ops.append({"kind": "var", "id": vid, "value": new})
    what = "empty secret" if a.get("secret") else "variable"
    out = await change("devvy_variable_set", "variables", f'Set {what} {a["key"]} in "{env["name"]}"', ops)
    return {"environment": {"id": env["id"], "name": env["name"]}, "variable": _var_view(out["records"][-1] or new), "undo_id": out["undo_id"],
            **({"note": "The user fills in the secret's value in Devvy's Variables."} if a.get("secret") else {})}


@tool("devvy_variable_delete", "Delete a variable or environment",
      "Delete a variable from an environment, or (without key) a whole environment. Secrets that hold a value are not "
      "deleted here: the user deletes those in Devvy. Needs confirm: true." + _area_note("variables"),
      {"properties": {"environment": _str(100), "key": _str(100, pattern=VAR_KEY), "confirm": CONFIRM},
       "required": ["environment", "confirm"]}, destructive=True, idempotent=True)
async def variable_delete(a: Dict[str, Any]) -> Any:
    _need_confirm(a)
    envs, vars_ = await _variables_data()
    env = _find_env(envs, a["environment"])
    if not env:
        raise ToolFailure(f"No environment {a['environment']}.")
    mine = {k: v for k, v in vars_.items() if k.split("/", 1)[0] == env["id"]}
    if a.get("key"):
        vid = f'{env["id"]}/{a["key"]}'
        if vid not in mine:
            raise ToolFailure(f"No variable {a['key']} in {env['name']}.")
        targets = {vid: mine[vid]}
    else:
        if len(envs) <= 1:
            raise ToolFailure("This is the only environment; Devvy keeps at least one.")
        targets = mine
    filled = [v.get("key") for v in targets.values() if _filled_secret(v)]
    if filled:
        raise ToolFailure(f"{', '.join(filled)} {'is a secret' if len(filled) == 1 else 'are secrets'} with a value: the user deletes "
                          f"{'it' if len(filled) == 1 else 'them'} in Devvy's Variables.")
    ops: List[Op] = [{"kind": "var", "id": k, "value": None} for k in targets]
    if not a.get("key"):
        ops.append({"kind": "env", "id": env["id"], "value": None})
    out = await change("devvy_variable_delete", "variables",
                       f'Deleted {"variable " + a["key"] + " from" if a.get("key") else "environment"} "{env["name"]}"', ops)
    return {"deleted": {"environment": env["name"], "variables": len(targets), "environment_deleted": not a.get("key")}, "undo_id": out["undo_id"]}


# ---------------------------------------------------------------------------------------------
# Workflows, checked against the app's model (studio/src/workflows/model.ts and format.ts)
# ---------------------------------------------------------------------------------------------

# studio/src/workflows/steps/index.ts STEP_KINDS (tests/test_ai_author.py keeps the two in step).
WORKFLOW_STEP_KINDS = (
    "input", "output", "value", "http", "saved-request", "js", "python", "shell", "ai", "ssh", "ssh-file",
    "pick", "filter", "map", "sort", "dedupe", "join", "split", "merge-json", "parse", "stringify", "to-table", "zip",
    "if", "switch", "expect", "foreach", "merge", "delay", "stop", "workflow", "tool",
)
STEP_ID = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,39}$")  # model.ts STEP_ID, at most 40 (format.ts)
PORT = {"type": "object", "additionalProperties": False, "required": ["step", "port"],
        "properties": {"step": _str(40), "port": _str(80)}}
POS = {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}}}
STEP_SCHEMA: Dict[str, Any] = {"type": "object", "additionalProperties": False, "required": ["id", "kind"], "properties": {
    "id": _str(40, pattern=STEP_ID.pattern), "kind": {"type": "string", "enum": list(WORKFLOW_STEP_KINDS)},
    "name": _str(80), "settings": {"type": "object"}, "inputs": {"type": "object"}, "position": POS,
    "retry": {"type": "object", "additionalProperties": False, "properties": {
        "attempts": {"type": "integer", "minimum": 1, "maximum": 10}, "delayMs": {"type": "number", "minimum": 0, "maximum": 3_600_000},
        "backoff": {"type": "number", "minimum": 1, "maximum": 10}}},
    "onError": {"type": "string", "enum": ["stop", "continue", "branch"]},
    "timeoutMs": {"type": "number", "minimum": 1, "maximum": 86_400_000},
    "disabled": {"type": "boolean"},
    "learned": {"type": "array", "maxItems": 50, "items": {"type": "object"}},
    "body": {"type": "object"},
}}
GRAPH_PROPS: Dict[str, Any] = {
    "steps": {"type": "array", "maxItems": 300, "items": STEP_SCHEMA},
    "edges": {"type": "array", "maxItems": 2000, "items": {"type": "object", "additionalProperties": False, "required": ["from", "to"],
                                                          "properties": {"id": _str(60), "from": PORT, "to": PORT}}},
    "notes": {"type": "array", "maxItems": 200, "items": {"type": "object", "additionalProperties": False, "properties": {
        "id": _str(60), "text": _str(5000), "position": POS, "color": _str(40)}}},
}
WORKFLOW_SCHEMA: Dict[str, Any] = {"type": "object", "additionalProperties": False, "required": ["name", "steps"], "properties": {
    "id": _str(60, pattern=ITEM_ID), "name": _str(100), "description": _str(1000),
    "concurrency": {"type": "integer", "minimum": 1, "maximum": 16}, "template": _str(100), **GRAPH_PROPS,
}}


def _check_graph(g: Dict[str, Any], where: str, depth: int = 0) -> None:
    if depth > 5:
        raise ToolFailure("Loops are nested too deeply.")
    M.check({"type": "object", "additionalProperties": False, "required": ["steps"], "properties": GRAPH_PROPS}, g, where)
    ids = [s["id"] for s in g["steps"]]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        raise ToolFailure(f"{where}: step ids must be unique ({', '.join(sorted(dup))}).")
    for s in g["steps"]:
        if "body" in s:
            if s["kind"] != "foreach":
                raise ToolFailure(f"{where}: only foreach steps have a body (step {s['id']}).")
            _check_graph(s["body"], f"the loop body of {s['id']}", depth + 1)
        if s["kind"] == "tool" and not isinstance((s.get("settings") or {}).get("tool"), str):
            raise ToolFailure(f"{where}: tool step {s['id']} needs settings.tool (a tool id from devvy_list_tools).")
        if s["kind"] == "workflow" and not isinstance((s.get("settings") or {}).get("workflow"), str):
            raise ToolFailure(f"{where}: workflow step {s['id']} needs settings.workflow (a workflow id).")
        _size(s, f"Step {s['id']}", 512 * 1024)
    known = set(ids)
    nxt: Dict[str, List[str]] = {i: [] for i in ids}
    for e in g.get("edges", []):
        for end in ("from", "to"):
            if e[end]["step"] not in known:
                raise ToolFailure(f"{where}: an edge goes {end} step {e[end]['step']}, which is not in the workflow.")
        nxt[e["from"]["step"]].append(e["to"]["step"])
    # The model is a directed acyclic graph (model.ts).
    state: Dict[str, int] = {}

    def visit(n: str) -> None:
        state[n] = 1
        for m in nxt[n]:
            if state.get(m) == 1:
                raise ToolFailure(f"{where}: the edges make a cycle through step {m}; a workflow is a graph without cycles.")
            if not state.get(m):
                visit(m)
        state[n] = 2
    for n in ids:
        if not state.get(n):
            visit(n)


def normalize_workflow(w: Dict[str, Any], old: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Check a workflow from the AI and make it the record the app stores (format.ts readGraph)."""
    M.check(WORKFLOW_SCHEMA, w, "workflow")
    _check_graph({k: w[k] for k in ("steps", "edges", "notes") if k in w}, f'workflow "{w["name"]}"')

    def graph(g):
        steps = []
        for s in g["steps"]:
            st = {"id": s["id"], "kind": s["kind"], "name": s.get("name") or s["id"], "settings": s.get("settings") or {},
                  "inputs": s.get("inputs") or {}, "position": {"x": float((s.get("position") or {}).get("x") or 0), "y": float((s.get("position") or {}).get("y") or 0)}}
            for k in ("retry", "onError", "timeoutMs", "disabled", "learned"):
                if k in s:
                    st[k] = s[k]
            if "body" in s:
                st["body"] = graph(s["body"])
            steps.append(st)
        edges = [{"id": e.get("id") or f"e_{secrets.token_hex(4)}", "from": e["from"], "to": e["to"]} for e in g.get("edges", [])]
        notes = [{"id": n.get("id") or f"n_{secrets.token_hex(4)}", "text": n.get("text", ""), "position": n.get("position") or {"x": 0, "y": 0},
                  **({"color": n["color"]} if n.get("color") else {})} for n in g.get("notes", [])]
        return {"steps": steps, "edges": edges, "notes": notes}

    now = _ms()
    rec = {**graph(w), "id": (old or {}).get("id") or w.get("id") or f"wf_{secrets.token_hex(4)}", "name": w["name"].strip() or "Untitled workflow",
           "description": w.get("description", (old or {}).get("description", "")), "concurrency": w.get("concurrency", (old or {}).get("concurrency", 4)),
           "createdAt": (old or {}).get("createdAt", now), "updatedAt": now,
           # Made or changed by an AI: the app asks the user to look at it (format.ts, as after an import).
           "needsReview": True}
    if w.get("template") or (old or {}).get("template"):
        rec["template"] = w.get("template") or old["template"]
    # Device permission: never granted by the AI; a change keeps what the user set.
    if (old or {}).get("allowSecrets") is True:
        rec["allowSecrets"] = True
    _size(rec, "The workflow")
    return rec


def _wf_view(w: Dict[str, Any]) -> Dict[str, Any]:
    return M.redact({k: v for k, v in w.items() if k not in ("allowSecrets",)})


@tool("devvy_workflows", "Read saved workflows",
      "List the user's saved Devvy workflows (id, name, description, inputs), or read one by id: its steps (each with "
      "id, kind, name, settings and inputs), edges and notes, in the form devvy_workflow_save takes. Values that look "
      "like credentials are hidden.",
      {"properties": {"id": _str(60, pattern=ITEM_ID)}}, read_only=True, idempotent=True)
async def workflows_read(a: Dict[str, Any]) -> Any:
    rows = await owner_for("workflows").list("workflows")
    wfs = [r["value"] for r in rows if r.get("kind") == "workflow" and isinstance(r.get("value"), dict)]
    if a.get("id"):
        w = next((x for x in wfs if x.get("id") == a["id"]), None)
        if not w:
            raise ToolFailure("Workflow not found.")
        return _wf_view(w)
    return {"workflows": [{"id": w.get("id"), "name": w.get("name"), "description": w.get("description"), "steps": len(w.get("steps") or []),
                           "inputs": M._wf_inputs(w)} for w in wfs],
            "step_kinds": list(WORKFLOW_STEP_KINDS)}


@tool("devvy_workflow_save", "Save a workflow",
      "Create or replace a Devvy workflow. Give the whole workflow: name, steps (id: a name used in {{steps.<id>.output}}, "
      "kind, name, settings, inputs, position), edges ({from: {step, port}, to: {step, port}}) and notes. With an id of a "
      "saved workflow it replaces that one; read it first with devvy_workflows. Checked against Devvy's workflow model "
      "(step kinds, unique step ids, edges between known steps, no cycles); the user is asked to review it in Devvy."
      + _area_note("workflows"),
      {"properties": {"workflow": WORKFLOW_SCHEMA}, "required": ["workflow"]}, idempotent=True)
async def workflow_save(a: Dict[str, Any]) -> Any:
    w = a["workflow"]
    old = None
    if w.get("id"):
        old = await owner_for("workflows").get("workflows", "workflow", w["id"])
    rec = normalize_workflow(w, old)
    out = await change("devvy_workflow_save", "workflows", f'{"Changed" if old else "Created"} workflow "{rec["name"]}"',
                       [{"kind": "workflow", "id": rec["id"], "value": rec}])
    return {"workflow": {"id": rec["id"], "name": rec["name"], "steps": len(rec["steps"]), "needs_review": True}, "undo_id": out["undo_id"]}


@tool("devvy_workflow_delete", "Delete a workflow",
      "Delete one of the user's saved workflows. Needs confirm: true." + _area_note("workflows"),
      {"properties": {"id": _str(60, pattern=ITEM_ID), "confirm": CONFIRM}, "required": ["id", "confirm"]},
      destructive=True, idempotent=True)
async def workflow_delete(a: Dict[str, Any]) -> Any:
    _need_confirm(a)
    old = await owner_for("workflows").get("workflows", "workflow", a["id"])
    if not old:
        raise ToolFailure("Workflow not found.")
    out = await change("devvy_workflow_delete", "workflows", f'Deleted workflow "{old.get("name")}"', [{"kind": "workflow", "id": a["id"], "value": None}])
    return {"deleted": a["id"], "undo_id": out["undo_id"]}


# ---------------------------------------------------------------------------------------------
# Mock APIs: thin wrappers over the engine's mock routes (studio/mock_routes.py)
# ---------------------------------------------------------------------------------------------

def _mock_record(m: Dict[str, Any]) -> Dict[str, Any]:
    """What the mock routes take back (PUT/POST), as the routes give it."""
    return {k: m.get(k) for k in ("name", "endpoints", "routes", "env", "settings", "enabled", "expires_at") if k in m}


@tool("devvy_mock_update", "Change a mock API",
      "Change one of the user's local mock APIs (from devvy_mock_list): its name, its endpoints (the whole list, replacing "
      "the old one; or `routes`, as for devvy_mock_create), or turn it on or off. Its URL stays the same." + _area_note("mocks"),
      {"properties": {"id": {"type": "string", "pattern": "^[0-9a-f]{20}$"}, "name": _str(120),
                      "endpoints": {"type": "array", "items": M.ENDPOINT_SCHEMA, "minItems": 1, "maxItems": 50},
                      "routes": {"type": "array", "items": M.ROUTE_SCHEMA, "minItems": 1, "maxItems": 50},
                      "enabled": {"type": "boolean"}}, "required": ["id"]}, idempotent=True)
async def mock_update(a: Dict[str, Any]) -> Any:
    old = await ENGINE.get("mocks", "mock", a["id"])
    if not old:
        raise ToolFailure("No such mock (devvy_mock_list lists them).")
    rec = {**old, **{k: a[k] for k in ("name", "endpoints", "routes", "enabled") if k in a}}
    # New endpoints replace the routes the Mock API made of the old ones, and the other way round.
    if "endpoints" in a:
        rec.pop("routes", None)
    elif "routes" in a:
        rec.pop("endpoints", None)
    out = await change("devvy_mock_update", "mocks", f'Changed mock API "{rec.get("name")}"', [{"kind": "mock", "id": a["id"], "value": rec}])
    r = await M.engine_call("GET", "/api/studio/mock/_manage/mocks")
    m = next((x for x in r.json().get("mocks", []) if x["id"] == a["id"]), None)
    return {**(M._mock_view(m) if m else {"id": a["id"]}), "undo_id": out["undo_id"]}


async def mock_create_recorded(body: Dict[str, Any]) -> Dict[str, Any]:
    """devvy_mock_create (mcp_server.py): the engine names the new mock, so it is made first and recorded as made."""
    r = await M.engine_call("POST", "/api/studio/mock/_manage/mocks", json=body)
    m = r.json()
    if body.get("routes") and not m.get("routes"):
        # An engine whose Mock API has no response rules yet ignores routes: say so, keep nothing.
        await M.engine_call("DELETE", f"/api/studio/mock/_manage/mocks/{m['id']}")
        raise ToolFailure("This version of Devvy's Mock API has no response rules: give endpoints (one response each) instead of routes.")
    entry = {"id": secrets.token_hex(6), "at": time.time(), "tool": "devvy_mock_create", "area": "mocks", "owner": "engine",
             "summary": f'Created mock API "{m.get("name")}"', "ops": [{"kind": "mock", "id": m["id"], "before": None, "after": _mock_record(m)}]}
    async with _journal_lock:
        entries = await asyncio.to_thread(_journal)
        entries.append(entry)
        await asyncio.to_thread(_save_journal, entries)
    return {**M._mock_view(m), "undo_id": entry["id"]}


async def mock_delete_recorded(mock_id: str) -> Dict[str, Any]:
    old = await ENGINE.get("mocks", "mock", mock_id)
    if not old:
        raise ToolFailure("No such mock.")
    out = await change("devvy_mock_delete", "mocks", f'Deleted mock API "{old.get("name")}"', [{"kind": "mock", "id": mock_id, "value": None}])
    return {"deleted": mock_id, "undo_id": out["undo_id"], "note": "Undo brings the mock back under a new URL."}


# ---------------------------------------------------------------------------------------------
# My tools (the Tool Builder: studio/src/state/store.ts UserToolDef)
# ---------------------------------------------------------------------------------------------

LANGS = ["text", "json", "yaml", "xml", "csv", "html", "markdown", "javascript", "typescript", "sql", "python", "css"]
MY_TOOL_OPTION = {"type": "object", "additionalProperties": False, "required": ["id", "label", "kind"], "properties": {
    "id": _str(60, pattern=r"[A-Za-z_][A-Za-z0-9_]{0,59}"), "label": _str(120), "kind": {"type": "string", "enum": ["text", "number", "toggle"]},
    "default": _str(2000)}}


def _my_tool_view(t: Dict[str, Any], full: bool = False) -> Dict[str, Any]:
    base = {"id": t.get("id"), "name": t.get("name"), "kind": t.get("kind") or "script", "description": t.get("description", "")}
    if not full:
        return base
    return M.redact({**base, **{k: t.get(k) for k in ("inputLanguage", "outputLanguage", "options", "code", "http", "webapp") if k in t}})


@tool("devvy_my_tools", "Read My tools",
      "List the tools the user made in Devvy's Tool Builder (My tools), or read one by id: its kind (script, http or "
      "webapp), code or HTTP request, and options.",
      {"properties": {"id": _str(120, pattern=MY_TOOL_ID)}}, read_only=True, idempotent=True)
async def my_tools_read(a: Dict[str, Any]) -> Any:
    rows = await owner_for("my_tools").list("my_tools")
    tools = [r["value"] for r in rows if r.get("kind") == "tool" and isinstance(r.get("value"), dict)]
    if a.get("id"):
        t = next((x for x in tools if x.get("id") == a["id"]), None)
        if not t:
            raise ToolFailure("No such tool in My tools.")
        return _my_tool_view(t, True)
    return {"tools": [_my_tool_view(t) for t in tools]}


@tool("devvy_my_tool_save", "Save a tool to My tools",
      "Create or change a tool in the user's My tools (Devvy's Tool Builder). kind script: JavaScript in `code` that "
      "receives (input, options) and returns the output, run in Devvy's sandbox. kind http: a request to the user's own "
      "service (url, method, headers, body; {{input}}, {{options.id}} and {{variables}} in them). kind webapp: a page "
      "shown in a sandboxed frame. The user grants network or secret access in Devvy; AI tools cannot." + _area_note("my_tools"),
      {"properties": {
          "id": _str(120, pattern=MY_TOOL_ID, description="To change an existing tool."),
          "name": _str(120), "description": _str(2000),
          "kind": {"type": "string", "enum": ["script", "http", "webapp"]},
          "input_language": {"type": "string", "enum": LANGS}, "output_language": {"type": "string", "enum": LANGS},
          "options": {"type": "array", "maxItems": 30, "items": MY_TOOL_OPTION},
          "code": _str(512 * 1024),
          "http": {"type": "object", "additionalProperties": False, "required": ["url"], "properties": {
              "method": {"type": "string", "enum": METHODS}, "url": _str(8192),
              "headers": {"type": "object", "additionalProperties": _str(8192), "maxProperties": 50},
              "body": _str(256 * 1024), "timeout_seconds": {"type": "integer", "minimum": 1, "maximum": 300},
              "response_path": _str(500), "transform": _str(256 * 1024)}},
          "webapp": {"type": "object", "additionalProperties": False, "required": ["url"], "properties": {
              "url": _str(4096), "bridge": {"type": "boolean"}}},
      }}, idempotent=False)
async def my_tool_save(a: Dict[str, Any]) -> Any:
    old = None
    if a.get("id"):
        old = await owner_for("my_tools").get("my_tools", "tool", a["id"])
        if not old:
            raise ToolFailure(f"No tool {a['id']} in My tools.")
    t: Dict[str, Any] = dict(old) if old else {"id": f"user-{secrets.token_hex(4)}", "name": "", "description": "", "kind": "script",
                                               "inputLanguage": "text", "outputLanguage": "text", "options": [], "code": ""}
    for src, dst in (("name", "name"), ("description", "description"), ("kind", "kind"), ("input_language", "inputLanguage"),
                     ("output_language", "outputLanguage"), ("options", "options"), ("code", "code")):
        if src in a:
            t[dst] = a[src]
    if "http" in a:
        h = a["http"]
        t["http"] = {"method": h.get("method", "GET"), "url": h["url"], "headers": [{"name": k, "value": v} for k, v in (h.get("headers") or {}).items()],
                     "body": h.get("body", ""), "timeoutSeconds": h.get("timeout_seconds", 30),
                     **({"responsePath": h["response_path"]} if h.get("response_path") else {}), **({"transform": h["transform"]} if h.get("transform") else {})}
    if "webapp" in a:
        t["webapp"] = {"url": a["webapp"]["url"], "bridge": a["webapp"].get("bridge", False)}
    if not (t.get("name") or "").strip():
        raise ToolFailure("A tool needs a name.")
    kind = t.get("kind") or "script"
    if kind == "script" and not (t.get("code") or "").strip():
        raise ToolFailure("A script tool needs code: function body or `(input, options) => ...` returning the output.")
    if kind == "http":
        if not t.get("http"):
            raise ToolFailure("An http tool needs http: {url, method, ...}.")
        if not re.match(r"^(https?://|\{\{)", t["http"]["url"].strip(), re.I):
            raise ToolFailure("The tool's url must start with http://, https:// or a {{variable}}.")
        t["code"] = ""
    if kind == "webapp":
        url = (t.get("webapp") or {}).get("url", "")
        if not re.match(r"^(https://|http://(localhost|127\.0\.0\.1)(:\d+)?(/|$))", url, re.I):
            raise ToolFailure("A web app tool's url must be https://, or http://localhost or 127.0.0.1.")
        t["code"] = ""
    ids = {o["id"] for o in t.get("options") or []}
    if len(ids) != len(t.get("options") or []):
        raise ToolFailure("Option ids must be unique.")
    # Device permissions stay as the user set them (the extension keeps them too).
    for k in ("allowSecrets", "allowNetwork"):
        t.pop(k, None)
    out = await change("devvy_my_tool_save", "my_tools", f'{"Changed" if old else "Created"} tool "{t["name"]}" in My tools',
                       [{"kind": "tool", "id": t["id"], "value": t}])
    return {"tool": _my_tool_view(out["records"][0] or t), "undo_id": out["undo_id"]}


@tool("devvy_my_tool_delete", "Delete a tool from My tools",
      "Delete one of the user's own tools from My tools. Needs confirm: true." + _area_note("my_tools"),
      {"properties": {"id": _str(120, pattern=MY_TOOL_ID), "confirm": CONFIRM}, "required": ["id", "confirm"]},
      destructive=True, idempotent=True)
async def my_tool_delete(a: Dict[str, Any]) -> Any:
    _need_confirm(a)
    old = await owner_for("my_tools").get("my_tools", "tool", a["id"])
    if not old:
        raise ToolFailure(f"No tool {a['id']} in My tools.")
    out = await change("devvy_my_tool_delete", "my_tools", f'Deleted tool "{old.get("name")}" from My tools', [{"kind": "tool", "id": a["id"], "value": None}])
    return {"deleted": a["id"], "undo_id": out["undo_id"]}


# ---------------------------------------------------------------------------------------------
# Control: tabs in VS Code, running saved requests, status
# ---------------------------------------------------------------------------------------------

async def _ui(action: str, params: Dict[str, Any]) -> Any:
    if not ai_host.connected():
        raise ToolFailure("Opening Devvy tabs needs VS Code with the Devvy extension open (connected to this engine).")
    return await EDITOR._call(action, params)


@tool("devvy_open_tool", "Open a Devvy tool in a tab",
      "Open a Devvy tool in a tab in VS Code for the user, with its inputs and options filled in (it is not run). "
      "`tool` is a tool id from devvy_list_tools (or a screen such as rest-api-tester, workflows, mock-api). `input` "
      "fills the first text input, or `input_path` with a text file's contents (such as a path a Devvy tool returned); "
      "`inputs` fills text inputs by id.",
      {"properties": {"tool": _str(120, pattern=TOOL_SLUG), "input": _str(), "input_path": _str(4096),
                      "inputs": {"type": "object", "additionalProperties": _str(), "maxProperties": 20},
                      "options": {"type": "object", "maxProperties": 50}}, "required": ["tool"]})
async def open_tool(a: Dict[str, Any]) -> Any:
    import ai_output
    params = {k: a[k] for k in ("tool", "input", "inputs", "options") if k in a}
    if a.get("input_path"):
        if a.get("input"):
            raise ToolFailure("Give `input` or `input_path`, not both.")
        params["input"] = ai_output.read_text(a["input_path"], "input file")
    r = await _ui("ui.openTool", params)
    return {"opened": r}


@tool("devvy_open_saved", "Open a saved item in a tab",
      "Open something the user saved in a Devvy tab in VS Code: a Collections item (kind item), a saved API request "
      "(kind request) or a workflow (kind workflow).",
      {"properties": {"kind": {"type": "string", "enum": ["item", "request", "workflow"]}, "id": _str(100, pattern=ITEM_ID)},
       "required": ["kind", "id"]})
async def open_saved(a: Dict[str, Any]) -> Any:
    return {"opened": await _ui("ui.openSaved", {"kind": a["kind"], "id": a["id"]})}


@tool("devvy_show_result", "Show a result in a tab",
      "Show a result to the user in a VS Code tab: text (with a language for highlighting), a file from Devvy's output "
      "folder (a path a Devvy tool returned), or text opened in a Devvy tool (`tool`, for example json-formatter).",
      {"properties": {"title": _str(120), "text": _str(), "language": _str(40, pattern=r"[A-Za-z0-9_+.-]{1,40}"),
                      "path": _str(4096, description="A file in Devvy's output folder."), "tool": _str(120, pattern=TOOL_SLUG)}})
async def show_result(a: Dict[str, Any]) -> Any:
    if not a.get("text") and not a.get("path"):
        raise ToolFailure("Give text or path.")
    params = {k: a[k] for k in ("title", "text", "language", "tool") if k in a}
    if a.get("path"):
        p = Path(a["path"])
        root = (M.data_dir() / "ai-output").resolve()
        try:
            real = p.resolve()
        except OSError:
            raise ToolFailure("No such file.")
        if root not in real.parents or not real.is_file():
            raise ToolFailure("Only files in Devvy's output folder (paths Devvy tools returned) can be shown.")
        params["path"] = str(real)
    return {"shown": await _ui("ui.show", params)}


_TOKEN = re.compile(r"\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}")


@tool("devvy_run_request", "Run a saved API request",
      "Send one of the user's saved HTTP requests (devvy_requests lists them) from this computer and return the status, "
      "headers and body. {{variables}} are filled from the active environment (or `environment`); a request that needs "
      "a secret variable, saved sign-in or scripts is not run here: the user runs it in Devvy. `variables` overrides values "
      "for this run, for example to send it to a mock API instead.",
      {"properties": {"id": _str(100, pattern=ITEM_ID), "environment": _str(100),
                      "variables": {"type": "object", "additionalProperties": _str(8192), "maxProperties": 50,
                                    "description": "Values to use instead of the environment's for this run only, for example {\"baseUrl\": \"<a mock's url>\"}."}},
       "required": ["id"]}, open_world=True)
async def run_request(a: Dict[str, Any]) -> Any:
    d = await _requests_data()
    r = d["request"].get(a["id"])
    if not r:
        raise ToolFailure("Saved request not found (devvy_requests lists them).")
    if (r.get("kind") or "http") != "http":
        raise ToolFailure("Only HTTP requests run here; gRPC, WebSocket and SSE items run in Devvy.")
    s = r.get("request") or {}
    if (s.get("preScript") or "").strip() or (s.get("postScript") or "").strip():
        raise ToolFailure("This request has scripts; the user runs it in Devvy.")
    if s.get("authType", "none") not in ("none", "", None, "inherit"):
        raise ToolFailure("This request signs in with saved credentials, which AI tools cannot use; the user runs it in Devvy.")
    envs, vars_ = await _variables_data()
    env = _find_env(envs, a["environment"]) if a.get("environment") else next((e for e in envs if e.get("active")), envs[0] if envs else None)
    values: Dict[str, Optional[str]] = {}
    if env:
        for k, v in vars_.items():
            if k.split("/", 1)[0] == env.get("id"):
                values[v.get("key")] = None if v.get("secret") else str(v.get("value", ""))
    values.update(a.get("variables") or {})
    missing, secret = set(), set()

    def fill(text: str) -> str:
        def sub(m):
            name = m.group(1)
            if name not in values:
                missing.add(name)
                return m.group(0)
            if values[name] is None:
                secret.add(name)
                return m.group(0)
            return values[name]
        return _TOKEN.sub(sub, text or "")
    rows = lambda key: [x for x in (s.get(key) or []) if isinstance(x, dict) and x.get("key") and x.get("enabled", True)]
    url = fill(s.get("url", ""))
    params = [(fill(x["key"]), fill(str(x.get("value", "")))) for x in rows("params")]
    headers = {fill(x["key"]): fill(str(x.get("value", ""))) for x in rows("headers")}
    bt = s.get("bodyType") or "none"
    body = None
    method = s.get("method") or "GET"
    if method not in ("GET", "HEAD") and bt != "none":
        if bt in ("json", "text", "xml"):
            body = fill(s.get("bodyContent", ""))
            headers.setdefault("Content-Type", {"json": "application/json", "text": "text/plain", "xml": "application/xml"}[bt])
        elif bt == "form":
            from urllib.parse import urlencode
            body = urlencode([(fill(x["key"]), fill(str(x.get("value", "")))) for x in rows("form")])
            headers.setdefault("Content-Type", "application/x-www-form-urlencoded")
        elif bt == "graphql":
            try:
                gv = json.loads(fill(s.get("graphqlVariables") or "{}") or "{}")
            except ValueError:
                gv = {}
            body = json.dumps({"query": fill(s.get("graphqlQuery", "")), "variables": gv, **({"operationName": s["graphqlOperation"]} if s.get("graphqlOperation") else {})})
            headers.setdefault("Content-Type", "application/json")
        else:
            raise ToolFailure(f"Requests with a {bt} body run in Devvy.")
    if secret:
        raise ToolFailure(f"This request uses the secret variable{'s' if len(secret) > 1 else ''} {', '.join(sorted(secret))}, which AI tools "
                          "cannot fill in; the user runs it in Devvy.")
    if missing:
        raise ToolFailure(f"No variable {', '.join(sorted(missing))} in {'environment ' + str(env.get('name')) if env else 'any environment'}.")
    if params:
        from urllib.parse import urlencode
        url += ("&" if "?" in url else "?") + urlencode(params)
    opts = s.get("options") or {}
    res = await M.http_request({"method": method if method in M.TOOLS["devvy_http_request"]["inputSchema"]["properties"]["method"]["enum"] else "GET",
                                "url": url, "headers": headers, "body": body, "timeout": max(1, min(120, int(opts.get("timeout") or 30))),
                                "follow_redirects": opts.get("follow", True) is not False})
    return {"request": {"id": r["id"], "name": r.get("name"), "method": method, "environment": env.get("name") if env else None}, **res}


@tool("devvy_engine_status", "Devvy's status",
      "How Devvy is running on this computer: the engine's version and uptime, whether VS Code with the Devvy extension is "
      "connected (needed to open tabs and to change saved requests, variables and My tools), Node.js for the catalogue "
      "tools, which AI tools the user allowed, which areas AI tools may change, and how many changes can be undone.",
      {"properties": {}}, read_only=True, idempotent=True)
async def engine_status(a: Dict[str, Any]) -> Any:
    s = M.effective_settings()
    out: Dict[str, Any] = {"engine": {"version": M._version(), "uptime_s": round(time.time() - M._state.get("started", time.time()), 1),
                                      "pid": os.getpid(), "url": os.environ.get("DEVVY_ENGINE_URL")},
                           "editor": {"connected": ai_host.connected(), "windows": ai_host.clients()},
                           "ai": {"enabled": s["enabled"], "allowed_tools": s["allow"], "may_change": s["write"],
                                  "read_only": [x for x in AREAS if x not in s["write"]]},
                           "undo": {"changes": len(await asyncio.to_thread(_journal))}}
    try:
        from scheduling.execute import find_node, find_runner
        node = find_node()
        out["node"] = {"ok": bool(node.get("ok")), "version": node.get("version"), "runner": bool(find_runner())}
    except Exception:
        out["node"] = {"ok": False}
    if ai_host.connected():
        try:
            out["editor"]["vscode"] = await ai_host.call("status", {}, timeout=5)
        except Exception:
            pass
    return out
