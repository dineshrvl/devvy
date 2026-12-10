"""Text recognition (OCR) with Tesseract, for scanned PDFs and images."""
import asyncio
import shutil
import tempfile
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from .media_routes import _scrub
from .uploads import length_guard, read_capped, save_capped

_MAX_BYTES = 40 * 1024 * 1024
_PDF_MAX_BYTES = 300 * 1024 * 1024
_PAGES_MAX_BYTES = 600 * 1024 * 1024
# A PDF and the pictures of its pages, the largest request these routes take.
router = APIRouter(prefix="/ocr", dependencies=[Depends(length_guard(
    _PDF_MAX_BYTES + _PAGES_MAX_BYTES, "This upload is too large for text recognition."))])


def _failure(err: bytes) -> str:
    """Tesseract's last error line, without the paths of our temporary files."""
    lines = [l for l in err.decode("utf-8", "replace").strip().splitlines() if l.strip()]
    return _scrub(lines[-1]) if lines else "unknown error"


async def _run(args, timeout=120):
    proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        raise HTTPException(504, "Text recognition took too long.")
    return proc.returncode, out, err


# --- Languages ------------------------------------------------------------------------------------
# Tesseract reads one "traineddata" file per language. The system install usually has English only.
# More are downloaded on request from the Tesseract project's tessdata_fast repository (Apache-2.0)
# into a `tessdata` folder in the app's data folder, next to links to the system's own files, and
# Tesseract is pointed at that folder.
import os
import re
import secrets
import sys

LANGUAGES = {
    "afr": "Afrikaans", "amh": "Amharic", "ara": "Arabic", "asm": "Assamese", "aze": "Azerbaijani", "aze_cyrl": "Azerbaijani (Cyrillic)",
    "bel": "Belarusian", "ben": "Bengali", "bod": "Tibetan", "bos": "Bosnian", "bre": "Breton", "bul": "Bulgarian", "cat": "Catalan",
    "ceb": "Cebuano", "ces": "Czech", "chi_sim": "Chinese (Simplified)", "chi_sim_vert": "Chinese (Simplified, vertical)",
    "chi_tra": "Chinese (Traditional)", "chi_tra_vert": "Chinese (Traditional, vertical)", "chr": "Cherokee", "cos": "Corsican",
    "cym": "Welsh", "dan": "Danish", "deu": "German", "div": "Dhivehi", "dzo": "Dzongkha", "ell": "Greek", "eng": "English",
    "enm": "English (Middle)", "epo": "Esperanto", "est": "Estonian", "eus": "Basque", "fao": "Faroese", "fas": "Persian",
    "fil": "Filipino", "fin": "Finnish", "fra": "French", "frk": "German (Fraktur)", "frm": "French (Middle)", "fry": "Western Frisian",
    "gla": "Scottish Gaelic", "gle": "Irish", "glg": "Galician", "grc": "Greek (Ancient)", "guj": "Gujarati", "hat": "Haitian Creole",
    "heb": "Hebrew", "hin": "Hindi", "hrv": "Croatian", "hun": "Hungarian", "hye": "Armenian", "iku": "Inuktitut", "ind": "Indonesian",
    "isl": "Icelandic", "ita": "Italian", "ita_old": "Italian (Old)", "jav": "Javanese", "jpn": "Japanese", "jpn_vert": "Japanese (vertical)",
    "kan": "Kannada", "kat": "Georgian", "kat_old": "Georgian (Old)", "kaz": "Kazakh", "khm": "Khmer", "kir": "Kyrgyz",
    "kmr": "Kurdish (Kurmanji)", "kor": "Korean", "kor_vert": "Korean (vertical)", "lao": "Lao", "lat": "Latin", "lav": "Latvian",
    "lit": "Lithuanian", "ltz": "Luxembourgish", "mal": "Malayalam", "mar": "Marathi", "mkd": "Macedonian", "mlt": "Maltese",
    "mon": "Mongolian", "mri": "Maori", "msa": "Malay", "mya": "Burmese", "nep": "Nepali", "nld": "Dutch", "nor": "Norwegian",
    "oci": "Occitan", "ori": "Odia", "osd": "Orientation and script detection", "pan": "Punjabi", "pol": "Polish", "por": "Portuguese",
    "pus": "Pashto", "que": "Quechua", "ron": "Romanian", "rus": "Russian", "san": "Sanskrit", "sin": "Sinhala", "slk": "Slovak",
    "slv": "Slovenian", "snd": "Sindhi", "spa": "Spanish", "spa_old": "Spanish (Old)", "sqi": "Albanian", "srp": "Serbian",
    "srp_latn": "Serbian (Latin)", "sun": "Sundanese", "swa": "Swahili", "swe": "Swedish", "syr": "Syriac", "tam": "Tamil",
    "tat": "Tatar", "tel": "Telugu", "tgk": "Tajik", "tha": "Thai", "tir": "Tigrinya", "ton": "Tongan", "tur": "Turkish",
    "uig": "Uyghur", "ukr": "Ukrainian", "urd": "Urdu", "uzb": "Uzbek", "uzb_cyrl": "Uzbek (Cyrillic)", "vie": "Vietnamese",
    "yid": "Yiddish", "yor": "Yoruba",
}
_TESSDATA_URL = "https://github.com/tesseract-ocr/tessdata_fast/raw/main/{code}.traineddata"
_PACK_MIN_BYTES = 10 * 1024
_PACK_MAX_BYTES = 60 * 1024 * 1024
_CODE = re.compile(r"[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*")
_system_dir_cache: dict = {}
_download_locks: dict = {}


