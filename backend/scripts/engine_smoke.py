#!/usr/bin/env python3
"""Start a built engine the way the apps do and check it: ready line, engine.json, key, host, licence.

    python scripts/engine_smoke.py dist/devvy-engine/devvy-engine[.exe]
"""
import ast
import json
import os
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

PROBE = """import boto3
c = boto3.client("s3", region_name="us-east-1", aws_access_key_id="x", aws_secret_access_key="y")
print(c.generate_presigned_url("get_object", Params={"Bucket": "b", "Key": "k"}, ExpiresIn=60))
"""


def studio_modules() -> list:
    """studio/__init__.py's _MODULES: every tool module the engine must load."""
    tree = ast.parse((Path(__file__).resolve().parent.parent / "studio" / "__init__.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "_MODULES":
            return ast.literal_eval(node.value)
    return []


def get(url, key=None, host=None):
    req = urllib.request.Request(url)
    if key:
        req.add_header("X-Devvy-Key", key)
    if host:
        req.add_header("Host", host)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def post(url, body, key):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "X-Devvy-Key": key})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def main(binary: str) -> int:
    data = Path(tempfile.mkdtemp(prefix="devvy-engine-smoke-"))
    key = secrets.token_urlsafe(32)
    env = {**os.environ, "DEVVY_DATA_DIR": str(data), "DEVVY_ENGINE_KEY": key}
    p = subprocess.Popen([binary, "--owner", "smoke", "--parent-pid", str(os.getpid())], env=env,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    fails = []

    def check(name, ok):
        print(("ok   " if ok else "FAIL ") + name, flush=True)
        if not ok:
            fails.append(name)

    try:
        ready, deadline, log = None, time.time() + 120, []
        while time.time() < deadline and p.poll() is None:
            line = p.stdout.readline()
            log.append(line)
            if line.startswith("{") and '"ready"' in line:
                ready = json.loads(line)
                break
        check("prints the ready line", bool(ready))
        if not ready:
            print("".join(log[-40:]))
            return 1
        url = ready["url"]
        info = json.loads((data / "engine.json").read_text())
        check("engine.json names this engine", info["url"] == url and info["key"] == key and info["pid"] == p.pid)
        if os.name != "nt":
            check("engine.json is private", (data / "engine.json").stat().st_mode & 0o077 == 0)
        check("health needs no key", get(f"{url}/api/")[0] == 200)
        check("other routes need the key", get(f"{url}/api/license/status")[0] == 401)
        status, body = get(f"{url}/api/license/status", key=key)
        check("licence status answers with the key", status == 200 and json.loads(body)["plan"] == "community")
        check("other hosts are refused", get(f"{url}/api/", host="rebind.example")[0] == 421)
        status, body = get(f"{url}/api/cron/status", key=key)
        check("schedules: the scheduler runs in the engine", status == 200 and json.loads(body)["executes"] is True)
        check("schedules need the key", get(f"{url}/api/cron/list")[0] == 401)
        status, body = get(f"{url}/api/studio/capabilities", key=key)
        loaded = json.loads(body).get("modules", []) if status == 200 else []
        missing = [m for m in studio_modules() if m not in loaded]
        check("every tool module loads" + (f" (missing: {', '.join(missing)})" if missing else ""),
              status == 200 and not missing)
        status, body = get(f"{url}/api/studio/db/providers", key=key)
        avail = json.loads(body).get("available", {}) if status == 200 else {}
        check("Database Studio drivers are in the engine (DuckDB as a download)",
              all(avail.get(k) is True for k in ("sqlite", "postgres", "mysql", "clickhouse", "mongodb", "redis"))
              and avail.get("duckdb") in (True, "addon"))
        import sqlite3
        db = data / "smoke.db"
        con = sqlite3.connect(db)
        con.execute("CREATE TABLE t(a INTEGER)")
        con.executemany("INSERT INTO t VALUES (?)", [(i,) for i in range(5)])
        con.commit()
        con.close()
        status, body = post(f"{url}/api/studio/db/query", {"sessionId": "smoke", "connection": {"id": "smoke", "kind": "sqlite", "file": str(db)},
                                                          "sql": "SELECT sum(a) FROM t"}, key)
        check("Database Studio runs a query", status == 200 and body["results"][0]["rows"] == [[10]])
        for drv in ("pg8000", "pymysql", "pymongo", "redis"):
            mod = data / f"drv_{drv}.py"
            mod.write_text(f"import {drv}\nprint('ok')\n")
            out = subprocess.run([binary, "--run-python", str(mod)], env=env, capture_output=True, text=True, timeout=120)
            check(f"the {drv} driver imports in the engine", out.stdout.strip() == "ok")
        probe = data / "probe.py"
        probe.write_text(PROBE)
        out = subprocess.run([binary, "--run-python", str(probe)], env=env, capture_output=True, text=True, timeout=120)
        check("--run-python runs a file with the engine's Python (an S3 client)", out.stdout.startswith("https://"))
        out = subprocess.run([binary, "--owner", "smoke"], env=env, capture_output=True, text=True, timeout=60)
        check("a second start finds the running engine", out.returncode == 3 and "already_running" in out.stdout)
        check("--version", subprocess.run([binary, "--version"], capture_output=True, text=True, timeout=60).stdout.strip() != "")
    finally:
        p.terminate()
        try:
            p.wait(timeout=20)
        except subprocess.TimeoutExpired:
            p.kill()
    if os.name != "nt":  # Windows terminate() is a hard kill: no cleanup runs
        check("engine.json is removed on exit", not (data / "engine.json").exists())
    print("All engine checks passed" if not fails else f"{len(fails)} engine check(s) failed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
