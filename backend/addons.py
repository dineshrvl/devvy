"""Add-ons: large Python packages the engine downloads the first time a tool needs them, instead of
shipping them in every install.

The engine's base stays small; a tool that needs a big native package (DuckDB is 16 to 25 MB per
platform) asks for it once, with the user's go-ahead in the app. Each add-on is a wheel from PyPI,
pinned here by version, file name, size and SHA-256 for every platform the engine runs on:

1. download it (GET, streamed, at most the listed size) into <data dir>/addons/.download/,
2. check its size and SHA-256 against this file; a mismatch deletes it and fails,
3. unpack it (a wheel is a zip; entries that would land outside the folder are refused) into
   <data dir>/addons/<name>/<version>/ and mark it complete (.ok holds the checksum),
4. `activate(name)` puts that folder first on sys.path when the tool imports the package.

Only wheels that do not depend on the exact Python minor version are listed (abi3 or pure Python), so
the frozen engine (Python 3.13) and a development checkout can both use them. Any standard-library
module an add-on imports must be in the engine's base: engine.spec lists them (ADDON_STDLIB).

Older versions of an add-on are removed when a newer one is installed. DEVVY_ADDON_MIRROR replaces
https://files.pythonhosted.org in the download address (a company mirror; the tests' local server).
The checksum is checked whatever the address. Nothing here runs on the public server
(studio/addons_routes.py refuses it) and nothing is downloaded without a request from the app.

To add an add-on: add an entry to ADDONS with the wheels from https://pypi.org/pypi/<name>/<version>/json
(file name, url, size and digests.sha256 for each platform), make the tool import it through
`require()`, and list any standard-library modules it needs in engine.spec.
"""
from __future__ import annotations

import hashlib
import importlib
import importlib.util
import os
import platform
import shutil
import sys
import tempfile
import threading
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any, Callable, Dict, Optional

PYPI = "https://files.pythonhosted.org"

ADDONS: Dict[str, Dict[str, Any]] = {
    "duckdb": {
        "title": "DuckDB",
        "version": "2.0.1",
        "module": "duckdb",
        "licence": "MIT",
        "purpose": "SQL on CSV, JSON, Parquet and Excel files, and .duckdb databases, in Database Studio.",
        "wheels": {
            "linux-x86_64": {"file": "duckdb-2.0.1-cp312-abi3-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl", "size": 24944619,
                             "sha256": "39ffeb136abed770a496e5592a464f18a07b1543e7ddb1ff6453215e179f1647",
                             "url": "/packages/0d/3e/da0560077b09e964a42c9e4ec735610aaf24e8f010aa46d33c3ef62760e1/"},
            "linux-aarch64": {"file": "duckdb-2.0.1-cp312-abi3-manylinux_2_26_aarch64.manylinux_2_28_aarch64.whl", "size": 22209956,
                              "sha256": "ba06918b64d4061bd9ed722dc10adf66f9a10f96426e2403db93a36f590ba3dc",
                              "url": "/packages/2c/d2/65e72713f60b02d93798f012faedf364e9cbc5e6b7ef123392872f779dfe/"},
            "macos-arm64": {"file": "duckdb-2.0.1-cp312-abi3-macosx_11_0_arm64.whl", "size": 18043168,
                            "sha256": "68ff6c4ff3dda16762019db0591ee775954094c266f99e16212884a4e656009d",
                            "url": "/packages/88/f3/3c0a8de9668307610439dab9c113f067252b4b2b35288409ebfb7c7478bb/"},
            "macos-x86_64": {"file": "duckdb-2.0.1-cp312-abi3-macosx_10_15_x86_64.whl", "size": 20235203,
                             "sha256": "f9458590d4f88d3c862393e3f709c097dc61dcb68533cc895b5d91545736bed6",
                             "url": "/packages/03/5b/88790e943df7bb760ed6075f378e9b2792c743b0f3ce7700db15d6165e1a/"},
            "windows-amd64": {"file": "duckdb-2.0.1-cp312-abi3-win_amd64.whl", "size": 16139439,
                              "sha256": "67a7dab509897ec1f1d46283783edb8fdc005f02fde6e263fb77a8a3bf7f1b85",
                              "url": "/packages/64/24/ef16dd65e70af5d8f8ea23a948f69354a86a13f47b8727a9c1d084e1fd67/"},
            "windows-arm64": {"file": "duckdb-2.0.1-cp312-abi3-win_arm64.whl", "size": 15783028,
                              "sha256": "c73e8f28853c66d0590ec1bd35ee6ef837ccd50fa4b429149f79ec57e0f0556a",
                              "url": "/packages/e4/3c/91080f5428794a647be62f18eb74e8592c08a23c566ec5eb3f7f7daafcc7/"},
        },
    },
}

