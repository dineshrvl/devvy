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

Three more kinds of entry, for the speech-to-text tools (studio/speech.py):
- "python": "3.13" marks wheels built for one Python version (cp313), where no abi3 build exists. They
  are offered only to an engine on that version (the frozen engine is 3.13); elsewhere the add-on is
  "unavailable" with the reason.
- "requires": other add-ons installed first, in the same download (whisper.cpp needs numpy). Sizes and
  progress count them too. A requirement the engine already has (bundled) is skipped.
- "kind": "model" is a data file, not a wheel: one file for every platform ("any"), downloaded from
  its "host" (DEVVY_MODEL_MIRROR replaces it), checked the same way and kept as it is, not unpacked.
  `model_file(name)` is its path once installed.

A download can be stopped: `remove(name)` while it runs cancels it and deletes what was written.
Wheels that put files under <name>.data/platlib (Windows DLLs) have them moved to the top, as pip
would, and on Windows the folder is added to the DLL search path when the add-on is activated.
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

# whisper.cpp (MIT) through its Python binding pywhispercpp (MIT), for Auto captions and Auto clips.
# cp313 wheels: the binding is a pybind11 module, built per Python version. numpy (BSD-3-Clause) is
# what the binding takes audio in, and what pandas is built on. whisper.cpp has no wheel for Intel
# Macs on cp313, so it is unavailable there (numpy itself has one, for pandas).
ADDONS["numpy"] = {
    "title": "numpy", "version": "2.5.5", "module": "numpy", "licence": "BSD-3-Clause", "python": "3.13",
    "purpose": "Number arrays, used by pandas and the speech-to-text engine.",
    "wheels": {
        "linux-x86_64": {"file": "numpy-2.5.5-cp313-cp313-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl", "size": 15713899,
                         "sha256": "824025655df929268bfe6b47ed91a00d14209a6f760847cf150be446829e1ce4",
                         "url": "/packages/40/d6/68dd5a83914bbcaf32b3165993f7955979916708cb0156d1e28231e18803/"},
        "linux-aarch64": {"file": "numpy-2.5.5-cp313-cp313-manylinux_2_27_aarch64.manylinux_2_28_aarch64.whl", "size": 15278148,
                          "sha256": "ae2b8285d0b4eed24739c3ca9ec0fa424a0247489c01e1d5fe2815a599e11d33",
                          "url": "/packages/57/06/de83b859944409bb9058bc6110581a3d7fc1f54d6df1222744911d7f6b19/"},
        "macos-arm64": {"file": "numpy-2.5.5-cp313-cp313-macosx_11_0_arm64.whl", "size": 10744599,
                        "sha256": "7e71ac4284c700afa654e2d15b1b174166710dca932f24045e5dc92001b5bda0",
                        "url": "/packages/d4/9a/01a332ebb0899ddb14d782f86ed66d080463e5387a8778029462d1902019/"},
        "macos-x86_64": {"file": "numpy-2.5.5-cp313-cp313-macosx_10_13_x86_64.whl", "size": 14747053,
                         "sha256": "228e3d90e967495d61ddc79dd64e95267aae3bcf1b1c516a6186429106a0b444",
                         "url": "/packages/0f/fa/4ae71d860267f2f9eaf7640516f693acf61c9575d48157cdea459c0215aa/"},
        "windows-amd64": {"file": "numpy-2.5.5-cp313-cp313-win_amd64.whl", "size": 12573354,
                          "sha256": "e0608d1585557b68dcb6a70a41654f7536567960afad79d91752d2863b242b68",
                          "url": "/packages/45/74/bb9161943fb65caf24e4bb04c788f5c7815e6cb78ac595e7f46781033c82/"},
        "windows-arm64": {"file": "numpy-2.5.5-cp313-cp313-win_arm64.whl", "size": 10528296,
                          "sha256": "e0b87886bb45621d9279dad4ab9f2d154b5db0b019d378c107b8f71527b06a4a",
                          "url": "/packages/ac/b0/792631d03588912e948c1249c03a78ca9af0c548670f8fd63ea014cbc14a/"},
    },
}
ADDONS["whispercpp"] = {
    "title": "Speech-to-text engine (whisper.cpp)", "version": "1.5.1", "module": "_pywhispercpp", "licence": "MIT",
    "python": "3.13", "requires": ["numpy"],
    "purpose": "Turns speech into text on this computer, for Auto captions and Auto clips. Nothing is uploaded.",
    "wheels": {
        "linux-x86_64": {"file": "pywhispercpp-1.5.1-cp313-cp313-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl", "size": 4675987,
                         "sha256": "3078c551ae2ee638292333eaa982481c1118306971e4bbe376a24fedf759acf1",
                         "url": "/packages/39/d6/157f5c0b4b35a8671570a93228bb63eb9cc3fa3bd1c35f2e66375f35889c/"},
        "linux-aarch64": {"file": "pywhispercpp-1.5.1-cp313-cp313-manylinux_2_27_aarch64.manylinux_2_28_aarch64.whl", "size": 4179826,
                          "sha256": "28e0499f88354abbc2c5e60e4e645fe417c43349435f23166b4c115f6f295de1",
                          "url": "/packages/24/27/a3aa9b10e920f136e34ba554e5acbde9883631998286f84b8e347f79a7ad/"},
        "macos-arm64": {"file": "pywhispercpp-1.5.1-cp313-cp313-macosx_11_0_arm64.whl", "size": 4180269,
                        "sha256": "bb91f597d5f03f9a0acd97bc02c8e4aaf22e1499ed4439fb2456ea96ae1564c6",
                        "url": "/packages/01/ec/e284dcd0f3e837e67d18a70ece751be19cc880d7b63d3932034713fbd941/"},
        "windows-amd64": {"file": "pywhispercpp-1.5.1-cp313-cp313-win_amd64.whl", "size": 1376108,
                          "sha256": "d1d31e95972416a089769db2c8db9661c639a1c8be4ecdd97f0712d9e8e77b08",
                          "url": "/packages/53/f8/8649f3d284c673f431fd8455ba86df039163f6c0e1d71b3de9e2ca57c861/"},
    },
}

