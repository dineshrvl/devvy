"""SSH steps for workflows: run a command on a server, upload or download a file over SFTP.

POST /api/studio/ssh/exec       {host, port, user, auth, ..., command, stdin}
                                -> {stdout, stderr, exitCode, durationMs, timedOut, truncated}
POST /api/studio/ssh/upload     {..., remotePath, contentBase64, mode} -> {path, size}
POST /api/studio/ssh/download   {..., remotePath} -> {path, name, size, contentBase64}

Authentication (`auth`):
  password   the password (the workflow takes it from a secret variable)
  key        a private key given as text (from a secret variable), with an optional passphrase
  keyfile    the path of a private key file on this computer, with an optional passphrase
  agent      the running ssh-agent and the usual keys in ~/.ssh

Host keys (`knownHosts`): "accept-new" (the default, like OpenSSH's StrictHostKeyChecking=accept-new)
trusts a server seen for the first time and remembers its key; a server whose key has changed is
refused. "strict" accepts only servers already in ~/.ssh/known_hosts or Devvy's own list. Keys are
checked during the handshake, before any password or key is sent. Devvy remembers new keys in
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

    class AcceptNew(paramiko.MissingHostKeyPolicy):
        def missing_host_key(self, cl, hostname, key):
            cl.get_host_keys().add(hostname, key.get_name(), key)
            _remember(hostname, key)

    client.set_missing_host_key_policy(AcceptNew() if t.knownHosts == "accept-new" else paramiko.RejectPolicy())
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
    except paramiko.BadHostKeyException:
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