def _data_dir() -> Path:
    """The app's data folder. Same place the licensing module uses; DEVVY_DATA_DIR overrides it."""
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


def _find_tesseract() -> Optional[str]:
    exe = shutil.which("tesseract")
    if not exe:
        for path in ("/opt/homebrew/bin/tesseract", "/usr/local/bin/tesseract", "/usr/bin/tesseract"):
            if os.path.exists(path):
                return path
    return exe


def _system_tessdata(exe: str) -> Optional[Path]:
    """Where the installed Tesseract keeps its own language files."""
    if exe in _system_dir_cache:
        return _system_dir_cache[exe]
    found = None
    prefix = os.environ.get("TESSDATA_PREFIX")
    candidates = [Path(prefix), Path(prefix) / "tessdata"] if prefix else []
    try:
        import subprocess
        out = subprocess.run([exe, "--list-langs"], capture_output=True, text=True, timeout=15).stdout
        m = re.search(r'"([^"]+)"', out.splitlines()[0]) if out else None
        if m:
            candidates.insert(0, Path(m.group(1)))
    except Exception:
        pass
    root = Path(exe).resolve().parent.parent
    candidates += [root / "share" / "tessdata", Path("/opt/homebrew/share/tessdata"), Path("/usr/local/share/tessdata"),
                   Path("/usr/share/tesseract-ocr/5/tessdata"), Path("/usr/share/tesseract-ocr/4.00/tessdata"), Path("/usr/share/tessdata")]
    for c in candidates:
        try:
            if c.is_dir() and any(c.glob("*.traineddata")):
                found = c
                break
        except OSError:
            continue
    _system_dir_cache[exe] = found
    return found


def _tessdata(exe: Optional[str]) -> Path:
    """The app's language folder, with the system's language files and helper files linked into it."""
    folder = _data_dir() / "tessdata"
    folder.mkdir(parents=True, exist_ok=True)
    system = _system_tessdata(exe) if exe else None
    if system is not None and system.resolve() != folder.resolve():
        try:
            for item in system.iterdir():
                if not (item.suffix == ".traineddata" or item.name in ("configs", "tessconfigs", "pdf.ttf")):
                    continue
                target = folder / item.name
                if target.exists() or target.is_symlink():
                    if target.is_symlink() and not target.exists():
                        target.unlink()  # a link left behind by an older install
                    else:
                        continue
                try:
                    target.symlink_to(item, target_is_directory=item.is_dir())
                except OSError:
                    if item.is_dir():
                        shutil.copytree(item, target)
                    else:
                        shutil.copy2(item, target)
        except OSError:
            pass
    return folder


def _installed(folder: Path) -> dict:
    """Language code to (bytes, 'system' or 'downloaded') for every language file in the folder."""
    out = {}
    try:
        for item in sorted(folder.glob("*.traineddata")):
            try:
                out[item.stem] = (item.stat().st_size, "system" if item.is_symlink() else "downloaded")
            except OSError:
                continue
    except OSError:
        pass
    return out