_lock = threading.RLock()
_jobs: Dict[str, Dict[str, Any]] = {}   # name -> {state: downloading|failed, done, total, error}


class AddonMissing(Exception):
    """The tool needs an add-on that is not installed yet."""

    def __init__(self, name: str):
        spec = ADDONS[name]
        w = wheel_for(name)
        size = f" (about {round(w['size'] / 1_000_000)} MB)" if w else ""
        super().__init__(f"{spec['title']} is downloaded the first time it is used{size}. Choose Download to get it.")
        self.name = name


def platform_key(system: Optional[str] = None, machine: Optional[str] = None) -> str:
    system = (system or sys.platform).lower()
    m = (machine or platform.machine()).lower()
    m = {"amd64": "x86_64", "x64": "x86_64", "arm64": "arm64", "aarch64": "aarch64"}.get(m, m)
    if system.startswith("linux"):
        return f"linux-{'aarch64' if m in ('arm64', 'aarch64') else m}"
    if system == "darwin":
        return f"macos-{'arm64' if m in ('arm64', 'aarch64') else m}"
    if system in ("win32", "windows", "cygwin"):
        return f"windows-{'arm64' if m in ('arm64', 'aarch64') else 'amd64'}"
    return f"{system}-{m}"


def wheel_for(name: str, key: Optional[str] = None) -> Optional[Dict[str, Any]]:
    return ADDONS[name]["wheels"].get(key or platform_key())


def root() -> Path:
    """<data dir>/addons (the data dir as in connectors/paths.py, without importing the connectors)."""
    override = os.environ.get("DEVVY_DATA_DIR")
    if override:
        base = Path(override)
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "Devvy Studio"
    elif os.name == "nt":
        base = Path(os.environ.get("APPDATA", str(Path.home()))) / "Devvy Studio"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / "devvy-studio"
    return base / "addons"


def target(name: str) -> Path:
    return root() / name / ADDONS[name]["version"]


def installed(name: str) -> bool:
    return (target(name) / ".ok").is_file()


def activate(name: str) -> bool:
    """Put an installed add-on on sys.path. False when it is not installed."""
    if not installed(name):
        return False
    p = str(target(name))
    with _lock:
        if p not in sys.path:
            sys.path.insert(0, p)
            importlib.invalidate_caches()
    return True


def require(name: str):
    """Import an add-on's module: the engine's own copy when it has one, else the downloaded one."""
    mod = ADDONS[name]["module"]
    try:
        return importlib.import_module(mod)
    except ImportError:
        pass
    if activate(name):
        return importlib.import_module(mod)
    raise AddonMissing(name)


def bundled(name: str) -> bool:
    """The engine (or a development environment) has the package itself, not as a downloaded add-on."""
    mod = ADDONS[name]["module"]
    m = sys.modules.get(mod)
    origin = getattr(getattr(m, "__spec__", None), "origin", None) if m is not None else None
    if origin is None:
        spec = importlib.util.find_spec(mod)
        origin = spec.origin if spec else None
    return bool(origin) and str(root()) not in str(origin)


def status(name: str) -> Dict[str, Any]:
    spec = ADDONS[name]
    w = wheel_for(name)
    with _lock:
        job = dict(_jobs.get(name) or {})
    state = "installed" if installed(name) else job.get("state") or ("unavailable" if not w else "not-installed")
    try:
        if state != "installed" and bundled(name):
            state = "bundled"
    except Exception:
        pass
    return {"name": name, "title": spec["title"], "version": spec["version"], "licence": spec["licence"],
            "purpose": spec["purpose"], "state": state, "size": w["size"] if w else None, "platform": platform_key(),
            "done": job.get("done", 0), "total": job.get("total", w["size"] if w else 0), "error": job.get("error", "")}


