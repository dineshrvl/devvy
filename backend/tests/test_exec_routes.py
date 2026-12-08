"""Run Python / Run shell workflow steps (studio/exec_routes.py): input and output contract, exit codes,
time limits, the interpreter choice (including the engine's bundled Python) and who may call them."""
import json
import os
import sys
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from engine_guard import EngineGuard
from public_guard import PublicGuard
from studio import exec_routes
from studio.exec_routes import PythonRun, ShellRun, clamp_timeout, find_python, run_python_sync

HERE = Path(__file__).resolve().parent.parent


def make_app():
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(exec_routes.router)
    app.include_router(api)
    return app


@pytest.fixture
def client():
    return TestClient(make_app())


def py(client, code, **kw):
    r = client.post("/api/studio/exec/python", json={"code": code, "python": sys.executable, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def test_python_reads_input_and_sets_output(client):
    r = py(client, 'output = {"n": input["a"] + 1, "city": inputs["city"], "token": vars["TOKEN"]}\nprint("hello")',
           input={"a": 41}, inputs={"input": {"a": 41}, "city": "Paris"}, vars={"TOKEN": "t"})
    assert r["exitCode"] == 0 and r["outputSet"] is True
    assert r["output"] == {"n": 42, "city": "Paris", "token": "t"}
    assert r["stdout"] == "hello\n" and r["timedOut"] is False
    assert r["durationMs"] >= 0 and r["interpreter"] == sys.executable


def test_python_without_output_leaves_stdout(client):
    r = py(client, 'print("[1, 2]")')
    assert r["outputSet"] is False and r["output"] is None and r["stdout"].strip() == "[1, 2]"


def test_python_output_is_made_plain(client):
    r = py(client, 'import datetime\noutput = {"s": {3}, "t": (1, 2), "nan": float("nan"), "d": datetime.date(2026, 1, 2), "b": b"hi"}')
    assert r["output"] == {"s": [3], "t": [1, 2], "nan": None, "d": "2026-01-02", "b": "hi"}


def test_python_exit_code_and_traceback(client):
    assert py(client, "import sys\nsys.exit(3)")["exitCode"] == 3
    r = py(client, "x = 1\nprint('before')\n1 / 0")
    assert r["exitCode"] == 1 and "ZeroDivisionError" in r["stderr"] and "_devvy_run" not in r["stderr"]
    assert 'File "main.py", line 3' in r["stderr"] and r["stdout"] == "before\n"


def test_python_time_limit(client):
    r = py(client, "import time\ntime.sleep(20)", timeout=0.5)
    assert r["timedOut"] is True and r["exitCode"] is None and r["durationMs"] < 10_000


def test_timeout_bounds():
    assert clamp_timeout(None) == 30 and clamp_timeout(0) == 30 and clamp_timeout(-1) == 30
    assert clamp_timeout(5) == 5 and clamp_timeout(99999) == 600 and clamp_timeout("x") == 30


def test_engine_key_is_not_passed_to_code(client, monkeypatch):
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "s3cret")
    assert py(client, 'import os\noutput = os.environ.get("DEVVY_ENGINE_KEY")')["output"] is None


def test_working_folder(client, tmp_path):
    r = py(client, 'import os\nopen("out.txt", "w").write("x")\noutput = os.getcwd()', cwd=str(tmp_path))
    assert (tmp_path / "out.txt").read_text() == "x"
    assert client.post("/api/studio/exec/python", json={"code": "", "cwd": str(tmp_path / "nope")}).status_code == 400


# ---- which Python

def test_python_on_path_is_preferred(monkeypatch):
    monkeypatch.setattr(exec_routes.shutil, "which", lambda n: "/usr/local/bin/python3" if n == "python3" else None)
    monkeypatch.setattr(exec_routes, "WINDOWS", False)
    monkeypatch.setattr(exec_routes, "_macos_stub", lambda p: False)
    assert find_python("") == (["/usr/local/bin/python3"], "/usr/local/bin/python3")


def test_frozen_engine_falls_back_to_its_own_python(monkeypatch):
    monkeypatch.setattr(exec_routes.shutil, "which", lambda n: None)
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    cmd, label = find_python("")
    assert cmd == [sys.executable, "--run-python"] and label == "bundled"
    monkeypatch.setattr(sys, "frozen", False)
    assert find_python("") == ([sys.executable], sys.executable)


def test_mac_without_developer_tools_skips_the_stub(monkeypatch):
    monkeypatch.setattr(exec_routes.shutil, "which", lambda n: "/usr/bin/python3" if n == "python3" else None)
    monkeypatch.setattr(exec_routes, "WINDOWS", False)
    monkeypatch.setattr(exec_routes.sys, "platform", "darwin")
    monkeypatch.setattr(exec_routes.subprocess, "run", lambda *a, **k: type("R", (), {"returncode": 2})())
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    assert find_python("")[1] == "bundled"


def test_named_interpreter_or_virtual_environment(tmp_path):
    venv = tmp_path / "venv" / "bin"
    venv.mkdir(parents=True)
    exe = venv / "python3"
    exe.write_text("")
    assert find_python(str(tmp_path / "venv")) == ([str(exe)], str(exe))
    assert find_python(str(exe))[0] == [str(exe)]
    with pytest.raises(Exception) as e:
        find_python(str(tmp_path / "missing"))
    assert "not found" in str(e.value.detail)
    with pytest.raises(Exception):
        find_python(str(tmp_path))  # a folder without a Python


def test_bundled_python_mode_runs_the_step(monkeypatch):
    """The frozen engine runs `devvy-engine --run-python`: the same wrapper, through engine.py."""
    monkeypatch.setattr(exec_routes, "find_python", lambda choice: ([sys.executable, str(HERE / "engine.py"), "--run-python"], "bundled"))
    r = run_python_sync(PythonRun(code="import json\noutput = json.dumps(sorted(input))", input=[3, 1, 2]))
    assert r["exitCode"] == 0, r["stderr"]
    assert r["output"] == "[1, 2, 3]" and r["interpreter"] == "bundled"


def test_engine_run_python_mode(tmp_path, capsys):
    import engine
    f = tmp_path / "s.py"
    f.write_text("import sys\nprint('args', sys.argv[1:])\n")
    assert engine.main(["--run-python", str(f), "a", "b"]) == 0
    assert "args ['a', 'b']" in capsys.readouterr().out
    assert engine.main(["--run-python"]) == 2


# ---- shell

posix_only = pytest.mark.skipif(os.name == "nt", reason="bash script")


@posix_only
def test_shell_input_contract(client):
    script = 'read -r line; echo "stdin=$line"; echo "env=$DEVVY_INPUT"; echo "city=$city"; cat "$DEVVY_INPUT_FILE"; echo; echo "$DEVVY_INPUTS"'
    r = client.post("/api/studio/exec/shell", json={"script": script, "input": {"a": 1}, "inputs": {"input": {"a": 1}, "city": "Oslo"}, "shell": "bash"}).json()
    assert r["exitCode"] == 0, r["stderr"]
    lines = r["stdout"].splitlines()
    assert lines[0] == 'stdin={"a": 1}' and lines[1] == 'env={"a": 1}' and lines[2] == "city=Oslo"
    assert json.loads(lines[3]) == {"a": 1} and json.loads(lines[4])["city"] == "Oslo"
    assert r["interpreter"] == "bash" and r["outputSet"] is False


@posix_only
def test_shell_text_input_on_stdin_and_exit_code(client):
    r = client.post("/api/studio/exec/shell", json={"script": "tr a-z A-Z; echo oops >&2; exit 4", "input": "hello"}).json()
    assert r["stdout"] == "HELLO" and r["stderr"] == "oops\n" and r["exitCode"] == 4


@posix_only
def test_shell_time_limit_kills_children(client):
    r = client.post("/api/studio/exec/shell", json={"script": "sleep 30 & sleep 30; echo never", "timeout": 0.5}).json()
    assert r["timedOut"] is True and "never" not in r["stdout"] and r["durationMs"] < 10_000


def test_unknown_shell(client):
    r = client.post("/api/studio/exec/shell", json={"script": "echo", "shell": "fish"})
    assert r.status_code == 400 and "Unknown shell" in r.json()["detail"]


def test_info(client):
    j = client.get("/api/studio/exec/info").json()
    assert j["maxTimeout"] == 600 and "python" in j


# ---- who may call

def test_refused_in_public_mode(client, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert client.post("/api/studio/exec/python", json={"code": "output = 1"}).status_code == 404
    assert client.post("/api/studio/exec/shell", json={"script": "echo"}).status_code == 404


def test_public_server_never_serves_exec_even_if_allowed():
    app = make_app()
    app.add_middleware(PublicGuard, allow=["exec", "ssh", "http", "pdf"], max_upload_mb=1, uploads_per_hour=0, trust_proxy=False)
    c = TestClient(app)
    for path in ["/api/studio/exec/python", "/api/studio/exec/shell", "/api/studio/ssh/exec", "/api/studio/ssh/upload", "/api/studio/ssh/download"]:
        assert c.post(path, json={"code": "output = 1"}).status_code == 404, path
    assert c.get("/api/studio/exec/info").status_code == 404


def test_engine_needs_its_key():
    c = TestClient(EngineGuard(make_app(), key="k3y"), base_url="http://127.0.0.1:5000")
    assert c.post("/api/studio/exec/python", json={"code": "output = 1"}).status_code == 401
    r = c.post("/api/studio/exec/python", json={"code": "output = 1", "python": sys.executable}, headers={"X-Devvy-Key": "k3y"})
    assert r.status_code == 200 and r.json()["output"] == 1


def test_frozen_engine_gives_children_their_own_library_path(monkeypatch):
    from studio.exec_routes import child_env
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setenv("LD_LIBRARY_PATH", "/bundle")
    monkeypatch.setenv("LD_LIBRARY_PATH_ORIG", "/usr/lib/mine")
    monkeypatch.setenv("DYLD_LIBRARY_PATH", "/bundle")
    monkeypatch.delenv("DYLD_LIBRARY_PATH_ORIG", raising=False)
    env = child_env({"CITY": "Oslo", "BAD=NAME": "x"})
    assert env["LD_LIBRARY_PATH"] == "/usr/lib/mine" and "DYLD_LIBRARY_PATH" not in env
    assert env["CITY"] == "Oslo" and "BAD=NAME" not in env


def test_children_never_get_the_engine_credentials(monkeypatch):
    from studio.exec_routes import child_env
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "k")
    monkeypatch.setenv("DEVVY_RUNNER_TOKEN", "t")
    monkeypatch.setenv("DEVVY_LICENSE_PRIVATE_KEY", "p")
    monkeypatch.setenv("DEVVY_STATS_TOKEN", "s")
    monkeypatch.setenv("DEVVY_SECRET_API", "users-own-secret")
    monkeypatch.setenv("DEVVY_DATA_DIR", "/data")
    env = child_env()
    for name in ("DEVVY_ENGINE_KEY", "DEVVY_RUNNER_TOKEN", "DEVVY_LICENSE_PRIVATE_KEY", "DEVVY_STATS_TOKEN"):
        assert name not in env
    assert env["DEVVY_SECRET_API"] == "users-own-secret" and env["DEVVY_DATA_DIR"] == "/data"


def test_scheduled_commands_never_get_the_engine_credentials(monkeypatch):
    import asyncio
    from scheduling import execute
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "k")
    monkeypatch.setenv("DEVVY_RUNNER_TOKEN", "t")
    seen = {}

    async def fake(argv, shell, env, cwd, timeout):
        seen.update(env)
        return 0, "", "", False
    monkeypatch.setattr(execute, "_run_process", fake)
    asyncio.run(execute.run_command({"command": "env"}))
    assert "DEVVY_ENGINE_KEY" not in seen and "DEVVY_RUNNER_TOKEN" not in seen


