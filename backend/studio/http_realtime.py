"""WebSocket and Server-Sent Events relay for the Studio REST API Tester.

A browser cannot set request headers on a WebSocket or an EventSource and is bound by CORS, so the
backend holds the upstream connection and relays it over plain HTTP. (The backend's own server has
no WebSocket support installed, which is why the relay is not itself a WebSocket.)

Mounted by http_routes.py, so the routes are served under /api/studio/http/realtime:

    GET  /realtime/engine              what this relay offers; a 404 here means "restart the backend"
    POST /realtime/ws/open             {url, headers, subprotocols, verify_tls, timeout, heartbeat}
                                       -> {id, status, protocol, headers, url}
                                       502 with detail {message, status, headers} when the handshake fails
    GET  /realtime/ws/{id}/events      NDJSON stream, one event per line:
                                         {type:'message', at, kind:'text'|'binary', data, size}
                                         {type:'ping'|'pong', at, size}
                                         {type:'error', at, message}
                                         {type:'closed', at, code, reason}      (always the last line)
                                         {type:'keepalive'}                     (every 15 s of silence)
                                       binary data is base64. Dropping this request closes the upstream socket.
    POST /realtime/ws/{id}/send        {kind:'text'|'binary', data}
    POST /realtime/ws/{id}/ping        {data}
    POST /realtime/ws/{id}/close       {code, reason}
    POST /realtime/sse                 {url, method, headers, body, verify_tls, timeout, last_event_id}
                                       -> NDJSON stream: {type:'open', ok, status, headers, content_type[, body, message]},
                                          then {type:'event', event, data, id, retry, at} per event,
                                          {type:'retry', retry}, {type:'comment', text},
                                          and last {type:'closed'} or {type:'error', message}

WebSocket sessions live in this process's memory: run the backend with a single worker, or a
follow-up request may reach a worker that does not hold the session. A session nobody is reading
is closed after _IDLE_SECONDS; at most _MAX_SESSIONS are open at once.
"""
import asyncio
import base64
import codecs
import json
import ssl
import time
import uuid
from typing import AsyncIterator, Callable, Dict, List, Optional
from urllib.parse import urlsplit

import aiohttp
import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import outbound

realtime_router = APIRouter(prefix="/realtime")

_MAX_SESSIONS = 32
_IDLE_SECONDS = 120.0  # a session with no reader attached for this long is closed
_KEEPALIVE_SECONDS = 15.0
_MAX_QUEUE = 10_000  # events waiting for a reader
_MAX_MESSAGE = 16 * 1024 * 1024
_MAX_ERROR_BODY = 64 * 1024
_NDJSON = "application/x-ndjson"
_STREAM_HEADERS = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
# Set by the client library for the handshake; a caller's values would break it.
_WS_SKIP_HEADERS = {
    "host", "connection", "upgrade", "content-length", "transfer-encoding",
    "sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol",
    "sec-websocket-extensions", "sec-websocket-accept",
}
_SSE_SKIP_HEADERS = {"host", "content-length", "connection", "transfer-encoding", "accept-encoding"}


def _now_ms() -> int:
    return int(time.time() * 1000)


