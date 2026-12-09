"""Nothing the engine starts outlives the work it was started for (issue #24, measured in a long session).

- A code step or shell script that starts something in the background with the step's output open
  (`cmd &`): the run answers at once and that process is ended. Before, /api/execute-script waited
  for it until its 5-minute limit (holding a worker thread) and code runs waited 5 s, and the
  process kept running after the step.
- A helper that starts processes of its own (LibreOffice's soffice starts soffice.bin) is ended as a
  group at its time limit.
- The engine's temp folder is removed on exit; one left by a killed engine is removed at the next start.
- Background removal models are unloaded after they have not been used for a while.
"""
import asyncio
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx
import pytest

import engine_runtime as rt

POSIX = os.name != "nt"
needs_posix = pytest.mark.skipif(not POSIX, reason="process groups (macOS, Linux)")


def _alive(pid: int) -> bool:
    return rt._alive(pid)


def _wait_gone(pid: int, s: float = 5.0) -> bool:
    end = time.monotonic() + s
    while time.monotonic() < end:
        if not _alive(pid):
            return True
        time.sleep(0.05)
    return False


@needs_posix
def test_a_code_run_does_not_wait_for_or_keep_what_it_left_in_the_background(tmp_path):
    from studio.exec_routes import run_process
    pidfile = tmp_path / "bg.pid"
    t0 = time.monotonic()
    r = run_process(["bash", "-c", f"sleep 600 & echo $! > {pidfile}; echo done"], cwd=str(tmp_path),
                    env=dict(os.environ), stdin=b"", timeout=30)
    took = time.monotonic() - t0
    assert r["stdout"].strip() == "done" and r["exitCode"] == 0
    assert took < 3, took
    assert _wait_gone(int(pidfile.read_text()))


@needs_posix
def test_a_background_process_that_writes_to_its_own_file_is_left_running(tmp_path):
    from studio.exec_routes import run_process
    pidfile = tmp_path / "bg.pid"
    r = run_process(["bash", "-c", f"nohup sleep 600 > {tmp_path}/log 2>&1 < /dev/null & echo $! > {pidfile}"],
                    cwd=str(tmp_path), env=dict(os.environ), stdin=b"", timeout=30)
    pid = int(pidfile.read_text())
    try:
        assert r["exitCode"] == 0
        assert _alive(pid)
    finally:
        os.kill(pid, signal.SIGKILL)


@needs_posix
def test_execute_script_answers_while_its_background_child_runs_and_ends_it(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DEVVY_ENGINE_KEY", raising=False)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    import server
    pidfile = tmp_path / "bg.pid"

    async def go():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app), base_url="http://t", timeout=20) as c:
            return await c.post("/api/execute-script", json={"script": f"echo hi; sleep 600 & echo $! > {pidfile}; echo started"})

    t0 = time.monotonic()
    r = asyncio.run(go())
    assert r.status_code == 200, r.text
    assert time.monotonic() - t0 < 5
    assert r.json()["output"].split() == ["hi", "started"] and r.json()["exitCode"] == 0
    assert _wait_gone(int(pidfile.read_text()))


@needs_posix
def test_a_helper_and_what_it_started_end_at_the_time_limit(tmp_path):
    pidfile = tmp_path / "child.pid"
    # Like soffice: a wrapper that starts the real program and waits for it.
    cmd = ["bash", "-c", f"sleep 600 & echo $! > {pidfile}; wait"]
    with pytest.raises(subprocess.TimeoutExpired):
        rt.run_helper(cmd, timeout=1)
    assert _wait_gone(int(pidfile.read_text()))


@needs_posix
def test_what_a_helper_leaves_behind_when_it_exits_is_ended(tmp_path):
    pidfile = tmp_path / "child.pid"
    done = rt.run_helper(["bash", "-c", f"sleep 600 > /dev/null 2>&1 & echo $! > {pidfile}; echo ok"], timeout=30)
    assert done.returncode == 0 and done.stdout.strip() == b"ok"
    assert _wait_gone(int(pidfile.read_text()))