def _lang_args(exe: str) -> list:
    """Arguments that point Tesseract at the app's language folder (which also holds the system's languages)."""
    folder = _tessdata(exe)
    return ["--tessdata-dir", str(folder)] if any(folder.glob("*.traineddata")) else []


def _split_langs(lang: str) -> list:
    parts = [p for p in re.split(r"[+,\s]+", (lang or "").strip()) if p]
    if not parts or len(parts) > 8 or len(lang) > 120 or not all(_CODE.fullmatch(p) for p in parts):
        raise HTTPException(400, "Unknown language code. Use Tesseract codes joined with +, for example eng+deu (at most 8).")
    seen = []
    for p in parts:
        if p not in seen:
            seen.append(p)
    return seen


def _check_lang(lang: str, exe: Optional[str] = None) -> str:
    """One or several language codes as Tesseract wants them (eng+deu), checked against what is installed."""
    parts = _split_langs(lang)
    have = _installed(_tessdata(exe or _find_tesseract()))
    if have:
        missing = [p for p in parts if p not in have]
        if missing:
            names = ", ".join(f"{LANGUAGES.get(m, m)} ({m})" for m in missing)
            offer = "Download it in OCR Languages and run again." if all(m in LANGUAGES for m in missing) else "This code is not one Devvy can download."
            raise HTTPException(400, f"No language data is installed for {names}. {offer}")
    return "+".join(parts)


@router.get("/engine")
async def engine():
    """Whether Tesseract is available and which languages can be used now (system and downloaded)."""
    exe = _find_tesseract()
    langs = []
    if exe:
        langs = sorted(_installed(_tessdata(exe)))
        if not langs:
            code, out, _ = await _run([exe, "--list-langs"], timeout=15)
            if code == 0:
                langs = [l.strip() for l in out.decode().splitlines()[1:] if l.strip()]
    return {"available": exe is not None, "languages": langs, "downloadable": exe is not None}


@router.get("/languages")
async def languages():
    """Every language that can be used or downloaded, with its name and whether it is installed."""
    exe = _find_tesseract()
    folder = _tessdata(exe)
    have = _installed(folder)
    items = []
    for code in sorted(set(LANGUAGES) | set(have), key=lambda c: LANGUAGES.get(c, c).lower()):
        entry = {"code": code, "name": LANGUAGES.get(code, code), "installed": code in have, "downloadable": code in LANGUAGES}
        if code in have:
            entry["bytes"], entry["source"] = have[code]
        items.append(entry)
    return {"available": exe is not None, "folder": str(folder), "languages": items,
            "source": "github.com/tesseract-ocr/tessdata_fast (Apache-2.0)"}


def _known(code: str) -> str:
    if code not in LANGUAGES:
        raise HTTPException(404, "That language is not in the list Devvy can download.")
    return code


def _http():
    import httpx
    return httpx.AsyncClient(follow_redirects=True, timeout=httpx.Timeout(30.0, read=120.0), headers={"User-Agent": "devvy-studio-ocr"})


@router.get("/languages/{code}/size")
async def language_size(code: str):
    """The download size of a language, asked from the repository without downloading it."""
    code = _known(code)
    import httpx
    try:
        async with _http() as client:
            res = await client.head(_TESSDATA_URL.format(code=code))
            size = int(res.headers.get("content-length", "0")) if res.status_code == 200 else 0
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "The language repository could not be reached. Check the internet connection.")
    if size <= 0:
        raise HTTPException(502, "The language repository did not report a size.")
    return {"code": code, "name": LANGUAGES[code], "bytes": size}


