"""Running one schedule: a shell command, or a workflow through the Node runner (runner.mjs).

Workflows run in the same TypeScript engine as the app. The runner is a single bundled file
(studio: `npm run build:runner`) started with Node. Steps that need the engine (backend tools, code,
SSH, AI) call this engine back over HTTP with its key, passed in the environment.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

NODE_MIN_MAJOR = 20
NODE_MISSING = "Scheduled workflows need Node.js 20+ installed (nodejs.org)."
RUNNER_MISSING = "The workflow runner (runner.mjs) was not found. Reinstall the app, or set DEVVY_RUNNER_JS to its path."
DEFAULT_TIMEOUT_S = 30 * 60
MAX_OUTPUT = 400_000

_node_cache: Dict[str, Any] = {}


def _here() -> Path:
    """backend/ from a checkout; devvy-engine/app/ in the packaged engine (runner.mjs is next to it)."""
    return Path(__file__).resolve().parent.parent


def node_version(path: str) -> Optional[Tuple[int, str]]:
    try:
        out = subprocess.run([path, "--version"], capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return None
    m = re.match(r"v?(\d+)\.", out)
    return (int(m.group(1)), out) if m else None


def find_node(refresh: bool = False) -> Dict[str, Any]:
    """{ok, path, version, error}. DEVVY_NODE wins, then node on PATH. Cached for a minute."""
    want = os.environ.get("DEVVY_NODE") or ""
    if not refresh and _node_cache.get("want") == want and _node_cache.get("at", 0) > time.time() - 60:
        return _node_cache["info"]
    path = want or shutil.which("node") or ""
    info: Dict[str, Any] = {"ok": False, "path": path or None, "version": None, "error": NODE_MISSING}
    if path:
        v = node_version(path)
        if v:
            info["version"] = v[1]
            if v[0] >= NODE_MIN_MAJOR:
                info.update(ok=True, error=None)
            else:
                info["error"] = f"Node.js {v[1]} is too old. {NODE_MISSING}"
    _node_cache.update(at=time.time(), want=want, info=info)
    return info


def runner_candidates() -> List[Path]:
    out: List[Path] = []
    env = os.environ.get("DEVVY_RUNNER_JS")
    if env:
        out.append(Path(env))
    exe_dir = Path(sys.executable).resolve().parent
    here = _here()
    out += [exe_dir / "runner.mjs", here / "runner.mjs", here.parent / "runner.mjs"]
    try:
        from connectors.paths import data_dir
        out.append(data_dir() / "runner" / "runner.mjs")
    except Exception:
        pass
    # A source checkout: the studio's build output next to the backend.
    repo = Path(__file__).resolve().parent.parent.parent
    out.append(repo / "studio" / "dist-runner" / "runner.mjs")
    return out


def find_runner() -> Optional[Path]:
    return next((p for p in runner_candidates() if p.is_file()), None)


def _cap(text: str, limit: int = MAX_OUTPUT) -> str:
    return text if len(text) <= limit else text[: limit // 2] + "\n... (output shortened) ...\n" + text[-limit // 2:]


async def _run_process(argv: Optional[List[str]], shell: Optional[str], env: Dict[str, str], cwd: str,
                       timeout_s: float, stdin: Optional[bytes] = None) -> Tuple[Optional[int], str, str, bool]:
    """(exit code, stdout, stderr, timed out)."""
    kw: Dict[str, Any] = dict(stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                              stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL, env=env, cwd=cwd)
    if os.name == "nt":
        kw["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
    else:
        kw["start_new_session"] = True
    if shell is not None:
        proc = await asyncio.create_subprocess_shell(shell, **kw)
    else:
        proc = await asyncio.create_subprocess_exec(*argv, **kw)  # type: ignore[misc]
    try:
        out, err = await asyncio.wait_for(proc.communicate(stdin), timeout=timeout_s)
        timed_out = False
    except asyncio.TimeoutError:
        _kill(proc)
        out, err = await proc.communicate()
        timed_out = True
    except asyncio.CancelledError:
        _kill(proc)
        raise
    return proc.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), timed_out


def _kill(proc) -> None:
    try:
        if os.name != "nt":
            import signal
            os.killpg(proc.pid, signal.SIGKILL)
        else:
            proc.kill()
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def _workdir() -> str:
    try:
        return str(Path.home())
    except Exception:
        return os.getcwd()


async def run_command(schedule: Dict[str, Any], extra_env: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    timeout_s = float(schedule.get("timeoutMinutes") or 0) * 60 or DEFAULT_TIMEOUT_S
    from studio.exec_routes import without_engine_credentials
    # A shell command never needs the engine's key or the runner's token.
    env = {**without_engine_credentials(dict(os.environ)), **(extra_env or {})}
    code, out, err, timed_out = await _run_process(None, schedule.get("command", ""), env, _workdir(), timeout_s)
    log = _cap(out + (("\n" if out and err else "") + err if err else ""))
    if timed_out:
        return {"status": "failed", "error": f"Timed out after {int(timeout_s)} s.", "log": log, "summary": _last_line(log)}
    ok = code == 0
    return {"status": "done" if ok else "failed", "exitCode": code, "error": None if ok else f"Exit code {code}.",
            "log": log, "summary": _last_line(out) or _last_line(err)}


def _last_line(text: str) -> str:
    lines = [l for l in (text or "").strip().splitlines() if l.strip()]
    return lines[-1][:500] if lines else ""


def bundle_for(schedule: Dict[str, Any], inputs: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    return {
        "workflow": schedule.get("workflow"),
        "workflows": schedule.get("workflows") or [],
        "inputs": {**(schedule.get("inputs") or {}), **(inputs or {})},
        "vars": schedule.get("vars") or [],
    }


async def run_workflow(schedule: Dict[str, Any], inputs: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    node = find_node()
    if not node["ok"]:
        return {"status": "failed", "error": node["error"], "log": "", "summary": node["error"]}
    runner = find_runner()
    if not runner:
        return {"status": "failed", "error": RUNNER_MISSING, "log": "", "summary": RUNNER_MISSING}
    if not isinstance(schedule.get("workflow"), dict):
        return {"status": "failed", "error": "This schedule has no workflow to run.", "log": "", "summary": ""}
    timeout_s = float(schedule.get("timeoutMinutes") or 0) * 60 or DEFAULT_TIMEOUT_S
    # The runner calls this engine back with DEVVY_ENGINE_URL and DEVVY_ENGINE_KEY, which the engine
    # set in its own environment: passed in the environment, never in the arguments.
    env = {**os.environ}
    tmp = tempfile.mkdtemp(prefix="devvy-run-")
    try:
        bundle_path = Path(tmp) / "workflow.json"
        fd = os.open(str(bundle_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(bundle_for(schedule, inputs), f)
        argv = [node["path"], str(runner), "run", str(bundle_path), "--json", "--out", str(Path(tmp) / "files"),
                "--timeout", str(int(timeout_s))]
        code, out, err, timed_out = await _run_process(argv, None, env, _workdir(), timeout_s + 15)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    log = _cap(err)
    if timed_out:
        return {"status": "failed", "error": f"Timed out after {int(timeout_s)} s.", "log": log, "summary": ""}
    result: Dict[str, Any] = {}
    try:
        result = json.loads(out.strip().splitlines()[-1]) if out.strip() else {}
    except (ValueError, IndexError):
        log = _cap(log + "\n" + out)
    status = result.get("status") or ("done" if code == 0 else "failed")
    outputs = result.get("outputs")
    summary = json.dumps(outputs, ensure_ascii=False)[:2000] if outputs else (result.get("error") or _last_line(err))
    return {"status": "done" if status == "done" else "failed", "exitCode": code,
            "error": result.get("error") or (None if code == 0 else f"The runner stopped with exit code {code}."),
            "log": log, "summary": summary, "outputs": outputs}
