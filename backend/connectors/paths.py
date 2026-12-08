"""Where connection data lives: the app data directory, same convention as the rest of the app."""
import os
import sys
import tempfile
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


def connect_dir() -> Path:
    d = data_dir() / "connect"
    d.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(d, 0o700)
    except OSError:
        pass
    return d


def write_private(path: Path, data: bytes) -> None:
    """Write a file atomically, readable only by the current user.

    The data goes to a new temporary file with a unique name in the same folder (created
    exclusively, mode 0600, so no other file or link is reused), is flushed to disk, and then
    replaces `path`."""
    fd, tmp = tempfile.mkstemp(prefix="." + path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        try:
            os.fchmod(fd, 0o600)
        except (AttributeError, OSError):  # Windows: no fchmod; the file is private to the user's profile
            pass
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
