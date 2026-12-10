"""Network diagnostics from this computer, for the Network Diagnostics screen.

POST /api/studio/net/ping        {host, count, family}       run the system ping, answer its output
POST /api/studio/net/traceroute  {host, maxHops, family}     run traceroute (tracert on Windows)
POST /api/studio/net/dns         {name, type, server}        DNS lookup (dnspython, else the system resolver)
POST /api/studio/net/tcp         {host, port, timeout}       can a TCP connection be opened, and how fast
POST /api/studio/net/tls         {host, port, sni}           the server's TLS certificate and handshake
GET  /api/studio/net/interfaces                              this computer's network interfaces
POST /api/studio/net/curl        {urls, repeats, method, ...} time URLs with curl's -w variables (HTTP Timing)

These reach other machines from the user's computer, so they exist only on the local engine, for the
desktop app and VS Code: public_guard.py lists "net" in NEVER_PUBLIC, and every route refuses when
DEVVY_PUBLIC=1 all the same, on a remote runner, and for websites paired with the engine.

Safety: hosts must be a hostname (RFC 1123 labels) or an IP address, never starting with "-", so
they cannot be read as options. Programs are started with an argument list, never through a shell.
Every call has a time limit, and calls are rate limited.
"""
from __future__ import annotations

import ipaddress
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from ratelimit import Limiter

from .exec_routes import refuse_public

router = APIRouter(prefix="/net", tags=["studio-net"])

_LABEL = re.compile(r"^(?!-)[A-Za-z0-9_-]{1,63}(?<!-)$")
DNS_TYPES = ("A", "AAAA", "CNAME", "MX", "NS", "TXT", "SOA", "PTR", "SRV", "CAA", "DS", "DNSKEY", "HTTPS", "SVCB", "TLSA", "NAPTR")
MAX_OUTPUT = 256 * 1024

# Per kind of check: probes that send many packets are limited more tightly.
_limits = {"ping": Limiter(20, 60), "traceroute": Limiter(6, 60), "dns": Limiter(120, 60), "tcp": Limiter(120, 60),
           "tls": Limiter(60, 60), "interfaces": Limiter(60, 60),
           "curl": Limiter(20, 60)}


def check_host(host: str) -> str:
    """An IP address or a hostname, else a 400. Never returns a value that starts with '-'."""
    h = (host or "").strip()
    if h.startswith("[") and h.endswith("]"):
        h = h[1:-1]
    if not h:
        raise HTTPException(400, "Enter a host name or IP address.")
    try:
        return str(ipaddress.ip_address(h.split("%", 1)[0]))
    except ValueError:
        pass
    name = h[:-1] if h.endswith(".") else h
    if len(name) > 253 or not all(_LABEL.match(p) for p in name.split(".")):
        raise HTTPException(400, f"'{host[:80]}' is not a valid host name or IP address.")
    return name


def _gate(kind: str, request: Request) -> None:
    """Desktop app and VS Code only: not the public server, not a remote runner, not a paired website
    (a web page must not use this computer to probe its network)."""
    refuse_public()
    if os.environ.get("DEVVY_ENGINE_REMOTE") == "1":
        raise HTTPException(404, "Not found")
    if request.scope.get("devvy_auth") == "pair":
        raise HTTPException(403, "Network diagnostics work in the Devvy desktop app and the VS Code extension, not from a website.")
    wait = _limits[kind].hit("local")
    if wait is not None:
        raise HTTPException(429, f"Too many {kind} checks in a minute. Try again in {wait} s.")


def _run(args: List[str], timeout: float) -> Dict[str, Any]:
    """Run a program with an argument list (no shell). Times out cleanly."""
    exe = shutil.which(args[0])
    if not exe:
        raise HTTPException(501, f"'{args[0]}' is not installed on this computer.")
    t0 = time.monotonic()
    try:
        p = subprocess.run([exe, *args[1:]], capture_output=True, timeout=timeout, shell=False, stdin=subprocess.DEVNULL)
        out, err, code, timed_out = p.stdout, p.stderr, p.returncode, False
    except subprocess.TimeoutExpired as e:
        out, err, code, timed_out = e.stdout or b"", e.stderr or b"", None, True
    dec = lambda b: (b or b"")[:MAX_OUTPUT].decode("utf-8", "replace")  # noqa: E731
    return {"command": " ".join(args), "stdout": dec(out), "stderr": dec(err), "exitCode": code, "timedOut": timed_out,
            "durationMs": round((time.monotonic() - t0) * 1000)}


