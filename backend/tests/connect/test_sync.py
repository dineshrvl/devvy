"""The sync engine: status, pull, push, conflicts and their resolutions, the cell merge, app-held
documents, Google Sheets links, and the failure paths. Every provider is exercised through its fake."""
import base64
from pathlib import Path

import pytest

from conftest import connect
from connectors import workbook as wb
from connectors.base import BadRequest, Conflict, NotFound, NotSupported

pytestmark = pytest.mark.anyio

ACCOUNT = {"google": "google:perm-ann", "microsoft": "microsoft:ms-ann", "dropbox": "dropbox:dbid:ann"}


class Remote:
    """One remote file at one provider, with helpers to look at it and to edit it as somebody else."""

    def __init__(self, cloud, provider, name, content):
        self.cloud, self.provider = cloud, provider
        if provider == "google":
            self.id = cloud.g_add(name, content)
        elif provider == "microsoft":
            self.id = "DRIVE1:" + cloud.m_add(name, content)
        else:
            self.id = cloud.d_add("/" + name, content)

    @property
    def content(self):
        if self.provider == "google":
            return self.cloud.g_files[self.id]["content"]
        if self.provider == "microsoft":
            return self.cloud.m_items[self.id.split(":")[1]]["content"]
        return self.cloud._d_find(self.id)["content"]

    def edit(self, content):
        if self.provider == "google":
            self.cloud.g_touch(self.id, content)
        elif self.provider == "microsoft":
            self.cloud.m_touch(self.id.split(":")[1], content)
        else:
            self.cloud.d_touch(self.id, content)


def book(**cells):
    return wb.to_xlsx({"sheets": [{"name": "S", "cells": {a: (c if isinstance(c, dict) else {"v": c}) for a, c in cells.items()}}]})


def cells_of(data, sheet="S"):
    return {a: c.get("f") or c.get("v") for a, c in wb.sheet_by_name(wb.from_xlsx(data), sheet)["cells"].items()}


@pytest.fixture(params=["google", "microsoft", "dropbox"])
async def linked(request, env, cloud, tmp_path):
    """A text file linked at each provider in turn, freshly pulled."""
    provider = request.param
    await connect(env, cloud, provider)
    remote = Remote(cloud, provider, "notes.txt", b"v1")
    local = tmp_path / "docs" / "notes.txt"
    result = await env.sync.create(account_id=ACCOUNT[provider], local={"kind": "file", "path": str(local)}, initial="pull", remote_id=remote.id)
    assert result["state"] == "linked" and local.read_bytes() == b"v1"
    return env.sync, result["link"]["id"], local, remote


# -- the four states and the three moves -------------------------------------------------------
async def test_status_reports_each_of_the_four_states(linked):
    sync, lid, local, remote = linked
    assert (await sync.status(lid))["state"] == "in_sync"
    local.write_bytes(b"mine")
    s = await sync.status(lid)
    assert (s["state"], s["local_changed"], s["remote_changed"]) == ("local_changes", True, False)
    local.write_bytes(b"v1")
    remote.edit(b"theirs")
    assert (await sync.status(lid))["state"] == "remote_changes"
    local.write_bytes(b"mine")
    s = await sync.status(lid)
    assert s["state"] == "conflict" and s["remote"]["name"] == "notes.txt" and s["link"]["state"] == "conflict"
    assert local.read_bytes() == b"mine" and remote.content == b"theirs"          # looking changes nothing


