# -*- mode: python ; coding: utf-8 -*-
# The Devvy engine: one self-contained folder per platform (docs/engine.md).
#   pyinstaller engine.spec --noconfirm   ->  dist/devvy-engine/devvy-engine[.exe]
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

ours = []
for pkg in ("studio", "connectors", "licensing", "database", "services", "scheduling", "mockapi"):
    ours += collect_submodules(pkg)

hidden = ours + [
    "server", "auth", "public_guard", "engine_guard",
    "aiosqlite", "sqlalchemy.dialects.sqlite", "croniter",
    "uvicorn.logging", "uvicorn.loops.auto", "uvicorn.protocols.http.auto", "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.websockets.auto", "uvicorn.lifespan.on",
    # Standard library for the Run Python step when the computer has no Python (--run-python)
    "csv", "statistics", "decimal", "fractions", "random", "textwrap", "difflib", "pprint", "heapq",
    "bisect", "calendar", "zoneinfo", "sqlite3", "html.parser", "xml.etree.ElementTree", "urllib.request",
] + collect_submodules("pyhanko") + collect_submodules("paramiko") + collect_submodules("keyring.backends") + collect_submodules("passlib.handlers")

datas = [
    ("version.json", "."),
    ("licensing/policy.json", "licensing"),
    ("licensing/public_keys.json", "licensing"),
] + collect_data_files("pyhanko") + collect_data_files("certifi") + collect_data_files("grpc_tools")

a = Analysis(
    ["engine.py"],
    pathex=["."],
    binaries=[],
    datas=datas,
    hiddenimports=hidden,
    excludes=[
        # development tools, never used at run time
        "pytest", "black", "isort", "flake8", "mypy", "IPython", "jupyter", "notebook",
        "tkinter", "matplotlib", "PyQt5", "PyQt6", "PySide6",
        # background removal models are large: downloaded on first use (docs/engine.md)
        "rembg", "onnxruntime",
        # Postgres is for the hosted server only; the engine uses SQLite
        "asyncpg", "psycopg2",
    ],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="devvy-engine", console=True,
          strip=False, upx=False, codesign_identity=None, entitlements_file=None)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="devvy-engine")
