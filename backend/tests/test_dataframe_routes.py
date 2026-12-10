"""DataFrame Studio and SQL on Files on the engine (studio/dataframe_routes.py, studio/dataframe_kernel.py):
cells keep their variables, results are tables or text with row and character limits, errors come
back as tracebacks, the time limit stops and restarts the session, cancel works, exports, the add-on
check (424) and the guards: never on the public server, not for paired websites, not on a remote runner.
The kernel runs with this Python; pandas is installed in the test environment (requirements.txt)."""
import importlib.util
import threading
import time

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

import addons
from public_guard import NEVER_PUBLIC, PublicGuard
from studio import dataframe_kernel as kernel
from studio import dataframe_routes as routes

HAS_PANDAS = importlib.util.find_spec("pandas") is not None
need_pandas = pytest.mark.skipif(not HAS_PANDAS, reason="pandas is not installed")


def make_app(pair=False):
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(routes.router)
    app.include_router(api)
    if pair:
        @app.middleware("http")
        async def paired(request, call_next):
            request.scope["devvy_auth"] = "pair"
            return await call_next(request)
    return app


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    with TestClient(make_app()) as c:
        yield c
    routes.close_all()


def run(c, code, sid="sess-1", **kw):
    r = c.post("/api/studio/dataframe/run", json={"session": sid, "code": code, **kw})
    assert r.status_code == 200, r.text
    return r.json()


# ------------------------------------------------------------------------------------ the kernel itself

def test_kernel_runs_cells_and_returns_the_last_value_as_text():
    a = kernel.handle({"op": "run", "code": "x = 2\nprint('hi')\nx * 21"})
    assert a["ok"] and a["stdout"] == "hi\n" and a["result"] == {"kind": "text", "text": "42"}
    b = kernel.handle({"op": "run", "code": "x + 1"})  # variables stay
    assert b["result"]["text"] == "3"


def test_kernel_error_is_a_traceback_of_the_users_code_only():
    a = kernel.handle({"op": "run", "code": "def f():\n    return 1 / 0\nf()"})
    assert not a["ok"] and "ZeroDivisionError" in a["error"] and "<cell>" in a["error"]
    assert "dataframe_kernel" not in a["error"]


def test_kernel_caps_output_and_text():
    a = kernel.handle({"op": "run", "code": "print('x' * 5000)\n'y' * 5000", "maxChars": 1000})
    assert a["stdout"].endswith("[output cut: too long]") and len(a["stdout"]) < 1100
    assert a["result"]["text"].endswith("[cut: too long]")


@need_pandas
def test_kernel_tables_are_capped_and_json_safe():
    a = kernel.handle({"op": "run", "maxRows": 5, "code": (
        "import pandas as pd, numpy as np\n"
        "big = pd.DataFrame({'n': range(100), 'f': [np.nan] + [1.5] * 99, 't': pd.date_range('2024-01-01', periods=100)})\n"
        "big")})
    r = a["result"]
    assert a["ok"] and r["kind"] == "table" and r["total"] == 100 and r["truncated"] and len(r["rows"]) == 5
    assert r["columns"] == ["n", "f", "t"] and r["rows"][0][1] is None and r["rows"][0][2].startswith("2024-01-01")
    assert {"name": "big", "rows": 100, "cols": 3} == {k: a["frames"][0][k] for k in ("name", "rows", "cols")}
    s = kernel.handle({"op": "run", "code": "big.groupby(big.n % 2)['f'].sum()"})
    assert s["result"]["kind"] == "table" and s["result"]["columns"][0] == "n"  # the index becomes a column


# ------------------------------------------------------------------------------------ routes

@need_pandas
def test_cells_keep_variables_between_requests(client):
    a = run(client, "import pandas as pd\ndf = pd.DataFrame({'a': [3, 1, 2], 'b': ['x', 'y', 'z']})\ndf.sort_values('a')")
    assert a["ok"] and a["result"]["rows"] == [[1, "y"], [2, "z"], [3, "x"]]
    assert a["frames"][0]["name"] == "df" and a["frames"][0]["columns"][0] == {"name": "a", "dtype": "int64"}
    b = run(client, "df['a'].sum()")
    assert b["result"] == {"kind": "text", "text": "6"} and b["durationMs"] >= 0