# pandas (BSD-3-Clause) and pyarrow (Apache-2.0), for DataFrame Studio (studio/dataframe_routes.py).
# cp313 wheels (both are compiled per Python version). pandas needs numpy (above); python-dateutil,
# six and tzdata, its other requirements, are already in the engine (requirements-engine.lock).
# pyarrow reads and writes Parquet; it is asked for only when a Parquet file is opened or saved. It
# has no Windows-on-Arm wheel for cp313, so Parquet is unavailable there (CSV, Excel and JSON work).
# The server (requirements.txt) has pandas installed; the engine does not, and gets it from here.
ADDONS["pandas"] = {
    "title": "pandas", "version": "3.1.2", "module": "pandas", "licence": "BSD-3-Clause", "python": "3.13",
    "requires": ["numpy"],
    "purpose": "DataFrames for DataFrame Studio: load CSV, Excel and JSON files and run pandas code on them.",
    "wheels": {
        "linux-x86_64": {"file": "pandas-3.1.2-cp313-cp313-manylinux_2_24_x86_64.manylinux_2_28_x86_64.whl", "size": 11989029,
                        "sha256": "8b019b0f4875226840cd5ccaed037214f3498f11a28429b62e0d484686ca194f",
                        "url": "/packages/74/7e/2bfa9e23353796bd3a2bae1056916de6bcf03eeef7f1dde9d01964d36f22/"},
        "linux-aarch64": {"file": "pandas-3.1.2-cp313-cp313-manylinux_2_24_aarch64.manylinux_2_28_aarch64.whl", "size": 11437841,
                         "sha256": "e15d65b03cd50a3fbb8a5853f1464ab46a601c0268f3ea62bc50ef1a8e57b5b4",
                         "url": "/packages/1a/b2/d39ef624f5f7391b907febfd2a929406f01b6db9c9c5ed2e637325a5fd44/"},
        "macos-arm64": {"file": "pandas-3.1.2-cp313-cp313-macosx_11_0_arm64.whl", "size": 11193677,
                       "sha256": "7993f966066ad8d33e0011bc13937205e1a679fde3dae97a2f46c712dffce375",
                       "url": "/packages/f9/cc/1fa91d968ecf5a4f44b38dbbd1d1387138c60a0f1eee8b409c7d58999278/"},
        "macos-x86_64": {"file": "pandas-3.1.2-cp313-cp313-macosx_10_13_x86_64.whl", "size": 11617739,
                        "sha256": "4ffd517536ead91a84586d13e402b2b69407a6f33461e29a52d7b8a95d29fa9c",
                        "url": "/packages/ed/a1/21c8015572410662079c4dad29ea3398e7b8d92a196229ab5770328bd344/"},
        "windows-amd64": {"file": "pandas-3.1.2-cp313-cp313-win_amd64.whl", "size": 10667825,
                         "sha256": "e76df95f47c5ea3b95267c0b7c155f0ee2837cdeb61d6404a593230ec3a20f3f",
                         "url": "/packages/70/87/f27f8e3bc9d53e69f1cd8b9eba0914659b86af556f012f182e4ff4e7971a/"},
        "windows-arm64": {"file": "pandas-3.1.2-cp313-cp313-win_arm64.whl", "size": 10112949,
                         "sha256": "a3c26bee2650d283ac3ddca61a8f19c6c810bcff596b27af5bceac91b8faa555",
                         "url": "/packages/87/f6/33144cd14719c2660daca86abb081549c9992a15e1e8fc966804f0294704/"},
    },
}
ADDONS["pyarrow"] = {
    "title": "pyarrow", "version": "26.0.1", "module": "pyarrow", "licence": "Apache-2.0", "python": "3.13",
    "requires": ["pandas"],
    "purpose": "Reads and writes Parquet files in DataFrame Studio.",
    "wheels": {
        "linux-x86_64": {"file": "pyarrow-26.0.1-cp313-cp313-manylinux_2_28_x86_64.whl", "size": 55038406,
                        "sha256": "f71221bbc7707e3fad920d0478db9350791d4714ec445299ee0d56559fbc156c",
                        "url": "/packages/96/54/33c2df56948d88a4d83a52999a4a81a4871b2de481ff25ccd6f5ccd2589a/"},
        "linux-aarch64": {"file": "pyarrow-26.0.1-cp313-cp313-manylinux_2_28_aarch64.whl", "size": 51815955,
                         "sha256": "a3a79661404ba3d41b7c9a45cb56113246a244b38cb1393fadae289bc66b91b4",
                         "url": "/packages/31/02/d9462d1ae4e54c3964af38316a802b29c28970b7d375722ef190af736640/"},
        "macos-arm64": {"file": "pyarrow-26.0.1-cp313-cp313-macosx_12_0_arm64.whl", "size": 37292947,
                       "sha256": "4cb739ccb87292c673e1f69819b68432a73bb8bb456e8599641bba9183a8a1dd",
                       "url": "/packages/15/b8/c31c51fbe7df901817d88c73eeec25079d0da5f7c7b67fc0bf071f6a2df5/"},
        "macos-x86_64": {"file": "pyarrow-26.0.1-cp313-cp313-macosx_12_0_x86_64.whl", "size": 39767535,
                        "sha256": "50b40aea92f43b2b6da3427548a5337741b4b93b92e8015a8a3eefc0e75acca2",
                        "url": "/packages/fd/63/0c2559ae33ce59d2ca5ce74117676f8ff8da4cf102729a158ea46415eb50/"},
        "windows-amd64": {"file": "pyarrow-26.0.1-cp313-cp313-win_amd64.whl", "size": 28989592,
                         "sha256": "8196f36a2f4cb8d2d6ef3651941b80e5ccf125d7653657d99af5bb298e7a7026",
                         "url": "/packages/c1/9e/b6c8afec2ffc06bbd00a88326826f9d66e4bbca752c0837ee8e2dbf2238f/"},
    },
}

