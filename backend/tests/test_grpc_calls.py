"""Native gRPC calls (studio/http_grpc.py) against a real server (tests/grpc_demo_server.py):
reflection on and off, .proto files with imports, the four kinds of call, metadata, deadlines,
error statuses with details, TLS with a self-signed certificate, large messages and well-known types."""
import base64
import json

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

pytest.importorskip("grpc_tools")
pytest.importorskip("grpc_reflection")

from studio import http_grpc  # noqa: E402
from tests import grpc_demo_server as demo  # noqa: E402


@pytest.fixture(scope="module")
def servers():
    s = demo.DemoServers()
    yield s
    s.stop()


@pytest.fixture(scope="module")
def client():
    app = FastAPI()
    api = APIRouter(prefix="/api/studio/http")
    api.include_router(http_grpc.grpc_router)
    app.include_router(api)
    return TestClient(app)


def protos(main_as="demo/v1/demo.proto", common_as="demo/common/common.proto"):
    src = demo.proto_sources()
    return [{"name": main_as, "content": src["demo/v1/demo.proto"]}, {"name": common_as, "content": src["demo/common/common.proto"]}]


def call(client, port, method, messages, **kw):
    body = {"target": f"127.0.0.1:{port}", "service": "demo.v1.Demo", "method": method, "messages": messages}
    if "descriptor_set" not in kw:
        body["proto_files"] = protos()
    body.update(kw)
    r = client.post("/api/studio/http/grpc/call", json=body)
    assert r.status_code == 200, r.text
    events = [json.loads(line) for line in r.text.splitlines() if line.strip()]
    return events, events[-1], [e for e in events if e["type"] == "message"]


def test_reflection_lists_the_service_and_its_types(client, servers):
    r = client.post("/api/studio/http/grpc/reflect", json={"target": f"localhost:{servers.plain}"})
    assert r.status_code == 200, r.text
    j = r.json()
    svc = next(s for s in j["services"] if s["full_name"] == "demo.v1.Demo")
    kinds = {m["name"]: (m["client_streaming"], m["server_streaming"]) for m in svc["methods"]}
    assert kinds == {"Echo": (False, False), "Count": (False, True), "Sum": (True, False), "Chat": (True, True)}
    msg = next(m for m in j["messages"] if m["full_name"] == "demo.v1.EchoRequest")
    fields = {f["name"]: f for f in msg["fields"]}
    assert fields["counts"]["type"] == "map" and fields["tags"]["repeated"]
    assert fields["alpha"]["oneof"] == "choice" and fields["color"]["type"] == "demo.common.Color"
    assert fields["when"]["type"] == "google.protobuf.Timestamp"
    assert any(e["full_name"] == "demo.common.Color" for e in j["enums"])
    # A call made with the descriptor set reflection returned.
    _, end, msgs = call(client, servers.plain, "Echo", [{"text": "Ada"}], descriptor_set=j["descriptor_set"])
    assert end["code_name"] == "OK" and msgs[0]["data"]["text"] == "Hello Ada"


def test_reflection_off_says_so_and_points_at_proto_files(client, servers):
    r = client.post("/api/studio/http/grpc/reflect", json={"target": f"127.0.0.1:{servers.noreflect}"})
    assert r.status_code == 502
    d = r.json()["detail"]
    assert d["code_name"] == "UNIMPLEMENTED" and ".proto" in d["message"]


def test_reflection_gives_the_same_answer_every_time(client, servers):
    # The test server has only the older v1alpha reflection, so each request first meets UNIMPLEMENTED for v1.
    # grpcio sometimes turns that into INTERNAL "Internal error from Core" (about one time in five).
    for _ in range(40):
        ok = client.post("/api/studio/http/grpc/reflect", json={"target": f"127.0.0.1:{servers.plain}"})
        assert ok.status_code == 200, ok.text
        assert ok.json()["reflection_version"] == "v1alpha"
        off = client.post("/api/studio/http/grpc/reflect", json={"target": f"127.0.0.1:{servers.noreflect}"})
        assert off.json()["detail"]["code_name"] == "UNIMPLEMENTED", off.text


@pytest.mark.parametrize("names", [("demo/v1/demo.proto", "demo/common/common.proto"), ("demo.proto", "common.proto")])
def test_proto_files_with_imports(client, servers, names):
    """Loaded with their folder layout, or as bare file names (placed at the import path)."""
    _, end, msgs = call(client, servers.noreflect, "Echo", [{"text": "x"}], proto_files=protos(*names))
    assert end["code_name"] == "OK", end
    assert msgs[0]["data"]["text"] == "Hello x"