def _url(w: Dict[str, Any]) -> str:
    base = (os.environ.get("DEVVY_ADDON_MIRROR") or PYPI).rstrip("/")
    return f"{base}{w['url']}{w['file']}"


def _safe_extract(zf: zipfile.ZipFile, dest: Path) -> None:
    dest = dest.resolve()
    for info in zf.infolist():
        p = PurePosixPath(info.filename)
        if p.is_absolute() or ".." in p.parts or ":" in info.filename or info.filename.startswith(("/", "\\")):
            raise ValueError(f"The package contains an unsafe path: {info.filename}")
        out = (dest / Path(*p.parts)).resolve()
        if dest not in out.parents and out != dest:
            raise ValueError(f"The package contains an unsafe path: {info.filename}")
    zf.extractall(dest)


def install(name: str, progress: Optional[Callable[[int, int], None]] = None, client=None) -> Path:
    """Download, check and unpack an add-on (blocking). Returns its folder."""
    import httpx
    if name not in ADDONS:
        raise ValueError(f"Unknown add-on: {name}")
    w = wheel_for(name)
    if not w:
        raise RuntimeError(f"{ADDONS[name]['title']} is not available for this computer ({platform_key()}).")
    if installed(name):
        return target(name)
    dl = root() / ".download"
    dl.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f"{name}-", suffix=".whl", dir=dl)
    h, got = hashlib.sha256(), 0
    try:
        own = client is None
        client = client or httpx.Client(timeout=httpx.Timeout(30.0, read=60.0), follow_redirects=True)
        try:
            with os.fdopen(fd, "wb") as f, client.stream("GET", _url(w)) as r:
                if r.status_code != 200:
                    raise RuntimeError(f"The download failed ({r.status_code}). Check the internet connection and try again.")
                for chunk in r.iter_bytes(1 << 16):
                    got += len(chunk)
                    if got > w["size"]:
                        raise RuntimeError("The download is larger than expected and was stopped.")
                    h.update(chunk)
                    f.write(chunk)
                    if progress:
                        progress(got, w["size"])
        except httpx.HTTPError as e:
            raise RuntimeError(f"The download failed: {e}. Check the internet connection and try again.")
        finally:
            if own:
                client.close()
        if got != w["size"] or h.hexdigest() != w["sha256"]:
            raise RuntimeError("The downloaded file did not match its checksum and was deleted. Try again; if it keeps "
                               "failing, something on the network is changing downloads.")
        dest = target(name)
        staging = Path(tempfile.mkdtemp(prefix=f".{name}-", dir=dest.parent if dest.parent.exists() else _mk(dest.parent)))
        try:
            with zipfile.ZipFile(tmp) as zf:
                _safe_extract(zf, staging)
            (staging / ".ok").write_text(w["sha256"])
            with _lock:
                if dest.exists():
                    shutil.rmtree(dest, ignore_errors=True)
                os.replace(staging, dest)
        except Exception:
            shutil.rmtree(staging, ignore_errors=True)
            raise
        for old in dest.parent.iterdir():  # earlier versions
            if old != dest and not old.name.startswith("."):
                shutil.rmtree(old, ignore_errors=True)
        return dest
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def _mk(p: Path) -> Path:
    p.mkdir(parents=True, exist_ok=True)
    return p


def start_install(name: str) -> Dict[str, Any]:
    """Install in the background; `status(name)` reports progress."""
    if name not in ADDONS:
        raise KeyError(name)
    with _lock:
        job = _jobs.get(name)
        if installed(name) or (job and job.get("state") == "downloading"):
            return status(name)
        w = wheel_for(name)
        _jobs[name] = {"state": "downloading", "done": 0, "total": w["size"] if w else 0, "error": ""}

    def prog(done: int, total: int) -> None:
        with _lock:
            _jobs[name].update(done=done, total=total)

    def run() -> None:
        try:
            install(name, prog)
            with _lock:
                _jobs.pop(name, None)
        except Exception as e:
            with _lock:
                _jobs[name] = {"state": "failed", "done": 0, "total": 0, "error": str(e)}
    threading.Thread(target=run, name=f"devvy-addon-{name}", daemon=True).start()
    return status(name)


def remove(name: str) -> None:
    with _lock:
        p = str(target(name))
        if p in sys.path:
            sys.path.remove(p)
        shutil.rmtree(root() / name, ignore_errors=True)
        _jobs.pop(name, None)
