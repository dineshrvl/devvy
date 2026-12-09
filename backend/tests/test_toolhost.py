"""Onboarded tools (studio/toolhost.py, toolhost_routes.py, catalog_server.py): the manifest check,
trust, process launch, time and memory limits, secrets, the HTTP contract client, packages, Git, the
hosted catalog, the AI tool, and the contract tests of every template backend the engine runs
(Python, Node, command; Java and Go when they are installed)."""
import base64
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from studio import toolhost, toolhost_routes
from studio.toolhost import ToolError, check_manifest, fingerprint

ROOT = Path(__file__).resolve().parent.parent.parent
CLI = ROOT / "tools" / "devvy-tool"
TEMPLATES = CLI / "fixtures" / "full"  # full manifests (devvy-tool.json version 2)
needs_templates = pytest.mark.skipif(not TEMPLATES.is_dir(), reason="tools/ is not part of this copy of the backend")
POSIX = os.name != "nt"
BASE = {"manifestVersion": 2, "id": "demo", "name": "Demo", "version": "1.0.0"}


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    yield
    toolhost.services.stop_all()


def make_app(pair=False):
    app = FastAPI()
    if pair:
        @app.middleware("http")
        async def paired(request, call_next):
            request.scope["devvy_auth"] = "pair"
            return await call_next(request)
    api = APIRouter(prefix="/api/studio")
    api.include_router(toolhost_routes.router)
    app.include_router(api)
    return app


@pytest.fixture
def client():
    return TestClient(make_app())


def tool_dir(tmp_path, manifest, files=None):
    d = tmp_path / f"tool-{manifest['id']}-{time.monotonic_ns()}"
    d.mkdir()
    (d / "devvy-tool.json").write_text(json.dumps(manifest))
    for name, text in (files or {}).items():
        (d / name).parent.mkdir(parents=True, exist_ok=True)
        (d / name).write_text(text)
    return d


def add_and_trust(client, path):
    r = client.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(path)}})
    assert r.status_code == 200, r.text
    t = r.json()["tool"]
    assert t["trusted"] is False
    r = client.post(f"/api/studio/toolhost/tools/{t['id']}/trust", json={"fingerprint": t["fingerprint"]})
    assert r.status_code == 200, r.text
    return t


def py_cmd(code_file):
    return ["python3" if POSIX else "python", code_file]


# ------------------------------------------------------------------ manifest and trust

def test_manifest_check_rejects_what_decides_what_runs():
    m, issues = check_manifest({**BASE, "backend": {"type": "command", "command": ["../evil"]}})
    assert m is None and any(i.startswith("backend.command") for i in issues)
    _, issues = check_manifest({**BASE, "backend": {"type": "http", "url": "https://api.example.com"}})
    assert any(i.startswith("backend.hosts") for i in issues)
    _, issues = check_manifest({**BASE, "backend": {"type": "command", "command": ["x"], "secrets": [{"name": "DEVVY_ENGINE_KEY"}]}})
    assert any("secrets[0].name" in i for i in issues)
    _, issues = check_manifest({**BASE, "backend": {"type": "command", "command": ["x"], "env": {"DEVVY_X": "1"}}})
    assert any(i.startswith("backend.env") for i in issues)
    _, issues = check_manifest({**BASE, "frontend": {"type": "webapp", "entry": "web/index.html"}, "backend": {"type": "none"}}, {"devvy-tool.json"})
    assert any("not in the tool folder" in i for i in issues)
    m, issues = check_manifest({**BASE, "backend": {"type": "container", "image": "ghcr.io/acme/tool:1", "port": 8080}})
    assert not issues and m["runtimes"] == ["docker"] and m["backend"]["memoryMB"] == 2048


def test_fingerprint_changes_with_what_the_person_trusts():
    m, _ = check_manifest({**BASE, "backend": {"type": "command", "command": ["python3", "a.py"]}})
    m2, _ = check_manifest({**BASE, "backend": {"type": "command", "command": ["python3", "b.py"]}})
    m3, _ = check_manifest({**BASE, "description": "new words", "backend": {"type": "command", "command": ["python3", "a.py"]}})
    assert fingerprint(m) != fingerprint(m2)
    assert fingerprint(m) == fingerprint(m3)


