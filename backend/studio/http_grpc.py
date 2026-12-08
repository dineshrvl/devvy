"""Native gRPC for the Studio gRPC Tester.

Mounted inside the /http router, so the routes are served at /api/studio/http/grpc/...

  GET  /grpc/engine                 what this module can do (lets the app detect a backend that needs a restart)
  POST /grpc/reflect                list services, methods and message types through server reflection
  POST /grpc/call                   make a call of any kind; the response is a stream of NDJSON events
  POST /grpc/call/{call_id}/send    add one request message to an open (interactive) client or bidirectional stream
  POST /grpc/call/{call_id}/end     close the request side of an interactive stream
  POST /grpc/web                    forward a gRPC-Web or Connect request and stream the response body as it arrives

A call needs message types. They come from .proto text, compiled in this process's Python
environment with grpc_tools (no protoc binary on the PATH), or from a serialised
FileDescriptorSet that /grpc/reflect returned earlier.

The reflection client is written by hand because grpcio-reflection is not installed: the
request and response messages are small and are encoded and decoded here on the wire level.

Interactive streams keep their state in this process, so they need a single-worker backend
(which is how the desktop backend runs).
"""
import asyncio
import base64
import binascii
import contextlib
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, Iterator, List, Optional, Tuple

import grpc
import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from google.protobuf import descriptor_pb2, descriptor_pool, json_format, message_factory
from google.protobuf.descriptor import FieldDescriptor
from pydantic import BaseModel, Field

from . import grpc_proxy, outbound

grpc_router = APIRouter(prefix="/grpc")

_MAX_MESSAGE = 64 * 1024 * 1024
_MAX_REFLECTED_FILES = 2000
_NDJSON = "application/x-ndjson"
_STREAM_HEADERS = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}


# ----------------------------------------------------------------------------- request models

class TlsOptions(BaseModel):
    enabled: bool = False
    # PEM text. Without a CA certificate the public root list shipped with gRPC is used.
    ca_cert: Optional[str] = None
    client_cert: Optional[str] = None
    client_key: Optional[str] = None
    # Check the certificate against this name instead of the host in the address.
    server_name: Optional[str] = None


class ProtoFileIn(BaseModel):
    name: str = "service.proto"
    content: str


class Target(BaseModel):
    target: str
    tls: TlsOptions = Field(default_factory=TlsOptions)
    # [key, value] pairs. Values of keys ending in -bin are base64.
    metadata: List[List[str]] = Field(default_factory=list)
    # HTTP proxy: empty for automatic (environment, then the system proxy), "direct" for none, or
    # http://[user:pass@]host:port. See grpc_proxy.py.
    proxy: Optional[str] = Field(default=None, max_length=2048)


class ReflectRequest(Target):
    timeout: float = Field(default=15, gt=0, le=300)


class CallRequest(Target):
    service: str
    method: str
    # One JSON object per request message. Unary and server-streaming methods take exactly one.
    messages: List[Any] = Field(default_factory=list)
    # Pause between queued request messages of a client or bidirectional stream.
    message_delay_ms: int = Field(default=0, ge=0, le=60000)
    # Deadline in seconds; None means no deadline.
    timeout: Optional[float] = Field(default=30, gt=0, le=86400)
    proto_files: Optional[List[ProtoFileIn]] = None
    descriptor_set: Optional[str] = None
    # For client and bidirectional streams: keep the request side open after the queued
    # messages so more can be added with /call/{call_id}/send until /call/{call_id}/end.
    interactive: bool = False
    call_id: Optional[str] = Field(default=None, max_length=80)


class SendBody(BaseModel):
    message: Any = None


class WebRequest(BaseModel):
    url: str
    headers: List[List[str]] = Field(default_factory=list)
    body_base64: str = ""
    timeout: float = Field(default=30, gt=0, le=3600)
    verify_tls: bool = True


def _bad(message: str, status: int = 400) -> HTTPException:
    return HTTPException(status_code=status, detail=message)


# ----------------------------------------------------------------------------- protobuf wire helpers

def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _ld(field: int, payload: bytes) -> bytes:
    """One length-delimited field."""
    return _varint((field << 3) | 2) + _varint(len(payload)) + payload


def _fields(buf: bytes) -> Iterator[Tuple[int, int, Any]]:
    """Yield (field number, wire type, value) for each field of a message."""
    pos, end = 0, len(buf)

    def varint() -> int:
        nonlocal pos
        shift = out = 0
        while True:
            if pos >= end:
                raise ValueError("truncated message")
            b = buf[pos]
            pos += 1
            out |= (b & 0x7F) << shift
            if not b & 0x80:
                return out
            shift += 7
            if shift > 70:
                raise ValueError("invalid varint")

    while pos < end:
        tag = varint()
        number, wire = tag >> 3, tag & 7
        if wire == 0:
            yield number, wire, varint()
        elif wire == 2:
            size = varint()
            if pos + size > end:
                raise ValueError("truncated message")
            yield number, wire, bytes(buf[pos:pos + size])
            pos += size
        elif wire == 1:
            pos += 8
        elif wire == 5:
            pos += 4
        else:
            raise ValueError(f"unsupported wire type {wire}")


# ----------------------------------------------------------------------------- channel and metadata

