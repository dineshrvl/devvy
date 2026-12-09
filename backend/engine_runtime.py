"""What the engine knows about itself at run time: its processes, their memory, its temp folder.

No third-party packages (the engine ships without psutil): the process table comes from /proc on
Linux, `ps` on macOS and the Toolhelp/PSAPI calls on Windows. Everything here is best effort and
never raises: a status page that fails is worse than one with a missing number.

Temp folder: the engine (engine.py) gives itself a folder of its own, <system temp>/devvy-engine-<pid>,
and points Python's `tempfile` at it, so every upload, conversion and media job lands there. It is
removed when the engine exits, and folders left by an engine that was killed outright are removed
when the next one starts. The helpers it started (LibreOffice, ffmpeg, a browser, code runners) are
ended with it.
"""
from __future__ import annotations

import gc
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, Iterable, List, Optional

TEMP_PREFIX = "devvy-engine-"
# Folders older engines (before the engine had a temp folder of its own) made directly in the system
# temp folder. Removed at start when they are more than a day old: no job runs that long.
LEGACY_PREFIXES = ("devvy-media-", "devvy-office-", "devvy-html-", "devvy-img-", "devvy-ocr-", "devvy-latex-",
                   "devvy-py-", "devvy-sh-", "devvy-run-", "devvy-proto-", "devvy-mtls-")
LEGACY_AGE_S = 24 * 3600

STARTED = time.time()


# ---------------------------------------------------------------------------------------------- processes

_CLK_TCK = os.sysconf("SC_CLK_TCK") if hasattr(os, "sysconf") else 100
_PAGE = os.sysconf("SC_PAGE_SIZE") if hasattr(os, "sysconf") else 4096


def _ps_time(t: str) -> float:
    """ps's cputime, [[dd-]hh:]mm:ss[.cc], in seconds."""
    days = 0
    if "-" in t:
        d, t = t.split("-", 1)
        days = int(d)
    secs = 0.0
    for part in t.split(":"):
        secs = secs * 60 + float(part)
    return days * 86400 + secs


def _table_linux() -> List[dict]:
    out = []
    for name in os.listdir("/proc"):
        if not name.isdigit():
            continue
        try:
            with open(f"/proc/{name}/stat", "rb") as f:
                stat = f.read().decode("utf-8", "replace")
            # comm may hold spaces and parentheses: split at the last ')'.
            comm = stat[stat.index("(") + 1:stat.rindex(")")]
            rest = stat[stat.rindex(")") + 2:].split()
            state, ppid, rss_pages = rest[0], int(rest[1]), int(rest[21])
            cpu = (int(rest[11]) + int(rest[12])) / _CLK_TCK
            out.append({"pid": int(name), "ppid": ppid, "name": comm, "rss": rss_pages * _PAGE, "state": state, "cpu": cpu})
        except (OSError, ValueError, IndexError):
            continue
    return out


def _table_ps() -> List[dict]:
    try:
        text = subprocess.run(["ps", "-axo", "pid=,ppid=,rss=,state=,time=,comm="], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    out = []
    for line in text.splitlines():
        parts = line.split(None, 5)
        if len(parts) < 6:
            continue
        try:
            out.append({"pid": int(parts[0]), "ppid": int(parts[1]), "rss": int(parts[2]) * 1024, "state": parts[3][:1],
                        "cpu": _ps_time(parts[4]), "name": os.path.basename(parts[5].strip())})
        except ValueError:
            continue
    return out


def _table_windows() -> List[dict]:  # pragma: no cover - Windows only
    import ctypes
    from ctypes import wintypes

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_void_p), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD),
                    ("szExeFile", ctypes.c_wchar * 260)]

    class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t), ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]

    k = ctypes.windll.kernel32  # type: ignore[attr-defined]
    k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    snap = k.CreateToolhelp32Snapshot(0x2, 0)  # TH32CS_SNAPPROCESS
    if not snap or snap == wintypes.HANDLE(-1).value:
        return []
    out = []
    try:
        e = PROCESSENTRY32W()
        e.dwSize = ctypes.sizeof(e)
        ok = k.Process32FirstW(snap, ctypes.byref(e))
        while ok:
            out.append({"pid": int(e.th32ProcessID), "ppid": int(e.th32ParentProcessID), "name": e.szExeFile, "rss": 0, "state": "R", "cpu": 0.0})
            ok = k.Process32NextW(snap, ctypes.byref(e))
    finally:
        k.CloseHandle(snap)
    return out


def _windows_rss(pid: int) -> int:  # pragma: no cover - Windows only
    import ctypes
    from ctypes import wintypes

    class PMC(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t)] + [(f"f{i}", ctypes.c_size_t) for i in range(6)]

    k = ctypes.windll.kernel32  # type: ignore[attr-defined]
    h = k.OpenProcess(0x1000 | 0x0010, False, pid)  # QUERY_LIMITED_INFORMATION | VM_READ
    if not h:
        return 0
    try:
        c = PMC()
        c.cb = ctypes.sizeof(c)
        return int(c.WorkingSetSize) if k.K32GetProcessMemoryInfo(h, ctypes.byref(c), c.cb) else 0
    finally:
        k.CloseHandle(h)