@needs_templates
@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_fingerprint_is_the_same_in_the_app_and_the_engine():
    """The app (manifest.mjs) and the engine compute the same fingerprint for each template."""
    lib = ROOT / "tools" / "devvy-tool" / "lib" / "manifest.mjs"
    script = ("import { validateManifest, trustMaterial, stableStringify } from %s;\n"
              "import crypto from 'node:crypto'; import fs from 'node:fs';\n"
              "for (const p of process.argv.slice(1)) { const m = validateManifest(JSON.parse(fs.readFileSync(p, 'utf8'))).manifest;"
              " console.log(crypto.createHash('sha256').update(stableStringify(trustMaterial(m))).digest('hex')); }") % json.dumps(lib.as_uri())
    paths = [str(TEMPLATES / t / "devvy-tool.json") for t in sorted(os.listdir(TEMPLATES))]
    out = subprocess.run(["node", "--input-type=module", "-e", script, *paths], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    for p, js in zip(paths, out.stdout.split()):
        m, issues = check_manifest(json.loads(Path(p).read_text()))
        assert not issues, issues
        assert fingerprint(m) == js, p


def test_runtimes_are_checked_with_clear_messages(monkeypatch):
    assert toolhost.version_from('openjdk version "17.0.2" 2022-01-18') == "17.0.2"
    assert toolhost.satisfies("17.0.2", ">=", "17") and not toolhost.satisfies("11.0.1", ">=", "17")
    assert toolhost.satisfies("3.12.1", "~", "3.12") and not toolhost.satisfies("3.11.0", "~", "3.12")
    monkeypatch.setattr(toolhost, "probe", lambda name: {"command": name, "version": "11.0.1"} if name == "java" else None)
    r = {x["name"]: x for x in toolhost.check_runtimes(["java>=17", "go>=1.21"])}
    assert not r["java"]["ok"] and "needs java>=17" in r["java"]["message"]
    assert not r["go"]["ok"] and "not installed" in r["go"]["message"] and "does not install" in r["go"]["message"]


def test_nothing_runs_before_trust_and_a_changed_tool_asks_again(client, tmp_path):
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("main.py")}},
                 {"main.py": 'import json,sys; print(json.dumps({"outputs": {"text": "ok"}}))'})
    t = client.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(d)}}).json()["tool"]
    r = client.post("/api/studio/toolhost/tools/demo/run", json={})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "untrusted"
    assert client.post("/api/studio/toolhost/tools/demo/trust", json={"fingerprint": "0" * 64}).status_code == 409
    assert client.post("/api/studio/toolhost/tools/demo/trust", json={"fingerprint": t["fingerprint"]}).json()["trusted"] is True
    assert client.post("/api/studio/toolhost/tools/demo/run", json={}).json()["outputs"] == {"text": "ok"}
    # The folder is used in place: a changed command needs trust again.
    m = json.loads((d / "devvy-tool.json").read_text())
    m["backend"]["command"] = py_cmd("other.py")
    (d / "devvy-tool.json").write_text(json.dumps(m))
    (d / "other.py").write_text("print('{}')")
    assert client.get("/api/studio/toolhost/tools/demo").json()["trusted"] is False
    assert client.post("/api/studio/toolhost/tools/demo/run", json={}).status_code == 403


