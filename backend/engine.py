#!/usr/bin/env python3
"""
Devvy engine: the backend as the desktop app and the VS Code extension run it on the user's computer.

The user never starts it. The app that needs it does:

    devvy-engine --port 0 --owner desktop --parent-pid 1234     (key in DEVVY_ENGINE_KEY)

- Listens on 127.0.0.1 only, on the given port (0 picks a free one), and also on a fixed discovery
  port (the first free of 47700-47702, --pair-port) where the Devvy web app can find it and ask to
  pair (pairing.py: nothing is granted until the user allows it in the desktop app or VS Code).
- Every request needs the key (see engine_guard.py). The caller passes it in DEVVY_ENGINE_KEY, so it
  never shows in the process list; without one the engine makes its own.
- Writes <data dir>/engine.json {url, port, key, pid, version, owner}, readable only by the user, so
  the other app finds the running engine instead of starting a second one. Removed on exit.
- Exits when --parent-pid exits, so no engine is left behind when the app closes.

Data (licence, accounts, collections, OCR languages) lives in the same data dir as before: see
connectors/paths.py. `--mcp-stdio` serves Devvy's AI tools to an editor over MCP's stdio transport
(mcp_bridge.py, docs/guide/ai-assistants.md). `--info` prints engine.json for a running engine and exits. `--run-python <file>` runs a
Python file with the engine's own interpreter (the Run Python workflow step, when the computer has no Python).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

# Our code and its data files (version.json): backend/ from a checkout, devvy-engine/app/ in the
# packaged engine (engine_boot.py, docs/engine.md "Layers").
HERE = Path(__file__).resolve().parent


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


# Seconds open connections get to finish once the engine is told to stop.
GRACEFUL_S = 5

PAIR_PORTS = (47700, 47701, 47702)  # same as pairing.PAIR_PORTS (not imported: it loads FastAPI)


def listen(port: int) -> socket.socket | None:
    """A listening socket on 127.0.0.1:port, or None when the port is taken."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if os.name == "nt":
            s.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", socket.SO_REUSEADDR), 1)
        else:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("127.0.0.1", port))
        s.listen(128)
        return s
    except OSError:
        s.close()
        return None


def pair_socket(choice: int) -> socket.socket | None:
    """The fixed discovery port the Devvy web app looks for (docs/guide/web-app-local.md): the first
    free one of PAIR_PORTS, or `choice` when given; none with choice 0 or DEVVY_PAIR=0."""
    if choice == 0 or os.environ.get("DEVVY_PAIR") == "0":
        return None
    for port in ([choice] if choice > 0 else PAIR_PORTS):
        s = listen(port)
        if s:
            return s
    return None


def no_pair_port_note(choice: int) -> str | None:
    """Why the web app cannot find this engine when pair_socket() found no port, or None when
    pairing was turned off on purpose (--pair-port 0, DEVVY_PAIR=0)."""
    if choice == 0 or os.environ.get("DEVVY_PAIR") == "0":
        return None
    tried = str(choice) if choice > 0 else ", ".join(map(str, PAIR_PORTS))
    return (f"Website pairing is off: port {tried} on 127.0.0.1 is in use by another program, so the "
            "Devvy web app cannot find this engine. Close that program and restart Devvy.")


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


TICK_S = 1.0


def quiet_server_class():
    """uvicorn's Server wakes 10 times a second to check for shutdown; at idle that was most of the
    engine's CPU. This one wakes once a second (stopping takes up to a second longer)."""
    import asyncio
    import uvicorn

    class QuietServer(uvicorn.Server):
        async def main_loop(self) -> None:
            counter = 0
            should_exit = await self.on_tick(counter)
            while not should_exit:
                # on_tick refreshes the Date header when counter % 10 == 0: keep that once a tick.
                counter = (counter + 10) % 864000
                await asyncio.sleep(TICK_S)
                should_exit = await self.on_tick(counter)

    return QuietServer


def QuietServer(config):  # noqa: N802 (reads like the class it builds)
    return quiet_server_class()(config)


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


# The PATH macOS gives an app opened from the Dock or Finder (and a Linux desktop launcher may give):
# none of the user's own installs. /usr/bin first means the system's Python, not the user's.
BARE_PATH = {"/usr/bin", "/bin", "/usr/sbin", "/sbin"}
# Shells whose "$PATH" is one colon-separated string and that take -i -l -c (fish and others do not).
PATH_SHELLS = {"sh", "bash", "zsh", "ksh", "dash"}
PATH_MARK = "__DEVVY_PATH__"


def login_shell() -> str | None:
    """The user's login shell when it is one this can ask for its PATH: an absolute path to an
    executable bash, zsh, sh, ksh or dash. $SHELL is only ever run as the program, never interpreted."""
    shell = os.environ.get("SHELL") or ("/bin/zsh" if sys.platform == "darwin" else "/bin/bash")
    if not os.path.isabs(shell) or os.path.basename(shell) not in PATH_SHELLS:
        return None
    return shell if os.path.isfile(shell) and os.access(shell, os.X_OK) else None


