"""SSH workflow steps (studio/ssh_routes.py) with paramiko replaced by a fake: authentication choices,
host key policy, command results, SFTP upload and download, and readable errors."""
import base64
import sys
import types

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from studio import ssh_routes


# ---------------------------------------------------------------- a fake paramiko

class SSHException(Exception): pass
class AuthenticationException(SSHException): pass
class PasswordRequiredException(AuthenticationException): pass
class BadHostKeyException(SSHException): pass


class MissingHostKeyPolicy:
    def missing_host_key(self, client, hostname, key):
        pass


class RejectPolicy(MissingHostKeyPolicy):
    def missing_host_key(self, client, hostname, key):
        raise SSHException(f"Server {hostname!r} not found in known_hosts")


class FakeKey:
    def get_name(self): return "ssh-ed25519"
    def get_base64(self): return "AAAAC3Nza"


class HostKeys(dict):
    def load(self, path): self["loaded"] = path
    def add(self, host, kind, key): self[host] = (kind, key)


class Channel:
    def __init__(self, script):
        self.out, self.err, self.code = list(script.get("out", [])), list(script.get("err", [])), script.get("code", 0)
        self.hang = script.get("hang", False)
        self.sent, self.command = b"", None
    def exec_command(self, c): self.command = c
    def sendall(self, b): self.sent += b
    def shutdown_write(self): pass
    def recv_ready(self): return bool(self.out)
    def recv(self, n): return self.out.pop(0)
    def recv_stderr_ready(self): return bool(self.err)
    def recv_stderr(self, n): return self.err.pop(0)
    def exit_status_ready(self): return not self.hang and not self.out and not self.err
    def recv_exit_status(self): return self.code
    def close(self): pass


class Sftp:
    files = {}
    def putfo(self, f, path): Sftp.files[path] = f.read()
    def chmod(self, path, mode): Sftp.files[path + ":mode"] = mode
    def stat(self, path):
        if path not in Sftp.files: raise FileNotFoundError(2, "No such file")
        return types.SimpleNamespace(st_size=len(Sftp.files[path]))
    def getfo(self, path, buf): buf.write(Sftp.files[path])
    def close(self): pass


class SSHClient:
    last = None
    behaviour = {}
    def __init__(self):
        SSHClient.last = self
        self.keys, self.policy, self.kw, self.closed, self.channel = HostKeys(), None, None, False, None
    def load_system_host_keys(self): pass
    def get_host_keys(self): return self.keys
    def set_missing_host_key_policy(self, p): self.policy = p
    def connect(self, **kw):
        self.kw = kw
        b = SSHClient.behaviour
        if b.get("unknown_host"):
            self.policy.missing_host_key(self, f"[{kw['hostname']}]:{kw['port']}", FakeKey())
        if b.get("raise"):
            raise b["raise"]
    def get_transport(self):
        me = self
        class T:
            def open_session(self, timeout=None):
                me.channel = Channel(SSHClient.behaviour.get("channel", {}))
                return me.channel
        return T()
    def open_sftp(self): return Sftp()
    def close(self): self.closed = True


class PKey:
    @staticmethod
    def from_path(path, password=None):
        text = open(path).read()
        if "ENCRYPTED" in text and not password:
            raise PasswordRequiredException("needs passphrase")
        return ("pkey", text.strip(), password)


fake = types.SimpleNamespace(SSHClient=SSHClient, MissingHostKeyPolicy=MissingHostKeyPolicy, RejectPolicy=RejectPolicy,
                             SSHException=SSHException, AuthenticationException=AuthenticationException,
                             PasswordRequiredException=PasswordRequiredException, BadHostKeyException=BadHostKeyException, PKey=PKey)


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setitem(sys.modules, "paramiko", fake)
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    SSHClient.behaviour = {}
    Sftp.files = {}
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(ssh_routes.router)
    app.include_router(api)
    return TestClient(app)


BASE = {"host": "srv.example", "port": 2222, "user": "deploy"}


