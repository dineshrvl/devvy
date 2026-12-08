"""PDF jobs a browser cannot do alone: passwords, permissions and stronger compression.

Compression downsamples and re-encodes images with pypdf and Pillow, so it needs no system tool.
"""
import asyncio
import io
import math
import os
import shutil
import subprocess
import tempfile
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pypdf import PdfReader, PdfWriter
from pypdf.constants import UserAccessPermissions as Perm
from pypdf.errors import PdfReadError

from .uploads import length_guard, read_capped

_MAX_BYTES = 300 * 1024 * 1024
_TOO_LARGE = "This PDF is larger than 300 MB."
# The PDF plus small extras (a certificate, a signature picture, trusted roots).
router = APIRouter(prefix="/pdf", dependencies=[Depends(length_guard(_MAX_BYTES + 16 * 1024 * 1024, _TOO_LARGE))])


async def _read(file: UploadFile) -> bytes:
    """The uploaded PDF, read in chunks: refused as soon as it passes the limit, never read whole first."""
    return await read_capped(file, _MAX_BYTES, _TOO_LARGE, empty="The uploaded file is empty.")


def _open(data: bytes, password: str = "") -> PdfReader:
    """Open a PDF, unlocking it with `password` when it is protected."""
    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception:
        raise HTTPException(status_code=400, detail="This file could not be read as a PDF.")
    if reader.is_encrypted:
        try:
            ok = reader.decrypt(password or "")
            if not ok and password:
                ok = reader.decrypt("")
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"This PDF uses protection that cannot be opened here: {e}")
        if not ok:
            raise HTTPException(
                status_code=400,
                detail="That password is not correct." if password else "This PDF is password protected. Enter its current password.",
            )
    return reader


def _writer(reader: PdfReader) -> PdfWriter:
    try:
        return PdfWriter(clone_from=reader)
    except PdfReadError as e:
        raise HTTPException(status_code=400, detail=f"This PDF could not be processed: {e}")


def _pdf(writer: PdfWriter, extra_headers: Optional[dict] = None) -> Response:
    buf = io.BytesIO()
    writer.write(buf)
    return Response(content=buf.getvalue(), media_type="application/pdf", headers=extra_headers or {})


def _permissions(allow_print: bool, allow_copy: bool, allow_modify: bool, allow_annotate: bool,
                 allow_forms: bool, allow_assemble: bool) -> Perm:
    # Reserved bits must stay set; only the named permissions are toggled.
    flags = Perm.all()
    for allowed, bits in (
        (allow_print, Perm.PRINT | Perm.PRINT_TO_REPRESENTATION),
        (allow_copy, Perm.EXTRACT),
        (allow_modify, Perm.MODIFY),
        (allow_annotate, Perm.ADD_OR_MODIFY),
        (allow_forms, Perm.FILL_FORM_FIELDS),
        (allow_assemble, Perm.ASSEMBLE_DOC),
    ):
        if not allowed:
            flags &= ~bits
    # Screen readers keep access to text even when copying is off.
    return flags | Perm.EXTRACT_TEXT_AND_GRAPHICS


@router.post("/protect")
async def protect(file: UploadFile = File(...), user_password: str = Form(...), owner_password: str = Form("")):
    """Require a password to open the PDF (AES-256)."""
    if not user_password:
        raise HTTPException(status_code=400, detail="Enter a password.")
    data = await _read(file)
    try:
        locked = PdfReader(io.BytesIO(data)).is_encrypted
    except Exception:
        raise HTTPException(status_code=400, detail="This file could not be read as a PDF.")
    if locked:
        raise HTTPException(status_code=400, detail="This PDF is already protected. Use Change password instead.")
    writer = _writer(_open(data))
    writer.encrypt(user_password=user_password, owner_password=owner_password or user_password, algorithm="AES-256")
    return _pdf(writer)


@router.post("/unlock")
async def unlock(file: UploadFile = File(...), password: str = Form("")):
    """Remove the password and all restrictions. Needs the current password when one is set for opening."""
    data = await _read(file)
    reader = _open(data, password)
    return _pdf(_writer(reader))


@router.post("/restrict")
async def restrict(
    file: UploadFile = File(...),
    owner_password: str = Form(...),
    password: str = Form(""),
    user_password: str = Form(""),
    allow_print: bool = Form(True),
    allow_copy: bool = Form(False),
    allow_modify: bool = Form(False),
    allow_annotate: bool = Form(False),
    allow_forms: bool = Form(True),
    allow_assemble: bool = Form(False),
):
    """Let anyone open the PDF but limit printing, copying and editing. The owner password lifts the limits."""
    if not owner_password:
        raise HTTPException(status_code=400, detail="Enter an owner password. It is needed to lift the restrictions later.")
    if user_password and user_password == owner_password:
        raise HTTPException(status_code=400, detail="The owner password must differ from the password used to open the PDF.")
    writer = _writer(_open(await _read(file), password))
    writer.encrypt(
        user_password=user_password,
        owner_password=owner_password,
        algorithm="AES-256",
        permissions_flag=_permissions(allow_print, allow_copy, allow_modify, allow_annotate, allow_forms, allow_assemble),
    )
    return _pdf(writer)


@router.post("/change-password")
async def change_password(
    file: UploadFile = File(...),
    old_password: str = Form(""),
    new_password: str = Form(...),
    new_owner_password: str = Form(""),
):
    """Replace the password of a protected PDF."""
    if not new_password:
        raise HTTPException(status_code=400, detail="Enter the new password.")
    writer = _writer(_open(await _read(file), old_password))
    writer.encrypt(user_password=new_password, owner_password=new_owner_password or new_password, algorithm="AES-256")
    return _pdf(writer)


# Quality presets. `dpi` is the most an image keeps at the size it is drawn on the page.
_PRESETS = {
    "screen": {"dpi": 72, "quality": 50},
    "ebook": {"dpi": 150, "quality": 70},
    "print": {"dpi": 300, "quality": 85},
}
_LEGACY_LEVELS = {"low": "print", "medium": "ebook", "high": "screen"}
_IDENTITY = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def _mul(outer, m):
    """The matrix that applies `m` first and then `outer` (PDF [a b c d e f] form)."""
    return (
        outer[0] * m[0] + outer[2] * m[1], outer[1] * m[0] + outer[3] * m[1],
        outer[0] * m[2] + outer[2] * m[3], outer[1] * m[2] + outer[3] * m[3],
        outer[0] * m[4] + outer[2] * m[5] + outer[4], outer[1] * m[4] + outer[3] * m[5] + outer[5],
    )


def _image_usage(writer: PdfWriter) -> dict:
    """Largest size in points at which each image object is drawn, keyed by object id.

    Walks every page's content, and the forms it draws, following the transformation matrix.
    """
    from pypdf.generic import ContentStream

    usage: dict = {}

    def note(ref, w_pt, h_pt):
        if ref is None:
            return
        old = usage.get(ref.idnum)
        usage[ref.idnum] = (max(w_pt, old[0]), max(h_pt, old[1])) if old else (w_pt, h_pt)

    def walk(holder, resources, ctm, depth, seen):
        if depth > 8 or resources is None:
            return
        try:
            xobjects = resources.get("/XObject")
            xobjects = xobjects.get_object() if xobjects is not None else {}
            ops = ContentStream(holder, writer).operations
        except Exception:
            return
        stack = []
        for operands, op in ops:
            if op == b"q":
                stack.append(ctm)
            elif op == b"Q":
                ctm = stack.pop() if stack else ctm
            elif op == b"cm" and len(operands) == 6:
                try:
                    ctm = _mul(ctm, [float(v) for v in operands])
                except Exception:
                    pass
            elif op == b"Do" and operands:
                raw = xobjects.raw_get(operands[0]) if operands[0] in xobjects else None
                if raw is None:
                    continue
                ref = raw if hasattr(raw, "idnum") else None
                try:
                    obj = raw.get_object()
                    subtype = obj.get("/Subtype")
                except Exception:
                    continue
                if subtype == "/Image":
                    note(ref, math.hypot(ctm[0], ctm[1]), math.hypot(ctm[2], ctm[3]))
                elif subtype == "/Form":
                    key = ref.idnum if ref is not None else id(obj)
                    if key in seen:
                        continue
                    inner = ctm
                    matrix = obj.get("/Matrix")
                    if matrix is not None and len(matrix) == 6:
                        try:
                            inner = _mul(ctm, [float(v) for v in matrix])
                        except Exception:
                            pass
                    res = obj.get("/Resources")
                    walk(obj, res.get_object() if res is not None else resources, inner, depth + 1, seen | {key})

    for page in writer.pages:
        try:
            contents = page.get_contents()
            res = page.get("/Resources")
            if contents is None or res is None:
                continue
            walk(contents, res.get_object(), _IDENTITY, 0, frozenset())
        except Exception:
            continue
    return usage


def _colour_kind(cs) -> str:
    """'gray', 'rgb', 'cmyk', 'indexed' or 'other' for a /ColorSpace value."""
    try:
        cs = cs.get_object() if hasattr(cs, "get_object") else cs
        if isinstance(cs, str):
            return {"/DeviceGray": "gray", "/CalGray": "gray", "/DeviceRGB": "rgb", "/CalRGB": "rgb", "/DeviceCMYK": "cmyk"}.get(cs, "other")
        head = cs[0]
        if head == "/ICCBased":
            n = int(cs[1].get_object().get("/N", 0))
            return {1: "gray", 3: "rgb", 4: "cmyk"}.get(n, "other")
        if head == "/Indexed":
            return "indexed"
        if head in ("/CalGray",):
            return "gray"
        if head in ("/CalRGB",):
            return "rgb"
    except Exception:
        pass
    return "other"


def _set_stream(obj, data: bytes, entries: dict, drop=("/DecodeParms", "/Decode", "/Interpolate")):
    from pypdf.generic import NameObject, NumberObject

    for key in drop:
        if key in obj:
            del obj[key]
    for key, value in entries.items():
        if isinstance(value, int):
            obj[NameObject(key)] = NumberObject(value)
        elif isinstance(value, str):
            obj[NameObject(key)] = NameObject(value)
        else:
            obj[NameObject(key)] = value
    obj._data = data
    if hasattr(obj, "decoded_self"):
        obj.decoded_self = None