async def test_sync_pushes_when_only_local_changed(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    r = await sync.sync(lid)
    assert r["state"] == "pushed" and remote.content == b"mine" and r["link"]["last_synced"]
    assert (await sync.status(lid))["state"] == "in_sync"
    assert (await sync.sync(lid))["state"] == "in_sync"
    assert [h["action"] for h in r["link"]["history"]] == ["pushed", "linked"]


async def test_sync_pulls_when_only_remote_changed(linked):
    sync, lid, local, remote = linked
    remote.edit(b"theirs")
    r = await sync.sync(lid)
    assert r["state"] == "pulled" and local.read_bytes() == b"theirs" and (await sync.status(lid))["state"] == "in_sync"


async def test_one_way_sync_leaves_the_other_side_alone(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    assert (await sync.sync(lid, direction="pull"))["state"] == "local_changes" and remote.content == b"v1"
    assert (await sync.sync(lid, direction="push"))["state"] == "pushed"
    remote.edit(b"theirs")
    assert (await sync.sync(lid, direction="push"))["state"] == "remote_changes" and local.read_bytes() == b"mine"
    assert (await sync.sync(lid, direction="pull"))["state"] == "pulled" and local.read_bytes() == b"theirs"
    with pytest.raises(BadRequest):
        await sync.sync(lid, direction="sideways")


# -- conflicts -----------------------------------------------------------------------------------
async def test_a_conflict_overwrites_neither_side(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    remote.edit(b"theirs")
    r = await sync.sync(lid)
    assert r["state"] == "conflict" and r["conflict"]["can_merge"] is False and r["conflict"]["remote_revision"]
    assert local.read_bytes() == b"mine" and remote.content == b"theirs"
    for direction in ("pull", "push"):
        assert (await sync.sync(lid, direction=direction))["state"] == "conflict"
    assert local.read_bytes() == b"mine" and remote.content == b"theirs"
    with pytest.raises(NotSupported):
        await sync.resolve(lid, "merge")
    with pytest.raises(BadRequest):
        await sync.resolve(lid, "pick-for-me")


async def test_keep_local(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    remote.edit(b"theirs")
    c = await sync.sync(lid)
    r = await sync.resolve(lid, "keep_local", remote_revision=c["conflict"]["remote_revision"])
    assert r["state"] == "kept_local" and remote.content == b"mine" and local.read_bytes() == b"mine"
    assert (await sync.status(lid))["state"] == "in_sync"


async def test_keep_remote_backs_up_the_local_version(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    remote.edit(b"theirs")
    r = await sync.resolve(lid, "keep_remote")
    assert r["state"] == "kept_remote" and local.read_bytes() == b"theirs" and remote.content == b"theirs"
    assert Path(r["backup"]).read_bytes() == b"mine"
    assert (await sync.status(lid))["state"] == "in_sync"


async def test_save_local_as_a_copy(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    remote.edit(b"theirs")
    r = await sync.resolve(lid, "save_copy")
    copy = Path(r["copy_path"])
    assert r["state"] == "saved_copy" and copy.parent == local.parent and "conflicted copy" in copy.name and copy.suffix == ".txt"
    assert copy.read_bytes() == b"mine" and local.read_bytes() == b"theirs" and remote.content == b"theirs"


async def test_resolving_against_a_remote_that_changed_again_asks_again(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    remote.edit(b"theirs")
    seen = (await sync.sync(lid))["conflict"]["remote_revision"]
    remote.edit(b"theirs again")
    r = await sync.resolve(lid, "keep_local", remote_revision=seen)
    assert r["state"] == "conflict" and r["conflict"]["stale"] is True and r["conflict"]["remote_revision"] != seen
    assert remote.content == b"theirs again" and local.read_bytes() == b"mine"


async def test_identical_edits_on_both_sides_are_not_a_conflict(linked):
    sync, lid, local, remote = linked
    local.write_bytes(b"same")
    remote.edit(b"same")
    assert (await sync.sync(lid))["state"] == "in_sync" and (await sync.status(lid))["state"] == "in_sync"


async def test_remote_change_between_check_and_write_is_caught(linked, cloud):
    """Somebody saves in the instant between our look at the remote and our upload."""
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    done = {"x": False}

    def sneak(request):
        is_write = request.method in ("PUT", "PATCH", "POST") and any(k in str(request.url) for k in ("/content", "/upload/drive", "files/upload"))
        if is_write and not done["x"] and remote.provider != "google":
            done["x"] = True
            remote.edit(b"sneaked in")
        return False
    cloud.fail.append((sneak, None))
    r = await sync.sync(lid)
    if remote.provider == "google":
        assert r["state"] == "pushed"          # Drive has no precondition header; see atomic_precondition
    else:
        assert r["state"] == "conflict" and remote.content == b"sneaked in" and local.read_bytes() == b"mine"


# -- spreadsheets: cell-level merge ----------------------------------------------------------------
@pytest.fixture(params=["microsoft", "dropbox", "google"])
async def sheet(request, env, cloud, tmp_path):
    provider = request.param
    await connect(env, cloud, provider)
    start = book(A1="name", B1="qty", A2="apple", B2=3, A3="pear", B3=5)
    remote = Remote(cloud, provider, "stock.xlsx", start)
    local = tmp_path / "stock.xlsx"
    r = await env.sync.create(account_id=ACCOUNT[provider], local={"kind": "file", "path": str(local)}, initial="pull", remote_id=remote.id)
    return env.sync, r["link"]["id"], local, remote


async def test_resaving_without_changes_is_not_a_change(sheet):
    sync, lid, local, remote = sheet
    local.write_bytes(wb.to_xlsx(wb.from_xlsx(local.read_bytes())))            # different bytes, same cells
    assert (await sync.status(lid))["state"] == "in_sync"
    remote.edit(wb.to_xlsx(wb.from_xlsx(remote.content)))
    assert (await sync.status(lid))["state"] == "remote_changes"              # a cheap look only sees the new revision
    assert (await sync.status(lid, deep=True))["state"] == "in_sync"          # a deep look reads it and finds the same cells
    assert (await sync.sync(lid))["state"] == "in_sync"


async def test_edits_to_different_cells_merge_automatically(sheet):
    sync, lid, local, remote = sheet
    local.write_bytes(book(A1="name", B1="qty", A2="apple", B2=4, A3="pear", B3=5, A4="fig"))
    remote.edit(book(A1="name", B1="qty", A2="apple", B2=3, A3="pear", B3=6, C1="price"))
    r = await sync.sync(lid)
    assert r["state"] == "merged" and "2 local and 2 cloud" in r["link"]["history"][0]["detail"]
    want = {"A1": "name", "B1": "qty", "C1": "price", "A2": "apple", "B2": 4, "A3": "pear", "B3": 6, "A4": "fig"}
    assert cells_of(local.read_bytes()) == want and cells_of(remote.content) == want
    assert cells_of(Path(r["backup"]).read_bytes())["B2"] == 4 and "C1" not in cells_of(Path(r["backup"]).read_bytes())
    assert (await sync.status(lid))["state"] == "in_sync"


async def test_cells_edited_on_both_sides_are_offered_for_a_choice(sheet):
    sync, lid, local, remote = sheet
    mine = book(A1="name", B1="qty", A2="apple", B2=4, A3="pear", B3=50, A4="fig")
    theirs = book(A1="name", B1="qty", A2="apple", B2=7, A3="pear", B3=60, C1="price")
    local.write_bytes(mine)
    remote.edit(theirs)
    r = await sync.sync(lid)
    m = r["conflict"]["merge"]
    assert r["state"] == "conflict" and r["conflict"]["can_merge"] and (m["auto_local"], m["auto_remote"], m["total"]) == (1, 1, 2)
    assert [(c["id"], c["base"]["v"], c["local"]["v"], c["remote"]["v"]) for c in m["conflicts"]] == [("S!B2", 3, 4, 7), ("S!B3", 5, 50, 60)]
    assert local.read_bytes() == mine and remote.content == theirs            # nothing moved yet
    with pytest.raises(BadRequest, match="1 cells"):
        await sync.resolve(lid, "merge", choices={"S!B2": "local"})
    assert local.read_bytes() == mine and remote.content == theirs
    done = await sync.resolve(lid, "merge", choices={"S!B2": "local", "S!B3": "remote"}, remote_revision=r["conflict"]["remote_revision"])
    want = {"A1": "name", "B1": "qty", "C1": "price", "A2": "apple", "B2": 4, "A3": "pear", "B3": 60, "A4": "fig"}
    assert done["state"] == "merged" and cells_of(local.read_bytes()) == want and cells_of(remote.content) == want
    assert "2 chosen by hand" in done["link"]["history"][0]["detail"] and (await sync.status(lid))["state"] == "in_sync"


async def test_merge_with_a_default_side(sheet):
    sync, lid, local, remote = sheet
    local.write_bytes(book(A1="name", B1="qty", A2="apple", B2=4, A3="pear", B3=5))
    remote.edit(book(A1="name", B1="qty", A2="apple", B2=7, A3="pear", B3=5, A9="extra"))
    assert (await sync.sync(lid))["state"] == "conflict"
    await sync.resolve(lid, "merge", default="remote")
    assert cells_of(local.read_bytes())["B2"] == 7 and cells_of(local.read_bytes())["A9"] == "extra"


async def test_a_spreadsheet_conflict_can_still_take_one_side_whole(sheet):
    sync, lid, local, remote = sheet
    mine = book(A1="mine only")
    local.write_bytes(mine)
    remote.edit(book(A1="theirs only", B5=1))
    assert (await sync.sync(lid))["state"] == "conflict"
    await sync.resolve(lid, "keep_local")
    assert cells_of(remote.content) == {"A1": "mine only"} and local.read_bytes() == mine


async def test_csv_merges_by_cell_too(env, cloud, tmp_path):
    await connect(env, cloud, "dropbox")
    remote = Remote(cloud, "dropbox", "list.csv", b"name,qty\napple,3\npear,5\n")
    local = tmp_path / "list.csv"
    r = await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "file", "path": str(local)}, initial="pull", remote_id=remote.id)
    local.write_bytes(b"name,qty\napple,4\npear,5\n")
    remote.edit(b"name,qty\napple,3\npear,5\nfig,9\n")
    assert (await env.sync.sync(r["link"]["id"]))["state"] == "merged"
    assert local.read_bytes() == remote.content == b"name,qty\napple,4\npear,5\nfig,9\n"


# -- things that go wrong ----------------------------------------------------------------------------
async def test_missing_local_file(linked):
    sync, lid, local, remote = linked
    local.unlink()
    assert (await sync.status(lid))["state"] == "local_missing"
    r = await sync.sync(lid)
    assert r["state"] == "local_missing" and "missing" in r["message"] and remote.content == b"v1"
    restored = await sync.resolve(lid, "keep_remote")
    assert restored["state"] == "kept_remote" and local.read_bytes() == b"v1"


async def test_remote_file_deleted(linked, cloud):
    sync, lid, local, remote = linked
    if remote.provider == "google":
        del cloud.g_files[remote.id]
    elif remote.provider == "microsoft":
        cloud.m_items[remote.id.split(":")[1]]["deleted"] = True
    else:
        del cloud.d_entries["/notes.txt"]
    assert (await sync.status(lid))["state"] == "remote_missing"
    assert (await sync.sync(lid))["state"] == "remote_missing" and local.read_bytes() == b"v1"


async def test_revoked_or_disconnected_account(linked, cloud, env):
    sync, lid, local, remote = linked
    local.write_bytes(b"mine")
    saved = dict(cloud.refresh)
    cloud.refresh.clear()
    cloud.expire_access_tokens()
    env.oauth._access.clear()
    assert (await sync.status(lid))["state"] == "reconnect"
    r = await sync.sync(lid)
    assert r["state"] == "reconnect" and "Connect" in r["message"] and remote.content == b"v1"
    cloud.refresh.update(saved)
    await env.oauth.disconnect(ACCOUNT[remote.provider])
    assert (await sync.status(lid))["state"] == "reconnect" and (await sync.sync(lid))["state"] == "reconnect"
    assert local.read_bytes() == b"mine"


async def test_a_rename_in_the_cloud_is_not_a_content_change(env, cloud, tmp_path):
    await connect(env, cloud, "microsoft")
    iid = cloud.m_add("old.txt", b"v1")
    local = tmp_path / "old.txt"
    lid = (await env.sync.create(account_id=ACCOUNT["microsoft"], local={"kind": "file", "path": str(local)}, initial="pull",
                                 remote_id=f"DRIVE1:{iid}"))["link"]["id"]
    cloud.m_items[iid]["name"] = "new.txt"
    cloud.m_items[iid]["etag"] += 1
    local.write_bytes(b"mine")
    r = await env.sync.sync(lid)
    assert r["state"] == "pushed" and cloud.m_items[iid]["content"] == b"mine" and r["link"]["remote_name"] == "new.txt"


# -- creating links ----------------------------------------------------------------------------------
async def test_link_by_uploading_and_by_replacing(env, cloud, tmp_path):
    await connect(env, cloud, "dropbox")
    local = tmp_path / "plan.txt"
    local.write_bytes(b"plan")
    cloud.d_add("/Team")
    r = await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "file", "path": str(local)}, initial="push", parent_id="/Team")
    assert cloud.d_entries["/team/plan.txt"]["content"] == b"plan" and (await env.sync.status(r["link"]["id"]))["state"] == "in_sync"
    existing = cloud.d_add("/old.txt", b"old")
    r2 = await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "file", "path": str(local)}, initial="push", remote_id=existing)
    assert cloud.d_entries["/old.txt"]["content"] == b"plan" and r2["link"]["remote_name"] == "old.txt"
    assert len(env.sync.links()) == 2


async def test_pull_will_not_replace_an_existing_local_file_unasked(env, cloud, tmp_path):
    await connect(env, cloud, "dropbox")
    rid = cloud.d_add("/a.txt", b"remote")
    local = tmp_path / "a.txt"
    local.write_bytes(b"precious")
    spec = dict(account_id=ACCOUNT["dropbox"], local={"kind": "file", "path": str(local)}, initial="pull", remote_id=rid)
    with pytest.raises(Conflict, match="already exists"):
        await env.sync.create(**spec)
    assert local.read_bytes() == b"precious" and env.sync.links() == []
    assert list((env.tmp / "connect" / "links").iterdir()) == []            # a failed link leaves nothing behind
    await env.sync.create(**spec, overwrite_local=True)
    assert local.read_bytes() == b"remote"
    with pytest.raises(BadRequest):
        await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "file", "path": "relative.txt"}, initial="pull", remote_id=rid)
    with pytest.raises(BadRequest):
        await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "file", "path": str(tmp_path / "f")}, initial="pull",
                              remote_id=cloud.d_add("/Folder"))