def test_exec_with_password(client):
    SSHClient.behaviour = {"channel": {"out": [b" 10:00 up 3 days\n", b"Filesystem\n"], "err": [b"warn\n"], "code": 0}}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "auth": "password", "password": "pw", "command": "uptime && df -h", "stdin": "data"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["stdout"] == " 10:00 up 3 days\nFilesystem\n" and j["stderr"] == "warn\n" and j["exitCode"] == 0 and j["timedOut"] is False
    c = SSHClient.last
    assert c.kw["hostname"] == "srv.example" and c.kw["port"] == 2222 and c.kw["username"] == "deploy"
    assert c.kw["password"] == "pw" and c.kw["allow_agent"] is False and c.kw["look_for_keys"] is False
    assert c.channel.command == "uptime && df -h" and c.channel.sent == b"data" and c.closed


def test_exec_exit_code_and_time_limit(client):
    SSHClient.behaviour = {"channel": {"code": 2}}
    assert client.post("/api/studio/ssh/exec", json={**BASE, "command": "false"}).json()["exitCode"] == 2
    SSHClient.behaviour = {"channel": {"hang": True}}
    j = client.post("/api/studio/ssh/exec", json={**BASE, "command": "sleep 99", "timeout": 0.2}).json()
    assert j["timedOut"] is True and j["exitCode"] is None


def test_agent_key_text_and_key_file(client, tmp_path):
    client.post("/api/studio/ssh/exec", json={**BASE, "auth": "agent", "command": "id"})
    assert SSHClient.last.kw["allow_agent"] is True and SSHClient.last.kw["look_for_keys"] is True

    client.post("/api/studio/ssh/exec", json={**BASE, "auth": "key", "privateKey": "-----BEGIN KEY-----\nabc\n-----END KEY-----", "command": "id"})
    assert SSHClient.last.kw["pkey"][0] == "pkey" and "abc" in SSHClient.last.kw["pkey"][1]
    r = client.post("/api/studio/ssh/exec", json={**BASE, "auth": "key", "privateKey": "ENCRYPTED", "command": "id"})
    assert r.status_code == 400 and "passphrase" in r.json()["detail"]
    assert client.post("/api/studio/ssh/exec", json={**BASE, "auth": "key", "privateKey": "ENCRYPTED", "passphrase": "p", "command": "id"}).status_code == 200

    key = tmp_path / "id_ed25519"
    key.write_text("k")
    client.post("/api/studio/ssh/exec", json={**BASE, "auth": "keyfile", "keyFile": str(key), "passphrase": "pp", "command": "id"})
    assert SSHClient.last.kw["key_filename"] == str(key) and SSHClient.last.kw["passphrase"] == "pp"
    r = client.post("/api/studio/ssh/exec", json={**BASE, "auth": "keyfile", "keyFile": str(tmp_path / "nope"), "command": "id"})
    assert r.status_code == 400 and "not found" in r.json()["detail"]


def test_missing_secrets_are_explained(client):
    r = client.post("/api/studio/ssh/exec", json={**BASE, "auth": "password", "command": "id"})
    assert r.status_code == 400 and "secret variable" in r.json()["detail"]
    assert client.post("/api/studio/ssh/exec", json={**BASE, "command": "  "}).status_code == 400


def test_new_server_is_trusted_and_remembered(client, tmp_path):
    SSHClient.behaviour = {"unknown_host": True}
    assert client.post("/api/studio/ssh/exec", json={**BASE, "command": "id"}).status_code == 200
    kh = tmp_path / "ssh" / "known_hosts"
    assert kh.read_text() == "[srv.example]:2222 ssh-ed25519 AAAAC3Nza\n"
    # next time the list is loaded
    client.post("/api/studio/ssh/exec", json={**BASE, "command": "id"})
    assert SSHClient.last.keys["loaded"] == str(kh)


def test_strict_refuses_unknown_servers(client, tmp_path):
    SSHClient.behaviour = {"unknown_host": True}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "knownHosts": "strict", "command": "id"})
    assert r.status_code == 400 and "not a known server" in r.json()["detail"]
    assert not (tmp_path / "ssh" / "known_hosts").exists()


