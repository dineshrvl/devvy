"""PowerPoint routes of studio/office_routes.py: picture compression and deck information."""
import io
import random

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from pptx import Presentation
from pptx.util import Inches

from studio import office_routes

PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


@pytest.fixture(scope="module")
def client():
    app = FastAPI()
    app.include_router(office_routes.router, prefix="/api/studio")
    return TestClient(app)


def photo(width, height, fmt, alpha=False):
    """A noisy gradient: compresses like a photograph, badly as PNG."""
    rnd = random.Random(7)
    img = Image.new("RGB", (width, height))
    img.putdata([((x * 255) // width, (y * 255) // height, rnd.randrange(256)) for y in range(height) for x in range(width)])
    if alpha:
        img = img.convert("RGBA")
        img.putpixel((0, 0), (0, 0, 0, 0))
    out = io.BytesIO()
    img.save(out, fmt, **({"quality": 98} if fmt == "JPEG" else {}))
    return out.getvalue()


def deck(*pictures, notes="Remember the demo"):
    prs = Presentation()
    blank = prs.slide_layouts[6]
    for data, width_in in pictures:
        slide = prs.slides.add_slide(blank)
        slide.shapes.add_picture(io.BytesIO(data), Inches(1), Inches(1), width=Inches(width_in))
        if notes:
            slide.notes_slide.notes_text_frame.text = notes
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def images_of(data):
    prs = Presentation(io.BytesIO(data))
    return [(s.shapes[0].image.content_type, s.shapes[0].image.size, len(s.shapes[0].image.blob)) for s in prs.slides]


def post(client, path, data, name="deck.pptx", **form):
    return client.post(f"/api/studio/office{path}", files={"file": (name, data, PPTX)}, data={k: str(v) for k, v in form.items()})


def test_compress_scales_pictures_to_the_size_they_are_shown(client):
    src = deck((photo(1600, 1200, "JPEG"), 4))
    r = post(client, "/pptx/compress", src, dpi=100, quality=70)
    assert r.status_code == 200 and r.headers["content-type"] == PPTX
    assert len(r.content) < len(src) * 0.5
    (kind, size, _), = images_of(r.content)
    assert kind == "image/jpeg" and size == (400, 300)  # 4 inches at 100 DPI
    assert r.headers["x-devvy-images"] == "1" and r.headers["x-devvy-images-changed"] == "1"
    # The rest of the deck is untouched.
    prs = Presentation(io.BytesIO(r.content))
    assert prs.slides[0].notes_slide.notes_text_frame.text == "Remember the demo"
    assert prs.slides[0].shapes[0].width == Inches(4)


def test_opaque_png_photo_becomes_jpeg_and_transparent_png_stays_png(client):
    src = deck((photo(600, 400, "PNG"), 6), (photo(600, 400, "PNG", alpha=True), 6))
    r = post(client, "/pptx/compress", src, dpi=150, quality=80, png_to_jpeg=True)
    assert r.status_code == 200
    first, second = images_of(r.content)
    assert first[0] == "image/jpeg" and first[1] == (600, 400)
    assert second[0] == "image/png"
    assert len(r.content) < len(src)

    kept = post(client, "/pptx/compress", src, dpi=150, quality=80, png_to_jpeg=False)
    assert [i[0] for i in images_of(kept.content)] == ["image/png", "image/png"]


def test_a_small_picture_is_never_made_larger(client):
    tiny = io.BytesIO()
    Image.new("RGB", (20, 20), (200, 30, 30)).save(tiny, "JPEG", quality=30)
    src = deck((tiny.getvalue(), 5))
    r = post(client, "/pptx/compress", src, dpi=300, quality=95)
    assert r.status_code == 200
    (_, size, n), = images_of(r.content)
    assert size == (20, 20) and n <= len(tiny.getvalue())


def test_bad_input_is_explained(client):
    assert post(client, "/pptx/compress", b"not a deck").status_code == 422
    assert post(client, "/pptx/compress", b"x", name="notes.txt").status_code == 400
    assert post(client, "/pptx/compress", b"", name="deck.pptx").status_code == 400
    assert post(client, "/pptx/compress", b"\xd0\xcf\x11\xe0rest").status_code == 422
    assert post(client, "/pptx/compress", deck((photo(40, 40, "JPEG"), 1)), dpi=5).status_code == 400


def test_info_reports_slides_size_and_notes(client):
    r = post(client, "/pptx/info", deck((photo(64, 64, "JPEG"), 2), (photo(64, 64, "PNG"), 2)))
    assert r.status_code == 200
    body = r.json()
    assert body["slides"] == 2 and body["slides_with_notes"] == 2
    assert body["width_emu"] == 9144000 and body["bytes_by_kind"]["image"] > 0


def test_existing_routes_still_answer(client):
    assert "libreoffice" in client.get("/api/studio/office/status").json()
