"""Word routes of the office module: merging documents with python-docx."""
import io
import zipfile

import docx
import pytest
from docx.enum.section import WD_ORIENT
from docx.shared import Mm, Pt, RGBColor
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from studio import office_routes

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@pytest.fixture(scope="module")
def client():
    app = FastAPI()
    app.include_router(office_routes.router, prefix="/api/studio")
    return TestClient(app)


def make(title, body, font="Calibri", colour=None, landscape=False, picture=False, items=(), header=None, footnote_xml=False):
    d = docx.Document()
    d.styles["Normal"].font.name = font
    if colour:
        d.styles["Heading 1"].font.color.rgb = RGBColor.from_string(colour)
        d.styles["Heading 1"].font.size = Pt(30)
    d.add_heading(title, level=1)
    d.add_paragraph(body)
    for it in items:
        d.add_paragraph(it, style="List Number")
    if picture:
        png = io.BytesIO()
        Image.new("RGB", (8, 8), (200, 30, 30)).save(png, "PNG")
        png.seek(0)
        d.add_picture(png, width=Mm(20))
    if landscape:
        s = d.sections[0]
        s.orientation = WD_ORIENT.LANDSCAPE
        s.page_width, s.page_height = s.page_height, s.page_width
    if header:
        d.sections[0].header.paragraphs[0].text = header
    out = io.BytesIO()
    d.save(out)
    return out.getvalue()


def post(client, datas, **form):
    files = [("files", ("d%d.docx" % i, d, DOCX)) for i, d in enumerate(datas)]
    return client.post("/api/studio/office/word/merge", files=files, data=form)


def texts(d):
    return [p.text for p in d.paragraphs if p.text]


def test_merge_keeps_text_styles_lists_pictures_and_page_setup(client):
    a = make("Alpha", "alpha body", items=["a1", "a2"], header="Alpha header")
    b = make("Beta", "beta body", font="Georgia", colour="AA0000", landscape=True, picture=True, items=["b1"])
    c = make("Gamma", "gamma body")
    r = post(client, [a, b, c])
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == DOCX
    d = docx.Document(io.BytesIO(r.content))
    assert texts(d) == ["Alpha", "alpha body", "a1", "a2", "Beta", "beta body", "b1", "Gamma", "gamma body"]
    # three sections, the middle one landscape
    assert [s.orientation == WD_ORIENT.LANDSCAPE for s in d.sections] == [False, True, False]
    assert d.sections[1].page_width > d.sections[1].page_height
    # the first document's header does not leak into the second
    assert d.sections[0].header.paragraphs[0].text == "Alpha header"
    assert not d.sections[1].header.is_linked_to_previous
    assert "".join(p.text for p in d.sections[1].header.paragraphs) == ""
    # B's heading style differs, so it is kept under a new name
    by_text = {p.text: p for p in d.paragraphs}
    assert by_text["Alpha"].style.style_id == "Heading1"
    assert by_text["Beta"].style.style_id == "Heading1m2"
    assert by_text["Beta"].style.font.color.rgb == RGBColor.from_string("AA0000")
    assert by_text["beta body"].style.style_id == "Normalm2"
    assert by_text["beta body"].style.font.name == "Georgia"
    assert by_text["alpha body"].style.font.name == "Calibri"
    # numbering restarts: the lists use different numbering instances
    num = lambda p: p._p.pPr.numPr.numId.val if p._p.pPr is not None and p._p.pPr.numPr is not None else None
    style_num = lambda p: p.style.element.pPr.numPr.numId.val
    assert style_num(by_text["a1"]) != style_num(by_text["b1"]) or num(by_text["a1"]) != num(by_text["b1"])
    # the picture arrived with a working relationship
    assert len(d.inline_shapes) == 1
    blip = d.inline_shapes[0]._inline.graphic.graphicData.pic.blipFill.blip
    assert d.part.related_parts[blip.embed].blob[:4] == b"\x89PNG"
    # drawing ids are unique and the package is a sound zip
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert z.testzip() is None
        assert any(n.startswith("word/media/m2_") for n in z.namelist())


def test_merge_with_page_breaks_uses_first_setup_and_styles(client):
    a = make("Alpha", "alpha body")
    b = make("Beta", "beta body", colour="AA0000", landscape=True)
    r = post(client, [a, b], separator="page", styles="first")
    assert r.status_code == 200, r.text
    d = docx.Document(io.BytesIO(r.content))
    assert len(d.sections) == 1
    assert d.sections[0].orientation != WD_ORIENT.LANDSCAPE
    assert texts(d) == ["Alpha", "alpha body", "Beta", "beta body"]
    assert "Heading1m2" not in [s.style_id for s in d.styles]
    breaks = [br for br in d.element.body.iter(W + "br") if br.get(W + "type") == "page"]
    assert len(breaks) == 1
    r2 = post(client, [a, b], separator="none")
    assert not [br for br in docx.Document(io.BytesIO(r2.content)).element.body.iter(W + "br")]


def test_merge_rejects_bad_input(client):
    a = make("Alpha", "alpha body")
    assert post(client, [a]).status_code == 400
    assert post(client, [a, a], separator="sideways").status_code == 400
    r = client.post("/api/studio/office/word/merge", files=[("files", ("a.docx", a, DOCX)), ("files", ("b.txt", b"hello", "text/plain"))])
    assert r.status_code == 400
    r = client.post("/api/studio/office/word/merge", files=[("files", ("a.docx", a, DOCX)), ("files", ("b.docx", b"not a zip", DOCX))])
    assert r.status_code == 422
    assert "Word document" in r.json()["detail"]
    r = client.post("/api/studio/office/word/merge", files=[("files", ("a.docx", a, DOCX)), ("files", ("b.docx", b"\xd0\xcf\x11\xe0rest", DOCX))])
    assert r.status_code == 422
    assert "password" in r.json()["detail"]


def test_existing_routes_still_answer(client):
    r = client.get("/api/studio/office/status")
    assert r.status_code == 200 and "libreoffice" in r.json()