def login_shell_path(timeout: float = 4) -> list[str]:
    """The PATH the user's login shell sets up (what Terminal has), or [] when it cannot be read.

    The shell runs a fixed command (nothing from outside goes into it) with no input, in a session of
    its own, and is stopped with everything it started when it takes longer than `timeout` seconds:
    a profile that waits for an answer must not keep the engine from starting. Not on Windows, where
    an app opened from the Start menu has the user's PATH already."""
    if os.name == "nt":
        return []
    shell = login_shell()
    if not shell:
        return []
    try:
        proc = subprocess.Popen([shell, "-ilc", f'printf "{PATH_MARK}%s{PATH_MARK}" "$PATH"'],
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                text=True, errors="replace", start_new_session=True)
    except (OSError, ValueError):
        return []
    try:
        out, _ = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            proc.kill()
        try:
            proc.communicate(timeout=1)
        except (subprocess.SubprocessError, OSError):
            pass
        return []
    except (OSError, subprocess.SubprocessError):
        return []
    m = re.search(f"{PATH_MARK}(.*?){PATH_MARK}", out or "", re.S)
    if not m or len(m.group(1)) > 32768:
        return []
    # Absolute folders only: "." or a relative entry would let the folder a tool runs in supply its programs.
    dirs = [d for d in m.group(1).split(":") if d.startswith("/") and "\n" not in d and "\0" not in d]
    return list(dict.fromkeys(dirs))


def extend_path(data: Path) -> None:
    """PATH for the tools' programs. Started from a terminal, its PATH keeps priority. Started from the
    Dock or Finder (only the bare system folders), the login shell's PATH is used, as Terminal would,
    so a tool asking for python3 gets the user's Python (Homebrew, python.org, pyenv) and not the
    system's; if the shell cannot be read, the usual install folders go before the system ones."""
    have = [d for d in os.environ.get("PATH", "").split(os.pathsep) if d]
    if os.name != "nt" and set(have) <= BARE_PATH:
        shell = login_shell_path()
        front = shell or [d for d in extra_paths(data) if d not in BARE_PATH]
        have = front + [d for d in have if d not in front]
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


def run_python_file(args: list[str]) -> int:
    """`devvy-engine --run-python <file> [args]`: run a Python file with the engine's own interpreter.

    The Run Python workflow step uses this when the computer has no Python of its own
    (studio/exec_routes.py). In the packaged engine that is the frozen interpreter, with the
    standard library and the engine's bundled packages."""
    import runpy
    if not args:
        print("usage: devvy-engine --run-python <file> [args...]", file=sys.stderr)
        return 2
    path = os.path.abspath(args[0])
    sys.argv = [path] + list(args[1:])
    sys.path.insert(0, os.path.dirname(path))
    runpy.run_path(path, run_name="__main__")
    return 0


def mcp_stdio() -> int:
    """`devvy-engine --mcp-stdio`: Devvy's AI tools over MCP's stdio transport, for editors that start
    a command (mcp_bridge.py). Talks to the running engine, or starts one."""
    sys.path.insert(0, str(HERE))
    import mcp_bridge
    cmd = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, str(HERE / "engine.py")]
    return mcp_bridge.main(cmd, read_info, answers, settings_file=str(data_dir() / "ai-tools.json"))


MIN_RUNNER_TOKEN = 24