@need_pandas
def test_uploaded_files_load_and_export(client):
    up = client.post("/api/studio/dataframe/upload", data={"session": "sess-1"},
                     files={"file": ("sales.csv", b"region,amount\nnorth,10\nsouth,5\nnorth,2\n", "text/csv")})
    assert up.status_code == 200 and up.json()["name"] == "sales.csv"
    a = run(client, "import pandas as pd\ndf = pd.read_csv('sales.csv')\ndf.groupby('region', as_index=False)['amount'].sum()")
    assert a["result"]["rows"] == [["north", 12], ["south", 5]]
    e = client.post("/api/studio/dataframe/export", json={"session": "sess-1", "name": "df", "format": "csv"})
    assert e.status_code == 200 and e.content.decode().splitlines()[0] == "region,amount"
    j = client.post("/api/studio/dataframe/export", json={"session": "sess-1", "name": "df", "format": "json"})
    assert j.status_code == 200 and j.json()[0] == {"region": "north", "amount": 10}
    bad = client.post("/api/studio/dataframe/export", json={"session": "sess-1", "name": "nope", "format": "csv"})
    assert bad.status_code == 400 and "no DataFrame called nope" in bad.json()["detail"]


def test_upload_names_cannot_leave_the_session_folder(client):
    up = client.post("/api/studio/dataframe/upload", data={"session": "sess-1"},
                     files={"file": ("../../evil.csv", b"a\n1\n", "text/csv")})
    assert up.status_code == 200 and up.json()["name"] == "evil.csv"
    assert routes._sessions["sess-1"].dir in __import__("pathlib").Path(up.json()["path"]).parents


@need_pandas
def test_the_time_limit_stops_and_restarts_the_session(client):
    run(client, "keep = 1")
    t0 = time.monotonic()
    a = run(client, "import time\ntime.sleep(30)", timeout=1)
    assert time.monotonic() - t0 < 15
    assert not a["ok"] and a["timedOut"] and a["restarted"] and "time limit" in a["error"]
    b = run(client, "'keep' in globals()")  # a fresh process
    assert b["ok"] and b["result"]["text"] == "False"


@need_pandas
def test_cancel_stops_a_running_cell(client):
    out = {}

    def slow():
        out["a"] = run(client, "import time\ntime.sleep(30)", timeout=60)

    t = threading.Thread(target=slow)
    t.start()
    for _ in range(100):
        s = routes._sessions.get("sess-1")
        if s and s.lock.locked() and s.alive():
            break
        time.sleep(0.05)
    time.sleep(0.3)
    assert client.post("/api/studio/dataframe/cancel", json={"session": "sess-1"}).json() == {"ok": True}
    t.join(15)
    assert not t.is_alive() and not out["a"]["ok"] and out["a"]["restarted"]


@need_pandas
def test_output_limits_on_the_route(client):
    a = run(client, "for i in range(100000): print(i)", maxChars=10_000)
    assert a["ok"] and a["stdout"].endswith("[output cut: too long]") and len(a["stdout"]) < 11_000
    b = run(client, "import pandas as pd\npd.DataFrame({'n': range(50000)})", maxRows=99_999)
    assert b["result"]["total"] == 50000 and len(b["result"]["rows"]) == kernel.MAX_ROWS


def test_a_missing_addon_answers_424_with_its_name(client, monkeypatch):
    monkeypatch.setattr(addons, "bundled", lambda name: False)
    monkeypatch.setattr(addons, "installed", lambda name: False)
    monkeypatch.setattr(addons, "python_ok", lambda name: True)
    r = client.post("/api/studio/dataframe/run", json={"session": "sess-1", "code": "1"})
    assert r.status_code == 424 and r.json()["detail"]["addon"] == "pandas" and "Download" in r.json()["detail"]["message"]
    r = client.post("/api/studio/dataframe/sql", json={"session": "sess-1", "query": "select 1"})
    assert r.status_code == 424 and r.json()["detail"]["addon"] == "duckdb"
    r = client.post("/api/studio/dataframe/run", json={"session": "sess-1", "code": "1", "needs": ["os"]})
    assert r.status_code == 400


def test_bad_session_ids_are_refused(client):
    assert client.post("/api/studio/dataframe/run", json={"session": "../x", "code": "1", "needs": []}).status_code == 400


# ------------------------------------------------------------------------------------ add-on entries