def _recompress_image(obj, drawn, dpi: int, quality: int, grayscale: bool, keep_cmyk: bool) -> int:
    """Downsample and re-encode one image in place. Returns bytes saved (0 when it is left alone)."""
    from PIL import Image
    import zlib

    if obj.get("/ImageMask") is True or bool(obj.get("/ImageMask")):
        return 0
    width, height = int(obj.get("/Width", 0)), int(obj.get("/Height", 0))
    if width < 16 or height < 16:
        return 0
    old = obj._data if isinstance(obj._data, (bytes, bytearray)) else bytes(obj._data)
    if len(old) < 2048:
        return 0
    mask = obj.get("/Mask")
    if mask is not None and not hasattr(mask.get_object(), "get_data"):
        return 0  # colour-key transparency would be broken by lossy re-encoding
    filters = obj.get("/Filter")
    filters = [str(f) for f in filters] if isinstance(filters, list) else ([str(filters)] if filters else [])
    bits = int(obj.get("/BitsPerComponent", 8))
    kind = _colour_kind(obj.get("/ColorSpace"))
    if kind == "other" or bits == 1 or any(f in ("/CCITTFaxDecode", "/JBIG2Decode") for f in filters):
        return 0  # bilevel scans are already compact and JPEG would damage them

    if kind == "cmyk" and keep_cmyk and not grayscale:
        return 0  # print files keep their CMYK images untouched
    comps_of = {"gray": 1, "rgb": 3, "cmyk": 4, "indexed": 1}[kind]
    inverted = False
    decode = obj.get("/Decode")
    if decode is not None:
        try:
            values = [float(v) for v in decode]
        except Exception:
            return 0
        if kind != "indexed" and values == [1.0, 0.0] * comps_of:
            inverted = True
        elif kind == "indexed" or values != [0.0, 1.0] * comps_of:
            return 0
    is_jpeg = bool(filters) and filters[-1] in ("/DCTDecode", "/JPXDecode")
    try:
        data = obj.get_data()
        if is_jpeg:
            img = Image.open(io.BytesIO(data))
            img.load()
            if img.mode == "CMYK" and filters[-1] == "/DCTDecode":
                inverted = not inverted  # Pillow already inverts CMYK JPEG samples when it reads them
        else:
            if bits != 8:
                return 0
            comps = {"gray": 1, "rgb": 3, "cmyk": 4, "indexed": 1}[kind]
            if len(data) < width * height * comps:
                return 0
            if kind == "indexed":
                cs = obj["/ColorSpace"].get_object() if hasattr(obj["/ColorSpace"], "get_object") else obj["/ColorSpace"]
                base = _colour_kind(cs[1])
                lookup = cs[3].get_object()
                palette = lookup.get_data() if hasattr(lookup, "get_data") else (lookup.original_bytes if hasattr(lookup, "original_bytes") else bytes(lookup))
                if base != "rgb":
                    return 0
                img = Image.frombytes("P", (width, height), bytes(data[: width * height]))
                img.putpalette(bytes(palette)[:768])
            else:
                mode = {"gray": "L", "rgb": "RGB", "cmyk": "CMYK"}[kind]
                img = Image.frombytes(mode, (width, height), bytes(data[: width * height * comps]))
    except Exception:
        return 0
    if img.mode not in ("L", "RGB", "CMYK", "P"):
        try:
            img = img.convert("RGB")
        except Exception:
            return 0
    if img.size != (width, height):
        return 0
    if {"L": "gray", "RGB": "rgb", "CMYK": "cmyk", "P": "indexed"}[img.mode] != kind:
        return 0  # the stored data does not match the declared colour space
    if inverted:
        from PIL import ImageChops
        img = ImageChops.invert(img)

    # Images that are not drawn by any page are assumed to fill a Letter page at most.
    drawn_w, drawn_h = drawn if drawn and drawn[0] > 1 and drawn[1] > 1 else (612.0, 792.0)
    current = max(width / (drawn_w / 72.0), height / (drawn_h / 72.0))
    scale = min(1.0, dpi / current) if current > 0 else 1.0
    if scale > 0.92:
        scale = 1.0  # not worth the resampling blur
    new_size = (max(1, round(width * scale)), max(1, round(height * scale)))

    # Flat graphics (few colours) stay lossless; photos become JPEG.
    flat = img.mode == "P" or (width * height <= 4_000_000 and img.getcolors(256) is not None)
    work = img
    if work.mode == "P":
        work = work.convert("RGB")
    if work.mode == "CMYK":
        work = work.convert("RGB")
    if grayscale and work.mode != "L":
        work = work.convert("L")
    if new_size != work.size:
        work = work.resize(new_size, Image.LANCZOS)
    space = {"L": "/DeviceGray", "RGB": "/DeviceRGB"}[work.mode]
    # Keep a calibrated or ICC colour space when the number of channels has not changed.
    original_space = obj.raw_get("/ColorSpace") if "/ColorSpace" in obj else None
    if kind == {"L": "gray", "RGB": "rgb"}[work.mode] and original_space is not None:
        space = original_space

    candidates = []
    if flat:
        candidates.append(("/FlateDecode", zlib.compress(work.tobytes(), 9)))
    else:
        buf = io.BytesIO()
        work.save(buf, format="JPEG", quality=quality, optimize=True, progressive=False,
                  subsampling=0 if quality >= 85 else 2)
        candidates.append(("/DCTDecode", buf.getvalue()))
    best_filter, best = min(candidates, key=lambda c: len(c[1]))
    if len(best) >= len(old) * 0.95:
        return 0
    _set_stream(obj, best, {"/Width": new_size[0], "/Height": new_size[1], "/BitsPerComponent": 8,
                            "/ColorSpace": space, "/Filter": best_filter})
    return len(old) - len(best)


def _recompress_mask(obj, target, limit_px: int) -> int:
    """Shrink a soft mask to the size its image now has. Masks stay lossless."""
    from PIL import Image
    import zlib

    try:
        width, height = int(obj.get("/Width", 0)), int(obj.get("/Height", 0))
        if int(obj.get("/BitsPerComponent", 8)) != 8 or width * height < limit_px or "/Matte" in obj:
            return 0
        filters = obj.get("/Filter")
        filters = [str(f) for f in filters] if isinstance(filters, list) else ([str(filters)] if filters else [])
        if any(f in ("/DCTDecode", "/JPXDecode", "/CCITTFaxDecode", "/JBIG2Decode") for f in filters):
            return 0
        if target[0] >= width or target[1] >= height:
            return 0
        old = len(obj._data)
        data = obj.get_data()
        if len(data) < width * height:
            return 0
        img = Image.frombytes("L", (width, height), bytes(data[: width * height])).resize(target, Image.LANCZOS)
        new = zlib.compress(img.tobytes(), 9)
        if len(new) >= old:
            return 0
        _set_stream(obj, new, {"/Width": target[0], "/Height": target[1], "/BitsPerComponent": 8,
                               "/ColorSpace": "/DeviceGray", "/Filter": "/FlateDecode"})
        return old - len(new)
    except Exception:
        return 0


def _strip_metadata(writer: PdfWriter) -> None:
    try:
        writer._info = None  # pypdf 4+: no document information dictionary is written
    except Exception:
        pass
    try:
        writer.metadata = None
    except Exception:
        pass
    root = writer._root_object
    for key in ("/Metadata", "/PieceInfo"):
        if key in root:
            del root[key]
    for page in writer.pages:
        for key in ("/Metadata", "/PieceInfo", "/Thumb", "/LastModified"):
            if key in page:
                del page[key]


def _compress(data: bytes, password: str, dpi: int, quality: int, grayscale: bool, strip_metadata: bool,
              keep_cmyk: bool) -> tuple:
    """Returns (pdf bytes, images re-encoded, images seen)."""
    writer = _writer(_open(data, password))
    usage = _image_usage(writer)
    done, seen = 0, 0
    masks = []
    for obj in list(writer._objects):
        try:
            if obj is None or not hasattr(obj, "_data") or obj.get("/Subtype") != "/Image":
                continue
        except Exception:
            continue
        ref = getattr(obj, "indirect_reference", None)
        idnum = ref.idnum if ref is not None else None
        if idnum is not None and idnum not in usage and _is_mask(writer, obj):
            continue
        seen += 1
        try:
            before = (int(obj.get("/Width", 0)), int(obj.get("/Height", 0)))
            saved = _recompress_image(obj, usage.get(idnum), dpi, quality, grayscale, keep_cmyk)
            if saved:
                done += 1
                after = (int(obj["/Width"]), int(obj["/Height"]))
                smask = obj.get("/SMask")
                if smask is not None and after != before:
                    masks.append((smask.get_object(), after))
        except Exception:
            continue  # an image that cannot be re-encoded is kept as it is
    for mask, target in masks:
        _recompress_mask(mask, target, 4096)
    for page in writer.pages:
        try:
            page.compress_content_streams(level=9)
        except Exception:
            continue  # a page that cannot be recompressed is kept as it is
    if strip_metadata:
        _strip_metadata(writer)
    try:
        writer.compress_identical_objects(remove_identicals=True, remove_orphans=True)
    except Exception:
        pass
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue(), done, seen


def _is_mask(writer: PdfWriter, obj) -> bool:
    """True for soft masks, which are handled together with the image they belong to."""
    cache = getattr(writer, "_devvy_masks", None)
    if cache is None:
        cache = set()
        for other in writer._objects:
            try:
                if other is not None and hasattr(other, "_data") and other.get("/Subtype") == "/Image":
                    for key in ("/SMask", "/Mask"):
                        raw = other.raw_get(key) if key in other else None
                        if raw is not None and hasattr(raw, "idnum"):
                            cache.add(raw.idnum)
            except Exception:
                continue
        writer._devvy_masks = cache
    ref = getattr(obj, "indirect_reference", None)
    return ref is not None and ref.idnum in cache


def _compress_gs(data: bytes, preset: str, gs: str) -> Optional[bytes]:
    with tempfile.TemporaryDirectory(prefix="devvy-pdf-") as tmp:
        src, dst = os.path.join(tmp, "in.pdf"), os.path.join(tmp, "out.pdf")
        with open(src, "wb") as f:
            f.write(data)
        cmd = [gs, "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.6",
               f"-dPDFSETTINGS=/{'printer' if preset == 'print' else preset}", "-dDetectDuplicateImages=true",
               f"-sOutputFile={dst}", src]
        try:
            done = subprocess.run(cmd, capture_output=True, timeout=300)
        except (subprocess.TimeoutExpired, OSError):
            return None
        if done.returncode != 0 or not os.path.exists(dst):
            return None
        with open(dst, "rb") as f:
            return f.read()


@router.post("/compress")
async def compress(
    file: UploadFile = File(...),
    preset: str = Form(""),
    level: str = Form(""),
    dpi: int = Form(0),
    quality: int = Form(0),
    grayscale: bool = Form(False),
    strip_metadata: bool = Form(False),
    password: str = Form(""),
    linearize: bool = Form(False),
):
    """Make a PDF smaller: images are downsampled to the preset's DPI at the size they are drawn and
    re-encoded as JPEG, page content is recompressed, and duplicate and unused objects are removed.

    Presets: screen (72 DPI), ebook (150 DPI), print (300 DPI). `dpi` and `quality` override the preset.
    The response headers report the original size, the new size and the percentage saved.
    `linearize` arranges the file for fast web view (the first page can be shown before the rest has loaded).
    PDF/A conversion is not offered: it needs Ghostscript or a comparable engine, which is not part of this backend.
    """
    name = (preset or _LEGACY_LEVELS.get(level, "") or "ebook").lower()
    if name not in _PRESETS:
        raise HTTPException(status_code=400, detail="Preset must be screen, ebook or print.")
    if level and level not in _LEGACY_LEVELS:
        raise HTTPException(status_code=400, detail="Level must be low, medium or high.")
    target_dpi = dpi or _PRESETS[name]["dpi"]
    target_quality = quality or _PRESETS[name]["quality"]
    if not 20 <= target_dpi <= 1200:
        raise HTTPException(status_code=400, detail="DPI must be between 20 and 1200.")
    if not 5 <= target_quality <= 95:
        raise HTTPException(status_code=400, detail="JPEG quality must be between 5 and 95.")
    data = await _read(file)
    _open(data, password)  # fail early with a clear message for unreadable or locked files
    best, engine, done, seen = data, "none", 0, 0
    out, done, seen = await asyncio.to_thread(_compress, data, password, target_dpi, target_quality, grayscale,
                                              strip_metadata, name == "print")
    if len(out) < len(best) or strip_metadata or grayscale:
        best, engine = out, "pypdf+pillow"
    gs = shutil.which("gs") or shutil.which("gswin64c")
    if gs and not (dpi or quality or grayscale or strip_metadata):
        alt = await asyncio.to_thread(_compress_gs, data, name, gs)
        if alt and len(alt) < len(best):
            best, engine = alt, "ghostscript"
    # A last pass with qpdf: objects are packed into compressed object streams, Flate data is squeezed at
    # the highest level and resources no page uses are dropped. Kept only when it helps or was asked for.
    packed = await asyncio.to_thread(_repack, best, linearize)
    linearized = False
    if packed and (linearize or len(packed) < len(best)):
        if len(packed) < len(data) or linearize or strip_metadata or grayscale:
            best = packed
            engine = "qpdf" if engine == "none" else f"{engine}+qpdf"
            linearized = linearize
    saved = max(0.0, (1 - len(best) / len(data)) * 100) if data else 0.0
    names = ["X-Linearized", "X-Original-Size", "X-Compressed-Size", "X-Saved-Percent", "X-Compression-Engine", "X-Images-Recompressed", "X-Images-Found"]
    headers = {
        "X-Original-Size": str(len(data)),
        "X-Compressed-Size": str(len(best)),
        "X-Saved-Percent": f"{saved:.1f}",
        "X-Compression-Engine": engine,
        "X-Images-Recompressed": str(done),
        "X-Images-Found": str(seen),
        "X-Linearized": "true" if linearized else "false",
        "Access-Control-Expose-Headers": ", ".join(names),
    }
    return Response(content=best, media_type="application/pdf", headers=headers)


