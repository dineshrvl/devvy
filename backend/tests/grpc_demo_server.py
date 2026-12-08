"""A real gRPC server for tests: service demo.v1.Demo (tests/fixtures/grpc/demo/v1/demo.proto).

It is started three times: plaintext with server reflection, plaintext without reflection, and TLS
(a self-signed certificate for localhost and 127.0.0.1) with reflection. Used by
tests/test_grpc_calls.py, and by the gRPC Tester end-to-end test (studio/scripts/e2e/grpc.mjs),
which runs this file:

    python3 tests/grpc_demo_server.py            # prints one JSON line with the ports, then serves

What the service does:
  Echo   answers with what it was sent, the request metadata it saw (x-* keys), response headers
         (x-served-by) and trailers (x-trailer, x-trace-bin). `fail`: NOT_FOUND, UNAVAILABLE or
         INVALID_ARGUMENT (with google.rpc.BadRequest details). `sleep_ms` delays the answer,
         `pad_bytes` adds that many bytes to the reply.
  Count  server stream of `n` replies, `delay_ms` apart.
  Sum    client stream: one reply after the last request.
  Chat   bidirectional: one reply per request.
"""
import datetime
import json
import os
import sys
import tempfile
import time
from concurrent import futures

import grpc
from google.protobuf import descriptor_pb2, descriptor_pool, message_factory

HERE = os.path.dirname(os.path.abspath(__file__))
PROTO_ROOT = os.path.join(HERE, "fixtures", "grpc")
PROTO_FILES = ["demo/common/common.proto", "demo/v1/demo.proto"]
SERVICE = "demo.v1.Demo"


def proto_sources():
    """{import path: text} of the service's .proto files."""
    out = {}
    for name in PROTO_FILES:
        with open(os.path.join(PROTO_ROOT, name), encoding="utf-8") as fh:
            out[name] = fh.read()
    return out


def _pool():
    import grpc_tools
    from grpc_tools import protoc
    wkt = os.path.join(os.path.dirname(grpc_tools.__file__), "_proto")
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "set.pb")
        code = protoc.main(["protoc", f"-I{PROTO_ROOT}", f"-I{wkt}", "--include_imports", f"--descriptor_set_out={out}", *PROTO_FILES])
        if code != 0:
            raise RuntimeError("demo.proto did not compile")
        fds = descriptor_pb2.FileDescriptorSet()
        with open(out, "rb") as fh:
            fds.ParseFromString(fh.read())
    pool = descriptor_pool.DescriptorPool()
    for f in fds.file:
        pool.Add(f)
    return pool


POOL = _pool()
_cls = lambda name: message_factory.GetMessageClass(POOL.FindMessageTypeByName(name))  # noqa: E731
EchoRequest, EchoReply = _cls("demo.v1.EchoRequest"), _cls("demo.v1.EchoReply")
CountRequest, SumReply = _cls("demo.v1.CountRequest"), _cls("demo.v1.SumReply")


# ----------------------------------------------------------------------------- google.rpc.Status, by hand

def _varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _ld(field, payload):
    payload = payload.encode() if isinstance(payload, str) else payload
    return _varint((field << 3) | 2) + _varint(len(payload)) + payload


def bad_request_status(message, violations):
    """A serialised google.rpc.Status (INVALID_ARGUMENT) with one google.rpc.BadRequest detail."""
    bad = b"".join(_ld(1, _ld(1, f) + _ld(2, d)) for f, d in violations)
    any_ = _ld(1, "type.googleapis.com/google.rpc.BadRequest") + _ld(2, bad)
    return _varint((1 << 3) | 0) + _varint(3) + _ld(2, message) + _ld(3, any_)


class _Status(grpc.Status):
    def __init__(self, code, details, trailing_metadata=None):
        self.code, self.details, self.trailing_metadata = code, details, trailing_metadata


# ----------------------------------------------------------------------------- the service

def _seen(context):
    return {k: (v if isinstance(v, str) else v.hex()) for k, v in context.invocation_metadata() if k.startswith("x-")}


def _headers(context):
    context.send_initial_metadata((("x-served-by", "demo"),))
    context.set_trailing_metadata((("x-trailer", "done"), ("x-trace-bin", b"\x01\x02\x03")))


