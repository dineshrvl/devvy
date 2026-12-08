"""HEIC photos are decoded with pillow-heif when it is installed, and the engine bundles it."""
import io
import sys
import types
from pathlib import Path

from PIL import Image

from studio import image_routes

ROOT = Path(__file__).resolve().parent.parent


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (4, 3), (200, 10, 10)).save(buf, "PNG")
    return buf.getvalue()


def test_heic_uses_pillow_heif_when_present(monkeypatch):
    calls = []
    fake = types.ModuleType("pillow_heif")
    fake.register_heif_opener = lambda: calls.append("registered")
    monkeypatch.setitem(sys.modules, "pillow_heif", fake)

    def no_external(*_a, **_k):
        raise AssertionError("external converter must not run when pillow-heif is installed")
    monkeypatch.setattr(image_routes, "_heic_to_png", no_external)

    img = image_routes._open(_png(), "photo.heic")
    assert calls == ["registered"]
    assert img.size == (4, 3)
    assert image_routes._heic_reader() == "pillow-heif"


def test_engine_ships_pillow_heif():
    assert any(l.startswith("pillow-heif") for l in (ROOT / "requirements-engine.txt").read_text().splitlines())
    assert "pillow-heif==" in (ROOT / "requirements-engine.lock").read_text()
    assert 'collect_submodules("pillow_heif")' in (ROOT / "engine.spec").read_text()
