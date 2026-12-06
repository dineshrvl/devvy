"""HTTP proxy for the Studio HTTP Client, so requests are not limited by browser CORS rules.

One route, POST /http/send. The original contract (method, url, headers, body, body_base64,
timeout, follow_redirects -> status, status_text, http_version, url, headers, body, elapsed_ms,
size, truncated, redirects) is unchanged; everything added since is optional on the way in and
additive on the way out: multipart parts with files, redirect limit, TLS verification toggle,
phase timings, the redirect chain, TLS session details and the remote address.
"""
import asyncio
import base64
import ipaddress
import re
import time
from typing import Dict, List, Optional
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/http")

_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
# Any other RFC 9110 token (PROPFIND, PURGE, QUERY, ...) is passed through as a custom method.
_METHOD_TOKEN = re.compile(r"^[A-Z][A-Z0-9_-]{0,23}$")
_BLOCKED_METHODS = {"CONNECT"}
_MAX_BODY = 25 * 1024 * 1024  # response bodies above this are cut off
_MAX_UPLOAD = 100 * 1024 * 1024  # request bodies above this are refused
# Headers the proxy must set itself; forwarding the browser's values would corrupt the request.
_SKIP_REQUEST_HEADERS = {"host", "content-length", "connection", "transfer-encoding", "accept-encoding"}


class Part(BaseModel):
    """One multipart/form-data part: a text field (`value`) or a file (`data_base64`)."""
    name: str
    value: Optional[str] = None
    filename: Optional[str] = None
    content_type: Optional[str] = None
    data_base64: Optional[str] = None


class SendRequest(BaseModel):
    method: str = "GET"
    url: str
    headers: Dict[str, str] = Field(default_factory=dict)
    body: Optional[str] = None
    # When set, `body` is base64 and is sent as raw bytes.
    body_base64: bool = False
    # When set, the body is built as multipart/form-data from these parts and `body` is ignored.
    multipart: Optional[List[Part]] = None
    timeout: float = Field(default=30, gt=0, le=300)
    follow_redirects: bool = True
    max_redirects: int = Field(default=20, ge=0, le=50)
    # Off accepts self-signed, expired and wrong-host certificates.
    verify_tls: bool = True


class _Trace:
    """Collects httpcore trace events so the phases of the final hop can be timed."""

    def __init__(self) -> None:
        self.marks: Dict[str, float] = {}
        self.connections = 0

    async def __call__(self, name: str, info: dict) -> None:
        now = time.perf_counter()
        if name == "connection.connect_tcp.started":
            self.connections += 1
        # Later hops overwrite earlier ones: the breakdown describes the last request sent.
        if name.endswith("send_request_headers.started"):
            for k in [k for k in self.marks if "connect_tcp" not in k and "start_tls" not in k]:
                del self.marks[k]
            self.marks["send.started"] = now
        elif name.endswith("send_request_headers.complete"):
            self.marks["send.complete"] = now
        elif name.endswith("send_request_body.complete"):
            self.marks["send.complete"] = now
        elif name.endswith("receive_response_headers.complete"):
            self.marks["headers.complete"] = now
        elif name.startswith("connection."):
            self.marks[name] = now

    def span(self, a: str, b: str) -> Optional[float]:
        if a in self.marks and b in self.marks and self.marks[b] >= self.marks[a]:
            return round((self.marks[b] - self.marks[a]) * 1000, 1)
        return None


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        return False


async def _dns_ms(host: str, port: int) -> Optional[float]:
    """Time one name lookup. A separate lookup from the one the connection makes."""
    if not host or _is_ip(host):
        return None
    started = time.perf_counter()
    try:
        await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host, port), timeout=10)
    except Exception:
        return None
    return round((time.perf_counter() - started) * 1000, 1)


def _name(seq) -> str:
    """Flatten an ssl getpeercert() subject/issuer into 'CN=..., O=...'."""
    short = {"commonName": "CN", "organizationName": "O", "organizationalUnitName": "OU", "countryName": "C",
             "stateOrProvinceName": "ST", "localityName": "L"}
    return ", ".join(f"{short.get(k, k)}={v}" for rdn in seq or () for k, v in rdn)


def _tls_info(resp: httpx.Response) -> Optional[dict]:
    stream = resp.extensions.get("network_stream")
    if stream is None:
        return None
    try:
        ssl_obj = stream.get_extra_info("ssl_object")
    except Exception:
        ssl_obj = None
    if ssl_obj is None:
        return None
    info: dict = {"version": ssl_obj.version()}
    cipher = ssl_obj.cipher()
    if cipher:
        info["cipher"] = cipher[0]
    try:
        info["alpn"] = ssl_obj.selected_alpn_protocol()
        cert = ssl_obj.getpeercert()  # empty when verification is off
    except Exception:
        cert = None
    if cert:
        info["subject"] = _name(cert.get("subject"))
        info["issuer"] = _name(cert.get("issuer"))
        info["valid_from"] = cert.get("notBefore")
        info["valid_to"] = cert.get("notAfter")
        info["alt_names"] = [v for _, v in cert.get("subjectAltName", ())][:50]
    return info


def _remote(resp: httpx.Response) -> Optional[str]:
    stream = resp.extensions.get("network_stream")
    try:
        addr = stream.get_extra_info("server_addr") if stream is not None else None
    except Exception:
        addr = None
    return f"{addr[0]}:{addr[1]}" if addr else None


def _decode(data: str, what: str) -> bytes:
    try:
        return base64.b64decode(data, validate=False)
    except Exception:
        raise HTTPException(status_code=400, detail=f"{what} is not valid base64.")