def _fail(req, context):
    if req.fail == "NOT_FOUND":
        context.abort(grpc.StatusCode.NOT_FOUND, f"No item called {req.text or 'that'}.")
    if req.fail == "UNAVAILABLE":
        context.abort(grpc.StatusCode.UNAVAILABLE, "The demo server is pretending to be down.")
    if req.fail == "INVALID_ARGUMENT":
        details = bad_request_status("The request is not valid.", [("text", "must not be empty"), ("tags[0]", "must be lowercase")])
        context.abort_with_status(_Status(grpc.StatusCode.INVALID_ARGUMENT, "The request is not valid.",
                                          (("grpc-status-details-bin", details), ("x-trailer", "failed"))))


def echo(req, context):
    _headers(context)
    _fail(req, context)
    if req.sleep_ms:
        time.sleep(req.sleep_ms / 1000)
    reply = EchoReply(text=f"Hello {req.text}", index=0, padding="x" * max(0, req.pad_bytes))
    reply.echoed.CopyFrom(req)
    reply.echoed.pad_bytes = 0
    reply.metadata.update(_seen(context))
    return reply


def count(req, context):
    _headers(context)
    for i in range(req.n):
        if i and req.delay_ms:
            time.sleep(req.delay_ms / 1000)
        if not context.is_active():
            return
        yield EchoReply(text=f"Reply {i + 1} of {req.n}", index=i)


def sum_(requests, context):
    _headers(context)
    texts = [r.text for r in requests]
    return SumReply(count=len(texts), texts=texts)


def chat(requests, context):
    _headers(context)
    for i, r in enumerate(requests):
        _fail(r, context)
        yield EchoReply(text=f"You said {r.text}", index=i)


def _handler():
    ser = lambda m: m.SerializeToString()  # noqa: E731
    return grpc.method_handlers_generic_handler(SERVICE, {
        "Echo": grpc.unary_unary_rpc_method_handler(echo, EchoRequest.FromString, ser),
        "Count": grpc.unary_stream_rpc_method_handler(count, CountRequest.FromString, ser),
        "Sum": grpc.stream_unary_rpc_method_handler(sum_, EchoRequest.FromString, ser),
        "Chat": grpc.stream_stream_rpc_method_handler(chat, EchoRequest.FromString, ser),
    })


# ----------------------------------------------------------------------------- TLS

def self_signed():
    """(certificate PEM, key PEM) for localhost and 127.0.0.1."""
    import ipaddress
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=30))
            .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
            .sign(key, hashes.SHA256()))
    return (cert.public_bytes(serialization.Encoding.PEM),
            key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))


# ----------------------------------------------------------------------------- servers

class DemoServers:
    """plain (reflection), noreflect, tls (reflection, self-signed): ports on 127.0.0.1."""

    def __init__(self):
        self.cert_pem, self.key_pem = self_signed()
        self.servers = []
        self.plain = self._start(reflection=True)
        self.noreflect = self._start(reflection=False)
        self.tls = self._start(reflection=True, tls=True)

    def _start(self, reflection, tls=False):
        server = grpc.server(futures.ThreadPoolExecutor(max_workers=16),
                             options=[("grpc.max_receive_message_length", 64 << 20), ("grpc.max_send_message_length", 64 << 20)])
        server.add_generic_rpc_handlers((_handler(),))
        if reflection:
            from grpc_reflection.v1alpha import reflection as refl
            refl.enable_server_reflection([SERVICE, refl.SERVICE_NAME], server, pool=POOL)
        if tls:
            creds = grpc.ssl_server_credentials([(self.key_pem, self.cert_pem)])
            port = server.add_secure_port("127.0.0.1:0", creds)
        else:
            port = server.add_insecure_port("127.0.0.1:0")
        server.start()
        self.servers.append(server)
        return port

    def info(self):
        return {"plain": self.plain, "noreflect": self.noreflect, "tls": self.tls, "cert": self.cert_pem.decode()}

    def stop(self):
        for s in self.servers:
            s.stop(0)


if __name__ == "__main__":
    s = DemoServers()
    print(json.dumps(s.info()), flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        s.stop()
        sys.exit(0)