def _clean_target(target: str) -> str:
    t = (target or "").strip()
    t = re.sub(r"^(grpcs?|https?)://", "", t, flags=re.I)
    if not t.lower().startswith(("unix:", "dns:", "ipv4:", "ipv6:")):
        t = t.split("/", 1)[0]
    if not t:
        raise _bad("Enter the server address, for example localhost:50051.")
    return t


def _pem(text: Optional[str], what: str) -> Optional[bytes]:
    if not text or not text.strip():
        return None
    if "-----BEGIN" not in text:
        raise _bad(f"The {what} is not PEM text. It must start with a line such as -----BEGIN CERTIFICATE-----.")
    return text.strip().encode() + b"\n"


def _proxy_choice(target: str, proxy: Optional[str]) -> grpc_proxy.Choice:
    try:
        return grpc_proxy.choose(_clean_target(target), proxy)
    except grpc_proxy.ProxyError as e:
        raise _bad(str(e))


def _channel_args(target: str, tls: TlsOptions, proxy: Optional[str] = None):
    """Validate the address, proxy and TLS options; returns what _open needs."""
    options = [("grpc.max_receive_message_length", _MAX_MESSAGE), ("grpc.max_send_message_length", _MAX_MESSAGE)]
    address = _clean_target(target)
    options += grpc_proxy.channel_options(_proxy_choice(target, proxy))
    if not tls.enabled:
        return address, None, options
    ca = _pem(tls.ca_cert, "CA certificate")
    cert = _pem(tls.client_cert, "client certificate")
    key = _pem(tls.client_key, "client key")
    if bool(cert) != bool(key):
        raise _bad("A client certificate and its private key must be given together.")
    credentials = grpc.ssl_channel_credentials(root_certificates=ca, private_key=key, certificate_chain=cert)
    if tls.server_name and tls.server_name.strip():
        options.append(("grpc.ssl_target_name_override", tls.server_name.strip()))
    return address, credentials, options


async def _guarded(args, scope) -> tuple:
    """For callers limited to public addresses (outbound.py): connect to the checked address of
    the server, keeping its name as the authority and for TLS, and ignore proxy settings."""
    if not outbound.restricted(scope):
        return args
    address, credentials, options = args
    if address.lower().startswith(("unix:", "dns:", "ipv4:", "ipv6:")):
        raise _bad("Enter the server as host:port.")
    host, port = outbound.split_host_port(address)
    addrs = await outbound.resolve_checked(host, port)
    ip = addrs[0]
    pinned = f"[{ip}]:{port}" if ":" in ip else f"{ip}:{port}"
    authority = f"[{host}]:{port}" if ":" in host else f"{host}:{port}"
    options = [o for o in options if o[0] not in ("grpc.http_proxy", "grpc.enable_http_proxy")]
    options += [("grpc.default_authority", authority), ("grpc.enable_http_proxy", 0)]
    if credentials is not None and not any(k == "grpc.ssl_target_name_override" for k, _ in options):
        options.append(("grpc.ssl_target_name_override", host))
    return pinned, credentials, options


def _open(args) -> grpc.aio.Channel:
    address, credentials, options = args
    if credentials is None:
        return grpc.aio.insecure_channel(address, options=options)
    return grpc.aio.secure_channel(address, credentials, options=options)


_KEY = re.compile(r"^[0-9a-z_.-]+$")


def _b64(text: str) -> bytes:
    s = re.sub(r"\s+", "", text).replace("-", "+").replace("_", "/")
    return base64.b64decode(s + "=" * (-len(s) % 4), validate=True)


def _metadata_in(pairs: List[List[str]]) -> Optional[tuple]:
    out = []
    for pair in pairs:
        if len(pair) != 2:
            raise _bad("Each metadata entry is a [key, value] pair.")
        key, value = str(pair[0]).strip().lower(), str(pair[1])
        if not _KEY.match(key):
            raise _bad(f'"{key}" is not a valid metadata key. Keys use lowercase letters, digits, "-", "_" and ".".')
        if key.startswith("grpc-"):
            raise _bad(f'"{key}" cannot be sent: keys starting with grpc- are reserved for gRPC itself. Set the deadline in Settings.')
        if key.endswith("-bin"):
            try:
                out.append((key, _b64(value)))
            except (binascii.Error, ValueError):
                raise _bad(f'The value of "{key}" is not base64. Keys ending in -bin carry bytes, written as base64.')
        else:
            if any(ord(c) < 0x20 or ord(c) > 0x7E for c in value):
                raise _bad(f'The value of "{key}" has characters outside printable ASCII. Use a key ending in -bin with a base64 value for other bytes.')
            out.append((key, value))
    return tuple(out) or None


def _metadata_out(md) -> List[List[str]]:
    out = []
    for key, value in (md or ()):
        if isinstance(value, (bytes, bytearray)):
            out.append([key, base64.b64encode(bytes(value)).decode() if key.endswith("-bin") else bytes(value).decode("utf-8", "replace")])
        else:
            out.append([key, str(value)])
    return out


def _route(req: "Target", scope) -> str:
    """How the call reaches the server: directly or through which proxy (grpc_proxy.py)."""
    if outbound.restricted(scope):
        return "directly"
    return grpc_proxy.describe(_proxy_choice(req.target, req.proxy))