# Whisper models (OpenAI, MIT) in whisper.cpp's format, 5-bit quantised (q5_1): a third of the size of
# the full-precision files with almost the same accuracy. Pinned to one revision of the repository.
_HF = "https://huggingface.co"
_WHISPER_REV = "/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/"
for _name, _title, _file, _size, _sha, _about in (
    ("tiny", "Tiny", "ggml-tiny-q5_1.bin", 32152673, "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7",
     "Fastest. Good for clear speech in English and other common languages."),
    ("base", "Base", "ggml-base-q5_1.bin", 59707625, "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
     "A good balance: noticeably more accurate than Tiny, about twice as slow."),
    ("small", "Small", "ggml-small-q5_1.bin", 190085487, "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
     "The most accurate here, best for accents, noise and less common languages. About three times slower than Base."),
):
    ADDONS[f"whisper-{_name}"] = {
        "title": f"Whisper {_title} model", "version": "q5_1", "kind": "model", "module": None, "licence": "MIT",
        "purpose": _about,
        "wheels": {"any": {"file": _file, "size": _size, "sha256": _sha, "url": _WHISPER_REV, "host": _HF}},
    }

_lock = threading.RLock()
_jobs: Dict[str, Dict[str, Any]] = {}   # name -> {state: downloading|failed, done, total, error}
_cancel: Dict[str, threading.Event] = {}  # name -> set to stop its download
_dll_dirs: list = []                      # handles from os.add_dll_directory, kept alive


