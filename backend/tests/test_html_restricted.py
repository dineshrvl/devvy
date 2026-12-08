"""HTML to PDF for the public server and paired websites: the document carries everything itself."""
import asyncio
from pathlib import Path

import pytest
from fastapi import HTTPException

from studio import html_routes


class _Req:
    def __init__(self, scope):
        self.scope = scope


def _render(monkeypatch, scope, **body):
    seen = {}

    async def fake_exec(*args, **kw):
        seen["html"] = Path(args[-1].removeprefix("file://")).read_text()

        class P:
            async def communicate(self):
                return b"", b"no output"
        return P()

    monkeypatch.setattr(html_routes, "find_browser", lambda: "/bin/chrome")
    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    with pytest.raises(HTTPException):  # the fake browser writes no PDF
        asyncio.run(html_routes.to_pdf(html_routes.HtmlToPdf(html="<p>x</p>", **body), _Req(scope)))
    return seen["html"]


def test_paired_website_gets_a_closed_policy(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    html = _render(monkeypatch, {"devvy_auth": "pair"}, javascript=True)
    assert "default-src 'none'" in html


def test_public_server_gets_a_closed_policy(monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert "default-src 'none'" in _render(monkeypatch, {})


def test_own_computer_keeps_its_files_and_network(monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    html = _render(monkeypatch, {"devvy_auth": "key"})
    assert "default-src 'none'" not in html and "script-src 'none'" in html