def _hint(code_name: str, message: str, route: str) -> str:
    """Add how the call was routed to a connection failure, with what to try."""
    if code_name not in ("UNAVAILABLE", "DEADLINE_EXCEEDED") or not route:
        return message
    tip = ("If the server is only reachable through a proxy, check its address in Options, Network."
           if route.startswith("through") else
           "If other apps (a browser, Postman) reach this server through a proxy, set it in Options, Network.")
    return f"{message} (connected {route}. {tip})".strip()


# ----------------------------------------------------------------------------- error details (google.rpc.Status)

def _rpc_pool():
    """The google.rpc error detail types (google/rpc/error_details.proto), built here because the
    backend does not ship googleapis-common-protos. Servers put them in grpc-status-details-bin."""
    from google.protobuf import duration_pb2
    T = FieldDescriptor
    fdp = descriptor_pb2.FileDescriptorProto(name="google/rpc/error_details.proto", package="google.rpc", syntax="proto3",
                                             dependency=["google/protobuf/duration.proto"])

    def msg(parent, name, *fields):
        m = parent.add(name=name)
        for number, (fname, ftype, *rest) in enumerate(fields, 1):
            f = m.field.add(name=fname, number=number, type=ftype,
                            label=T.LABEL_REPEATED if "repeated" in rest else T.LABEL_OPTIONAL)
            type_name = next((r for r in rest if r != "repeated"), None)
            if type_name:
                f.type_name = type_name
        return m

    S, M = T.TYPE_STRING, T.TYPE_MESSAGE
    info = msg(fdp.message_type, "ErrorInfo", ("reason", S), ("domain", S), ("metadata", M, "repeated", ".google.rpc.ErrorInfo.MetadataEntry"))
    entry = msg(info.nested_type, "MetadataEntry", ("key", S), ("value", S))
    entry.options.map_entry = True
    msg(fdp.message_type, "RetryInfo", ("retry_delay", M, ".google.protobuf.Duration"))
    msg(fdp.message_type, "DebugInfo", ("stack_entries", S, "repeated"), ("detail", S))
    q = msg(fdp.message_type, "QuotaFailure", ("violations", M, "repeated", ".google.rpc.QuotaFailure.Violation"))
    msg(q.nested_type, "Violation", ("subject", S), ("description", S))
    p = msg(fdp.message_type, "PreconditionFailure", ("violations", M, "repeated", ".google.rpc.PreconditionFailure.Violation"))
    msg(p.nested_type, "Violation", ("type", S), ("subject", S), ("description", S))
    b = msg(fdp.message_type, "BadRequest", ("field_violations", M, "repeated", ".google.rpc.BadRequest.FieldViolation"))
    msg(b.nested_type, "FieldViolation", ("field", S), ("description", S), ("reason", S), ("localized_message", M, ".google.rpc.LocalizedMessage"))
    msg(fdp.message_type, "RequestInfo", ("request_id", S), ("serving_data", S))
    msg(fdp.message_type, "ResourceInfo", ("resource_type", S), ("resource_name", S), ("owner", S), ("description", S))
    h = msg(fdp.message_type, "Help", ("links", M, "repeated", ".google.rpc.Help.Link"))
    msg(h.nested_type, "Link", ("description", S), ("url", S))
    msg(fdp.message_type, "LocalizedMessage", ("locale", S), ("message", S))
    pool = descriptor_pool.DescriptorPool()
    dur = descriptor_pb2.FileDescriptorProto()
    duration_pb2.DESCRIPTOR.CopyToProto(dur)
    pool.Add(dur)
    pool.Add(fdp)
    return pool


_RPC_POOL = None


def _status_details(trailers, pool) -> List[Dict[str, Any]]:
    """The details of a google.rpc.Status in the grpc-status-details-bin trailer, as protobuf JSON
    ({"@type": ..., fields}). Types the call's own descriptors or google.rpc define are decoded;
    others are given as {"@type", "value" (base64)}."""
    global _RPC_POOL
    raw = next((v for k, v in (trailers or ()) if k == "grpc-status-details-bin"), None)
    if not raw:
        return []
    if isinstance(raw, str):
        try:
            raw = _b64(raw)
        except (binascii.Error, ValueError):
            return []
    out: List[Dict[str, Any]] = []
    try:
        for number, wire, value in _fields(bytes(raw)):
            if number != 3 or wire != 2:
                continue
            type_url, payload = "", b""
            for n, w, v in _fields(value):
                if n == 1 and w == 2:
                    type_url = v.decode("utf-8", "replace")
                elif n == 2 and w == 2:
                    payload = v
            name = type_url.rsplit("/", 1)[-1]
            decoded = None
            if name.startswith("google.rpc.") and _RPC_POOL is None:
                with contextlib.suppress(Exception):
                    _RPC_POOL = _rpc_pool()
            for p in (pool, _RPC_POOL):
                if p is None:
                    continue
                try:
                    cls = message_factory.GetMessageClass(p.FindMessageTypeByName(name))
                except KeyError:
                    continue
                with contextlib.suppress(Exception):
                    m = cls()
                    m.ParseFromString(payload)
                    decoded = json_format.MessageToDict(m, descriptor_pool=p)
                if decoded is not None:
                    break
            out.append({"@type": type_url, **decoded} if decoded is not None else {"@type": type_url, "value": base64.b64encode(payload).decode()})
    except ValueError:
        return out
    return out


def _status(e: grpc.aio.AioRpcError, route: str = "") -> Dict[str, Any]:
    code = e.code()
    return {"code": code.value[0], "code_name": code.name, "message": _hint(code.name, e.details() or "", route)}


