"""Lossless re-packing in the image routes. Runs against an app that holds only the image router."""
import io
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from studio.image_routes import router

app = FastAPI()
app.include_router(router, prefix="/api/studio")
client = TestClient(app)


def _photo(w=320, h=240):
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = ((x * 255) // w, (y * 255) // h, (x * y) % 256)
    return img


def _bytes(img, fmt, **kw):
    buf = io.BytesIO()
    img.save(buf, fmt, **kw)
    return buf.getvalue()


def _info(r):
    return json.loads(r.headers["X-Image-Info"])


def _same_pixels(a: bytes, b: bytes) -> bool:
    return Image.open(io.BytesIO(a)).convert("RGBA").tobytes() == Image.open(io.BytesIO(b)).convert("RGBA").tobytes()


def test_engine_reports_the_optimisers():
    e = client.get("/api/studio/image/engine").json()
    assert e["lossless_optimise"] == {"jpg": True, "png": True}


def test_jpeg_is_repacked_smaller_with_identical_pixels():
    src = _bytes(_photo(), "JPEG", quality=85)
    r = client.post("/api/studio/image/optimise", files={"file": ("a.jpg", src, "image/jpeg")})
    assert r.status_code == 200
    info = _info(r)
    assert info["lossless"] is True and info["optimiser"].startswith("MozJPEG")
    assert len(r.content) < len(src)
    assert _same_pixels(src, r.content)


def test_png_is_repacked_smaller_with_identical_pixels():
    src = _bytes(_photo().convert("RGBA"), "PNG", compress_level=1)
    r = client.post("/api/studio/image/optimise", files={"file": ("a.png", src, "image/png")}, data={"level": "3"})
    assert r.status_code == 200 and _info(r)["optimiser"] == "OxiPNG"
    assert len(r.content) < len(src)
    assert _same_pixels(src, r.content)


def test_orientation_survives_stripping():
    img = _photo()
    ex = Image.Exif()
    ex[0x0112] = 6
    ex[0x010F] = "Camera maker"
    src = _bytes(img, "JPEG", quality=85, exif=ex.tobytes())
    out = client.post("/api/studio/image/optimise", files={"file": ("a.jpg", src, "image/jpeg")}).content
    got = Image.open(io.BytesIO(out)).getexif()
    assert got.get(0x0112) == 6 and 0x010F not in got
    kept = client.post("/api/studio/image/optimise", files={"file": ("a.jpg", src, "image/jpeg")}, data={"strip": "false"}).content
    assert Image.open(io.BytesIO(kept)).getexif().get(0x010F) == "Camera maker"


def test_colour_profile_is_kept():
    from PIL import ImageCms
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    src = _bytes(_photo(), "JPEG", quality=85, icc_profile=icc)
    out = client.post("/api/studio/image/optimise", files={"file": ("a.jpg", src, "image/jpeg")}).content
    assert Image.open(io.BytesIO(out)).info.get("icc_profile") == icc


def test_other_formats_are_refused():
    src = _bytes(_photo(), "WEBP")
    r = client.post("/api/studio/image/optimise", files={"file": ("a.webp", src, "image/webp")})
    assert r.status_code == 415


def test_encode_repack_does_not_touch_pixels():
    src = _bytes(_photo(), "JPEG", quality=85)
    r = client.post("/api/studio/image/encode", files={"file": ("a.jpg", src, "image/jpeg")}, data={"format": "keep", "repack": "true", "quality": "20"})
    assert r.status_code == 200 and _info(r)["lossless"] is True
    assert _same_pixels(src, r.content) and len(r.content) < len(src)


def test_encode_repack_falls_back_to_encoding_when_the_picture_changes():
    src = _bytes(_photo(), "JPEG", quality=85)
    r = client.post("/api/studio/image/encode", files={"file": ("a.jpg", src, "image/jpeg")}, data={"format": "keep", "repack": "true", "max_side": "100"})
    info = _info(r)
    assert info["lossless"] is False and info["width"] == 100


def test_encode_output_passes_through_the_optimisers():
    img = _photo()
    plain_jpg, plain_png = _bytes(img, "JPEG", quality=80, optimize=True, progressive=True), _bytes(img, "PNG", optimize=True)
    src = _bytes(img, "PNG")
    j = client.post("/api/studio/image/encode", files={"file": ("a.png", src, "image/png")}, data={"format": "jpg", "quality": "80"})
    p = client.post("/api/studio/image/encode", files={"file": ("a.png", src, "image/png")}, data={"format": "png", "png_level": "4"})
    assert _info(j)["optimiser"].startswith("MozJPEG") and len(j.content) <= len(plain_jpg)
    assert _info(p)["optimiser"] == "OxiPNG" and len(p.content) < len(plain_png)
    assert _same_pixels(src, p.content)
    assert _same_pixels(plain_jpg, j.content)
