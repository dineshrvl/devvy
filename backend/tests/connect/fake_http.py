"""The fake providers of `fakes.FakeCloud` behind a real HTTP server on 127.0.0.1, for tests and local development.

    server = FakeCloudServer(FakeCloud()).start()        # http://127.0.0.1:<port>
    client = httpx.AsyncClient(transport=ToFakeCloud(server.base))

`ToFakeCloud` sends a request meant for https://sheets.googleapis.com/v4/... to
http://127.0.0.1:<port>/sheets.googleapis.com/v4/... and the server hands it to `FakeCloud.handle`
as if it had arrived at the real host. Every byte crosses a real socket, so the server can also
misbehave the way networks do: drop the connection before or after it has applied a request.

The browser side of sign-in is served too: opening the consent URL rewritten with `browser_url()`
approves at once and redirects to the app's callback with a code, like the provider's consent page.

This lives with the tests on purpose: the app's own code has no switch that points it at another
host. The only way in is to hand `connectors.routes.Services` this transport (see
scripts/connect_fake_cloud.py), which production never does.
"""
from __future__ import annotations

import ipaddress
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable, List, Optional, Tuple
from urllib.parse import parse_qs, urlencode, urlparse

import httpx

AUTHORIZE_PATHS = ("/o/oauth2/v2/auth", "/oauth2/v2.0/authorize", "/oauth2/authorize")
_HOP = {"connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "host"}


def _is_loopback(base: str) -> bool:
    host = urlparse(base).hostname or ""
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


class FakeCloudServer:
    """A threaded HTTP server in front of a FakeCloud. Use as a context manager or call start()/stop()."""

    def __init__(self, cloud, *, port: int = 0, consent_user: str = "ann"):
        self.cloud = cloud
        self.consent_user = consent_user
        self.lock = threading.Lock()
        # (predicate(request), "before" | "after"): close the connection without answering.
        # "before" drops the request unread by the provider; "after" applies it and loses the answer.
        self.drops: List[Tuple[Callable[[httpx.Request], bool], str]] = []
        self.received: List[Tuple[str, str]] = []
        owner = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):        # quiet
                pass

            def _serve(self):
                owner._serve(self)

            do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = _serve

        self._httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self._httpd.daemon_threads = True
        self._thread: Optional[threading.Thread] = None

    @property
    def base(self) -> str:
        return f"http://127.0.0.1:{self._httpd.server_address[1]}"

    def start(self) -> "FakeCloudServer":
        self._thread = threading.Thread(target=self._httpd.serve_forever, name="fake-cloud", daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()

    def __enter__(self):
        return self.start()

    def __exit__(self, *exc):
        self.stop()

    def browser_url(self, auth_url: str) -> str:
        """The provider's consent URL, as served by this fake."""
        u = urlparse(auth_url)
        return f"{self.base}/{u.hostname}{u.path}?{u.query}"

    def drop(self, predicate: Callable[[httpx.Request], bool], when: str = "before") -> None:
        """Close the connection of the next matching request without an answer (a network drop)."""
        assert when in ("before", "after")
        self.drops.append((predicate, when))

    # -- request handling -------------------------------------------------------------------------
    def _serve(self, h: BaseHTTPRequestHandler) -> None:
        host, _, rest = h.path.lstrip("/").partition("/")
        url = f"https://{host}/{rest}"
        length = int(h.headers.get("Content-Length") or 0)
        body = h.rfile.read(length) if length else b""
        headers = [(k, v) for k, v in h.headers.items() if k.lower() not in _HOP]
        request = httpx.Request(h.command, url, headers=headers, content=body)
        self.received.append((h.command, url))
        if h.command == "GET" and urlparse(url).path.endswith(AUTHORIZE_PATHS):
            return self._consent(h, url)
        drop = None
        with self.lock:
            for i, (pred, when) in enumerate(self.drops):
                if pred(request):
                    del self.drops[i]
                    drop = when
                    break
            if drop == "before":
                return self._hang_up(h)
            response = self.cloud.handle(request)
        if drop == "after":
            return self._hang_up(h)
        content = response.read()
        h.send_response(response.status_code)
        for k, v in response.headers.items():
            if k.lower() not in _HOP:
                h.send_header(k, v)
        h.send_header("Content-Length", str(len(content)))
        h.end_headers()
        if h.command != "HEAD":
            h.wfile.write(content)

    def _consent(self, h: BaseHTTPRequestHandler, url: str) -> None:
        """The consent page: the user approves at once; back to the app with a code."""
        with self.lock:
            code = self.cloud.authorize(url, user=self.consent_user)
        q = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        h.send_response(302)
        h.send_header("Location", f"{q['redirect_uri']}?{urlencode({'code': code, 'state': q['state']})}")
        h.send_header("Content-Length", "0")
        h.end_headers()

    @staticmethod
    def _hang_up(h: BaseHTTPRequestHandler) -> None:
        h.close_connection = True
        try:
            h.connection.shutdown(2)
        except OSError:
            pass


class ToFakeCloud(httpx.AsyncBaseTransport):
    """Send every provider request to a FakeCloudServer on this computer. Refuses any other address."""

    def __init__(self, base: str):
        if not _is_loopback(base):
            raise ValueError("The fake cloud must run on this computer (127.0.0.1).")
        self.base = base.rstrip("/")
        self._inner = httpx.AsyncHTTPTransport(retries=0)

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        u = request.url
        if _is_loopback(f"http://{u.host}"):
            return await self._inner.handle_async_request(request)     # the app's own loopback addresses
        body = await request.aread()
        path = u.raw_path.decode("ascii")
        headers = [(k, v) for k, v in request.headers.multi_items() if k.lower() not in ("host", "content-length")]
        fake = httpx.Request(request.method, f"{self.base}/{u.host}{path}", headers=headers, content=body,
                             extensions=request.extensions)
        return await self._inner.handle_async_request(fake)

    async def aclose(self) -> None:
        await self._inner.aclose()