# ----------------------------------------------------------------------------- .proto text -> descriptor set

def _wkt_include() -> str:
    import grpc_tools
    return os.path.join(os.path.dirname(grpc_tools.__file__), "_proto")


_IMPORT = re.compile(r'^\s*import\s+(?:public\s+|weak\s+)?"([^"]+)"\s*;', re.M)
_compiled: "OrderedDict[str, bytes]" = OrderedDict()


def _safe_name(name: str) -> str:
    n = (name or "").strip().replace("\\", "/").lstrip("/")
    if not n or any(part in ("", ".", "..") for part in n.split("/")) or not re.match(r"^[\w./ +-]+$", n):
        raise _bad(f'"{name}" is not a usable .proto file name.')
    return n if n.endswith(".proto") else n + ".proto"


_protoc_lock = threading.Lock()


def _protoc_in_process(args: List[str]) -> Tuple[int, str]:
    """grpc_tools.protoc inside this process. Used by the frozen engine, where sys.executable is the
    engine itself and cannot run `-m grpc_tools.protoc`. protoc writes its errors to file descriptor 2,
    which is pointed at a temporary file while it runs (one compile at a time)."""
    try:
        from grpc_tools import protoc
    except ImportError:
        return 1, "No module named grpc_tools"
    with _protoc_lock, tempfile.TemporaryFile() as err:
        sys.stderr.flush()
        saved = os.dup(2)
        os.dup2(err.fileno(), 2)
        try:
            code = protoc.main(["grpc_tools.protoc", *args])
        finally:
            os.dup2(saved, 2)
            os.close(saved)
        err.seek(0)
        return int(code or 0), err.read().decode("utf-8", "replace")


def _protoc(args: List[str]) -> Tuple[int, str]:
    """Run protoc with `args`: (exit code, error text)."""
    if getattr(sys, "frozen", False):
        return _protoc_in_process(args)
    try:
        r = subprocess.run([sys.executable, "-m", "grpc_tools.protoc", *args], capture_output=True, text=True, timeout=60)
    except subprocess.TimeoutExpired:
        raise _bad("Compiling the .proto file took longer than 60 seconds.")
    return r.returncode, (r.stderr or r.stdout)


def _compile(files: List[ProtoFileIn]) -> bytes:
    """Compile .proto text into a serialised FileDescriptorSet (imports included)."""
    if not files:
        raise _bad("No .proto file was sent.")
    sources: Dict[str, str] = {}
    for f in files:
        sources[_safe_name(f.name)] = f.content
    key = hashlib.sha256(json.dumps(sorted(sources.items())).encode()).hexdigest()
    if key in _compiled:
        _compiled.move_to_end(key)
        return _compiled[key]

    # A file loaded as "common.proto" but imported as "shop/v1/common.proto" is placed at the
    # import path, so a folder of files can be loaded without recreating its layout.
    placed = dict(sources)
    for content in sources.values():
        for path in _IMPORT.findall(content):
            if path in placed or path.startswith("google/protobuf/"):
                continue
            base = os.path.basename(path)
            match = next((n for n in placed if os.path.basename(n) == base and n in sources), None)
            if match is not None:
                placed[path] = placed.pop(match)

    with tempfile.TemporaryDirectory(prefix="devvy-proto-") as tmp:
        for name, content in placed.items():
            full = os.path.join(tmp, name)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "w", encoding="utf-8") as fh:
                fh.write(content)
        out = os.path.join(tmp, "__descriptors.pb")
        code, errors = _protoc([f"-I{tmp}", f"-I{_wkt_include()}", "--include_imports",
                                f"--descriptor_set_out={out}", *placed.keys()])
        if code != 0:
            if "No module named" in errors:
                raise _bad("The backend's Python environment does not have grpcio-tools, which compiles .proto files.", 501)
            text = errors.replace(tmp + os.sep, "").strip()
            raise _bad(f"The .proto file could not be compiled:\n{text}")
        with open(out, "rb") as fh:
            data = fh.read()
    _compiled[key] = data
    while len(_compiled) > 32:
        _compiled.popitem(last=False)
    return data


def _pool_from_files(protos: List[descriptor_pb2.FileDescriptorProto]):
    """Load files into a fresh pool, dependencies first. Returns (pool, loaded names, warnings)."""
    by_name = {p.name: p for p in protos}
    pool = descriptor_pool.DescriptorPool()
    loaded: List[str] = []
    failed: Dict[str, str] = {}
    state: Dict[str, int] = {}

    def add(name: str) -> bool:
        if state.get(name) == 2:
            return name not in failed
        if state.get(name) == 1:  # import cycle; protoc never produces one
            return True
        proto = by_name.get(name)
        if proto is None:
            failed[name] = "not available"
            state[name] = 2
            return False
        state[name] = 1
        missing = [d for d in proto.dependency if not add(d)]
        state[name] = 2
        if missing:
            failed[name] = f"needs {', '.join(missing)}"
            return False
        try:
            pool.Add(proto)
        except Exception as e:  # TypeError from the pool for a file it cannot build
            failed[name] = str(e)
            return False
        loaded.append(name)
        return True

    for p in protos:
        add(p.name)
    warnings = [f"{name}: {why}" for name, why in failed.items()]
    return pool, loaded, warnings