def test_strict_accepts_servers_in_the_users_known_hosts_when_devvys_file_exists(client, tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / ".ssh").mkdir(parents=True)
    # A line that cannot be parsed first: it must not hide the rest of the file.
    (home / ".ssh" / "known_hosts").write_text("@cert-authority *.corp ssh-rsa AAAA\nbroken-line\n"
                                                 "[srv.example]:2222 ssh-ed25519 AAAAC3Nza\n")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    kh = tmp_path / "ssh" / "known_hosts"
    kh.parent.mkdir(parents=True)
    kh.write_text("other.example ssh-ed25519 AAAAOTHER\n")
    SSHClient.behaviour = {"unknown_host": True}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "knownHosts": "strict", "command": "id"})
    assert r.status_code == 200, r.text
    assert kh.read_text() == "other.example ssh-ed25519 AAAAOTHER\n"  # strict never writes


def test_a_different_key_in_known_hosts_is_refused_in_every_mode(client, tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / ".ssh").mkdir(parents=True)
    (home / ".ssh" / "known_hosts").write_text("[srv.example]:2222 ssh-ed25519 AAAADIFFERENT\n")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    SSHClient.behaviour = {"unknown_host": True}
    for mode in ("strict", "accept-new"):
        r = client.post("/api/studio/ssh/exec", json={**BASE, "knownHosts": mode, "command": "id"})
        assert r.status_code == 400 and "has changed" in r.json()["detail"]
    assert not (tmp_path / "ssh" / "known_hosts").exists()


def test_hashed_and_wildcard_known_hosts_entries():
    import base64, hashlib, hmac
    salt = b"0123456789abcdefghij"
    digest = hmac.new(salt, b"db.internal", hashlib.sha1).digest()
    hashed = f"|1|{base64.b64encode(salt).decode()}|{base64.b64encode(digest).decode()}"
    assert ssh_routes._host_matches(hashed, "db.internal") and not ssh_routes._host_matches(hashed, "db.other")
    assert ssh_routes._host_matches("*.example,!bad.example", "a.example")
    assert not ssh_routes._host_matches("*.example,!bad.example", "bad.example")


def test_changed_host_key_and_login_errors(client):
    SSHClient.behaviour = {"raise": BadHostKeyException("changed")}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "command": "id"})
    assert r.status_code == 400 and "has changed" in r.json()["detail"]
    SSHClient.behaviour = {"raise": AuthenticationException("Authentication failed.")}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "auth": "password", "password": "x", "command": "id"})
    assert r.status_code == 400 and "refused the login for deploy" in r.json()["detail"]
    SSHClient.behaviour = {"raise": OSError("Connection refused")}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "command": "id"})
    assert r.status_code == 502 and "Could not connect to srv.example:2222" in r.json()["detail"]


def test_upload_and_download(client):
    data = base64.b64encode(b"hello,world\n").decode()
    r = client.post("/api/studio/ssh/upload", json={**BASE, "remotePath": "~/reports/a.csv", "contentBase64": data, "mode": "640"})
    assert r.status_code == 200 and r.json() == {"path": "~/reports/a.csv", "size": 12}
    assert Sftp.files["reports/a.csv"] == b"hello,world\n" and Sftp.files["reports/a.csv:mode"] == 0o640
    r = client.post("/api/studio/ssh/download", json={**BASE, "remotePath": "~/reports/a.csv"}).json()
    assert r["name"] == "a.csv" and r["size"] == 12 and base64.b64decode(r["contentBase64"]) == b"hello,world\n"
    r = client.post("/api/studio/ssh/download", json={**BASE, "remotePath": "/etc/missing"})
    assert r.status_code == 400 and "Could not read /etc/missing" in r.json()["detail"]
    assert client.post("/api/studio/ssh/upload", json={**BASE, "remotePath": "x", "contentBase64": "@@"}).status_code == 400
    assert client.post("/api/studio/ssh/upload", json={**BASE, "remotePath": "x", "contentBase64": data, "mode": "rw"}).status_code == 400


def test_refused_in_public_mode(client, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    for path in ("exec", "upload", "download"):
        assert client.post(f"/api/studio/ssh/{path}", json={**BASE, "command": "id", "remotePath": "x"}).status_code == 404


def test_real_paramiko_reads_a_key_given_as_text():
    paramiko = pytest.importorskip("paramiko")
    import io
    key = paramiko.RSAKey.generate(1024)
    buf = io.StringIO()
    key.write_private_key(buf)
    loaded = ssh_routes._load_private_key(paramiko, buf.getvalue(), "")
    assert loaded.get_base64() == key.get_base64()
