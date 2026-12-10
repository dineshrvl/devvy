# -*- mode: python ; coding: utf-8 -*-
# The Devvy engine: one self-contained folder per platform, in two layers (docs/engine.md).
#   pyinstaller engine.spec --noconfirm   ->  dist/devvy-engine/devvy-engine[.exe]   the base
#                                             dist/devvy-engine/app/                 our code
#                                             dist/devvy-engine.base.json            the base's key
# The base is engine_boot.py plus every module our code imports (scripts/engine_layers.py scans
# them), with our own packages left out. deploy/build/desktop.sh keeps a built base and only
# replaces app/ while the key is unchanged.
import json
import os
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules

sys.path.insert(0, os.path.join(SPECPATH, "scripts"))
import engine_layers  # noqa: E402

backend = engine_layers.BACKEND
ours = sorted(engine_layers.our_top_names(backend) - {"engine_boot"})

# Standard library that add-ons (addons.py: packages downloaded on first use, such as DuckDB) import.
# The base must have them because an add-on brings only its own files.
ADDON_STDLIB = ["uuid", "decimal", "inspect", "ctypes", "secrets", "string", "dataclasses", "fnmatch", "glob",
                "struct", "numbers", "ipaddress", "zipfile", "lzma", "bz2",
                # numpy and whisper.cpp's binding (the speech-to-text add-on, studio/speech.py)
                "pickle", "sysconfig", "ast", "dis", "tokenize", "textwrap", "platform", "warnings",
                # pandas and pyarrow (DataFrame Studio, studio/dataframe_routes.py); python-dateutil,
                # six and tzdata are already in the base (botocore and scheduling import them)
                "csv", "gzip", "mmap", "locale", "fractions", "pprint", "sqlite3", "zoneinfo", "calendar",
                "unicodedata", "tarfile", "contextvars", "concurrent.futures", "importlib.metadata",
                "importlib.resources", "html", "xml.etree.ElementTree", "cProfile", "pstats", "shlex",
                "dateutil", "dateutil.parser", "dateutil.tz", "dateutil.relativedelta", "dateutil.easter", "six", "tzdata"]

hidden = engine_layers.hidden_imports(backend) + ADDON_STDLIB + [
    "uvicorn.logging", "uvicorn.loops.auto", "uvicorn.protocols.http.auto", "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.websockets.auto", "uvicorn.lifespan.on",
    # Standard library for the Run Python step when the computer has no Python (--run-python)
    "csv", "statistics", "decimal", "fractions", "random", "textwrap", "difflib", "pprint", "heapq",
    "bisect", "calendar", "zoneinfo", "sqlite3", "html.parser", "xml.etree.ElementTree", "urllib.request",
] + collect_submodules("pyhanko") + collect_submodules("paramiko") + collect_submodules("keyring.backends") + collect_submodules("pi_heif") \
    + collect_submodules("pymongo") + collect_submodules("bson") + collect_submodules("dns") \
    + collect_submodules("redis") + collect_submodules("pg8000") + collect_submodules("pymysql")  # Database Studio drivers

datas = collect_data_files("pyhanko") + collect_data_files("certifi") + collect_data_files("grpc_tools")

a = Analysis(
    ["engine_boot.py"],
    pathex=[],
    binaries=[],
    datas=datas,
    hiddenimports=hidden,
    # pyi_hooks: botocore with only the S3 data the engine uses (see the hook).
    hookspath=[os.path.join(SPECPATH, "pyi_hooks")],
    excludes=ours + [
        # development tools, never used at run time
        "pytest", "black", "isort", "flake8", "mypy", "IPython", "jupyter", "notebook",
        "tkinter", "matplotlib", "PyQt5", "PyQt6", "PySide6",
        # background removal models are large: downloaded on first use (docs/engine.md)
        "rembg", "onnxruntime",
        # Postgres is for the hosted server only; the engine uses SQLite
        "asyncpg", "psycopg2",
        # an add-on (addons.py), downloaded on first use: never in the base even if the build machine has it
        "duckdb", "pandas", "pyarrow",
    ],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="devvy-engine", console=True,
          strip=False, upx=False, codesign_identity=None, entitlements_file=None)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="devvy-engine")

# The base's key, next to (not in) the engine folder; then our code as the app layer.
base = engine_layers.base_manifest(backend, a.pure, a.binaries, hidden)
with open(os.path.join(DISTPATH, "devvy-engine.base.json"), "w") as f:
    json.dump(base, f, indent=1)
engine_layers.assemble(Path(DISTPATH) / "devvy-engine", backend, base["cache_tag"])