def _pool_from_set(data: bytes):
    fds = descriptor_pb2.FileDescriptorSet()
    try:
        fds.ParseFromString(data)
    except Exception:
        raise _bad("The descriptor set could not be read. Load the services from the server again.")
    if not fds.file:
        raise _bad("The descriptor set is empty.")
    return _pool_from_files(list(fds.file))


# ----------------------------------------------------------------------------- schema for the screen

_SCALAR = {
    FieldDescriptor.TYPE_DOUBLE: "double", FieldDescriptor.TYPE_FLOAT: "float", FieldDescriptor.TYPE_INT64: "int64",
    FieldDescriptor.TYPE_UINT64: "uint64", FieldDescriptor.TYPE_INT32: "int32", FieldDescriptor.TYPE_FIXED64: "fixed64",
    FieldDescriptor.TYPE_FIXED32: "fixed32", FieldDescriptor.TYPE_BOOL: "bool", FieldDescriptor.TYPE_STRING: "string",
    FieldDescriptor.TYPE_BYTES: "bytes", FieldDescriptor.TYPE_UINT32: "uint32", FieldDescriptor.TYPE_SFIXED32: "sfixed32",
    FieldDescriptor.TYPE_SFIXED64: "sfixed64", FieldDescriptor.TYPE_SINT32: "sint32", FieldDescriptor.TYPE_SINT64: "sint64",
}


def _type_name(f) -> str:
    if f.type in (FieldDescriptor.TYPE_MESSAGE, FieldDescriptor.TYPE_GROUP):
        return f.message_type.full_name
    if f.type == FieldDescriptor.TYPE_ENUM:
        return f.enum_type.full_name
    return _SCALAR[f.type]


def _is_repeated(f) -> bool:
    return f.is_repeated if hasattr(f, "is_repeated") else f.label == FieldDescriptor.LABEL_REPEATED


def _field(f) -> Dict[str, Any]:
    repeated = _is_repeated(f)
    out: Dict[str, Any] = {"name": f.name, "json_name": f.json_name, "number": f.number, "type": _type_name(f), "repeated": repeated}
    if f.type == FieldDescriptor.TYPE_MESSAGE and f.message_type.GetOptions().map_entry:
        entry = f.message_type
        out["type"] = "map"
        out["map"] = {"key": _type_name(entry.fields_by_name["key"]), "value": _type_name(entry.fields_by_name["value"])}
        return out
    oneof = f.containing_oneof
    # proto3 "optional" is stored as a one-field oneof named _<field>; that is presence, not a choice.
    real_oneof = oneof is not None and not (len(oneof.fields) == 1 and oneof.name == f"_{f.name}")
    if real_oneof:
        out["oneof"] = oneof.name
    out["optional"] = bool(not repeated and not real_oneof and f.has_presence)
    if repeated and f.type not in (FieldDescriptor.TYPE_MESSAGE, FieldDescriptor.TYPE_GROUP, FieldDescriptor.TYPE_STRING, FieldDescriptor.TYPE_BYTES):
        out["packed"] = bool(f.is_packed) if hasattr(f, "is_packed") else True
    return out


def _schema(pool, file_names: List[str], only_services: Optional[List[str]] = None) -> Dict[str, Any]:
    services, messages, enums = [], [], []

    def add_enum(e):
        enums.append({"name": e.name, "full_name": e.full_name, "values": [{"name": v.name, "number": v.number} for v in e.values]})

    def add_message(m):
        if m.GetOptions().map_entry:
            return
        messages.append({"name": m.name, "full_name": m.full_name, "fields": [_field(f) for f in m.fields]})
        for n in m.nested_types:
            add_message(n)
        for e in m.enum_types:
            add_enum(e)

    for name in file_names:
        fd = pool.FindFileByName(name)
        for m in fd.message_types_by_name.values():
            add_message(m)
        for e in fd.enum_types_by_name.values():
            add_enum(e)
        for s in fd.services_by_name.values():
            if only_services is not None and s.full_name not in only_services:
                continue
            services.append({"name": s.name, "full_name": s.full_name, "file": name, "methods": [
                {"name": m.name, "input": m.input_type.full_name, "output": m.output_type.full_name,
                 "client_streaming": bool(m.client_streaming), "server_streaming": bool(m.server_streaming)} for m in s.methods]})
    if only_services is not None:
        order = {n: i for i, n in enumerate(only_services)}
        services.sort(key=lambda s: order.get(s["full_name"], 0))
    return {"services": services, "messages": messages, "enums": enums}


# ----------------------------------------------------------------------------- reflection client

_REFLECTION_SERVICES = ["grpc.reflection.v1.ServerReflection", "grpc.reflection.v1alpha.ServerReflection"]
_BY_FILENAME, _BY_SYMBOL, _LIST = 3, 4, 7
_REFLECT_TRIES = 6


class _ReflectionError(Exception):
    pass


class _EndedEarly(Exception):
    """The call failed in the client before any answer: grpcio reports INTERNAL ("Internal error from Core")
    when the server ends the stream (for example UNIMPLEMENTED for a reflection version it does not have)
    while the first request is still being sent. The real status is lost, so ask again."""


