"""SSH steps for workflows: run a command on a server, upload or download a file over SFTP.

POST /api/studio/ssh/exec       {host, port, user, auth, ..., command, stdin}
                                -> {stdout, stderr, exitCode, durationMs, timedOut, truncated}
POST /api/studio/ssh/upload     {..., remotePath, contentBase64, mode} -> {path, size}
POST /api/studio/ssh/download   {..., remotePath} -> {path, name, size, contentBase64}
POST /api/studio/ssh/sftp/*     list, stat, mkdir, rename, delete, chmod, read, write (the SSH file browser)
POST /api/studio/ssh/probe      connection test: TCP, banner, host key, auth methods, algorithms

Authentication (`auth`):
  password   the password (the workflow takes it from a secret variable)
  key        a private key given as text (from a secret variable), with an optional passphrase
  keyfile    the path of a private key file on this computer, with an optional passphrase
  agent      the running ssh-agent and the usual keys in ~/.ssh

Host keys (`knownHosts`): "accept-new" (the default, like OpenSSH's StrictHostKeyChecking=accept-new)
trusts a server seen for the first time and remembers its key; a server whose key has changed is
refused. "strict" accepts only servers already in ~/.ssh/known_hosts or Devvy's own list. Keys are
checked during the handshake, before any password or key is sent. With `expectFingerprint` (the
fingerprint the person saw in /probe and confirmed), a new server is trusted only if its key has that
fingerprint. Devvy remembers new keys in
<data dir>/ssh/known_hosts and never rewrites ~/.ssh/known_hosts.

Engine only, like exec_routes.py: not on the public server's allowlist, and refused when DEVVY_PUBLIC=1.
Uses paramiko (requirements.txt, requirements-engine.txt), imported when a route is first used.
"""
from __future__ import annotations

import base64
import io
import os
import posixpath
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from .exec_routes import clamp_timeout, refuse_public

router = APIRouter(prefix="/ssh", tags=["studio-ssh"])

MAX_STREAM = 5 * 1024 * 1024
MAX_FILE = 200 * 1024 * 1024
_lock = threading.Lock()  # one writer for the known_hosts file


def data_dir() -> Path:
    """Same place as connectors/paths.py (not imported: that package loads the cloud connectors)."""
    override = os.environ.get("DEVVY_DATA_DIR")
    if override:
        return Path(override)
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Devvy Studio"
    if os.name == "nt":
        return Path(os.environ.get("APPDATA", str(Path.home()))) / "Devvy Studio"
    return Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / "devvy-studio"


def known_hosts_path() -> Path:
    return data_dir() / "ssh" / "known_hosts"


def system_known_hosts_path() -> Path:
    return Path(os.path.expanduser("~")) / ".ssh" / "known_hosts"


class HostKeyChanged(Exception):
    """A known_hosts file lists this server with a different key (or the key is marked @revoked)."""


def _host_matches(field: str, hostname: str) -> bool:
    """Whether a known_hosts host field (patterns, negations, hashed names) names `hostname`."""
    import base64
    import hashlib
    import re
    import hmac as _hmac
    hit = False
    for pat in field.split(","):
        neg = pat.startswith("!")
        pat = pat[1:] if neg else pat
        if pat.startswith("|1|"):
            try:
                _, _, salt, digest = pat.split("|")
                mac = _hmac.new(base64.b64decode(salt), hostname.encode(), hashlib.sha1).digest()
                match = _hmac.compare_digest(mac, base64.b64decode(digest))
            except Exception:
                match = False
        else:
            # Only * and ? are wildcards in known_hosts; [host]:port is literal.
            rx = "".join(".*" if c == "*" else "." if c == "?" else re.escape(c) for c in pat.lower())
            match = re.fullmatch(rx, hostname.lower()) is not None
        if match and neg:
            return False
        hit = hit or match
    return hit