@router.post("/send")
async def send(req: SendRequest):
    method = req.method.strip().upper()
    if method in _BLOCKED_METHODS or (method not in _METHODS and not _METHOD_TOKEN.match(method)):
        raise HTTPException(status_code=400, detail=f"Unsupported method: {req.method}")
    url = req.url.strip()
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https"):
        raise HTTPException(status_code=400, detail="Only http and https URLs can be requested.")
    if not parts.netloc:
        raise HTTPException(status_code=400, detail="The URL has no host.")

    headers = {k: v for k, v in req.headers.items() if k.strip() and k.strip().lower() not in _SKIP_REQUEST_HEADERS}
    content = None
    files = None
    sent_bytes = 0
    if method not in ("GET", "HEAD"):
        if req.multipart is not None:
            # httpx writes the boundary, so a Content-Type set by the caller must not survive.
            headers = {k: v for k, v in headers.items() if k.strip().lower() != "content-type"}
            files = []
            for p in req.multipart:
                if not p.name:
                    continue
                if p.data_base64 is not None:
                    data = _decode(p.data_base64, f'The file for "{p.name}"')
                    sent_bytes += len(data)
                    files.append((p.name, (p.filename or "file", data, p.content_type or "application/octet-stream")))
                else:
                    value = (p.value or "").encode("utf-8")
                    sent_bytes += len(value)
                    files.append((p.name, (None, value, p.content_type) if p.content_type else (None, value)))
            if not files:
                files, content = None, b""
        elif req.body is not None and req.body != "":
            content = _decode(req.body, "The body") if req.body_base64 else req.body.encode("utf-8")
            sent_bytes = len(content)
        if sent_bytes > _MAX_UPLOAD:
            raise HTTPException(status_code=413, detail="The request body is larger than 100 MB.")

    trace = _Trace()
    try:
        port = parts.port or (443 if parts.scheme.lower() == "https" else 80)
    except ValueError:
        raise HTTPException(status_code=400, detail="The port in the URL is not valid.")
    dns = await _dns_ms(parts.hostname or "", port)

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=req.timeout, follow_redirects=req.follow_redirects,
                                     max_redirects=req.max_redirects, verify=req.verify_tls) as client:
            async with client.stream(method, url, headers=headers, content=content, files=files,
                                     extensions={"trace": trace}) as resp:
                first_byte = time.perf_counter()
                tls = _tls_info(resp)
                remote = _remote(resp)
                chunks, size, truncated = [], 0, False
                async for chunk in resp.aiter_bytes():
                    size += len(chunk)
                    if size > _MAX_BODY:
                        truncated = True
                        chunks.append(chunk[: len(chunk) - (size - _MAX_BODY)])
                        size = _MAX_BODY
                        break
                    chunks.append(chunk)
                body = b"".join(chunks)
                done = time.perf_counter()
                elapsed = (done - started) * 1000
                wait = trace.span("send.complete", "headers.complete")
                timing = {
                    "dns_ms": dns,
                    "connect_ms": trace.span("connection.connect_tcp.started", "connection.connect_tcp.complete"),
                    "tls_ms": trace.span("connection.start_tls.started", "connection.start_tls.complete"),
                    "send_ms": trace.span("send.started", "send.complete"),
                    "wait_ms": wait,
                    "download_ms": round((done - first_byte) * 1000, 1),
                    "total_ms": round(elapsed, 1),
                    "connections": trace.connections,
                }
                chain = [{"status": h.status_code, "status_text": h.reason_phrase, "url": str(h.url),
                          "location": h.headers.get("location", ""),
                          "elapsed_ms": round(h.elapsed.total_seconds() * 1000, 1) if h.is_closed else None}
                         for h in resp.history]
                return {
                    "status": resp.status_code,
                    "status_text": resp.reason_phrase,
                    "http_version": resp.http_version,
                    "url": str(resp.url),
                    "headers": [[k, v] for k, v in resp.headers.multi_items()],
                    "body": base64.b64encode(body).decode("ascii"),
                    "elapsed_ms": round(elapsed, 1),
                    "size": len(body),
                    "truncated": truncated,
                    "redirects": len(resp.history),
                    # Additions
                    "timing": timing,
                    "chain": chain,
                    "tls": tls,
                    "tls_verified": req.verify_tls if parts.scheme.lower() == "https" or tls else None,
                    "remote_address": remote,
                    "wire_size": resp.num_bytes_downloaded,
                    "request": {"method": resp.request.method, "url": str(resp.request.url),
                                "headers": [[k, v] for k, v in resp.request.headers.multi_items()], "body_size": sent_bytes},
                }
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail=f"No response within {req.timeout:g} seconds.")
    except httpx.TooManyRedirects:
        raise HTTPException(status_code=502, detail=f"More than {req.max_redirects} redirects.")
    except httpx.InvalidURL as e:
        raise HTTPException(status_code=400, detail=f"Invalid URL: {e}")
    except httpx.ConnectError as e:
        msg = str(e) or type(e).__name__
        if "CERTIFICATE_VERIFY_FAILED" in msg or "certificate" in msg.lower():
            raise HTTPException(status_code=502, detail=f"The server's TLS certificate could not be verified: {msg}. "
                                                        "Turn off certificate verification in Settings to send anyway.")
        raise HTTPException(status_code=502, detail=f"Could not connect: {msg}")
    except httpx.HTTPError as e:
        raise HTTPException(status_code=502, detail=f"Request failed: {e or type(e).__name__}")
