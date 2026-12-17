"""Backend routes for Devvy Studio v2 tools that a browser cannot do alone.

Each module in this package exposes `router` (a FastAPI APIRouter). Modules are
loaded independently so one missing system dependency never takes the others down.
All routes are mounted under /api/studio.
"""
import importlib
import logging
import shutil

from fastapi import APIRouter

logger = logging.getLogger(__name__)
studio_router = APIRouter(prefix="/studio", tags=["studio"])

_MODULES = ["media_routes", "pdf_routes", "office_routes", "latex_routes", "http_routes",
            "html_routes", "ocr_routes", "image_routes", "exec_routes", "ssh_routes", "store_routes",
            "secrets_routes", "mock_routes", "db_routes", "addons_routes", "net_routes",
            "toolhost_routes", "dataframe_routes", "codegen_routes", "mail_routes"]
_loaded = []

for _name in _MODULES:
    try:
        _mod = importlib.import_module(f"{__name__}.{_name}")
        studio_router.include_router(_mod.router)
        _loaded.append(_name)
    except ModuleNotFoundError as e:
        if e.name != f"{__name__}.{_name}":
            logger.warning("studio.%s not loaded: %s", _name, e)
    except Exception as e:  # pragma: no cover - defensive
        logger.warning("studio.%s not loaded: %s", _name, e)


@studio_router.get("/capabilities")
async def capabilities():
    """What this backend can do, so the app can explain a missing system tool clearly."""
    tools = {name: shutil.which(name) is not None for name in
             ["ffmpeg", "ffprobe", "soffice", "libreoffice", "qpdf", "gs", "tectonic", "pdflatex", "xelatex"]}
    return {"modules": _loaded, "tools": tools}
