"""Code steps for workflows: run Python or a shell script on this computer.

POST /api/studio/exec/python   {code, input, inputs, vars, timeout, python, cwd}
POST /api/studio/exec/shell    {script, input, inputs, timeout, shell, cwd}
GET  /api/studio/exec/info     which Python and shells this computer has

Both answer {output, outputSet, stdout, stderr, exitCode, durationMs, timedOut, truncated, interpreter}.

Python: the code runs in a fresh process with `input` (the step's main input), `inputs` (every
input by name) and `vars` (the workflow's variables) already set. It returns a value by setting
`output = ...`; otherwise the workflow uses what it printed. The interpreter is, in order: the one
the step names (a path, a command or a virtual environment folder), `python3` / `python` on PATH
(so the user's own packages work), and when neither exists the engine's own bundled Python
(`devvy-engine --run-python`, see engine.py: the standard library plus the engine's packages).

Shell: bash (or sh) on macOS and Linux, PowerShell on Windows, or the shell the step names. The
input is in DEVVY_INPUT (JSON) and on stdin (as text when it is text, JSON otherwise); every input
is in DEVVY_INPUTS (JSON) and named inputs are also plain environment variables.

These routes run code, so they exist only on the local engine: the public server's allowlist
(public_guard.py) never serves them, they refuse to run when DEVVY_PUBLIC=1 all the same, and the
engine guard requires the per-launch key like every other engine route.
"""
from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

router = APIRouter(prefix="/exec", tags=["studio-exec"])

DEFAULT_TIMEOUT = 30.0
MAX_TIMEOUT = 600.0
MAX_STREAM = 5 * 1024 * 1024  # bytes of stdout or stderr kept
WINDOWS = os.name == "nt"


def refuse_public() -> None:
    """Never run code on the public server, even if its allowlist were misconfigured."""
    if os.environ.get("DEVVY_PUBLIC") == "1":
        raise HTTPException(404, "Not found")


def clamp_timeout(t: Optional[float]) -> float:
    try:
        v = float(t) if t is not None else DEFAULT_TIMEOUT
    except (TypeError, ValueError):
        v = DEFAULT_TIMEOUT
    if v <= 0:
        v = DEFAULT_TIMEOUT
    return min(v, MAX_TIMEOUT)


def child_env(extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    """The engine's environment without its key, plus UTF-8 output and the given variables."""
    env = {k: v for k, v in os.environ.items() if k != "DEVVY_ENGINE_KEY"}
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    env.pop("PYTHONHOME", None)  # set inside a frozen app; would break the user's own Python
    if getattr(sys, "frozen", False):
        # PyInstaller points the library path at its own bundle and keeps the original in *_ORIG.
        # Programs the user runs must get their own libraries back.
        for var in ("LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"):
            orig = env.pop(var + "_ORIG", None)
            if orig is not None:
                env[var] = orig
            else:
                env.pop(var, None)
    for k, v in (extra or {}).items():
        if k and "=" not in k and "\0" not in k:
            env[k] = v
    return env


# ---------------------------------------------------------------- processes

def _drain(pipe, buf: bytearray, flags: dict, key: str) -> None:
    try:
        while True:
            chunk = pipe.read(65536)
            if not chunk:
                break
            room = MAX_STREAM - len(buf)
            if room > 0:
                buf += chunk[:room]
            if len(chunk) > room:
                flags[key] = True
    except (OSError, ValueError):
        pass


def _feed(pipe, data: bytes) -> None:
    try:
        if data:
            pipe.write(data)
    except (OSError, ValueError):
        pass
    finally:
        try:
            pipe.close()
        except OSError:
            pass


def _kill_tree(p: subprocess.Popen) -> None:
    try:
        if WINDOWS:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, timeout=10)
        else:
            os.killpg(p.pid, signal.SIGKILL)
    except Exception:
        pass
    try:
        p.kill()
    except Exception:
        pass


def run_process(cmd: List[str], *, cwd: str, env: Dict[str, str], stdin: bytes, timeout: float) -> Dict[str, Any]:
    """Run cmd, feeding stdin, keeping at most MAX_STREAM bytes of each output, killing it (and what it
    started) after timeout seconds."""
    kw: Dict[str, Any] = {}
    if WINDOWS:
        kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        kw["start_new_session"] = True
    t0 = time.monotonic()
    try:
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=cwd, env=env, **kw)
    except FileNotFoundError:
        raise HTTPException(400, f"Could not start {cmd[0]}: it was not found.")
    except OSError as e:
        raise HTTPException(400, f"Could not start {cmd[0]}: {e}")
    out, err, flags = bytearray(), bytearray(), {}
    threads = [threading.Thread(target=_drain, args=(p.stdout, out, flags, "stdout"), daemon=True),
               threading.Thread(target=_drain, args=(p.stderr, err, flags, "stderr"), daemon=True),
               threading.Thread(target=_feed, args=(p.stdin, stdin), daemon=True)]
    for t in threads:
        t.start()
    timed_out = False
    try:
        p.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill_tree(p)
        try:
            p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
    for t in threads:
        t.join(timeout=5)
    return {
        "stdout": out.decode("utf-8", "replace"),
        "stderr": err.decode("utf-8", "replace"),
        "exitCode": None if timed_out else p.returncode,
        "timedOut": timed_out,
        "truncated": bool(flags),
        "durationMs": int((time.monotonic() - t0) * 1000),
    }