def _win() -> bool:
    return sys.platform.startswith("win")


def _mac() -> bool:
    return sys.platform == "darwin"


class PingReq(BaseModel):
    host: str = Field(max_length=300)
    count: int = Field(4, ge=1, le=50)
    family: str = Field("any", pattern="^(any|4|6)$")


def ping_args(host: str, count: int, family: str) -> List[str]:
    if _win():
        return ["ping", "-n", str(count), "-w", "2000", *(["-4"] if family == "4" else ["-6"] if family == "6" else []), host]
    if _mac():
        prog = "ping6" if family == "6" else "ping"
        return [prog, "-c", str(count), host]
    return ["ping", "-c", str(count), "-W", "2", *(["-4"] if family == "4" else ["-6"] if family == "6" else []), host]


@router.post("/ping")
async def ping(req: PingReq, request: Request):
    _gate("ping", request)
    host = check_host(req.host)
    return await run_in_threadpool(_run, ping_args(host, req.count, req.family), req.count * 3 + 5)


class TraceReq(BaseModel):
    host: str = Field(max_length=300)
    maxHops: int = Field(30, ge=1, le=64)
    family: str = Field("any", pattern="^(any|4|6)$")


def traceroute_args(host: str, hops: int, family: str) -> List[str]:
    fam = ["-4"] if family == "4" else ["-6"] if family == "6" else []
    if _win():
        return ["tracert", "-h", str(hops), "-w", "2000", *fam, host]
    if _mac() and family == "6":
        return ["traceroute6", "-m", str(hops), "-w", "2", host]
    if _mac():
        return ["traceroute", "-m", str(hops), "-q", "3", "-w", "2", host]
    return ["traceroute", *fam, "-m", str(hops), "-q", "3", "-w", "2", host]


@router.post("/traceroute")
async def traceroute(req: TraceReq, request: Request):
    _gate("traceroute", request)
    host = check_host(req.host)
    return await run_in_threadpool(_run, traceroute_args(host, req.maxHops, req.family), req.maxHops * 3 * 2 + 10)


class DnsReq(BaseModel):
    name: str = Field(max_length=300)
    type: str = "A"
    server: Optional[str] = Field(None, max_length=64)


def dns_lookup(name: str, rtype: str, server: Optional[str]) -> Dict[str, Any]:
    rtype = rtype.upper()
    if rtype not in DNS_TYPES:
        raise HTTPException(400, f"Record type must be one of {', '.join(DNS_TYPES)}.")
    if rtype == "PTR":
        try:
            ip = ipaddress.ip_address(name.strip())
            name = ip.reverse_pointer
        except ValueError:
            name = check_host(name)
    else:
        name = check_host(name)
    srv = None
    if server and server.strip():
        try:
            srv = str(ipaddress.ip_address(server.strip()))
        except ValueError:
            raise HTTPException(400, "The DNS server must be an IP address.")
    t0 = time.monotonic()
    try:
        import dns.exception
        import dns.resolver
    except ImportError:
        if rtype not in ("A", "AAAA") or srv:
            raise HTTPException(501, "Only A and AAAA lookups through the system resolver are available on this computer.")
        fam = socket.AF_INET if rtype == "A" else socket.AF_INET6
        try:
            infos = socket.getaddrinfo(name, None, fam, socket.SOCK_STREAM)
        except socket.gaierror as e:
            return {"name": name, "type": rtype, "answers": [], "error": str(e), "server": "system resolver", "durationMs": round((time.monotonic() - t0) * 1000)}
        addrs = sorted({i[4][0] for i in infos})
        return {"name": name, "type": rtype, "server": "system resolver", "answers": [{"name": name, "type": rtype, "ttl": None, "value": a} for a in addrs],
                "durationMs": round((time.monotonic() - t0) * 1000)}
    r = dns.resolver.Resolver(configure=srv is None)
    if srv:
        r.nameservers = [srv]
    r.lifetime = 8.0
    used = srv or (r.nameservers[0] if r.nameservers else "system resolver")
    try:
        ans = r.resolve(name, rtype, raise_on_no_answer=False)
    except dns.resolver.NXDOMAIN:
        return {"name": name, "type": rtype, "server": str(used), "answers": [], "error": "No such domain (NXDOMAIN)", "durationMs": round((time.monotonic() - t0) * 1000)}
    except dns.exception.Timeout:
        return {"name": name, "type": rtype, "server": str(used), "answers": [], "error": "Timed out", "durationMs": round((time.monotonic() - t0) * 1000)}
    except dns.exception.DNSException as e:
        return {"name": name, "type": rtype, "server": str(used), "answers": [], "error": str(e) or type(e).__name__, "durationMs": round((time.monotonic() - t0) * 1000)}
    rows = []
    if ans.rrset is not None:
        for rd in ans.rrset:
            rows.append({"name": str(ans.rrset.name), "type": rtype, "ttl": ans.rrset.ttl, "value": rd.to_text()})
    out: Dict[str, Any] = {"name": name, "type": rtype, "server": str(used), "answers": rows, "durationMs": round((time.monotonic() - t0) * 1000)}
    if not rows:
        out["error"] = "No records of this type"
    if ans.canonical_name and str(ans.canonical_name).rstrip(".") != name.rstrip("."):
        out["canonicalName"] = str(ans.canonical_name)
    return out


