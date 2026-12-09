"""Network diagnostics (studio/net_routes.py): host validation, argument lists without a shell,
who may call, rate limits, and each check with the network mocked."""
import socket
import ssl
import subprocess
import sys
import types

import pytest
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

from public_guard import NEVER_PUBLIC
from ratelimit import Limiter
from studio import net_routes
from studio.net_routes import check_host, ping_args, traceroute_args


def make_app(pair=False):
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(net_routes.router)
    app.include_router(api)
    if pair:
        @app.middleware("http")
        async def mark(request, call_next):
            request.scope["devvy_auth"] = "pair"
            return await call_next(request)
    return app


@pytest.fixture(autouse=True)
def fresh_limits(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.setattr(net_routes, "_limits", {k: Limiter(1000, 60) for k in net_routes._limits})


@pytest.fixture
def client():
    return TestClient(make_app())


class FakeRun:
    """Stands in for subprocess.run and records what it was asked to start."""

    def __init__(self, stdout=b"", code=0):
        self.calls = []
        self.stdout, self.code = stdout, code

    def __call__(self, args, **kw):
        self.calls.append((args, kw))
        return subprocess.CompletedProcess(args, self.code, self.stdout, b"")


@pytest.mark.parametrize("host,want", [
    ("example.com", "example.com"), ("Example.COM.", "Example.COM"), ("192.0.2.1", "192.0.2.1"), ("[2001:db8::1]", "2001:db8::1"),
    ("2001:DB8:0:0::1", "2001:db8::1"), ("_sip._tcp.example.com", "_sip._tcp.example.com"), ("xn--bcher-kva.example", "xn--bcher-kva.example"),
])
def test_accepts_hosts(host, want):
    assert check_host(host) == want


@pytest.mark.parametrize("host", [
    "", "-c 1", "-oProxyCommand=x", "a;rm -rf /", "a b", "$(id)", "`id`", "a|b", "host&", "a..b", "-example.com", "example-.com",
    "a" * 64 + ".com", ".".join(["a" * 50] * 6), "http://example.com", "example.com/x", "a\nb",
])
def test_refuses_hosts_that_could_be_options_or_shell(host):
    with pytest.raises(HTTPException) as e:
        check_host(host)
    assert e.value.status_code == 400


def test_argument_lists_per_platform(monkeypatch):
    monkeypatch.setattr(sys, "platform", "linux")
    assert ping_args("example.com", 3, "6") == ["ping", "-c", "3", "-W", "2", "-6", "example.com"]
    assert traceroute_args("example.com", 20, "any") == ["traceroute", "-m", "20", "-q", "3", "-w", "2", "example.com"]
    monkeypatch.setattr(sys, "platform", "win32")
    assert ping_args("example.com", 4, "4") == ["ping", "-n", "4", "-w", "2000", "-4", "example.com"]
    assert traceroute_args("example.com", 30, "any")[:3] == ["tracert", "-h", "30"]
    monkeypatch.setattr(sys, "platform", "darwin")
    assert ping_args("example.com", 2, "6") == ["ping6", "-c", "2", "example.com"]
    assert traceroute_args("example.com", 10, "6")[0] == "traceroute6"


def test_ping_runs_without_a_shell(client, monkeypatch):
    fake = FakeRun(b"PING example.com ... 4 packets transmitted, 4 received, 0% packet loss\n")
    monkeypatch.setattr(subprocess, "run", fake)
    monkeypatch.setattr(net_routes.shutil, "which", lambda name: f"/usr/bin/{name}")
    monkeypatch.setattr(sys, "platform", "linux")
    r = client.post("/api/studio/net/ping", json={"host": "example.com", "count": 4})
    assert r.status_code == 200, r.text
    body = r.json()
    assert "4 received" in body["stdout"] and body["exitCode"] == 0
    args, kw = fake.calls[0]
    assert args == ["/usr/bin/ping", "-c", "4", "-W", "2", "example.com"]
    assert kw["shell"] is False and kw["timeout"] > 0


def test_injection_never_reaches_a_process(client, monkeypatch):
    fake = FakeRun()
    monkeypatch.setattr(subprocess, "run", fake)
    for host in ["example.com; id", "-f example.com", "$(reboot)"]:
        r = client.post("/api/studio/net/ping", json={"host": host})
        assert r.status_code == 400
        r = client.post("/api/studio/net/traceroute", json={"host": host})
        assert r.status_code == 400
    assert fake.calls == []


def test_count_and_hops_are_bounded(client):
    assert client.post("/api/studio/net/ping", json={"host": "example.com", "count": 500}).status_code == 422
    assert client.post("/api/studio/net/traceroute", json={"host": "example.com", "maxHops": 0}).status_code == 422


def test_timeout_is_reported(client, monkeypatch):
    def slow(args, **kw):
        raise subprocess.TimeoutExpired(args, kw["timeout"], output=b"partial")
    monkeypatch.setattr(subprocess, "run", slow)
    monkeypatch.setattr(net_routes.shutil, "which", lambda name: f"/usr/bin/{name}")
    r = client.post("/api/studio/net/traceroute", json={"host": "192.0.2.1", "maxHops": 5})
    assert r.status_code == 200 and r.json()["timedOut"] is True and r.json()["stdout"] == "partial"


def test_missing_program(client, monkeypatch):
    monkeypatch.setattr(net_routes.shutil, "which", lambda name: None)
    r = client.post("/api/studio/net/traceroute", json={"host": "example.com"})
    assert r.status_code == 501 and "not installed" in r.json()["detail"]


def test_refused_in_public_mode_on_a_remote_runner_and_for_paired_sites(monkeypatch):
    assert "net" in NEVER_PUBLIC
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    c = TestClient(make_app())
    assert c.post("/api/studio/net/tcp", json={"host": "example.com", "port": 443}).status_code == 404
    assert c.get("/api/studio/net/interfaces").status_code == 404
    monkeypatch.delenv("DEVVY_PUBLIC")
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert c.post("/api/studio/net/dns", json={"name": "example.com"}).status_code == 404
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE")
    paired = TestClient(make_app(pair=True))
    r = paired.post("/api/studio/net/tcp", json={"host": "192.168.1.1", "port": 22})
    assert r.status_code == 403


def test_rate_limited(client, monkeypatch):
    monkeypatch.setattr(net_routes, "_limits", {**net_routes._limits, "tcp": Limiter(2, 60)})
    monkeypatch.setattr(net_routes, "tcp_check", lambda h, p, t: {"open": True})
    codes = [client.post("/api/studio/net/tcp", json={"host": "example.com", "port": 80}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


class FakeSock:
    def __init__(self, outcome):
        self.outcome = outcome

    def settimeout(self, t):
        pass

    def connect(self, addr):
        if self.outcome:
            raise self.outcome

    def close(self):
        pass


def test_tcp_open_refused_and_filtered(monkeypatch):
    infos = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.0.2.10", 443))]
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: infos)
    monkeypatch.setattr(socket, "socket", lambda *a: FakeSock(None))
    r = net_routes.tcp_check("example.com", 443, 2)
    assert r["open"] is True and r["address"] == "192.0.2.10"
    monkeypatch.setattr(socket, "socket", lambda *a: FakeSock(ConnectionRefusedError()))
    r = net_routes.tcp_check("example.com", 443, 2)
    assert r["open"] is False and "Refused" in r["error"]
    monkeypatch.setattr(socket, "socket", lambda *a: FakeSock(socket.timeout()))
    assert "Timed out" in net_routes.tcp_check("example.com", 443, 2)["error"]


def test_tcp_name_not_resolved(monkeypatch):
    def fail(*a, **k):
        raise socket.gaierror(-2, "Name or service not known")
    monkeypatch.setattr(socket, "getaddrinfo", fail)
    r = net_routes.tcp_check("nonexistent.example", 80, 1)
    assert r["open"] is False and "not resolved" in r["error"]


def test_dns_with_dnspython(monkeypatch):
    import dns.name
    import dns.rdata
    import dns.rdataclass
    import dns.rdatatype
    import dns.resolver
    import dns.rrset

    rrset = dns.rrset.from_text("example.com.", 300, "IN", "A", "192.0.2.1", "192.0.2.2")
    seen = {}

    class R:
        def __init__(self, configure=True):
            self.nameservers = ["198.51.100.53"]

        def resolve(self, name, rtype, raise_on_no_answer=True):
            seen["q"] = (name, rtype, self.nameservers)
            return types.SimpleNamespace(rrset=rrset, canonical_name=dns.name.from_text("example.com."))

    monkeypatch.setattr(dns.resolver, "Resolver", R)
    r = net_routes.dns_lookup("example.com", "a", "9.9.9.9")
    assert seen["q"] == ("example.com", "A", ["9.9.9.9"])
    assert [a["value"] for a in r["answers"]] == ["192.0.2.1", "192.0.2.2"] and r["answers"][0]["ttl"] == 300
    assert "canonicalName" not in r


def test_dns_ptr_uses_reverse_name(monkeypatch):
    import dns.resolver
    seen = {}

    class R:
        def __init__(self, configure=True):
            self.nameservers = []

        def resolve(self, name, rtype, raise_on_no_answer=True):
            seen["name"] = name
            raise dns.resolver.NXDOMAIN()

    monkeypatch.setattr(dns.resolver, "Resolver", R)
    r = net_routes.dns_lookup("2001:db8::1", "PTR", None)
    assert seen["name"].endswith(".8.b.d.0.1.0.0.2.ip6.arpa")
    assert "NXDOMAIN" in r["error"]


def test_dns_refuses_bad_type_and_server():
    with pytest.raises(HTTPException):
        net_routes.dns_lookup("example.com", "ANY", None)
    with pytest.raises(HTTPException):
        net_routes.dns_lookup("example.com", "A", "dns.example.com")


def _self_signed(host="example.test"):
    import datetime

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, host)])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(0x1234)
            .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=30))
            .add_extension(x509.SubjectAlternativeName([x509.DNSName(host)]), critical=False).sign(key, hashes.SHA256()))
    return cert.public_bytes(serialization.Encoding.DER)


