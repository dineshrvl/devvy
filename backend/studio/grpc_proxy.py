"""Which HTTP proxy a native gRPC call goes through (studio/http_grpc.py).

gRPC's C core reads only the lowercase grpc_proxy, https_proxy and http_proxy variables, and never
the system proxy. Postman, browsers and the HTTP client use the system proxy as well, so behind a
corporate proxy a gRPC call timed out where the same call worked in Postman. This module decides
the proxy itself and hands it to gRPC as the grpc.http_proxy channel option, in this order:

1. The proxy the user typed in the gRPC Tester's options: a URL (http://[user:pass@]host:port),
   or "direct" for no proxy.
2. The environment: grpc_proxy, https_proxy, http_proxy (either case), skipping hosts listed in
   no_grpc_proxy / no_proxy (either case). The VS Code extension passes VS Code's http.proxy
   setting on to the engine this way.
3. The system proxy (urllib's getproxies(): the Windows registry, macOS network settings), skipping
   the hosts the system says to reach directly.

Loopback targets (localhost, 127.0.0.0/8, ::1) never go through a proxy. PAC files and proxies that
need NTLM or Kerberos sign-in are not supported: type the proxy's address and port instead.

gRPC talks to the proxy in plain HTTP and asks it to CONNECT to the server, so TLS to the server is
end to end. An https:// proxy address is used as http:// (the Windows registry labels the proxy for
https traffic that way, and gRPC cannot speak TLS to a proxy).
"""
from __future__ import annotations

import ipaddress
import os
import re
import urllib.request
from typing import Callable, Dict, List, Mapping, NamedTuple, Optional, Tuple
from urllib.parse import urlsplit, urlunsplit

DIRECT_WORDS = {"direct", "none", "off", "no"}
_ENV_PROXY = ("grpc_proxy", "https_proxy", "http_proxy")
_ENV_NO_PROXY = ("no_grpc_proxy", "no_proxy")


class ProxyError(ValueError):
    """The proxy the user typed cannot be used; the message says why."""


class Choice(NamedTuple):
    url: Optional[str]   # http://[user:pass@]host:port, or None for a direct connection
    source: str          # "option", "environment", "system", "direct option", "loopback", "no_proxy", "none"

    @property
    def shown(self) -> Optional[str]:
        """The proxy without its password, for messages."""
        return redact(self.url) if self.url else None


def redact(url: str) -> str:
    p = urlsplit(url)
    if p.username or p.password:
        host = p.hostname or ""
        if ":" in host:
            host = f"[{host}]"
        netloc = f"{p.username or ''}:***@{host}" + (f":{p.port}" if p.port else "")
        return urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment))
    return url


def normalize(value: str, *, typed: bool) -> str:
    """http://host:port from what the user or the system gave. Raises ProxyError when typed and unusable."""
    v = (value or "").strip()
    if not re.match(r"^[a-z][a-z0-9+.-]*://", v, flags=re.I):
        v = "http://" + v
    p = urlsplit(v)
    scheme = p.scheme.lower()
    if scheme.startswith("socks"):
        raise ProxyError("Native gRPC can only use an HTTP proxy (one that supports CONNECT), not a SOCKS proxy.")
    if scheme not in ("http", "https"):
        raise ProxyError(f'The proxy must be an http:// address, for example http://proxy.example.com:8080 (got "{p.scheme}://").')
    try:
        port = p.port
    except ValueError:
        raise ProxyError("The proxy's port is not a number.")
    if not p.hostname:
        raise ProxyError("The proxy address has no host. Use http://proxy.example.com:8080.")
    if typed and (p.path not in ("", "/") or p.query):
        raise ProxyError("The proxy address is just http://host:port, without a path.")
    host = f"[{p.hostname}]" if ":" in p.hostname else p.hostname
    auth = ""
    if p.username is not None:
        auth = p.username + (f":{p.password}" if p.password is not None else "") + "@"
    # gRPC connects to the proxy in plain HTTP; https:// here is what Windows calls the proxy for https traffic.
    if port is None:
        port = 443 if scheme == "https" else 80
    return f"http://{auth}{host}:{port}"


def target_host(address: str) -> Optional[str]:
    """The host of a gRPC target (host:port, [v6]:port, dns:///host:port, ipv4:a.b.c.d:port), or None for unix sockets."""
    a = (address or "").strip()
    low = a.lower()
    if low.startswith(("unix:", "unix-abstract:", "vsock:")):
        return None
    for prefix in ("dns:", "ipv4:", "ipv6:"):
        if low.startswith(prefix):
            a = a[len(prefix):]
            if a.startswith("//"):
                a = a[2:].split("/", 1)[1] if "/" in a[2:] else ""
            a = a.split(",", 1)[0]
            break
    if a.startswith("["):
        return a[1:a.index("]")] if "]" in a else a[1:]
    if a.count(":") > 1:  # a bare IPv6 address
        return a
    return a.rsplit(":", 1)[0] if ":" in a else a