def test_refused_in_public_mode_on_a_runner_and_to_paired_websites(monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert TestClient(make_app()).get("/api/studio/toolhost/tools").status_code == 404
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert TestClient(make_app()).get("/api/studio/toolhost/tools").status_code == 404
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE")
    assert TestClient(make_app(pair=True)).post("/api/studio/toolhost/install", json={"source": {"kind": "manifest", "manifest": {}}}).status_code == 403
    from public_guard import NEVER_PUBLIC
    assert "toolhost" in NEVER_PUBLIC


# ------------------------------------------------------------------ processes

def test_command_gets_declared_secrets_only_and_no_engine_credentials(client, tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "engine-secret")
    monkeypatch.setenv("DEVVY_SECRET_OTHER", "someone-else")
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("main.py"), "env": {"MODE": "x"},
                                                "secrets": [{"name": "API_TOKEN", "variable": "apiToken"}]}},
                 {"main.py": "import json,os,sys\nreq=json.load(sys.stdin)\n"
                             "print(json.dumps({'outputs': {k: os.environ.get(k, '-') for k in ['API_TOKEN','NOT_DECLARED','DEVVY_ENGINE_KEY','DEVVY_SECRET_OTHER','MODE','DEVVY_TOOL_ID']}}))"})
    add_and_trust(client, d)
    r = client.post("/api/studio/toolhost/tools/demo/run", json={"secrets": {"API_TOKEN": "t0k", "NOT_DECLARED": "x"}}).json()
    assert r["outputs"] == {"API_TOKEN": "t0k", "NOT_DECLARED": "-", "DEVVY_ENGINE_KEY": "-", "DEVVY_SECRET_OTHER": "-", "MODE": "x", "DEVVY_TOOL_ID": "demo"}


def test_required_secret_missing_is_a_clear_error(client, tmp_path):
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("m.py"), "secrets": [{"name": "API_TOKEN", "variable": "apiToken", "required": True}]}}, {"m.py": "print('{}')"})
    add_and_trust(client, d)
    r = client.post("/api/studio/toolhost/tools/demo/run", json={})
    assert r.status_code == 400 and "apiToken" in r.json()["detail"]["message"]


def test_command_time_limit_kills_the_program_and_what_it_started(client, tmp_path):
    marker = tmp_path / "still-running"
    child = f"import time; time.sleep(3); open({str(marker)!r}, 'w').write('x')"
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("slow.py"), "timeoutSeconds": 1}},
                 {"slow.py": f"import subprocess,sys,time\nsubprocess.Popen([sys.executable, '-c', {child!r}])\ntime.sleep(30)"})
    add_and_trust(client, d)
    t0 = time.monotonic()
    r = client.post("/api/studio/toolhost/tools/demo/run", json={}).json()
    assert "Stopped" in r["error"] and time.monotonic() - t0 < 10
    time.sleep(3.5)
    assert not marker.exists(), "the child the tool started was killed with it"


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="RLIMIT_DATA is enforced on Linux")
def test_command_memory_cap(client, tmp_path):
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("big.py"), "memoryMB": 64}},
                 {"big.py": "import json\ntry:\n    x = bytearray(400 * 1024 * 1024)\n    print(json.dumps({'outputs': {'r': 'allocated'}}))\n"
                            "except MemoryError:\n    print(json.dumps({'error': 'out of memory'}))"})
    add_and_trust(client, d)
    assert client.post("/api/studio/toolhost/tools/demo/run", json={}).json()["error"] == "out of memory"


def test_command_output_files_must_be_in_the_output_folder(client, tmp_path):
    outside = tmp_path / "secret.txt"
    outside.write_text("do not send")
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("m.py")}},
                 {"m.py": "import json,os,sys\nreq=json.load(sys.stdin)\nopen(os.path.join(req['outputDir'],'a.txt'),'w').write('A')\n"
                          f"print(json.dumps({{'files': [{{'name':'a.txt','path':os.path.join(req['outputDir'],'a.txt')}}, {{'name':'x','path':{str(outside)!r}}}]}}))"})
    add_and_trust(client, d)
    r = client.post("/api/studio/toolhost/tools/demo/run", json={}).json()
    assert [(f["name"], base64.b64decode(f["base64"])) for f in r["files"]] == [("a.txt", b"A")]


def test_a_missing_program_says_so(client, tmp_path):
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": ["no-such-program-xyz"]}})
    add_and_trust(client, d)
    r = client.post("/api/studio/toolhost/tools/demo/run", json={})
    assert r.status_code == 424 and "was not found" in r.json()["detail"]["message"]