async def test_settings_history_and_unlink(linked):
    sync, lid, local, remote = linked
    s = sync.update_settings(lid, paused=True, interval=5, on_save=True)
    assert s["paused"] is True and s["auto"] == {"interval": 30, "on_save": True}      # never more often than every 30 s
    assert sync.update_settings(lid, interval=0)["auto"]["interval"] == 0
    assert sync.get(lid)["history"][0]["action"] == "linked" and "_pending" not in sync.get(lid)
    sync.delete(lid)
    assert sync.links() == [] and local.read_bytes() == b"v1" and remote.content == b"v1"   # unlinking deletes nothing
    with pytest.raises(NotFound):
        await sync.sync(lid)
    with pytest.raises(NotFound):
        sync.get("../../etc")


# -- a document held by the app (what SheetVue uses) -------------------------------------------------
async def test_app_document_pull_is_confirmed_before_it_counts(env, cloud):
    await connect(env, cloud, "microsoft")
    remote = Remote(cloud, "microsoft", "stock.xlsx", book(A1="name", B1=1))
    r = await env.sync.create(account_id=ACCOUNT["microsoft"], local={"kind": "app", "name": "stock.xlsx"}, initial="pull", remote_id=remote.id)
    lid = r["link"]["id"]
    opened = base64.b64decode(r["content_b64"])
    assert cells_of(opened) == {"A1": "name", "B1": 1} and r["pending"]
    assert env.sync.ack(lid, r["pending"])["state"] == "in_sync"
    with pytest.raises(BadRequest):
        env.sync.ack(lid, r["pending"])                                       # only once
    with pytest.raises(BadRequest, match="current content"):
        await env.sync.sync(lid)                                              # the app must send what it holds
    assert (await env.sync.status(lid))["local_changed"] is None              # unknown without the content
    assert (await env.sync.sync(lid, opened))["state"] == "in_sync"

    # The app edits and syncs: pushed.
    edited = book(A1="name", B1=2)
    assert (await env.sync.sync(lid, edited))["state"] == "pushed" and cells_of(remote.content)["B1"] == 2

    # The remote changes; the app is handed the new content but fails to load it (no ack).
    remote.edit(book(A1="name", B1=3))
    pulled = await env.sync.sync(lid, edited)
    assert pulled["state"] == "pulled" and cells_of(base64.b64decode(pulled["content_b64"]))["B1"] == 3
    # Its next sync still holds the old content. That must not be pushed over the newer remote.
    again = await env.sync.sync(lid, edited)
    assert again["state"] == "pulled" and cells_of(remote.content)["B1"] == 3
    env.sync.ack(lid, again["pending"])
    assert (await env.sync.sync(lid, base64.b64decode(again["content_b64"])))["state"] == "in_sync"


