"""PDFs printed by the browser engine name Devvy Studio as their creator, not HeadlessChrome."""
import asyncio
import io
from pathlib import Path

import pikepdf

from studio import html_routes


class _Req:
    scope = {"devvy_auth": "key"}


def _chrome_pdf() -> bytes:
    pdf = pikepdf.new()
    pdf.add_blank_page()
    pdf.docinfo[pikepdf.Name.Creator] = "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0.0.0 Safari/537.36"
    pdf.docinfo[pikepdf.Name.Producer] = "Skia/PDF m140"
    pdf.docinfo[pikepdf.Name.Title] = "Notes"
    buf = io.BytesIO()
    pdf.save(buf)
    return buf.getvalue()


def test_printed_pdf_is_branded(monkeypatch):
    async def fake_exec(*args, **kw):
        out = next(a for a in args if a.startswith("--print-to-pdf=")).split("=", 1)[1]
        Path(out).write_bytes(_chrome_pdf())

        class P:
            async def communicate(self):
                return b"", b""
        return P()

    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.setattr(html_routes, "find_browser", lambda: "/bin/chrome")
    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    res = asyncio.run(html_routes.to_pdf(html_routes.HtmlToPdf(html="<p>x</p>"), _Req()))
    with pikepdf.open(io.BytesIO(res.body)) as doc:
        assert str(doc.docinfo["/Creator"]) == "Devvy Studio"
        assert str(doc.docinfo["/Producer"]) == "Devvy Studio"
        assert str(doc.docinfo["/Title"]) == "Notes"
        assert b"HeadlessChrome" not in res.body


def test_unreadable_output_is_returned_as_is():
    assert html_routes._branded(b"not a pdf") == b"not a pdf"
