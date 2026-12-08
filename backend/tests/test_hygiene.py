"""What the backend ships: no scratch scripts next to the server modules."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_no_scratch_scripts_are_shipped():
    assert not list(ROOT.glob("temp_*.py"))
    for py in ROOT.rglob("*.py"):
        if "node_modules" in py.parts or py.name == "test_hygiene.py":
            continue
        assert "temp_license_activator" not in py.read_text(encoding="utf-8", errors="replace"), py


def test_docker_context_leaves_scratch_scripts_out():
    patterns = (ROOT / ".dockerignore").read_text().split()
    assert "temp_*.py" in patterns
