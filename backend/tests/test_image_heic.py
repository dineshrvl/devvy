"""HEIC photos are decoded with pi-heif (or pillow-heif) when it is installed, and the engine bundles it."""
import io
import sys
import types
from pathlib import Path

import pytest
from PIL import Image

from studio import image_routes

ROOT = Path(__file__).resolve().parent.parent


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (4, 3), (200, 10, 10)).save(buf, "PNG")
    return buf.getvalue()


def test_heic_uses_heif_plugin_when_present(monkeypatch):
    calls = []
    fake = types.ModuleType("pi_heif")
    fake.register_heif_opener = lambda: calls.append("registered")
    monkeypatch.setitem(sys.modules, "pi_heif", fake)

    def no_external(*_a, **_k):
        raise AssertionError("external converter must not run when a HEIF plugin is installed")
    monkeypatch.setattr(image_routes, "_heic_to_png", no_external)

    img = image_routes._open(_png(), "photo.heic")
    assert calls == ["registered"]
    assert img.size == (4, 3)
    assert image_routes._heic_reader() == "pi-heif"


@pytest.mark.skipif(not (ROOT / "engine.spec").exists(), reason="engine build files are not in the server image")
def test_engine_ships_pi_heif_not_pillow_heif():
    reqs = (ROOT / "requirements-engine.txt").read_text()
    assert any(l.startswith("pi-heif") for l in reqs.splitlines())
    assert "pi-heif==" in (ROOT / "requirements-engine.lock").read_text()
    assert 'collect_submodules("pi_heif")' in (ROOT / "engine.spec").read_text()
    # pillow-heif's wheels bundle the GPL-2 x265 encoder: the engine must not ship it
    assert not any(l.startswith("pillow-heif") for l in reqs.splitlines())