def _read_reflection(raw: bytes) -> Dict[str, Any]:
    """Decode a ServerReflectionResponse: files (4), service names (6) or an error (7)."""
    out: Dict[str, Any] = {}
    for number, wire, value in _fields(raw):
        if wire != 2:
            continue
        if number == 4:
            out["files"] = [v for n, w, v in _fields(value) if n == 1 and w == 2]
        elif number == 6:
            names = []
            for n, w, v in _fields(value):
                if n == 1 and w == 2:
                    names.extend(x.decode("utf-8", "replace") for m, k, x in _fields(v) if m == 1 and k == 2)
            out["services"] = names
        elif number == 7:
            code, message = 2, ""
            for n, w, v in _fields(value):
                if n == 1 and w == 0:
                    code = v
                elif n == 2 and w == 2:
                    message = v.decode("utf-8", "replace")
            out["error"] = {"code": code, "message": message}
    return out


async def _reflect_with(channel, service: str, metadata, timeout: float):
    call = channel.stream_stream(f"/{service}/ServerReflectionInfo")(metadata=metadata, timeout=timeout)
    try:
        async def ask(field: int, text: str) -> Dict[str, Any]:
            await call.write(_ld(field, text.encode()))
            raw = await call.read()
            if raw is grpc.aio.EOF:
                raise _ReflectionError("The server closed the reflection stream before answering.")
            try:
                return _read_reflection(raw)
            except ValueError as e:
                raise _ReflectionError(f"The reflection answer could not be read ({e}).")

        try:
            listed = await ask(_LIST, "*")
        except grpc.aio.AioRpcError as e:
            if e.code() == grpc.StatusCode.INTERNAL:
                raise _EndedEarly() from e
            raise
        if "error" in listed:
            raise _ReflectionError(f"The server refused to list its services: {listed['error']['message'] or listed['error']['code']}.")
        names: List[str] = listed.get("services", [])
        files: Dict[str, descriptor_pb2.FileDescriptorProto] = {}
        warnings: List[str] = []

        def take(answer: Dict[str, Any]) -> None:
            for blob in answer.get("files", []):
                proto = descriptor_pb2.FileDescriptorProto()
                proto.ParseFromString(blob)
                files.setdefault(proto.name, proto)

        defined = set()
        for name in names:
            if name in defined:
                continue
            answer = await ask(_BY_SYMBOL, name)
            if "error" in answer:
                warnings.append(f"{name}: {answer['error']['message'] or 'no descriptor'}")
                continue
            take(answer)
            defined = {f"{p.package}.{s.name}" if p.package else s.name for p in files.values() for s in p.service}

        # Servers may send only the file that defines the symbol: fetch what it imports.
        asked = set()
        while True:
            missing = [d for p in files.values() for d in p.dependency if d not in files and d not in asked]
            if not missing:
                break
            if len(files) > _MAX_REFLECTED_FILES:
                raise _ReflectionError("The server describes more than 2000 files; reflection was stopped.")
            for dep in dict.fromkeys(missing):
                asked.add(dep)
                answer = await ask(_BY_FILENAME, dep)
                if "error" in answer:
                    warnings.append(f"{dep}: {answer['error']['message'] or 'not available'}")
                else:
                    take(answer)
        with contextlib.suppress(Exception):
            await call.done_writing()
        return names, files, warnings
    finally:
        call.cancel()


@grpc_router.get("/engine")
async def engine():
    try:
        import grpc_tools  # noqa: F401
        compiler = True
    except Exception:
        compiler = False
    return {"available": True, "grpc": grpc.__version__, "proto_compiler": compiler,
            "kinds": ["unary", "server_streaming", "client_streaming", "bidi_streaming"],
            "features": ["reflection", "metadata", "trailers", "deadline", "tls", "mtls", "interactive_streams", "web_stream", "proxy"]}


@grpc_router.post("/reflect")
async def reflect(req: ReflectRequest, request: Request):
    """Ask the server which services it has and return their full description."""
    args = await _guarded(_channel_args(req.target, req.tls, req.proxy), request.scope)
    route = _route(req, request.scope)
    metadata = _metadata_in(req.metadata)
    channel = _open(args)
    try:
        result = None
        version = ""
        for i, service in enumerate(_REFLECTION_SERVICES):
            try:
                for attempt in range(_REFLECT_TRIES):
                    try:
                        result = await _reflect_with(channel, service, metadata, req.timeout)
                        break
                    except _EndedEarly as early:
                        if attempt + 1 == _REFLECT_TRIES:
                            raise early.__cause__
                        # Once it happens it tends to happen again right away: wait a little, on a new channel.
                        with contextlib.suppress(Exception):
                            await channel.close()
                        await asyncio.sleep(0.05 * (attempt + 1))
                        channel = _open(args)
                version = service.split(".")[2]
                break
            except grpc.aio.AioRpcError as e:
                if e.code() == grpc.StatusCode.UNIMPLEMENTED:
                    if i + 1 < len(_REFLECTION_SERVICES):
                        continue
                    raise HTTPException(status_code=502, detail={
                        "code": 12, "code_name": "UNIMPLEMENTED",
                        "message": "This server does not offer server reflection (it must be turned on in the server). Load the .proto file instead."})
                raise HTTPException(status_code=502, detail=_status(e, route))
            except _ReflectionError as e:
                raise HTTPException(status_code=502, detail={"code": 2, "code_name": "UNKNOWN", "message": str(e)})
    finally:
        with contextlib.suppress(Exception):
            await channel.close()

    names, files, warnings = result
    pool, loaded, load_warnings = _pool_from_files(list(files.values()))
    fds = descriptor_pb2.FileDescriptorSet()
    for name in loaded:  # dependency order, so the set loads front to back
        fds.file.add().CopyFrom(files[name])
    schema = _schema(pool, loaded, only_services=names)
    described = {s["full_name"] for s in schema["services"]}
    for name in names:
        if name not in described and not any(w.startswith(f"{name}:") for w in warnings):
            warnings.append(f"{name}: the server lists this service but did not describe it")
    return {**schema, "listed": names, "reflection_version": version, "files": loaded,
            "warnings": warnings + load_warnings, "descriptor_set": base64.b64encode(fds.SerializeToString()).decode()}