def serve_remote(host: str, port: int) -> int:
    """A remote workflow runner: the engine on a server, reachable over the network, with the
    scheduler on. Every request needs DEVVY_RUNNER_TOKEN (X-Devvy-Key or Authorization: Bearer);
    webhooks carry their own per-schedule token. Public mode is never on here."""
    token = os.environ.get("DEVVY_RUNNER_TOKEN", "")
    if len(token) < MIN_RUNNER_TOKEN:
        print(f"Set DEVVY_RUNNER_TOKEN to a random secret of at least {MIN_RUNNER_TOKEN} characters "
              "(for example: openssl rand -base64 32).", file=sys.stderr)
        return 2
    data = data_dir()
    configure(token, data)
    os.environ["DEVVY_ENGINE_REMOTE"] = "1"
    os.environ["DEVVY_ENGINE_URL"] = f"http://127.0.0.1:{port}"
    os.chdir(data)

    import uvicorn
    sys.path.insert(0, str(HERE))
    from server import app  # noqa: E402  (after configure)

    print(json.dumps({"ready": True, "remote": True, "port": port, "version": version()}), flush=True)
    uvicorn.run(app, host=host, port=port, log_level="warning", access_log=False, lifespan="on")
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv and argv[0] == "--run-python":
        return run_python_file(argv[1:])
    if argv and argv[0] == "--mcp-stdio":
        return mcp_stdio()
    ap = argparse.ArgumentParser(prog="devvy-engine", description=__doc__.split("\n\n")[0])
    ap.add_argument("--port", type=int, default=0, help="port on 127.0.0.1 (0 picks a free one)")
    ap.add_argument("--owner", default="manual", help="who started it: desktop, vscode or manual")
    ap.add_argument("--parent-pid", type=int, default=0, help="exit when this process exits")
    ap.add_argument("--info", action="store_true", help="print engine.json of the running engine and exit")
    ap.add_argument("--version", action="store_true")
    ap.add_argument("--remote", action="store_true",
                    help="serve as a remote workflow runner (Docker): token in DEVVY_RUNNER_TOKEN, see docs/workflows-scheduling.md")
    ap.add_argument("--host", default="0.0.0.0", help="with --remote: address to listen on")
    ap.add_argument("--pair-port", type=int, default=-1,
                    help="fixed port where the Devvy web app finds this engine (default: first free of 47700-47702; 0: none)")
    args = ap.parse_args(argv)

    if args.version:
        print(version())
        return 0
    if args.info:
        info = read_info()
        print(json.dumps(info or {}))
        return 0 if info else 1
    if args.remote:
        return serve_remote(args.host, args.port or 8080)

    running = read_info()
    if running and running.get("pid") != os.getpid() and answers(running.get("url", "")):
        # One engine per user: the caller should use this one.
        print(json.dumps({"already_running": True, **running}), flush=True)
        return 3

    data = data_dir()
    key = os.environ.get("DEVVY_ENGINE_KEY") or secrets.token_urlsafe(32)
    port = args.port or free_port()
    configure(key, data)
    # Who started it, for the web app's discovery answer (pairing.py hello).
    os.environ["DEVVY_ENGINE_OWNER"] = args.owner
    # Scheduled workflows run in the Node runner, which calls this engine back (key in the environment).
    os.environ["DEVVY_ENGINE_URL"] = f"http://127.0.0.1:{port}"
    # Who started it, for GET /api/engine/status and who may restart it (engine_routes.py).
    os.environ["DEVVY_ENGINE_OWNER"] = args.owner
    os.environ["DEVVY_ENGINE_PARENT_PID"] = str(args.parent_pid or 0)
    os.chdir(data)

    sys.path.insert(0, str(HERE))
    import engine_runtime
    # A temp folder of its own, removed on exit; folders of engines that were killed outright are
    # removed now (engine_runtime.py).
    engine_runtime.setup_temp()

    import uvicorn
    from server import app  # noqa: E402  (after configure)
    import engine_routes

    # Long-lived answers (a WebSocket relay's events, a media job's progress) must not keep the engine
    # running for ever once it is told to stop: they get GRACEFUL_S seconds, then are closed.
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False, lifespan="on",
                            timeout_graceful_shutdown=GRACEFUL_S)
    server = QuietServer(config)
    exit_code = {"code": 0}

    def end(code: int) -> None:
        exit_code["code"] = code
        server.should_exit = True

    engine_routes.set_exit(end)
    engine_routes.start_idle_janitor()
    # The app's own port, and the fixed discovery port for paired web pages (pairing.py): same engine, same guard.
    main_sock = listen(port)
    if main_sock is None:
        print(f"Port {port} on 127.0.0.1 is in use.", file=sys.stderr)
        return 1
    sockets = [main_sock]
    pair = pair_socket(args.pair_port)
    if pair:
        sockets.append(pair)
    elif no_pair_port_note(args.pair_port):
        # Shown in the desktop app's and VS Code's engine log: the web app cannot find this engine.
        print(no_pair_port_note(args.pair_port), file=sys.stderr, flush=True)
    info = {"url": f"http://127.0.0.1:{port}", "port": port, "key": key, "pid": os.getpid(),
            "version": version(), "owner": args.owner, "started": int(time.time()),
            "pair_port": pair.getsockname()[1] if pair else None}

    orig_startup = server.startup

    async def startup(sockets=None):
        await orig_startup(sockets=sockets)
        write_info(info)
        print(json.dumps({"ready": True, "url": info["url"], "pid": info["pid"], "version": info["version"],
                          "pair_port": info["pair_port"]}), flush=True)

    server.startup = startup  # type: ignore[method-assign]
    if args.parent_pid:
        threading.Thread(target=watch_parent, args=(args.parent_pid, lambda: setattr(server, "should_exit", True)), daemon=True).start()
    try:
        server.run(sockets=sockets)
    finally:
        remove_info(os.getpid())
        # No helper outlives the engine (a conversion or encode that was still running), and its
        # temp folder goes with it.
        engine_runtime.kill_descendants()
        engine_runtime.cleanup_temp()
    return exit_code["code"]


if __name__ == "__main__":
    sys.exit(main())
