"""Destinations the backend may reach for a caller (studio/outbound.py): the public server and paired
websites reach only public addresses; the desktop app keeps full access."""
import asyncio

import httpcore
import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from studio import outbound


@pytest.mark.parametrize("addr", [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1",
    "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "::ffff:127.0.0.1", "64:ff9b::a9fe:a9fe",
    "2002:7f00:1::1", "not-an-address",
])
def test_private_and_local_addresses_are_blocked(addr):
    assert outbound.blocked_ip(addr)


@pytest.mark.parametrize("addr", ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])
def test_public_addresses_are_allowed(addr):
    assert not outbound.blocked_ip(addr)


def test_who_is_restricted(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    assert not outbound.restricted({"devvy_auth": "key"})
    assert not outbound.restricted(None)
    assert outbound.restricted({"devvy_auth": "pair"})
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert outbound.restricted({})


def test_a_name_with_any_private_address_is_refused(monkeypatch):
    async def lookup(host, port):
        return {"good.example": ["93.184.216.34"], "mixed.example": ["93.184.216.34", "10.0.0.5"]}[host]
    monkeypatch.setattr(outbound, "_lookup", lookup)
    assert asyncio.run(outbound.resolve_checked("good.example", 443)) == ["93.184.216.34"]
    with pytest.raises(outbound.UnsafeDestination):
        asyncio.run(outbound.resolve_checked("mixed.example", 443))
    with pytest.raises(outbound.UnsafeDestination):
        asyncio.run(outbound.resolve_checked("localhost", 80))
    with pytest.raises(outbound.UnsafeDestination):
        asyncio.run(outbound.check_url("http://[::1]:8080/x"))


def test_connections_go_to_the_address_that_was_checked(monkeypatch):
    """DNS rebinding: the name is looked up once, checked, and the socket goes to that address."""
    answers = iter([["93.184.216.34"], ["127.0.0.1"]])

    async def lookup(host, port):
        return next(answers)
    monkeypatch.setattr(outbound, "_lookup", lookup)
    seen = []

    class Inner(httpcore.AsyncNetworkBackend):
        async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
            seen.append(host)
            return "stream"

        async def sleep(self, seconds):
            pass

    backend = outbound.SafeBackend(Inner())
    assert asyncio.run(backend.connect_tcp("rebind.example", 80)) == "stream"
    assert seen == ["93.184.216.34"]
    # The second lookup answers a private address: no connection is made.
    with pytest.raises(outbound.UnsafeDestination):
        asyncio.run(backend.connect_tcp("rebind.example", 80))
    assert seen == ["93.184.216.34"]


def test_aiohttp_connector_refuses_local_addresses():
    async def go():
        conn = outbound.safe_connector()
        try:
            with pytest.raises(outbound.UnsafeDestination):
                await conn._resolve_host("127.0.0.1", 80)
        finally:
            await conn.close()
    asyncio.run(go())


# ---- the routes ----

class Paired:
    """Marks every request as coming from a paired website, as engine_guard.py does."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            scope["devvy_auth"] = "pair"
        return await self.app(scope, receive, send)


def _client(paired: bool):
    from studio import http_routes, pdf_routes
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(http_routes.router)
    api.include_router(pdf_routes.router)
    app.include_router(api)
    return TestClient(Paired(app) if paired else app)


@pytest.fixture
def no_public(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)


def test_http_send_from_a_paired_website_cannot_reach_local_services(no_public):
    c = _client(paired=True)
    for url in ("http://127.0.0.1:9/", "http://169.254.169.254/latest/meta-data/", "http://localhost:8000/api/"):
        r = c.post("/api/studio/http/send", json={"url": url})
        assert r.status_code == 403, (url, r.text)
        assert "private or local network" in r.json()["detail"]


def test_http_send_from_the_desktop_app_keeps_full_access(no_public):
    r = _client(paired=False).post("/api/studio/http/send", json={"url": "http://127.0.0.1:9/", "timeout": 3})
    assert r.status_code == 502  # it tried: nothing listens there


def test_realtime_and_grpc_from_a_paired_website(no_public):
    c = _client(paired=True)
    assert c.post("/api/studio/http/realtime/ws/open", json={"url": "ws://127.0.0.1:9/"}).status_code == 403
    assert c.post("/api/studio/http/realtime/sse", json={"url": "http://10.0.0.1/events"}).status_code == 403
    assert c.post("/api/studio/http/grpc/reflect", json={"target": "localhost:50051"}).status_code == 403
    assert c.post("/api/studio/http/grpc/web", json={"url": "http://192.168.0.1/svc.M", "body_base64": ""}).status_code == 403


def test_pdf_timestamp_server_must_be_public_on_the_public_server(monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    c = _client(paired=False)
    files = {"file": ("a.pdf", b"%PDF-1.4\n", "application/pdf"), "certificate": ("c.p12", b"x" * 10, "application/x-pkcs12")}
    r = c.post("/api/studio/pdf/sign", files=files, data={"timestamp_url": "http://169.254.169.254/tsa"})
    assert r.status_code == 403 and "private or local network" in r.json()["detail"]


def test_restricted_timestamper_uses_the_checked_connection():
    from studio.pdf_routes import _timestamper
    from pyhanko.sign import timestamps
    open_ts = _timestamper("http://tsa.example/", False)
    checked = _timestamper("http://tsa.example/", True)
    assert type(open_ts) is timestamps.HTTPTimeStamper
    assert type(checked) is not timestamps.HTTPTimeStamper and isinstance(checked, timestamps.HTTPTimeStamper)


def test_one_list_of_headers_the_proxies_set_themselves():
    from studio import http_grpc, http_realtime, http_routes
    assert http_routes._SKIP_REQUEST_HEADERS is http_realtime._SSE_SKIP_HEADERS is http_grpc._SKIP is outbound.SKIP_REQUEST_HEADERS
    assert "host" in outbound.SKIP_REQUEST_HEADERS


def test_one_matrix_product_for_the_pdf_tools():
    from studio import ocr_routes, pdf_routes
    assert ocr_routes._mul is pdf_routes._mul
    assert ocr_routes.text_layer_matrix((0, 0, 612, 792), 0, 1224, 1584) == (0.5, 0, 0, 0.5, 0, 0)


def test_html_to_pdf_renders_offline_for_restricted_callers(monkeypatch):
    from studio import html_routes
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("STUDIO_HTML_NETWORK", raising=False)
    assert html_routes.network_allowed({"devvy_auth": "key"})
    assert not html_routes.network_allowed({"devvy_auth": "pair"})
    monkeypatch.setenv("STUDIO_HTML_NETWORK", "0")
    assert not html_routes.network_allowed({"devvy_auth": "key"})
    monkeypatch.delenv("STUDIO_HTML_NETWORK")
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert not html_routes.network_allowed({})