async def test_app_document_conflict_copy_and_adopt(env, cloud):
    await connect(env, cloud, "dropbox")
    rid = cloud.d_add("/doc.md", b"# v1")
    rev = cloud.d_entries["/doc.md"]["rev"]
    # The tool opened the file through the file service and adopts it as a link at that revision.
    r = await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "app", "name": "doc.md"}, initial="adopt", remote_id=rid,
                              content=b"# v1", revision=rev)
    lid = r["link"]["id"]
    assert (await env.sync.sync(lid, b"# v1"))["state"] == "in_sync"
    cloud.d_touch(rid, b"# theirs")
    assert (await env.sync.sync(lid, b"# mine"))["state"] == "conflict"
    out = await env.sync.resolve(lid, "save_copy", local_bytes=b"# mine")
    assert base64.b64decode(out["copy_b64"]) == b"# mine" and "conflicted copy" in out["copy_name"] and out["copy_name"].endswith(".md")
    assert base64.b64decode(out["content_b64"]) == b"# theirs"
    env.sync.ack(lid, out["pending"])
    assert (await env.sync.sync(lid, b"# theirs"))["state"] == "in_sync"
    with pytest.raises(BadRequest):
        await env.sync.create(account_id=ACCOUNT["dropbox"], local={"kind": "app", "name": "doc.md"}, initial="adopt", remote_id=rid)