SERVICE = """
import json, os, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b'{"ok":true}')
    def do_POST(self):
        if self.headers.get('X-Devvy-Tool-Token') != os.environ['DEVVY_TOOL_TOKEN']:
            self.send_response(401); self.end_headers(); return
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        data = json.dumps({'outputs': {'pid': str(os.getpid()), 'echo': body['inputs'].get('text', ''), 'secret': os.environ.get('API_TOKEN', '-')}}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(data)
ThreadingHTTPServer(('127.0.0.1', int(os.environ['PORT'])), H).serve_forever()
"""


def test_local_service_is_started_once_reused_and_stopped(client, tmp_path):
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "http", "start": py_cmd("svc.py"), "secrets": [{"name": "API_TOKEN"}]}}, {"svc.py": SERVICE})
    add_and_trust(client, d)
    a = client.post("/api/studio/toolhost/tools/demo/run", json={"inputs": {"text": "hi"}, "secrets": {"API_TOKEN": "s"}}).json()
    b = client.post("/api/studio/toolhost/tools/demo/run", json={"inputs": {"text": "again"}, "secrets": {"API_TOKEN": "s"}}).json()
    assert a["outputs"]["echo"] == "hi" and a["outputs"]["secret"] == "s" and a["outputs"]["pid"] == b["outputs"]["pid"]
    svc = client.get("/api/studio/toolhost/services").json()["services"]
    assert len(svc) == 1 and svc[0]["url"].startswith("http://127.0.0.1:")
    # Without the token the service refuses (the engine always sends it).
    import httpx
    assert httpx.post(svc[0]["url"] + "/run", json={}).status_code == 401
    assert client.post("/api/studio/toolhost/tools/demo/stop").json()["stopped"] is True
    assert client.get("/api/studio/toolhost/services").json()["services"] == []
    # Idle services are stopped.
    client.post("/api/studio/toolhost/tools/demo/run", json={"secrets": {"API_TOKEN": "s"}})
    toolhost.services.sweep(now=time.time() + toolhost.IDLE_STOP_S + 1)
    assert toolhost.services.status() == []


def test_a_service_that_never_answers_is_stopped_with_its_output(client, tmp_path):
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "http", "start": py_cmd("bad.py"), "startTimeoutSeconds": 2}},
                 {"bad.py": "import sys,time\nprint('booting failed: port taken', flush=True)\ntime.sleep(30)"})
    add_and_trust(client, d)
    r = client.post("/api/studio/toolhost/tools/demo/run", json={})
    assert r.status_code == 504 and "booting failed" in r.json()["detail"]["message"]
    assert toolhost.services.status() == []


# ------------------------------------------------------------------ the HTTP contract client

class Fake(BaseHTTPRequestHandler):
    mode = "json"

    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"ok":true}')

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if Fake.mode == "sse":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(b'event: progress\ndata: {"percent": 50}\n\nevent: result\ndata: {"outputs": {"a": "done"}}\n\n')
        elif Fake.mode == "redirect":
            self.send_response(302)
            self.send_header("Location", "https://elsewhere.example/run")
            self.end_headers()
        elif Fake.mode == "slow":
            time.sleep(3)
            self.send_response(200)
            self.end_headers()
        elif Fake.mode == "auth":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"outputs": {"auth": self.headers.get("Authorization", "")}}).encode())
        else:
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error": "bad input"}')


@pytest.fixture
def fake():
    s = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_address[1]}"
    s.shutdown()


def test_http_client_reads_sse_errors_and_refuses_redirects_and_other_hosts(fake):
    seen = []
    Fake.mode = "sse"
    assert toolhost.call_http(fake, {}, {}, 5, on_progress=seen.append) == {"outputs": {"a": "done"}}
    assert seen == [{"percent": 50}]
    Fake.mode = "json"
    assert toolhost.call_http(fake, {}, {}, 5)["error"] == "bad input"
    Fake.mode = "redirect"
    with pytest.raises(ToolError, match="redirect"):
        toolhost.call_http(fake, {}, {}, 5)
    Fake.mode = "slow"
    with pytest.raises(ToolError, match="did not answer within 1"):
        toolhost.call_http(fake, {}, {}, 1)
    with pytest.raises(ToolError, match="not one of the hosts"):
        toolhost.call_http(fake, {}, {}, 5, hosts=["api.example.com"])


