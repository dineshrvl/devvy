"""A stable, private identifier for this machine, and where licence files live."""
import hashlib
import os
import platform
import subprocess
import sys
import uuid
from pathlib import Path


def data_dir() -> Path:
    override = os.environ.get("DEVVY_DATA_DIR")
    if override:
        base = Path(override)
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "Devvy Studio"
    elif os.name == "nt":
        base = Path(os.environ.get("APPDATA", str(Path.home()))) / "Devvy Studio"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / "devvy-studio"
    base.mkdir(parents=True, exist_ok=True)
    return base


def _raw_machine_id() -> str:
    try:
        if sys.platform == "darwin":
            out = subprocess.run(["ioreg", "-rd1", "-c", "IOPlatformExpertDevice"], capture_output=True, text=True, timeout=5).stdout
            for line in out.splitlines():
                if "IOPlatformUUID" in line:
                    return line.split('"')[-2]
        elif os.name == "nt":
            import winreg  # type: ignore
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Cryptography", 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as k:
                return str(winreg.QueryValueEx(k, "MachineGuid")[0])
        else:
            for p in ("/etc/machine-id", "/var/lib/dbus/machine-id"):
                if Path(p).exists():
                    value = Path(p).read_text().strip()
                    if value:
                        return value
    except Exception:
        pass
    # Last resort: a random id kept with the app's data. Survives restarts, not reinstalls.
    f = data_dir() / "device-id"
    if not f.exists():
        f.write_text(uuid.uuid4().hex)
    return f.read_text().strip()


_cached = None


def device_id() -> str:
    """Hashed so the real hardware id never leaves the machine."""
    global _cached
    if _cached is None:
        _cached = hashlib.sha256(("devvy-device-v1:" + _raw_machine_id()).encode()).hexdigest()[:32]
    return _cached


def device_name() -> str:
    return (platform.node() or "This computer")[:60]