@router.post("/dns")
async def dns_route(req: DnsReq, request: Request):
    _gate("dns", request)
    return await run_in_threadpool(dns_lookup, req.name, req.type, req.server)


class TcpReq(BaseModel):
    host: str = Field(max_length=300)
    port: int = Field(ge=1, le=65535)
    timeout: float = Field(5.0, gt=0, le=30)


def tcp_check(host: str, port: int, timeout: float) -> Dict[str, Any]:
    t0 = time.monotonic()
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        return {"host": host, "port": port, "open": False, "error": f"Name not resolved: {e}"}
    dns_ms = (time.monotonic() - t0) * 1000
    tried = []
    for fam, st, proto, _, addr in infos[:4]:
        s = socket.socket(fam, st, proto)
        s.settimeout(timeout)
        t1 = time.monotonic()
        try:
            s.connect(addr)
            return {"host": host, "port": port, "open": True, "address": addr[0], "connectMs": round((time.monotonic() - t1) * 1000, 2),
                    "dnsMs": round(dns_ms, 2), "tried": tried}
        except socket.timeout:
            tried.append({"address": addr[0], "error": "Timed out (filtered, or the host is down)"})
        except ConnectionRefusedError:
            tried.append({"address": addr[0], "error": "Refused (the host is up; nothing listens on this port)"})
        except OSError as e:
            tried.append({"address": addr[0], "error": e.strerror or str(e)})
        finally:
            s.close()
    return {"host": host, "port": port, "open": False, "dnsMs": round(dns_ms, 2), "tried": tried, "error": tried[-1]["error"] if tried else "No address"}


@router.post("/tcp")
async def tcp_route(req: TcpReq, request: Request):
    _gate("tcp", request)
    host = check_host(req.host)
    return await run_in_threadpool(tcp_check, host, req.port, req.timeout)


class TlsReq(BaseModel):
    host: str = Field(max_length=300)
    port: int = Field(443, ge=1, le=65535)
    sni: Optional[str] = Field(None, max_length=300)


