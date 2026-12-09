#!/usr/bin/env python3
"""The engine in two layers (docs/engine.md, "Layers"):

- the base: PyInstaller's frozen interpreter with every third-party and standard-library module our
  code imports, started by the tiny engine_boot.py. Slow to build (minutes; most of an hour under
  Wine), so it is rebuilt only when its key changes.
- the app: our own .py files and their data files, copied as a plain folder, `devvy-engine/app/`,
  next to the executable. engine_boot.py puts it first on sys.path. Rebuilt on every build: a copy.

The base's key is the package list, the base's own build files, and the sorted set of modules our
code imports that are not ours. A code-only change keeps the key; a new import changes it.

    python scripts/engine_layers.py key                      print the base key (16 hex)
    python scripts/engine_layers.py imports                  print the modules our code imports
    python scripts/engine_layers.py assemble <engine-dir>    replace <engine-dir>/app with this backend's
        [--base <base.json>]   first check that the base was built for this code (exit 3 when not)

Only the standard library here: it runs on build machines before anything is installed.
"""
from __future__ import annotations

import ast
import hashlib
import json
import os
import py_compile
import shutil
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent

# Our own code: these packages and the top-level backend/*.py files.
OUR_PACKAGES = ("studio", "connectors", "licensing", "services", "scheduling", "mockapi", "stats")
NOT_SHIPPED = {"engine_boot.py", "launcher_desktop.py"}  # the base's script; an old launcher
APP_DATA = ("version.json", "licensing/policy.json", "licensing/public_keys.json")
# Modules our code imports by a name the scan cannot read (a variable): studio/image_routes.py.
# tests/test_engine_layers.py fails when a new import of that kind appears, so it gets added here.
DYNAMIC = ("mozjpeg_lossless_optimization", "oxipng", "pi_heif", "pillow_heif")
# What the base is built from, besides the import list.
BASE_FILES = ("requirements-engine.lock", "engine.spec", "engine_boot.py", "scripts/engine_layers.py", "pyi_hooks")


def our_top_names(backend: Path = BACKEND) -> set[str]:
    names = set(OUR_PACKAGES)
    names |= {p.stem for p in backend.glob("*.py")}
    return names


def app_sources(backend: Path = BACKEND) -> list[str]:
    """Our .py files that ship, relative to backend/, sorted."""
    files = [p.name for p in backend.glob("*.py") if p.name not in NOT_SHIPPED]
    for pkg in OUR_PACKAGES:
        files += [p.relative_to(backend).as_posix() for p in (backend / pkg).rglob("*.py")
                  if "__pycache__" not in p.parts]
    return sorted(files)


def _dynamic_name(node: ast.Call) -> str | None:
    """`__import__("x")` or `importlib.import_module("x")` with a literal name."""
    f = node.func
    called = f.id if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) else ""
    if called in ("__import__", "import_module") and node.args and isinstance(node.args[0], ast.Constant) \
            and isinstance(node.args[0].value, str):
        return node.args[0].value
    return None


def scan(backend: Path = BACKEND) -> tuple[set[str], set[tuple[str, str]]]:
    """(modules, from_names): every module our shipped code imports that is not ours, and each
    `from <module> import <name>` pair (the name may be a submodule)."""
    ours = our_top_names(backend)
    modules: set[str] = set()
    froms: set[tuple[str, str]] = set()

    def keep(name: str) -> bool:
        return bool(name) and name.split(".")[0] not in ours and name != "__future__"

    for rel in app_sources(backend):
        tree = ast.parse((backend / rel).read_bytes(), filename=rel)
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules.update(a.name for a in node.names if keep(a.name))
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and keep(node.module or ""):
                modules.add(node.module)
                froms.update((node.module, a.name) for a in node.names if a.name != "*")
            elif isinstance(node, ast.Call):
                name = _dynamic_name(node)
                if name and keep(name):
                    modules.add(name)
    return modules, froms


def base_key(backend: Path = BACKEND) -> str:
    h = hashlib.sha256()
    for rel in BASE_FILES:
        p = backend / rel
        for f in sorted(p.rglob("*.py")) if p.is_dir() else [p]:
            h.update(f.relative_to(backend).as_posix().encode() + b"\0" + f.read_bytes() + b"\0")
    modules, _ = scan(backend)
    h.update("\n".join(sorted(modules | set(DYNAMIC))).encode())
    return h.hexdigest()[:16]


# --- used by engine.spec while the base is built (PyInstaller's Python, packages installed) ---

