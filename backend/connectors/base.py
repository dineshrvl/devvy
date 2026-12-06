"""The interface every cloud connector implements, and the errors they raise."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional, Tuple


class ConnectorError(Exception):
    """A provider call failed. `message` is plain text that can be shown to the user."""
    status = 502
    code = "provider_error"

    def __init__(self, message: str, *, detail: Optional[str] = None):
        super().__init__(message)
        self.message = message
        self.detail = detail


class NotConfigured(ConnectorError):
    status, code = 400, "not_configured"


class AuthError(ConnectorError):
    """The account must be connected again."""
    status, code = 401, "reconnect_required"


class PermissionDenied(ConnectorError):
    status, code = 403, "permission_denied"


class NotFound(ConnectorError):
    status, code = 404, "not_found"


class Conflict(ConnectorError):
    """The remote file is not at the revision the caller expected (someone changed it), or a name is taken."""
    status, code = 409, "conflict"

    def __init__(self, message: str, *, current: Optional["RemoteFile"] = None, detail: Optional[str] = None):
        super().__init__(message, detail=detail)
        self.current = current


class RateLimited(ConnectorError):
    status, code = 429, "rate_limited"


class QuotaExceeded(ConnectorError):
    status, code = 507, "quota_exceeded"


class NotSupported(ConnectorError):
    status, code = 400, "not_supported"


class BadRequest(ConnectorError):
    status, code = 400, "bad_request"


FOLDER = "folder"
FILE = "file"


@dataclass
class RemoteFile:
    id: str
    name: str
    kind: str = FILE                      # "file" or "folder"
    mime: Optional[str] = None
    size: Optional[int] = None
    modified: Optional[str] = None        # ISO 8601, UTC
    revision: Optional[str] = None        # changes whenever the content changes
    web_url: Optional[str] = None
    parent_id: Optional[str] = None
    path: Optional[str] = None
    native: Optional[str] = None          # "gsheet", "gdoc", "gslides" for Google-native files
    can_edit: bool = True
    export_formats: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class Page:
    items: List[RemoteFile]
    next: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {"items": [i.to_dict() for i in self.items], "next": self.next}


@dataclass
class Account:
    id: str
    name: str = ""
    email: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class Connector(ABC):
    """One signed-in account at one provider. All methods are async and raise ConnectorError."""
    provider: str = ""
    #: The provider moves deleted files to a trash the user can restore from.
    has_trash = True
    #: `update(if_revision=...)` is checked by the provider in the same request (no race window).
    atomic_precondition = True

    def __init__(self, session, config=None):
        self.session = session
        self.config = config

    @abstractmethod
    async def account(self) -> Account: ...

    @abstractmethod
    async def list(self, folder_id: Optional[str] = None, page_token: Optional[str] = None, page_size: int = 200) -> Page: ...

    @abstractmethod
    async def search(self, query: str, page_token: Optional[str] = None, page_size: int = 100) -> Page: ...

    @abstractmethod
    async def get(self, file_id: str) -> RemoteFile: ...

    @abstractmethod
    async def download(self, file_id: str, export: Optional[str] = None) -> Tuple[bytes, RemoteFile]:
        """Returns the content and the metadata it belongs to. `export` is a file extension for native files."""

    @abstractmethod
    async def upload(self, parent_id: Optional[str], name: str, data: bytes, mime: Optional[str] = None) -> RemoteFile: ...

    @abstractmethod
    async def update(self, file_id: str, data: bytes, if_revision: Optional[str] = None, mime: Optional[str] = None) -> RemoteFile:
        """Replace the content. With `if_revision`, raises Conflict when the remote is at another revision."""

    @abstractmethod
    async def create_folder(self, parent_id: Optional[str], name: str) -> RemoteFile: ...

    @abstractmethod
    async def rename(self, file_id: str, name: str) -> RemoteFile: ...

    @abstractmethod
    async def delete(self, file_id: str) -> None: ...

    @abstractmethod
    async def share_link(self, file_id: str, public: bool = False) -> str:
        """A web link. `public=False` never changes who has access; `public=True` makes a view link."""

    async def recent(self, page_size: int = 30) -> Page:
        return Page([])

    async def revoke(self, refresh_token: str) -> bool:
        """Ask the provider to invalidate the sign-in. Returns False when the provider has no way to do it."""
        return False

    @classmethod
    def parse_link(cls, url: str) -> Optional[str]:
        """Take a file id out of a web link to this provider, or None when the link is not recognised."""
        return None


EXT_MIME = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "pdf": "application/pdf", "csv": "text/csv", "tsv": "text/tab-separated-values", "txt": "text/plain",
    "html": "text/html", "json": "application/json", "md": "text/markdown", "png": "image/png",
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "svg": "image/svg+xml", "zip": "application/zip",
    "odt": "application/vnd.oasis.opendocument.text", "ods": "application/vnd.oasis.opendocument.spreadsheet",
    "odp": "application/vnd.oasis.opendocument.presentation", "rtf": "application/rtf", "epub": "application/epub+zip",
}


def mime_for(name: str, default: str = "application/octet-stream") -> str:
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    return EXT_MIME.get(ext, default)
