"""Google Drive connector against a fake that follows the Drive v3 request and response shapes."""
import httpx
import pytest

from conftest import connect
from connectors.base import BadRequest, Conflict, NotFound, NotSupported, PermissionDenied, QuotaExceeded, RateLimited
from connectors.google_drive import GoogleDriveConnector

pytestmark = pytest.mark.anyio


@pytest.fixture
async def drive(env, cloud):
    await connect(env, cloud, "google")
    return env.oauth.connector("google:perm-ann")


async def test_account_and_metadata(drive, cloud):
    fid = cloud.g_add("Report.pdf", b"%PDF-1.7", "application/pdf")
    f = await drive.get(fid)
    assert (f.name, f.kind, f.size, f.mime) == ("Report.pdf", "file", 8, "application/pdf")
    assert f.revision == cloud.g_files[fid]["headRevisionId"] and f.web_url.endswith(f"/{fid}/view") and f.modified
    sheet = await drive.get(cloud.s_add("Budget"))
    assert sheet.native == "gsheet" and sheet.revision == "v1" and sheet.export_formats[:2] == ["xlsx", "csv"]


async def test_listing_pages_through_everything(drive, cloud):
    folder = cloud.g_add("Docs", mime=cloud.FOLDER)
    for i in range(7):
        cloud.g_add(f"file{i}.txt", b"x", parent=folder)
    page = await drive.list(folder, page_size=3)
    names = [f.name for f in page.items]
    while page.next:
        page = await drive.list(folder, page.next, page_size=3)
        names += [f.name for f in page.items]
    assert names == [f"file{i}.txt" for i in range(7)]
    # With per-file access the top level lists everything the app may open, folders first.
    top = await drive.list(None)
    assert top.items[0].kind == "folder" and len(top.items) == 8


async def test_full_scope_browses_from_the_root(env, cloud):
    env.environ["DEVVY_GOOGLE_SCOPES"] = "full"
    await connect(env, cloud, "google")
    conn = env.oauth.connector("google:perm-ann")
    folder = cloud.g_add("Docs", mime=cloud.FOLDER)
    cloud.g_add("inside.txt", b"x", parent=folder)
    cloud.g_add("top.txt", b"x")
    assert [f.name for f in (await conn.list(None)).items] == ["Docs", "top.txt"]


async def test_search_escapes_quotes(drive, cloud):
    cloud.g_add("Ann's budget.xlsx", b"x")
    cloud.g_add("other.txt", b"x")
    assert [f.name for f in (await drive.search("ann's")).items] == ["Ann's budget.xlsx"]
    assert [f.name for f in (await drive.recent()).items] == ["Ann's budget.xlsx", "other.txt"]


async def test_download_binary_and_export_native(drive, cloud):
    fid = cloud.g_add("a.bin", b"\x00\x01\x02")
    data, meta = await drive.download(fid)
    assert data == b"\x00\x01\x02" and meta.name == "a.bin"
    sid = cloud.s_add("Budget")
    data, meta = await drive.download(sid)                      # default export for a Sheet is xlsx
    assert data == b"EXPORT:Budget:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert (await drive.download(sid, "csv"))[0].endswith(b":text/csv")
    doc = cloud.g_add("Notes", mime="application/vnd.google-apps.document")
    assert (await drive.download(doc))[0].endswith(b"wordprocessingml.document")
    assert (await drive.download(doc, "pdf"))[0].endswith(b":application/pdf")
    slides = cloud.g_add("Deck", mime="application/vnd.google-apps.presentation")
    assert (await drive.download(slides))[0].endswith(b"presentationml.presentation")
    with pytest.raises(NotSupported, match="cannot convert"):
        await drive.download(sid, "docx")
    with pytest.raises(BadRequest):
        await drive.download(cloud.g_add("F", mime=cloud.FOLDER))


async def test_small_upload_is_one_multipart_request(drive, cloud):
    folder = cloud.g_add("Docs", mime=cloud.FOLDER)
    f = await drive.upload(folder, "hello.txt", b"hello world")
    stored = cloud.g_files[f.id]
    assert stored["content"] == b"hello world" and stored["parents"] == [folder] and stored["mimeType"] == "text/plain"
    assert f.revision == stored["headRevisionId"]


async def test_large_upload_is_resumable_in_chunks(drive, cloud):
    drive.resumable_threshold, drive.chunk_size = 1024, 256 * 1024
    data = bytes(range(256)) * 2600                              # 665,600 bytes: three chunks
    f = await drive.upload(None, "big.bin", data)
    assert cloud.g_files[f.id]["content"] == data
    puts = [u for m, u in cloud.requests if m == "PUT" and "upload.googleapis.test" in u]
    assert len(puts) == 3


async def test_resumable_upload_recovers_from_a_server_error(drive, cloud, env):
    drive.resumable_threshold, drive.chunk_size = 1024, 256 * 1024
    data = b"z" * (600 * 1024)
    # The second chunk gets a 503; the connector asks where the upload stands and carries on.
    seen = {"n": 0}

    def second_chunk(r):
        if r.method == "PUT" and r.url.host == "upload.googleapis.test" and not r.headers["Content-Range"].startswith("bytes */"):
            seen["n"] += 1
            return seen["n"] == 2
        return False
    cloud.fail.append((second_chunk, httpx.Response(503)))
    f = await drive.upload(None, "big.bin", data)
    assert cloud.g_files[f.id]["content"] == data
    assert any(u for m, u in cloud.requests if m == "PUT") and env.sleeps        # backed off before resuming