def describe_cert(der: bytes) -> Dict[str, Any]:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa

    c = x509.load_der_x509_certificate(der)
    try:
        san = c.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        names = [str(v) for v in san.get_values_for_type(x509.DNSName)] + [str(v) for v in san.get_values_for_type(x509.IPAddress)]
    except x509.ExtensionNotFound:
        names = []
    key = c.public_key()
    if isinstance(key, rsa.RSAPublicKey):
        kd = f"RSA {key.key_size} bits"
    elif isinstance(key, ec.EllipticCurvePublicKey):
        kd = f"EC {key.curve.name}"
    elif isinstance(key, ed25519.Ed25519PublicKey):
        kd = "Ed25519"
    else:
        kd = type(key).__name__
    nb, na = c.not_valid_before_utc, c.not_valid_after_utc
    return {"subject": c.subject.rfc4514_string(), "issuer": c.issuer.rfc4514_string(), "serial": format(c.serial_number, "x"),
            "notBefore": nb.isoformat(), "notAfter": na.isoformat(), "daysLeft": int((na.timestamp() - time.time()) // 86400),
            "names": names, "key": kd, "signature": getattr(c.signature_algorithm_oid, "_name", c.signature_algorithm_oid.dotted_string),
            "sha256": c.fingerprint(hashes.SHA256()).hex(":").upper(), "selfSigned": c.issuer == c.subject}


def tls_check(host: str, port: int, sni: Optional[str]) -> Dict[str, Any]:
    server_name = sni or (None if _is_ip(host) else host)

    def handshake(verify: bool):
        ctx = ssl.create_default_context()
        if not verify:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        t0 = time.monotonic()
        with socket.create_connection((host, port), timeout=8) as raw:
            t1 = time.monotonic()
            with ctx.wrap_socket(raw, server_hostname=server_name) as s:
                t2 = time.monotonic()
                chain = []
                getter = getattr(s, "get_unverified_chain", None)
                if getter:
                    try:
                        chain = [c for c in (getter() or []) if isinstance(c, bytes)]
                    except Exception:  # pragma: no cover - depends on the Python build
                        chain = []
                return {"der": s.getpeercert(binary_form=True), "chain": chain, "version": s.version(), "cipher": s.cipher()[0] if s.cipher() else None,
                        "alpn": s.selected_alpn_protocol(), "address": raw.getpeername()[0], "connectMs": round((t1 - t0) * 1000, 2),
                        "handshakeMs": round((t2 - t1) * 1000, 2)}

    verify_error = None
    try:
        h = handshake(True)
    except ssl.SSLCertVerificationError as e:
        verify_error = e.verify_message or str(e)
        try:
            h = handshake(False)
        except (OSError, ssl.SSLError) as e2:
            return {"host": host, "port": port, "error": str(e2), "verified": False, "verifyError": verify_error}
    except (OSError, ssl.SSLError) as e:
        return {"host": host, "port": port, "error": getattr(e, "strerror", None) or str(e)}
    if not h["der"]:
        return {"host": host, "port": port, "error": "The server sent no certificate"}
    leaf = describe_cert(h["der"])
    chain = []
    for der in h["chain"][1:6]:
        try:
            chain.append(describe_cert(der))
        except Exception:  # pragma: no cover - malformed chain certificate
            pass
    return {"host": host, "port": port, "sni": server_name, "verified": verify_error is None, "verifyError": verify_error,
            "protocol": h["version"], "cipher": h["cipher"], "alpn": h["alpn"], "address": h["address"],
            "connectMs": h["connectMs"], "handshakeMs": h["handshakeMs"], "certificate": leaf, "chain": chain}


def _is_ip(h: str) -> bool:
    try:
        ipaddress.ip_address(h)
        return True
    except ValueError:
        return False


@router.post("/tls")
async def tls_route(req: TlsReq, request: Request):
    _gate("tls", request)
    host = check_host(req.host)
    sni = check_host(req.sni) if req.sni and req.sni.strip() else None
    return await run_in_threadpool(tls_check, host, req.port, sni)


def list_interfaces() -> List[Dict[str, Any]]:
    try:
        import psutil  # type: ignore
    except ImportError:
        psutil = None
    if psutil is not None:
        stats = psutil.net_if_stats()
        out = []
        for name, addrs in psutil.net_if_addrs().items():
            st = stats.get(name)
            out.append({"name": name, "up": bool(st and st.isup), "mtu": st.mtu if st else None, "speedMbps": (st.speed or None) if st else None,
                        "mac": next((a.address for a in addrs if a.family == getattr(psutil, "AF_LINK", -1)), None),
                        "addresses": [f"{a.address}/{_prefix(a.netmask)}" if a.netmask else a.address for a in addrs if a.family in (socket.AF_INET, socket.AF_INET6)]})
        return out
    if sys.platform.startswith("linux") and shutil.which("ip"):
        r = _run(["ip", "-j", "address", "show"], 5)
        try:
            data = json.loads(r["stdout"] or "[]")
        except ValueError:
            data = []
        return [{"name": d.get("ifname"), "up": "UP" in (d.get("flags") or []), "mtu": d.get("mtu"), "speedMbps": None, "mac": d.get("address"),
                 "addresses": [f"{a.get('local')}/{a.get('prefixlen')}" for a in d.get("addr_info", [])]} for d in data]
    return [{"name": name, "up": None, "mtu": None, "speedMbps": None, "mac": None, "addresses": []} for _, name in socket.if_nameindex()]


def _prefix(mask: str) -> Any:
    try:
        return ipaddress.ip_network(f"0.0.0.0/{mask}").prefixlen if "." in mask else bin(int(ipaddress.IPv6Address(mask))).count("1")
    except ValueError:
        return mask


@router.get("/interfaces")
async def interfaces(request: Request):
    _gate("interfaces", request)
    return {"interfaces": await run_in_threadpool(list_interfaces)}


# ---------- HTTP timing with curl (HTTP Timing screen, studio/src/tools/network/http-timing.ts) ----------

# The -w variables, one "name=value" line each and a blank line after the run: the same template as
# studio/src/tools/network/_curlTiming.ts (LINE_TEMPLATE), which reads the output. All exist in curl 7.52+.
CURL_VARS = ("url_effective", "http_code", "http_version", "scheme", "remote_ip", "remote_port", "num_connects", "num_redirects",
             "time_namelookup", "time_connect", "time_appconnect", "time_pretransfer", "time_redirect", "time_starttransfer", "time_total",
             "size_download", "size_header", "size_request", "speed_download", "content_type")
CURL_TEMPLATE = "\\n".join(f"{v}=%{{{v}}}" for v in CURL_VARS) + "\\n\\n"
CURL_BUDGET_S = 300  # all runs of one request together
_BAD_URL = re.compile(r"[\s\"'`\\<>\x00-\x1f\x7f]")
_curl_version: Optional[str] = None


def check_url(url: str) -> str:
    """An http(s) URL whose host passes check_host, with no spaces, quotes or control characters, else a 400."""
    u = (url or "").strip()
    if not re.match(r"^https?://", u, re.I) or len(u) > 2000 or _BAD_URL.search(u):
        raise HTTPException(400, f"'{u[:80]}' is not an http:// or https:// URL.")
    try:
        host = urlsplit(u).hostname
    except ValueError:
        host = None
    if not host:
        raise HTTPException(400, f"'{u[:80]}' has no host.")
    check_host(host)
    return u


def curl_args(url: str, method: str, follow: bool, http: str, max_time: float) -> List[str]:
    """curl's arguments, no shell: -q first (no .curlrc), only http and https (also when redirected), the URL via --url."""
    args = ["curl", "-q", "-s", "-S", "-o", os.devnull, "--proto", "=http,https", "--proto-redir", "=http,https"]
    if method == "HEAD":
        args.append("-I")
    if follow:
        args += ["-L", "--max-redirs", "10"]
    if http != "default":
        args.append({"1.1": "--http1.1", "2": "--http2", "3": "--http3"}[http])
    args += ["--max-time", f"{max_time:g}", "--connect-timeout", f"{min(max_time, 15):g}", "-w", CURL_TEMPLATE, "--url", url]
    return args


def curl_version() -> str:
    global _curl_version
    if _curl_version is None:
        r = _run(["curl", "--version"], 10)
        first = (r["stdout"].splitlines() or ["curl"])[0].split()
        _curl_version = first[1] if len(first) > 1 else "unknown"
    return _curl_version


class CurlReq(BaseModel):
    urls: List[str] = Field(min_length=1, max_length=5)
    repeats: int = Field(10, ge=1, le=50)
    method: str = Field("GET", pattern="^(GET|HEAD)$")
    follow: bool = True
    http: str = Field("default", pattern=r"^(default|1\.1|2|3)$")
    maxTime: float = Field(30, ge=1, le=120)


def curl_runs(urls: List[str], req: CurlReq) -> Dict[str, Any]:
    """Each URL in turn, `repeats` times (interleaved, so every URL sees the same conditions), one curl each: a new connection per run."""
    version = curl_version()
    t0, runs, stopped = time.monotonic(), [], None
    for _ in range(req.repeats):
        for url in urls:
            if time.monotonic() - t0 > CURL_BUDGET_S:
                stopped = f"Stopped after {CURL_BUDGET_S} s with {len(runs)} runs done."
                break
            r = _run(curl_args(url, req.method, req.follow, req.http, req.maxTime), req.maxTime + 5)
            runs.append({"url": url, "output": r["stdout"], "stderr": r["stderr"][:2000], "exitCode": r["exitCode"], "timedOut": r["timedOut"]})
        if stopped:
            break
    return {"curlVersion": version, "runs": runs, **({"stopped": stopped} if stopped else {})}


@router.post("/curl")
async def curl(req: CurlReq, request: Request):
    _gate("curl", request)
    urls = [check_url(u) for u in req.urls]
    return await run_in_threadpool(curl_runs, urls, req)