# ---- Code Executor: /api/studio/exec/code (Windows, macOS and Linux, no shell script in between)

def test_code_probe_finds_python_and_ignores_odd_names(client):
    r = client.post("/api/studio/exec/code/probe", json={"names": ["python3", "python", "no-such-cmd-xyz", "rm -rf /"]})
    assert r.status_code == 200
    found = r.json()["found"]
    assert "python3" in found or "python" in found
    assert "no-such-cmd-xyz" not in found and "rm -rf /" not in found


def test_code_runs_python_with_stdin_args_and_env(client):
    code = "import os, sys\nprint(input(), sys.argv[1:], os.environ['GREETING'])\n"
    r = client.post("/api/studio/exec/code", json={"file": "main.py", "code": code, "steps": ["python3 -u {file}"],
                                                    "stdin": "Ada\n", "args": ["a b", "c"], "env": {"GREETING": "hi"}})
    j = r.json()
    assert r.status_code == 200, j
    assert j["stdout"].strip() == "Ada ['a b', 'c'] hi" and j["exitCode"] == 0 and not j["timedOut"]


def test_code_exit_code_stderr_and_time_limit(client):
    j = client.post("/api/studio/exec/code", json={"file": "main.py", "code": "import sys\nsys.stderr.write('bad')\nsys.exit(3)",
                                                    "steps": ["python3 {file}"]}).json()
    assert j["exitCode"] == 3 and "bad" in j["stderr"]
    j = client.post("/api/studio/exec/code", json={"file": "main.py", "code": "while True: pass", "steps": ["python3 {file}"], "timeout": 1}).json()
    assert j["timedOut"] and j["exitCode"] is None and "time limit" in j["stderr"]


def test_code_missing_command_says_so(client):
    r = client.post("/api/studio/exec/code", json={"file": "x.txt", "code": "", "steps": ["no-such-cmd-xyz {file}"]})
    assert r.status_code == 400 and "was not found on this computer" in r.json()["detail"]


def test_code_on_windows_uses_git_bash_not_wsl(monkeypatch, tmp_path):
    git = tmp_path / "Git" / "bin"
    git.mkdir(parents=True)
    (git / "bash.exe").write_text("")
    monkeypatch.setattr(exec_routes, "WINDOWS", True)
    monkeypatch.setenv("ProgramW6432", str(tmp_path))
    assert exec_routes.find_command("bash") == [str(git / "bash.exe")]
    (git / "bash.exe").unlink()
    monkeypatch.setattr(exec_routes.shutil, "which", lambda n: r"C:\Windows\System32\bash.exe" if n == "bash" else None)
    for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        monkeypatch.delenv(k, raising=False)
    assert exec_routes.find_command("bash") is None