async def _download(code: str):
    """Download one language file, yielding progress dictionaries. The file appears only when complete."""
    import httpx

    folder = _tessdata(_find_tesseract())
    final = folder / f"{code}.traineddata"
    lock = _download_locks.setdefault(code, asyncio.Lock())
    async with lock:
        if final.exists() and not final.is_symlink() and final.stat().st_size >= _PACK_MIN_BYTES:
            yield {"done": True, "code": code, "bytes": final.stat().st_size, "already": True}
            return
        part = folder / f".{code}.{secrets.token_hex(6)}.part"
        try:
            async with _http() as client:
                async with client.stream("GET", _TESSDATA_URL.format(code=code)) as res:
                    if res.status_code != 200:
                        raise HTTPException(502, f"The language repository answered {res.status_code} for {LANGUAGES[code]}.")
                    total = int(res.headers.get("content-length", "0") or 0)
                    if total > _PACK_MAX_BYTES:
                        raise HTTPException(502, "The language file is larger than expected, so it was not downloaded.")
                    got, head, last = 0, b"", 0
                    with open(part, "wb") as f:
                        async for chunk in res.aiter_bytes(64 * 1024):
                            got += len(chunk)
                            if got > _PACK_MAX_BYTES:
                                raise HTTPException(502, "The language file is larger than expected, so it was not downloaded.")
                            if len(head) < 16:
                                head += chunk[:16]
                            f.write(chunk)
                            if got - last >= 256 * 1024:
                                last = got
                                yield {"received": got, "total": total}
                        f.flush()
                        os.fsync(f.fileno())
            stripped = head.lstrip()[:1]
            if got < _PACK_MIN_BYTES or (total and got != total) or stripped in (b"<", b"{") or head.startswith(b"version https://git-lfs"):
                raise HTTPException(502, "The download was incomplete or was not a language file. Nothing was installed.")
            if final.is_symlink():
                final.unlink()
            os.replace(part, final)
            yield {"done": True, "code": code, "bytes": got}
        except httpx.HTTPError:
            raise HTTPException(502, "The language could not be downloaded. Check the internet connection and try again.")
        finally:
            try:
                part.unlink()
            except OSError:
                pass


@router.post("/languages/{code}/download")
async def download_language(code: str, progress: bool = False):
    """Download a language from github.com/tesseract-ocr/tessdata_fast into the app's data folder.

    With `?progress=true` the answer is a stream of JSON lines: {"received", "total"} while it runs, then
    {"done": true, "code", "bytes"} or {"error": "..."}. Without it, one JSON object when finished.
    """
    import json
    from fastapi.responses import StreamingResponse

    code = _known(code)
    if not progress:
        last = {}
        async for step in _download(code):
            last = step
        return {**last, "name": LANGUAGES[code]}

    async def lines():
        try:
            async for step in _download(code):
                yield json.dumps(step) + "\n"
        except HTTPException as e:
            yield json.dumps({"error": str(e.detail)}) + "\n"
        except Exception:
            yield json.dumps({"error": "The language could not be downloaded."}) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.delete("/languages/{code}")
async def remove_language(code: str):
    """Delete a language that was downloaded. Languages installed with Tesseract itself are left alone."""
    if not _CODE.fullmatch(code or ""):
        raise HTTPException(400, "Unknown language code.")
    target = _tessdata(_find_tesseract()) / f"{code}.traineddata"
    if not target.exists() or target.is_symlink():
        raise HTTPException(404, "That language was not downloaded by Devvy, so there is nothing to remove.")
    target.unlink()
    return {"removed": code}


@router.post("/image")
async def ocr_image(file: UploadFile = File(...), lang: str = Form("eng"), psm: int = Form(3), tsv: bool = Form(False)):
    """Recognise text in one image (PNG, JPEG, WebP, TIFF). Returns plain text.

    `lang` is one Tesseract language code or several joined with + (eng+deu). With `tsv`, the answer
    also has "tsv": Tesseract's table of every word with its box and confidence, from the same run
    (Image to text rebuilds the layout and tables from it)."""
    exe = _find_tesseract()
    if not exe:
        raise HTTPException(501, "Tesseract is not installed on this computer (it is the OCR engine). Install it, then try again: Windows: winget install UB-Mannheim.TesseractOCR · macOS: brew install tesseract · Linux: sudo apt install tesseract-ocr")
    lang = _check_lang(lang, exe)
    if not 0 <= psm <= 13:
        raise HTTPException(400, "Page segmentation mode must be between 0 and 13.")
    work = tempfile.mkdtemp(prefix="devvy-ocr-")
    try:
        suffix = Path(file.filename or "image.png").suffix.lower() or ".png"
        if suffix not in {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".gif"}:
            suffix = ".png"
        src = Path(work) / f"in{suffix}"
        await save_capped(file, src, _MAX_BYTES, "This image is too large for text recognition (limit 40 MB).")
        if tsv:
            base = Path(work) / "out"
            code, _, err = await _run([exe, str(src), str(base), *_lang_args(exe), "-l", lang, "--psm", str(psm), "txt", "tsv"])
            if code != 0:
                raise HTTPException(400, f"Text recognition failed: {_failure(err)}")
            read = lambda ext: (Path(f"{base}.{ext}").read_bytes() if Path(f"{base}.{ext}").exists() else b"").decode("utf-8", "replace")
            return {"text": read("txt"), "tsv": read("tsv")}
        code, out, err = await _run([exe, str(src), "stdout", *_lang_args(exe), "-l", lang, "--psm", str(psm)])
        if code != 0:
            raise HTTPException(400, f"Text recognition failed: {_failure(err)}")
        return {"text": out.decode("utf-8", "replace")}
    finally:
        shutil.rmtree(work, ignore_errors=True)


