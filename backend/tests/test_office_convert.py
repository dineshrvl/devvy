"""`/office/convert`: any document LibreOffice opens to another format of its family. LibreOffice itself is mocked:
the fake writes the file LibreOffice would write, so the command line and the answer are checked without it."""
import os
import subprocess

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio import office_routes


@pytest.fixture()
def client(monkeypatch):
    calls = []

    def fake_run(cmd, timeout=0):
        calls.append(cmd)
        target = cmd[cmd.index("--convert-to") + 1]
        outdir = cmd[cmd.index("--outdir") + 1]
        ext = target.split(":")[0]
        with open(cmd[-1], "rb") as src:
            broken = src.read() == b"broken"
        if not broken:
            with open(os.path.join(outdir, f"input.{ext}"), "wb") as f:
                f.write(b"converted:" + target.encode())
        return subprocess.CompletedProcess(cmd, 0, b"", b"Error: source file could not be loaded")

    monkeypatch.setattr(office_routes, "find_soffice", lambda: "/usr/bin/soffice")
    monkeypatch.setattr(office_routes, "run_helper", fake_run)
    app = FastAPI()
    app.include_router(office_routes.router, prefix="/api/studio")
    c = TestClient(app)
    c.calls = calls
    return c


@pytest.mark.parametrize("name,to,filter_,mime", [
    ("a.odt", "docx", "docx:MS Word 2007 XML", "wordprocessingml"),
    ("a.rtf", "pdf", "pdf:writer_pdf_Export", "application/pdf"),
    ("a.doc", "docx", "docx:MS Word 2007 XML", "wordprocessingml"),
    ("a.docx", "odt", "odt:writer8", "opendocument.text"),
    ("a.pages", "pdf", "pdf:writer_pdf_Export", "application/pdf"),
    ("a.xls", "xlsx", "xlsx:Calc MS Excel 2007 XML", "spreadsheetml"),
    ("a.ods", "csv", "csv:Text - txt - csv (StarCalc):44,34,76,1", "text/csv"),
    ("a.ppt", "pptx", "pptx:Impress MS PowerPoint 2007 XML", "presentationml"),
    ("a.key", "pdf", "pdf:impress_pdf_Export", "application/pdf"),
    ("a.odp", "png", "png:impress_png_Export", "image/png"),
    ("a.vsdx", "svg", "svg:draw_svg_Export", "image/svg+xml"),
    ("a.pub", "pdf", "pdf:draw_pdf_Export", "application/pdf"),
])
def test_converts_each_family(client, name, to, filter_, mime):
    r = client.post("/api/studio/office/convert", files={"file": (name, b"data")}, data={"to": to})
    assert r.status_code == 200, r.text
    assert mime in r.headers["content-type"]
    assert r.content == b"converted:" + filter_.encode()
    cmd = client.calls[-1]
    assert cmd[cmd.index("--convert-to") + 1] == filter_
    assert cmd[-1].endswith(os.path.splitext(name)[1])
    assert any(a.startswith("-env:UserInstallation=") for a in cmd)


def test_refuses_a_target_outside_the_family(client):
    r = client.post("/api/studio/office/convert", files={"file": ("a.pptx", b"x")}, data={"to": "docx"})
    assert r.status_code == 400 and "presentation" in r.json()["detail"] and "pptx" in r.json()["detail"]
    r = client.post("/api/studio/office/convert", files={"file": ("a.txt", b"x")}, data={"to": "pdf"})
    assert r.status_code == 400 and "LibreOffice" in r.json()["detail"]
    assert not client.calls


def test_says_what_libreoffice_said_when_it_writes_nothing(client):
    r = client.post("/api/studio/office/convert", files={"file": ("a.odt", b"broken")}, data={"to": "pdf"})
    assert r.status_code == 422 and "could not be loaded" in r.json()["detail"]


def test_missing_libreoffice_and_empty_files(client, monkeypatch):
    r = client.post("/api/studio/office/convert", files={"file": ("a.odt", b"")}, data={"to": "pdf"})
    assert r.status_code == 400 and "empty" in r.json()["detail"]
    monkeypatch.setattr(office_routes, "find_soffice", lambda: None)
    r = client.post("/api/studio/office/convert", files={"file": ("a.odt", b"x")}, data={"to": "pdf"})
    assert r.status_code == 501 and "LibreOffice" in r.json()["detail"]


def test_to_pdf_takes_the_new_kinds_too(client):
    r = client.post("/api/studio/office/to-pdf", files={"file": ("plan.vsdx", b"x")})
    assert r.status_code == 200 and r.content == b"converted:pdf"
