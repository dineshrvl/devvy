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
    def open_sftp(self): return SSHClient.behaviour.get("sftp") or Sftp()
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


# ---------------------------------------------------------------- expected fingerprint, SFTP browser, probe

def test_new_server_must_have_the_confirmed_fingerprint(client, tmp_path):
    good = ssh_routes.fingerprint(FakeKey())
    assert good.startswith("SHA256:")
    SSHClient.behaviour = {"unknown_host": True}
    r = client.post("/api/studio/ssh/exec", json={**BASE, "command": "id", "expectFingerprint": "SHA256:somethingelse"})
    assert r.status_code == 400 and "not the one you confirmed" in r.json()["detail"]
    assert not (tmp_path / "ssh" / "known_hosts").exists()
    r = client.post("/api/studio/ssh/exec", json={**BASE, "command": "id", "expectFingerprint": good.removeprefix("SHA256:")})
    assert r.status_code == 200 and (tmp_path / "ssh" / "known_hosts").exists()


class Attr:
    def __init__(self, name, mode, size=0, mtime=0):
        self.filename, self.st_mode, self.st_size, self.st_mtime = name, mode, size, mtime


class Tree:
    """An SFTP server's files: path -> bytes for files, None for folders."""
    def __init__(self):
        self.fs = {"/home/deploy": None, "/home/deploy/app": None, "/home/deploy/app/.env": b"A=1\n",
                   "/home/deploy/notes.txt": b"hello\n", "/home/deploy/blob.bin": b"\x00\x01", "/home/deploy/empty": None}
        self.modes = {}
    def _abs(self, p):
        import posixpath
        return posixpath.normpath(p if p.startswith("/") else posixpath.join("/home/deploy", p))
    def _attr(self, p):
        import stat
        p = self._abs(p)
        if p not in self.fs:
            raise FileNotFoundError(2, "No such file", p)
        v = self.fs[p]
        return Attr(p.rsplit("/", 1)[1], (stat.S_IFDIR | 0o755) if v is None else (stat.S_IFREG | self.modes.get(p, 0o644)), 0 if v is None else len(v), 1700000000)
    def normalize(self, p): return self._abs(p)
    def listdir_attr(self, p):
        p = self._abs(p)
        if self.fs.get(p, b"") is not None:
            raise FileNotFoundError(2, "Not a folder", p)
        return [self._attr(k) for k in self.fs if k.rsplit("/", 1)[0] == p and k != p]
    def listdir(self, p): return [a.filename for a in self.listdir_attr(p)]
    def stat(self, p): return self._attr(p)
    lstat = stat
    def readlink(self, p): return ""
    def mkdir(self, p, mode=0o777):
        if self._abs(p) in self.fs:
            raise OSError(4, "Failure")
        self.fs[self._abs(p)] = None
    def rename(self, a, b): self.fs[self._abs(b)] = self.fs.pop(self._abs(a))
    def remove(self, p): del self.fs[self._abs(p)]
    def rmdir(self, p): del self.fs[self._abs(p)]
    def chmod(self, p, mode): self.modes[self._abs(p)] = mode
    def getfo(self, p, buf): buf.write(self.fs[self._abs(p)])
    def putfo(self, f, p): self.fs[self._abs(p)] = f.read()
    def close(self): pass


def sftp(client, op, **body):
    return client.post(f"/api/studio/ssh/sftp/{op}", json={**BASE, **body})