# --- Scanned PDFs -----------------------------------------------------------------------------
# The app renders each page with pdf.js and posts the pictures together with the PDF, so no
# rasteriser is needed here. Without pictures, pages that are a single scanned image are read
# straight from the image stored in the file.
import io

from fastapi.responses import Response

_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp"}
_jobs = asyncio.Semaphore(max(1, min(4, (os.cpu_count() or 2) - 1)))


def _tesseract() -> str:
    exe = _find_tesseract()
    if not exe:
        raise HTTPException(501, "Tesseract is not installed on this computer (it is the OCR engine). Install it, then try again: Windows: winget install UB-Mannheim.TesseractOCR · macOS: brew install tesseract · Linux: sudo apt install tesseract-ocr")
    return exe


def _page_numbers(spec: str, count: int, total: int) -> List[int]:
    """One-based page numbers for the posted pictures. Empty means pages 1..count."""
    if not spec.strip():
        numbers = list(range(1, count + 1))
    else:
        try:
            numbers = [int(part) for part in spec.replace(" ", "").split(",") if part]
        except ValueError:
            raise HTTPException(400, "Page numbers must be a comma separated list such as 1,2,5.")
    if len(numbers) != count:
        raise HTTPException(400, "Send one page number for every page picture.")
    if any(n < 1 or n > total for n in numbers) or len(set(numbers)) != len(numbers):
        raise HTTPException(400, f"Page numbers must be unique and between 1 and {total}.")
    return numbers


async def _read_pdf(file: UploadFile) -> bytes:
    return await read_capped(file, _PDF_MAX_BYTES, "This PDF is larger than 300 MB.", empty="The uploaded file is empty.")


def _chosen_pages(spec: str, total: int) -> List[int]:
    """`pages` as one-based numbers ("1,3,5-7"); empty means every page."""
    if not spec.strip():
        return list(range(1, total + 1))
    out: List[int] = []
    try:
        for part in spec.replace(" ", "").split(","):
            if not part:
                continue
            a, _, b = part.partition("-")
            lo, hi = int(a), int(b or a)
            if lo > hi:
                lo, hi = hi, lo
            out += range(lo, hi + 1)
    except ValueError:
        raise HTTPException(400, "Pages must be a list such as 1,3,5-7.")
    if any(n < 1 or n > total for n in out):
        raise HTTPException(400, f"Pages must be between 1 and {total}.")
    return sorted(set(out))


def _open_pdf(data: bytes, password: str = ""):
    from pypdf import PdfReader

    if not data:
        raise HTTPException(400, "The uploaded file is empty.")
    if len(data) > _PDF_MAX_BYTES:
        raise HTTPException(413, "This PDF is larger than 300 MB.")
    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception:
        raise HTTPException(400, "This file could not be read as a PDF.")
    if reader.is_encrypted:
        try:
            ok = reader.decrypt(password or "")
        except Exception:
            ok = False
        if not ok:
            raise HTTPException(400, "This PDF is password protected. Unlock it first.")
    return reader


async def _save_uploads(images: List[UploadFile], work: Path) -> List[Path]:
    """Copy the page pictures to disk a chunk at a time, enforcing the combined limit while reading."""
    paths, total = [], 0
    for i, up in enumerate(images):
        suffix = Path(up.filename or "page.png").suffix.lower()
        path = work / f"page-{i:05d}{suffix if suffix in _IMAGE_SUFFIXES else '.png'}"
        total += await save_capped(up, path, _PAGES_MAX_BYTES - total,
                                   "The page pictures are too large together (limit 600 MB). Use a lower resolution or fewer pages.")
        paths.append(path)
    return paths


