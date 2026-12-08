"""Native gRPC through an HTTP proxy (studio/grpc_proxy.py): the choice of proxy and the channel options."""
import pytest

from studio import grpc_proxy as gp

NO_SYSTEM = {"system": lambda: {}, "system_bypass": lambda host: False}


def choose(address, typed=None, env=None, **kw):
    return gp.choose(address, typed, env=env or {}, **{**NO_SYSTEM, **kw})


def test_no_proxy_anywhere_is_direct_and_tells_grpc_not_to_look():
    c = choose("api.example.com:443")
    assert c.url is None
    assert gp.channel_options(c) == [("grpc.enable_http_proxy", 0)]


@pytest.mark.parametrize("name", ["grpc_proxy", "GRPC_PROXY", "https_proxy", "HTTPS_PROXY", "http_proxy", "HTTP_PROXY"])
def test_environment_in_either_case(name):
    c = choose("api.example.com:443", env={name: "http://proxy.corp:8080"})
    assert (c.url, c.source) == ("http://proxy.corp:8080", "environment")
    assert gp.channel_options(c) == [("grpc.http_proxy", "http://proxy.corp:8080")]


def test_grpc_proxy_wins_over_https_proxy():
    c = choose("a.example.com:443", env={"HTTPS_PROXY": "http://b:1", "grpc_proxy": "http://g:2"})
    assert c.url == "http://g:2"


def test_no_proxy_list():
    env = {"HTTPS_PROXY": "http://proxy:3128", "NO_PROXY": "internal.corp, .svc.local,10.0.0.0/8,api.example.com:8443"}
    assert choose("x.internal.corp:443", env=env).source == "no_proxy"
    assert choose("internal.corp:443", env=env).source == "no_proxy"
    assert choose("a.svc.local:50051", env=env).source == "no_proxy"
    assert choose("10.226.8.12:443", env=env).source == "no_proxy"
    assert choose("api.example.com:8443", env=env).source == "no_proxy"
    assert choose("api.example.com:443", env=env).url == "http://proxy:3128"
    assert choose("notinternal.corp:443", env=env).url == "http://proxy:3128"
    assert choose("any:1", env={"https_proxy": "http://p:1", "no_proxy": "*"}).url is None


def test_loopback_never_goes_through_a_proxy():
    env = {"HTTPS_PROXY": "http://proxy:3128"}
    for a in ("localhost:50051", "127.0.0.1:50051", "[::1]:50051", "dns:///localhost:50051", "unix:/tmp/s.sock"):
        assert choose(a, env=env).url is None, a


def test_system_proxy_when_the_environment_has_none():
    c = choose("api.example.com:443", system=lambda: {"https": "https://proxy.corp:8080"})
    # The Windows registry calls the proxy for https traffic https://; gRPC speaks plain HTTP to it.
    assert (c.url, c.source) == ("http://proxy.corp:8080", "system")
    bypass = choose("intranet:443", system=lambda: {"http": "http://p:80"}, system_bypass=lambda h: h == "intranet")
    assert bypass.url is None and bypass.source == "no_proxy"


def test_typed_proxy_wins_and_direct_turns_it_off():
    env = {"HTTPS_PROXY": "http://env:1"}
    assert choose("api.example.com:443", "proxy.corp:8080", env=env).url == "http://proxy.corp:8080"
    assert choose("api.example.com:443", "http://user:p%40ss@proxy.corp:8080", env=env).url == "http://user:p%40ss@proxy.corp:8080"
    c = choose("api.example.com:443", "direct", env=env)
    assert c.url is None and gp.channel_options(c) == [("grpc.enable_http_proxy", 0)]


@pytest.mark.parametrize("bad", ["socks5://p:1080", "ftp://p:21", "http://p:notaport", "http://p:8080/path"])
def test_unusable_typed_proxies_say_why(bad):
    with pytest.raises(gp.ProxyError):
        choose("api.example.com:443", bad)


def test_password_is_not_shown():
    c = choose("api.example.com:443", "http://me:secret@proxy:8080")
    assert "secret" not in c.shown and "secret" not in gp.describe(c)
    assert "proxy:8080" in gp.describe(c)