# --- qpdf pass (pikepdf): tighter packing, unused resources, fast web view ----------------------

def _repack(data: bytes, linearize: bool) -> Optional[bytes]:
    """Rewrite with qpdf: objects packed into compressed object streams, Flate streams recompressed
    at the highest level, resources no page uses removed and, when asked, linearised for fast web view."""
    try:
        import pikepdf
    except Exception:
        return None
    try:
        with pikepdf.open(io.BytesIO(data)) as pdf:
            try:
                pdf.remove_unreferenced_resources()
            except Exception:
                pass
            buf = io.BytesIO()
            pdf.save(buf, compress_streams=True, recompress_flate=True, linearize=linearize,
                     object_stream_mode=pikepdf.ObjectStreamMode.generate)
            return buf.getvalue()
    except Exception:
        return None


# --- True redaction -----------------------------------------------------------------------------
# Rectangles arrive in viewer coordinates: points from the top left corner of the page as it is
# displayed (crop box and /Rotate applied), which is what pdf.js and the app use.

import json
import re


class _Unsafe(Exception):
    """This page's content cannot be edited with confidence. The caller rasterises the page instead."""


_ID = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def _pt(m, x, y):
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def _num(v) -> float:
    try:
        return float(v)
    except Exception:
        raise _Unsafe("a number in the page content could not be read")


def _shallow(d):
    """A new dictionary with the same entries, so that changing it does not touch other pages."""
    import pikepdf
    return pikepdf.Dictionary({k: v for k, v in d.items()}) if d is not None else pikepdf.Dictionary()


def _inherited(obj, key):
    seen = 0
    while obj is not None and seen < 32:
        if key in obj:
            return obj[key]
        obj = obj.get("/Parent")
        seen += 1
    return None


def _page_geometry(page):
    """(x0, y0, w, h, rotation, user unit) of the visible page area in user space."""
    media = _inherited(page, "/MediaBox")
    crop = _inherited(page, "/CropBox")
    if media is None:
        raise _Unsafe("the page has no size")
    m = [float(v) for v in media]
    mx0, my0, mx1, my1 = min(m[0], m[2]), min(m[1], m[3]), max(m[0], m[2]), max(m[1], m[3])
    if crop is not None:
        c = [float(v) for v in crop]
        cx0, cy0, cx1, cy1 = max(mx0, min(c[0], c[2])), max(my0, min(c[1], c[3])), min(mx1, max(c[0], c[2])), min(my1, max(c[1], c[3]))
        if cx1 > cx0 and cy1 > cy0:
            mx0, my0, mx1, my1 = cx0, cy0, cx1, cy1
    rot = _inherited(page, "/Rotate")
    rot = int(rot) % 360 if rot is not None else 0
    if rot not in (0, 90, 180, 270):
        rot = 0
    unit = page.get("/UserUnit")
    return mx0, my0, mx1 - mx0, my1 - my0, rot, float(unit) if unit is not None else 1.0


def _viewer_to_user(geom, rect):
    """A viewer rectangle (x, y, w, h from the top left, as displayed) as (x0, y0, x1, y1) in user space."""
    x0, y0, w, h, rot, unit = geom
    vh = (w if rot in (90, 270) else h)
    pts = []
    for vx, ty in ((rect[0], rect[1]), (rect[0] + rect[2], rect[1] + rect[3])):
        vx, vy = vx / unit, vh - ty / unit
        if rot == 90:
            pts.append((x0 + w - vy, y0 + vx))
        elif rot == 180:
            pts.append((x0 + w - vx, y0 + h - vy))
        elif rot == 270:
            pts.append((x0 + vy, y0 + h - vx))
        else:
            pts.append((x0 + vx, y0 + vy))
    (ax, ay), (bx, by) = pts
    return min(ax, bx), min(ay, by), max(ax, bx), max(ay, by)


def _user_to_viewer(geom, box):
    """The inverse of `_viewer_to_user`: (x0, y0, x1, y1) in user space as viewer x, y, w, h."""
    x0, y0, w, h, rot, unit = geom
    vh = (w if rot in (90, 270) else h)
    pts = []
    for ux, uy in ((box[0], box[1]), (box[2], box[3])):
        if rot == 90:
            vx, vy = uy - y0, x0 + w - ux
        elif rot == 180:
            vx, vy = x0 + w - ux, y0 + h - uy
        elif rot == 270:
            vx, vy = y0 + h - uy, ux - x0
        else:
            vx, vy = ux - x0, uy - y0
        pts.append((vx * unit, (vh - vy) * unit))
    (ax, ay), (bx, by) = pts
    return {"x": round(min(ax, bx), 2), "y": round(min(ay, by), 2), "w": round(abs(ax - bx), 2), "h": round(abs(ay - by), 2)}


def _to_unicode_map(stream) -> dict:
    """Character code to text, from a /ToUnicode CMap."""
    out: dict = {}
    try:
        data = stream.read_bytes().decode("latin-1")
    except Exception:
        return out

    def text(hexs: str) -> str:
        raw = bytes.fromhex(hexs if len(hexs) % 2 == 0 else hexs + "0")
        try:
            return raw.decode("utf-16-be")
        except Exception:
            return raw.decode("latin-1")

    for block in re.findall(r"beginbfchar(.*?)endbfchar", data, re.S):
        toks = re.findall(r"<([0-9A-Fa-f\s]*)>", block)
        for i in range(0, len(toks) - 1, 2):
            try:
                out[int(re.sub(r"\s", "", toks[i]), 16)] = text(re.sub(r"\s", "", toks[i + 1]))
            except Exception:
                continue
    for block in re.findall(r"beginbfrange(.*?)endbfrange", data, re.S):
        for m in re.finditer(r"<([0-9A-Fa-f\s]*)>\s*<([0-9A-Fa-f\s]*)>\s*(\[(.*?)\]|<([0-9A-Fa-f\s]*)>)", block, re.S):
            try:
                lo, hi = int(re.sub(r"\s", "", m.group(1)), 16), int(re.sub(r"\s", "", m.group(2)), 16)
                if hi - lo > 65535:
                    continue
                if m.group(4) is not None:
                    for k, h in enumerate(re.findall(r"<([0-9A-Fa-f\s]*)>", m.group(4))):
                        if lo + k <= hi:
                            out[lo + k] = text(re.sub(r"\s", "", h))
                else:
                    base = re.sub(r"\s", "", m.group(5))
                    start = text(base)
                    if not start:
                        continue
                    for k in range(hi - lo + 1):
                        out[lo + k] = start[:-1] + chr(ord(start[-1]) + k)
            except Exception:
                continue
    return out


class _Font:
    """Advance widths (thousandths of the font size) and text for the character codes of one font."""

    def __init__(self, obj):
        import pikepdf

        subtype = str(obj.get("/Subtype", ""))
        self.two_byte = False
        self.widths: dict = {}
        self.default = 0.0
        self.scale = 1.0
        self.text: dict = {}
        if subtype == "/Type0":
            enc = obj.get("/Encoding")
            if not isinstance(enc, pikepdf.Name) or str(enc) != "/Identity-H":
                raise _Unsafe("a font uses a character encoding that cannot be followed (vertical or legacy CJK)")
            kids = obj.get("/DescendantFonts")
            if kids is None or len(kids) < 1:
                raise _Unsafe("a composite font is incomplete")
            cid = kids[0]
            self.two_byte = True
            self.default = float(cid.get("/DW", 1000))
            w = cid.get("/W")
            if w is not None:
                items = list(w)
                i = 0
                while i < len(items):
                    first = int(items[i])
                    if i + 1 < len(items) and isinstance(items[i + 1], pikepdf.Array):
                        for k, v in enumerate(items[i + 1]):
                            self.widths[first + k] = float(v)
                        i += 2
                    elif i + 2 < len(items):
                        last, v = int(items[i + 1]), float(items[i + 2])
                        if last - first > 70000:
                            raise _Unsafe("a font has an invalid width table")
                        for c in range(first, last + 1):
                            self.widths[c] = v
                        i += 3
                    else:
                        break
        elif subtype in ("/Type1", "/MMType1", "/TrueType", "/Type3"):
            if subtype == "/Type3":
                fm = obj.get("/FontMatrix")
                self.scale = float(fm[0]) * 1000 if fm is not None and len(fm) == 6 else 1.0
            names = self._encoding(obj, subtype)
            widths = obj.get("/Widths")
            if widths is not None:
                first = int(obj.get("/FirstChar", 0))
                desc = obj.get("/FontDescriptor")
                self.default = float(desc.get("/MissingWidth", 0)) if desc is not None else 0.0
                for k, v in enumerate(widths):
                    self.widths[first + k] = float(v)
            else:
                self._core_widths(obj, names)
            for code, ch in names.items():
                self.text[code] = ch
        else:
            raise _Unsafe("a font of an unknown kind is used")
        tu = obj.get("/ToUnicode")
        if tu is not None and isinstance(tu, pikepdf.Stream):
            self.text.update(_to_unicode_map(tu))

    @staticmethod
    def _encoding(obj, subtype) -> dict:
        """Character code to text for a simple font, from its /Encoding."""
        import pikepdf
        try:
            from pypdf import _codecs as tables
            from pypdf._codecs.adobe_glyphs import adobe_glyphs
        except Exception:
            return {}
        base_name = str(obj.get("/BaseFont", "")).split("+")[-1].lstrip("/")
        enc = obj.get("/Encoding")
        base, diffs = None, None
        if isinstance(enc, pikepdf.Name):
            base = str(enc)
        elif isinstance(enc, pikepdf.Dictionary):
            base = str(enc.get("/BaseEncoding", "")) or None
            diffs = enc.get("/Differences")
        table = {"/WinAnsiEncoding": tables._win_encoding, "/MacRomanEncoding": tables._mac_encoding,
                 "/StandardEncoding": tables._std_encoding}.get(base or "")
        if table is None:
            if base_name.startswith("Symbol"):
                table = tables._symbol_encoding
            elif base_name.startswith("ZapfDingbats"):
                table = tables._zapfding_encoding
            else:
                table = tables._win_encoding if subtype == "/TrueType" else tables._std_encoding
        names = {code: ch for code, ch in enumerate(table) if code < 256 and ch and ch != "\x00"}
        if diffs is not None:
            code = 0
            for item in diffs:
                if isinstance(item, pikepdf.Name):
                    name = str(item)
                    ch = adobe_glyphs.get(name)
                    if ch is None and re.fullmatch(r"/uni[0-9A-Fa-f]{4}", name):
                        ch = chr(int(name[4:], 16))
                    if ch is not None:
                        names[code] = ch
                    else:
                        names.pop(code, None)
                    code += 1
                else:
                    code = int(item)
        return names

    def _core_widths(self, obj, names: dict) -> None:
        """Widths of the 14 standard fonts, which may be used without a width table."""
        try:
            from pypdf._codecs.core_font_metrics import CORE_FONT_METRICS
        except Exception:
            raise _Unsafe("a font has no width table")
        name = str(obj.get("/BaseFont", "")).split("+")[-1].lstrip("/")
        metrics = CORE_FONT_METRICS.get(name)
        if metrics is None:
            raise _Unsafe("a font has no width table")
        table = metrics.character_widths
        self.default = float(table.get("default", 500))
        for code, ch in names.items():
            if ch in table:
                self.widths[code] = float(table[ch])

    def width(self, code: int) -> float:
        return self.widths.get(code, self.default) * self.scale