def test_unary_with_metadata_headers_and_trailers(client, servers):
    events, end, msgs = call(client, servers.plain, "Echo", [{"text": "Ada"}], metadata=[["x-user", "ada"], ["x-raw-bin", base64.b64encode(b"\x00\xff").decode()]])
    assert msgs[0]["data"]["metadata"] == {"x-user": "ada", "x-raw-bin": "00ff"}
    headers = next(e for e in events if e["type"] == "headers")["metadata"]
    assert ["x-served-by", "demo"] in headers
    assert ["x-trailer", "done"] in end["trailers"]
    assert ["x-trace-bin", base64.b64encode(b"\x01\x02\x03").decode()] in end["trailers"]


def test_well_known_types_enums_oneofs_maps_repeated(client, servers):
    req = {"text": "t", "color": "GREEN", "tags": ["a", "b"], "counts": {"x": 1, "y": 2}, "beta": "9007199254740993",
           "when": "2024-01-02T03:04:05Z", "extra": {"k": [1, "two", None, {"n": True}]},
           "any": {"@type": "type.googleapis.com/demo.common.Meta", "requestId": "r1", "at": "2024-01-01T00:00:00Z"},
           "meta": {"requestId": "m1"}}
    _, end, msgs = call(client, servers.plain, "Echo", [req])
    assert end["code_name"] == "OK", end
    e = msgs[0]["data"]["echoed"]
    assert e["color"] == "GREEN" and e["tags"] == ["a", "b"] and e["counts"] == {"x": 1, "y": 2}
    assert e["beta"] == "9007199254740993" and "alpha" not in e
    assert e["when"] == "2024-01-02T03:04:05Z"
    assert e["extra"] == {"k": [1, "two", None, {"n": True}]}
    assert e["any"]["@type"].endswith("demo.common.Meta") and e["any"]["request_id"] == "r1"
    assert e["meta"]["request_id"] == "m1"


def test_server_stream(client, servers):
    _, end, msgs = call(client, servers.plain, "Count", [{"n": 3, "delay_ms": 20}])
    assert end["code_name"] == "OK" and end["received"] == 3
    assert [m["data"]["text"] for m in msgs] == ["Reply 1 of 3", "Reply 2 of 3", "Reply 3 of 3"]


def test_client_stream(client, servers):
    events, end, msgs = call(client, servers.plain, "Sum", [{"text": "a"}, {"text": "b"}, {"text": "c"}])
    assert end["code_name"] == "OK"
    assert msgs[0]["data"] == {"count": 3, "texts": ["a", "b", "c"]}
    assert [e["index"] for e in events if e["type"] == "sent"] == [0, 1, 2]


def test_bidi_stream(client, servers):
    _, end, msgs = call(client, servers.plain, "Chat", [{"text": "one"}, {"text": "two"}])
    assert end["code_name"] == "OK"
    assert [m["data"]["text"] for m in msgs] == ["You said one", "You said two"]


def test_deadline_exceeded(client, servers):
    _, end, _ = call(client, servers.plain, "Echo", [{"text": "slow", "sleep_ms": 3000}], timeout=0.5)
    assert end["code_name"] == "DEADLINE_EXCEEDED"


@pytest.mark.parametrize("code", ["NOT_FOUND", "UNAVAILABLE"])
def test_error_statuses(client, servers, code):
    _, end, msgs = call(client, servers.plain, "Echo", [{"text": "item", "fail": code}])
    assert end["code_name"] == code and not msgs
    assert end["message"].startswith("No item called item." if code == "NOT_FOUND" else "The demo server is pretending to be down.")


def test_invalid_argument_details_are_decoded(client, servers):
    _, end, _ = call(client, servers.plain, "Echo", [{"fail": "INVALID_ARGUMENT"}])
    assert end["code_name"] == "INVALID_ARGUMENT" and end["message"] == "The request is not valid."
    assert ["x-trailer", "failed"] in end["trailers"]
    details = end["details"]
    assert details[0]["@type"] == "type.googleapis.com/google.rpc.BadRequest"
    assert details[0]["fieldViolations"] == [{"field": "text", "description": "must not be empty"},
                                             {"field": "tags[0]", "description": "must be lowercase"}]