# ----------------------------------------------------------------------------- calls

class _Session:
    """The open request side of an interactive client or bidirectional stream."""

    def __init__(self, in_cls, pool):
        self.queue: asyncio.Queue = asyncio.Queue()
        self.in_cls = in_cls
        self.pool = pool
        self.ended = False


_SESSIONS: Dict[str, _Session] = {}


async def _pool_for(req: CallRequest):
    if req.descriptor_set:
        try:
            data = base64.b64decode(req.descriptor_set, validate=True)
        except (binascii.Error, ValueError):
            raise _bad("The descriptor set is not base64.")
    elif req.proto_files:
        data = await asyncio.to_thread(_compile, req.proto_files)
    else:
        raise _bad("Send the .proto text or a descriptor set from server reflection.")
    pool, loaded, _ = _pool_from_set(data)
    return pool, loaded


def _find_method(pool, loaded: List[str], service: str, method: str):
    svc = None
    try:
        svc = pool.FindServiceByName(service.lstrip("."))
    except KeyError:
        for name in loaded:  # a short name, as the older route took
            svc = pool.FindFileByName(name).services_by_name.get(service)
            if svc is not None:
                break
    if svc is None:
        raise _bad(f'The service "{service}" is not defined.')
    m = svc.methods_by_name.get(method)
    if m is None:
        raise _bad(f'The service {svc.full_name} has no method "{method}". Methods: {", ".join(svc.methods_by_name) or "none"}.')
    return svc, m


def _encode(in_cls, pool, value: Any, index: Optional[int] = None) -> bytes:
    where = f"Request message {index + 1}" if index is not None else "The request message"
    if not isinstance(value, dict):
        raise _bad(f"{where} must be a JSON object.")
    try:
        return json_format.ParseDict(value, in_cls(), descriptor_pool=pool).SerializeToString()
    except json_format.ParseError as e:
        raise _bad(f"{where} does not match {in_cls.DESCRIPTOR.full_name}: {e}")


def _decode(out_cls, pool, raw: bytes) -> Dict[str, Any]:
    try:
        msg = out_cls()
        msg.ParseFromString(raw)
        return {"data": json_format.MessageToDict(msg, preserving_proto_field_name=True,
                                                  always_print_fields_with_no_presence=True, descriptor_pool=pool)}
    except Exception as e:
        return {"decode_error": f"The reply could not be read as {out_cls.DESCRIPTOR.full_name}: {e}",
                "raw_base64": base64.b64encode(raw).decode()}