class _Gs:
    __slots__ = ("ctm", "font", "size", "tc", "tw", "th", "tl", "rise")

    def __init__(self):
        self.ctm, self.font, self.size = _ID, None, 0.0
        self.tc = self.tw = self.tl = self.rise = 0.0
        self.th = 1.0

    def copy(self):
        g = _Gs()
        for k in self.__slots__:
            setattr(g, k, getattr(self, k))
        return g


_PATH_OPS = {"m": 1, "l": 1, "c": 3, "v": 2, "y": 2, "h": 0, "re": 0}
_PAINT_OPS = {"S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"}
_SHOW_OPS = {"Tj", "TJ", "'", '"'}


class _Glyph:
    __slots__ = ("text", "box", "core", "ox", "oy", "ex", "ey", "ux", "uy", "em")


class _Redactor:
    """Walks a page's content, removing what lies inside the rectangles.

    `rects` are (x0, y0, x1, y1) in user space. With `collect` set, nothing is changed and every
    glyph is recorded instead (used for searching and for checking the result).
    """

    def __init__(self, pdf, rects, hidden=None, collect=None):
        self.pdf, self.rects, self.hidden, self.collect = pdf, rects, hidden or set(), collect
        self.fonts: dict = {}
        self.stats = {"glyphs": 0, "images_cropped": 0, "images_removed": 0, "paths": 0, "hidden": 0}
        self.mcids: set = set()
        self.serial = 0

    # -- geometry --
    def _overlap(self, box, share=0.1) -> bool:
        x0, y0, x1, y1 = box
        area = max(0.0, x1 - x0) * max(0.0, y1 - y0)
        for r in self.rects:
            ix, iy = min(x1, r[2]) - max(x0, r[0]), min(y1, r[3]) - max(y0, r[1])
            if area <= 1e-9:
                if r[0] <= (x0 + x1) / 2 <= r[2] and r[1] <= (y0 + y1) / 2 <= r[3]:
                    return True
            elif ix > 0 and iy > 0 and ix * iy >= share * area:
                return True
        return False

    def _inside(self, pts) -> bool:
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
        return any(r[0] - 0.5 <= x0 and r[1] - 0.5 <= y0 and x1 <= r[2] + 0.5 and y1 <= r[3] + 0.5 for r in self.rects)

    # -- resources --
    def _font(self, resources, name):
        fonts = resources.get("/Font") if resources is not None else None
        obj = fonts.get(name) if fonts is not None else None
        if obj is None:
            raise _Unsafe("the page uses a font that is not defined")
        return self._load_font(obj)

    def _load_font(self, obj):
        """The font, or the reason it cannot be followed. The reason only matters if text is drawn with it."""
        key = obj.objgen if obj.is_indirect else id(obj)
        if key not in self.fonts:
            try:
                self.fonts[key] = _Font(obj)
            except _Unsafe as e:
                self.fonts[key] = str(e)
            except Exception:
                self.fonts[key] = "a font on the page could not be read"
        return self.fonts[key]

    def _is_hidden(self, oc) -> bool:
        """True when optional content `oc` (a layer or a membership dictionary) is switched off."""
        if oc is None or not self.hidden:
            return False
        import pikepdf
        try:
            if str(oc.get("/Type", "")) == "/OCMD":
                groups = oc.get("/OCGs")
                if groups is None or "/VE" in oc or str(oc.get("/P", "/AnyOn")) != "/AnyOn":
                    return False
                groups = list(groups) if isinstance(groups, pikepdf.Array) else [groups]
                return bool(groups) and all(g.is_indirect and g.objgen in self.hidden for g in groups)
            return oc.is_indirect and oc.objgen in self.hidden
        except Exception:
            return False

    # -- text --
    def _show(self, items, gs, kill):
        font = gs.font
        if font is None or isinstance(font, str):
            if kill or self.rects or self.collect is not None:
                raise _Unsafe(font or "text is drawn before a font is chosen")
            return items, 0  # nothing on this page depends on where this text is
        step = 2 if font.two_byte else 1
        out, run, removed = [], bytearray(), 0
        for it in items:
            if not isinstance(it, (bytes, bytearray)):
                n = _num(it)
                tx = -n / 1000.0 * gs.size * gs.th
                self.tm = (*self.tm[:4], self.tm[4] + tx * self.tm[0], self.tm[5] + tx * self.tm[1])
                if run:
                    out.append(bytes(run))
                    run = bytearray()
                out.append(it)
                continue
            usable = len(it) - (len(it) % step)
            for i in range(0, usable, step):
                code = it[i] if step == 1 else (it[i] << 8) | it[i + 1]
                w0 = font.width(code) / 1000.0
                adv = w0 * gs.size + gs.tc + (gs.tw if step == 1 and code == 32 else 0.0)
                m = _mul(gs.ctm, self.tm)
                gw = w0 * gs.size * gs.th
                quad = [_pt(m, x, y) for x in (0.0, gw) for y in (gs.rise - 0.1 * gs.size, gs.rise + 0.7 * gs.size)]
                xs, ys = [p[0] for p in quad], [p[1] for p in quad]
                hit = kill or (self.collect is None and self._overlap((min(xs), min(ys), max(xs), max(ys))))
                if self.collect is not None:
                    g = _Glyph()
                    g.text = font.text.get(code, "�")
                    full = [_pt(m, x, y) for x in (0.0, gw) for y in (gs.rise - 0.24 * gs.size, gs.rise + 0.88 * gs.size)]
                    fx, fy = [p[0] for p in full], [p[1] for p in full]
                    g.box = (min(fx), min(fy), max(fx), max(fy))
                    g.ox, g.oy = _pt(m, 0.0, gs.rise)
                    g.ex, g.ey = _pt(m, adv * gs.th, gs.rise)
                    g.ux, g.uy = m[0] * gs.th, m[1] * gs.th
                    g.em = math.hypot(m[2], m[3]) * abs(gs.size)
                    g.core = (min(xs), min(ys), max(xs), max(ys))
                    self.collect.append(g)
                if hit:
                    removed += 1
                    if run:
                        out.append(bytes(run))
                        run = bytearray()
                    if gs.size:
                        out.append(round(-adv * 1000.0 / gs.size, 3))
                else:
                    run += it[i:i + step]
                tx = adv * gs.th
                self.tm = (*self.tm[:4], self.tm[4] + tx * self.tm[0], self.tm[5] + tx * self.tm[1])
            run += it[usable:]
        if run:
            out.append(bytes(run))
        return out, removed

    # -- images --
    def _redact_image(self, obj, ctm):
        """A copy of image `obj` with the covered pixels painted black, None to drop it, or `obj` when untouched."""
        import pikepdf
        from PIL import Image, ImageDraw

        corners = [_pt(ctm, x, y) for x, y in ((0, 0), (1, 0), (1, 1), (0, 1))]
        xs, ys = [p[0] for p in corners], [p[1] for p in corners]
        box = (min(xs), min(ys), max(xs), max(ys))
        if not self._overlap(box, share=1e-6):
            return obj
        if self._inside(corners):
            return None
        det = ctm[0] * ctm[3] - ctm[1] * ctm[2]
        if abs(det) < 1e-12:
            return None
        if bool(obj.get("/ImageMask", False)) or isinstance(obj.get("/Mask"), pikepdf.Array):
            raise _Unsafe("a picture drawn as a stencil or with colour-key transparency lies partly under a redaction")
        try:
            img = pikepdf.PdfImage(obj).as_pil_image()
            img.load()
        except Exception:
            raise _Unsafe("a picture under a redaction is stored in a form that cannot be rewritten here")
        width, height = img.size

        def to_pixels(ux, uy, w, h):
            x = (ctm[3] * (ux - ctm[4]) - ctm[2] * (uy - ctm[5])) / det
            y = (-ctm[1] * (ux - ctm[4]) + ctm[0] * (uy - ctm[5])) / det
            return x * w, (1 - y) * h

        def paint(target, colour):
            draw = ImageDraw.Draw(target)
            w, h = target.size
            for r in self.rects:
                poly = [to_pixels(x, y, w, h) for x, y in ((r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3]))]
                px, py = [p[0] for p in poly], [p[1] for p in poly]
                if max(px) < 0 or max(py) < 0 or min(px) > w or min(py) > h:
                    continue
                # One pixel of margin so that no partly covered pixel survives.
                cx, cy = sum(px) / 4, sum(py) / 4
                grown = [(x + (1 if x >= cx else -1), y + (1 if y >= cy else -1)) for x, y in poly]
                draw.polygon(grown, fill=colour)

        if img.mode in ("1", "L"):
            img = img.convert("L")
            black, space = 0, pikepdf.Name.DeviceGray
        elif img.mode == "CMYK":
            black, space = (0, 0, 0, 255), pikepdf.Name.DeviceCMYK
        else:
            img = img.convert("RGB")
            black, space = (0, 0, 0), pikepdf.Name.DeviceRGB
        paint(img, black)
        filters = obj.get("/Filter")
        names = [str(f) for f in filters] if isinstance(filters, pikepdf.Array) else ([str(filters)] if filters is not None else [])
        entries = {"/Type": pikepdf.Name.XObject, "/Subtype": pikepdf.Name.Image, "/Width": width, "/Height": height,
                   "/BitsPerComponent": 8, "/ColorSpace": space}
        if names and names[-1] in ("/DCTDecode", "/JPXDecode") and img.mode != "CMYK":
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=92, subsampling=0)
            new = pikepdf.Stream(self.pdf, buf.getvalue())
            new["/Filter"] = pikepdf.Name.DCTDecode
        else:
            new = pikepdf.Stream(self.pdf, img.tobytes())
        for key, value in entries.items():
            new[key] = value
        mask = obj.get("/SMask")
        if mask is not None:
            try:
                alpha = pikepdf.PdfImage(mask).as_pil_image().convert("L")
            except Exception:
                raise _Unsafe("the transparency of a picture under a redaction cannot be rewritten here")
            paint(alpha, 255)
            soft = pikepdf.Stream(self.pdf, alpha.tobytes())
            for key, value in {"/Type": pikepdf.Name.XObject, "/Subtype": pikepdf.Name.Image, "/Width": alpha.size[0],
                               "/Height": alpha.size[1], "/BitsPerComponent": 8, "/ColorSpace": pikepdf.Name.DeviceGray}.items():
                soft[key] = value
            new["/SMask"] = self.pdf.make_indirect(soft)
        return self.pdf.make_indirect(new)

    # -- the walk --
    def walk(self, holder, resources, ctm, gs=None, depth=0, kill=False):
        """Returns (instructions, changed, new XObject entries) for one content stream."""
        import pikepdf

        if depth > 12:
            raise _Unsafe("the page nests drawings too deeply")
        try:
            instructions = pikepdf.parse_content_stream(holder)
        except Exception:
            raise _Unsafe("the page content could not be parsed")
        Op, Ins = pikepdf.Operator, pikepdf.ContentStreamInstruction
        gs = gs.copy() if gs is not None else _Gs()
        gs.ctm = ctm
        stack, out, changed = [], [], False
        xobjects = resources.get("/XObject") if resources is not None else None
        properties = resources.get("/Properties") if resources is not None else None
        replaced: dict = {}
        marks = []      # open marked-content sequences: [index in out, touched, hides content]
        hide = 0        # > 0 inside a hidden layer
        path, path_ok, clip = [], True, False
        self.tm = self.tlm = _ID
        editing = self.collect is None

        def touch():
            for mk in marks:
                mk[1] = True

        for ins in instructions:
            if isinstance(ins, pikepdf.ContentStreamInlineImage):
                corners = [_pt(gs.ctm, x, y) for x, y in ((0, 0), (1, 0), (1, 1), (0, 1))]
                xs, ys = [p[0] for p in corners], [p[1] for p in corners]
                if editing and (hide or kill or self._overlap((min(xs), min(ys), max(xs), max(ys)), share=1e-6)):
                    self.stats["hidden" if hide or kill else "images_removed"] += 1
                    changed = True
                    touch()
                    continue
                out.append(ins)
                continue
            op, operands = str(ins.operator), ins.operands
            dead = bool(hide or kill)
            if op in _PATH_OPS:
                if op == "re":
                    if len(operands) != 4:
                        raise _Unsafe("a rectangle in the page content is malformed")
                    x, y, w, h = (_num(v) for v in operands)
                    path.append([[ins], [(x, y), (x + w, y), (x + w, y + h), (x, y + h)], True])
                elif op == "m":
                    path.append([[ins], [(_num(operands[0]), _num(operands[1]))], False])
                else:
                    if not path or path[-1][2]:
                        path_ok = False
                        path.append([[ins], [], False])
                    else:
                        path[-1][0].append(ins)
                    vals = [_num(v) for v in operands]
                    path[-1][1].extend((vals[i], vals[i + 1]) for i in range(0, len(vals) - 1, 2))
                continue
            if op in ("W", "W*"):
                clip = True
                path.append([[ins], [], True])
                continue
            if op in _PAINT_OPS:
                kept = path
                if editing and path and op != "n" and not clip:
                    if dead:
                        kept = []
                    elif path_ok:
                        kept = [sp for sp in path if not (sp[1] and self._inside([_pt(gs.ctm, x, y) for x, y in sp[1]]))]
                    if len(kept) != len(path):
                        self.stats["hidden" if dead else "paths"] += len(path) - len(kept)
                        changed = True
                        touch()
                for sp in kept:
                    out.extend(sp[0])
                if kept or not path:
                    out.append(ins)
                path, path_ok, clip = [], True, False
                continue
            if op == "q":
                stack.append(gs.copy())
            elif op == "Q":
                if stack:
                    gs = stack.pop()
            elif op == "cm":
                if len(operands) != 6:
                    raise _Unsafe("a transformation in the page content is malformed")
                gs.ctm = _mul(gs.ctm, [_num(v) for v in operands])
            elif op == "BT":
                self.tm = self.tlm = _ID
            elif op == "Tf":
                gs.font, gs.size = self._font(resources, operands[0]), _num(operands[1])
            elif op == "Tc":
                gs.tc = _num(operands[0])
            elif op == "Tw":
                gs.tw = _num(operands[0])
            elif op == "Tz":
                gs.th = _num(operands[0]) / 100.0
            elif op == "TL":
                gs.tl = _num(operands[0])
            elif op == "Ts":
                gs.rise = _num(operands[0])
            elif op in ("Td", "TD"):
                tx, ty = _num(operands[0]), _num(operands[1])
                if op == "TD":
                    gs.tl = -ty
                self.tlm = _mul(self.tlm, (1, 0, 0, 1, tx, ty))
                self.tm = self.tlm
            elif op == "Tm":
                self.tlm = self.tm = tuple(_num(v) for v in operands)
            elif op == "T*":
                self.tlm = _mul(self.tlm, (1, 0, 0, 1, 0, -gs.tl))
                self.tm = self.tlm
            elif op == "gs":
                states = resources.get("/ExtGState") if resources is not None else None
                state = states.get(operands[0]) if states is not None else None
                if state is not None and "/Font" in state:
                    font_ref = state["/Font"]
                    gs.font, gs.size = self._load_font(font_ref[0]), _num(font_ref[1])
            elif op in _SHOW_OPS:
                pre = []
                if op == '"':
                    gs.tw, gs.tc = _num(operands[0]), _num(operands[1])
                    pre = [Ins([operands[0]], Op("Tw")), Ins([operands[1]], Op("Tc"))]
                if op in ("'", '"'):
                    self.tlm = _mul(self.tlm, (1, 0, 0, 1, 0, -gs.tl))
                    self.tm = self.tlm
                    pre.append(Ins([], Op("T*")))
                arg = operands[-1]
                if op == "TJ":
                    items = [bytes(v) if isinstance(v, pikepdf.String) else v for v in arg]
                else:
                    items = [bytes(arg)]
                new_items, removed = self._show(items, gs, dead)
                if removed and editing:
                    self.stats["hidden" if dead else "glyphs"] += removed
                    changed = True
                    touch()
                    out.extend(pre)
                    arr = pikepdf.Array([pikepdf.String(v) if isinstance(v, (bytes, bytearray)) else v for v in new_items])
                    out.append(Ins([arr], Op("TJ")))
                    continue
            elif op in ("BDC", "BMC"):
                props = operands[1] if op == "BDC" and len(operands) > 1 else None
                if isinstance(props, pikepdf.Name):
                    props = properties.get(props) if properties is not None else None
                hides = op == "BDC" and str(operands[0]) == "/OC" and self._is_hidden(props)
                marks.append([len(out), False, hides, props])
                if hides:
                    hide += 1
            elif op == "EMC":
                if marks:
                    at, touched, hides, props = marks.pop()
                    if hides:
                        hide -= 1
                    if touched and props is not None and editing:
                        try:
                            if "/MCID" in props:
                                self.mcids.add(int(props["/MCID"]))
                            if any(k in props for k in ("/ActualText", "/Alt", "/E")):
                                # Replacement text would still spell out what was removed.
                                tag = out[at].operands[0]
                                keep = pikepdf.Dictionary({k: v for k, v in props.items() if k not in ("/ActualText", "/Alt", "/E")})
                                out[at] = Ins([tag, keep], Op("BDC"))
                        except Exception:
                            raise _Unsafe("tagged content under a redaction could not be cleaned")
            elif op == "sh":
                if editing and dead:
                    changed = True
                    continue
            elif op == "Do":
                name = operands[0]
                obj = xobjects.get(name) if xobjects is not None else None
                if obj is None:
                    out.append(ins)
                    continue
                subtype = str(obj.get("/Subtype", ""))
                if editing and (dead or self._is_hidden(obj.get("/OC"))):
                    self.stats["hidden"] += 1
                    changed = True
                    touch()
                    continue
                if subtype == "/Image":
                    if editing:
                        new = self._redact_image(obj, gs.ctm)
                        if new is None:
                            self.stats["images_removed"] += 1
                            changed = True
                            touch()
                            continue
                        if new is not obj:
                            self.stats["images_cropped"] += 1
                            changed = True
                            touch()
                            self.serial += 1
                            fresh = pikepdf.Name(f"/DvR{self.serial}")
                            replaced[str(fresh)] = new
                            out.append(Ins([fresh], Op("Do")))
                            continue
                elif subtype == "/Form":
                    matrix = obj.get("/Matrix")
                    inner = _mul(gs.ctm, [_num(v) for v in matrix]) if matrix is not None and len(matrix) == 6 else gs.ctm
                    res = obj.get("/Resources")
                    saved = (self.tm, self.tlm)
                    sub, sub_changed, sub_replaced = self.walk(obj, res if res is not None else resources, inner, gs, depth + 1)
                    self.tm, self.tlm = saved
                    if sub_changed and editing:
                        copy = pikepdf.Stream(self.pdf, pikepdf.unparse_content_stream(sub))
                        for key, value in obj.items():
                            if key not in ("/Length", "/Filter", "/DecodeParms"):
                                copy[key] = value
                        copy["/Resources"] = _resources_after(res if res is not None else resources, sub, sub_replaced)
                        changed = True
                        touch()
                        self.serial += 1
                        fresh = pikepdf.Name(f"/DvR{self.serial}")
                        replaced[str(fresh)] = self.pdf.make_indirect(copy)
                        out.append(Ins([fresh], Op("Do")))
                        continue
                elif subtype == "/PS":
                    raise _Unsafe("the page embeds PostScript")
            out.append(ins)
        for sp in path:
            out.extend(sp[0])
        return out, changed, replaced