def known_host_verdict(hostname: str, key, files) -> Optional[bool]:
    """True when a file lists `hostname` with this key, False when it lists it with another key of the
    same type (or marks this key @revoked), None when none of the files knows it. Each line is read on
    its own, so one line that cannot be parsed does not hide the rest of the file."""
    kind, b64 = key.get_name(), key.get_base64()
    verdict: Optional[bool] = None
    for path in files:
        try:
            lines = Path(path).read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for line in lines:
            parts = line.strip().split()
            if not parts or parts[0].startswith("#"):
                continue
            marker = parts.pop(0) if parts[0].startswith("@") else ""
            if len(parts) < 3 or marker == "@cert-authority" or not _host_matches(parts[0], hostname):
                continue
            if marker == "@revoked":
                if parts[2] == b64:
                    return False
                continue
            if parts[1] != kind:
                continue
            if parts[2] == b64:
                verdict = True
            elif verdict is None:
                verdict = False
    return verdict


class FingerprintMismatch(Exception):
    """A new server's key is not the one the person confirmed."""


def fingerprint(key) -> str:
    """OpenSSH's SHA256:... fingerprint of a paramiko key."""
    import hashlib
    b64 = key.get_base64()
    try:
        blob = base64.b64decode(b64)
    except Exception:
        blob = b64.encode()
    return "SHA256:" + base64.b64encode(hashlib.sha256(blob).digest()).decode().rstrip("=")


class SshTarget(BaseModel):
    host: str
    port: int = 22
    user: str = ""
    auth: Literal["password", "key", "keyfile", "agent"] = "agent"
    password: str = ""
    privateKey: str = ""
    keyFile: str = ""
    passphrase: str = ""
    knownHosts: Literal["accept-new", "strict"] = "accept-new"
    timeout: Optional[float] = 30
    # With accept-new: the SHA256 fingerprint the person saw and confirmed (from /probe). A new server
    # whose key has another fingerprint is refused instead of trusted.
    expectFingerprint: str = ""


class ExecReq(SshTarget):
    command: str
    stdin: Optional[str] = None


class UploadReq(SshTarget):
    remotePath: str
    contentBase64: str = ""
    mode: str = ""


class DownloadReq(SshTarget):
    remotePath: str


def _remember(hostname: str, key) -> None:
    path = known_hosts_path()
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"{hostname} {key.get_name()} {key.get_base64()}\n")
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass


