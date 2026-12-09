"""GET /api/docker/status (docker_status.py): a clear answer, never a 500, when Docker is missing (#34)."""
from docker_status import docker_status

nothing = lambda _name: None  # noqa: E731
no_file = lambda _path: False  # noqa: E731


def ok():
    return None


def test_missing_when_no_cli_no_socket_and_no_docker_host():
    called = []
    r = docker_status(which=nothing, env={}, exists=no_file, connect=lambda: called.append(1))
    assert r["available"] is False and r["problem"] == "missing"
    assert called == []  # does not even try to connect


def test_installed_when_the_cli_is_on_the_path():
    r = docker_status(which=lambda n: "/usr/bin/docker" if n == "docker" else None, env={}, exists=no_file, connect=ok)
    assert r == {"available": True, "problem": None, "detail": ""}


def test_installed_when_docker_host_or_a_socket_is_there():
    assert docker_status(which=nothing, env={"DOCKER_HOST": "unix:///x.sock"}, exists=no_file, connect=ok)["available"] is True
    assert docker_status(which=nothing, env={}, exists=lambda p: p == "/var/run/docker.sock", connect=ok)["available"] is True


def test_installed_but_not_running():
    def refuse():
        raise ConnectionError("Error while fetching server API version: ('Connection aborted.', FileNotFoundError(2, 'No such file or directory'))")
    r = docker_status(which=lambda _n: "/usr/bin/docker", env={}, exists=no_file, connect=refuse)
    assert r["available"] is False and r["problem"] == "daemon" and "Connection aborted" in r["detail"]


def test_permission_denied():
    def deny():
        raise PermissionError(13, "Permission denied")
    r = docker_status(which=lambda _n: "/usr/bin/docker", env={}, exists=no_file, connect=deny)
    assert r["problem"] == "permission"


def test_route_answers_200_without_docker(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import docker_status as mod

    monkeypatch.setattr(mod.shutil, "which", nothing)
    monkeypatch.setattr(mod.os.path, "exists", no_file)
    monkeypatch.delenv("DOCKER_HOST", raising=False)
    app = FastAPI()
    app.get("/api/docker/status")(lambda: mod.docker_status(which=mod.shutil.which, exists=mod.os.path.exists))
    r = TestClient(app).get("/api/docker/status")
    assert r.status_code == 200 and r.json()["problem"] == "missing"