# -- Google Sheets links -------------------------------------------------------------------------------
@pytest.fixture
async def gsheet(env, cloud, tmp_path):
    await connect(env, cloud, "google")
    fid = cloud.s_add("Stock", {"S": {"A1": "name", "B1": "qty", "A2": "apple", "B2": 3, "A3": "=B2*2"}, "Other": {"A1": "untouched"}})
    # Something the workbook model does not carry must survive every sync.
    cloud.g_sheets[fid]["sheets"][0]["cells"][(0, 0)]["userEnteredFormat"] = {"textFormat": {"bold": True}}
    cloud.g_sheets[fid]["sheets"][0]["chart"] = "a chart the model does not carry"
    local = tmp_path / "stock.xlsx"
    r = await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "file", "path": str(local)}, initial="pull", remote_id=fid)
    assert r["link"]["mode"] == "gsheet" and r["link"]["remote_url"].startswith("https://docs.google.com/spreadsheets/")
    return env.sync, r["link"]["id"], local, fid


def rewrite(path, sheet="S", **cells):
    """Edit an .xlsx on disk the way a spreadsheet app would."""
    m = wb.from_xlsx(path.read_bytes())
    target = wb.sheet_by_name(m, sheet)["cells"]
    for addr, v in cells.items():
        if v is None:
            target.pop(addr, None)
        else:
            target[addr] = {**target.get(addr, {}), "v": v} if not str(v).startswith("=") else {"f": v}
            target[addr].pop("f", None) if not str(v).startswith("=") else None
    path.write_bytes(wb.to_xlsx(m))