def test_remote_service_gets_secrets_as_declared_headers(client, tmp_path, fake):
    host = fake.split("//")[1]
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "http", "url": fake, "hosts": [host],
                                                "secrets": [{"name": "API_TOKEN", "header": "Authorization", "prefix": "Bearer "}]}})
    add_and_trust(client, d)
    Fake.mode = "auth"
    r = client.post("/api/studio/toolhost/tools/demo/run", json={"secrets": {"API_TOKEN": "abc"}}).json()
    assert r["outputs"]["auth"] == "Bearer abc"


# ------------------------------------------------------------------ packages, Git, bundles

def make_zip(files, checksums=True):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n, d in files.items():
            z.writestr(n, d)
        if checksums:
            z.writestr("checksums.sha256", "".join(f"{hashlib.sha256(d.encode() if isinstance(d, str) else d).hexdigest()}  {n}\n" for n, d in files.items()))
    return buf.getvalue()


FORM_TOOL = {"devvy-tool.json": json.dumps({**BASE, "frontend": {"type": "webapp", "entry": "web/index.html"}, "backend": {"type": "none", "script": "web/main.js"}}),
             "web/index.html": "<p>hi</p>", "web/main.js": "async function run(){return {outputs:{}}}", "tests/contract.json": "{\"cases\": []}"}


def test_zip_install_checks_checksums_sha256_and_paths(client):
    data = make_zip(FORM_TOOL)
    t = client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(data).decode(), "sha256": hashlib.sha256(data).hexdigest()}}).json()["tool"]
    assert t["source"]["checksums"] is True and t["linked"] is False
    files = client.get("/api/studio/toolhost/tools/demo/bundle").json()["files"]
    assert set(files) == {"web/index.html", "web/main.js", "tests/contract.json"}  # the app runs the client-side tests
    r = client.post("/api/studio/toolhost/tools/demo/run", json={})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "client_side"
    bad = client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(data).decode(), "sha256": "0" * 64}})
    assert bad.status_code == 422
    tampered = make_zip(FORM_TOOL)
    tampered = tampered.replace(b"<p>hi</p>", b"<p>ho</p>")
    assert client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(tampered).decode()}}).status_code in (400, 422)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("../evil.txt", "x")
    assert "unsafe path" in client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(buf.getvalue()).decode()}}).text
    # Removing deletes the copy.
    root = Path(client.get("/api/studio/toolhost/tools/demo").json()["root"])
    assert client.delete("/api/studio/toolhost/tools/demo").json() == {"ok": True}
    assert not root.exists()


def test_git_install_clones_shallow_from_https_only(tmp_path):
    with pytest.raises(ToolError, match="https://"):
        toolhost.install_git("file:///etc")
    with pytest.raises(ToolError, match="https://"):
        toolhost.install_git("git@github.com:acme/x.git")
    calls = []

    def fake_run(argv, **kw):
        calls.append(argv)
        dest = Path(argv[-1])
        (dest / "tool").mkdir(parents=True)
        for n, d in FORM_TOOL.items():
            (dest / "tool" / n).parent.mkdir(parents=True, exist_ok=True)
            (dest / "tool" / n).write_text(d)
        return subprocess.CompletedProcess(argv, 0, "", "")
    if not shutil.which("git"):
        pytest.skip("git is not installed")
    t = toolhost.install_git("https://github.com/acme/demo-tool", "v1.0.0", run=fake_run)
    assert t["id"] == "demo" and t["source"] == {"kind": "git", "ref": "https://github.com/acme/demo-tool", "branch": "v1.0.0"}
    assert "--depth" in calls[0] and "--no-recurse-submodules" in calls[0] and calls[0][-2] == "https://github.com/acme/demo-tool"


