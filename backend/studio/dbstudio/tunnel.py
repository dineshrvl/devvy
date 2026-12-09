"""SSH tunnel for a database connection: a local port on 127.0.0.1 forwarded through an SSH server
to the database's host and port (like `ssh -L`). Uses the SSH steps' connection code (ssh_routes.py):
the same authentication choices and the same host-key checks (new servers remembered, changed keys refused).
"""
from __future__ import annotations

import select
import socket
import threading
from typing import Any, Dict, Optional, Tuple

from .base import DbError


class Tunnel:
    def __init__(self, ssh: Dict[str, Any], secret: Dict[str, str], remote: Tuple[str, int]):
        from fastapi import HTTPException
        from ..ssh_routes import SshTarget, _connect
        target = SshTarget(
            host=str(ssh.get("host") or "").strip(), port=int(ssh.get("port") or 22), user=str(ssh.get("user") or ""),
            auth=ssh.get("auth") if ssh.get("auth") in ("password", "key", "keyfile", "agent") else "agent",
            password=secret.get("sshPassword", ""), privateKey=secret.get("sshPrivateKey", ""),
            keyFile=str(ssh.get("keyFile") or ""), passphrase=secret.get("sshPassphrase", ""),
            knownHosts="strict" if ssh.get("knownHosts") == "strict" else "accept-new", timeout=20)
        try:
            self.client = _connect(target)
        except HTTPException as e:
            raise DbError(f"SSH tunnel: {e.detail}", 502 if e.status_code >= 500 else 400)
        self.transport = self.client.get_transport()
        self.transport.set_keepalive(30)
        self.remote = remote
        self.server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(8)
        self.local = ("127.0.0.1", self.server.getsockname()[1])
        self._closed = threading.Event()
        threading.Thread(target=self._accept, name="devvy-db-tunnel", daemon=True).start()

    def _accept(self) -> None:
        while not self._closed.is_set():
            try:
                conn, addr = self.server.accept()
            except OSError:
                return
            try:
                chan = self.transport.open_channel("direct-tcpip", self.remote, addr, timeout=20)
            except Exception:
                conn.close()
                continue
            threading.Thread(target=self._pump, args=(conn, chan), daemon=True).start()

    def _pump(self, conn: socket.socket, chan) -> None:
        try:
            while not self._closed.is_set():
                r, _, _ = select.select([conn, chan], [], [], 1.0)
                if conn in r:
                    data = conn.recv(65536)
                    if not data:
                        break
                    chan.sendall(data)
                if chan in r:
                    data = chan.recv(65536)
                    if not data:
                        break
                    conn.sendall(data)
        except Exception:
            pass
        finally:
            for x in (chan, conn):
                try:
                    x.close()
                except Exception:
                    pass

    @property
    def alive(self) -> bool:
        return not self._closed.is_set() and self.transport is not None and self.transport.is_active()

    def close(self) -> None:
        self._closed.set()
        for x in (self.server, self.client):
            try:
                x.close()
            except Exception:
                pass


def open_tunnel(cfg: Dict[str, Any], secret: Dict[str, str], default_port: int) -> Optional[Tunnel]:
    ssh = cfg.get("ssh") or {}
    if not ssh.get("enabled"):
        return None
    if not str(ssh.get("host") or "").strip():
        raise DbError("Enter the SSH server for the tunnel, or turn the tunnel off.")
    remote = (str(cfg.get("host") or "127.0.0.1").strip(), int(cfg.get("port") or default_port))
    return Tunnel(ssh, secret, remote)
