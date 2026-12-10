"""Office documents.

- `/office/status`, `/office/to-pdf`: conversion to PDF through LibreOffice when it is installed (optional).
- `/office/convert`: any document LibreOffice opens (Word, OpenDocument, RTF, older .doc/.xls/.ppt, Apple
  Pages, Numbers and Keynote, Publisher, Visio, WordPerfect) to another format of the same family.
- `/office/word/*`, `/office/excel/*`, `/office/pptx/*`: jobs done with python-docx, openpyxl, python-pptx
  and Pillow. None of these need LibreOffice.
"""
import asyncio
import os
import shutil
import subprocess
import tempfile
from typing import Optional

import io
from typing import List

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from engine_runtime import run_helper

router = APIRouter(prefix="/office")

_ALLOWED = {".docx", ".doc", ".odt", ".rtf", ".pptx", ".ppt", ".odp", ".xlsx", ".xls", ".ods",
            ".docm", ".dot", ".dotx", ".ott", ".fodt", ".wpd", ".wps", ".pages", ".numbers", ".key",
            ".xlsm", ".xlsb", ".fods", ".pps", ".ppsx", ".fodp", ".pub", ".vsd", ".vsdx", ".vdx", ".odg"}

# What LibreOffice opens each kind of file as, and what it can write for that kind.
_FAMILY = {
    **dict.fromkeys((".docx", ".doc", ".docm", ".dot", ".dotx", ".odt", ".ott", ".fodt", ".rtf", ".wpd", ".wps", ".pages"), "text"),
    **dict.fromkeys((".xlsx", ".xls", ".xlsm", ".xlsb", ".ods", ".fods", ".numbers"), "sheet"),
    **dict.fromkeys((".pptx", ".ppt", ".pps", ".ppsx", ".odp", ".fodp", ".key"), "slides"),
    **dict.fromkeys((".pub", ".vsd", ".vsdx", ".vdx", ".odg"), "drawing"),
}
# target: (LibreOffice --convert-to value, file extension it writes, media type)
_TARGETS = {
    "text": {
        "pdf": ("pdf:writer_pdf_Export", "pdf", "application/pdf"),
        "docx": ("docx:MS Word 2007 XML", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        "odt": ("odt:writer8", "odt", "application/vnd.oasis.opendocument.text"),
        "rtf": ("rtf:Rich Text Format", "rtf", "application/rtf"),
        "txt": ("txt:Text (encoded):UTF8", "txt", "text/plain; charset=utf-8"),
        "html": ("html:XHTML Writer File:UTF8", "html", "text/html; charset=utf-8"),
        "doc": ("doc:MS Word 97", "doc", "application/msword"),
    },
    "sheet": {
        "pdf": ("pdf:calc_pdf_Export", "pdf", "application/pdf"),
        "xlsx": ("xlsx:Calc MS Excel 2007 XML", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        "ods": ("ods:calc8", "ods", "application/vnd.oasis.opendocument.spreadsheet"),
        "csv": ("csv:Text - txt - csv (StarCalc):44,34,76,1", "csv", "text/csv; charset=utf-8"),
        "xls": ("xls:MS Excel 97", "xls", "application/vnd.ms-excel"),
        "html": ("html:HTML (StarCalc)", "html", "text/html; charset=utf-8"),
    },
    "slides": {
        "pdf": ("pdf:impress_pdf_Export", "pdf", "application/pdf"),
        "pptx": ("pptx:Impress MS PowerPoint 2007 XML", "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
        "odp": ("odp:impress8", "odp", "application/vnd.oasis.opendocument.presentation"),
        "ppt": ("ppt:MS PowerPoint 97", "ppt", "application/vnd.ms-powerpoint"),
        "png": ("png:impress_png_Export", "png", "image/png"),
        "svg": ("svg:impress_svg_Export", "svg", "image/svg+xml"),
    },
    "drawing": {
        "pdf": ("pdf:draw_pdf_Export", "pdf", "application/pdf"),
        "png": ("png:draw_png_Export", "png", "image/png"),
        "svg": ("svg:draw_svg_Export", "svg", "image/svg+xml"),
        "odg": ("odg:draw8", "odg", "application/vnd.oasis.opendocument.graphics"),
    },
}
_FAMILY_NAME = {"text": "a text document", "sheet": "a spreadsheet", "slides": "a presentation", "drawing": "a drawing"}
_MAX_BYTES = 200 * 1024 * 1024
_TIMEOUT = 180  # seconds
_MAC_PATHS = ["/Applications/LibreOffice.app/Contents/MacOS/soffice"]
_WIN_PATHS = [r"C:\Program Files\LibreOffice\program\soffice.exe", r"C:\Program Files (x86)\LibreOffice\program\soffice.exe"]

MISSING = ("Office to PDF uses LibreOffice, which is not installed on this computer. Install it, then try again: "
           "Windows: winget install TheDocumentFoundation.LibreOffice · macOS: brew install --cask libreoffice · "
           "Linux: sudo apt install libreoffice (or libreoffice.org)")


def find_soffice() -> Optional[str]:
    for name in ("soffice", "libreoffice"):
        path = shutil.which(name)
        if path:
            return path
    for path in _MAC_PATHS + _WIN_PATHS:
        if os.path.exists(path):
            return path
    return None


def _convert(soffice: str, data: bytes, ext: str, target: str = "pdf", out_ext: str = "pdf") -> bytes:
    with tempfile.TemporaryDirectory(prefix="devvy-office-") as tmp:
        src = os.path.join(tmp, f"input{ext}")
        with open(src, "wb") as f:
            f.write(data)
        outdir = os.path.join(tmp, "out")
        os.makedirs(outdir, exist_ok=True)
        # A private profile directory lets conversions run while the user's own LibreOffice is open.
        profile = "file://" + os.path.join(tmp, "profile").replace("\\", "/")
        cmd = [soffice, f"-env:UserInstallation={profile}", "--headless", "--norestore", "--convert-to", target, "--outdir", outdir, src]
        try:
            # In a process group of its own: soffice starts soffice.bin, which must end with it.
            done = run_helper(cmd, timeout=_TIMEOUT)
        except subprocess.TimeoutExpired:
            raise HTTPException(status_code=504, detail=f"LibreOffice took longer than {_TIMEOUT} seconds and was stopped.")
        except OSError as e:
            raise HTTPException(status_code=500, detail=f"LibreOffice could not be started: {e}")
        out = os.path.join(outdir, f"input.{out_ext}")
        if not os.path.exists(out):
            reason = (done.stderr or done.stdout or b"").decode("utf-8", "replace").strip()[-400:]
            raise HTTPException(status_code=422, detail=f"LibreOffice could not convert this file.{' ' + reason if reason else ''}")
        with open(out, "rb") as f:
            return f.read()


@router.get("/status")
async def status():
    path = find_soffice()
    return {"libreoffice": path is not None, "path": path, "message": None if path else MISSING}


@router.post("/to-pdf")
async def to_pdf(file: UploadFile = File(...)):
    """Convert a DOCX, PPTX or other Office document to PDF."""
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in _ALLOWED:
        raise HTTPException(status_code=400, detail="Choose a Word, Excel, PowerPoint or OpenDocument file (.docx, .xlsx, .pptx, .odt, .ods, .odp), or another document LibreOffice opens.")
    soffice = find_soffice()
    if not soffice:
        raise HTTPException(status_code=501, detail=MISSING)
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > _MAX_BYTES:
        raise HTTPException(status_code=413, detail="This file is larger than 200 MB.")
    pdf = await asyncio.to_thread(_convert, soffice, data, ext)
    return Response(content=pdf, media_type="application/pdf")


def convert_target(filename: str, to: str) -> tuple:
    """The LibreOffice target for converting `filename` to `to`, or an HTTP error saying what is possible."""
    ext = os.path.splitext(filename or "")[1].lower()
    family = _FAMILY.get(ext)
    if not family:
        raise HTTPException(status_code=400, detail="Choose a document LibreOffice opens: Word, OpenDocument, RTF, older .doc/.xls/.ppt, "
                            "Apple Pages, Numbers or Keynote, Publisher (.pub), Visio (.vsd, .vsdx) or WordPerfect.")
    targets = _TARGETS[family]
    to = (to or "").lower().lstrip(".")
    if to not in targets:
        raise HTTPException(status_code=400, detail=f"A {ext} file is {_FAMILY_NAME[family]}; it can become {', '.join(sorted(targets))}, not {to or 'nothing'}.")
    return (ext, *targets[to])


@router.post("/convert")
async def convert(file: UploadFile = File(...), to: str = Form("pdf")):
    """Convert a document LibreOffice opens to another format of the same family (text, spreadsheet, slides, drawing)."""
    ext, target, out_ext, mime = convert_target(file.filename or "", to)
    soffice = find_soffice()
    if not soffice:
        raise HTTPException(status_code=501, detail=MISSING.replace("Office to PDF uses", "This conversion uses"))
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > _MAX_BYTES:
        raise HTTPException(status_code=413, detail="This file is larger than 200 MB.")
    out = await asyncio.to_thread(_convert, soffice, data, ext, target, out_ext)
    return Response(content=out, media_type=mime)


# ---------------------------------------------------------------------------------------------
# Shared helpers for the routes below
# ---------------------------------------------------------------------------------------------

DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


async def read_upload(file: UploadFile, exts: tuple, what: str) -> bytes:
    """The bytes of an upload after checking its extension, that it is not empty and not over the size limit."""
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in exts:
        raise HTTPException(status_code=400, detail=f"Choose {what} ({', '.join(exts)}).")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > _MAX_BYTES:
        raise HTTPException(status_code=413, detail="This file is larger than 200 MB.")
    if data[:4] == b"\xd0\xcf\x11\xe0":
        raise HTTPException(status_code=422, detail="This file is password protected or in the older binary format. Remove the password or save it in the current format first.")
    return data


def file_response(data: bytes, mime: str, headers: Optional[dict] = None) -> Response:
    return Response(content=data, media_type=mime, headers=headers or {})


# ---------------------------------------------------------------------------------------------
# Word (python-docx)
# ---------------------------------------------------------------------------------------------

_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"
_WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
_WORD_SKIP_RELS = ("styles", "numbering", "settings", "theme", "fontTable", "webSettings", "footnotes", "endnotes",
                   "comments", "commentsExtended", "commentsIds", "commentsExtensible", "people", "customXml",
                   "glossaryDocument", "stylesWithEffects")
_WORD_MAX_FILES = 100


def _w(tag: str) -> str:
    return "{%s}%s" % (_W, tag)


def _word_canon(el) -> bytes:
    """A style as bytes with editing-session ids removed, so two copies of the same style compare equal."""
    from copy import deepcopy
    from lxml import etree
    c = deepcopy(el)
    for e in c.iter():
        for k in list(e.attrib):
            if k.startswith("{%s}rsid" % _W):
                del e.attrib[k]
    return etree.tostring(c, method="c14n")


def _word_share_namespaces(datas: list) -> bytes:
    """Declare on the first document's root every namespace prefix the others use.

    Moved content can refer to a prefix by name only (mc:Ignorable, mc:Choice Requires), which an XML
    library does not see as a use, so the declarations are added to the root before any content moves.
    """
    import re
    import zipfile
    decl, ignorable = {}, []
    roots = []
    for data in datas:
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                xml = z.read("word/document.xml").decode("utf-8", "replace")
        except (zipfile.BadZipFile, KeyError):
            raise HTTPException(status_code=422, detail="One of the files could not be read as a Word document.")
        m = re.search(r"<w:document\b[^>]*>", xml)
        root = m.group(0) if m else ""
        roots.append((xml, root))
        for prefix, uri in re.findall(r'xmlns:([\w.-]+)="([^"]*)"', root):
            decl.setdefault(prefix, uri)
        ig = re.search(r'mc:Ignorable="([^"]*)"', root)
        if ig:
            ignorable += [p for p in ig.group(1).split() if p not in ignorable]
    xml, root = roots[0]
    if not root:
        return datas[0]
    have = dict(re.findall(r'xmlns:([\w.-]+)="([^"]*)"', root))
    add = "".join(' xmlns:%s="%s"' % (p, u) for p, u in decl.items() if p not in have and u not in have.values())
    new_root = root
    if ignorable and "mc" in {**have, **decl}:
        new_root = re.sub(r'\s+mc:Ignorable="[^"]*"', "", new_root)
        add += ' mc:Ignorable="%s"' % " ".join(p for p in ignorable if p in {**have, **decl})
    if not add:
        return datas[0]
    new_root = new_root[:-1].rstrip("/") + add + ">"
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(datas[0])) as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            blob = zin.read(item.filename)
            if item.filename == "word/document.xml":
                blob = xml.replace(root, new_root, 1).encode("utf-8")
            zout.writestr(item, blob)
    return out.getvalue()


def _merge_docx(datas: list, separator: str, styles_mode: str) -> bytes:
    """Join Word documents into the first: styles, list numbering, pictures, charts, headers, footers and notes carried over."""
    import random
    from copy import deepcopy
    import docx
    from docx.opc.packuri import PackURI
    from docx.opc.part import Part
    from docx.oxml import OxmlElement
    from docx.oxml.parser import parse_xml
    from lxml import etree

    try:
        base = docx.Document(io.BytesIO(_word_share_namespaces(datas)))
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=422, detail="The first file could not be read as a Word document.")
    a_body = base.element.body
    a_styles = base.styles.element
    blank = {}

    def rel_part(part, suffix):
        for rel in part.rels.values():
            if not rel.is_external and rel.reltype.endswith("/" + suffix):
                return rel.target_part
        return None

    def part_xml(part):
        """The parsed XML of a part that python-docx loaded as plain bytes, kept so edits are saved."""
        if hasattr(part, "_element"):
            return part._element
        cached = getattr(part, "_devvy_xml", None)
        if cached is None:
            cached = etree.fromstring(part.blob)
            part._devvy_xml = cached
        return cached

    def new_header_footer(kind):
        root = "hdr" if kind == "header" else "ftr"
        blob = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:%s xmlns:w="%s"><w:p/></w:%s>' % (root, _W, root)).encode()
        name = base.part.package.next_partname("/word/%s%%d.xml" % kind)
        part = Part(name, "application/vnd.openxmlformats-officedocument.wordprocessingml.%s+xml" % kind, blob, base.part.package)
        return base.part.relate_to(part, _R + "/" + kind)

    for n, data in enumerate(datas[1:], start=2):
        try:
            src = docx.Document(io.BytesIO(data))
        except Exception:
            raise HTTPException(status_code=422, detail="File %d could not be read as a Word document." % n)
        tag = "m%d" % n
        b_body = src.element.body

        # Comments of appended documents are not carried over.
        for name in ("commentRangeStart", "commentRangeEnd"):
            for e in list(b_body.iter(_w(name))):
                e.getparent().remove(e)
        for ref in list(b_body.iter(_w("commentReference"))):
            run = ref.getparent()
            run.remove(ref)
            if run.tag == _w("r") and not [c for c in run if c.tag != _w("rPr")]:
                run.getparent().remove(run)
        if separator != "section":
            for s in list(b_body.iter(_w("sectPr"))):
                s.getparent().remove(s)

        # --- styles
        style_map, added, default_para = {}, [], ""
        b_styles = src.styles.element
        have = {s.get(_w("styleId")): s for s in a_styles.findall(_w("style"))}
        a_dd, b_dd = a_styles.find(_w("docDefaults")), b_styles.find(_w("docDefaults"))
        defaults_differ = styles_mode == "keep" and (_word_canon(a_dd) if a_dd is not None else b"") != (_word_canon(b_dd) if b_dd is not None else b"")
        for s in b_styles.findall(_w("style")):
            sid = s.get(_w("styleId")) or ""
            is_default = s.get(_w("default")) in ("1", "true")
            mine = have.get(sid)
            forced = defaults_differ and is_default and s.get(_w("type")) == "paragraph"
            if mine is not None and not forced and (styles_mode == "first" or _word_canon(mine) == _word_canon(s)):
                continue
            copy = deepcopy(s)
            copy.attrib.pop(_w("default"), None)
            if mine is not None:
                new_id = sid + tag
                copy.set(_w("styleId"), new_id)
                nm = copy.find(_w("name"))
                if nm is not None:
                    nm.set(_w("val"), "%s (%d)" % (nm.get(_w("val")), n))
                style_map[sid] = new_id
                if is_default and s.get(_w("type")) == "paragraph":
                    default_para = new_id
                if forced and b_dd is not None:
                    # This file's document-wide defaults (font, size, spacing) move into its renamed base style.
                    for holder, prop in (("rPrDefault", "rPr"), ("pPrDefault", "pPr")):
                        h = b_dd.find(_w(holder))
                        srcp = h.find(_w(prop)) if h is not None else None
                        if srcp is None:
                            continue
                        dst = copy.find(_w(prop))
                        if dst is None:
                            dst = OxmlElement("w:" + prop)
                            rpr = copy.find(_w("rPr"))
                            if prop == "pPr" and rpr is not None:
                                rpr.addprevious(dst)
                            else:
                                copy.append(dst)
                        for c in srcp:
                            if dst.find(c.tag) is None:
                                dst.append(deepcopy(c))
            a_styles.append(copy)
            added.append(copy)
        for copy in added:
            for ref in ("basedOn", "next", "link"):
                e = copy.find(_w(ref))
                if e is not None and e.get(_w("val")) in style_map:
                    e.set(_w("val"), style_map[e.get(_w("val"))])

        def restyle(root):
            if not style_map:
                return
            for name in ("pStyle", "rStyle", "tblStyle"):
                for e in root.iter(_w(name)):
                    if e.get(_w("val")) in style_map:
                        e.set(_w("val"), style_map[e.get(_w("val"))])
            if default_para:
                for p in root.iter(_w("p")):
                    ppr = p.find(_w("pPr"))
                    if ppr is not None and ppr.find(_w("pStyle")) is not None:
                        continue
                    if ppr is None:
                        ppr = OxmlElement("w:pPr")
                        p.insert(0, ppr)
                    st = OxmlElement("w:pStyle")
                    st.set(_w("val"), default_para)
                    ppr.insert(0, st)

        restyle(b_body)

        # --- list numbering
        b_num_part = rel_part(src.part, "numbering")
        b_num = part_xml(b_num_part) if b_num_part is not None else None
        if b_num is not None and b_num.findall(_w("num")):
            a_num = base.part.numbering_part.element
            off_a = max([int(e.get(_w("abstractNumId")) or 0) for e in a_num.findall(_w("abstractNum"))] or [-1]) + 1
            off_n = max([int(e.get(_w("numId")) or 0) for e in a_num.findall(_w("num"))] or [0])
            first_num = a_num.find(_w("num"))
            tail = a_num.find(_w("numIdMacAtCleanup"))
            for an in b_num.findall(_w("abstractNum")):
                c = deepcopy(an)
                c.set(_w("abstractNumId"), str(int(an.get(_w("abstractNumId")) or 0) + off_a))
                for e in c.findall(_w("nsid")):
                    # Word treats lists with the same nsid as one list; a fresh one keeps numbering separate.
                    e.set(_w("val"), "%08X" % random.randint(0x10000000, 0x7FFFFFFF))
                for name in ("pStyle", "styleLink", "numStyleLink"):
                    for e in c.iter(_w(name)):
                        if e.get(_w("val")) in style_map:
                            e.set(_w("val"), style_map[e.get(_w("val"))])
                anchor = first_num if first_num is not None else tail
                if anchor is not None:
                    anchor.addprevious(c)
                else:
                    a_num.append(c)
            for num in b_num.findall(_w("num")):
                c = deepcopy(num)
                c.set(_w("numId"), str(int(num.get(_w("numId")) or 0) + off_n))
                ref = c.find(_w("abstractNumId"))
                if ref is not None:
                    ref.set(_w("val"), str(int(ref.get(_w("val")) or 0) + off_a))
                if tail is not None:
                    tail.addprevious(c)
                else:
                    a_num.append(c)
            # A list that gets its numbering from a style shared with the first document would carry on that
            # document's count, so such paragraphs are given this document's own list directly.
            by_style = {}
            for st in b_styles.findall(_w("style")):
                npr = st.find(_w("pPr") + "/" + _w("numPr"))
                nid = npr.find(_w("numId")) if npr is not None else None
                if nid is not None and int(nid.get(_w("val")) or 0) > 0:
                    by_style[st.get(_w("styleId"))] = npr
            inv = {v: k for k, v in style_map.items()}
            for p in b_body.iter(_w("p")):
                ppr = p.find(_w("pPr"))
                st = ppr.find(_w("pStyle")) if ppr is not None else None
                sid = st.get(_w("val")) if st is not None else None
                npr = by_style.get(inv.get(sid, sid))
                if npr is None or sid in style_map or ppr.find(_w("numPr")) is not None:
                    continue
                c = deepcopy(npr)
                if c.find(_w("ilvl")) is None:
                    lvl = OxmlElement("w:ilvl")
                    lvl.set(_w("val"), "0")
                    c.insert(0, lvl)
                after = [e for e in ppr if e.tag in (_w("pStyle"), _w("keepNext"), _w("keepLines"), _w("pageBreakBefore"), _w("framePr"), _w("widowControl"))]
                after[-1].addnext(c)
            for root in [b_body] + added:
                for e in root.iter(_w("numId")):
                    v = int(e.get(_w("val")) or 0)
                    if v > 0:
                        e.set(_w("val"), str(v + off_n))

        # --- parts: pictures, charts, embedded objects, headers and footers
        copied = {}

        def copy_part(part):
            key = str(part.partname)
            if key in copied:
                return copied[key]
            head, _, leaf = key.rpartition("/")
            name = "%s/%s_%s" % (head, tag, leaf)
            existing = {str(p.partname) for p in base.part.package.iter_parts()}
            while name in existing:
                stem, dot, ext = name.rpartition(".")
                name = "%s_%s%s" % (stem, dot, ext)
            blob = part.blob
            if key.startswith("/word/header") or key.startswith("/word/footer"):
                root = etree.fromstring(blob)
                restyle(root)
                blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
            new = Part(PackURI(name), part.content_type, blob, base.part.package)
            copied[key] = new
            for rel in part.rels.values():
                if rel.is_external:
                    new.rels.add_relationship(rel.reltype, rel.target_ref, rel.rId, True)
                else:
                    new.rels.add_relationship(rel.reltype, copy_part(rel.target_part), rel.rId, False)
            return new

        used = set()
        for e in b_body.iter():
            for k, v in e.attrib.items():
                if k.startswith("{%s}" % _R):
                    used.add(v)
        id_map = {}
        for rel in src.part.rels.values():
            if rel.rId not in used or rel.reltype.rsplit("/", 1)[-1] in _WORD_SKIP_RELS:
                continue
            if rel.is_external:
                id_map[rel.rId] = base.part.relate_to(rel.target_ref, rel.reltype, is_external=True)
            else:
                id_map[rel.rId] = base.part.relate_to(copy_part(rel.target_part), rel.reltype)
        for e in b_body.iter():
            for k, v in e.attrib.items():
                if k.startswith("{%s}" % _R) and v in id_map:
                    e.set(k, id_map[v])

        # --- footnotes and endnotes
        for kind in ("footnote", "endnote"):
            refs = list(b_body.iter(_w(kind + "Reference")))
            b_part = rel_part(src.part, kind + "s")
            if not refs or b_part is None:
                continue
            b_notes = part_xml(b_part)
            a_part = rel_part(base.part, kind + "s")
            if a_part is None:
                root = etree.Element(b_notes.tag, nsmap=b_notes.nsmap)
                for sep in b_notes.findall(_w(kind)):
                    if sep.get(_w("type")):
                        root.append(deepcopy(sep))
                a_part = Part(PackURI("/word/%ss.xml" % kind), b_part.content_type, etree.tostring(root), base.part.package)
                base.part.relate_to(a_part, _R + "/" + kind + "s")
            a_notes = part_xml(a_part)
            off = max([int(x.get(_w("id")) or 0) for x in a_notes.findall(_w(kind))] or [0]) + 1
            by_id = {x.get(_w("id")): x for x in b_notes.findall(_w(kind))}
            for ref in refs:
                nid = ref.get(_w("id"))
                note = by_id.get(nid)
                if note is None or note.get(_w("type")):
                    continue
                c = deepcopy(note)
                c.set(_w("id"), str(int(nid) + off))
                restyle(c)
                for h in c.iter(_w("hyperlink")):
                    h.attrib.pop("{%s}id" % _R, None)
                a_notes.append(c)
                ref.set(_w("id"), str(int(nid) + off))

        # --- bookmarks keep unique ids
        max_bm = max([int(b.get(_w("id")) or 0) for b in a_body.iter(_w("bookmarkStart"))] or [0]) + 1
        for name in ("bookmarkStart", "bookmarkEnd"):
            for b in b_body.iter(_w(name)):
                b.set(_w("id"), str(int(b.get(_w("id")) or 0) + max_bm))

        # --- join the bodies
        a_final = a_body.find(_w("sectPr"))
        if a_final is None:
            a_final = OxmlElement("w:sectPr")
            a_body.append(a_final)
        incoming = [deepcopy(c) for c in b_body]
        if separator == "section":
            prior = list(a_body.iter(_w("sectPr")))
            p = OxmlElement("w:p")
            ppr = OxmlElement("w:pPr")
            p.append(ppr)
            a_body.append(p)
            ppr.append(a_final)
            for c in incoming:
                a_body.append(c)
            new_sects = [s for c in incoming for s in ([c] if c.tag == _w("sectPr") else list(c.iter(_w("sectPr"))))]
            if not new_sects:
                a_body.append(deepcopy(a_final))
            else:
                # The appended document starts on a new page and must not inherit the headers of the one before it.
                first = new_sects[0]
                for t in first.findall(_w("type")):
                    first.remove(t)
                for kind in ("header", "footer"):
                    refs = first.findall(_w(kind + "Reference"))
                    if any(r.get(_w("type")) == "default" for r in refs):
                        continue
                    if not any(s.findall(_w(kind + "Reference")) for s in prior):
                        continue
                    if kind not in blank:
                        blank[kind] = new_header_footer(kind)
                    ref = OxmlElement("w:%sReference" % kind)
                    ref.set(_w("type"), "default")
                    ref.set("{%s}id" % _R, blank[kind])
                    first.insert(0, ref)
        else:
            if separator == "page":
                p = OxmlElement("w:p")
                r = OxmlElement("w:r")
                br = OxmlElement("w:br")
                br.set(_w("type"), "page")
                r.append(br)
                p.append(r)
                a_final.addprevious(p)
            for c in incoming:
                a_final.addprevious(c)

    # Drawing ids must be unique across the joined document.
    for i, pr in enumerate(a_body.iter("{%s}docPr" % _WP), start=1):
        pr.set("id", str(i))
    # Parts python-docx holds as bytes were edited through a parsed copy; write those back.
    for part in base.part.package.iter_parts():
        cached = getattr(part, "_devvy_xml", None)
        if cached is not None:
            part._blob = etree.tostring(cached, xml_declaration=True, encoding="UTF-8", standalone=True)
    out = io.BytesIO()
    base.save(out)
    return out.getvalue()


@router.post("/word/merge")
async def word_merge(files: List[UploadFile] = File(...), separator: str = Form("section"), styles: str = Form("keep")):
    """Join several .docx files into one, keeping each document's styles, lists, pictures, headers and footers."""
    if len(files) < 2:
        raise HTTPException(status_code=400, detail="Add at least two Word documents to merge.")
    if len(files) > _WORD_MAX_FILES:
        raise HTTPException(status_code=400, detail=f"At most {_WORD_MAX_FILES} documents can be merged at once.")
    if separator not in ("section", "page", "none"):
        raise HTTPException(status_code=400, detail="separator must be section, page or none.")
    if styles not in ("keep", "first"):
        raise HTTPException(status_code=400, detail="styles must be keep or first.")
    datas = [await read_upload(f, (".docx", ".docm"), "Word documents") for f in files]
    merged = await asyncio.to_thread(_merge_docx, datas, separator, styles)
    return file_response(merged, DOCX_MIME)


# ---------------------------------------------------------------------------------------------
# Excel (openpyxl)
# ---------------------------------------------------------------------------------------------

# File-open passwords. openpyxl cannot read or write encrypted workbooks, so decryption is done here
# from the published format (MS-OFFCRYPTO): a compound file holding "EncryptionInfo" and
# "EncryptedPackage". Writing encrypted files is deliberately not offered.

_CFB_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_END = 0xFFFFFFFE


def cfb_streams(data: bytes) -> dict:
    """The streams of a compound file by name (storages are flattened; that is enough for encrypted Office files)."""
    import struct
    if data[:8] != _CFB_MAGIC or len(data) < 512:
        raise ValueError("not a compound file")
    sector_shift, mini_shift = struct.unpack_from("<HH", data, 30)
    ss, mss = 1 << sector_shift, 1 << mini_shift
    n_fat, first_dir, _, cutoff, first_mini, n_mini, first_difat, n_difat = struct.unpack_from("<IIIIIIII", data, 44)
    limit = len(data) // ss + 2

    def sector(n: int) -> bytes:
        return data[(n + 1) * ss:(n + 2) * ss]

    difat = [x for x in struct.unpack_from("<109I", data, 76) if x < 0xFFFFFFFA]
    nxt, guard = first_difat, 0
    while nxt < 0xFFFFFFFA and guard < limit:
        sec = sector(nxt)
        entries = struct.unpack(f"<{ss // 4}I", sec.ljust(ss, b"\xff"))
        difat += [x for x in entries[:-1] if x < 0xFFFFFFFA]
        nxt, guard = entries[-1], guard + 1
    fat: list = []
    for n in difat[:n_fat]:
        fat += struct.unpack(f"<{ss // 4}I", sector(n).ljust(ss, b"\xff"))

    def chain(start: int, table: list, read) -> bytes:
        out, n, steps = [], start, 0
        while n < 0xFFFFFFFA and n < len(table) and steps < limit * 64:
            out.append(read(n))
            n, steps = table[n], steps + 1
        return b"".join(out)

    directory = chain(first_dir, fat, sector)
    minifat_raw = chain(first_mini, fat, sector) if n_mini else b""
    minifat = list(struct.unpack(f"<{len(minifat_raw) // 4}I", minifat_raw)) if minifat_raw else []
    entries = []
    for off in range(0, len(directory) - 127, 128):
        e = directory[off:off + 128]
        name_len, kind = struct.unpack_from("<HB", e, 64)
        if kind not in (1, 2, 5) or name_len < 2:
            continue
        name = e[:name_len - 2].decode("utf-16-le", "replace")
        start, size = struct.unpack_from("<IQ", e, 116)
        if sector_shift == 9:
            size &= 0xFFFFFFFF
        entries.append((name, kind, start, size))
    root = next((e for e in entries if e[1] == 5), None)
    mini_stream = chain(root[2], fat, sector) if root else b""
    out = {}
    for name, kind, start, size in entries:
        if kind != 2:
            continue
        if size < cutoff:
            raw = chain(start, minifat, lambda n: mini_stream[n * mss:(n + 1) * mss])
        else:
            raw = chain(start, fat, sector)
        out[name] = raw[:size]
    return out


_HASHES = {"SHA1": "sha1", "SHA-1": "sha1", "SHA256": "sha256", "SHA384": "sha384", "SHA512": "sha512", "MD5": "md5"}
BLOCK_VERIFIER_INPUT = bytes.fromhex("fea7d2763b4b9e79")
BLOCK_VERIFIER_VALUE = bytes.fromhex("d7aa0f6d3061344e")
BLOCK_KEY_VALUE = bytes.fromhex("146e0be7abacd0d6")


def _aes(key: bytes, data: bytes, iv: Optional[bytes] = None, encrypt: bool = False) -> bytes:
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    cipher = Cipher(algorithms.AES(key), modes.CBC(iv) if iv is not None else modes.ECB())
    op = cipher.encryptor() if encrypt else cipher.decryptor()
    data = data + b"\0" * (-len(data) % 16)
    return op.update(data) + op.finalize()


def _fit(b: bytes, n: int) -> bytes:
    return b[:n] if len(b) >= n else b + b"\x36" * (n - len(b))


def agile_key(password: str, salt: bytes, spin: int, alg: str, block_key: bytes, key_bits: int) -> bytes:
    import hashlib
    import struct
    h = hashlib.new(alg, salt + password.encode("utf-16-le")).digest()
    for i in range(spin):
        h = hashlib.new(alg, struct.pack("<I", i) + h).digest()
    return _fit(hashlib.new(alg, h + block_key).digest(), key_bits // 8)


def _decrypt_agile(info: bytes, package: bytes, password: str) -> bytes:
    import base64
    import hashlib
    import struct
    import xml.etree.ElementTree as ET
    try:
        root = ET.fromstring(info[8:])
    except ET.ParseError:
        raise HTTPException(status_code=422, detail="The encryption details in this file could not be read.")
    ns = {"e": "http://schemas.microsoft.com/office/2006/encryption", "p": "http://schemas.microsoft.com/office/2006/keyEncryptor/password"}
    kd, ek = root.find("e:keyData", ns), root.find(".//p:encryptedKey", ns)
    if kd is None or ek is None:
        raise HTTPException(status_code=422, detail="This file is encrypted in a way that is not password based (for example with a certificate) and cannot be opened here.")
    b64 = lambda el, k: base64.b64decode(el.get(k, ""))
    try:
        alg, kd_alg = _HASHES[ek.get("hashAlgorithm", "")], _HASHES[kd.get("hashAlgorithm", "")]
    except KeyError:
        raise HTTPException(status_code=422, detail="This file uses a hash algorithm that is not supported here.")
    if ek.get("cipherAlgorithm") != "AES" or kd.get("cipherAlgorithm") != "AES" or ek.get("cipherChaining") != "ChainingModeCBC" or kd.get("cipherChaining") != "ChainingModeCBC":
        raise HTTPException(status_code=422, detail="This file uses a cipher that is not supported here (only AES in CBC mode is).")
    spin = int(ek.get("spinCount", "100000"))
    if spin > 10_000_000:
        raise HTTPException(status_code=422, detail="This file asks for an unreasonable amount of password hashing and was refused.")
    salt, bits, block = b64(ek, "saltValue"), int(ek.get("keyBits", "256")), int(ek.get("blockSize", "16"))
    iv = _fit(salt, block)
    key = lambda bk: agile_key(password, salt, spin, alg, bk, bits)
    v_in = _aes(key(BLOCK_VERIFIER_INPUT), b64(ek, "encryptedVerifierHashInput"), iv)[:int(ek.get("saltSize", "16"))]
    v_hash = _aes(key(BLOCK_VERIFIER_VALUE), b64(ek, "encryptedVerifierHashValue"), iv)
    digest = hashlib.new(alg, v_in).digest()
    if v_hash[:len(digest)] != digest:
        raise HTTPException(status_code=403, detail="That password is not correct.")
    secret = _aes(key(BLOCK_KEY_VALUE), b64(ek, "encryptedKeyValue"), iv)[:int(kd.get("keyBits", "256")) // 8]
    kd_salt, kd_block = b64(kd, "saltValue"), int(kd.get("blockSize", "16"))
    size = struct.unpack_from("<Q", package, 0)[0]
    out = bytearray()
    for i, off in enumerate(range(8, len(package), 4096)):
        seg_iv = _fit(hashlib.new(kd_alg, kd_salt + struct.pack("<I", i)).digest(), kd_block)
        out += _aes(secret, package[off:off + 4096], seg_iv)
    return bytes(out[:size])


def _decrypt_standard(info: bytes, package: bytes, password: str) -> bytes:
    import hashlib
    import struct
    header_size = struct.unpack_from("<I", info, 8)[0]
    _flags, _extra, alg_id, _alg_hash, key_bits = struct.unpack_from("<IIIII", info, 12)
    if alg_id not in (0x660E, 0x660F, 0x6610):
        raise HTTPException(status_code=422, detail="This file uses an old cipher (RC4) that is not supported here.")
    v = 12 + header_size
    salt_size = struct.unpack_from("<I", info, v)[0]
    salt = info[v + 4:v + 4 + 16][:salt_size]
    enc_verifier = info[v + 20:v + 36]
    hash_size = struct.unpack_from("<I", info, v + 36)[0]
    enc_hash = info[v + 40:v + 72]
    h = hashlib.sha1(salt + password.encode("utf-16-le")).digest()
    for i in range(50000):
        h = hashlib.sha1(struct.pack("<I", i) + h).digest()
    h = hashlib.sha1(h + struct.pack("<I", 0)).digest()
    x1 = hashlib.sha1(bytes(b ^ 0x36 for b in h.ljust(64, b"\0"))).digest()
    x2 = hashlib.sha1(bytes(b ^ 0x5C for b in h.ljust(64, b"\0"))).digest()
    key = (x1 + x2)[:key_bits // 8]
    verifier = _aes(key, enc_verifier)
    if _aes(key, enc_hash)[:hash_size] != hashlib.sha1(verifier).digest()[:hash_size]:
        raise HTTPException(status_code=403, detail="That password is not correct.")
    size = struct.unpack_from("<Q", package, 0)[0]
    return _aes(key, package[8:])[:size]


def decrypt_office(data: bytes, password: str) -> bytes:
    import struct
    import zipfile
    if data[:2] == b"PK":
        raise HTTPException(status_code=422, detail="This file is not password protected: it opens without a password already.")
    try:
        streams = cfb_streams(data)
    except Exception:
        raise HTTPException(status_code=422, detail="This file could not be read as a password-protected Office file.")
    info, package = streams.get("EncryptionInfo"), streams.get("EncryptedPackage")
    if info is None or package is None or len(info) < 12 or len(package) < 8:
        raise HTTPException(status_code=422, detail="This is an older binary Office file (.xls, .doc, .ppt), not an encrypted .xlsx, .docx or .pptx. Removing a password from that format is not supported.")
    major, minor = struct.unpack_from("<HH", info, 0)
    if (major, minor) == (4, 4):
        out = _decrypt_agile(info, package, password)
    elif minor == 2 and major in (2, 3, 4):
        out = _decrypt_standard(info, package, password)
    else:
        raise HTTPException(status_code=422, detail=f"This file uses an encryption version ({major}.{minor}) that is not supported here.")
    try:
        with zipfile.ZipFile(io.BytesIO(out)) as z:
            if "[Content_Types].xml" not in z.namelist():
                raise ValueError("no content types")
    except Exception:
        raise HTTPException(status_code=422, detail="The file was decrypted but the result is not a valid Office file; the original may be damaged.")
    return out


@router.post("/decrypt")
async def decrypt(file: UploadFile = File(...), password: str = Form(...)):
    """Remove the file-open password from an encrypted .xlsx, .docx or .pptx. The password is needed."""
    ext = os.path.splitext(file.filename or "")[1].lower()
    mimes = {".xlsx": XLSX_MIME, ".xlsm": XLSX_MIME, ".docx": DOCX_MIME, ".docm": DOCX_MIME, ".pptx": PPTX_MIME, ".pptm": PPTX_MIME}
    if ext not in mimes:
        raise HTTPException(status_code=400, detail="Choose an .xlsx, .docx or .pptx file.")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > _MAX_BYTES:
        raise HTTPException(status_code=413, detail="This file is larger than 200 MB.")
    out = await asyncio.to_thread(decrypt_office, data, password)
    return file_response(out, mimes[ext])


# ---------------------------------------------------------------------------------------------
# PowerPoint (python-pptx, Pillow)
# ---------------------------------------------------------------------------------------------

_PPTX_EXTS = (".pptx", ".pptm")
_P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main"
_A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
_R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_EMU_PER_INCH = 914400


def _pptx_shown_widths(prs) -> dict:
    """For each picture part, the widest it is shown anywhere, in EMU, as if uncropped."""
    shown: dict = {}
    for part in prs.part.package.iter_parts():
        root = getattr(part, "_element", None)
        if root is None:
            continue
        for pic in root.iter("{%s}pic" % _P_NS):
            blip = pic.find(".//{%s}blip" % _A_NS)
            ext = pic.find("{%s}spPr/{%s}xfrm/{%s}ext" % (_P_NS, _A_NS, _A_NS))
            rid = blip.get("{%s}embed" % _R_NS) if blip is not None else None
            if not rid or ext is None:
                continue
            try:
                target = part.related_part(rid)
                width = float(ext.get("cx") or 0)
            except Exception:
                continue
            crop = pic.find("{%s}blipFill/{%s}srcRect" % (_P_NS, _A_NS))
            if crop is not None:
                visible = 1 - (int(crop.get("l") or 0) + int(crop.get("r") or 0)) / 100000
                if 0.05 < visible < 1:
                    width /= visible
            key = str(target.partname)
            shown[key] = max(shown.get(key, 0), width)
    return shown


def _pptx_compress(data: bytes, dpi: int, quality: int, png_to_jpeg: bool):
    from PIL import Image
    from pptx import Presentation
    from pptx.opc.packuri import PackURI

    try:
        prs = Presentation(io.BytesIO(data))
    except Exception:
        raise HTTPException(status_code=422, detail="This file could not be read as a PowerPoint presentation.")
    slide_w = prs.slide_width or 12192000
    shown = _pptx_shown_widths(prs)
    parts = list(prs.part.package.iter_parts())
    names = {str(p.partname) for p in parts}
    stats = {"images": 0, "changed": 0, "bytes_before": 0, "bytes_after": 0}
    for part in parts:
        kind = part.content_type
        if kind not in ("image/png", "image/jpeg", "image/jpg") or not str(part.partname).startswith("/ppt/media/"):
            continue
        blob = part.blob
        stats["images"] += 1
        stats["bytes_before"] += len(blob)
        best = blob
        try:
            img = Image.open(io.BytesIO(blob))
            img.load()
            if getattr(img, "n_frames", 1) > 1:
                raise ValueError("animated")
            # A picture used as a fill has no size of its own; allow it the full slide width.
            width_emu = shown.get(str(part.partname)) or slide_w
            target = max(16, int(round(width_emu / _EMU_PER_INCH * dpi)))
            if img.width > target * 1.05:
                img = img.resize((target, max(1, round(img.height * target / img.width))), Image.LANCZOS)
            resized = img.width != Image.open(io.BytesIO(blob)).width
            is_jpeg = kind != "image/png"
            if is_jpeg:
                out = io.BytesIO()
                keep = img if img.mode in ("RGB", "L", "CMYK") else img.convert("RGB")
                keep.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
                if len(out.getvalue()) < len(blob) * 0.95 or resized:
                    best = out.getvalue() if len(out.getvalue()) < len(blob) else blob
            else:
                has_alpha = img.mode in ("RGBA", "LA", "PA") or "transparency" in img.info
                if has_alpha:
                    rgba = img.convert("RGBA")
                    has_alpha = rgba.getextrema()[3][0] < 255
                out = io.BytesIO()
                img.save(out, "PNG", optimize=True)
                png = out.getvalue()
                if len(png) < len(best):
                    best = png
                if png_to_jpeg and not has_alpha:
                    out = io.BytesIO()
                    img.convert("RGB").save(out, "JPEG", quality=quality, optimize=True, progressive=True)
                    jpg = out.getvalue()
                    new_name = os.path.splitext(str(part.partname))[0] + ".jpg"
                    # Flat artwork compresses better as PNG; only switch when JPEG clearly wins.
                    if len(jpg) < len(best) * 0.8 and new_name not in names:
                        names.discard(str(part.partname))
                        names.add(new_name)
                        part.partname = PackURI(new_name)
                        part._content_type = "image/jpeg"
                        best = jpg
        except HTTPException:
            raise
        except Exception:
            best = blob  # a picture Pillow cannot read stays as it is
        if best is not blob:
            part._blob = best
            stats["changed"] += 1
        stats["bytes_after"] += len(best)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue(), stats


@router.post("/pptx/compress")
async def pptx_compress(file: UploadFile = File(...), dpi: int = Form(150), quality: int = Form(80), png_to_jpeg: bool = Form(True)):
    """Scale down and recompress the pictures of a presentation. Each picture is sized for the largest place it is shown."""
    data = await read_upload(file, _PPTX_EXTS, "a PowerPoint presentation")
    if not 36 <= dpi <= 600:
        raise HTTPException(status_code=400, detail="The resolution must be between 36 and 600 DPI.")
    if not 20 <= quality <= 100:
        raise HTTPException(status_code=400, detail="JPEG quality must be between 20 and 100.")
    out, stats = await asyncio.to_thread(_pptx_compress, data, dpi, quality, png_to_jpeg)
    headers = {"X-Devvy-Images": str(stats["images"]), "X-Devvy-Images-Changed": str(stats["changed"]),
               "X-Devvy-Image-Bytes-Before": str(stats["bytes_before"]), "X-Devvy-Image-Bytes-After": str(stats["bytes_after"])}
    return file_response(out, PPTX_MIME, headers)


@router.post("/pptx/info")
async def pptx_info(file: UploadFile = File(...)):
    """Slide count, slide size and what takes the space in a presentation."""
    data = await read_upload(file, _PPTX_EXTS, "a PowerPoint presentation")

    def work():
        from pptx import Presentation
        try:
            prs = Presentation(io.BytesIO(data))
        except Exception:
            raise HTTPException(status_code=422, detail="This file could not be read as a PowerPoint presentation.")
        kinds: dict = {}
        for part in prs.part.package.iter_parts():
            kind = part.content_type.split("/")[0] if part.content_type.split("/")[0] in ("image", "video", "audio") else "other"
            kinds[kind] = kinds.get(kind, 0) + len(part.blob)
        notes = sum(1 for s in prs.slides if s.has_notes_slide and s.notes_slide.notes_text_frame is not None and s.notes_slide.notes_text_frame.text.strip())
        return {"slides": len(prs.slides), "width_emu": prs.slide_width, "height_emu": prs.slide_height, "slides_with_notes": notes, "bytes_by_kind": kinds}

    return await asyncio.to_thread(work)
