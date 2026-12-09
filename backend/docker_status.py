"""Whether Docker can be used from this backend, and if not, why (GET /api/docker/status).

The Docker screen asks this first, so a computer without Docker gets a clear "Docker not found"
state instead of a row of 500 errors from the list routes (#34). The answer is always 200.
"""
from __future__ import annotations

import os
import shutil
from typing import Callable, Optional

# Where Docker Desktop, the docker service, Colima and Rancher Desktop put their socket.
SOCKETS = (
    "/var/run/docker.sock",
    "~/.docker/run/docker.sock",
    "~/.colima/default/docker.sock",
    "~/.rd/docker.sock",
)


def _installed(which: Callable[[str], Optional[str]], env: dict, exists: Callable[[str], bool]) -> bool:
    """Docker looks installed: its CLI is on the PATH, DOCKER_HOST is set, or a known socket exists."""
    if env.get("DOCKER_HOST"):
        return True
    if which("docker") or which("docker.exe"):
        return True
    return any(exists(os.path.expanduser(p)) for p in SOCKETS)


def classify(detail: str) -> str:
    """The kind of problem behind a Docker SDK error message."""
    m = (detail or "").lower()
    if "permission denied" in m:
        return "permission"
    return "daemon"


def docker_status(
    which: Callable[[str], Optional[str]] = shutil.which,
    env: Optional[dict] = None,
    exists: Callable[[str], bool] = os.path.exists,
    connect: Optional[Callable[[], object]] = None,
) -> dict:
    """{"available": bool, "problem": None | "missing" | "sdk" | "daemon" | "permission", "detail": str}."""
    env = os.environ if env is None else env
    if not _installed(which, env, exists):
        return {"available": False, "problem": "missing", "detail": "No docker command on the PATH and no Docker socket on this computer."}
    if connect is None:
        try:
            import docker  # noqa: F401
        except ImportError as e:
            return {"available": False, "problem": "sdk", "detail": str(e)}

        def connect():
            client = docker.from_env(timeout=5)
            try:
                client.ping()
            finally:
                client.close()
    try:
        connect()
    except Exception as e:  # the SDK raises several types for an absent or refusing daemon
        detail = str(e)
        return {"available": False, "problem": classify(detail), "detail": detail}
    return {"available": True, "problem": None, "detail": ""}