def _port_of(address: str) -> Optional[int]:
    m = re.search(r":(\d+)$", (address or "").strip())
    return int(m.group(1)) if m else None


def is_loopback(host: str) -> bool:
    h = host.lower().rstrip(".")
    if h == "localhost" or h.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(h).is_loopback
    except ValueError:
        return False


def bypassed(host: str, port: Optional[int], no_proxy: str) -> bool:
    """Whether no_proxy (comma or space separated: *, host, .domain, *.domain, IP, CIDR, host:port) covers host."""
    h = host.lower().rstrip(".")
    try:
        ip = ipaddress.ip_address(h)
    except ValueError:
        ip = None
    for raw in re.split(r"[,\s]+", no_proxy or ""):
        e = raw.strip().lower()
        if not e:
            continue
        if e == "*":
            return True
        want_port = None
        m = re.match(r"^(\[[^\]]+\]|[^:]+):(\d+)$", e)
        if m:
            e, want_port = m.group(1), int(m.group(2))
        e = e.strip("[]")
        if want_port is not None and port is not None and want_port != port:
            continue
        if ip is not None and "/" in e:
            try:
                if ip in ipaddress.ip_network(e, strict=False):
                    return True
            except ValueError:
                pass
            continue
        if e.startswith("*."):
            e = e[1:]
        if e.startswith("."):
            if h.endswith(e) or h == e[1:]:
                return True
            continue
        if h == e or h.endswith("." + e):
            return True
    return False


def _env(env: Mapping[str, str], names: Tuple[str, ...]) -> Tuple[Optional[str], Optional[str]]:
    for n in names:
        for k in (n, n.upper()):
            v = env.get(k)
            if v and v.strip():
                return k, v.strip()
    return None, None


def choose(address: str, typed: Optional[str] = None, *, env: Optional[Mapping[str, str]] = None,
           system: Optional[Callable[[], Dict[str, str]]] = None,
           system_bypass: Optional[Callable[[str], bool]] = None) -> Choice:
    """The proxy for a call to `address`. `env`, `system` and `system_bypass` are for tests."""
    env = os.environ if env is None else env
    typed = (typed or "").strip()
    if typed.lower() in DIRECT_WORDS:
        return Choice(None, "direct option")
    host = target_host(address)
    if typed:
        if host is None:
            raise ProxyError("A Unix socket address cannot be reached through a proxy.")
        return Choice(normalize(typed, typed=True), "option")
    if host is None or not host or is_loopback(host):
        return Choice(None, "loopback")
    port = _port_of(address)
    name, value = _env(env, _ENV_PROXY)
    if value:
        _, no = _env(env, _ENV_NO_PROXY)
        if no and bypassed(host, port, no):
            return Choice(None, "no_proxy")
        try:
            return Choice(normalize(value, typed=False), "environment")
        except ProxyError:
            return Choice(None, "none")
    try:
        found = (system or urllib.request.getproxies)() or {}
    except Exception:
        found = {}
    value = found.get("https") or found.get("http")
    if not value:
        return Choice(None, "none")
    if found.get("no") and bypassed(host, port, found["no"]):
        return Choice(None, "no_proxy")
    try:
        if (system_bypass or urllib.request.proxy_bypass)(host):
            return Choice(None, "no_proxy")
    except Exception:
        pass
    try:
        return Choice(normalize(value, typed=False), "system")
    except ProxyError:
        return Choice(None, "none")


def channel_options(choice: Choice) -> List[Tuple[str, object]]:
    """gRPC channel options for the choice: always explicit, so gRPC does not read the environment again."""
    if choice.url:
        return [("grpc.http_proxy", choice.url)]
    return [("grpc.enable_http_proxy", 0)]


def describe(choice: Choice) -> str:
    """One line for the call's start event and for connection errors."""
    if choice.url:
        where = {"option": "set in Options", "environment": "from the environment", "system": "the system proxy"}.get(choice.source, choice.source)
        return f"through the proxy {choice.shown} ({where})"
    return {
        "direct option": "directly (no proxy, set in Options)",
        "loopback": "directly (a local address)",
        "no_proxy": "directly (the address is in the no-proxy list)",
    }.get(choice.source, "directly (no proxy is set)")