def _line(**event) -> bytes:
    return (json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


@grpc_router.post("/call")
async def call(req: CallRequest, request: Request):
    """Make a gRPC call. Everything is checked first; then events are streamed, one JSON object per line:
    start, sent (a request message was written), half_closed (the request side was closed), headers,
    message (one per reply, as it arrives), end (status, trailers)."""
    pool, loaded = await _pool_for(req)
    svc, method = _find_method(pool, loaded, req.service, req.method)
    in_cls = message_factory.GetMessageClass(method.input_type)
    out_cls = message_factory.GetMessageClass(method.output_type)
    if not method.client_streaming and len(req.messages) != 1:
        raise _bad(f"{method.name} takes exactly one request message; {len(req.messages)} were sent.")
    payloads = [_encode(in_cls, pool, m, i if method.client_streaming else None) for i, m in enumerate(req.messages)]
    metadata = _metadata_in(req.metadata)
    shown = _clean_target(req.target)
    args = await _guarded(_channel_args(req.target, req.tls, req.proxy), request.scope)
    route = _route(req, request.scope)
    interactive = bool(req.interactive and method.client_streaming and req.call_id)
    if interactive and req.call_id in _SESSIONS:
        raise _bad("A call with this id is already open.", 409)
    kind = ("bidi_streaming" if method.server_streaming else "client_streaming") if method.client_streaming else \
        ("server_streaming" if method.server_streaming else "unary")
    path = f"/{svc.full_name}/{method.name}"

    async def run():
        t0 = time.perf_counter()

        def ms() -> float:
            return round((time.perf_counter() - t0) * 1000, 1)

        session = None
        if interactive:
            session = _SESSIONS[req.call_id] = _Session(in_cls, pool)
        channel = None
        rpc = None
        tasks: List[asyncio.Task] = []
        try:
            yield _line(type="start", kind=kind, path=path, target=shown, tls=args[1] is not None, interactive=interactive, route=route)
            channel = _open(args)
            rpc = channel.stream_stream(path)(metadata=metadata, timeout=req.timeout)
            events: asyncio.Queue = asyncio.Queue()

            async def writer():
                sent = 0
                try:
                    for payload in payloads:
                        if sent and req.message_delay_ms:
                            await asyncio.sleep(req.message_delay_ms / 1000)
                        await rpc.write(payload)
                        await events.put({"type": "sent", "index": sent, "at_ms": ms()})
                        sent += 1
                    if session is not None:
                        while True:
                            payload = await session.queue.get()
                            if payload is None:
                                break
                            await rpc.write(payload)
                            await events.put({"type": "sent", "index": sent, "at_ms": ms()})
                            sent += 1
                    await rpc.done_writing()
                    await events.put({"type": "half_closed", "sent": sent, "at_ms": ms()})
                except asyncio.CancelledError:
                    raise
                except Exception:
                    pass  # the call ended before everything was written; the reader reports the status

            async def reader():
                received = 0
                problem = ""
                try:
                    headers = await rpc.initial_metadata()
                    await events.put({"type": "headers", "metadata": _metadata_out(headers), "at_ms": ms()})
                    async for raw in rpc:
                        await events.put({"type": "message", "index": received, "at_ms": ms(), "size": len(raw), **_decode(out_cls, pool, raw)})
                        received += 1
                except grpc.aio.AioRpcError:
                    pass
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    problem = str(e)
                try:
                    code = await rpc.code()
                    details = await rpc.details()
                    trailers = await rpc.trailing_metadata()
                    end = {"type": "end", "code": code.value[0], "code_name": code.name, "message": _hint(code.name, details or problem or "", route),
                           "trailers": _metadata_out(trailers), "received": received, "elapsed_ms": ms()}
                    if code != grpc.StatusCode.OK:
                        status_details = _status_details(trailers, pool)
                        if status_details:
                            end["details"] = status_details
                    await events.put(end)
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    await events.put({"type": "end", "code": 2, "code_name": "UNKNOWN", "message": problem or str(e),
                                      "trailers": [], "received": received, "elapsed_ms": ms()})

            tasks = [asyncio.create_task(writer()), asyncio.create_task(reader())]
            while True:
                event = await events.get()
                yield _line(**event)
                if event["type"] == "end":
                    break
        finally:
            # Also reached when the app disconnects (Cancel): the call is cancelled on the server.
            if session is not None:
                session.ended = True
                _SESSIONS.pop(req.call_id, None)
            for t in tasks:
                t.cancel()
            if rpc is not None:
                rpc.cancel()
            if channel is not None:
                with contextlib.suppress(Exception):
                    await channel.close()

    return StreamingResponse(run(), media_type=_NDJSON, headers=_STREAM_HEADERS)


def _session(call_id: str) -> _Session:
    s = _SESSIONS.get(call_id)
    if s is None or s.ended:
        # 410, not 404: the app reads 404 as "this backend does not have the route yet".
        raise HTTPException(status_code=410, detail="This call has ended.")
    return s


@grpc_router.post("/call/{call_id}/send")
async def call_send(call_id: str, body: SendBody):
    s = _session(call_id)
    await s.queue.put(_encode(s.in_cls, s.pool, body.message))
    return {"queued": True}


@grpc_router.post("/call/{call_id}/end")
async def call_end(call_id: str):
    s = _session(call_id)
    s.ended = True
    await s.queue.put(None)
    return {"ended": True}


# ----------------------------------------------------------------------------- gRPC-Web and Connect, streamed

_SKIP = outbound.SKIP_REQUEST_HEADERS


@grpc_router.post("/web")
async def web(req: WebRequest, request: Request):
    """Send a gRPC-Web or Connect request and pass the response body on as it arrives, so a
    server stream is shown message by message. Events: head (status, headers), chunk (base64), end or error."""
    if not re.match(r"^https?://", req.url, flags=re.I):
        raise _bad("The address must start with http:// or https://.")
    try:
        body = base64.b64decode(req.body_base64 or "", validate=True)
    except (binascii.Error, ValueError):
        raise _bad("The request body is not base64.")
    headers = [(str(k), str(v)) for k, v in (h for h in req.headers if len(h) == 2) if str(k).lower() not in _SKIP]
    restrict = outbound.restricted(request.scope)
    if restrict:
        await outbound.check_url(req.url)

    async def run():
        t0 = time.perf_counter()
        try:
            timeout = httpx.Timeout(req.timeout + 5, connect=min(30.0, req.timeout))
            async with httpx.AsyncClient(timeout=timeout, follow_redirects=False,
                                         **outbound.client_kwargs(restrict, verify=req.verify_tls)) as client:
                async with client.stream("POST", req.url, headers=headers, content=body) as r:
                    yield _line(type="head", status=r.status_code, http_version=r.http_version,
                                headers=[[k, v] for k, v in r.headers.multi_items()])
                    async for chunk in r.aiter_bytes():
                        if chunk:
                            yield _line(type="chunk", data=base64.b64encode(chunk).decode())
            yield _line(type="end", elapsed_ms=round((time.perf_counter() - t0) * 1000, 1))
        except httpx.TimeoutException:
            yield _line(type="error", message=f"No answer within {req.timeout:g} seconds.")
        except httpx.HTTPError as e:
            yield _line(type="error", message=f"The request failed: {e or type(e).__name__}")
        except HTTPException as e:
            yield _line(type="error", message=str(e.detail))

    return StreamingResponse(run(), media_type=_NDJSON, headers=_STREAM_HEADERS)