def test_describe_certificate():
    d = net_routes.describe_cert(_self_signed())
    assert d["subject"] == "CN=example.test" and d["selfSigned"] is True
    assert d["names"] == ["example.test"] and d["key"] == "EC secp256r1" and d["serial"] == "1234"
    assert 28 <= d["daysLeft"] <= 30 and len(d["sha256"].split(":")) == 32


def test_tls_falls_back_to_show_an_untrusted_certificate(monkeypatch):
    der = _self_signed()

    class Raw:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def getpeername(self):
            return ("192.0.2.5", 443)

    class Wrapped(Raw):
        def getpeercert(self, binary_form=False):
            return der

        def version(self):
            return "TLSv1.3"

        def cipher(self):
            return ("TLS_AES_128_GCM_SHA256", "TLSv1.3", 128)

        def selected_alpn_protocol(self):
            return None

        def get_unverified_chain(self):
            return [der]

    class Ctx:
        check_hostname = True
        verify_mode = ssl.CERT_REQUIRED

        def wrap_socket(self, raw, server_hostname=None):
            if self.verify_mode != ssl.CERT_NONE:
                e = ssl.SSLCertVerificationError("certificate verify failed")
                e.verify_message = "self-signed certificate"
                raise e
            return Wrapped()

    monkeypatch.setattr(socket, "create_connection", lambda *a, **k: Raw())
    monkeypatch.setattr(ssl, "create_default_context", lambda: Ctx())
    r = net_routes.tls_check("example.test", 443, None)
    assert r["verified"] is False and r["verifyError"] == "self-signed certificate"
    assert r["protocol"] == "TLSv1.3" and r["certificate"]["subject"] == "CN=example.test" and r["chain"] == []


def test_interfaces_from_ip_json(monkeypatch):
    monkeypatch.setitem(sys.modules, "psutil", None)
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setattr(net_routes.shutil, "which", lambda name: "/usr/sbin/ip")
    out = b'[{"ifname":"eth0","flags":["BROADCAST","UP"],"mtu":1500,"address":"02:00:00:00:00:01","addr_info":[{"local":"192.0.2.7","prefixlen":24}]}]'
    fake = FakeRun(out)
    monkeypatch.setattr(subprocess, "run", fake)
    r = net_routes.list_interfaces()
    assert r == [{"name": "eth0", "up": True, "mtu": 1500, "speedMbps": None, "mac": "02:00:00:00:00:01", "addresses": ["192.0.2.7/24"]}]
    assert fake.calls[0][0] == ["/usr/sbin/ip", "-j", "address", "show"]
