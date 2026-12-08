"""What the backend ships: no scratch scripts next to the server modules, and public mode set by the
deployment rather than baked into the image (the licence service runs from the same image)."""
import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def test_no_scratch_scripts_are_shipped():
    assert not list(ROOT.glob("temp_*.py"))
    for py in ROOT.rglob("*.py"):
        if "node_modules" in py.parts or py.name == "test_hygiene.py":
            continue
        assert "temp_license_activator" not in py.read_text(encoding="utf-8", errors="replace"), py


def _source(name: str) -> Path:
    path = ROOT / name
    if not path.exists():
        pytest.skip(f"{name} is not in this copy of the backend (inside the image)")
    return path


def test_docker_context_leaves_scratch_scripts_out():
    patterns = _source(".dockerignore").read_text().split()
    assert "temp_*.py" in patterns


def test_public_mode_is_not_baked_into_the_image():
    env_lines = _source("Dockerfile").read_text()
    assert "DEVVY_PUBLIC=1" not in env_lines.split("ENV ", 1)[1]


def test_staging_sets_public_mode_on_the_backend_only():
    compose = ROOT.parent / "deploy" / "staging" / "compose.yml"
    if not compose.exists():
        pytest.skip("deploy/ is not part of this checkout (the backend image runs the tests on its own)")
    import yaml
    services = yaml.safe_load(compose.read_text())["services"]
    assert str(services["backend"]["environment"]["DEVVY_PUBLIC"]) == "1"
    assert "DEVVY_PUBLIC" not in (services["license"].get("environment") or {})
    # The licence service does not use the start script that requires the setting.
    assert services["license"]["entrypoint"][0] == "/usr/bin/tini"


@pytest.mark.skipif(os.name == "nt", reason="POSIX shell script")
def test_start_script_refuses_to_run_without_an_explicit_public_setting(tmp_path):
    env = {k: v for k, v in os.environ.items() if k != "DEVVY_PUBLIC"}
    env.update(HOME=str(tmp_path), TMPDIR=str(tmp_path), U2NET_HOME=str(tmp_path))
    r = subprocess.run(["sh", str(ROOT / "scripts" / "docker_start.sh")], env=env, capture_output=True, text=True, timeout=30)
    assert r.returncode == 64 and "DEVVY_PUBLIC" in r.stderr
