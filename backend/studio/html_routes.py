"""HTML to PDF through a real browser engine (headless Chrome or Chromium).

This gives the same output as "Print to PDF" in a browser: selectable text, every
script and font the system has, CSS print rules, page breaks. Tools fall back to
on-device rendering when no browser engine is available.
"""
import asyncio
import glob
import os
import shutil
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import outbound

router = APIRouter(prefix="/html")


def _end_group(proc) -> None:
    """End the browser and every process it started (its own process group, on macOS and Linux)."""
    pid = getattr(proc, "pid", None)
    if not pid:
        return
    try:
        if os.name != "nt":
            import signal
            os.killpg(pid, signal.SIGKILL)
        else:  # pragma: no cover - Windows only
            proc.kill()
    except (ProcessLookupError, PermissionError, OSError):
        pass

_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]
_PAGE_SIZES = {"A3", "A4", "A5", "Letter", "Legal", "Tabloid"}


def find_browser() -> Optional[str]:
    env = os.environ.get("CHROME_PATH")
    if env and Path(env).exists():
        return env
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"):
        found = shutil.which(name)
        if found:
            return found
    for path in _CANDIDATES:
        if Path(path).exists():
            return path
    # Browsers downloaded by Playwright
    cache = Path.home() / "Library/Caches/ms-playwright"
    if not cache.exists():
        cache = Path.home() / ".cache/ms-playwright"
    hits = sorted(glob.glob(str(cache / "chromium-*/chrome-*/**/Chromium"), recursive=True)
                  + glob.glob(str(cache / "chromium-*/chrome-linux/chrome")))
    return hits[-1] if hits else None


class HtmlToPdf(BaseModel):
    html: str = Field(max_length=20_000_000)
    page_size: str = "A4"
    landscape: bool = False
    margin_mm: float = Field(default=15, ge=0, le=60)
    print_background: bool = True
    javascript: bool = False
    # Leave page size and margins to the document's own @page rules.
    use_css_page: bool = False


def _branded(pdf: bytes) -> bytes:
    """Chrome stamps its user agent ("HeadlessChrome/...") as Creator and Skia as Producer. Name the app instead."""
    try:
        import io
        import pikepdf
        with pikepdf.open(io.BytesIO(pdf)) as doc:
            doc.docinfo[pikepdf.Name.Creator] = "Devvy Studio"
            doc.docinfo[pikepdf.Name.Producer] = "Devvy Studio"
            if pikepdf.Name.Metadata in doc.Root:
                with doc.open_metadata(set_pikepdf_as_editor=False, update_docinfo=False) as meta:
                    meta["xmp:CreatorTool"] = "Devvy Studio"
                    meta["pdf:Producer"] = "Devvy Studio"
            buf = io.BytesIO()
            doc.save(buf)
            return buf.getvalue()
    except Exception:
        return pdf  # the printed file is still good, only with the browser's name in it


@router.get("/engine")
async def engine():
    return {"available": find_browser() is not None}


def network_allowed(scope: Optional[dict]) -> bool:
    """Whether the document may fetch from the network while it renders. Off on the public server
    and for paired websites (a document could otherwise load pages from the user's own network,
    outbound.py), and wherever STUDIO_HTML_NETWORK=0."""
    if os.environ.get("STUDIO_HTML_NETWORK", "1") == "0":
        return False
    return not outbound.restricted(scope)


@router.post("/to-pdf")
async def to_pdf(req: HtmlToPdf, request: Request):
    browser = find_browser()
    if not browser:
        raise HTTPException(501, "No browser engine found on the backend. Install Google Chrome or Chromium, or set CHROME_PATH.")
    if req.page_size not in _PAGE_SIZES:
        raise HTTPException(400, f"Unknown page size. Use one of: {', '.join(sorted(_PAGE_SIZES))}.")

    html = req.html
    if not req.use_css_page:
        page_css = (f"<style>@page {{ size: {req.page_size}{' landscape' if req.landscape else ''}; "
                    f"margin: {req.margin_mm}mm; }}</style>")
        lower = html.lower()
        at = lower.find("</head>")
        html = html[:at] + page_css + html[at:] if at != -1 else page_css + html
    head = ""
    if "<meta charset" not in html.lower():
        head += '<meta charset="utf-8">'
    if outbound.restricted(request.scope):
        # Public server or a paired website: the document may embed only what it carries itself
        # (inline styles, data: images and fonts). No files from this computer, no network, no scripts.
        head += ("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; "
                 "style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:\">")
    elif not req.javascript:
        # Scripts in the document are blocked by policy. (Turning the script engine off
        # altogether also disables the browser's own print pipeline.)
        head += "<meta http-equiv=\"Content-Security-Policy\" content=\"script-src 'none'\">"
    html = head + html

    work = tempfile.mkdtemp(prefix="devvy-html-")
    try:
        src = Path(work) / "in.html"
        out = Path(work) / "out.pdf"
        src.write_text(html, encoding="utf-8")
        args = [
            browser, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
            "--disable-extensions", "--hide-scrollbars", "--no-pdf-header-footer",
            f"--user-data-dir={Path(work) / 'profile'}",
            f"--print-to-pdf={out}",
        ]
        if not network_allowed(request.scope):
            # No name resolves, and everything else (addresses written as numbers, localhost) goes to a
            # proxy that does not exist, so the document cannot fetch anything over the network.
            args += ["--host-resolver-rules=MAP * ~NOTFOUND", "--proxy-server=127.0.0.1:1", "--proxy-bypass-list=<-loopback>"]
        if os.environ.get("STUDIO_CHROME_NO_SANDBOX") == "1":
            args.append("--no-sandbox")
        args.append(src.as_uri())
        # A process group of its own: the browser starts several processes, and all of them must end
        # with it (at the time limit, or left behind after it printed).
        group = {"start_new_session": True} if os.name != "nt" else {}
        proc = await asyncio.create_subprocess_exec(
            *args, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE, **group)
        try:
            _, err = await asyncio.wait_for(proc.communicate(), timeout=60)
        except asyncio.TimeoutError:
            _end_group(proc)
            await proc.wait()
            raise HTTPException(504, "The browser engine took too long to render this document.")
        finally:
            if os.name != "nt":
                _end_group(proc)
        if not out.exists() or out.stat().st_size == 0:
            tail = (err or b"").decode("utf-8", "replace").strip().splitlines()[-3:]
            raise HTTPException(500, "The browser engine could not render this document. " + " ".join(tail))
        return Response(content=_branded(out.read_bytes()), media_type="application/pdf")
    finally:
        shutil.rmtree(work, ignore_errors=True)