def test_error_in_the_middle_of_a_stream_keeps_the_replies(client, servers):
    _, end, msgs = call(client, servers.plain, "Chat", [{"text": "ok"}, {"text": "x", "fail": "NOT_FOUND"}])
    assert end["code_name"] == "NOT_FOUND"
    assert [m["data"]["text"] for m in msgs] == ["You said ok"]


def test_server_not_running_is_unavailable(client):
    _, end, _ = call(client, 1, "Echo", [{"text": "x"}], timeout=3)
    assert end["code_name"] == "UNAVAILABLE"


def test_bad_request_message_is_explained(client, servers):
    r = client.post("/api/studio/http/grpc/call", json={"target": f"127.0.0.1:{servers.plain}", "service": "demo.v1.Demo", "method": "Echo",
                                                        "messages": [{"colour": "RED"}], "proto_files": protos()})
    assert r.status_code == 400 and "colour" in r.json()["detail"]


def test_large_messages(client, servers):
    _, end, msgs = call(client, servers.plain, "Echo", [{"text": "big", "pad_bytes": 5_000_000}])
    assert end["code_name"] == "OK" and len(msgs[0]["data"]["padding"]) == 5_000_000
    big = "y" * 6_000_000
    _, end, msgs = call(client, servers.plain, "Echo", [{"text": big}])
    assert end["code_name"] == "OK" and msgs[0]["data"]["text"] == "Hello " + big


def test_tls_with_the_self_signed_certificate(client, servers):
    tls = {"enabled": True, "ca_cert": servers.cert_pem.decode()}
    r = client.post("/api/studio/http/grpc/reflect", json={"target": f"localhost:{servers.tls}", "tls": tls})
    assert r.status_code == 200, r.text
    _, end, msgs = call(client, servers.tls, "Echo", [{"text": "secure"}], tls=tls)
    assert end["code_name"] == "OK" and msgs[0]["data"]["text"] == "Hello secure"


def test_tls_without_trusting_the_certificate_fails_readably(client, servers):
    _, end, _ = call(client, servers.tls, "Echo", [{"text": "x"}], tls={"enabled": True}, timeout=5)
    assert end["code_name"] == "UNAVAILABLE"


def test_tls_against_a_plaintext_port_fails_readably(client, servers):
    _, end, _ = call(client, servers.plain, "Echo", [{"text": "x"}], tls={"enabled": True}, timeout=5)
    assert end["code_name"] == "UNAVAILABLE"


@pytest.fixture(scope="module")
def live_url():
    """The routes served by uvicorn: interactive streams need a response that really streams."""
    import socket
    import threading
    import time
    import uvicorn
    app = FastAPI()
    api = APIRouter(prefix="/api/studio/http")
    api.include_router(http_grpc.grpc_router)
    app.include_router(api)
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    for _ in range(200):
        if server.started:
            break
        time.sleep(0.02)
    yield f"http://127.0.0.1:{port}/api/studio/http/grpc"
    server.should_exit = True
    t.join(5)


def test_interactive_bidi_stream(live_url, servers):
    """Messages added with /send while the call runs, then /end."""
    import threading
    import time
    import httpx
    body = {"target": f"127.0.0.1:{servers.plain}", "service": "demo.v1.Demo", "method": "Chat", "messages": [{"text": "first"}],
            "proto_files": protos(), "interactive": True, "call_id": "it-1"}
    lines = []

    def run():
        with httpx.stream("POST", f"{live_url}/call", json=body, timeout=20) as r:
            for line in r.iter_lines():
                if line.strip():
                    lines.append(json.loads(line))

    def wait(n):
        for _ in range(200):
            if sum(e["type"] == "message" for e in lines) >= n:
                return
            time.sleep(0.05)

    t = threading.Thread(target=run)
    t.start()
    wait(1)
    assert httpx.post(f"{live_url}/call/it-1/send", json={"message": {"text": "second"}}).status_code == 200
    wait(2)
    assert httpx.post(f"{live_url}/call/it-1/end", json={}).status_code == 200
    t.join(10)
    assert [e["data"]["text"] for e in lines if e["type"] == "message"] == ["You said first", "You said second"]
    assert lines[-1]["code_name"] == "OK"
    assert httpx.post(f"{live_url}/call/it-1/send", json={"message": {"text": "late"}}).status_code == 410