def test_sftp_browse_edit_and_manage(client):
    tree = Tree()
    SSHClient.behaviour = {"sftp": tree}
    j = sftp(client, "list", path="~").json()
    assert j["cwd"] == "/home/deploy"
    assert [e["name"] for e in j["entries"]] == ["app", "empty", "blob.bin", "notes.txt"]  # folders first
    assert j["entries"][3] == {"name": "notes.txt", "type": "file", "size": 6, "mode": "0644", "mtime": 1700000000}
    assert sftp(client, "read", path="notes.txt").json()["text"] == "hello\n"
    assert sftp(client, "read", path="blob.bin").status_code == 415
    assert sftp(client, "write", path="notes.txt", text="bye\n").json()["size"] == 4 and tree.fs["/home/deploy/notes.txt"] == b"bye\n"
    assert sftp(client, "mkdir", path="logs").status_code == 200 and tree.fs["/home/deploy/logs"] is None
    assert sftp(client, "rename", path="notes.txt", to="app/.env").status_code == 409
    assert sftp(client, "rename", path="notes.txt", to="n.txt").status_code == 200 and "/home/deploy/n.txt" in tree.fs
    assert sftp(client, "chmod", path="n.txt", mode="600").json()["mode"] == "0600"
    assert sftp(client, "chmod", path="n.txt", mode="rwx").status_code == 400
    assert sftp(client, "stat", path="n.txt").json()["mode"] == "0600"
    r = sftp(client, "delete", path="app")
    assert r.status_code == 400 and "not empty" in r.json()["detail"]
    assert sftp(client, "delete", path="empty").status_code == 200 and "/home/deploy/empty" not in tree.fs
    assert sftp(client, "delete", path="n.txt").status_code == 200
    r = sftp(client, "list", path="/nope")
    assert r.status_code == 400 and "Not found" in r.json()["detail"]


def test_sftp_path_safety(client):
    SSHClient.behaviour = {"sftp": Tree()}
    for p in ("/", "~", ".", "..", "a/.."):
        r = sftp(client, "delete", path=p)
        assert r.status_code == 400 and "Refusing" in r.json()["detail"], p
    assert sftp(client, "read", path="a\x00b").status_code == 400
    assert sftp(client, "rename", path="x", to="").status_code == 400
    big = "x" * (ssh_routes.MAX_TEXT + 1)
    assert sftp(client, "write", path="big.txt", text=big).status_code == 413


def test_sftp_and_probe_refused_in_public_mode(client, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    for op in ("list", "stat", "mkdir", "rename", "delete", "chmod", "read", "write"):
        assert sftp(client, op, path="x").status_code == 404
    assert client.post("/api/studio/ssh/probe", json=BASE).status_code == 404


class BadAuthenticationType(AuthenticationException):
    def __init__(self, msg, types_):
        super().__init__(msg)
        self.allowed_types = types_


class Transport:
    def __init__(self, sock):
        self.remote_version, self.remote_cipher, self.remote_mac, self.host_key_type = "", "", "", ""
        self.preferred_kex = ("curve25519-sha256",)
    def start_client(self, timeout=None):
        self.remote_version = "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13"
        self.remote_cipher, self.remote_mac, self.host_key_type = "chacha20-poly1305@openssh.com", "", "ssh-ed25519"
    def get_remote_server_key(self): return FakeKey()
    def auth_none(self, user): raise BadAuthenticationType("no", ["publickey", "password"])
    def close(self): pass


def test_probe_reports_the_server_and_hints(client, monkeypatch):
    import socket
    fake.Transport, fake.BadAuthenticationType, fake.Message = Transport, BadAuthenticationType, object

    class Sock:
        def getpeername(self): return ("192.0.2.7", 2222)
    monkeypatch.setattr(socket, "create_connection", lambda addr, timeout=None: Sock())
    j = client.post("/api/studio/ssh/probe", json=BASE).json()
    assert [s["id"] for s in j["steps"]] == ["tcp", "ssh", "hostkey", "auth"] and all(s["ok"] for s in j["steps"])
    assert j["banner"].startswith("SSH-2.0-OpenSSH_9.6")
    assert j["hostKey"] == {"type": "ssh-ed25519", "fingerprint": ssh_routes.fingerprint(FakeKey()), "known": "new"}
    assert j["authMethods"] == ["publickey", "password"] and any("PasswordAuthentication no" in h for h in j["hints"])
    assert j["login"] is None

    j = client.post("/api/studio/ssh/probe", json={**BASE, "login": True, "auth": "password", "password": "pw"}).json()
    assert j["login"]["ok"] is True

    def refuse(addr, timeout=None):
        raise ConnectionRefusedError(111, "Connection refused")
    monkeypatch.setattr(socket, "create_connection", refuse)
    j = client.post("/api/studio/ssh/probe", json=BASE).json()
    assert j["steps"][0]["ok"] is False and "Nothing listens" in j["hints"][0]
    assert client.post("/api/studio/ssh/probe", json={**BASE, "host": "a b"}).status_code == 400
