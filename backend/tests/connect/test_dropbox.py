"""Dropbox connector against a fake Dropbox API v2."""
import httpx
import pytest

from conftest import connect
from connectors.base import BadRequest, Conflict, NotFound, PermissionDenied, RateLimited
from connectors.dropbox import DropboxConnector, api_arg

pytestmark = pytest.mark.anyio


@pytest.fixture
async def dbx(env, cloud):
    await connect(env, cloud, "dropbox")
    return env.oauth.connector("dropbox:dbid:ann")


async def test_list_pages_and_metadata(dbx, cloud):
    cloud.d_add("/Work")
    for i in range(5):
        cloud.d_add(f"/Work/f{i}.csv", b"a,b")
    top = await dbx.list(None)
    assert [(f.name, f.kind) for f in top.items] == [("Work", "folder")]
    page = await dbx.list("/work", page_size=2)
    names = [f.name for f in page.items]
    while page.next:
        page = await dbx.list("/work", page.next)
        names += [f.name for f in page.items]
    assert names == [f"f{i}.csv" for i in range(5)]
    f = await dbx.get("/Work/f0.csv")
    assert f.id.startswith("id:") and f.revision and f.size == 3 and f.parent_id == "/Work"
    assert f.web_url == "https://www.dropbox.com/home/Work?preview=f0.csv"
    assert (await dbx.list(top.items[0].id)).items[0].name == "f0.csv"       # folders can be opened by id too


async def test_search_download(dbx, cloud):
    fid = cloud.d_add("/Budget 2026.xlsx", b"PKxlsx")
    cloud.d_add("/notes.txt", b"n")
    assert [f.name for f in (await dbx.search("budget")).items] == ["Budget 2026.xlsx"]
    data, meta = await dbx.download(fid)
    assert data == b"PKxlsx" and meta.name == "Budget 2026.xlsx" and meta.revision == cloud.d_entries["/budget 2026.xlsx"]["rev"]
    with pytest.raises(NotFound):
        await dbx.download("/nope.txt")


async def test_upload_new_never_overwrites(dbx, cloud):
    f = await dbx.upload(None, "a.txt", b"one")
    assert f.path == "/a.txt" and cloud.d_entries["/a.txt"]["content"] == b"one"
    g = await dbx.upload(None, "a.txt", b"two")
    assert g.name == "a (1).txt" and cloud.d_entries["/a.txt"]["content"] == b"one"
    cloud.d_add("/Sub")
    h = await dbx.upload((await dbx.get("/Sub")).id, "ünï.txt", b"x")          # parent by id, non-ASCII name in the header
    assert h.path == "/Sub/ünï.txt"
    assert api_arg({"path": "/ünï\x7f"}).isascii()
    with pytest.raises(BadRequest):
        await dbx.upload(None, "a/b.txt", b"x")


async def test_folder_names_with_path_separators_are_refused(dbx, cloud):
    for bad in ("a/b", "a\\b", "../x"):
        with pytest.raises(BadRequest):
            await dbx.create_folder(None, bad)
    assert not any(m == "POST" and "create_folder" in u for m, u in cloud.requests)


async def test_update_with_rev_reports_a_conflict(dbx, cloud):
    fid = cloud.d_add("/a.txt", b"one")
    rev = (await dbx.get(fid)).revision
    new = await dbx.update(fid, b"two", if_revision=rev)
    assert cloud.d_entries["/a.txt"]["content"] == b"two" and new.revision != rev
    cloud.d_touch(fid, b"theirs")
    with pytest.raises(Conflict, match="changed in Dropbox") as e:
        await dbx.update(fid, b"three", if_revision=new.revision)
    assert cloud.d_entries["/a.txt"]["content"] == b"theirs" and e.value.current.revision == cloud.d_entries["/a.txt"]["rev"]
    await dbx.update(fid, b"forced")
    assert cloud.d_entries["/a.txt"]["content"] == b"forced"