def _scan_dpi(page, path: Path, fallback: int) -> int:
    """The resolution of a stored page picture: its pixels over the page's size. `fallback` when unknown."""
    try:
        from PIL import Image
        with Image.open(path) as im:
            px = max(im.size)
        box = page.cropbox
        inches = max(float(box.width), float(box.height)) / 72.0
        dpi = round(px / inches) if inches > 0 else fallback
    except Exception:
        return fallback
    return max(50, min(1200, dpi))


def _scan_image(page, work: Path, index: int) -> Optional[Path]:
    """The stored picture of a page that is one scanned image, saved as PNG. None for other pages."""
    try:
        best = None
        for img in page.images:
            pil = img.image
            if pil is None:
                continue
            if best is None or pil.width * pil.height > best.width * best.height:
                best = pil
        if best is None or best.width < 300 or best.height < 300:
            return None
        if best.mode not in ("L", "RGB", "1"):
            best = best.convert("RGB")
        path = work / f"scan-{index:05d}.png"
        best.save(path, "PNG")
        return path
    except Exception:
        return None


async def _ocr_text(exe: str, image: Path, lang: str, psm: int, dpi: int) -> str:
    async with _jobs:
        code, out, err = await _run([exe, str(image), "stdout", *_lang_args(exe), "-l", lang, "--psm", str(psm), "--dpi", str(dpi)], timeout=240)
    if code != 0:
        raise HTTPException(400, f"Text recognition failed: {_failure(err)}")
    return out.decode("utf-8", "replace").replace("\f", "").strip()


@router.post("/pdf-text")
async def ocr_pdf_text(
    file: UploadFile = File(...),
    images: List[UploadFile] = File(default=[]),
    page_numbers: str = Form(""),
    lang: str = Form("eng"),
    psm: int = Form(3),
    dpi: int = Form(200),
    password: str = Form(""),
    pages: str = Form(""),
):
    """Text of a PDF, page by page, reading scanned pages with OCR.

    `images` are pictures of the pages to recognise (rendered by the app at `dpi`), with their
    one-based numbers in `page_numbers`; only those pages are returned. Without pictures, the pages
    in `pages` (for example 1,3,5-7; empty means all) are returned: each with the text stored in the
    PDF, or, when that is empty and the page is a single scanned image, the stored image recognised.
    """
    exe = _tesseract()
    lang = _check_lang(lang, exe)
    if not 0 <= psm <= 13:
        raise HTTPException(400, "Page segmentation mode must be between 0 and 13.")
    if not 50 <= dpi <= 1200:
        raise HTTPException(400, "DPI must be between 50 and 1200.")
    reader = _open_pdf(await _read_pdf(file), password)
    total = len(reader.pages)
    work = Path(tempfile.mkdtemp(prefix="devvy-ocr-"))
    try:
        paths = await _save_uploads(images, work)
        given = dict(zip(_page_numbers(page_numbers, len(paths), total) if paths else [], paths))
        # Only the pages asked for: the pictured ones, else `pages`.
        wanted = sorted(given) if given else _chosen_pages(pages, total)

        async def one(n: int):
            if n in given:
                return {"page": n, "text": await _ocr_text(exe, given[n], lang, psm, dpi), "source": "ocr"}
            page = reader.pages[n - 1]
            try:
                stored = (await asyncio.to_thread(page.extract_text) or "").strip()
            except Exception:
                stored = ""
            if len("".join(stored.split())) >= 12:
                return {"page": n, "text": stored, "source": "text"}
            scan = await asyncio.to_thread(_scan_image, page, work, n)
            if scan is None:
                return {"page": n, "text": stored, "source": "text" if stored else "none"}
            return {"page": n, "text": await _ocr_text(exe, scan, lang, psm, _scan_dpi(page, scan, dpi)), "source": "ocr"}

        return {"pages": await asyncio.gather(*[one(n) for n in wanted]), "language": lang}
    finally:
        shutil.rmtree(work, ignore_errors=True)


from .pdf_routes import _mul  # noqa: E402  (one matrix product for the PDF tools)


