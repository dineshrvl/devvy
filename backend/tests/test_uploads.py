"""Uploads to the PDF, OCR and image routes: read in chunks with the limit enforced while reading,
the pixel limit checked before decoding, and OCR doing only the pages asked for."""
import asyncio
import io
import struct
import zlib

import pytest
from fastapi import APIRouter, Depends, FastAPI
from fastapi.testclient import TestClient

from studio import image_routes, ocr_routes, pdf_routes, uploads


class Counting:
    """An UploadFile stand-in that counts what was read."""

    def __init__(self, size):
        self.left, self.read_bytes = size, 0

    async def read(self, n=-1):
        n = self.left if n < 0 else min(n, self.left)
        self.left -= n
        self.read_bytes += n
        return b"x" * n


def test_reading_stops_as_soon_as_the_limit_is_passed():
    up = Counting(50 * uploads.CHUNK)
    with pytest.raises(Exception) as e:
        asyncio.run(uploads.read_capped(up, 2 * uploads.CHUNK, "too big"))
    assert e.value.status_code == 413
    assert up.read_bytes <= 3 * uploads.CHUNK  # not the whole 50 MB


def test_saving_stops_as_soon_as_the_limit_is_passed(tmp_path):
    up = Counting(50 * uploads.CHUNK)
    with pytest.raises(Exception) as e:
        asyncio.run(uploads.save_capped(up, tmp_path / "f", uploads.CHUNK, "too big"))
    assert e.value.status_code == 413 and up.read_bytes <= 2 * uploads.CHUNK


def test_content_length_is_checked_before_the_body():
    app = FastAPI()
    seen = []

    @app.post("/x", dependencies=[Depends(uploads.length_guard(10, "too big"))])
    async def x():
        seen.append(1)
        return {}
    c = TestClient(app)
    assert c.post("/x", content=b"y" * (uploads.SLACK + 100)).status_code == 413 and not seen
    assert c.post("/x", content=b"y" * 5).status_code == 200


def _client(*routers):
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    for r in routers:
        api.include_router(r)
    app.include_router(api)
    return TestClient(app)


def _pdf(pages=3) -> bytes:
    from pypdf import PdfWriter
    w = PdfWriter()
    for _ in range(pages):
        w.add_blank_page(612, 792)
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


def test_pdf_over_the_limit_is_refused(monkeypatch):
    monkeypatch.setattr(pdf_routes, "_MAX_BYTES", 1000)
    c = _client(pdf_routes.router)
    r = c.post("/api/studio/pdf/unlock", files={"file": ("a.pdf", b"%PDF" + b"0" * 5000, "application/pdf")})
    assert r.status_code == 413


def _png_header(width, height) -> bytes:
    """A PNG whose header claims width x height but holds almost no pixel data."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"\x00" * 16)) + chunk(b"IEND", b""))


def test_image_pixel_limit_is_checked_before_decoding():
    with pytest.raises(Exception) as e:
        image_routes._open(_png_header(11000, 11000), "big.png")  # 121 MP
    assert e.value.status_code == 413 and "megapixels" in e.value.detail


def test_image_upload_over_the_limit_is_refused(monkeypatch):
    monkeypatch.setattr(image_routes, "_MAX_BYTES", 1000)
    c = _client(image_routes.router)
    r = c.post("/api/studio/image/decode", files={"file": ("a.png", b"0" * 5000, "image/png")})
    assert r.status_code == 413


@pytest.fixture
def ocr(monkeypatch):
    calls = []
    state = {"code": 0, "err": b""}

    async def run(args, timeout=120):
        calls.append(args)
        return state["code"], b"recognised", state["err"]
    monkeypatch.setattr(ocr_routes, "_tesseract", lambda: "tesseract")
    monkeypatch.setattr(ocr_routes, "_find_tesseract", lambda: "tesseract")
    monkeypatch.setattr(ocr_routes, "_check_lang", lambda lang, exe=None: lang)
    monkeypatch.setattr(ocr_routes, "_lang_args", lambda exe: [])
    monkeypatch.setattr(ocr_routes, "_run", run)
    return dict(client=_client(ocr_routes.router), calls=calls, state=state)


def test_ocr_reads_only_the_pictured_pages_at_the_callers_dpi(ocr):
    files = [("file", ("a.pdf", _pdf(3), "application/pdf")), ("images", ("page-2.jpg", b"jpeg", "image/jpeg"))]
    r = ocr["client"].post("/api/studio/ocr/pdf-text", files=files, data={"page_numbers": "2", "dpi": "150"})
    assert r.status_code == 200, r.text
    assert [p["page"] for p in r.json()["pages"]] == [2]
    assert len(ocr["calls"]) == 1 and ocr["calls"][0][-1] == "150"


def test_ocr_without_pictures_honours_the_chosen_pages(ocr):
    r = ocr["client"].post("/api/studio/ocr/pdf-text", files={"file": ("a.pdf", _pdf(5), "application/pdf")},
                           data={"pages": "2,4-5"})
    assert r.status_code == 200, r.text
    assert [p["page"] for p in r.json()["pages"]] == [2, 4, 5]
    assert ocr["client"].post("/api/studio/ocr/pdf-text", files={"file": ("a.pdf", _pdf(2), "application/pdf")},
                              data={"pages": "9"}).status_code == 400


def test_ocr_errors_do_not_show_temporary_paths(ocr):
    ocr["state"].update(code=1, err=b"Error: cannot read /tmp/devvy-ocr-abc123/in.png\n")
    r = ocr["client"].post("/api/studio/ocr/image", files={"file": ("a.png", b"png", "image/png")})
    assert r.status_code == 400
    assert "devvy-ocr" not in r.json()["detail"] and "in.png" in r.json()["detail"]


def test_ocr_image_over_the_limit_is_refused(ocr, monkeypatch):
    monkeypatch.setattr(ocr_routes, "_MAX_BYTES", 1000)
    r = ocr["client"].post("/api/studio/ocr/image", files={"file": ("a.png", b"0" * 5000, "image/png")})
    assert r.status_code == 413


def test_ocr_image_can_return_word_boxes_from_the_same_run(ocr, monkeypatch):
    async def run(args, timeout=120):
        ocr["calls"].append(args)
        base = args[2]
        open(f"{base}.txt", "w").write("Hello world\n")
        open(f"{base}.tsv", "w").write("level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
                                       "5\t1\t1\t1\t1\t1\t10\t20\t50\t12\t96\tHello\n")
        return 0, b"", b""
    monkeypatch.setattr(ocr_routes, "_run", run)
    r = ocr["client"].post("/api/studio/ocr/image", files={"file": ("a.png", b"png", "image/png")}, data={"tsv": "true", "psm": "6"})
    assert r.status_code == 200, r.text
    assert r.json()["text"] == "Hello world\n" and "\tHello" in r.json()["tsv"]
    assert ocr["calls"][0][-2:] == ["txt", "tsv"] and "6" in ocr["calls"][0]