async def test_google_sheet_is_pulled_as_a_workbook(gsheet, cloud):
    sync, lid, local, fid = gsheet
    m = wb.from_xlsx(local.read_bytes())
    assert [s["name"] for s in m["sheets"]] == ["S", "Other"]
    assert cells_of(local.read_bytes()) == {"A1": "name", "B1": "qty", "A2": "apple", "B2": 3, "A3": "=B2*2"}
    assert m["sheets"][0]["cells"]["A1"]["s"] == {"b": True}
    assert (await sync.status(lid))["state"] == "in_sync" and (await sync.sync(lid))["state"] == "in_sync"


async def test_local_edit_is_written_to_the_sheet_cell_by_cell(gsheet, cloud):
    sync, lid, local, fid = gsheet
    rewrite(local, B2=4, A4="fig")
    before = len(cloud.requests)
    r = await sync.sync(lid)
    assert r["state"] == "pushed" and cloud.s_values(fid, "S") == {"A1": "name", "B1": "qty", "A2": "apple", "B2": 4, "A3": "=B2*2", "A4": "fig"}
    assert len(cloud.requests) > before
    doc = cloud.g_sheets[fid]["sheets"][0]
    assert doc["cells"][(0, 0)]["userEnteredFormat"] == {"textFormat": {"bold": True}} and doc["chart"]      # untouched
    assert cloud.s_values(fid, "Other") == {"A1": "untouched"}
    assert (await sync.status(lid))["state"] == "in_sync"