def _resources_after(resources, instructions, replaced):
    """A private copy of `resources` for edited content: new pictures and forms are added, and the ones
    the content no longer draws are left out so that the originals do not stay in the file."""
    import pikepdf

    own = _shallow(resources)
    old = own.get("/XObject")
    used = {str(i.operands[0]) for i in instructions
            if not isinstance(i, pikepdf.ContentStreamInlineImage) and str(i.operator) == "Do" and i.operands}
    xo = pikepdf.Dictionary()
    if old is not None:
        for name, value in old.items():
            if name in used:
                if str(value.get("/Subtype", "")) == "/Form" and "/Resources" not in value:
                    raise _Unsafe("a drawing on this page borrows the page's resources, so they cannot be cleaned")
                xo[name] = value
    for name, value in replaced.items():
        xo[name] = value
    own["/XObject"] = xo
    return own


def _box_hits(box, rects) -> bool:
    return any(min(box[2], r[2]) > max(box[0], r[0]) and min(box[3], r[3]) > max(box[1], r[1]) for r in rects)


def _drop_annotations(pdf, page, rects, hidden_check=None) -> int:
    """Delete annotations, links and form widgets under the rectangles. Returns how many were removed."""
    import pikepdf

    annots = page.get("/Annots")
    if annots is None:
        return 0
    keep, removed = [], 0
    for annot in annots:
        try:
            r = [float(v) for v in annot.get("/Rect", [])]
            box = (min(r[0], r[2]), min(r[1], r[3]), max(r[0], r[2]), max(r[1], r[3])) if len(r) == 4 else None
            under = box is not None and _box_hits(box, rects)
            if not under and hidden_check is not None and hidden_check(annot.get("/OC")):
                under = True
        except Exception:
            under = False
        if not under:
            keep.append(annot)
            continue
        removed += 1
        try:
            # A form widget also takes its field, and so the value typed into it, out of the form.
            if str(annot.get("/Subtype", "")) == "/Widget":
                parent = annot.get("/Parent")
                holder = parent if parent is not None else pdf.Root.get("/AcroForm")
                key = "/Kids" if parent is not None else "/Fields"
                if holder is not None and key in holder:
                    rest = [k for k in holder[key] if not (k.is_indirect and annot.is_indirect and k.objgen == annot.objgen)]
                    holder[key] = pikepdf.Array(rest)
                    if parent is not None and not rest:
                        for k in ("/V", "/DV", "/RV"):
                            if k in parent:
                                del parent[k]
            popup = annot.get("/Popup")
            if popup is not None and popup.is_indirect:
                keep = [k for k in keep if not (k.is_indirect and k.objgen == popup.objgen)]
        except Exception:
            pass
    if removed:
        page["/Annots"] = pikepdf.Array(keep)
    return removed


