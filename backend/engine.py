#!/usr/bin/env python3
"""
Devvy engine: the backend as the desktop app and the VS Code extension run it on the user's computer.

The user never starts it. The app that needs it does:

    devvy-engine --port 0 --owner desktop --parent-pid 1234     (key in DEVVY_ENGINE_KEY)

- Listens on 127.0.0.1 only, on the given port (0 picks a free one).
- Every request needs the key (see engine_guard.py). The caller passes it in DEVVY_ENGINE_KEY, so it
  never shows in the process list; without one the engine makes its own.
- Writes <data dir>/engine.json {url, port, key, pid, version, owner}, readable only by the user, so
  the other app finds the running engine instead of starting a second one. Removed on exit.
- Exits when --parent-pid exits, so no engine is left behind when the app closes.

Data (licence, accounts, collections, OCR languages) lives in the same data dir as before: see
connectors/paths.py. `--info` prints engine.json for a running engine and exits.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import socket
import sys
import threading
import time
from pathlib import Path

HERE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))


def data_dir() -> Path:
    """Same place as connectors/paths.py (not imported: that package loads the whole server)."""
    override = os.environ.get("DEVVY_DATA_DIR")
    if override:
        base = Path(override)
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "Devvy Studio"
    elif os.name == "nt":
        base = Path(os.environ.get("APPDATA", str(Path.home()))) / "Devvy Studio"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / "devvy-studio"
    base.mkdir(parents=True, exist_ok=True)
    return base


def info_path() -> Path:
    return data_dir() / "engine.json"


def version() -> str:
    try:
        return json.loads((HERE / "version.json").read_text())["version"]
    except Exception:
        return "0.0.0"


def pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        import ctypes
        k = ctypes.windll.kernel32  # type: ignore[attr-defined]
        h = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return False
        code = ctypes.c_ulong()
        ok = k.GetExitCodeProcess(h, ctypes.byref(code))
        k.CloseHandle(h)
        return bool(ok) and code.value == 259  # STILL_ACTIVE
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def read_info() -> dict | None:
    """engine.json of a live engine, or None."""
    try:
        info = json.loads(info_path().read_text())
    except Exception:
        return None
    return info if pid_alive(int(info.get("pid", 0))) else None


def answers(url: str, timeout: float = 1.5) -> bool:
    """True when an engine answers its health check at url. A live pid alone is not enough: after
    a crash the pid in a leftover engine.json may belong to some other program."""
    import urllib.request
    if not url.startswith(("http://127.0.0.1:", "http://localhost:")):
        return False
    try:
        with urllib.request.urlopen(url.rstrip("/") + "/api/", timeout=timeout) as r:
            return r.status == 200
    except Exception:
        return False


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def write_info(info: dict) -> None:
    """Atomic, readable only by this user: the key is in it."""
    path = info_path()
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(json.dumps(info, indent=2))
    os.replace(tmp, path)


def remove_info(pid: int) -> None:
    try:
        if json.loads(info_path().read_text()).get("pid") == pid:
            info_path().unlink()
    except Exception:
        pass


def watch_parent(parent: int, stop) -> None:
    while True:
        time.sleep(2)
        if not pid_alive(parent):
            stop()
            return


def extra_paths(data: Path) -> list[str]:
    """Where programs the tools use (ffmpeg, Tesseract, Docker, LibreOffice, Ghostscript) live when
    PATH does not say: an app opened from Finder or the Start menu does not get the shell's PATH.
    Folders that do not exist yet are kept, so a program installed later is found without a restart."""
    home = Path.home()
    dirs = [data / "tools" / "bin"]
    if sys.platform == "darwin":
        dirs += [Path("/opt/homebrew/bin"), Path("/usr/local/bin"), Path("/opt/local/bin"),
                 Path("/Applications/Docker.app/Contents/Resources/bin"), home / ".local/bin"]
    elif os.name == "nt":
        pf = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        local = Path(os.environ.get("LOCALAPPDATA", home / "AppData/Local"))
        dirs += [local / "Microsoft/WinGet/Links", pf / "Tesseract-OCR", pf / "LibreOffice/program",
                 pf / "Docker/Docker/resources/bin", Path(r"C:\ProgramData\chocolatey\bin"), home / "scoop/shims"]
        dirs += sorted(pf.glob("gs/*/bin"), reverse=True)
    else:
        dirs += [Path("/usr/local/bin"), home / ".local/bin", Path("/snap/bin")]
    return [str(d) for d in dirs]


def extend_path(data: Path) -> None:
    have = os.environ.get("PATH", "").split(os.pathsep)
    add = [d for d in extra_paths(data) if d not in have]
    os.environ["PATH"] = os.pathsep.join(have + add)


def configure(key: str, data: Path) -> None:
    """Environment for server.py, set before it is imported."""
    os.environ["APP_MODE"] = "desktop"
    os.environ["DEVVY_ENGINE_KEY"] = key
    os.environ.setdefault("DATABASE_URL", f"sqlite+aiosqlite:///{(data / 'devvy.db').as_posix()}")
    os.environ.setdefault("CORS_ORIGINS", "*")
    os.environ.pop("DEVVY_PUBLIC", None)
    os.environ.pop("DEVVY_LICENSE_SERVER", None)
    extend_path(data)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="devvy-engine", description=__doc__.split("\n\n")[0])
    ap.add_argument("--port", type=int, default=0, help="port on 127.0.0.1 (0 picks a free one)")
    ap.add_argument("--owner", default="manual", help="who started it: desktop, vscode or manual")
    ap.add_argument("--parent-pid", type=int, default=0, help="exit when this process exits")
    ap.add_argument("--info", action="store_true", help="print engine.json of the running engine and exit")
    ap.add_argument("--version", action="store_true")
    args = ap.parse_args(argv)

    if args.version:
        print(version())
        return 0
    if args.info:
        info = read_info()
        print(json.dumps(info or {}))
        return 0 if info else 1

    running = read_info()
    if running and running.get("pid") != os.getpid() and answers(running.get("url", "")):
        # One engine per user: the caller should use this one.
        print(json.dumps({"already_running": True, **running}), flush=True)
        return 3

    data = data_dir()
    key = os.environ.get("DEVVY_ENGINE_KEY") or secrets.token_urlsafe(32)
    port = args.port or free_port()
    configure(key, data)
    os.chdir(data)

    import uvicorn
    sys.path.insert(0, str(HERE))
    from server import app  # noqa: E402  (after configure)

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False, lifespan="on")
    server = uvicorn.Server(config)
    info = {"url": f"http://127.0.0.1:{port}", "port": port, "key": key, "pid": os.getpid(),
            "version": version(), "owner": args.owner, "started": int(time.time())}

    orig_startup = server.startup

    async def startup(sockets=None):
        await orig_startup(sockets=sockets)
        write_info(info)
        print(json.dumps({"ready": True, "url": info["url"], "pid": info["pid"], "version": info["version"]}), flush=True)

    server.startup = startup  # type: ignore[method-assign]
    if args.parent_pid:
        threading.Thread(target=watch_parent, args=(args.parent_pid, lambda: setattr(server, "should_exit", True)), daemon=True).start()
    try:
        server.run()
    finally:
        remove_info(os.getpid())
    return 0


if __name__ == "__main__":
    sys.exit(main())