def test_temp_folder_is_the_engines_own_and_goes_with_it(tmp_path, monkeypatch):
    monkeypatch.setattr(tempfile, "tempdir", None)
    dead = tmp_path / f"{rt.TEMP_PREFIX}{2 ** 22 + 12345}"  # an engine killed outright
    (dead / "devvy-media-x").mkdir(parents=True)
    (dead / "devvy-media-x" / "big.mp4").write_bytes(b"x" * 1000)
    other = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])  # another engine still running
    live = tmp_path / f"{rt.TEMP_PREFIX}{other.pid}"
    live.mkdir()
    old = tmp_path / "devvy-media-old"  # an older engine's folder, two days old
    old.mkdir()
    os.utime(old, (time.time() - 2 * 86400, time.time() - 2 * 86400))
    recent = tmp_path / "devvy-media-recent"
    recent.mkdir()
    mine = tmp_path / "other-program-file"
    mine.write_text("not ours")

    root = rt.setup_temp(tmp_path)
    try:
        assert root == tmp_path / f"{rt.TEMP_PREFIX}{os.getpid()}"
        assert tempfile.gettempdir() == str(root)
        with tempfile.NamedTemporaryFile(delete=False) as f:
            assert Path(f.name).parent == root
        assert not dead.exists() and not old.exists()
        assert live.exists() and recent.exists() and mine.exists()
        assert rt.dir_usage(root)["files"] == 1
    finally:
        other.kill()
        rt.cleanup_temp()
    assert not root.exists()
    assert tempfile.tempdir is None


def test_background_removal_models_are_unloaded_when_idle():
    from studio import image_routes as im
    im._sessions.clear()
    im._sessions["silueta"] = object()
    im._used["silueta"] = time.monotonic() - 3600
    im._sessions["u2net"] = object()
    im._used["u2net"] = time.monotonic()
    try:
        assert im.unload_models(600) == 1
        assert list(im._sessions) == ["u2net"]
        assert im.unload_models() == 1 and not im._sessions
    finally:
        im._sessions.clear()
        im._used.clear()


@needs_posix
def test_helpers_still_running_end_with_the_engine():
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
    try:
        assert any(x["pid"] == p.pid for x in rt.descendants(os.getpid()))
        assert rt.kill_descendants(grace=1) >= 1
        assert p.wait(timeout=5) is not None
    finally:
        if p.poll() is None:
            p.kill()


@needs_posix
def test_an_engine_told_to_stop_does_not_wait_for_ever_on_an_open_stream(tmp_path):
    """The engine exits within its grace time even while a long answer (a WebSocket relay's events)
    is open, and takes its temp folder with it."""
    here = Path(__file__).resolve().parent.parent
    env = dict(os.environ, DEVVY_DATA_DIR=str(tmp_path), DEVVY_ENGINE_KEY="k" * 32, DEVVY_PAIR="0", TMPDIR=str(tmp_path))
    env.pop("DEVVY_PUBLIC", None)
    eng = subprocess.Popen([sys.executable, str(here / "engine.py"), "--port", "0", "--owner", "manual"],
                           env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        import json
        line = json.loads(eng.stdout.readline())
        url = line["url"]
        temp = tmp_path / f"{rt.TEMP_PREFIX}{eng.pid}"
        assert temp.is_dir()
        h = {"X-Devvy-Key": "k" * 32}
        # A slow answer that keeps the connection open: a shell step that runs for a minute.
        import threading
        threading.Thread(target=lambda: httpx.post(url + "/api/studio/exec/shell", headers=h,
                                                   json={"script": "sleep 60", "timeout": 120}, timeout=90),
                         daemon=True).start()
        time.sleep(1.0)
        st = httpx.get(url + "/api/engine/status", headers=h, timeout=10).json()
        assert st["open"]["script_runs"] == 1 and any(p["name"] == "sleep" for p in st["processes"])
        r = httpx.post(url + "/api/engine/stop", headers=h, timeout=10)
        assert r.status_code == 200
        t0 = time.monotonic()
        code = eng.wait(timeout=30)
        assert time.monotonic() - t0 < 15
        assert code == 0
        assert not temp.exists()
        assert not any(_alive(p["pid"]) for p in st["processes"])
    finally:
        if eng.poll() is None:
            eng.kill()