def _clean_structure(pdf, page, mcids) -> None:
    """Remove replacement text from structure elements whose content was redacted."""
    root = pdf.Root.get("/StructTreeRoot")
    if root is None or not mcids:
        return
    import pikepdf

    budget = [200000]

    def visit(node, depth, on_page) -> bool:
        budget[0] -= 1
        if depth > 60 or budget[0] < 0:
            return False
        if isinstance(node, int):
            return on_page and node in mcids
        if isinstance(node, pikepdf.Array):
            hit = False
            for kid in node:
                hit = visit(kid, depth + 1, on_page) or hit
            return hit
        if not isinstance(node, pikepdf.Dictionary):
            return False
        pg = node.get("/Pg")
        if pg is not None:
            on_page = pg.is_indirect and pg.objgen == page.objgen
        if str(node.get("/Type", "")) == "/MCR":
            return on_page and int(node.get("/MCID", -1)) in mcids
        kids = node.get("/K")
        hit = visit(kids, depth + 1, on_page) if kids is not None else False
        if hit:
            for key in ("/ActualText", "/Alt", "/E"):
                if key in node:
                    del node[key]
        return hit

    try:
        visit(root.get("/K"), 0, False)
    except Exception:
        pass


def _hidden_layers(pdf) -> set:
    """Object ids of the layers that are switched off in the default view."""
    props = pdf.Root.get("/OCProperties")
    if props is None:
        return set()
    hidden = set()
    try:
        config = props.get("/D")
        groups = [g for g in props.get("/OCGs", []) if g.is_indirect]
        if config is not None:
            if str(config.get("/BaseState", "/ON")) == "/OFF":
                hidden = {g.objgen for g in groups}
                for g in config.get("/ON", []):
                    hidden.discard(g.objgen)
            for g in config.get("/OFF", []):
                if g.is_indirect:
                    hidden.add(g.objgen)
    except Exception:
        return set()
    return hidden


def _strip_metadata_qpdf(pdf) -> int:
    removed = 0
    if "/Info" in pdf.trailer:
        del pdf.trailer["/Info"]
        removed += 1
    for holder in [pdf.Root] + [p.obj for p in pdf.pages]:
        for key in ("/Metadata", "/PieceInfo", "/Thumb", "/LastModified"):
            if key in holder:
                del holder[key]
                removed += 1
    return removed


def _redact_page(pdf, page, viewer_rects, hidden) -> dict:
    """Redact one page in place. Raises _Unsafe, leaving the page as it was, when it cannot be done properly."""
    import pikepdf

    obj = page.obj
    geom = _page_geometry(obj)
    rects = [_viewer_to_user(geom, r) for r in viewer_rects]
    before = {k: obj.get(k) for k in ("/Contents", "/Resources", "/Annots")}
    try:
        resources = _inherited(obj, "/Resources")
        worker = _Redactor(pdf, rects, hidden)
        if obj.get("/Contents") is not None:
            out, changed, replaced = worker.walk(page, resources, _ID)
        else:
            out, changed, replaced = [], False, {}
        own = _resources_after(resources, out, replaced) if changed else _shallow(resources)
        body = pikepdf.unparse_content_stream(out) if out else b""
        boxes = b"".join(b"%.3f %.3f %.3f %.3f re\n" % (r[0], r[1], r[2] - r[0], r[3] - r[1]) for r in rects)
        cover = b"\nq 0 g\n" + boxes + b"f\nQ\n" if rects else b""
        # The page's own content is wrapped so that whatever state it leaves behind cannot move the boxes.
        obj["/Contents"] = pdf.make_indirect(pikepdf.Stream(pdf, b"q\n" + body + b"\nQ" + cover))
        obj["/Resources"] = own
        annots = _drop_annotations(pdf, obj, rects, worker._is_hidden if hidden else None) if rects or hidden else 0
        # Check the result the way a text extractor would see it.
        if rects:
            found: list = []
            check = _Redactor(pdf, rects, collect=found)
            check.walk(page, own, _ID)
            if any(check._overlap(g.core) for g in found):
                raise _Unsafe("text was still found under a redaction after editing")
        _clean_structure(pdf, obj, worker.mcids)
        return {**worker.stats, "annotations": annots}
    except _Unsafe:
        for k, v in before.items():
            if v is None:
                if k in obj:
                    del obj[k]
            else:
                obj[k] = v
        raise
    except Exception as e:
        for k, v in before.items():
            if v is None:
                if k in obj:
                    del obj[k]
            else:
                obj[k] = v
        raise _Unsafe(f"the page content could not be rewritten ({type(e).__name__})")


def _open_qpdf(data: bytes, password: str = ""):
    import pikepdf

    try:
        return pikepdf.open(io.BytesIO(data), password=password or "")
    except pikepdf.PasswordError:
        raise HTTPException(status_code=400, detail="That password is not correct." if password else "This PDF is password protected. Unlock it first.")
    except Exception:
        raise HTTPException(status_code=400, detail="This file could not be read as a PDF.")


def _parse_rects(raw: str, pages: int) -> dict:
    try:
        items = json.loads(raw or "[]")
        by_page: dict = {}
        for it in items:
            n = int(it["page"])
            r = (float(it["x"]), float(it["y"]), float(it["w"]), float(it["h"]))
            if not all(math.isfinite(v) for v in r):
                raise ValueError
            if r[2] < 0:
                r = (r[0] + r[2], r[1], -r[2], r[3])
            if r[3] < 0:
                r = (r[0], r[1] + r[3], r[2], -r[3])
            if n < 1 or n > pages:
                raise HTTPException(status_code=400, detail=f"Page numbers must be between 1 and {pages}.")
            if r[2] > 0 and r[3] > 0:
                by_page.setdefault(n, []).append(r)
        return by_page
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail='Rectangles must be a JSON list such as [{"page": 1, "x": 72, "y": 90, "w": 120, "h": 14}].')


def _redact(data: bytes, password: str, raw_rects: str, strip_metadata: bool, remove_hidden: bool) -> tuple:
    import pikepdf

    with _open_qpdf(data, password) as pdf:
        by_page = _parse_rects(raw_rects, len(pdf.pages))
        hidden = _hidden_layers(pdf) if remove_hidden else set()
        report = {"pages": [], "raster_pages": [], "metadata_removed": 0, "layers_removed": 0, "signatures_invalidated": False}
        targets = sorted(set(by_page) | (set(range(1, len(pdf.pages) + 1)) if hidden else set()))
        for n in targets:
            page = pdf.pages[n - 1]
            rects = by_page.get(n, [])
            try:
                stats = _redact_page(pdf, page, rects, hidden)
                if rects or stats["hidden"]:
                    report["pages"].append({"page": n, "method": "content", "areas": len(rects), **stats})
            except _Unsafe as e:
                if rects or hidden:
                    report["pages"].append({"page": n, "method": "raster", "areas": len(rects), "reason": str(e)})
                    report["raster_pages"].append(n)
        if hidden:
            report["layers_removed"] = len(hidden)
            if not report["raster_pages"]:
                del pdf.Root["/OCProperties"]  # what is left is always shown
        if strip_metadata:
            report["metadata_removed"] = _strip_metadata_qpdf(pdf)
        form = pdf.Root.get("/AcroForm")
        if form is not None and "/SigFlags" in form:
            report["signatures_invalidated"] = True
        buf = io.BytesIO()
        pdf.save(buf, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate, encryption=False)
        return buf.getvalue(), report


@router.post("/redact")
async def redact(
    file: UploadFile = File(...),
    rects: str = Form("[]"),
    strip_metadata: bool = Form(False),
    remove_hidden_layers: bool = Form(False),
    password: str = Form(""),
):
    """Remove what lies under the given rectangles from the file itself, and draw black boxes there.

    `rects` is a JSON list of {page, x, y, w, h}: one-based page number and a rectangle in points from
    the top left corner of the page as displayed. Inside each rectangle the text-showing operators lose
    their glyphs, pictures are cropped or removed, vector shapes that lie wholly inside are deleted, and
    annotations, links and form fields are deleted. The rest of the page stays real, selectable text.

    A page whose content cannot be edited safely is returned unchanged and listed in `raster_pages` of
    the JSON report in the X-Redaction-Report header; the caller must replace it with a picture.
    """
    data = await _read(file)
    out, report = await asyncio.to_thread(_redact, data, password, rects, strip_metadata, remove_hidden_layers)
    headers = {"X-Redaction-Report": json.dumps(report, separators=(",", ":"), ensure_ascii=True),
               "Access-Control-Expose-Headers": "X-Redaction-Report"}
    return Response(content=out, media_type="application/pdf", headers=headers)


# --- Search for text to redact ------------------------------------------------------------------

_PATTERNS = {
    "email": r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}",
    "phone": r"(?<![\w.])(?:\+\d{1,3}[ .\-]?)?(?:\(\d{2,5}\)[ .\-]?)?\d{2,5}(?:[ .\-]?\d{2,5}){1,4}(?![\w])",
    "card": r"(?<![\d\-])(?:\d[ \-]?){12,18}\d(?![\d\-])",
    "ssn": r"(?<![\d\-])\d{3}-\d{2}-\d{4}(?![\d\-])",
    "iban": r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b",
    "date": r"(?<![\d/.\-])(?:\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{4}-\d{2}-\d{2})(?![\d/.\-])",
    "number": r"(?<![\w])\d[\d ,.\-/]{4,}\d(?![\w])",
}


def _luhn(digits: str) -> bool:
    total, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d = d * 2 - 9 if d > 4 else d * 2
        total += d
        alt = not alt
    return total % 10 == 0


def _accept(kind: str, text: str) -> bool:
    digits = re.sub(r"\D", "", text)
    if kind == "card":
        return 13 <= len(digits) <= 19 and _luhn(digits)
    if kind == "phone":
        return 7 <= len(digits) <= 15
    return True