def process_table() -> List[dict]:
    """Every process on this computer: {pid, ppid, name, rss (bytes), state}. Empty when unreadable."""
    try:
        if sys.platform.startswith("linux") and os.path.isdir("/proc"):
            return _table_linux()
        if os.name == "nt":
            return _table_windows()
        return _table_ps()
    except Exception:
        return []


def descendants(pid: int, table: Optional[List[dict]] = None) -> List[dict]:
    """The processes `pid` started, and the ones they started, ..., with their memory."""
    table = process_table() if table is None else table
    kids: Dict[int, List[dict]] = {}
    for p in table:
        kids.setdefault(p["ppid"], []).append(p)
    out, todo, seen = [], [pid], {pid}
    while todo:
        for p in kids.get(todo.pop(), []):
            if p["pid"] in seen:
                continue
            seen.add(p["pid"])
            out.append(p)
            todo.append(p["pid"])
    if os.name == "nt":  # pragma: no cover - Windows only
        for p in out:
            p["rss"] = _windows_rss(p["pid"])
    return out


def own_rss(table: Optional[List[dict]] = None) -> int:
    pid = os.getpid()
    if os.name == "nt":  # pragma: no cover - Windows only
        return _windows_rss(pid)
    for p in (table if table is not None else process_table()):
        if p["pid"] == pid:
            return p["rss"]
    return 0


def helper_label(name: str) -> str:
    """A process name as people know the program."""
    n = name.lower().removesuffix(".exe")
    if n in ("soffice", "soffice.bin", "oosplash", "libreoffice"):
        return "LibreOffice"
    if n in ("ffmpeg", "ffprobe"):
        return "ffmpeg"
    if n.startswith("tesseract"):
        return "Tesseract"
    if n in ("chrome", "chromium", "chromium-browser", "google-chrome", "msedge", "headless_shell") or n.startswith("chrome_") or n == "chrome-sandbox":
        return "Browser (HTML to PDF)"
    if n in ("gs", "gswin64c", "gswin32c", "qpdf"):
        return "Ghostscript"
    if n in ("tectonic", "pdflatex", "xelatex", "lualatex", "latexmk"):
        return "LaTeX"
    if n.startswith("node") and "devvy" in n:
        return "Workflow runner"
    return name


def kill_descendants(grace: float = 2.0) -> int:
    """End every process this engine started (and theirs): politely, then outright after `grace` s."""
    procs = [p for p in descendants(os.getpid()) if p.get("state") != "Z"]
    if not procs:
        return 0
    for p in procs:
        try:
            os.kill(p["pid"], signal.SIGTERM)
        except OSError:
            pass
    if os.name != "nt":
        deadline = time.monotonic() + grace
        while time.monotonic() < deadline:
            alive = [p for p in procs if _alive(p["pid"])]
            if not alive:
                break
            time.sleep(0.1)
        for p in procs:
            if _alive(p["pid"]):
                try:
                    os.kill(p["pid"], signal.SIGKILL)
                except OSError:
                    pass
        _reap()
    return len(procs)


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    # A child that has exited but was not waited for yet is a zombie: as good as gone.
    try:
        with open(f"/proc/{pid}/stat", "rb") as f:
            return f.read().rsplit(b")", 1)[1].split()[0] != b"Z"
    except OSError:
        return True


def _reap() -> None:
    """Collect children of ours that have exited (so none stays a zombie)."""
    if os.name == "nt":
        return
    while True:
        try:
            pid, _ = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            return
        except OSError:
            return
        if pid == 0:
            return


# ---------------------------------------------------------------------------------------------- CPU

def own_cpu_seconds() -> float:
    t = os.times()
    return t.user + t.system


_cpu_last: Optional[tuple] = None  # (monotonic time, own cpu s, {pid: cpu s})


def cpu_percent(kids: List[dict]) -> Dict[str, float]:
    """CPU use since the last call (100 = one core busy): {engine, helpers, total}. With no recent
    call to compare with, it measures over half a second (so call it in a thread)."""
    global _cpu_last
    now, mine, theirs = time.monotonic(), own_cpu_seconds(), {p["pid"]: p.get("cpu", 0.0) for p in kids}
    last = _cpu_last
    if last is None or now - last[0] > 120 or now - last[0] < 0.2:
        time.sleep(0.5)
        last = (now, mine, theirs)
        now, mine = time.monotonic(), own_cpu_seconds()
        theirs = {p["pid"]: p.get("cpu", 0.0) for p in descendants(os.getpid())}
    _cpu_last = (now, mine, theirs)
    wall = max(1e-3, now - last[0])
    eng = max(0.0, (mine - last[1]) / wall * 100)
    # A helper that started since the last look counts from zero.
    helpers = sum(max(0.0, c - last[2].get(pid, 0.0)) for pid, c in theirs.items()) / wall * 100
    return {"engine": round(eng, 1), "helpers": round(helpers, 1), "total": round(eng + helpers, 1)}


# ---------------------------------------------------------------------------------------------- memory