def work_dir(cwd: str, tmp: str) -> str:
    if not cwd:
        return tmp
    d = Path(os.path.expanduser(cwd))
    if not d.is_dir():
        raise HTTPException(400, f"The working folder {cwd} does not exist.")
    return str(d)


# ---------------------------------------------------------------- Python

# The wrapper the interpreter runs: sets input, inputs and vars, runs main.py, writes `output`.
RUNNER = r'''
import json, math, os, sys, traceback
_dir = sys.argv[1]
with open(os.path.join(_dir, "input.json"), encoding="utf-8") as _f:
    _data = json.load(_f)
_main = os.path.join(_dir, "main.py")
_g = {"__name__": "__main__", "__file__": _main, "__builtins__": __builtins__,
      "input": _data.get("input"), "inputs": _data.get("inputs") or {}, "vars": _data.get("vars") or {}}
_status = 0
try:
    with open(_main, encoding="utf-8") as _f:
        _src = _f.read()
    exec(compile(_src, "main.py", "exec"), _g)
except SystemExit as _e:
    if isinstance(_e.code, int):
        _status = _e.code
    elif _e.code is not None:
        print(_e.code, file=sys.stderr)
        _status = 1
except BaseException:
    _tb = traceback.format_exc().splitlines()
    # Leave out this wrapper's own frame so the trace starts in the user's code.
    print("\n".join(l for l in _tb if "_devvy_run.py" not in l), file=sys.stderr)
    _status = 1

def _plain(v, depth=0):
    if depth > 64:
        return str(v)
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, dict):
        return {str(k): _plain(x, depth + 1) for k, x in v.items()}
    if isinstance(v, (list, tuple, set, frozenset)):
        return [_plain(x, depth + 1) for x in v]
    if isinstance(v, (bytes, bytearray)):
        try:
            return bytes(v).decode("utf-8")
        except UnicodeDecodeError:
            import base64
            return base64.b64encode(bytes(v)).decode("ascii")
    if hasattr(v, "to_dict") and callable(v.to_dict):  # pandas DataFrame / Series
        try:
            return _plain(v.to_dict(orient="records"), depth + 1)
        except TypeError:
            return _plain(v.to_dict(), depth + 1)
    if hasattr(v, "tolist") and callable(v.tolist):  # numpy
        return _plain(v.tolist(), depth + 1)
    if hasattr(v, "isoformat") and callable(v.isoformat):  # date, datetime
        return v.isoformat()
    return str(v)

try:
    with open(os.path.join(_dir, "result.json"), "w", encoding="utf-8") as _f:
        json.dump({"set": "output" in _g, "output": _plain(_g.get("output"))}, _f)
except BaseException:
    traceback.print_exc()
    _status = _status or 1
sys.stdout.flush()
sys.stderr.flush()
sys.exit(_status)
'''


def _macos_stub(path: str) -> bool:
    """/usr/bin/python3 on a Mac without the developer tools only opens an install dialog."""
    if sys.platform != "darwin" or path != "/usr/bin/python3":
        return False
    try:
        return subprocess.run(["xcode-select", "-p"], capture_output=True, timeout=3).returncode != 0
    except Exception:
        return True


def _windows_stub(path: str) -> bool:
    """The Microsoft Store's python.exe placeholder opens the Store instead of running."""
    if not WINDOWS or "windowsapps" not in path.lower():
        return False
    try:
        return os.path.getsize(path) == 0
    except OSError:
        return True


def frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def find_python(choice: str = "") -> Tuple[List[str], str]:
    """The command that runs a Python file, and a label for it."""
    choice = (choice or "").strip()
    if choice:
        p = Path(os.path.expanduser(choice))
        if p.is_dir():
            for c in (p / "bin" / "python3", p / "bin" / "python", p / "Scripts" / "python.exe", p / "python.exe"):
                if c.is_file():
                    return [str(c)], str(c)
            raise HTTPException(400, f"There is no Python in the folder {choice}. Give a virtual environment folder or the path of a Python program.")
        if p.is_file():
            return [str(p)], str(p)
        found = shutil.which(choice)
        if found:
            return [found], found
        raise HTTPException(400, f"Python was not found at {choice}.")
    for name in (("python", "python3", "py") if WINDOWS else ("python3", "python")):
        found = shutil.which(name)
        if found and not _windows_stub(found) and not _macos_stub(found):
            return ([found, "-3"] if name == "py" else [found]), found
    if frozen():
        return [sys.executable, "--run-python"], "bundled"
    return [sys.executable], sys.executable


class PythonRun(BaseModel):
    code: str = ""
    input: Any = None
    inputs: Dict[str, Any] = Field(default_factory=dict)
    vars: Dict[str, str] = Field(default_factory=dict)
    timeout: Optional[float] = DEFAULT_TIMEOUT
    python: str = ""
    cwd: str = ""