def test_manifest_only_install_for_a_remote_service(client):
    t = client.post("/api/studio/toolhost/install", json={"source": {"kind": "manifest", "manifest": {**BASE, "backend": {"type": "http", "url": "https://api.example.com/t", "hosts": ["api.example.com"]}}}}).json()["tool"]
    assert t["manifest"]["backend"]["url"] == "https://api.example.com/t"
    assert client.post("/api/studio/toolhost/install", json={"source": {"kind": "manifest", "manifest": {"id": "x"}}}).status_code == 422


# ------------------------------------------------------------------ templates

ENGINE_TEMPLATES = {"python": "python", "node": "node", "command": "python", "java": "java", "go": "go"}


@needs_templates
@pytest.mark.parametrize("name", sorted(ENGINE_TEMPLATES))
def test_template_contract_tests_pass_in_the_engine(client, name):
    if toolhost.probe(ENGINE_TEMPLATES[name]) is None:
        if os.environ.get("DEVVY_TOOL_REQUIRE_ALL") == "1":
            pytest.fail(f"{ENGINE_TEMPLATES[name]} is required")
        pytest.skip(f"{ENGINE_TEMPLATES[name]} is not installed")
    t = add_and_trust(client, TEMPLATES / name)
    checks = client.post(f"/api/studio/toolhost/tools/{t['id']}/test", json={}).json()["checks"]
    failed = [c for c in checks if not c["ok"] and not c["skipped"]]
    assert failed == [], checks
    assert sum(1 for c in checks if c["ok"] and not c["skipped"]) >= 4


@needs_templates
def test_template_tools_run_with_files_and_bulk(client):
    if toolhost.probe("python") is None:
        pytest.skip("python is not installed")
    add_and_trust(client, TEMPLATES / "command")
    csv = base64.b64encode(b"a,b\n1,2\n").decode()
    r = client.post("/api/studio/toolhost/tools/csv-to-json/run", json={"files": {"csv": [{"name": "x.csv", "base64": csv}]}}).json()
    assert r["outputs"] == {"summary": "1 rows"} and json.loads(base64.b64decode(r["files"][0]["base64"])) == [{"a": "1", "b": "2"}]
    add_and_trust(client, TEMPLATES / "python")
    r = client.post("/api/studio/toolhost/tools/checksum/run", json={"items": [{"inputs": {"text": "a"}}, {"inputs": {"text": "b"}, "options": {"algorithm": "nope"}}]}).json()
    assert r["items"][0]["outputs"]["digest"] == hashlib.sha256(b"a").hexdigest() and "error" in r["items"][1]


# ------------------------------------------------------------------ the folder convention (tool.json + devvy-tool build)

needs_node = pytest.mark.skipif(shutil.which("node") is None or not CLI.is_dir(), reason="node or tools/devvy-tool is not here")


def minimal_python_tool(tmp_path, name="greet"):
    d = tmp_path / name
    (d / "backend").mkdir(parents=True)
    (d / "tests").mkdir()
    (d / "tool.json").write_text(json.dumps({"name": "Greet", "description": "Says hello."}))
    shutil.copy(CLI / "sdk" / "python" / "devvy.py", d / "backend" / "devvy.py")
    (d / "backend" / "main.py").write_text("import devvy\n\n@devvy.tool\ndef run(inputs, options):\n    return 'Hello, ' + inputs.get('name', 'world') + '!'\n")
    (d / "tests" / "hello.json").write_text(json.dumps({"inputs": {"name": "Ada"}, "expect": "Hello, Ada!"}))
    return d


