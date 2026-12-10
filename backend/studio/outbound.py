"""Where the backend may send a request on a caller's behalf.

The HTTP client, the WebSocket/SSE relay, gRPC and the PDF timestamp server all connect to an
address the caller chose. On the user's own computer that is the point: they test their internal
services, so the desktop app and the VS Code extension keep full access.

Two kinds of caller are restricted to public internet addresses:

- every request when the backend is public (DEVVY_PUBLIC=1, public_guard.py), and
- a website paired with the local engine (engine_guard.py marks those requests with
  scope["devvy_auth"] == "pair"): a web page must not use the engine to reach the user's
  router, other machines on their network or a cloud metadata service.

For those, a destination is refused when any address its name resolves to is loopback, private,
link-local (cloud metadata, 169.254.169.254, included), unspecified, multicast, reserved or
otherwise not globally routable. IPv4-mapped, NAT64 and 6to4 IPv6 forms are judged by the IPv4
address inside them.

DNS rebinding: checking a name and then letting the client library look it up again would leave a
gap. So the connection itself is made through a checked lookup: httpx through `SafeBackend` (the
connection goes to the address that was checked, while TLS still verifies the host name), aiohttp
through `SafeConnector`, gRPC to the checked address with the original authority. Redirects go
through the same path.
"""
from __future__ import annotations

import asyncio
import ipaddress
import os
import socket
from typing import Any, Iterable, List, Optional, Tuple
from urllib.parse import urlsplit

import httpcore
import httpx
from fastapi import HTTPException

# Request headers the HTTP client, the SSE relay and gRPC-Web set themselves; a caller's values
# would corrupt the request.
SKIP_REQUEST_HEADERS = frozenset({"host", "content-length", "connection", "transfer-encoding", "accept-encoding"})

_METADATA = {ipaddress.ip_address("169.254.169.254"), ipaddress.ip_address("fd00:ec2::254")}
_NAT64 = ipaddress.ip_network("64:ff9b::/96")
_LOOKUP_TIMEOUT = 10.0


class UnsafeDestination(HTTPException):
    """The destination is on a private or local network and this caller may not reach it."""

    def __init__(self, host: str):
        super().__init__(403, detail=(
            f"{host} is on a private or local network. Requests from the web can only reach public internet "
            "addresses; use the Devvy desktop app or the VS Code extension to call internal services."))
        self.host = host


# ---------------------------------------------------------------------------------------- policy

def restricted(scope: Optional[dict] = None) -> bool:
    """Whether this caller is limited to checked addresses (public server, a paired website, or anyone
    on a company server, where `company_private_ok` decides about the company's own network)."""
    if os.environ.get("DEVVY_PUBLIC") == "1" or os.environ.get("DEVVY_COMPANY_SERVER") == "1":
        return True
    return bool(scope) and scope.get("devvy_auth") == "pair"


def company_private_ok() -> bool:
    """A company server may reach the company's private network (its internal services are what its
    tools are for) unless DEVVY_COMPANY_PRIVATE_NETWORK=0; never loopback (the server itself and the
    tool services it started), link-local (cloud metadata), multicast or unspecified addresses."""
    return os.environ.get("DEVVY_COMPANY_SERVER") == "1" and os.environ.get("DEVVY_COMPANY_PRIVATE_NETWORK", "1") != "0"


def _embedded_v4(ip: ipaddress.IPv6Address) -> Optional[ipaddress.IPv4Address]:
    if ip.ipv4_mapped is not None:
        return ip.ipv4_mapped
    if ip in _NAT64:
        return ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
    if ip.sixtofour is not None:
        return ip.sixtofour
    return None


def blocked_ip(addr: Any) -> bool:
    """True for any address that is not a plain public internet address."""
    try:
        ip = addr if isinstance(addr, (ipaddress.IPv4Address, ipaddress.IPv6Address)) else ipaddress.ip_address(str(addr).split("%", 1)[0].strip("[]"))
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address):
        inner = _embedded_v4(ip)
        if inner is not None:
            return blocked_ip(inner)
    if ip in _METADATA:
        return True
    if (company_private_ok() and ip.is_private and not (ip.is_loopback or ip.is_link_local or ip.is_multicast
                                                      or ip.is_unspecified or ip.is_reserved)):
        return False
    return (not ip.is_global or ip.is_loopback or ip.is_private or ip.is_link_local or ip.is_multicast
            or ip.is_unspecified or ip.is_reserved)


def _literal(host: str) -> Optional[str]:
    try:
        return str(ipaddress.ip_address(host.strip("[]")))
    except ValueError:
        return None


async def _lookup(host: str, port: int) -> List[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(sockaddr[0]) for _, _, _, _, sockaddr in infos]


