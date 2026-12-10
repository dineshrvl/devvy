"""HTTP timing with curl (studio/net_routes.py, POST /api/studio/net/curl): URL checks, argument lists
without a shell, who may call, and one real run against a public URL when curl and the network are there."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

from public_guard import NEVER_PUBLIC
from ratelimit import Limiter
from studio import net_routes
from studio.net_routes import CURL_TEMPLATE, CURL_VARS, check_url, curl_args


def make_app(pair=False):
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(net_routes.router)
    app.include_router(api)
    if pair:
        @app.middleware("http")
        async def mark(request, call_next):
            request.scope["devvy_auth"] = "pair"
            return await call_next(request)
    return app


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.setattr(net_routes, "_limits", {k: Limiter(1000, 60) for k in net_routes._limits})
    monkeypatch.setattr(net_routes, "_curl_version", None)


class FakeRun:
    def __init__(self, stdout=b""):
        self.calls, self.stdout = [], stdout

    def __call__(self, args, **kw):
        self.calls.append((args, kw))
        if args[1:] == ["--version"]:
            return subprocess.CompletedProcess(args, 0, b"curl 8.5.0 (x86_64-pc-linux-gnu) libcurl/8.5.0\n", b"")
        return subprocess.CompletedProcess(args, 0, self.stdout, b"")


@pytest.mark.parametrize("url", ["https://example.com", "http://example.com:8080/a?b=c&d=%20", "https://[2001:db8::1]/x", "https://192.0.2.1/"])
def test_accepts_urls(url):
    assert check_url(url) == url


@pytest.mark.parametrize("url", ["", "example.com", "file:///etc/passwd", "ftp://example.com", "-K /etc/passwd", "https://exa mple.com",
                                 "https://example.com/\"$(id)\"", "https://example.com/`id`", "https://-oops.example/", "https://", "https://a;b/",
                                 "https://example.com/\nx", "https://example.com/" + "a" * 2100])
def test_refuses_urls(url):
    with pytest.raises(HTTPException) as e:
        check_url(url)
    assert e.value.status_code == 400


def test_argument_list():
    a = curl_args("https://example.com", "HEAD", True, "2", 30)
    assert a[:2] == ["curl", "-q"]  # -q must come first, so ~/.curlrc is not read
    assert a[-2:] == ["--url", "https://example.com"]
    for flag in ["-I", "-L", "--http2", "--proto", "--proto-redir"]:
        assert flag in a
    assert a[a.index("-w") + 1] == CURL_TEMPLATE
    assert "-L" not in curl_args("https://example.com", "GET", False, "default", 5)


def test_template_matches_the_app():
    """The engine prints the variables the app's reader expects (_curlTiming.ts TEMPLATE_VARS)."""
    src = Path(__file__).resolve().parents[2] / "studio/src/tools/network/_curlTiming.ts"
    if not src.exists():
        pytest.skip("no studio checkout (server image)")
    ts = src.read_text()
    block = re.search(r"export const TEMPLATE_VARS = \[(.*?)\] as const", ts, re.S).group(1)
    assert tuple(re.findall(r"'([a-z_]+)'", block)) == CURL_VARS
    assert CURL_TEMPLATE.startswith("url_effective=%{url_effective}\\n") and CURL_TEMPLATE.endswith("\\n\\n")


def test_runs_without_a_shell_and_interleaves_urls(monkeypatch):
    fake = FakeRun(b"time_total=0.1\nhttp_code=200\n\n")
    monkeypatch.setattr(subprocess, "run", fake)
    monkeypatch.setattr(net_routes.shutil, "which", lambda name: f"/usr/bin/{name}")
    c = TestClient(make_app())
    r = c.post("/api/studio/net/curl", json={"urls": ["https://a.example", "https://b.example"], "repeats": 2})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["curlVersion"] == "8.5.0"
    assert [x["url"] for x in body["runs"]] == ["https://a.example", "https://b.example"] * 2
    assert body["runs"][0]["output"].startswith("time_total=0.1")
    runs = [(args, kw) for args, kw in fake.calls if "--url" in args]
    assert len(runs) == 4
    for args, kw in runs:
        assert kw["shell"] is False and kw["timeout"] > 0 and args[0] == "/usr/bin/curl"


def test_bounds_and_bad_urls(monkeypatch):
    fake = FakeRun()
    monkeypatch.setattr(subprocess, "run", fake)
    c = TestClient(make_app())
    assert c.post("/api/studio/net/curl", json={"urls": ["https://example.com"], "repeats": 51}).status_code == 422
    assert c.post("/api/studio/net/curl", json={"urls": ["https://example.com"] * 6}).status_code == 422
    assert c.post("/api/studio/net/curl", json={"urls": []}).status_code == 422
    assert c.post("/api/studio/net/curl", json={"urls": ["https://example.com"], "http": "--x"}).status_code == 422
    assert c.post("/api/studio/net/curl", json={"urls": ["file:///etc/passwd"]}).status_code == 400
    assert c.post("/api/studio/net/curl", json={"urls": ["https://ok.example", "-K x"]}).status_code == 400
    assert fake.calls == []


def test_refused_in_public_mode_on_a_remote_runner_and_for_paired_sites(monkeypatch):
    assert "net" in NEVER_PUBLIC
    fake = FakeRun()
    monkeypatch.setattr(subprocess, "run", fake)
    body = {"urls": ["https://example.com"], "repeats": 1}
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert TestClient(make_app()).post("/api/studio/net/curl", json=body).status_code == 404
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert TestClient(make_app()).post("/api/studio/net/curl", json=body).status_code == 404
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE")
    assert TestClient(make_app(pair=True)).post("/api/studio/net/curl", json=body).status_code == 403
    assert fake.calls == []


def _online() -> bool:
    if not shutil.which("curl"):
        return False
    try:
        return subprocess.run(["curl", "-q", "-s", "-o", "/dev/null", "--max-time", "10", "https://example.com"], timeout=15).returncode == 0
    except Exception:
        return False


@pytest.mark.skipif(not _online(), reason="needs curl and the network")
def test_real_curl_against_a_public_url():
    c = TestClient(make_app())
    r = c.post("/api/studio/net/curl", json={"urls": ["https://example.com"], "repeats": 2, "maxTime": 20})
    assert r.status_code == 200, r.text
    body = r.json()
    assert re.match(r"^\d+\.\d+", body["curlVersion"])
    assert len(body["runs"]) == 2
    for run in body["runs"]:
        assert run["exitCode"] == 0, run["stderr"]
        values = dict(line.split("=", 1) for line in run["output"].splitlines() if "=" in line)
        assert set(CURL_VARS) <= set(values), set(CURL_VARS) - set(values)
        assert values["http_code"] == "200"
        assert 0 < float(values["time_namelookup"]) <= float(values["time_total"]) or float(values["time_namelookup"]) == 0
        assert float(values["time_connect"]) <= float(values["time_appconnect"]) <= float(values["time_starttransfer"]) <= float(values["time_total"])
        assert values["scheme"].lower() == "https"