async def test_remote_edit_is_pulled(gsheet, cloud):
    sync, lid, local, fid = gsheet
    cloud.s_set(fid, "S", "B2", 30)
    assert (await sync.status(lid))["state"] == "remote_changes"
    assert (await sync.sync(lid))["state"] == "pulled" and cells_of(local.read_bytes())["B2"] == 30


async def test_google_sheet_edits_merge_and_conflict(gsheet, cloud):
    sync, lid, local, fid = gsheet
    rewrite(local, B2=4)
    cloud.s_set(fid, "S", "A2", "apples")
    r = await sync.sync(lid)                                       # different cells: merged without asking
    assert r["state"] == "merged" and cloud.s_values(fid, "S")["B2"] == 4 and cells_of(local.read_bytes())["A2"] == "apples"
    assert (await sync.status(lid))["state"] == "in_sync"

    rewrite(local, B2=5)
    cloud.s_set(fid, "S", "B2", 50)
    c = await sync.sync(lid)                                       # the same cell: ask
    assert c["state"] == "conflict" and [(x["id"], x["local"]["v"], x["remote"]["v"]) for x in c["conflict"]["merge"]["conflicts"]] == [("S!B2", 5, 50)]
    assert cloud.s_values(fid, "S")["B2"] == 50 and cells_of(local.read_bytes())["B2"] == 5
    done = await sync.resolve(lid, "merge", choices={"S!B2": "local"}, remote_revision=c["conflict"]["remote_revision"])
    assert done["state"] == "merged" and cloud.s_values(fid, "S")["B2"] == 5 and (await sync.status(lid))["state"] == "in_sync"

    rewrite(local, B2=6)
    cloud.s_set(fid, "S", "B2", 60)
    await sync.resolve(lid, "keep_remote")
    assert cells_of(local.read_bytes())["B2"] == 60
    rewrite(local, B2=7)
    cloud.s_set(fid, "S", "B2", 70)
    await sync.resolve(lid, "keep_local")
    assert cloud.s_values(fid, "S")["B2"] == 7 and (await sync.status(lid))["state"] == "in_sync"


async def test_google_rewriting_formulas_is_not_seen_as_an_edit(gsheet, cloud):
    sync, lid, local, fid = gsheet
    cloud.g_normalise_formulas = True                              # Google stores =b2*2 as =B2*2
    rewrite(local, A5="=sum(b2:b2)")
    assert (await sync.sync(lid))["state"] == "pushed"
    assert (await sync.status(lid))["state"] == "in_sync" and (await sync.sync(lid))["state"] == "in_sync"
    assert cells_of(local.read_bytes())["A5"] == "=sum(b2:b2)"     # the local file was not rewritten


async def test_an_edit_made_during_our_write_is_noticed_next_time(gsheet, cloud):
    sync, lid, local, fid = gsheet
    rewrite(local, B2=4)

    def collaborator(request):
        if request.url.path.endswith(":batchUpdate") and not collaborator.done:
            collaborator.done = True
            cloud._sheets(request)                                 # our write lands...
            cloud.s_set(fid, "S", "A2", "typed meanwhile")         # ...and someone types straight after
            return True
        return False
    collaborator.done = False
    import httpx
    cloud.fail.append((collaborator, httpx.Response(200, json={"spreadsheetId": fid, "replies": []})))
    assert (await sync.sync(lid))["state"] == "pushed"
    assert sync.get(lid)["base_revision"] is None                  # the write could not be confirmed
    assert (await sync.status(lid))["state"] == "remote_changes"
    assert (await sync.sync(lid))["state"] == "pulled"
    assert cells_of(local.read_bytes())["A2"] == "typed meanwhile" and cells_of(local.read_bytes())["B2"] == 4