async def resolve_checked(host: str, port: int) -> List[str]:
    """The addresses `host` resolves to, all of them public; raises UnsafeDestination otherwise."""
    host = (host or "").strip()
    if not host:
        raise HTTPException(400, "The address has no host.")
    lit = _literal(host)
    if lit is not None:
        if blocked_ip(lit):
            raise UnsafeDestination(host)
        return [lit]
    if host.lower().rstrip(".") in ("localhost",) or host.lower().rstrip(".").endswith(".localhost"):
        raise UnsafeDestination(host)
    try:
        found = await asyncio.wait_for(_lookup(host, port), timeout=_LOOKUP_TIMEOUT)
    except (OSError, asyncio.TimeoutError, UnicodeError):
        raise HTTPException(502, f"Could not find the server {host} (the name did not resolve).")
    addrs: List[str] = []
    for a in found:
        if blocked_ip(a):
            raise UnsafeDestination(host)
        if a not in addrs:
            addrs.append(a)
    if not addrs:
        raise HTTPException(502, f"Could not find the server {host} (the name did not resolve).")
    return addrs


def _default_port(scheme: str) -> int:
    return {"https": 443, "wss": 443, "grpcs": 443}.get(scheme.lower(), 80)


async def check_url(url: str) -> List[str]:
    """Check the host of an http(s)/ws(s) URL. Returns its checked addresses."""
    parts = urlsplit(url)
    try:
        port = parts.port or _default_port(parts.scheme)
    except ValueError:
        raise HTTPException(400, "The port in the address is not valid.")
    return await resolve_checked(parts.hostname or "", port)


# ---------------------------------------------------------------------------------------- httpx

class SafeBackend(httpcore.AsyncNetworkBackend):
    """Wraps httpcore's network backend: every TCP connection goes to an address checked just now."""

    def __init__(self, inner: httpcore.AsyncNetworkBackend):
        self.inner = inner

    async def connect_tcp(self, host: str, port: int, timeout: Optional[float] = None,
                          local_address: Optional[str] = None, socket_options: Optional[Iterable[Any]] = None):
        addrs = await resolve_checked(host, port)
        last: Optional[BaseException] = None
        for addr in addrs:
            try:
                return await self.inner.connect_tcp(addr, port, timeout=timeout, local_address=local_address,
                                                    socket_options=socket_options)
            except (httpcore.ConnectError, httpcore.ConnectTimeout, OSError) as e:
                last = e
        assert last is not None
        raise last

    async def connect_unix_socket(self, path: str, timeout: Optional[float] = None, socket_options=None):
        raise UnsafeDestination("A local socket")

    async def sleep(self, seconds: float) -> None:
        await self.inner.sleep(seconds)


def guard_transport(transport: httpx.AsyncHTTPTransport) -> httpx.AsyncHTTPTransport:
    pool = getattr(transport, "_pool", None)
    backend = getattr(pool, "_network_backend", None)
    if backend is None:  # pragma: no cover - a different httpcore layout: refuse rather than run unchecked
        raise RuntimeError("Cannot check destinations with this version of httpcore.")
    if not isinstance(backend, SafeBackend):
        pool._network_backend = SafeBackend(backend)
    return transport


def client_kwargs(restrict: bool, *, verify: Any = True, http2: bool = False, proxy: Optional[str] = None) -> dict:
    """Arguments for httpx.AsyncClient. Restricted: a checked transport (no environment proxies)."""
    if not restrict:
        out: dict = {"verify": verify, "http2": http2}
        if proxy:
            out["proxy"] = proxy
        return out
    return {"transport": guard_transport(httpx.AsyncHTTPTransport(verify=verify, http2=http2, proxy=proxy))}


# ---------------------------------------------------------------------------------------- aiohttp

def safe_connector(**kw):
    """An aiohttp connector that checks every address it is about to connect to (names and literals)."""
    import aiohttp

    class SafeConnector(aiohttp.TCPConnector):
        async def _resolve_host(self, host, port, traces=None):  # type: ignore[override]
            results = await super()._resolve_host(host, port, traces=traces)
            for r in results:
                if blocked_ip(r.get("host", "")):
                    raise UnsafeDestination(host)
            return results

    return SafeConnector(**kw)


# ---------------------------------------------------------------------------------------- gRPC

def split_host_port(target: str, default_port: int = 443) -> Tuple[str, int]:
    t = target.strip()
    if t.startswith("["):
        host, _, rest = t[1:].partition("]")
        port = rest.lstrip(":")
    elif t.count(":") == 1:
        host, port = t.split(":")
    else:
        host, port = t, ""
    try:
        return host, int(port) if port else default_port
    except ValueError:
        raise HTTPException(400, "The port in the address is not valid.")