async def test_large_upload_goes_through_an_upload_session(dbx, cloud):
    dbx.session_threshold, dbx.chunk_size = 1000, 400
    data = bytes(range(250)) * 5                                    # 1250 bytes: start, 2 appends, finish
    f = await dbx.upload(None, "big.bin", data)
    assert cloud.d_entries["/big.bin"]["content"] == data and f.size == 1250
    steps = [u.rsplit("/", 1)[1] for m, u in cloud.requests if "upload_session" in u]
    assert steps == ["start", "append_v2", "append_v2", "finish"]
    fid = f.id
    with pytest.raises(Conflict):
        await dbx.update(fid, data + b"!", if_revision="stale-rev")
    assert cloud.d_entries["/big.bin"]["content"] == data


async def test_a_repeated_part_is_not_sent_twice(dbx, cloud):
    dbx.session_threshold, dbx.chunk_size = 1000, 400
    data = b"k" * 1250
    # The first append succeeds at Dropbox but the reply is lost; the retry learns the correct offset.
    n = {"k": 0}

    def after_first_append(r):
        if r.url.path.endswith("append_v2"):
            n["k"] += 1
            if n["k"] == 1:
                cloud._dropbox(r)                                 # the data does arrive
                return True
        return False
    cloud.fail.append((after_first_append, httpx.Response(502)))
    await dbx.upload(None, "big.bin", data)
    assert cloud.d_entries["/big.bin"]["content"] == data


async def test_folder_rename_delete(dbx, cloud):
    folder = await dbx.create_folder(None, "Team")
    assert folder.kind == "folder" and folder.path == "/Team"
    with pytest.raises(Conflict):
        await dbx.create_folder(None, "Team")
    fid = cloud.d_add("/Team/a.txt", b"x")
    renamed = await dbx.rename(fid, "b.txt")
    assert renamed.path == "/Team/b.txt" and "/team/b.txt" in cloud.d_entries
    await dbx.delete(fid)
    assert "/team/b.txt" not in cloud.d_entries
    with pytest.raises(NotFound):
        await dbx.delete(fid)


async def test_share_links(dbx, cloud):
    fid = cloud.d_add("/a.txt", b"x")
    assert await dbx.share_link(fid) == "https://www.dropbox.com/home?preview=a.txt"
    url = await dbx.share_link(fid, public=True)
    assert url.startswith("https://www.dropbox.com/scl/fi/")
    assert await dbx.share_link(fid, public=True) == url              # an existing link is reused
    cloud.fail.append((lambda r: "sharing/" in r.url.path, httpx.Response(401, json={
        "error_summary": "missing_scope/.", "error": {".tag": "missing_scope", "required_scope": "sharing.write"}})))
    cloud.fail.append((lambda r: "sharing/" in r.url.path, httpx.Response(401, json={
        "error_summary": "missing_scope/.", "error": {".tag": "missing_scope", "required_scope": "sharing.write"}})))
    with pytest.raises(PermissionDenied, match="sharing.write"):
        await dbx.share_link(cloud.d_add("/b.txt", b"x"), public=True)


async def test_rate_limit_backoff(dbx, cloud, env):
    cloud.d_add("/a.txt", b"x")
    limited = lambda r: r.url.path.endswith("get_metadata")   # noqa: E731
    cloud.fail.append((limited, httpx.Response(429, headers={"Retry-After": "3"}, json={"error_summary": "too_many_requests/"})))
    assert (await dbx.get("/a.txt")).name == "a.txt" and env.sleeps == [3]
    for _ in range(6):
        cloud.fail.append((limited, httpx.Response(429, json={"error_summary": "too_many_requests/"})))
    with pytest.raises(RateLimited):
        await dbx.get("/a.txt")


def test_links():
    p = DropboxConnector.parse_link
    assert p("https://www.dropbox.com/home/Work?preview=Budget+2026.xlsx") == "/Work/Budget 2026.xlsx"
    assert p("https://www.dropbox.com/scl/fi/abc/file.xlsx?rlkey=1&dl=0").startswith("link:https://www.dropbox.com/scl/")
    assert p("id:abc") == "id:abc" and p("https://dropbox.com.evil.example/home/x") is None
