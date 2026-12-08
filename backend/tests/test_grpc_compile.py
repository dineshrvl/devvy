"""Compiling .proto text (studio/http_grpc.py), in a normal Python and in the frozen engine, where
grpc_tools.protoc runs inside the process instead of as `sys.executable -m`."""
import sys

import pytest
from fastapi import HTTPException

pytest.importorskip("grpc_tools")

from studio import http_grpc  # noqa: E402

PROTO = 'syntax = "proto3";\npackage demo;\nmessage Ping { string text = 1; }\nservice Echo { rpc Say (Ping) returns (Ping); }\n'


def _names(data: bytes):
    from google.protobuf import descriptor_pb2
    fds = descriptor_pb2.FileDescriptorSet()
    fds.ParseFromString(data)
    return [f.name for f in fds.file]


@pytest.mark.parametrize("frozen", [False, True])
def test_proto_compiles(monkeypatch, frozen):
    http_grpc._compiled.clear()
    monkeypatch.setattr(sys, "frozen", frozen, raising=False)
    if frozen:
        def no_subprocess(*a, **k):
            raise AssertionError("a frozen engine cannot run sys.executable -m grpc_tools.protoc")
        monkeypatch.setattr(http_grpc.subprocess, "run", no_subprocess)
    data = http_grpc._compile([http_grpc.ProtoFileIn(name="echo.proto", content=PROTO)])
    assert "echo.proto" in _names(data)


def test_frozen_compile_errors_are_reported(monkeypatch):
    http_grpc._compiled.clear()
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    with pytest.raises(HTTPException) as e:
        http_grpc._compile([http_grpc.ProtoFileIn(name="bad.proto", content='syntax = "proto3";\nmessage {')])
    assert e.value.status_code == 400 and "bad.proto" in e.value.detail and "devvy-proto-" not in e.value.detail