def text_layer_matrix(box, rotation: int, layer_w: float, layer_h: float):
    """Matrix placing a text layer made from the page as displayed onto the page's own coordinates.

    `box` is (left, bottom, width, height) of the visible page area and `rotation` its /Rotate value.
    """
    x, y, w, h = box
    rot = rotation % 360
    view_w, view_h = (h, w) if rot in (90, 270) else (w, h)
    scale = (view_w / layer_w, 0, 0, view_h / layer_h, 0, 0)
    turn = {
        0: (1, 0, 0, 1, x, y),
        90: (0, 1, -1, 0, x + w, y),
        180: (-1, 0, 0, -1, x + w, y + h),
        270: (0, -1, 1, 0, x, y + h),
    }[rot if rot in (0, 90, 180, 270) else 0]
    return _mul(turn, scale)


@router.post("/searchable-pdf")
async def searchable_pdf(
    file: UploadFile = File(...),
    images: List[UploadFile] = File(default=[]),
    page_numbers: str = Form(""),
    lang: str = Form("eng"),
    dpi: int = Form(200),
    password: str = Form(""),
    pages: str = Form(""),
):
    """Add an invisible, selectable text layer to scanned pages. The pages themselves are not changed.

    `images` are pictures of the pages to recognise, as displayed (rotation applied), rendered at `dpi`,
    with their one-based numbers in `page_numbers`. Without pictures, each page in `pages` (empty
    means all) that is a single scanned image and has no text is recognised from the image stored in the file.
    """
    from pypdf import PdfReader, PdfWriter

    exe = _tesseract()
    lang = _check_lang(lang, exe)
    if not 50 <= dpi <= 1200:
        raise HTTPException(400, "DPI must be between 50 and 1200.")
    reader = _open_pdf(await _read_pdf(file), password)
    total = len(reader.pages)
    work = Path(tempfile.mkdtemp(prefix="devvy-ocr-"))
    try:
        paths = await _save_uploads(images, work)
        jobs = {}
        if paths:
            jobs = {n: (p, dpi) for n, p in zip(_page_numbers(page_numbers, len(paths), total), paths)}
        else:
            for n in _chosen_pages(pages, total):
                page = reader.pages[n - 1]
                try:
                    has_text = len("".join((page.extract_text() or "").split())) >= 12
                except Exception:
                    has_text = False
                if has_text or page.rotation % 360 != 0:
                    continue
                scan = await asyncio.to_thread(_scan_image, page, work, n)
                if scan is not None:
                    jobs[n] = (scan, _scan_dpi(page, scan, dpi))
        if not jobs:
            raise HTTPException(422, "No scanned pages were found to recognise. Every page already has text, or holds no picture.")

        async def layer(n: int):
            image, at = jobs[n]
            base = work / f"layer-{n:05d}"
            async with _jobs:
                code, _, err = await _run([exe, str(image), str(base), *_lang_args(exe), "-l", lang, "--dpi", str(at),
                                           "-c", "textonly_pdf=1", "pdf"], timeout=300)
            out = Path(f"{base}.pdf")
            if code != 0 or not out.exists():
                raise HTTPException(400, f"Text recognition failed on page {n}: {_failure(err)}")
            return n, out

        layers = dict(await asyncio.gather(*[layer(n) for n in sorted(jobs)]))

        def merge() -> bytes:
            writer = PdfWriter(clone_from=reader)
            for n, path in layers.items():
                text_page = PdfReader(str(path)).pages[0]
                page = writer.pages[n - 1]
                crop = page.cropbox
                matrix = text_layer_matrix((float(crop.left), float(crop.bottom), float(crop.width), float(crop.height)),
                                           page.rotation, float(text_page.mediabox.width), float(text_page.mediabox.height))
                page.merge_transformed_page(text_page, matrix, over=True, expand=False)
            buf = io.BytesIO()
            writer.write(buf)
            return buf.getvalue()

        pdf = await asyncio.to_thread(merge)
        headers = {"X-Pages-Recognised": str(len(layers)), "X-Pages-Total": str(total),
                   "Access-Control-Expose-Headers": "X-Pages-Recognised, X-Pages-Total"}
        return Response(content=pdf, media_type="application/pdf", headers=headers)
    finally:
        shutil.rmtree(work, ignore_errors=True)