def trim_memory() -> None:
    """Hand freed memory back to the system: a full garbage collection, then glibc's malloc_trim."""
    gc.collect()
    if sys.platform.startswith("linux"):
        try:
            import ctypes
            ctypes.CDLL("libc.so.6").malloc_trim(0)
        except Exception:
            pass


# ---------------------------------------------------------------------------------------------- temp folder

def _pid_alive(pid: int) -> bool:
    try:
        import engine  # pid_alive knows Windows too
        return engine.pid_alive(pid)
    except Exception:
        return _alive(pid)


def clean_stale_temp(base: Path, now: Optional[float] = None) -> List[str]:
    """Remove temp folders left by engines that are no longer running (killed outright, or crashed),
    and day-old folders of older engines. Returns the names removed."""
    now = now or time.time()
    removed = []
    try:
        entries = list(base.iterdir())
    except OSError:
        return removed
    for p in entries:
        name = p.name
        try:
            if name.startswith(TEMP_PREFIX):
                pid = int(name[len(TEMP_PREFIX):]) if name[len(TEMP_PREFIX):].isdigit() else -1
                if pid == os.getpid() or (pid > 0 and _pid_alive(pid)):
                    continue
            elif name.startswith(LEGACY_PREFIXES):
                if now - p.lstat().st_mtime < LEGACY_AGE_S:
                    continue
            else:
                continue
            if p.is_dir() and not p.is_symlink():
                shutil.rmtree(p, ignore_errors=True)
            else:
                p.unlink(missing_ok=True)
            removed.append(name)
        except OSError:
            continue
    return removed


_temp_root: Optional[Path] = None


def setup_temp(base: Optional[Path] = None) -> Path:
    """Give this engine a temp folder of its own and point `tempfile` at it. Cleans up after
    engines that did not get to (see clean_stale_temp)."""
    global _temp_root
    base = Path(base or tempfile.gettempdir())
    clean_stale_temp(base)
    root = base / f"{TEMP_PREFIX}{os.getpid()}"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    tempfile.tempdir = str(root)
    _temp_root = root
    return root


def cleanup_temp() -> None:
    global _temp_root
    root = _temp_root
    if root is None:
        return
    shutil.rmtree(root, ignore_errors=True)
    if tempfile.tempdir == str(root):
        tempfile.tempdir = None
    _temp_root = None


def temp_root() -> Path:
    return _temp_root or Path(tempfile.gettempdir())


def dir_usage(root: Path, limit: int = 200_000) -> Dict[str, int]:
    """{bytes, files} under root (stops counting after `limit` files)."""
    size = files = 0
    for dirpath, _dirs, names in os.walk(root):
        for n in names:
            files += 1
            try:
                size += os.lstat(os.path.join(dirpath, n)).st_size
            except OSError:
                pass
            if files >= limit:
                return {"bytes": size, "files": files}
    return {"bytes": size, "files": files}


def open_files() -> Optional[int]:
    """How many files and sockets this process has open (Linux and macOS), else None."""
    for d in ("/proc/self/fd", "/dev/fd"):
        try:
            return len(os.listdir(d))
        except OSError:
            continue
    return None


def group(procs: Iterable[dict]) -> List[dict]:
    """Processes by program: [{name, count, rss, pids}], largest first."""
    by: Dict[str, dict] = {}
    for p in procs:
        if p.get("state") == "Z":
            continue
        label = helper_label(p["name"])
        g = by.setdefault(label, {"name": label, "count": 0, "rss": 0, "pids": []})
        g["count"] += 1
        g["rss"] += p["rss"]
        g["pids"].append(p["pid"])
    return sorted(by.values(), key=lambda g: -g["rss"])


# ---------------------------------------------------------------------------------------------- helpers

def _group_kw() -> dict:
    if os.name == "nt":  # pragma: no cover - Windows only
        return {"creationflags": getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)}
    return {"start_new_session": True}


def kill_group(p: "subprocess.Popen") -> None:
    """End a helper started by run_helper and every process it started."""
    try:
        if os.name == "nt":  # pragma: no cover - Windows only
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, timeout=10)
        else:
            os.killpg(p.pid, signal.SIGKILL)
    except Exception:
        pass
    try:
        p.kill()
    except Exception:
        pass


def run_helper(cmd: List[str], timeout: float, **kw) -> "subprocess.CompletedProcess":
    """subprocess.run(cmd, capture_output=True, timeout=...) for a helper program that starts
    processes of its own (LibreOffice's soffice starts soffice.bin; a browser starts several). It
    runs in a process group of its own; at the time limit the whole group is ended, not only the
    first process, and what it leaves behind when it exits is ended too. Raises
    subprocess.TimeoutExpired like subprocess.run."""
    kw.setdefault("stdin", subprocess.DEVNULL)
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **_group_kw(), **kw) as p:
        try:
            out, err = p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            kill_group(p)
            try:
                p.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                pass
            raise
        except BaseException:
            kill_group(p)
            raise
        if os.name != "nt":
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except OSError:
                pass
        return subprocess.CompletedProcess(cmd, p.returncode, out, err)
