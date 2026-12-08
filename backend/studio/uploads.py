"""Reading uploads with the size limit enforced while reading (the house rule of media_routes.py).

An upload is never read whole before its size is known: it is copied a chunk at a time, and the
copy stops as soon as it passes the limit. `length_guard` refuses a request from its
Content-Length before the body is read at all.
"""
from __future__ import annotations

from pathlib import Path
from typing import Callable

from fastapi import HTTPException, Request, UploadFile

CHUNK = 1024 * 1024
SLACK = 1024 * 1024  # multipart boundaries and the small form fields


def length_guard(limit_bytes: int, message: str) -> Callable[[Request], None]:
    """A router dependency: 413 when Content-Length says the whole request is over `limit_bytes`."""

    def check(request: Request) -> None:
        try:
            length = int(request.headers.get("content-length") or 0)
        except ValueError:
            length = 0
        if length > limit_bytes + SLACK:
            raise HTTPException(413, message)

    return check


async def read_capped(upload: UploadFile, limit: int, too_large: str, empty: str = "") -> bytes:
    """The upload's bytes, read in chunks; 413 as soon as it passes `limit`, 400 when empty (if `empty`)."""
    buf = bytearray()
    while True:
        chunk = await upload.read(CHUNK)
        if not chunk:
            break
        if len(buf) + len(chunk) > limit:
            raise HTTPException(413, too_large)
        buf += chunk
    if not buf and empty:
        raise HTTPException(400, empty)
    return bytes(buf)


async def save_capped(upload: UploadFile, dest: Path, limit: int, too_large: str, empty: str = "") -> int:
    """Copy the upload to `dest` in chunks; 413 as soon as it passes `limit`. Returns its size."""
    size = 0
    with open(dest, "wb") as out:
        while True:
            chunk = await upload.read(CHUNK)
            if not chunk:
                break
            size += len(chunk)
            if size > limit:
                raise HTTPException(413, too_large)
            out.write(chunk)
    if size == 0 and empty:
        raise HTTPException(400, empty)
    return size
