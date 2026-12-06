"""OneDrive / SharePoint connector against a fake Microsoft Graph."""
import httpx
import pytest

from conftest import connect
from connectors.base import BadRequest, Conflict, ConnectorError, NotFound, NotSupported, PermissionDenied
from connectors.microsoft import MicrosoftConnector

pytestmark = pytest.mark.anyio


@pytest.fixture
async def od(env, cloud):
    await connect(env, cloud, "microsoft")
    return env.oauth.connector("microsoft:ms-ann")


async def test_metadata_and_paging(od, cloud):
    folder = cloud.m_add("Reports")
    for i in range(5):
        cloud.m_add(f"q{i}.xlsx", b"data", parent=folder)
    top = await od.list(None)
    assert [(f.name, f.kind, f.id) for f in top.items] == [("Reports", "folder", f"DRIVE1:{folder}")]
    page = await od.list(top.items[0].id, page_size=2)
    names = [f.name for f in page.items]
    while page.next:
        assert page.next.startswith("https://graph.microsoft.com/v1.0/")
        page = await od.list(top.items[0].id, page.next)
        names += [f.name for f in page.items]
    assert names == [f"q{i}.xlsx" for i in range(5)]
    f = await od.get(f"DRIVE1:{folder}")
    assert f.kind == "folder" and f.revision is None
    with pytest.raises(BadRequest, match="not from Microsoft Graph"):
        await od.list(None, "https://evil.example/steal")          # a page link is never followed to another host


async def test_search_and_recent(od, cloud):
    cloud.m_add("Ann's plan.docx", b"x")
    cloud.m_add("other.txt", b"x")
    assert [f.name for f in (await od.search("ann's")).items] == ["Ann's plan.docx"]
    assert len((await od.recent()).items) == 2
    cloud.fail.append((lambda r: r.url.path.endswith("/recent"), httpx.Response(404, json={"error": {"code": "itemNotFound"}})))
    assert (await od.recent()).items == []


async def test_download_follows_the_preauthorised_redirect_without_the_token(od, cloud):
    iid = cloud.m_add("Book.xlsx", b"PK\x03\x04excel")
    data, meta = await od.download(f"DRIVE1:{iid}")
    assert data == b"PK\x03\x04excel" and meta.name == "Book.xlsx" and meta.size == 9
    with pytest.raises(NotSupported):
        await od.download(f"DRIVE1:{iid}", "docx")


async def test_small_and_chunked_upload(od, cloud):
    f = await od.upload(None, "notes.txt", b"hi")
    assert cloud.m_items[f.id.split(":")[1]]["content"] == b"hi"
    again = await od.upload(None, "notes.txt", b"second")          # a taken name is renamed, never overwritten
    assert again.name == "notes 1.txt" and cloud.m_items[f.id.split(":")[1]]["content"] == b"hi"
    od.simple_limit, od.chunk_size = 1024, 320 * 1024
    data = b"q" * (700 * 1024)
    big = await od.upload(f.parent_id, "big.bin", data)
    assert cloud.m_items[big.id.split(":")[1]]["content"] == data
    assert len([u for m, u in cloud.requests if m == "PUT" and "upload.example" in u]) == 3
    with pytest.raises(BadRequest, match="cannot contain"):
        await od.upload(None, "a:b.txt", b"x")


async def test_chunked_upload_resumes_after_a_failure(od, cloud, env):
    od.simple_limit, od.chunk_size = 1024, 320 * 1024
    data = b"r" * (700 * 1024)
    n = {"k": 0}

    def second_put(r):
        if r.method == "PUT" and r.url.host == "upload.example":
            n["k"] += 1
            return n["k"] == 2
        return False
    cloud.fail.append((second_put, httpx.Response(504)))
    f = await od.upload(None, "big.bin", data)
    assert cloud.m_items[f.id.split(":")[1]]["content"] == data and env.sleeps


async def test_update_uses_if_match_and_reports_412_as_a_conflict(od, cloud):
    iid = cloud.m_add("Book.xlsx", b"v1")
    fid = f"DRIVE1:{iid}"
    etag = (await od.get(fid)).revision
    new = await od.update(fid, b"v2", if_revision=etag)
    assert cloud.m_items[iid]["content"] == b"v2" and new.revision != etag
    cloud.m_touch(iid, b"edited in Excel Online")
    with pytest.raises(Conflict) as e:
        await od.update(fid, b"v3", if_revision=new.revision)
    assert cloud.m_items[iid]["content"] == b"edited in Excel Online" and e.value.current.revision != new.revision
    # The same precondition guards the chunked path.
    od.simple_limit, od.chunk_size = 16, 320 * 1024
    with pytest.raises(Conflict):
        await od.update(fid, b"x" * 100, if_revision=new.revision)
    ok = await od.update(fid, b"y" * 100, if_revision=e.value.current.revision)
    assert cloud.m_items[iid]["content"] == b"y" * 100 and ok.size == 100


async def test_folder_rename_delete_share(od, cloud):
    folder = await od.create_folder(None, "Team")
    with pytest.raises(Conflict, match="already exists"):
        await od.create_folder(None, "team")
    iid = cloud.m_add("a.txt", b"x", parent=folder.id.split(":")[1])
    fid = f"DRIVE1:{iid}"
    assert (await od.rename(fid, "b.txt")).name == "b.txt"
    assert await od.share_link(fid) == f"https://onedrive.live.test/{iid}"
    assert await od.share_link(fid, public=True) == f"https://1drv.test/s/{iid}"
    await od.delete(fid)
    with pytest.raises(NotFound):
        await od.get(fid)


async def test_locked_and_forbidden_messages(od, cloud):
    iid = cloud.m_add("Book.xlsx", b"v1")
    cloud.fail.append((lambda r: r.method == "PUT", httpx.Response(423, json={"error": {"code": "resourceLocked", "message": "locked"}})))
    with pytest.raises(ConnectorError, match="open in Excel"):
        await od.update(f"DRIVE1:{iid}", b"v2")
    cloud.fail.append((lambda r: r.method == "GET", httpx.Response(403, json={"error": {"code": "accessDenied", "message": "no"}})))
    with pytest.raises(PermissionDenied):
        await od.get(f"DRIVE1:{iid}")


async def test_sharepoint_is_opt_in(od, cloud, env):
    with pytest.raises(PermissionDenied, match="SharePoint"):
        await od.list("sites")
    env.environ["DEVVY_MICROSOFT_SHAREPOINT"] = "1"
    sp = env.oauth.connector("microsoft:ms-ann")
    sites = await sp.list("sites")
    assert sites.items[0].name == "Team Site" and sites.items[0].id.startswith("site:")
    drives = await sp.list(sites.items[0].id)
    assert drives.items[0].id == "drive:DRIVE1"
    cloud.m_add("in-library.docx", b"x")
    assert [f.name for f in (await sp.list("drive:DRIVE1")).items] == ["in-library.docx"]


async def test_revoke_is_not_possible_and_links_resolve_through_shares():
    assert await MicrosoftConnector(None).revoke("tok") is False
    link = MicrosoftConnector.parse_link("https://contoso-my.sharepoint.com/:x:/g/personal/ann/EaBcD")
    assert link.startswith("share:u!") and "=" not in link
    assert MicrosoftConnector._item(link).startswith("https://graph.microsoft.com/v1.0/shares/u!")
    assert MicrosoftConnector.parse_link("https://1drv.ms/x/s!Abc") and MicrosoftConnector.parse_link("https://evil.example/x") is None