def _page_text(glyphs) -> tuple:
    """The page's text in content order with a glyph index for every character (None for added spacing)."""
    chars, owners = [], []
    prev = None
    for i, g in enumerate(glyphs):
        if prev is not None:
            norm = math.hypot(prev.ux, prev.uy) or 1.0
            ux, uy = prev.ux / norm, prev.uy / norm
            dx, dy = g.ox - prev.ex, g.oy - prev.ey
            along, across = dx * ux + dy * uy, -dx * uy + dy * ux
            em = max(prev.em, g.em, 0.01)
            if abs(across) > 0.5 * em or along < -1.5 * em:
                chars.append("\n")
                owners.append(None)
            elif along > 0.18 * em and chars and chars[-1] not in (" ", "\n") and not g.text.startswith(" "):
                chars.append(" ")
                owners.append(None)
        for ch in g.text:
            chars.append(ch)
            owners.append(i)
        prev = g
    return "".join(chars), owners


def _compile_queries(raw: str) -> list:
    try:
        items = json.loads(raw or "[]")
        if not isinstance(items, list) or not items:
            raise ValueError
    except Exception:
        raise HTTPException(status_code=400, detail='Queries must be a JSON list such as [{"kind": "text", "value": "Jane Doe"}, {"kind": "email"}].')
    out = []
    for q in items[:50]:
        kind = str(q.get("kind", "text"))
        value = str(q.get("value", ""))
        flags = 0 if q.get("case") else re.IGNORECASE
        if kind in _PATTERNS:
            out.append((kind, re.compile(_PATTERNS[kind], re.IGNORECASE if kind == "email" else 0)))
        elif kind == "regex":
            if not value or len(value) > 500:
                raise HTTPException(status_code=400, detail="Enter a pattern of at most 500 characters.")
            try:
                out.append((kind, re.compile(value, flags)))
            except re.error as e:
                raise HTTPException(status_code=400, detail=f"That pattern is not valid: {e}")
        elif kind == "text":
            words = value.split()
            if not words:
                continue
            body = r"\s+".join(re.escape(w) for w in words)
            if q.get("whole_word"):
                body = r"(?<!\w)" + body + r"(?!\w)"
            out.append((kind, re.compile(body, flags)))
        else:
            raise HTTPException(status_code=400, detail=f"Unknown kind of search: {kind}.")
    if not out:
        raise HTTPException(status_code=400, detail="Enter a word, phrase or pattern to look for.")
    return out


def _find(data: bytes, password: str, raw_queries: str, limit: int = 5000) -> dict:
    queries = _compile_queries(raw_queries)
    matches, unread = [], []
    with _open_qpdf(data, password) as pdf:
        for n, page in enumerate(pdf.pages, start=1):
            glyphs: list = []
            try:
                geom = _page_geometry(page.obj)
                if page.obj.get("/Contents") is None:
                    continue
                _Redactor(pdf, [], collect=glyphs).walk(page, _inherited(page.obj, "/Resources"), _ID)
            except _Unsafe as e:
                unread.append({"page": n, "reason": str(e)})
                continue
            except Exception:
                unread.append({"page": n, "reason": "the page content could not be read"})
                continue
            text, owners = _page_text(glyphs)
            for kind, rx in queries:
                for m in rx.finditer(text):
                    if m.end() == m.start() or not _accept(kind, m.group(0)):
                        continue
                    lines, current = [], []
                    for k in range(m.start(), m.end()):
                        if text[k] == "\n" and owners[k] is None:
                            if current:
                                lines.append(current)
                            current = []
                        elif owners[k] is not None and (not current or current[-1] != owners[k]):
                            current.append(owners[k])
                    if current:
                        lines.append(current)
                    boxes = []
                    for line in lines:
                        bs = [glyphs[i].box for i in line]
                        boxes.append(_user_to_viewer(geom, (min(b[0] for b in bs), min(b[1] for b in bs), max(b[2] for b in bs), max(b[3] for b in bs))))
                    if boxes:
                        matches.append({"page": n, "kind": kind, "text": " ".join(m.group(0).split()), "rects": boxes})
                    if len(matches) >= limit:
                        return {"matches": matches, "unread_pages": unread, "truncated": True}
    return {"matches": matches, "unread_pages": unread, "truncated": False}


@router.post("/find-text")
async def find_text(file: UploadFile = File(...), queries: str = Form(...), password: str = Form("")):
    """Find words, phrases and patterns and return a rectangle for each occurrence, for review before redacting.

    `queries` is a JSON list of {kind, value, case, whole_word}. Kinds: text, regex, and the built-in patterns
    email, phone, card (checked with the Luhn sum), ssn, iban, date and number. Rectangles use the same
    coordinates as /pdf/redact. Pages whose text cannot be followed are listed in `unread_pages`.
    """
    data = await _read(file)
    return await asyncio.to_thread(_find, data, password, queries)


# --- Certificate signatures (pyHanko) -----------------------------------------------------------
# The certificate file and its password are used in memory for the one request and are never
# written to disk, kept or logged.

_CERT_MAX_BYTES = 2 * 1024 * 1024


def _cert_summary(cert) -> dict:
    """Who a certificate names, for display. `cert` is an asn1crypto certificate."""
    def name(n):
        try:
            native = n.native
            return str(native.get("common_name") or native.get("organization_name") or n.human_friendly)
        except Exception:
            return ""
    try:
        self_signed = cert.self_signed in ("yes", "maybe")
    except Exception:
        self_signed = False
    out = {"subject": name(cert.subject), "issuer": name(cert.issuer), "self_signed": self_signed,
           "serial": format(cert.serial_number, "x")}
    try:
        out["subject_full"] = cert.subject.human_friendly
        out["issuer_full"] = cert.issuer.human_friendly
        out["valid_from"] = cert.not_valid_before.isoformat()
        out["valid_to"] = cert.not_valid_after.isoformat()
    except Exception:
        pass
    return out


def _timestamper(url: str, restrict: bool):
    """An RFC 3161 client. Restricted callers (outbound.py) reach only public addresses: the
    connection goes through a checked lookup and redirects are not followed."""
    from pyhanko.sign import timestamps
    if not restrict:
        return timestamps.HTTPTimeStamper(url, timeout=20)

    class CheckedTimeStamper(timestamps.HTTPTimeStamper):
        async def async_request_tsa_response(self, req):
            import aiohttp
            from asn1crypto import tsp
            from . import outbound
            try:
                async with aiohttp.ClientSession(connector=outbound.safe_connector()) as session:
                    async with session.post(self.url, headers=await self.async_request_headers(), data=req.dump(),
                                            allow_redirects=False, raise_for_status=True,
                                            timeout=aiohttp.ClientTimeout(total=self.timeout)) as resp:
                        body = await resp.read()
                        if resp.headers.get("Content-Type") != "application/timestamp-reply":
                            raise timestamps.TimestampRequestError("The timestamp server did not send a timestamp reply.")
            except (aiohttp.ClientError, OSError) as e:
                raise timestamps.TimestampRequestError("Error while contacting timestamp service") from e
            return tsp.TimeStampResp.load(body)

    return CheckedTimeStamper(url, timeout=20)


def _sign(data: bytes, p12: bytes, cert_password: str, pdf_password: str, meta: dict, box, image: Optional[bytes]) -> tuple:
    import datetime
    from pyhanko import stamp
    from pyhanko.pdf_utils import images as hk_images
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.sign import fields, signers, timestamps

    try:
        signer = signers.SimpleSigner.load_pkcs12_data(p12, other_certs=[], passphrase=cert_password.encode("utf-8") if cert_password else None)
    except Exception:
        raise HTTPException(status_code=400, detail="The certificate could not be opened. Check that it is a .p12 or .pfx file and that its password is right.")
    if signer is None or signer.signing_cert is None:
        raise HTTPException(status_code=400, detail="This file holds no certificate with a private key.")
    try:
        writer = IncrementalPdfFileWriter(io.BytesIO(data), strict=False)
    except Exception:
        raise HTTPException(status_code=400, detail="This file could not be read as a PDF.")
    if writer.prev.encrypted:
        try:
            writer.encrypt(pdf_password or "")
        except Exception:
            raise HTTPException(status_code=400, detail="This PDF is password protected. Give its password, or unlock it first.")
    pages = int(writer.prev.root["/Pages"]["/Count"])
    try:
        taken = {name for name, _, _ in fields.enumerate_sig_fields(writer)}
    except Exception:
        taken = set()
    n = 1
    while f"Signature{n}" in taken:
        n += 1
    field_name = f"Signature{n}"
    style = None
    if box is not None:
        page_no, rect = box
        if not 1 <= page_no <= pages:
            raise HTTPException(status_code=400, detail=f"The signature page must be between 1 and {pages}.")
        with _open_qpdf(data, pdf_password) as probe:
            geom = _page_geometry(probe.pages[page_no - 1].obj)
        x0, y0, x1, y1 = _viewer_to_user(geom, rect)
        if x1 - x0 < 20 or y1 - y0 < 10:
            raise HTTPException(status_code=400, detail="The signature box is too small. Make it at least 20 by 10 points.")
        fields.append_signature_field(writer, fields.SigFieldSpec(field_name, on_page=page_no - 1, box=(round(x0), round(y0), round(x1), round(y1))))
        lines = ["Digitally signed by %(signer)s", "%(ts)s"]
        for label, key in (("Reason", "reason"), ("Location", "location")):
            if meta.get(key):
                lines.append(f"{label}: " + str(meta[key]).replace("%", "%%"))
        background = None
        if image:
            try:
                from PIL import Image
                pil = Image.open(io.BytesIO(image))
                pil.load()
                background = hk_images.PdfImage(pil)
            except Exception:
                raise HTTPException(status_code=400, detail="The signature picture could not be read. Use a PNG or JPEG.")
        style = stamp.TextStampStyle(stamp_text="\n".join(lines), background=background, background_opacity=1.0 if background else 0.6,
                                     border_width=1, timestamp_format="%Y-%m-%d %H:%M:%S %Z")
    timestamper = _timestamper(meta["timestamp_url"], meta.get("restrict", True)) if meta.get("timestamp_url") else None
    display = meta.get("name") or None
    signature_meta = signers.PdfSignatureMetadata(
        field_name=field_name, md_algorithm="sha256", reason=meta.get("reason") or None, location=meta.get("location") or None,
        contact_info=meta.get("contact") or None, name=display, subfilter=fields.SigSeedSubFilter.PADES)
    out = io.BytesIO()
    try:
        signers.PdfSigner(signature_meta, signer=signer, timestamper=timestamper, stamp_style=style).sign_pdf(
            writer, output=out, appearance_text_params={"signer": display} if display and style is not None else None)
    except HTTPException:
        raise
    except Exception as e:
        kind = type(e).__name__
        if "imestamp" in kind or "Timeout" in kind or "Connection" in kind or "HTTP" in kind or "URL" in kind:
            raise HTTPException(status_code=502, detail="The timestamp server did not answer correctly. Check the address, or sign without a timestamp.")
        raise HTTPException(status_code=400, detail=f"This PDF could not be signed ({kind}).")
    cert = signer.signing_cert
    info = _cert_summary(cert)
    info.update({"field": field_name, "level": "PAdES B-T" if timestamper else "PAdES B-B", "visible": box is not None,
                 "expired": bool(cert.not_valid_after < datetime.datetime.now(datetime.timezone.utc))})
    return out.getvalue(), info