def devvy_build(root, *args):
    r = subprocess.run(["node", str(CLI / "devvy-tool.mjs"), "build", str(root), *args], capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stdout + r.stderr
    return r


@needs_templates
def test_a_minimal_tool_folder_must_be_built_first(client, tmp_path):
    d = minimal_python_tool(tmp_path)
    r = client.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(d)}})
    assert r.status_code == 422 and "devvy-tool build" in str(r.json()["detail"])
    # A folder that holds several tools says which.
    r = client.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(tmp_path)}})
    assert r.status_code == 400 and "greet" in str(r.json()["detail"])
    # A zip of the unbuilt folder too.
    data = make_zip({"tool.json": (d / "tool.json").read_text(), "backend/main.py": "x"})
    r = client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(data).decode()}})
    assert r.status_code == 422 and "devvy-tool build" in str(r.json()["detail"])


@needs_node
def test_a_built_minimal_tool_is_added_from_its_folder_and_from_its_package(client, tmp_path):
    if toolhost.probe("python") is None:
        pytest.skip("python is not installed")
    d = minimal_python_tool(tmp_path)
    out = tmp_path / "dist"
    devvy_build(d, "--out", str(out))
    assert json.loads((d / "tool.json").read_text()) == {"name": "Greet", "description": "Says hello."}  # untouched
    t = add_and_trust(client, d)
    assert t["id"] == "greet" and t["manifest"]["backend"]["command"][-1] == "backend/main.py"
    assert client.post("/api/studio/toolhost/tools/greet/run", json={"inputs": {"name": "Bo"}}).json()["outputs"] == {"result": "Hello, Bo!"}
    checks = client.post("/api/studio/toolhost/tools/greet/test", json={}).json()["checks"]
    assert [c for c in checks if not c["ok"] and not c["skipped"]] == [] and any(c["name"] == "hello" for c in checks)
    # The package build made: generated manifest at the top, checksums, the same answers.
    client.delete("/api/studio/toolhost/tools/greet")
    data = next((out / "tools").glob("greet-*.zip")).read_bytes()
    t = client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(data).decode(), "sha256": hashlib.sha256(data).hexdigest()}}).json()["tool"]
    assert t["source"]["checksums"] is True
    client.post(f"/api/studio/toolhost/tools/{t['id']}/trust", json={"fingerprint": t["fingerprint"]})
    assert client.post("/api/studio/toolhost/tools/greet/run", json={"inputs": {"name": "Cy"}}).json()["outputs"] == {"result": "Hello, Cy!"}