def test_data_science_addons_are_pinned_for_every_platform():
    every = {"linux-x86_64", "linux-aarch64", "macos-arm64", "macos-x86_64", "windows-amd64", "windows-arm64"}
    for name in ("numpy", "pandas"):
        assert set(addons.ADDONS[name]["wheels"]) == every
    # pyarrow publishes no cp313 wheel for Windows on Arm
    assert set(addons.ADDONS["pyarrow"]["wheels"]) == every - {"windows-arm64"}
    for name, version in (("numpy", "2.5.5"), ("pandas", "3.1.2"), ("pyarrow", "26.0.1")):
        spec = addons.ADDONS[name]
        assert spec["version"] == version and spec["python"] == "3.13" and spec["module"] == name
        for key, w in spec["wheels"].items():
            assert w["file"].startswith(f"{name}-{version}-cp313-cp313-") and w["file"].endswith(".whl"), key
            assert len(w["sha256"]) == 64 and int(w["sha256"], 16) >= 0, key
            assert 1_000_000 < w["size"] < 80_000_000, key
            assert w["url"].startswith("/packages/") and w["url"].endswith("/"), key
    assert addons.ADDONS["pandas"]["requires"] == ["numpy"]
    assert addons.ADDONS["pyarrow"]["requires"] == ["pandas"]
    assert addons.ADDONS["pandas"]["licence"] == "BSD-3-Clause" and addons.ADDONS["pyarrow"]["licence"] == "Apache-2.0"


def test_pyarrow_download_counts_pandas_and_numpy(monkeypatch):
    monkeypatch.setattr(addons, "installed", lambda name: False)
    monkeypatch.setattr(addons, "bundled", lambda name: False)
    monkeypatch.setattr(addons, "python_ok", lambda name: True)
    key = "linux-x86_64"
    monkeypatch.setattr(addons, "platform_key", lambda *a, **k: key)
    want = sum(addons.ADDONS[n]["wheels"][key]["size"] for n in ("numpy", "pandas", "pyarrow"))
    assert addons.requirements("pyarrow") == ["numpy", "pandas"] and addons.download_size("pyarrow") == want
    monkeypatch.setattr(addons, "platform_key", lambda *a, **k: "windows-arm64")
    assert "not available" in addons.unavailable_reason("pyarrow")


def test_the_engine_does_not_ship_pandas():
    import pathlib
    here = pathlib.Path(__file__).resolve().parents[1]
    engine = (here / "requirements-engine.txt").read_text().lower()
    assert "pandas" not in [l.split("=")[0].split(">")[0].strip() for l in engine.splitlines() if l and not l.startswith("#")]
    assert "pandas" in (here / "requirements.txt").read_text().lower()


# ------------------------------------------------------------------------------------ guards

def test_never_public(monkeypatch):
    assert "dataframe" in NEVER_PUBLIC
    g = PublicGuard(make_app(), allow=["dataframe", "pdf"], max_upload_mb=1, uploads_per_hour=0, trust_proxy=False)
    assert not g.allowed("/api/studio/dataframe/run") and g.allowed("/api/studio/pdf/merge")
    c = TestClient(g)
    assert c.post("/api/studio/dataframe/run", json={"session": "sess-1", "code": "1"}).status_code == 404
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    c = TestClient(make_app())
    assert c.post("/api/studio/dataframe/run", json={"session": "sess-1", "code": "1", "needs": []}).status_code == 404
    assert c.post("/api/studio/dataframe/sql", json={"session": "sess-1", "query": "select 1"}).status_code == 404


def test_not_on_a_remote_runner_nor_for_paired_websites(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    r = TestClient(make_app(pair=True)).post("/api/studio/dataframe/run", json={"session": "sess-1", "code": "1", "needs": []})
    assert r.status_code == 403 and "website" in r.json()["detail"]
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert TestClient(make_app()).post("/api/studio/dataframe/run", json={"session": "sess-1", "code": "1", "needs": []}).status_code == 404


@pytest.mark.skipif(importlib.util.find_spec("duckdb") is None, reason="duckdb is not installed")
def test_kernel_sql_on_files(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "s.csv").write_text("region,units\nnorth,3\nsouth,5\nnorth,2\n")
    (tmp_path / "j.jsonl").write_text('{"a":1}\n{"a":2}\n')
    a = kernel.handle({"op": "sql", "query": "select region, sum(units) n from s group by 1 order by 1", "tables": {"s": "s.csv"}})
    assert a["ok"] and a["result"]["rows"] == [["north", 5], ["south", 5]]
    d = kernel.handle({"op": "sql", "query": "DESCRIBE s", "tables": {"s": "s.csv"}})
    assert [r[:2] for r in d["result"]["rows"]] == [["region", "VARCHAR"], ["units", "BIGINT"]]
    assert kernel.handle({"op": "sql", "query": "select count(*) from j", "tables": {"j": "j.jsonl"}})["result"]["rows"] == [[2]]
    bad = kernel.handle({"op": "sql", "query": "select * from nope", "tables": {}})
    assert not bad["ok"] and "nope" in bad["error"]