@router.post("/sign")
async def sign_with_certificate(
    request: Request,
    file: UploadFile = File(...),
    certificate: UploadFile = File(...),
    cert_password: str = Form(""),
    name: str = Form(""),
    reason: str = Form(""),
    location: str = Form(""),
    contact: str = Form(""),
    timestamp_url: str = Form(""),
    visible: bool = Form(False),
    page: int = Form(1),
    x: float = Form(0),
    y: float = Form(0),
    w: float = Form(0),
    h: float = Form(0),
    image: Optional[UploadFile] = File(None),
    password: str = Form(""),
):
    """Sign a PDF with a PKCS#12 certificate (.p12 or .pfx): a PAdES signature added as an incremental
    update, so earlier signatures stay valid.

    A visible signature is placed on `page` at x, y, w, h: points from the top left corner of the page as
    displayed. `image` is an optional picture drawn inside it. `timestamp_url` is an RFC 3161 timestamp
    server; with it the signature also proves when it was made. The certificate and its password are
    used in memory for this request only and are not stored or logged.
    """
    data = await _read(file)
    p12 = await read_capped(certificate, _CERT_MAX_BYTES, "Choose a .p12 or .pfx certificate file (at most 2 MB).")
    if not p12:
        raise HTTPException(status_code=400, detail="Choose a .p12 or .pfx certificate file (at most 2 MB).")
    url = timestamp_url.strip()
    if url and not re.fullmatch(r"https?://[^\s]{4,300}", url):
        raise HTTPException(status_code=400, detail="The timestamp server address must start with http:// or https://.")
    for label, value in (("name", name), ("reason", reason), ("location", location), ("contact", contact)):
        if len(value) > 300:
            raise HTTPException(status_code=400, detail=f"The {label} is too long (limit 300 characters).")
    picture = None
    if image is not None and visible:
        picture = await read_capped(image, 10 * 1024 * 1024, "The signature picture is larger than 10 MB.")
    # On the public server and for paired websites the timestamp server must be a public address.
    from . import outbound
    restrict = outbound.restricted(request.scope)
    if url and restrict:
        await outbound.check_url(url)
    meta = {"name": name.strip(), "reason": reason.strip(), "location": location.strip(), "contact": contact.strip(),
            "timestamp_url": url, "restrict": restrict}
    box = (page, (x, y, w, h)) if visible else None
    out, info = await asyncio.to_thread(_sign, data, p12, cert_password, password, meta, box, picture or None)
    headers = {"X-Signature-Info": json.dumps(info, separators=(",", ":"), ensure_ascii=True),
               "Access-Control-Expose-Headers": "X-Signature-Info"}
    return Response(content=out, media_type="application/pdf", headers=headers)


_COVERAGE = {
    "ENTIRE_FILE": "The signature covers the whole file.",
    "ENTIRE_REVISION": "The signature covers the document as it was when signed. Something was added afterwards.",
    "CONTIGUOUS_BLOCK_FROM_START": "The signature covers only the first part of the file.",
    "UNCLEAR": "It is not clear which part of the file the signature covers.",
}
_CHANGES = {
    "NONE": "Not changed after signing.",
    "LTA_UPDATES": "Only validation data or timestamps were added after signing, which is allowed.",
    "FORM_FILLING": "Form fields were filled or further signatures added after signing, which is allowed.",
    "ANNOTATIONS": "Comments or annotations were added after signing.",
    "OTHER": "The document was changed after signing in ways the signature does not allow.",
}


def _load_roots(blobs) -> list:
    from asn1crypto import pem, x509

    roots = []
    for blob in blobs:
        try:
            if pem.detect(blob):
                for _, _, der in pem.unarmor(blob, multiple=True):
                    roots.append(x509.Certificate.load(der))
            else:
                cert = x509.Certificate.load(blob)
                cert.native  # parse now so that a wrong file fails here
                roots.append(cert)
        except Exception:
            raise HTTPException(status_code=400, detail="A trusted certificate could not be read. Use PEM (.pem, .crt) or DER (.cer) files.")
    return roots


def _verify(data: bytes, password: str, root_blobs, use_system: bool) -> dict:
    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko.sign.validation import validate_pdf_signature, validate_pdf_timestamp
    from pyhanko_certvalidator import ValidationContext

    import logging
    for noisy in ("pyhanko", "pyhanko_certvalidator"):
        logging.getLogger(noisy).setLevel(logging.ERROR)  # an untrusted certificate is a result here, not a fault
    roots = _load_roots(root_blobs)
    try:
        reader = PdfFileReader(io.BytesIO(data), strict=False)
        if reader.encrypted:
            reader.decrypt(password or "")
        embedded = list(reader.embedded_signatures)
    except Exception:
        raise HTTPException(status_code=400, detail="This file could not be read as a PDF, or it is password protected.")

    def context():
        if use_system:
            return ValidationContext(extra_trust_roots=roots or None, allow_fetching=False)
        return ValidationContext(trust_roots=roots, allow_fetching=False)

    out = []
    for sig in embedded:
        entry: dict = {"field": sig.field_name}
        try:
            obj = sig.sig_object
            is_timestamp = str(obj.get("/Type", "")) == "/DocTimeStamp"
            entry["kind"] = "document timestamp" if is_timestamp else "signature"
            for key, label in (("/Reason", "reason"), ("/Location", "location"), ("/Name", "name"), ("/ContactInfo", "contact"), ("/SubFilter", "format")):
                if key in obj:
                    entry[label] = str(obj[key]).lstrip("/")
            status = validate_pdf_timestamp(sig, context()) if is_timestamp else validate_pdf_signature(sig, context())
            cert = status.signing_cert
            entry["signer"] = _cert_summary(cert)
            entry["intact"] = bool(status.intact)
            entry["valid"] = bool(status.valid)
            entry["trusted"] = bool(status.trusted)
            entry["digest"] = str(status.md_algorithm)
            coverage = getattr(status.coverage, "name", "UNCLEAR")
            level = getattr(getattr(status, "modification_level", None), "name", None)
            entry["coverage"] = coverage
            entry["changes"] = level
            when = getattr(status, "signer_reported_dt", None) or getattr(status, "timestamp", None)
            ts = getattr(status, "timestamp_validity", None)
            if ts is not None:
                entry["timestamp"] = {"time": ts.timestamp.isoformat(), "intact": bool(ts.intact), "valid": bool(ts.valid), "trusted": bool(ts.trusted),
                                      "authority": _cert_summary(ts.signing_cert)["subject"]}
            if ts is not None:
                when = ts.timestamp
            entry["time"] = when.isoformat() if when is not None else None
            entry["time_source"] = ("a timestamp server" if ts is not None or is_timestamp else "the signer's own computer clock, which is not proof") if when is not None else None
            # Plain statements, strongest problem first.
            if not entry["intact"]:
                entry["integrity"] = "The signed content was altered after signing. The signature is broken."
            elif not entry["valid"]:
                entry["integrity"] = "The signed content is unchanged, but the signature itself does not check out against the certificate."
            elif coverage == "ENTIRE_FILE" or level in (None, "NONE"):
                entry["integrity"] = "Not changed after signing."
            else:
                entry["integrity"] = _CHANGES.get(level, _CHANGES["OTHER"])
            entry["coverage_text"] = _COVERAGE.get(coverage, _COVERAGE["UNCLEAR"])
            entry["changed_after_signing"] = (not entry["intact"]) or level not in (None, "NONE")
            entry["changes_allowed"] = entry["intact"] and level in (None, "NONE", "LTA_UPDATES", "FORM_FILLING") and getattr(status, "docmdp_ok", True) is not False
            if entry["trusted"]:
                entry["trust"] = "The signer's certificate chains to a trusted root" + (" you supplied or one in this computer's trust store." if roots else " in this computer's trust store.")
            elif entry["signer"]["self_signed"]:
                entry["trust"] = ("Trust is not established. The certificate is self-signed: it proves the file has not changed since it was signed, "
                                  "but anyone can make such a certificate, so it does not prove who signed.")
            else:
                entry["trust"] = ("Trust is not established. The certificate does not chain to a trusted root. Add the issuer's root certificate "
                                  "as trusted to check the signer's identity.")
            entry["revocation"] = "Not checked: this check works offline and does not ask the issuer whether the certificate was withdrawn."
            entry["summary"] = ("Valid and trusted" if entry["valid"] and entry["intact"] and entry["trusted"] and entry["changes_allowed"]
                                else "Intact, but the signer is not verified" if entry["valid"] and entry["intact"] and entry["changes_allowed"]
                                else "Changed after signing in a way that is not allowed" if entry["valid"] and entry["intact"]
                                else "Invalid")
        except HTTPException:
            raise
        except Exception as e:
            entry.update({"summary": "Could not be checked", "error": f"This signature could not be checked ({type(e).__name__}).",
                          "intact": False, "valid": False, "trusted": False})
        out.append(entry)
    return {"signatures": out, "count": len(out), "trust_roots_supplied": len(roots), "system_trust_store": use_system,
            "note": "A signature is trusted only when its certificate chains to a trusted root. Without one, a valid signature shows that the file is unchanged, not who signed it."}


@router.post("/verify-signatures")
async def verify_signatures(
    file: UploadFile = File(...),
    trust_roots: List[UploadFile] = File(default=[]),
    use_system_trust: bool = Form(True),
    password: str = Form(""),
):
    """Check every certificate signature in a PDF: who signed, when, whether the document was changed
    afterwards, and whether the signer's certificate chains to a trusted root (the system's, or the PEM or
    DER certificates in `trust_roots`). Works offline; revocation is not checked."""
    data = await _read(file)
    blobs = []
    for up in trust_roots or []:
        blob = await read_capped(up, _CERT_MAX_BYTES, "A trusted certificate file is too large.")
        if blob:
            blobs.append(blob)
    return await asyncio.to_thread(_verify, data, password, blobs, use_system_trust)


def _test_certificate(name: str, password: str, days: int) -> bytes:
    import datetime
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name),
                         x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Self-signed test certificate (not trusted)")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(minutes=5))
            .not_valid_after(now + datetime.timedelta(days=days))
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, content_commitment=True, key_encipherment=False, data_encipherment=False,
                                         key_agreement=False, key_cert_sign=False, crl_sign=False, encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.EMAIL_PROTECTION]), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(key, hashes.SHA256()))
    protection = serialization.BestAvailableEncryption(password.encode("utf-8")) if password else serialization.NoEncryption()
    return pkcs12.serialize_key_and_certificates(name.encode("utf-8")[:60], key, cert, None, protection)


@router.post("/test-certificate")
async def test_certificate(name: str = Form("Test Signer"), password: str = Form(...), days: int = Form(365)):
    """Make a self-signed certificate (.p12) for trying out signing. Other people's software will not trust it.
    Nothing is kept on the backend: the file is built in memory and returned."""
    name = " ".join(name.split())[:64] or "Test Signer"
    if len(password) < 4:
        raise HTTPException(status_code=400, detail="Give the certificate a password of at least 4 characters.")
    if not 1 <= days <= 3650:
        raise HTTPException(status_code=400, detail="The certificate can be valid for 1 to 3650 days.")
    blob = await asyncio.to_thread(_test_certificate, name, password, days)
    return Response(content=blob, media_type="application/x-pkcs12",
                    headers={"Content-Disposition": 'attachment; filename="test-certificate.p12"'})