async def test_a_new_google_sheet_from_xlsx_and_from_csv(env, cloud, tmp_path):
    await connect(env, cloud, "google")
    local = tmp_path / "report.xlsx"
    local.write_bytes(book(A1="Region", B1=1200.5, B2="=B1*2"))
    r = await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "file", "path": str(local)}, initial="push", as_gsheet=True)
    fid = r["link"]["remote_id"]
    assert r["link"]["mode"] == "gsheet" and cloud.g_files[fid]["name"] == "report" and cloud.s_values(fid, "S") == {"A1": "Region", "B1": 1200.5, "B2": "=B1*2"}
    assert (await env.sync.status(r["link"]["id"]))["state"] == "in_sync"

    csv = tmp_path / "list.csv"
    csv.write_bytes(b"name,qty\napple,3\n")
    r2 = await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "file", "path": str(csv)}, initial="push", as_gsheet=True)
    fid2 = r2["link"]["remote_id"]
    assert cloud.s_values(fid2, "Sheet1") == {"A1": "name", "B1": "qty", "A2": "apple", "B2": 3}     # 3 is a number, not text
    assert (await env.sync.status(r2["link"]["id"]))["state"] == "in_sync"
    with pytest.raises(NotSupported):
        await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "app", "name": "x.pdf"}, initial="push", as_gsheet=True, content=b"%PDF")


async def test_csv_linked_to_one_sheet_of_a_google_spreadsheet(env, cloud, tmp_path):
    await connect(env, cloud, "google")
    fid = cloud.s_add("Book", {"Prices": {"A1": "item", "B1": "price", "A2": "tea", "B2": 2.5}, "Other": {"A1": "keep"}})
    cloud.g_sheets[fid]["sheets"][0]["cells"][(1, 1)]["userEnteredFormat"] = {"numberFormat": {"type": "CURRENCY", "pattern": "$0.00"}}
    local = tmp_path / "prices.csv"
    r = await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "file", "path": str(local)}, initial="pull", remote_id=fid)
    lid = r["link"]["id"]
    assert r["link"]["sheet"] == "Prices" and local.read_bytes() == b"item,price\ntea,2.5\n"
    assert (await env.sync.status(lid))["state"] == "in_sync"
    local.write_bytes(b"item,price\ntea,3\ncoffee,4.25\n")
    assert (await env.sync.sync(lid))["state"] == "pushed"
    assert cloud.s_values(fid, "Prices") == {"A1": "item", "B1": "price", "A2": "tea", "B2": 3.0, "A3": "coffee", "B3": 4.25}
    assert cloud.g_sheets[fid]["sheets"][0]["cells"][(1, 1)]["userEnteredFormat"]["numberFormat"]["pattern"] == "$0.00"   # format kept
    assert cloud.s_values(fid, "Other") == {"A1": "keep"} and len(cloud.g_sheets[fid]["sheets"]) == 2
    cloud.s_set(fid, "Prices", "A2", "green tea")
    assert (await env.sync.sync(lid))["state"] == "pulled" and local.read_bytes() == b"item,price\ngreen tea,3\ncoffee,4.25\n"
    cloud.s_set(fid, "Other", "A1", "changed elsewhere")           # another sheet changing is not our change
    assert (await env.sync.sync(lid))["state"] == "in_sync"


async def test_docs_and_slides_cannot_be_linked(env, cloud, tmp_path):
    await connect(env, cloud, "google")
    doc = cloud.g_add("Notes", mime="application/vnd.google-apps.document")
    with pytest.raises(NotSupported, match="not kept in sync"):
        await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "file", "path": str(tmp_path / "n.docx")}, initial="pull", remote_id=doc)
    sheet = cloud.s_add("S")
    with pytest.raises(NotSupported):
        await env.sync.create(account_id=ACCOUNT["google"], local={"kind": "file", "path": str(tmp_path / "n.pdf")}, initial="pull", remote_id=sheet)