@needs_node
def test_a_compiled_tool_keeps_its_program_executable_after_a_zip_install(client, tmp_path):
    if not POSIX or shutil.which("go") is None:
        pytest.skip("needs go on Linux or macOS")
    root = tmp_path / "tools"
    r = subprocess.run(["node", str(CLI / "devvy-tool.mjs"), "new", "go-hello", "--lang", "go", "--root", str(root)], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    out = tmp_path / "dist"
    devvy_build(root, "--out", str(out))
    data = (out / "tools" / "go-hello-0.1.0.zip").read_bytes()
    t = client.post("/api/studio/toolhost/install", json={"source": {"kind": "zip", "base64": base64.b64encode(data).decode()}}).json()["tool"]
    assert t["manifest"]["backend"]["command"] == [".devvy/bin/go-hello"]
    assert os.access(Path(t["root"]) / ".devvy" / "bin" / "go-hello", os.X_OK)
    client.post("/api/studio/toolhost/tools/go-hello/trust", json={"fingerprint": t["fingerprint"]})
    assert client.post("/api/studio/toolhost/tools/go-hello/run", json={"inputs": {"name": "Go"}}).json()["outputs"] == {"result": "Hello, Go!"}


# ------------------------------------------------------------------ the hosted catalog

@pytest.fixture
def catalog(tmp_path, monkeypatch):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, PrivateFormat, NoEncryption
    import catalog_server
    key = Ed25519PrivateKey.generate()
    seed = key.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    monkeypatch.setenv("DEVVY_CATALOG_DIR", str(tmp_path / "catalog"))
    monkeypatch.setenv("DEVVY_CATALOG_PRIVATE_KEY", catalog_server.b64u(seed))
    monkeypatch.setenv("DEVVY_CATALOG_KEY_ID", "acme-1")
    monkeypatch.setenv("DEVVY_CATALOG_PUBLISH_TOKEN", "pub-token")
    monkeypatch.setenv("DEVVY_CATALOG_NAME", "Acme tools")
    app = FastAPI()
    api = APIRouter(prefix="/api")
    api.include_router(catalog_server.router)
    app.include_router(api)
    return TestClient(app), key.public_key()


def test_hosted_catalog_publish_sign_serve(catalog):
    import catalog_server
    c, pub = catalog
    data = make_zip(FORM_TOOL)
    assert c.post("/api/catalog/publish", content=data).status_code == 401
    assert c.post("/api/catalog/publish", content=data, headers={"Authorization": "Bearer wrong"}).status_code == 401
    r = c.post("/api/catalog/publish", content=data, headers={"Authorization": "Bearer pub-token", "X-Devvy-Sha256": hashlib.sha256(data).hexdigest()})
    assert r.status_code == 200, r.text
    assert c.post("/api/catalog/publish", content=data, headers={"Authorization": "Bearer pub-token"}).status_code == 409
    assert c.post("/api/catalog/publish", content=make_zip(FORM_TOOL, checksums=False), headers={"Authorization": "Bearer pub-token"}).status_code == 422
    cat = c.get("/api/catalog/catalog.json")
    assert cat.headers["access-control-allow-origin"] == "*"
    body_b64, sig = cat.json()["token"].split(".")
    raw = catalog_server.unb64u(body_b64)
    pub.verify(catalog_server.unb64u(sig), catalog_server.CONTEXT + raw)
    body = json.loads(raw)
    assert body["typ"] == "toolcatalog" and body["kid"] == "acme-1" and body["name"] == "Acme tools"
    entry = body["tools"][0]
    pkg = c.get(f"/api/catalog/{entry['url']}")
    assert hashlib.sha256(pkg.content).hexdigest() == entry["sha256"]
    info = c.get("/api/catalog/").json()
    assert info["trustKey"].startswith("acme-1:") and info["tools"] == 1
    assert c.get("/api/catalog/tools/..%2Fcatalog-body.json").status_code == 404


def test_public_mode_serves_the_catalog_only_when_it_is_on(monkeypatch):
    from public_guard import PublicGuard
    g = PublicGuard(app=None, allow=["pdf"])
    monkeypatch.delenv("DEVVY_CATALOG_DIR", raising=False)
    assert not g.allowed("/api/catalog/catalog.json")
    monkeypatch.setenv("DEVVY_CATALOG_DIR", "/tmp/x")
    assert g.allowed("/api/catalog/catalog.json") and g.allowed("/api/catalog/publish")
    assert not g.allowed("/api/studio/toolhost/tools")


# ------------------------------------------------------------------ AI assistants

def test_ai_tool_lists_and_runs_only_trusted_engine_tools(client, tmp_path):
    import asyncio
    import mcp_server
    d = tool_dir(tmp_path, {**BASE, "backend": {"type": "command", "command": py_cmd("m.py")}, "inputs": [{"id": "text"}]},
                 {"m.py": "import json,sys\nr=json.load(sys.stdin)\nprint(json.dumps({'outputs': {'upper': r['inputs'].get('text','').upper()}}))"})
    client.post("/api/studio/toolhost/install", json={"source": {"kind": "folder", "path": str(d)}})
    listed = asyncio.run(mcp_server.run_my_tool({}))
    assert listed["tools"] == []
    with pytest.raises(mcp_server.ToolFailure):
        asyncio.run(mcp_server.run_my_tool({"tool": "demo"}))
    add_and_trust(client, d)
    assert [t["id"] for t in asyncio.run(mcp_server.run_my_tool({}))["tools"]] == ["demo"]
    assert asyncio.run(mcp_server.run_my_tool({"tool": "demo", "inputs": {"text": "hi"}})) == {"outputs": {"upper": "HI"}}
    assert "devvy_run_my_tool" in mcp_server.OPT_IN