async def test_resumable_upload_gives_up_when_google_stops_taking_data(drive, cloud):
    from connectors.base import ConnectorError
    drive.resumable_threshold, drive.chunk_size = 1024, 256 * 1024
    data = b"q" * (600 * 1024)
    # Every chunk is answered 308 with no Range: nothing is ever stored.
    for _ in range(50):
        cloud.fail.append((lambda r: r.method == "PUT" and r.url.host == "upload.googleapis.test", httpx.Response(308)))
    with pytest.raises(ConnectorError):
        await drive.upload(None, "big.bin", data)
    puts = [u for m, u in cloud.requests if m == "PUT" and "upload.googleapis.test" in u]
    assert len(puts) <= drive.max_resumes + 2


async def test_resumable_upload_does_not_send_the_token_to_the_upload_address(drive, cloud):
    drive.resumable_threshold, drive.chunk_size = 1024, 256 * 1024
    data = b"t" * (300 * 1024)
    f = await drive.upload(None, "big.bin", data)       # the fake refuses requests with Authorization there
    assert cloud.g_files[f.id]["content"] == data


async def test_update_detects_a_remote_change_instead_of_overwriting(drive, cloud):
    fid = cloud.g_add("a.txt", b"one")
    rev = (await drive.get(fid)).revision
    updated = await drive.update(fid, b"two", if_revision=rev)
    assert cloud.g_files[fid]["content"] == b"two" and updated.revision != rev
    cloud.g_touch(fid, b"someone else")                          # another person saves
    with pytest.raises(Conflict) as e:
        await drive.update(fid, b"three", if_revision=updated.revision)
    assert cloud.g_files[fid]["content"] == b"someone else"
    assert e.value.current.revision == cloud.g_files[fid]["headRevisionId"]
    await drive.update(fid, b"forced")                           # no precondition: the caller chose to overwrite
    assert cloud.g_files[fid]["content"] == b"forced"
    with pytest.raises(NotSupported):
        await drive.update(cloud.s_add("Sheet"), b"x")


async def test_folder_rename_trash_and_share(drive, cloud):
    folder = await drive.create_folder(None, "New folder")
    assert folder.kind == "folder" and cloud.g_files[folder.id]["mimeType"] == cloud.FOLDER
    fid = cloud.g_add("a.txt", b"x")
    assert (await drive.rename(fid, "b.txt")).name == "b.txt"
    assert await drive.share_link(fid) == f"https://drive.google.com/file/d/{fid}/view" and not cloud.g_files[fid]["public"]
    await drive.share_link(fid, public=True)
    assert cloud.g_files[fid]["public"]
    await drive.delete(fid)
    assert cloud.g_files[fid]["trashed"] is True                 # in the bin, not gone
    assert fid not in [f.id for f in (await drive.list(None)).items]


async def test_rate_limits_are_retried_with_backoff(drive, cloud, env):
    fid = cloud.g_add("a.txt", b"x")
    is_get = lambda r: r.method == "GET" and r.url.path.endswith(fid)   # noqa: E731
    cloud.fail.append((is_get, httpx.Response(429, headers={"Retry-After": "7"})))
    cloud.fail.append((is_get, httpx.Response(503)))
    cloud.fail.append((is_get, httpx.Response(403, json={"error": {"code": 403, "message": "Rate Limit Exceeded",
                                                                  "errors": [{"reason": "userRateLimitExceeded"}]}})))
    assert (await drive.get(fid)).name == "a.txt"
    assert env.sleeps[0] == 7 and len(env.sleeps) == 3 and env.sleeps[1] < env.sleeps[2] + 1
    for _ in range(6):
        cloud.fail.append((is_get, httpx.Response(429)))
    with pytest.raises(RateLimited):
        await drive.get(fid)


async def test_errors_become_plain_messages(drive, cloud):
    with pytest.raises(NotFound, match="picked"):
        await drive.get("missing")
    fid = cloud.g_add("a.txt", b"x")
    cloud.fail.append((lambda r: r.method == "GET", httpx.Response(403, json={"error": {"code": 403, "message": "The user has not granted the app access",
                                                                                      "errors": [{"reason": "appNotAuthorizedToFile"}]}})))
    with pytest.raises(PermissionDenied, match="Google did not allow this"):
        await drive.get(fid)
    cloud.fail.append((lambda r: r.method == "POST", httpx.Response(403, json={"error": {"code": 403, "message": "quota",
                                                                                       "errors": [{"reason": "storageQuotaExceeded"}]}})))
    with pytest.raises(QuotaExceeded):
        await drive.upload(None, "x.txt", b"x")


def test_links_are_parsed_without_fetching_them():
    p = GoogleDriveConnector.parse_link
    assert p("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit#gid=0") == "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"
    assert p("https://docs.google.com/document/u/1/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit") == "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"
    assert p("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing") == "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"
    assert p("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345") == "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"
    assert p("1AbCdEfGhIjKlMnOpQrStUvWxYz012345") == "1AbCdEfGhIjKlMnOpQrStUvWxYz012345"
    assert p("https://evil.example/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit") is None
    assert p("http://docs.google.com.evil.example/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345") is None