def run_python_sync(req: PythonRun) -> Dict[str, Any]:
    cmd, label = find_python(req.python)
    timeout = clamp_timeout(req.timeout)
    with tempfile.TemporaryDirectory(prefix="devvy-py-") as tmp:
        d = Path(tmp)
        (d / "main.py").write_text(req.code or "", encoding="utf-8")
        (d / "input.json").write_text(json.dumps({"input": req.input, "inputs": req.inputs, "vars": req.vars}), encoding="utf-8")
        runner = d / "_devvy_run.py"
        runner.write_text(RUNNER, encoding="utf-8")
        r = run_process(cmd + [str(runner), str(d)], cwd=work_dir(req.cwd, tmp), env=child_env(), stdin=b"", timeout=timeout)
        result: Dict[str, Any] = {"set": False, "output": None}
        try:
            result = json.loads((d / "result.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
    return {**r, "output": result.get("output"), "outputSet": bool(result.get("set")), "interpreter": label}


@router.post("/python")
async def exec_python(req: PythonRun):
    refuse_public()
    return await run_in_threadpool(run_python_sync, req)


# ---------------------------------------------------------------- shell

SHELLS = ("auto", "bash", "sh", "zsh", "powershell", "pwsh", "cmd")


def shell_command(choice: str, script: Path) -> Tuple[List[str], str, str]:
    """(command, label, script file suffix) for the chosen shell. The script path is filled in by the caller."""
    choice = (choice or "auto").strip().lower()
    if choice not in SHELLS:
        raise HTTPException(400, f"Unknown shell {choice}. Use one of: {', '.join(SHELLS)}.")
    if choice == "auto":
        if WINDOWS:
            choice = "pwsh" if shutil.which("pwsh") else "powershell"
        else:
            choice = "bash" if shutil.which("bash") else "sh"
    if choice in ("powershell", "pwsh"):
        exe = shutil.which(choice) or shutil.which("pwsh") or shutil.which("powershell")
        if not exe:
            raise HTTPException(400, "PowerShell was not found on this computer.")
        return [exe, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(script.with_suffix(".ps1"))], choice, ".ps1"
    if choice == "cmd":
        if not WINDOWS:
            raise HTTPException(400, "cmd is only available on Windows.")
        return [os.environ.get("COMSPEC", "cmd.exe"), "/d", "/c", str(script.with_suffix(".cmd"))], "cmd", ".cmd"
    exe = shutil.which(choice)
    if not exe:
        raise HTTPException(400, f"{choice} was not found on this computer.")
    return [exe, str(script.with_suffix(".sh"))], choice, ".sh"


class ShellRun(BaseModel):
    script: str = ""
    input: Any = None
    inputs: Dict[str, Any] = Field(default_factory=dict)
    timeout: Optional[float] = DEFAULT_TIMEOUT
    shell: str = "auto"
    cwd: str = ""


def _as_text(v: Any) -> str:
    return v if isinstance(v, str) else json.dumps(v)


def run_shell_sync(req: ShellRun) -> Dict[str, Any]:
    timeout = clamp_timeout(req.timeout)
    with tempfile.TemporaryDirectory(prefix="devvy-sh-") as tmp:
        d = Path(tmp)
        cmd, label, suffix = shell_command(req.shell, d / "script")
        body = (req.script or "").replace("\r\n", "\n")
        if suffix in (".ps1", ".cmd"):
            body = body.replace("\n", "\r\n")
        # PowerShell 5 reads a script without a byte order mark in the local code page.
        (d / f"script{suffix}").write_text(body, encoding="utf-8-sig" if suffix == ".ps1" else "utf-8", newline="")
        input_json = json.dumps(req.input)
        (d / "input.json").write_text(input_json, encoding="utf-8")
        extra = {"DEVVY_INPUT_FILE": str(d / "input.json"), "DEVVY_INPUTS": json.dumps(req.inputs)}
        if len(input_json) < 30_000:  # Windows limits one variable to 32767 characters
            extra["DEVVY_INPUT"] = input_json
        for k, v in req.inputs.items():
            if k not in ("input", "second") and k.replace("_", "").isalnum() and not k[0].isdigit():
                extra[k] = _as_text(v)
        stdin = b"" if req.input is None else _as_text(req.input).encode("utf-8")
        r = run_process(cmd, cwd=work_dir(req.cwd, tmp), env=child_env(extra), stdin=stdin, timeout=timeout)
    return {**r, "output": None, "outputSet": False, "interpreter": label}


@router.post("/shell")
async def exec_shell(req: ShellRun):
    refuse_public()
    return await run_in_threadpool(run_shell_sync, req)


@router.get("/info")
async def exec_info():
    refuse_public()
    try:
        _, python = find_python("")
    except HTTPException:
        python = ""
    shells = [s for s in ("bash", "sh", "zsh", "pwsh", "powershell") if shutil.which(s)]
    return {"python": python, "bundledPython": frozen(), "shells": shells, "platform": sys.platform,
            "defaultTimeout": DEFAULT_TIMEOUT, "maxTimeout": MAX_TIMEOUT}