class AddonMissing(Exception):
    """The tool needs an add-on that is not installed yet."""

    def __init__(self, name: str):
        spec = ADDONS[name]
        total = download_size(name)
        size = f" (about {round(total / 1_000_000)} MB)" if total else ""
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


def python_ok(name: str) -> bool:
    """The add-on's wheels fit the Python this engine runs on (always true for abi3 and pure wheels)."""
    want = ADDONS[name].get("python")
    return not want or want == f"{sys.version_info[0]}.{sys.version_info[1]}"


def wheel_for(name: str, key: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """The file for a platform (this computer when `key` is None, which also checks the Python version)."""
    if key is None and not python_ok(name):
        return None
    wheels = ADDONS[name]["wheels"]
    return wheels.get(key or platform_key()) or wheels.get("any")


def requirements(name: str) -> list:
    """Add-ons to install before this one that this engine does not have yet."""
    out: list = []
    for req in ADDONS[name].get("requires", []):
        out += [r for r in requirements(req) if r not in out]
        if req not in out and not (installed(req) or bundled(req)):
            out.append(req)
    return out


def download_size(name: str) -> int:
    """Bytes to download for this add-on and its missing requirements (0 when it is not available)."""
    total = 0
    for n in [*requirements(name), name]:
        if n == name and installed(n):
            continue
        w = wheel_for(n)
        if not w:
            return 0
        total += w["size"]
    return total


def model_file(name: str) -> Optional[Path]:
    """The downloaded file of a model add-on, or None when it is not installed."""
    if not installed(name):
        return None
    return target(name) / ADDONS[name]["wheels"]["any"]["file"]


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
    """Put an installed add-on (and its downloaded requirements) on sys.path. False when it is not installed."""
    if not installed(name):
        return False
    for req in ADDONS[name].get("requires", []):
        activate(req)
    p = str(target(name))
    with _lock:
        if p not in sys.path:
            sys.path.insert(0, p)
            if os.name == "nt" and hasattr(os, "add_dll_directory"):  # the DLLs beside a .pyd
                try:
                    _dll_dirs.append(os.add_dll_directory(p))
                except OSError:
                    pass
            importlib.invalidate_caches()
    return True


def require(name: str):
    """Import an add-on's module: the engine's own copy when it has one, else the downloaded one."""
    mod = ADDONS[name]["module"]
    if not mod:
        raise ValueError(f"{name} is a data file, not a module: use model_file().")
    try:
        return importlib.import_module(mod)
    except ImportError:
        pass
    if not requirements(name) and activate(name):
        return importlib.import_module(mod)
    raise AddonMissing(name)


def bundled(name: str) -> bool:
    """The engine (or a development environment) has the package itself, not as a downloaded add-on."""
    mod = ADDONS[name]["module"]
    if not mod:
        return False
    m = sys.modules.get(mod)
    origin = getattr(getattr(m, "__spec__", None), "origin", None) if m is not None else None
    if origin is None:
        spec = importlib.util.find_spec(mod)
        origin = spec.origin if spec else None
    return bool(origin) and str(root()) not in str(origin)


def unavailable_reason(name: str) -> str:
    """Why this add-on cannot be installed on this engine, or "" when it can."""
    spec = ADDONS[name]
    if not python_ok(name):
        return (f"{spec['title']} is built for Python {spec['python']}, and this engine runs Python "
                f"{sys.version_info[0]}.{sys.version_info[1]}. Use the engine of the Devvy desktop app.")
    for n in [*spec.get("requires", []), name]:
        if not python_ok(n) or not wheel_for(n):
            return f"{ADDONS[n]['title']} is not available for this computer ({platform_key()})."
    return ""


def status(name: str) -> Dict[str, Any]:
    spec = ADDONS[name]
    with _lock:
        job = dict(_jobs.get(name) or {})
    why = unavailable_reason(name)
    ready = installed(name) and not requirements(name)
    state = "installed" if ready else job.get("state") or ("unavailable" if why else "not-installed")
    try:
        if state != "installed" and bundled(name):
            state = "bundled"
    except Exception:
        pass
    size = None if why else (download_size(name) or wheel_for(name)["size"])
    return {"name": name, "title": spec["title"], "version": spec["version"], "licence": spec["licence"],
            "purpose": spec["purpose"], "kind": spec.get("kind", "package"), "state": state, "size": size,
            "platform": platform_key(), "done": job.get("done", 0), "total": job.get("total", size or 0),
            "error": job.get("error", "") or why}


def _url(w: Dict[str, Any]) -> str:
    if w.get("host"):  # a model: its own host, or a mirror of it
        base = (os.environ.get("DEVVY_MODEL_MIRROR") or w["host"]).rstrip("/")
    else:
        base = (os.environ.get("DEVVY_ADDON_MIRROR") or PYPI).rstrip("/")
    return f"{base}{w['url']}{w['file']}"


class Cancelled(Exception):
    """The download was stopped (cancel_install or remove while it ran)."""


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
    # pip moves <dist>.data/platlib and purelib to the top of site-packages (Windows wheels put DLLs there).
    for data in dest.glob("*.data"):
        for sub in ("platlib", "purelib"):
            src = data / sub
            if src.is_dir():
                for item in src.iterdir():
                    os.replace(item, dest / item.name)
        shutil.rmtree(data, ignore_errors=True)


def install(name: str, progress: Optional[Callable[[int, int], None]] = None, client=None,
            cancel: Optional[threading.Event] = None) -> Path:
    """Download, check and unpack an add-on and its missing requirements (blocking). Returns its folder."""
    if name not in ADDONS:
        raise ValueError(f"Unknown add-on: {name}")
    why = unavailable_reason(name)
    if why:
        raise RuntimeError(why)
    total, done = download_size(name), 0
    for req in requirements(name):
        _install_one(req, (lambda d, t, base=done: progress(base + d, total)) if progress else None, client, cancel)
        done += wheel_for(req)["size"]
    if installed(name):
        return target(name)
    return _install_one(name, (lambda d, t: progress(done + d, total)) if progress else None, client, cancel)


def _install_one(name: str, progress: Optional[Callable[[int, int], None]], client,
                 cancel: Optional[threading.Event]) -> Path:
    import httpx
    w = wheel_for(name)
    if not w:
        raise RuntimeError(f"{ADDONS[name]['title']} is not available for this computer ({platform_key()}).")
    if installed(name):
        return target(name)
    model = ADDONS[name].get("kind") == "model"
    dl = root() / ".download"
    dl.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f"{name}-", suffix=".part" if model else ".whl", dir=dl)
    h, got = hashlib.sha256(), 0
    try:
        own = client is None
        client = client or httpx.Client(timeout=httpx.Timeout(30.0, read=60.0), follow_redirects=True)
        try:
            with os.fdopen(fd, "wb") as f, client.stream("GET", _url(w)) as r:
                if r.status_code != 200:
                    raise RuntimeError(f"The download failed ({r.status_code}). Check the internet connection and try again.")
                for chunk in r.iter_bytes(1 << 16):
                    if cancel is not None and cancel.is_set():
                        raise Cancelled()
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
            if model:
                os.replace(tmp, staging / w["file"])  # the same disk: a rename, not a copy
            else:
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
        if (installed(name) and not requirements(name)) or (job and job.get("state") == "downloading"):
            return status(name)
        stop = _cancel[name] = threading.Event()
        _jobs[name] = {"state": "downloading", "done": 0, "total": download_size(name), "error": ""}

    def prog(done: int, total: int) -> None:
        with _lock:
            if name in _jobs and not stop.is_set():
                _jobs[name].update(done=done, total=total)

    def run() -> None:
        try:
            install(name, prog, cancel=stop)
            with _lock:
                _jobs.pop(name, None)
        except Cancelled:
            with _lock:
                _jobs.pop(name, None)
        except Exception as e:
            with _lock:
                _jobs[name] = {"state": "failed", "done": 0, "total": 0, "error": str(e)}
        finally:
            with _lock:
                if _cancel.get(name) is stop:
                    _cancel.pop(name, None)
    threading.Thread(target=run, name=f"devvy-addon-{name}", daemon=True).start()
    return status(name)


def cancel_install(name: str) -> bool:
    """Stop a download in progress. True when one was running."""
    with _lock:
        ev = _cancel.get(name)
        if ev is None:
            return False
        ev.set()
        _jobs.pop(name, None)
        return True


def remove(name: str) -> None:
    """Delete an add-on (it is downloaded again when needed), stopping its download if one is running.
    Its requirements stay: another add-on may use them."""
    cancel_install(name)
    with _lock:
        p = str(target(name))
        if p in sys.path:
            sys.path.remove(p)
        shutil.rmtree(root() / name, ignore_errors=True)
        _jobs.pop(name, None)