def test_target_hosts():
    assert gp.target_host("api.example.com:443") == "api.example.com"
    assert gp.target_host("[2001:db8::1]:443") == "2001:db8::1"
    assert gp.target_host("dns:///api.example.com:443") == "api.example.com"
    assert gp.target_host("ipv4:10.0.0.1:50051") == "10.0.0.1"
    assert gp.target_host("unix:/tmp/x.sock") is None


def test_channel_args_carry_the_proxy(monkeypatch):
    pytest.importorskip("grpc")
    from studio import http_grpc
    monkeypatch.setattr(gp.urllib.request, "getproxies", lambda: {})
    monkeypatch.delenv("no_proxy", raising=False)
    monkeypatch.delenv("NO_PROXY", raising=False)
    monkeypatch.delenv("grpc_proxy", raising=False)
    monkeypatch.delenv("GRPC_PROXY", raising=False)
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy.corp:3128")
    monkeypatch.setenv("https_proxy", "http://proxy.corp:3128")
    _, _, options = http_grpc._channel_args("grpcs://api.example.com:443", http_grpc.TlsOptions())
    assert ("grpc.http_proxy", "http://proxy.corp:3128") in options
    _, _, options = http_grpc._channel_args("api.example.com:443", http_grpc.TlsOptions(), "direct")
    assert ("grpc.enable_http_proxy", 0) in options and not any(k == "grpc.http_proxy" for k, _ in options)
    with pytest.raises(Exception) as e:
        http_grpc._channel_args("api.example.com:443", http_grpc.TlsOptions(), "socks5://p:1")
    assert getattr(e.value, "status_code", None) == 400


def test_connection_errors_say_how_the_call_was_routed():
    pytest.importorskip("grpc")
    from studio import http_grpc
    msg = http_grpc._hint("UNAVAILABLE", "failed to connect to all addresses; ipv4:10.226.8.12:443: Timeout", "directly (no proxy is set)")
    assert "10.226.8.12" in msg and "Options, Network" in msg and "Postman" in msg
    assert http_grpc._hint("NOT_FOUND", "nope", "directly") == "nope"


def test_a_call_really_goes_through_the_proxy():
    """A tiny CONNECT proxy in front of a real gRPC server: the call succeeds and the proxy saw it."""
    grpc = pytest.importorskip("grpc")
    import socket
    import threading
    from concurrent import futures

    seen = []

    def pipe(a, b):
        try:
            while True:
                d = a.recv(65536)
                if not d:
                    break
                b.sendall(d)
        except OSError:
            pass
        finally:
            for s in (a, b):
                try:
                    s.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

    def handle(client):
        head = b""
        while b"\r\n\r\n" not in head:
            head += client.recv(4096)
        line = head.split(b"\r\n", 1)[0].decode()
        seen.append(line)
        host, port = line.split()[1].rsplit(":", 1)
        upstream = socket.create_connection((host.strip("[]"), int(port)))
        client.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
        threading.Thread(target=pipe, args=(client, upstream), daemon=True).start()
        pipe(upstream, client)

    proxy = socket.socket()
    proxy.bind(("127.0.0.1", 0))
    proxy.listen(8)
    proxy_port = proxy.getsockname()[1]

    def serve():
        while True:
            try:
                c, _ = proxy.accept()
            except OSError:
                return
            threading.Thread(target=handle, args=(c,), daemon=True).start()

    threading.Thread(target=serve, daemon=True).start()

    server = grpc.server(futures.ThreadPoolExecutor(max_workers=2))
    server.add_generic_rpc_handlers((grpc.method_handlers_generic_handler("demo.Echo", {
        "Say": grpc.unary_unary_rpc_method_handler(lambda request, context: request)}),))
    port = server.add_insecure_port("0.0.0.0:0")
    server.start()
    try:
        # gRPC itself never sends a loopback target through a proxy: use this computer's network address.
        target = f"{_own_address()}:{port}"
        choice = gp.choose(target, f"127.0.0.1:{proxy_port}", env={})
        with grpc.insecure_channel(target, options=gp.channel_options(choice)) as ch:
            reply = ch.unary_unary("/demo.Echo/Say")(b"ping", timeout=10)
        assert reply == b"ping"
        assert seen and seen[0].startswith(f"CONNECT {target} ")
    finally:
        server.stop(0)
        proxy.close()


def _own_address() -> str:
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        pytest.skip("no network address to test with")
    finally:
        s.close()
