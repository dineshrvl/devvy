"""The engine's two layers (scripts/engine_layers.py, docs/engine.md "Layers"): the base's key stays
the same across code-only edits and changes when our code imports a new module."""
import ast
import shutil
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND / "scripts"))
import engine_layers as layers  # noqa: E402


@pytest.fixture
def backend(tmp_path):
    """A small backend: the base's build files and some of our code."""
    b = tmp_path / "backend"
    (b / "scripts").mkdir(parents=True)
    (b / "pyi_hooks").mkdir()
    shutil.copy(BACKEND / "scripts" / "engine_layers.py", b / "scripts" / "engine_layers.py")
    (b / "pyi_hooks" / "hook-botocore.py").write_text("datas = []\n")
    (b / "requirements-engine.lock").write_text("fastapi==1.0\n")
    (b / "engine.spec").write_text("# spec\n")
    (b / "engine_boot.py").write_text("import engine\n")
    (b / "server.py").write_text("import os\nfrom fastapi import FastAPI\nimport studio\n\napp = FastAPI()\n")
    (b / "studio").mkdir()
    (b / "studio" / "__init__.py").write_text("from .tools import router\n")
    (b / "studio" / "tools.py").write_text("import json\nfrom server import app\n\nrouter = None\n")
    for rel in layers.APP_DATA:
        (b / rel).parent.mkdir(parents=True, exist_ok=True)
        (b / rel).write_text("{}")
    return b


def edit(path: Path, text: str):
    path.write_text(path.read_text() + text)


def test_code_only_edits_keep_the_key(backend):
    key = layers.base_key(backend)
    edit(backend / "studio" / "tools.py", "\n\ndef new_tool():\n    return json.dumps({'a': 1})  # a comment\n")
    edit(backend / "server.py", "\nfrom studio.tools import router\nfrom . import nothing_here\n")
    # A new name from a module already imported: not a new module (stale() checks for submodules).
    edit(backend / "server.py", "\nfrom fastapi import HTTPException\n")
    (backend / "studio" / "more.py").write_text("import os\nfrom studio import tools\n")
    assert layers.base_key(backend) == key


@pytest.mark.parametrize("line", [
    "import yaml",
    "from xml.dom import minidom",
    "import fastapi.responses",
    "    import zlib",  # inside a function: imports are scanned wherever they are
    "importlib.import_module('tomllib')",
])
def test_a_new_import_changes_the_key(backend, line):
    key = layers.base_key(backend)
    body = f"\n\ndef f():\n{line if line.startswith(' ') else '    ' + line}\n"
    edit(backend / "studio" / "tools.py", body)
    assert layers.base_key(backend) != key


def test_the_base_files_and_package_list_are_in_the_key(backend):
    key = layers.base_key(backend)
    for rel in ("requirements-engine.lock", "engine.spec", "engine_boot.py", "pyi_hooks/hook-botocore.py"):
        before = (backend / rel).read_text()
        edit(backend / rel, "\n# changed\n")
        assert layers.base_key(backend) != key, rel
        (backend / rel).write_text(before)
    assert layers.base_key(backend) == key


def test_the_scan_leaves_out_our_own_modules(backend):
    modules, froms = layers.scan(backend)
    assert modules == {"os", "fastapi", "json"}
    assert froms == {("fastapi", "FastAPI")}


def test_stale_names_a_submodule_the_base_does_not_hold(backend):
    base = {"key": layers.base_key(backend), "absent": {"fastapi": ["templating"]}}
    assert layers.stale(base, backend) == []
    edit(backend / "server.py", "\nfrom fastapi import templating\n")
    assert layers.stale(base, backend) == ["from fastapi import templating: the base does not hold fastapi.templating"]
    assert layers.stale({"key": "other"}, backend)[0].startswith("the base was built for other")


def test_assemble_copies_our_code_and_data_and_compiles_it(backend, tmp_path):
    engine = tmp_path / "devvy-engine"
    (engine / "app" / "old").mkdir(parents=True)
    n = layers.assemble(engine, backend, sys.implementation.cache_tag)
    app = engine / "app"
    assert not (app / "old").exists()
    assert (app / "server.py").exists() and (app / "studio" / "tools.py").exists()
    assert not (app / "engine_boot.py").exists()  # the base's, not the app's
    assert all((app / rel).exists() for rel in layers.APP_DATA)
    assert n == 3 + len(layers.APP_DATA)
    pyc = app / "studio" / "__pycache__" / f"tools.{sys.implementation.cache_tag}.pyc"
    assert pyc.exists()
    assert int.from_bytes(pyc.read_bytes()[4:8], "little") == 0b11  # hash-based, checked
    layers.assemble(engine, backend, "cpython-000")  # another Python: copied, not compiled
    assert not (app / "studio" / "__pycache__").exists()


def test_the_real_backend():
    modules, _ = layers.scan()
    tops = {m.split(".")[0] for m in modules}
    assert {"fastapi", "uvicorn", "boto3", "croniter", "pikepdf"} <= tops
    assert not tops & layers.our_top_names()
    files = layers.app_sources()
    assert "engine.py" in files and "server.py" in files and "studio/__init__.py" in files
    assert "engine_boot.py" not in files and not any(f.startswith(("tests/", "scripts/")) for f in files)


def test_imports_by_a_variable_name_are_listed():
    """`__import__(name)` with a name the scan cannot read: its modules must be in DYNAMIC. When this
    fails, add the module names that code imports to engine_layers.DYNAMIC, then the file here."""
    # studio/dbstudio/__init__.py imports its own provider modules (ours, in the app layer); addons.py
    # imports downloaded add-ons, which are deliberately not in the base, and so does DataFrame Studio's
    # kernel (pandas and duckdb, in its own process).
    known = {"studio/__init__.py", "studio/image_routes.py", "studio/dbstudio/__init__.py", "addons.py",
             "studio/dataframe_kernel.py"}
    found = set()
    for rel in layers.app_sources():
        for node in ast.walk(ast.parse((BACKEND / rel).read_text())):
            if isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", "")) in ("__import__", "import_module") \
                    and node.args and not isinstance(node.args[0], ast.Constant):
                found.add(rel)
    assert found == known
    src = (BACKEND / "studio" / "image_routes.py").read_text()
    assert all(f'"{name}"' in src for name in layers.DYNAMIC)