def _line(event: dict) -> bytes:
    return (json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def _ssl_arg(verify: bool):
    """aiohttp: None = default verification, False = accept any certificate."""
    return None if verify else False


def _plain_error(exc: BaseException, url: str) -> str:
    host = urlsplit(url).netloc or url
    if isinstance(exc, (asyncio.TimeoutError, httpx.TimeoutException)):
        return f"No answer from {host} in time."
    if isinstance(exc, (aiohttp.ClientConnectorCertificateError, ssl.SSLCertVerificationError)):
        return f"The TLS certificate of {host} could not be verified. Turn off Verify TLS certificates for a test server."
    if isinstance(exc, (aiohttp.ClientSSLError, ssl.SSLError)):
        return f"The TLS handshake with {host} failed: {exc}"
    if isinstance(exc, (aiohttp.ClientConnectorError, httpx.ConnectError)):
        text = str(exc)
        if "CERTIFICATE_VERIFY_FAILED" in text:
            return f"The TLS certificate of {host} could not be verified. Turn off Verify TLS certificates for a test server."
        return f"Could not connect to {host}: {text or type(exc).__name__}"
    return f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__


# --------------------------------------------------------------------------------------------
# WebSocket relay
# --------------------------------------------------------------------------------------------

class WsOpenRequest(BaseModel):
    url: str
    headers: Dict[str, str] = Field(default_factory=dict)
    subprotocols: List[str] = Field(default_factory=list)
    verify_tls: bool = True
    timeout: float = Field(default=30, gt=0, le=300)
    # Seconds between pings the relay sends by itself; off when not set.
    heartbeat: Optional[float] = Field(default=None, gt=0, le=3600)


class WsSendRequest(BaseModel):
    kind: str = "text"
    data: str = ""


class WsPingRequest(BaseModel):
    data: str = ""


class WsCloseRequest(BaseModel):
    code: int = Field(default=1000, ge=1000, le=4999)
    reason: str = ""


class _Session:
    def __init__(self, sid: str, http: aiohttp.ClientSession, ws: aiohttp.ClientWebSocketResponse) -> None:
        self.id = sid
        self.http = http
        self.ws = ws
        self.queue: "asyncio.Queue[dict]" = asyncio.Queue()
        self.reader: Optional[asyncio.Task] = None
        self.watchdog: Optional[asyncio.Task] = None
        self.attached = False
        self.detached_at = time.monotonic()
        self.finished = False  # the 'closed' event has been queued
        self.client_close: Optional[asyncio.Event] = None  # set once our own close() has returned
        self.close_reason = ""

    def emit(self, event: dict) -> None:
        if self.finished:
            return
        if self.queue.qsize() >= _MAX_QUEUE and event.get("type") != "closed":
            # Nobody is reading fast enough. Stop rather than grow without limit.
            self.queue.put_nowait({"type": "error", "at": _now_ms(), "message": f"More than {_MAX_QUEUE:,} messages were waiting to be read, so the relay closed the connection."})
            self.queue.put_nowait({"type": "closed", "at": _now_ms(), "code": 1006, "reason": "relay queue full"})
            self.finished = True
            asyncio.ensure_future(self.shutdown())
            return
        if event.get("type") == "closed":
            self.finished = True
        self.queue.put_nowait(event)

    async def shutdown(self) -> None:
        """Close the upstream socket and free everything. Safe to call more than once."""
        _SESSIONS.pop(self.id, None)
        for task in (self.reader, self.watchdog):
            if task and not task.done() and task is not asyncio.current_task():
                task.cancel()
        try:
            if not self.ws.closed:
                await asyncio.wait_for(self.ws.close(), timeout=3)
        except Exception:
            pass
        try:
            await self.http.close()
        except Exception:
            pass


_SESSIONS: Dict[str, _Session] = {}


async def _read_upstream(s: _Session) -> None:
    ws = s.ws
    code: Optional[int] = None
    reason = ""
    try:
        while True:
            msg = await ws.receive()
            t = msg.type
            if t == aiohttp.WSMsgType.TEXT:
                s.emit({"type": "message", "at": _now_ms(), "kind": "text", "data": msg.data, "size": len(msg.data.encode("utf-8"))})
            elif t == aiohttp.WSMsgType.BINARY:
                s.emit({"type": "message", "at": _now_ms(), "kind": "binary", "data": base64.b64encode(msg.data).decode("ascii"), "size": len(msg.data)})
            elif t == aiohttp.WSMsgType.PING:
                s.emit({"type": "ping", "at": _now_ms(), "size": len(msg.data or b"")})
                try:
                    await ws.pong(msg.data or b"")
                except Exception:
                    pass
            elif t == aiohttp.WSMsgType.PONG:
                s.emit({"type": "pong", "at": _now_ms(), "size": len(msg.data or b"")})
            elif t == aiohttp.WSMsgType.CLOSE:
                code = msg.data if isinstance(msg.data, int) else None
                reason = msg.extra or ""
                break
            elif t == aiohttp.WSMsgType.ERROR:
                s.emit({"type": "error", "at": _now_ms(), "message": _plain_error(ws.exception() or Exception("connection error"), "the server")})
                code = 1006
                break
            else:  # CLOSING, CLOSED
                break
    except asyncio.CancelledError:
        raise
    except Exception as exc:  # the transport broke under us
        s.emit({"type": "error", "at": _now_ms(), "message": _plain_error(exc, "the server")})
        code = 1006
    if s.client_close is not None:
        try:
            await asyncio.wait_for(s.client_close.wait(), timeout=5)
        except asyncio.TimeoutError:
            pass
    if code is None:
        code = ws.close_code if ws.close_code is not None else 1006
    s.emit({"type": "closed", "at": _now_ms(), "code": code, "reason": reason or s.close_reason})
    # Keep the queue for a reader that has not attached yet; the watchdog frees the session.
    try:
        await s.http.close()
    except Exception:
        pass


async def _watch_idle(s: _Session) -> None:
    while True:
        await asyncio.sleep(min(5.0, _IDLE_SECONDS / 4))
        if not s.attached and time.monotonic() - s.detached_at > _IDLE_SECONDS:
            if not s.finished:
                s.close_reason = "relay idle timeout"
            await s.shutdown()
            return


def _session(sid: str) -> _Session:
    s = _SESSIONS.get(sid)
    if s is None:
        raise HTTPException(status_code=404, detail="This connection is no longer open on the backend.")
    return s


def _ws_url(url: str) -> str:
    url = (url or "").strip()
    parts = urlsplit(url)
    scheme = parts.scheme.lower()
    if scheme in ("http", "https"):
        url = ("ws" if scheme == "http" else "wss") + url[len(parts.scheme):]
        scheme = "ws" if scheme == "http" else "wss"
    if scheme not in ("ws", "wss") or not parts.netloc:
        raise HTTPException(status_code=400, detail="Enter a WebSocket address that starts with ws:// or wss://.")
    return url


@realtime_router.get("/engine")
async def engine() -> dict:
    return {
        "websocket": True, "sse": True, "sessions": len(_SESSIONS), "max_sessions": _MAX_SESSIONS,
        "idle_seconds": _IDLE_SECONDS, "single_worker": True,
    }


@realtime_router.post("/ws/open")
async def ws_open(req: WsOpenRequest, request: Request) -> dict:
    url = _ws_url(req.url)
    restrict = outbound.restricted(request.scope)
    if restrict:
        await outbound.check_url(url)
    if len(_SESSIONS) >= _MAX_SESSIONS:
        raise HTTPException(status_code=429, detail=f"{_MAX_SESSIONS} WebSocket connections are already open through the backend. Disconnect one first.")
    headers = {k: v for k, v in req.headers.items() if k.strip() and k.strip().lower() not in _WS_SKIP_HEADERS}
    protocols = [p.strip() for p in req.subprotocols if p and p.strip()]
    http = aiohttp.ClientSession(connector=outbound.safe_connector()) if restrict else aiohttp.ClientSession()
    try:
        ws = await asyncio.wait_for(
            http.ws_connect(
                url, headers=headers, protocols=protocols, ssl=_ssl_arg(req.verify_tls), heartbeat=req.heartbeat,
                autoping=False, autoclose=True, max_msg_size=_MAX_MESSAGE,
            ),
            timeout=req.timeout,
        )
    except aiohttp.WSServerHandshakeError as exc:
        await http.close()
        status = exc.status
        said = (exc.message or "").strip()
        if status and status != 101:
            message = f"The server refused the WebSocket handshake with HTTP {status}" + (f" ({said})." if said and said != "Invalid response status" else ".")
        else:
            message = f"The WebSocket handshake failed: {said or 'the server sent an invalid answer'}."
        up_headers = [[k, v] for k, v in (exc.headers or {}).items()]
        raise HTTPException(status_code=502, detail={"message": message, "status": status, "headers": up_headers})
    except HTTPException:
        await http.close()
        raise
    except (aiohttp.InvalidURL, ValueError) as exc:
        await http.close()
        raise HTTPException(status_code=400, detail=f"That is not a valid WebSocket address: {exc}")
    except Exception as exc:
        await http.close()
        raise HTTPException(status_code=502, detail={"message": _plain_error(exc, url), "status": None, "headers": []})

    sid = uuid.uuid4().hex
    s = _Session(sid, http, ws)
    _SESSIONS[sid] = s
    s.reader = asyncio.ensure_future(_read_upstream(s))
    s.watchdog = asyncio.ensure_future(_watch_idle(s))
    resp = getattr(ws, "_response", None)
    return {
        "id": sid, "status": getattr(resp, "status", 101), "protocol": ws.protocol or "",
        "headers": [[k, v] for k, v in resp.headers.items()] if resp is not None else [],
        "url": url,
    }


@realtime_router.get("/ws/{sid}/events")
async def ws_events(sid: str) -> StreamingResponse:
    s = _session(sid)
    if s.attached:
        raise HTTPException(status_code=409, detail="Another reader is already attached to this connection.")
    s.attached = True

    async def stream() -> AsyncIterator[bytes]:
        try:
            while True:
                try:
                    event = await asyncio.wait_for(s.queue.get(), timeout=_KEEPALIVE_SECONDS)
                except asyncio.TimeoutError:
                    yield _line({"type": "keepalive"})
                    continue
                yield _line(event)
                if event.get("type") == "closed":
                    break
        finally:
            # Reached on a normal end and when the browser drops the request: either way the
            # upstream socket has no reader left, so close it.
            s.attached = False
            s.detached_at = time.monotonic()
            await asyncio.shield(s.shutdown())

    return StreamingResponse(stream(), media_type=_NDJSON, headers=_STREAM_HEADERS)


def _open_socket(sid: str) -> _Session:
    s = _session(sid)
    if s.finished or s.ws.closed:
        raise HTTPException(status_code=409, detail="The connection is closed.")
    return s


@realtime_router.post("/ws/{sid}/send")
async def ws_send(sid: str, req: WsSendRequest) -> dict:
    s = _open_socket(sid)
    try:
        if req.kind == "binary":
            try:
                raw = base64.b64decode(req.data, validate=True)
            except Exception:
                raise HTTPException(status_code=400, detail="The binary message is not valid base64.")
            await s.ws.send_bytes(raw)
            size = len(raw)
        elif req.kind == "text":
            await s.ws.send_str(req.data)
            size = len(req.data.encode("utf-8"))
        else:
            raise HTTPException(status_code=400, detail="kind must be 'text' or 'binary'.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=409, detail=f"The message could not be sent: {_plain_error(exc, 'the server')}")
    return {"ok": True, "size": size, "at": _now_ms()}


@realtime_router.post("/ws/{sid}/ping")
async def ws_ping(sid: str, req: WsPingRequest) -> dict:
    s = _open_socket(sid)
    payload = req.data.encode("utf-8")
    if len(payload) > 125:
        raise HTTPException(status_code=400, detail="A ping can carry at most 125 bytes.")
    try:
        await s.ws.ping(payload)
    except Exception as exc:
        raise HTTPException(status_code=409, detail=f"The ping could not be sent: {_plain_error(exc, 'the server')}")
    return {"ok": True, "at": _now_ms()}


@realtime_router.post("/ws/{sid}/close")
async def ws_close(sid: str, req: WsCloseRequest) -> dict:
    s = _session(sid)
    if s.finished or s.ws.closed:
        return {"ok": True, "already_closed": True}
    if len(req.reason.encode("utf-8")) > 123:
        raise HTTPException(status_code=400, detail="A close reason can be at most 123 bytes.")
    s.client_close = asyncio.Event()
    try:
        await asyncio.wait_for(s.ws.close(code=req.code, message=req.reason.encode("utf-8")), timeout=10)
    except Exception:
        pass
    finally:
        s.client_close.set()
    return {"ok": True, "code": s.ws.close_code}


# --------------------------------------------------------------------------------------------
# Server-Sent Events
# --------------------------------------------------------------------------------------------

class SseParser:
    """The event stream parser from the WHATWG HTML standard (section 9.2.6), fed decoded text.

    Lines end with CRLF, LF or CR. `data:` lines are joined with a newline; a line starting with
    ':' is a comment; `id:` sets the last event id (ignored when it contains NUL); `retry:` must be
    digits only; an event is dispatched at a blank line and only when it has data.
    """

    def __init__(self, on_event: Callable[[dict], None], on_retry: Callable[[int], None], on_comment: Callable[[str], None]) -> None:
        self._on_event, self._on_retry, self._on_comment = on_event, on_retry, on_comment
        self._buf = ""
        self._skip_lf = False
        self._first = True
        self._data: List[str] = []
        self._event = ""
        self.last_event_id = ""
        self.retry: Optional[int] = None

    def feed(self, chunk: str) -> None:
        if not chunk:
            return
        if self._first:
            self._first = False
            if chunk.startswith("﻿"):
                chunk = chunk[1:]
        if self._skip_lf:
            self._skip_lf = False
            if chunk.startswith("\n"):
                chunk = chunk[1:]
        buf = self._buf + chunk
        start = 0
        n = len(buf)
        i = 0
        while i < n:
            c = buf[i]
            if c == "\n" or c == "\r":
                self._line(buf[start:i])
                if c == "\r":
                    if i + 1 < n:
                        if buf[i + 1] == "\n":
                            i += 1
                    else:
                        self._skip_lf = True
                start = i + 1
            i += 1
        self._buf = buf[start:]

    def _line(self, line: str) -> None:
        if line == "":
            self._dispatch()
            return
        if line.startswith(":"):
            self._on_comment(line[2:] if line[1:2] == " " else line[1:])
            return
        name, sep, value = line.partition(":")
        if sep and value.startswith(" "):
            value = value[1:]
        if name == "event":
            self._event = value
        elif name == "data":
            self._data.append(value)
        elif name == "id":
            if "\x00" not in value:
                self.last_event_id = value
        elif name == "retry":
            if value.isascii() and value.isdigit():
                self.retry = int(value)
                self._on_retry(self.retry)

    def _dispatch(self) -> None:
        if not self._data:
            self._event = ""
            return
        self._on_event({"event": self._event or "message", "data": "\n".join(self._data), "id": self.last_event_id, "retry": self.retry})
        self._data = []
        self._event = ""


class SseRequest(BaseModel):
    url: str
    method: str = "GET"
    headers: Dict[str, str] = Field(default_factory=dict)
    body: Optional[str] = None
    verify_tls: bool = True
    # Seconds to wait for the connection and the response headers. The stream itself has no limit.
    timeout: float = Field(default=30, gt=0, le=300)
    last_event_id: Optional[str] = None


@realtime_router.post("/sse")
async def sse(req: SseRequest, request: Request) -> StreamingResponse:
    url = (req.url or "").strip()
    parts = urlsplit(url)
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        raise HTTPException(status_code=400, detail="Enter an address that starts with http:// or https://.")
    restrict = outbound.restricted(request.scope)
    if restrict:
        await outbound.check_url(url)
    method = (req.method or "GET").strip().upper()
    if not method.isalpha() or method == "CONNECT":
        raise HTTPException(status_code=400, detail=f"{req.method!r} is not a usable HTTP method.")
    headers = {k: v for k, v in req.headers.items() if k.strip() and k.strip().lower() not in _SSE_SKIP_HEADERS}
    names = {k.lower() for k in headers}
    if "accept" not in names:
        headers["Accept"] = "text/event-stream"
    if "cache-control" not in names:
        headers["Cache-Control"] = "no-cache"
    if req.last_event_id:
        headers["Last-Event-ID"] = req.last_event_id
    body = req.body.encode("utf-8") if req.body and method not in ("GET", "HEAD") else None

    async def stream() -> AsyncIterator[bytes]:
        timeout = httpx.Timeout(connect=req.timeout, read=None, write=req.timeout, pool=req.timeout)
        try:
            async with httpx.AsyncClient(timeout=timeout, follow_redirects=True,
                                         **outbound.client_kwargs(restrict, verify=req.verify_tls)) as client:
                send = client.send(client.build_request(method, url, headers=headers, content=body), stream=True)
                try:
                    resp = await asyncio.wait_for(send, timeout=req.timeout)
                except asyncio.TimeoutError:
                    yield _line({"type": "error", "at": _now_ms(), "message": _plain_error(asyncio.TimeoutError(), url)})
                    return
                try:
                    ctype = resp.headers.get("content-type", "")
                    is_stream = ctype.split(";")[0].strip().lower() == "text/event-stream"
                    opened = {
                        "type": "open", "at": _now_ms(), "status": resp.status_code, "status_text": resp.reason_phrase,
                        "headers": [[k, v] for k, v in resp.headers.multi_items()], "content_type": ctype,
                        "url": str(resp.url), "ok": bool(resp.is_success and is_stream),
                    }
                    if not opened["ok"]:
                        raw = b""
                        try:
                            async def _some() -> bytes:
                                got = b""
                                async for part in resp.aiter_bytes():
                                    got += part
                                    if len(got) >= _MAX_ERROR_BODY:
                                        break
                                return got
                            raw = await asyncio.wait_for(_some(), timeout=min(req.timeout, 10))
                        except Exception:
                            pass
                        opened["body"] = raw[:_MAX_ERROR_BODY].decode("utf-8", "replace")
                        opened["body_truncated"] = len(raw) >= _MAX_ERROR_BODY
                        opened["message"] = (
                            f"The server answered {resp.status_code} {resp.reason_phrase}, not an event stream." if not resp.is_success
                            else f"The server answered with content type {ctype or '(none)'}, not text/event-stream."
                        )
                        yield _line(opened)
                        yield _line({"type": "closed", "at": _now_ms()})
                        return
                    yield _line(opened)

                    out: List[dict] = []
                    parser = SseParser(
                        lambda e: out.append({"type": "event", **e, "at": _now_ms()}),
                        lambda ms: out.append({"type": "retry", "retry": ms, "at": _now_ms()}),
                        lambda text: out.append({"type": "comment", "text": text, "at": _now_ms()}),
                    )
                    decoder = codecs.getincrementaldecoder("utf-8")("replace")
                    async for chunk in resp.aiter_bytes():
                        parser.feed(decoder.decode(chunk))
                        if out:
                            yield b"".join(_line(e) for e in out)
                            out.clear()
                    yield _line({"type": "closed", "at": _now_ms()})
                finally:
                    await resp.aclose()
        except (asyncio.CancelledError, GeneratorExit):
            raise
        except HTTPException as exc:
            yield _line({"type": "error", "at": _now_ms(), "message": str(exc.detail)})
        except Exception as exc:
            yield _line({"type": "error", "at": _now_ms(), "message": _plain_error(exc, url)})

    return StreamingResponse(stream(), media_type=_NDJSON, headers=_STREAM_HEADERS)