def locate(dotted: str):
    """The import spec of a module, found without importing anything, or None."""
    from importlib.machinery import PathFinder
    parts = dotted.split(".")
    spec = PathFinder.find_spec(parts[0])
    for i in range(1, len(parts)):
        if spec is None or not spec.submodule_search_locations:
            return None
        spec = PathFinder.find_spec(".".join(parts[: i + 1]), list(spec.submodule_search_locations))
    return spec


def submodules(dotted: str) -> list[str]:
    """Direct submodules of a package, from its folders; [] for a plain module."""
    import pkgutil
    spec = locate(dotted)
    if spec is None or not spec.submodule_search_locations:
        return []
    return sorted({m.name for m in pkgutil.iter_modules(list(spec.submodule_search_locations))})


def hidden_imports(backend: Path = BACKEND) -> list[str]:
    """What the base must hold for our code: each imported module, and each `from P import name`
    where name is a submodule of P."""
    modules, froms = scan(backend)
    out = set(modules) | set(DYNAMIC)
    for mod, name in froms:
        if name in submodules(mod):
            out.add(f"{mod}.{name}")
    return sorted(out)


def module_name(dest: str) -> str | None:
    """'pydantic_core/_pydantic_core.cpython-313-x86_64-linux-gnu.so' -> 'pydantic_core._pydantic_core'."""
    dest = dest.replace("\\", "/")
    if dest.startswith("lib-dynload/"):
        dest = dest[len("lib-dynload/"):]
    head, _, base = dest.rpartition("/")
    stem = base.split(".")[0]
    return ".".join([*(head.split("/") if head else []), stem]) if stem else None


def base_manifest(backend: Path, pure, binaries, hidden) -> dict:
    """Written next to the built base (<dist>/devvy-engine.base.json): its key, the bytecode tag of
    its Python, and for each package our code imports from, the submodules it does not hold.
    Left out of that list: what this build already asked for (`hidden`; a rebuild would not add it,
    for example a submodule for another platform) and packages it holds none of (excluded)."""
    have = {name for name, _, _ in pure}
    have |= {m for dest, _, kind in binaries if kind == "EXTENSION" for m in [module_name(dest)] if m}
    tops = {m.split(".")[0] for m in have}
    asked = set(hidden)
    _, froms = scan(backend)
    absent = {}
    for mod in sorted({m for m, _ in froms if m.split(".")[0] in tops}):
        missing = [s for s in submodules(mod) if f"{mod}.{s}" not in have and f"{mod}.{s}" not in asked]
        if missing:
            absent[mod] = missing
    return {"key": base_key(backend), "cache_tag": sys.implementation.cache_tag, "absent": absent}


# --- the app layer ---

def stale(base: dict, backend: Path = BACKEND) -> list[str]:
    """Why this backend cannot run on the given base ([] when it can)."""
    why = []
    key = base_key(backend)
    if base.get("key") != key:
        why.append(f"the base was built for {base.get('key')}, this code needs {key}")
    absent = base.get("absent", {})
    _, froms = scan(backend)
    why += [f"from {m} import {n}: the base does not hold {m}.{n}" for m, n in sorted(froms) if n in absent.get(m, ())]
    return why


def assemble(engine_dir: Path, backend: Path = BACKEND, cache_tag: str | None = None) -> int:
    """Replace <engine_dir>/app with our code and data. Compiles it to bytecode when this Python
    makes the same bytecode as the base's (cache_tag), so the engine never compiles at start."""
    app = engine_dir / "app"
    if app.exists():
        shutil.rmtree(app)
    files = app_sources(backend) + list(APP_DATA)
    for rel in files:
        dst = app / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(backend / rel, dst)
    if cache_tag in (None, sys.implementation.cache_tag):
        for rel in files:
            if rel.endswith(".py"):
                py_compile.compile(str(app / rel), dfile=rel, doraise=True,
                                   invalidation_mode=py_compile.PycInvalidationMode.CHECKED_HASH)
    else:
        print(f"note: not compiled ({sys.implementation.cache_tag} here, the base is {cache_tag}); "
              "the engine compiles at start", file=sys.stderr)
    return len(files)


def main(argv: list[str]) -> int:
    cmd = argv[0] if argv else ""
    if cmd == "key":
        print(base_key())
    elif cmd == "imports":
        print("\n".join(sorted(scan()[0])))
    elif cmd == "assemble" and len(argv) >= 2:
        engine_dir = Path(argv[1])
        cache_tag = None
        if "--base" in argv:
            base = json.loads(Path(argv[argv.index("--base") + 1]).read_text())
            why = stale(base)
            if why:
                print("The engine base must be rebuilt:\n  " + "\n  ".join(why), file=sys.stderr)
                return 3
            cache_tag = base.get("cache_tag")
        n = assemble(engine_dir, cache_tag=cache_tag)
        print(f"app layer: {n} files in {engine_dir / 'app'}")
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