def _load_private_key(paramiko, text: str, passphrase: str):
    """A key given as text: written to a private temporary file so paramiko can tell its type."""
    fd, name = tempfile.mkstemp(prefix="devvy-key-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text.strip().replace("\r\n", "\n") + "\n")
        return paramiko.PKey.from_path(name, passphrase or None)
    finally:
        try:
            os.unlink(name)
        except OSError:
            pass


def _connect(t: SshTarget):
    """An authenticated paramiko SSHClient. Raises HTTPException with a readable reason."""
    import paramiko

    if not t.host.strip():
        raise HTTPException(400, "Enter the server to connect to.")
    timeout = clamp_timeout(t.timeout)
    client = paramiko.SSHClient()
    try:
        client.load_system_host_keys()
    except Exception:
        pass
    kh = known_hosts_path()
    if kh.is_file():
        try:
            client.get_host_keys().load(str(kh))
        except Exception:
            pass

    accept_new = t.knownHosts == "accept-new"

    class KnownHosts(paramiko.MissingHostKeyPolicy):
        """Asked when paramiko's own lists do not have the server. Both files are read again line by
        line (~/.ssh/known_hosts and Devvy's own), so a server in ~/.ssh/known_hosts is accepted in
        strict mode even when Devvy's file exists or a line in either file cannot be parsed."""

        def missing_host_key(self, cl, hostname, key):
            verdict = known_host_verdict(hostname, key, [system_known_hosts_path(), kh])
            if verdict is False:
                raise HostKeyChanged(hostname)
            if verdict is True:
                cl.get_host_keys().add(hostname, key.get_name(), key)
                return
            if not accept_new:
                return paramiko.RejectPolicy().missing_host_key(cl, hostname, key)
            want = t.expectFingerprint.strip()
            if want and want.removeprefix("SHA256:") != fingerprint(key).removeprefix("SHA256:"):
                raise FingerprintMismatch(fingerprint(key))
            cl.get_host_keys().add(hostname, key.get_name(), key)
            _remember(hostname, key)

    client.set_missing_host_key_policy(KnownHosts())
    kw: Dict[str, Any] = dict(hostname=t.host.strip(), port=int(t.port or 22), username=t.user or None,
                              timeout=timeout, banner_timeout=timeout, auth_timeout=timeout,
                              allow_agent=False, look_for_keys=False)
    if t.auth == "password":
        if not t.password:
            raise HTTPException(400, "No password was given. Put it in a secret variable and use it in the Password field.")
        kw["password"] = t.password
    elif t.auth == "key":
        if not t.privateKey.strip():
            raise HTTPException(400, "No private key was given. Put it in a secret variable and use it in the Private key field.")
        try:
            kw["pkey"] = _load_private_key(paramiko, t.privateKey, t.passphrase)
        except paramiko.PasswordRequiredException:
            raise HTTPException(400, "The private key is protected by a passphrase. Fill in the passphrase.")
        except Exception as e:
            raise HTTPException(400, f"The private key could not be read: {e}")
    elif t.auth == "keyfile":
        path = os.path.expanduser(t.keyFile.strip())
        if not path or not os.path.isfile(path):
            raise HTTPException(400, f"The key file {t.keyFile or '(empty)'} was not found.")
        kw["key_filename"] = path
        kw["passphrase"] = t.passphrase or None
    else:
        kw["allow_agent"] = True
        kw["look_for_keys"] = True
    try:
        client.connect(**kw)
    except FingerprintMismatch as e:
        client.close()
        raise HTTPException(400, f"{t.host} presented the key {e}, not the one you confirmed ({t.expectFingerprint}). "
                                 "Nothing was sent to it. Check the server's fingerprint with its administrator.")
    except (paramiko.BadHostKeyException, HostKeyChanged):
        client.close()
        raise HTTPException(400, f"The host key of {t.host} has changed since it was first seen. This can mean someone is "
                                 "intercepting the connection. If the server was reinstalled, remove its line from "
                                 f"{kh} or ~/.ssh/known_hosts and try again.")
    except paramiko.SSHException as e:
        client.close()
        msg = str(e)
        if "not found in known_hosts" in msg:
            raise HTTPException(400, f"{t.host} is not a known server. Turn on \"Trust new servers\" once, or add it to ~/.ssh/known_hosts.")
        if isinstance(e, paramiko.AuthenticationException):
            raise HTTPException(400, f"The server refused the login for {t.user or 'this user'}: {msg}")
        raise HTTPException(502, f"SSH error with {t.host}: {msg}")
    except (OSError, EOFError) as e:
        client.close()
        raise HTTPException(502, f"Could not connect to {t.host}:{t.port}: {e}")
    return client


def run_command(client, command: str, stdin: Optional[str], timeout: float) -> Dict[str, Any]:
    t0 = time.monotonic()
    chan = client.get_transport().open_session(timeout=timeout)
    chan.exec_command(command)
    if stdin:
        chan.sendall(stdin.encode("utf-8"))
    chan.shutdown_write()
    out, err, truncated, timed_out = bytearray(), bytearray(), False, False
    deadline = t0 + timeout
    while True:
        busy = False
        if chan.recv_ready():
            chunk = chan.recv(65536)
            busy = True
            if len(out) < MAX_STREAM:
                out += chunk[: MAX_STREAM - len(out)]
            else:
                truncated = True
        if chan.recv_stderr_ready():
            chunk = chan.recv_stderr(65536)
            busy = True
            if len(err) < MAX_STREAM:
                err += chunk[: MAX_STREAM - len(err)]
            else:
                truncated = True
        if busy:
            continue
        if chan.exit_status_ready():
            break
        if time.monotonic() > deadline:
            timed_out = True
            break
        time.sleep(0.02)
    code = None if timed_out else chan.recv_exit_status()
    chan.close()
    return {"stdout": out.decode("utf-8", "replace"), "stderr": err.decode("utf-8", "replace"), "exitCode": code,
            "timedOut": timed_out, "truncated": truncated, "durationMs": int((time.monotonic() - t0) * 1000)}


def _remote(path: str) -> str:
    p = (path or "").strip()
    if not p:
        raise HTTPException(400, "Enter the path on the server.")
    # SFTP paths are relative to the home folder, so ~/x means x.
    if p == "~":
        return "."
    if p.startswith("~/"):
        return p[2:]
    return p


def _exec_sync(req: ExecReq) -> Dict[str, Any]:
    if not req.command.strip():
        raise HTTPException(400, "Enter the command to run.")
    client = _connect(req)
    try:
        return run_command(client, req.command, req.stdin, clamp_timeout(req.timeout))
    finally:
        client.close()


def _upload_sync(req: UploadReq) -> Dict[str, Any]:
    path = _remote(req.remotePath)
    try:
        data = base64.b64decode(req.contentBase64 or "", validate=True)
    except Exception:
        raise HTTPException(400, "The file content is not valid base64.")
    if len(data) > MAX_FILE:
        raise HTTPException(413, "The file is larger than 200 MB.")
    client = _connect(req)
    try:
        sftp = client.open_sftp()
        try:
            sftp.putfo(io.BytesIO(data), path)
            if req.mode.strip():
                try:
                    sftp.chmod(path, int(req.mode.strip(), 8))
                except ValueError:
                    raise HTTPException(400, f"{req.mode} is not a permission mode such as 644.")
        except OSError as e:
            raise HTTPException(400, f"Could not write {req.remotePath} on the server: {e}")
        finally:
            sftp.close()
    finally:
        client.close()
    return {"path": req.remotePath, "size": len(data)}


def _download_sync(req: DownloadReq) -> Dict[str, Any]:
    path = _remote(req.remotePath)
    client = _connect(req)
    try:
        sftp = client.open_sftp()
        try:
            size = sftp.stat(path).st_size or 0
            if size > MAX_FILE:
                raise HTTPException(413, f"{req.remotePath} is larger than 200 MB.")
            buf = io.BytesIO()
            sftp.getfo(path, buf)
        except OSError as e:
            raise HTTPException(400, f"Could not read {req.remotePath} on the server: {e}")
        finally:
            sftp.close()
    finally:
        client.close()
    data = buf.getvalue()
    return {"path": req.remotePath, "name": posixpath.basename(path.rstrip("/")) or "download", "size": len(data),
            "contentBase64": base64.b64encode(data).decode("ascii")}


@router.post("/exec")
async def ssh_exec(req: ExecReq):
    refuse_public()
    return await run_in_threadpool(_exec_sync, req)


@router.post("/upload")
async def ssh_upload(req: UploadReq):
    refuse_public()
    return await run_in_threadpool(_upload_sync, req)


@router.post("/download")
async def ssh_download(req: DownloadReq):
    refuse_public()
    return await run_in_threadpool(_download_sync, req)


# ---------------------------------------------------------------- SFTP file browser
#
# POST /api/studio/ssh/sftp/list     {..., path}            -> {path, cwd, entries: [{name, type, size, mode, mtime, link}], truncated}
# POST /api/studio/ssh/sftp/stat     {..., path}            -> {path, name, type, size, mode, mtime}
# POST /api/studio/ssh/sftp/mkdir    {..., path, mode?}     -> {path}
# POST /api/studio/ssh/sftp/rename   {..., path, to}        -> {path, to}
# POST /api/studio/ssh/sftp/delete   {..., path}            -> {path}       a file, a link or an empty folder
# POST /api/studio/ssh/sftp/chmod    {..., path, mode}      -> {path, mode}
# POST /api/studio/ssh/sftp/read     {..., path}            -> {path, text, size}   text files up to MAX_TEXT
# POST /api/studio/ssh/sftp/write    {..., path, text}      -> {path, size}
#
# Paths are the server's (no local file is touched). A path with a NUL byte or a line break is
# refused, and delete refuses the root, the home folder, "." and "..", and folders that are not empty.

MAX_TEXT = 1024 * 1024
MAX_ENTRIES = 5000


class SftpReq(SshTarget):
    path: str = "."
    to: str = ""
    mode: str = ""
    text: Optional[str] = None


def _safe_path(path: str, what: str = "path") -> str:
    p = (path or "").strip()
    if any(c in p for c in "\x00\r\n"):
        raise HTTPException(400, f"The {what} contains a control character.")
    if len(p) > 4096:
        raise HTTPException(400, f"The {what} is too long.")
    return _remote(p) if p else "."


def _mode(text: str) -> int:
    t = (text or "").strip()
    if not t or len(t) > 4 or any(c not in "01234567" for c in t):
        raise HTTPException(400, f"{text or '(empty)'} is not a permission mode such as 644 or 0755.")
    return int(t, 8)


def _kind(st) -> str:
    import stat as st_
    m = st.st_mode or 0
    if st_.S_ISDIR(m):
        return "dir"
    if st_.S_ISLNK(m):
        return "link"
    if st_.S_ISREG(m):
        return "file"
    return "other"


def _entry(name: str, st) -> Dict[str, Any]:
    return {"name": name, "type": _kind(st), "size": int(st.st_size or 0), "mode": format((st.st_mode or 0) & 0o7777, "04o"),
            "mtime": int(st.st_mtime or 0)}


def _sftp_error(e: Exception) -> str:
    code = getattr(e, "errno", None)
    if code == 2:
        return f"Not found: {getattr(e, 'filename', None) or e}"
    if code == 13:
        return "Permission denied on the server."
    return f"The server refused: {e}"


def _with_sftp(req: SshTarget, fn):
    client = _connect(req)
    try:
        sftp = client.open_sftp()
        try:
            return fn(sftp)
        except HTTPException:
            raise
        except (OSError, IOError) as e:
            raise HTTPException(400, _sftp_error(e))
        finally:
            sftp.close()
    finally:
        client.close()


def _sftp_list(req: SftpReq) -> Dict[str, Any]:
    path = _safe_path(req.path)

    def go(sftp):
        cwd = sftp.normalize(path)
        items = sftp.listdir_attr(path)
        items.sort(key=lambda a: (_kind(a) != "dir", a.filename.lower()))
        out = []
        for a in items[:MAX_ENTRIES]:
            e = _entry(a.filename, a)
            if e["type"] == "link":
                full = posixpath.join(cwd, a.filename)
                try:
                    e["link"] = sftp.readlink(full)
                    e["linkType"] = _kind(sftp.stat(full))
                except (OSError, IOError):
                    e["linkType"] = "broken"
            out.append(e)
        return {"path": req.path, "cwd": cwd, "entries": out, "truncated": len(items) > MAX_ENTRIES}
    return _with_sftp(req, go)


def _sftp_stat(req: SftpReq) -> Dict[str, Any]:
    path = _safe_path(req.path)
    return _with_sftp(req, lambda sftp: {"path": req.path, **_entry(posixpath.basename(path), sftp.stat(path))})


def _sftp_mkdir(req: SftpReq) -> Dict[str, Any]:
    path = _safe_path(req.path)
    mode = _mode(req.mode) if req.mode.strip() else 0o755

    def go(sftp):
        sftp.mkdir(path, mode)
        return {"path": req.path}
    return _with_sftp(req, go)


def _sftp_rename(req: SftpReq) -> Dict[str, Any]:
    if not req.to.strip():
        raise HTTPException(400, "Enter the new name.")
    src, dst = _safe_path(req.path), _safe_path(req.to, "new name")

    def go(sftp):
        try:
            sftp.stat(dst)
            exists = True
        except (OSError, IOError):
            exists = False
        if exists:
            raise HTTPException(409, f"{req.to} already exists. Delete it first or choose another name.")
        sftp.rename(src, dst)
        return {"path": req.path, "to": req.to}
    return _with_sftp(req, go)


def _sftp_delete(req: SftpReq) -> Dict[str, Any]:
    path = _safe_path(req.path)
    norm = posixpath.normpath(path)
    if norm in ("/", ".", "..", "~") or posixpath.basename(norm) in ("", ".", ".."):
        raise HTTPException(400, "Refusing to delete the root, the home folder or a parent folder.")

    def go(sftp):
        st = sftp.lstat(path)
        if _kind(st) == "dir":
            if sftp.listdir(path):
                raise HTTPException(400, "The folder is not empty. Delete what is inside it first.")
            sftp.rmdir(path)
        else:
            sftp.remove(path)
        return {"path": req.path}
    return _with_sftp(req, go)


def _sftp_chmod(req: SftpReq) -> Dict[str, Any]:
    path, mode = _safe_path(req.path), _mode(req.mode)

    def go(sftp):
        sftp.chmod(path, mode)
        return {"path": req.path, "mode": format(mode, "04o")}
    return _with_sftp(req, go)


def _sftp_read(req: SftpReq) -> Dict[str, Any]:
    path = _safe_path(req.path)

    def go(sftp):
        size = sftp.stat(path).st_size or 0
        if size > MAX_TEXT:
            raise HTTPException(413, f"{req.path} is {size} bytes; the editor opens text files up to 1 MB. Download it instead.")
        buf = io.BytesIO()
        sftp.getfo(path, buf)
        data = buf.getvalue()
        if b"\x00" in data[:8192]:
            raise HTTPException(415, f"{req.path} looks like a binary file. Download it instead.")
        return {"path": req.path, "text": data.decode("utf-8", "replace"), "size": len(data)}
    return _with_sftp(req, go)


def _sftp_write(req: SftpReq) -> Dict[str, Any]:
    path = _safe_path(req.path)
    data = (req.text or "").encode("utf-8")
    if len(data) > MAX_TEXT:
        raise HTTPException(413, "The text is larger than 1 MB.")

    def go(sftp):
        sftp.putfo(io.BytesIO(data), path)
        return {"path": req.path, "size": len(data)}
    return _with_sftp(req, go)


def _sftp_route(fn):
    async def route(req: SftpReq):
        refuse_public()
        return await run_in_threadpool(fn, req)
    return route


for _name, _fn in (("list", _sftp_list), ("stat", _sftp_stat), ("mkdir", _sftp_mkdir), ("rename", _sftp_rename),
                   ("delete", _sftp_delete), ("chmod", _sftp_chmod), ("read", _sftp_read), ("write", _sftp_write)):
    router.add_api_route(f"/sftp/{_name}", _sftp_route(_fn), methods=["POST"], name=f"ssh_sftp_{_name}")


# ---------------------------------------------------------------- connection test
#
# POST /api/studio/ssh/probe {..., login}
#   -> {steps: [{id, ok, ms?, text}], banner, hostKey: {type, fingerprint, known: match|changed|new},
#       authMethods, offered: {kex, hostKey, cipher, mac, compression}, negotiated, login, hints}
# Reads what the server offers without logging in, and never remembers its host key. With `login`
# it then logs in the normal way (a new server is trusted only when expectFingerprint matches it).

class ProbeReq(SshTarget):
    login: bool = False


def _hint(text: str) -> str:
    t = text.lower()
    if "refused" in t:
        return "Nothing listens on that port: check that sshd runs (systemctl status ssh) and the port number (Port in sshd_config)."
    if "timed out" in t or "timeout" in t:
        return "No answer: a firewall (or a cloud security group) probably drops the packets, or the address is wrong."
    if "name or service not known" in t or "nodename nor servname" in t or "getaddrinfo" in t or "no address" in t:
        return "The name does not resolve: check the spelling, or use the IP address."
    if "no route" in t or "unreachable" in t:
        return "The network cannot reach that address: check the VPN and routing."
    if "reset" in t or "banner" in t or "eof" in t:
        return "The connection was closed before SSH started: fail2ban or sshd's MaxStartups may be blocking you, or it is not an SSH server."
    return ""


def _probe_sync(req: ProbeReq) -> Dict[str, Any]:
    import socket
    import paramiko

    host, port = req.host.strip(), int(req.port or 22)
    if not host or any(c in host for c in " \t\r\n\x00/"):
        raise HTTPException(400, "Enter the server to test (a host name or IP address).")
    timeout = clamp_timeout(req.timeout or 10)
    steps: list = []
    hints: list = []
    out: Dict[str, Any] = {"steps": steps, "hints": hints, "banner": "", "hostKey": None, "authMethods": [],
                           "offered": {}, "negotiated": {}, "login": None}

    t0 = time.monotonic()
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
    except OSError as e:
        steps.append({"id": "tcp", "ok": False, "ms": int((time.monotonic() - t0) * 1000), "text": f"TCP connection to {host}:{port} failed: {e}"})
        h = _hint(str(e))
        if h:
            hints.append(h)
        return out
    ms = int((time.monotonic() - t0) * 1000)
    try:
        peer = sock.getpeername()[0]
    except Exception:
        peer = host
    steps.append({"id": "tcp", "ok": True, "ms": ms, "text": f"TCP port {port} is open ({ms} ms, address {peer})."})

    offered: Dict[str, Any] = {}

    class Probe(paramiko.Transport):
        def _parse_kex_init(self, m):
            try:
                p = self._really_parse_kex_init(paramiko.Message(m.asbytes()), ignore_first_byte=True)
                offered.update({"kex": p["kex_algo_list"], "hostKey": p["server_key_algo_list"],
                                "cipher": p["server_encrypt_algo_list"], "mac": p["server_mac_algo_list"],
                                "compression": p["server_compress_algo_list"]})
            except Exception:
                pass
            return super()._parse_kex_init(m)

    tr = Probe(sock)
    try:
        t1 = time.monotonic()
        try:
            tr.start_client(timeout=timeout)
        except Exception as e:
            out["banner"] = getattr(tr, "remote_version", "") or ""
            out["offered"] = offered
            steps.append({"id": "ssh", "ok": False, "ms": int((time.monotonic() - t1) * 1000), "text": f"SSH handshake failed: {e}"})
            h = _hint(str(e))
            if h:
                hints.append(h)
            elif offered:
                hints.append("The server and this computer have no algorithm in common (see what the server offers). An old server may need updating.")
            return out
        out["banner"] = tr.remote_version
        out["offered"] = offered
        steps.append({"id": "ssh", "ok": True, "ms": int((time.monotonic() - t1) * 1000), "text": f"SSH handshake done: {tr.remote_version}"})
        key = tr.get_remote_server_key()
        name = host if port == 22 else f"[{host}]:{port}"
        verdict = known_host_verdict(name, key, [system_known_hosts_path(), known_hosts_path()])
        fp = fingerprint(key)
        out["hostKey"] = {"type": key.get_name(), "fingerprint": fp, "known": {True: "match", False: "changed", None: "new"}[verdict]}
        if verdict is False:
            steps.append({"id": "hostkey", "ok": False, "text": f"Host key {fp} does NOT match the one in known_hosts. Someone may be intercepting the connection, or the server was reinstalled."})
            hints.append(f"Ask the server's administrator for its fingerprint (ssh-keygen -lf on the server's host key .pub file). Only if it matches {fp}, remove the old line: ssh-keygen -R '{name}'")
        elif verdict is None:
            steps.append({"id": "hostkey", "ok": True, "text": f"New server: host key {key.get_name()} {fp}. Compare it with the fingerprint from the server's administrator before you trust it."})
        else:
            steps.append({"id": "hostkey", "ok": True, "text": f"Host key {fp} matches known_hosts."})
        out["negotiated"] = {"cipher": tr.remote_cipher, "mac": tr.remote_mac, "hostKey": tr.host_key_type,
                             "kex": next((k for k in tr.preferred_kex if k in offered.get("kex", [])), "")}
        try:
            tr.auth_none(req.user or "root")
            out["authMethods"] = ["none"]
            steps.append({"id": "auth", "ok": True, "text": "The server let this user in without any authentication."})
        except paramiko.BadAuthenticationType as e:
            out["authMethods"] = list(e.allowed_types)
            steps.append({"id": "auth", "ok": True, "text": f"The server accepts: {', '.join(e.allowed_types)}."})
            if "password" in e.allowed_types or "keyboard-interactive" in e.allowed_types:
                hints.append("The server accepts passwords. Once your key works, set PasswordAuthentication no.")
            if "publickey" not in e.allowed_types:
                hints.append("The server does not accept keys for this user (PubkeyAuthentication, AuthenticationMethods or a Match block).")
        except Exception as e:
            steps.append({"id": "auth", "ok": False, "text": f"Could not ask for the authentication methods: {e}"})
    finally:
        tr.close()

    if req.login:
        if out["hostKey"] and out["hostKey"]["known"] == "changed":
            out["login"] = {"ok": False, "text": "Not attempted: the host key has changed."}
            return out
        t2 = time.monotonic()
        try:
            client = _connect(req)
            client.close()
            out["login"] = {"ok": True, "ms": int((time.monotonic() - t2) * 1000), "text": f"Logged in as {req.user or 'the default user'}."}
        except HTTPException as e:
            out["login"] = {"ok": False, "text": str(e.detail)}
            d = str(e.detail).lower()
            if "refused the login" in d:
                hints.append("Check the user name, that your public key is in ~/.ssh/authorized_keys on the server, and the permissions there: "
                             "chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys (sshd's StrictModes ignores files others can write).")
            elif "passphrase" in d:
                hints.append("The key needs its passphrase.")
    return out


@router.post("/probe")
async def ssh_probe(req: ProbeReq):
    refuse_public()
    return await run_in_threadpool(_probe_sync, req)
