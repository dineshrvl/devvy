"""Image work a browser cannot do well alone.

- Background removal with a segmentation model (rembg / ONNX Runtime).
- Encoding with Pillow: AVIF, TIFF, GIF, ICO, animated WebP/GIF/APNG, optimised JPEG/WebP/PNG, target file size.
- Decoding formats browsers cannot open (TIFF, HEIC) and splitting animations into frames.
- Lossless re-packing of JPEG (MozJPEG's jpegtran: same coefficients, smaller entropy coding) and PNG (OxiPNG:
  same pixels, better filters and deflate). Both are also applied to what Pillow writes in /encode.

Every route is self-contained and works on bytes in memory; nothing is kept after the response.
"""
import io
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from PIL import Image, ImageColor, ImageFilter, ImageOps, ImageSequence, features

from .uploads import length_guard, read_capped

_MAX_BYTES = 80 * 1024 * 1024
_TOO_LARGE = "This image is too large (limit 80 MB)."
_MAX_PIXELS = 120_000_000
_MAX_FRAMES = 600

# An image, and for background removal a second one (the new background).
router = APIRouter(prefix="/image", dependencies=[Depends(length_guard(2 * _MAX_BYTES, _TOO_LARGE))])


async def _read(file: UploadFile) -> bytes:
    """The upload, read in chunks: refused as soon as it passes the limit, never read whole first."""
    return await read_capped(file, _MAX_BYTES, _TOO_LARGE)



# name -> (label, approximate download in MB, what it is good at)
MODELS = {
    "isnet-general-use": ("General (IS-Net)", 170, "Best all-round choice: people, products, animals, objects."),
    "u2net": ("General (U2-Net)", 168, "The older general model. Try it when IS-Net misses part of the subject."),
    "u2net_human_seg": ("People (U2-Net human)", 168, "Trained on people only."),
    "silueta": ("Small and fast (Silueta)", 43, "A quarter of the size, quicker, slightly rougher edges."),
    "isnet-anime": ("Illustration and anime (IS-Net)", 168, "For drawn characters and flat-colour artwork."),
    "birefnet-general-lite": ("High detail (BiRefNet lite)", 215, "Sharper fine detail such as hair and fur. Slower."),
    "birefnet-general": ("Highest detail (BiRefNet)", 930, "The most accurate model here. Large download and slow without a GPU."),
}
DEFAULT_MODEL = "isnet-general-use"

_sessions: dict = {}
_session_locks: dict = {}
_used: dict = {}  # model -> time.monotonic() of its last use
# A loaded model is unloaded after this many seconds unused (DEVVY_MODEL_IDLE_S), and by Free memory.
MODEL_IDLE_S = float(os.environ.get("DEVVY_MODEL_IDLE_S") or 600)
_janitor: Optional[threading.Thread] = None
_registry_lock = threading.Lock()
_loading: dict = {}  # model -> time the load started (covers download and ONNX start-up)


def _session_class(model: str):
    from rembg.sessions import sessions
    return sessions[model]


def _model_file(model: str) -> Optional[str]:
    """Path of the downloaded model, or None when it has not been fetched yet."""
    try:
        return _session_class(model).resolve_existing(f"{model}.onnx")
    except Exception:
        return None


def _partial_bytes(model: str) -> int:
    """Bytes on disk for a model that is still downloading (pooch writes a temp file beside the target)."""
    try:
        d = Path(_session_class(model).model_dir())
        return sum(p.stat().st_size for p in d.iterdir() if p.is_file()) if d.is_dir() else 0
    except Exception:
        return 0


def _model_info(model: str) -> dict:
    label, mb, about = MODELS[model]
    path = _model_file(model)
    info = {"id": model, "label": label, "about": about, "download_mb": mb, "downloaded": path is not None,
            "loaded": model in _sessions, "loading": model in _loading}
    if path is None and model in _loading:
        info["downloaded_bytes"] = _partial_bytes(model)
    return info


def _get_session(model: str):
    """One ONNX session per model for the life of the process. The first call downloads the model file."""
    s = _sessions.get(model)
    if s is not None:
        _used[model] = time.monotonic()
        return s, False
    with _registry_lock:
        lock = _session_locks.setdefault(model, threading.Lock())
    with lock:
        s = _sessions.get(model)
        if s is not None:
            _used[model] = time.monotonic()
            return s, False
        fetched = _model_file(model) is None
        _loading[model] = time.time()
        try:
            from rembg import new_session
            _sessions[model] = new_session(model)
        except Exception as e:
            raise HTTPException(502, f"The {model} model could not be loaded. It is downloaded on first use, so check "
                                     f"the internet connection and try again. ({type(e).__name__}: {str(e)[:200]})")
        finally:
            _loading.pop(model, None)
        _used[model] = time.monotonic()
        _ensure_janitor()
        return _sessions[model], fetched


def unload_models(idle_for: float = 0.0) -> int:
    """Drop the models not used for `idle_for` seconds (all of them with 0). A request using one
    keeps its own reference; the next request loads it again from disk (no download)."""
    now = time.monotonic()
    dropped = 0
    with _registry_lock:
        for model in list(_sessions):
            if model in _loading or now - _used.get(model, 0.0) < idle_for:
                continue
            _sessions.pop(model, None)
            _used.pop(model, None)
            dropped += 1
    if dropped:
        import gc
        gc.collect()
    return dropped


def _ensure_janitor() -> None:
    """While a model is loaded, unload it once it has not been used for MODEL_IDLE_S (each takes
    100 MB to 1 GB of memory). The thread ends when no model is left."""
    global _janitor
    with _registry_lock:
        if _janitor is not None and _janitor.is_alive():
            return

        def loop():
            global _janitor
            while True:
                time.sleep(max(1.0, min(60.0, MODEL_IDLE_S / 4)))
                try:
                    if unload_models(MODEL_IDLE_S):
                        try:
                            import engine_runtime
                            engine_runtime.trim_memory()
                        except Exception:
                            pass
                except Exception:
                    pass
                with _registry_lock:
                    if not _sessions:
                        _janitor = None
                        return

        _janitor = threading.Thread(target=loop, name="devvy-model-janitor", daemon=True)
        _janitor.start()


# ---------- reading ----------

def _heic_to_png(data: bytes, suffix: str) -> bytes:
    work = tempfile.mkdtemp(prefix="devvy-img-")
    try:
        src, dst = Path(work) / f"in{suffix}", Path(work) / "out.png"
        src.write_bytes(data)
        attempts = []
        if shutil.which("sips"):
            attempts.append(["sips", "-s", "format", "png", str(src), "--out", str(dst)])
        if shutil.which("ffmpeg"):
            attempts.append(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-frames:v", "1", str(dst)])
        if shutil.which("heif-convert"):
            attempts.append(["heif-convert", str(src), str(dst)])
        for args in attempts:
            try:
                subprocess.run(args, capture_output=True, timeout=90, check=False)
            except Exception:
                continue
            if dst.exists() and dst.stat().st_size > 0:
                return dst.read_bytes()
        raise HTTPException(415, "This HEIC/HEIF file could not be decoded on the backend. It needs macOS (sips), "
                                 "ffmpeg 7.1 or newer, or the pi-heif package.")
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _heif_plugin():
    """The HEIF decoder for Pillow: pi-heif (decode only, LGPL libheif/libde265; what the engine ships),
    else pillow-heif if the user installed it. pillow-heif's wheels include the GPL x265 encoder, so the engine does not bundle it."""
    for name in ("pi_heif", "pillow_heif"):
        try:
            return __import__(name)
        except Exception:
            continue
    return None


def _heic_reader() -> Optional[str]:
    plugin = _heif_plugin()
    if plugin is not None:
        return plugin.__name__.replace("_", "-")
    for exe in ("sips", "ffmpeg", "heif-convert"):
        if shutil.which(exe):
            return exe
    return None


def _open(data: bytes, filename: str = "") -> Image.Image:
    if len(data) > _MAX_BYTES:
        raise HTTPException(413, "This image is too large (limit 80 MB).")
    if not data:
        raise HTTPException(400, "The file is empty.")
    suffix = Path(filename or "").suffix.lower()
    head = data[:16]
    is_heic = suffix in {".heic", ".heif", ".hif"} or (head[4:8] == b"ftyp" and head[8:12] in
                                                      {b"heic", b"heix", b"hevc", b"heim", b"heis", b"mif1", b"msf1"})
    if is_heic:
        plugin = _heif_plugin()
        try:
            plugin.register_heif_opener()  # AttributeError when there is no plugin
        except Exception:
            data = _heic_to_png(data, suffix or ".heic")
    if data[:5] in (b"<?xml", b"<svg ") or suffix == ".svg":
        raise HTTPException(415, "SVG files are drawn by the app itself, not the backend.")
    try:
        img = Image.open(io.BytesIO(data))  # reads the header only
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(415, "This file could not be read as an image.")
    # The size from the header, before any pixel is decoded.
    if img.width * img.height > _MAX_PIXELS:
        raise HTTPException(413, "This image has too many pixels for the backend (limit 120 megapixels).")
    try:
        img.load() if not getattr(img, "is_animated", False) else None
    except Exception:
        raise HTTPException(415, "This file could not be read as an image.")
    return img


def _upright(img: Image.Image) -> Image.Image:
    try:
        return ImageOps.exif_transpose(img) or img
    except Exception:
        return img


def _rgba(color: str, default=(255, 255, 255, 255)):
    try:
        c = ImageColor.getrgb(color)
        return c if len(c) == 4 else (*c, 255)
    except Exception:
        return default


def _has_alpha(img: Image.Image) -> bool:
    if img.mode in ("RGBA", "LA", "PA"):
        return img.getchannel("A").getextrema()[0] < 255
    return img.mode == "P" and "transparency" in img.info


def _flatten(img: Image.Image, color: str) -> Image.Image:
    if img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        base = Image.new("RGBA", rgba.size, _rgba(color))
        base.alpha_composite(rgba)
        return base.convert("RGB")
    return img.convert("RGB") if img.mode not in ("RGB", "L") else img


def _send(body: bytes, media_type: str, info: dict) -> Response:
    # The app runs on another origin, so the info header has to be exposed explicitly.
    return Response(content=body, media_type=media_type,
                    headers={"X-Image-Info": json.dumps(info), "Access-Control-Expose-Headers": "X-Image-Info"})


# ---------- capabilities ----------

@router.get("/engine")
async def engine():
    try:
        import rembg  # noqa: F401
        has_rembg = True
    except Exception:
        has_rembg = False
    heic = _heic_reader()
    return {
        "pillow": Image.__version__ if hasattr(Image, "__version__") else "",
        "write": {"png": True, "jpg": features.check("jpg"), "webp": features.check("webp"), "avif": features.check("avif"),
                  "gif": True, "tiff": True, "ico": True, "bmp": True},
        "read": {"tiff": True, "avif": features.check("avif"), "webp": features.check("webp"), "heic": heic is not None, "svg": False},
        "heic_reader": heic,
        "lossless_optimise": _optimisers(),
        "background_removal": has_rembg,
        "models": [_model_info(m) for m in MODELS] if has_rembg else [],
        "default_model": DEFAULT_MODEL,
    }


@router.get("/models")
async def models():
    """Which segmentation models are on disk. A model that is not is downloaded the first time it is used."""
    return {"default": DEFAULT_MODEL, "models": [_model_info(m) for m in MODELS]}


# ---------- background removal ----------

_MATTING_SIDE = 1024


def _cutout(img: Image.Image, session, matting: bool, fg_t: int, bg_t: int, erode: int, clean: bool) -> Image.Image:
    """RGBA cutout at the size of `img`. Alpha matting runs on a reduced copy: it is slow and memory-hungry at full size."""
    from rembg import remove
    rgb = img.convert("RGB")
    if not matting:
        return remove(rgb, session=session, post_process_mask=clean).convert("RGBA")
    k = min(1.0, _MATTING_SIDE / max(rgb.size))
    small = rgb if k >= 1 else rgb.resize((max(1, round(rgb.width * k)), max(1, round(rgb.height * k))), Image.Resampling.LANCZOS)
    cut = remove(small, session=session, alpha_matting=True, alpha_matting_foreground_threshold=fg_t,
                 alpha_matting_background_threshold=bg_t, alpha_matting_erode_size=erode, post_process_mask=clean).convert("RGBA")
    if k >= 1:
        return cut
    out = rgb.convert("RGBA")
    out.putalpha(cut.getchannel("A").resize(rgb.size, Image.Resampling.LANCZOS))
    return out


def _remove_bg(data: bytes, name: str, model: str, matting: bool, fg_t: int, bg_t: int, erode: int, clean: bool,
               background: str, color: str, blur: float, bg_data: Optional[bytes], bg_name: str) -> Response:
    t0 = time.time()
    img = _upright(_open(data, name))
    if getattr(img, "is_animated", False):
        img.seek(0)
    img = img.convert("RGBA") if _has_alpha(img) else img.convert("RGB")
    session, fetched = _get_session(model)
    t1 = time.time()
    cut = _cutout(img, session, matting, fg_t, bg_t, erode, clean)
    alpha = cut.getchannel("A")
    if img.mode == "RGBA":  # keep what was already transparent
        from PIL import ImageChops
        alpha = ImageChops.multiply(alpha, img.getchannel("A"))
        cut.putalpha(alpha)
    lo, hi = alpha.getextrema()
    hist = alpha.histogram()
    total = cut.width * cut.height
    kept = sum(hist[128:]) / total
    if background == "mask":
        out = alpha.convert("L")
    elif background == "color":
        base = Image.new("RGBA", cut.size, _rgba(color))
        base.alpha_composite(cut)
        out = base.convert("RGB")
    elif background == "blur":
        radius = max(0.5, float(blur)) * max(cut.size) / 1000.0
        base = img.convert("RGB").filter(ImageFilter.GaussianBlur(radius)).convert("RGBA")
        base.alpha_composite(cut)
        out = base.convert("RGB")
    elif background == "image":
        if not bg_data:
            raise HTTPException(400, "Add a replacement background image.")
        bg = _upright(_open(bg_data, bg_name))
        if getattr(bg, "is_animated", False):
            bg.seek(0)
        base = ImageOps.fit(bg.convert("RGB"), cut.size, Image.Resampling.LANCZOS).convert("RGBA")
        base.alpha_composite(cut)
        out = base.convert("RGB")
    else:
        out = cut
    buf = io.BytesIO()
    out.save(buf, "PNG", optimize=False, compress_level=4)
    return _send(buf.getvalue(), "image/png", {
        "model": model, "model_downloaded_now": fetched, "width": cut.width, "height": cut.height,
        "subject_share": round(kept, 4), "alpha_min": lo, "alpha_max": hi, "alpha_matting": matting,
        "load_ms": round((t1 - t0) * 1000), "ms": round((time.time() - t1) * 1000),
    })


@router.post("/remove-background")
async def remove_background(
    file: UploadFile = File(...),
    model: str = Form(DEFAULT_MODEL),
    alpha_matting: bool = Form(False),
    foreground_threshold: int = Form(240),
    background_threshold: int = Form(10),
    erode_size: int = Form(10),
    clean_mask: bool = Form(False),
    background: str = Form("transparent"),
    color: str = Form("#ffffff"),
    blur: float = Form(12),
    background_file: Optional[UploadFile] = File(None),
):
    """Cut the subject out with a segmentation model and return a PNG.

    `background` is transparent, color, blur (the original, blurred), image (`background_file`, scaled to cover) or
    mask (the alpha as a greyscale picture). The model file is downloaded the first time a model is used
    (43 to 930 MB depending on the model), so that first request can take minutes; later ones take seconds.
    Poll GET /image/models to show download progress.
    """
    if model not in MODELS:
        raise HTTPException(400, f"Unknown model. Choose one of: {', '.join(MODELS)}.")
    if background not in {"transparent", "color", "blur", "image", "mask"}:
        raise HTTPException(400, "background must be transparent, color, blur, image or mask.")
    try:
        import rembg  # noqa: F401
    except Exception as e:
        raise HTTPException(501, f"Background removal needs the rembg package on the backend. ({e})")
    data = await _read(file)
    bg_data = await _read(background_file) if background_file is not None else None
    return await run_in_threadpool(
        _remove_bg, data, file.filename or "", model, alpha_matting,
        max(1, min(255, foreground_threshold)), max(0, min(254, background_threshold)), max(0, min(40, erode_size)),
        clean_mask, background, color, blur, bg_data, (background_file.filename if background_file else "") or "")


# ---------- lossless re-packing ----------

def _repack_jpeg(data: bytes, strip: bool = True) -> bytes:
    """Re-pack a JPEG without touching its picture: MozJPEG rewrites the entropy coding (optimised Huffman tables,
    progressive scans) from the same DCT coefficients, so decoding gives exactly the same pixels. The colour
    profile always stays, because colours shift without it. Returns the input when nothing was gained or the
    optimiser is not installed."""
    try:
        import mozjpeg_lossless_optimization as mz
        out = mz.optimize(data, copy=mz.COPY_MARKERS.ICC if strip else mz.COPY_MARKERS.ALL)
    except Exception:
        return data
    if strip:
        out = _keep_orientation(data, out)
    return out if 0 < len(out) < len(data) else data


def _keep_orientation(src: bytes, out: bytes) -> bytes:
    """Stripping EXIF also drops the Orientation tag, which would show a sideways photo sideways. Put back a
    minimal EXIF block that holds only that tag."""
    try:
        o = Image.open(io.BytesIO(src)).getexif().get(0x0112, 1)
    except Exception:
        o = 1
    if not isinstance(o, int) or o < 2 or o > 8 or out[:2] != b"\xff\xd8":
        return out
    seg = bytes([0xFF, 0xE1, 0, 34]) + b"Exif\x00\x00II*\x00\x08\x00\x00\x00\x01\x00\x12\x01\x03\x00\x01\x00\x00\x00" + bytes([o, 0, 0, 0, 0, 0, 0, 0])
    at = 2
    if out[2:4] == b"\xff\xe0":  # keep the JFIF header first
        at = 4 + int.from_bytes(out[4:6], "big")
    return out[:at] + seg + out[at:]


def _repack_png(data: bytes, level: int = 4, strip: bool = True) -> bytes:
    """Re-pack a PNG without touching its pixels: OxiPNG tries row filters, bit depths, palettes and deflate
    settings and keeps the smallest. `level` is 0 (fast) to 6 (slowest). Returns the input when nothing was
    gained or the optimiser is not installed."""
    try:
        import oxipng
        out = oxipng.optimize_from_memory(data, level=max(0, min(6, int(level))),
                                          strip=oxipng.StripChunks.safe() if strip else oxipng.StripChunks.none())
    except Exception:
        return data
    return out if 0 < len(out) < len(data) else data


def _optimisers() -> dict:
    have = {}
    for key, mod in (("jpg", "mozjpeg_lossless_optimization"), ("png", "oxipng")):
        try:
            __import__(mod)
            have[key] = True
        except Exception:
            have[key] = False
    return have


def _kind(data: bytes) -> str:
    if data[:2] == b"\xff\xd8":
        return "jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    return ""


def _is_apng(data: bytes) -> bool:
    return b"acTL" in data[:4096] and data.find(b"acTL") < (data.find(b"IDAT") if b"IDAT" in data else len(data))


def _optimise(data: bytes, level: int, strip: bool) -> Response:
    t0 = time.time()
    if len(data) > _MAX_BYTES:
        raise HTTPException(413, "This image is too large (limit 80 MB).")
    kind = _kind(data)
    if not kind:
        raise HTTPException(415, "Lossless optimising works on JPEG and PNG files. Other formats have to be re-encoded.")
    if not _optimisers()[kind]:
        raise HTTPException(501, "This backend has no lossless optimiser for this format installed "
                                 "(mozjpeg-lossless-optimization for JPEG, pyoxipng for PNG).")
    try:
        img = Image.open(io.BytesIO(data))
        w, h = img.size
    except Exception:
        raise HTTPException(415, "This file could not be read as an image.")
    out = _repack_jpeg(data, strip) if kind == "jpg" else _repack_png(data, level, strip)
    return _send(out, FORMATS[kind][1], {
        "format": kind, "source_format": kind, "width": w, "height": h, "source_width": w, "source_height": h,
        "frames": 1, "source_frames": 1, "animated": False, "quality": None, "fits_target": True, "lossless": True,
        "unchanged": out is data, "optimiser": "MozJPEG (lossless)" if kind == "jpg" else "OxiPNG",
        "bytes": len(out), "source_bytes": len(data), "ms": round((time.time() - t0) * 1000),
    })


@router.post("/optimise")
async def optimise(file: UploadFile = File(...), level: int = Form(4), strip: bool = Form(True)):
    """Make a JPEG or PNG smaller without changing a single pixel.

    JPEG: MozJPEG re-packs the existing coefficients (the picture is not decoded and re-encoded, so no quality is
    lost). PNG: OxiPNG at `level` 0 to 6. `strip` removes metadata; the colour profile is always kept. The file
    comes back unchanged when it cannot be made smaller.
    """
    data = await _read(file)
    return await run_in_threadpool(_optimise, data, level, strip)


# ---------- encoding ----------

FORMATS = {
    "png": ("PNG", "image/png"), "jpg": ("JPEG", "image/jpeg"), "webp": ("WEBP", "image/webp"), "avif": ("AVIF", "image/avif"),
    "gif": ("GIF", "image/gif"), "tiff": ("TIFF", "image/tiff"), "ico": ("ICO", "image/x-icon"), "bmp": ("BMP", "image/bmp"),
}
_BY_PIL = {"PNG": "png", "JPEG": "jpg", "MPO": "jpg", "WEBP": "webp", "AVIF": "avif", "GIF": "gif", "TIFF": "tiff", "ICO": "ico", "BMP": "bmp"}
_ANIMATED_OUT = {"gif", "webp", "png", "avif"}
_NO_ALPHA = {"jpg", "bmp"}
_RESAMPLE = {
    "lanczos": Image.Resampling.LANCZOS, "bicubic": Image.Resampling.BICUBIC, "bilinear": Image.Resampling.BILINEAR,
    "hamming": Image.Resampling.HAMMING, "box": Image.Resampling.BOX, "nearest": Image.Resampling.NEAREST,
}


def _target_size(w: int, h: int, tw: int, th: int, fit: str, max_side: int, no_upscale: bool):
    """Returns (scaled size, canvas size or None, crop box or None)."""
    if tw <= 0 and th <= 0:
        if max_side > 0 and max(w, h) > max_side:
            k = max_side / max(w, h)
            return (max(1, round(w * k)), max(1, round(h * k))), None, None
        return (w, h), None, None
    if tw <= 0:
        tw = max(1, round(w * th / h))
    if th <= 0:
        th = max(1, round(h * tw / w))
    if fit == "stretch":
        return (tw, th), None, None
    k = max(tw / w, th / h) if fit == "cover" else min(tw / w, th / h)
    if no_upscale and fit != "cover":
        k = min(1.0, k)
    sw, sh = max(1, round(w * k)), max(1, round(h * k))
    if fit == "cover":
        left, top = max(0, (sw - tw) // 2), max(0, (sh - th) // 2)
        return (sw, sh), None, (left, top, left + min(tw, sw), top + min(th, sh))
    if fit == "pad":
        return (sw, sh), (tw, th), None
    return (sw, sh), None, None


def _geometry(frame: Image.Image, plan, resample, pad_color: str) -> Image.Image:
    size, canvas, crop = plan
    if frame.size != size:
        if frame.mode == "P":
            frame = frame.convert("RGBA" if "transparency" in frame.info else "RGB")
        # Scale colour with premultiplied alpha so transparent edges do not pick up a dark fringe.
        if frame.mode == "RGBA" and resample != Image.Resampling.NEAREST:
            frame = frame.convert("RGBa").resize(size, resample).convert("RGBA")
        else:
            frame = frame.resize(size, resample)
    if crop:
        frame = frame.crop(crop)
    if canvas:
        clear = pad_color in ("", "transparent")
        base = Image.new("RGBA", canvas, (0, 0, 0, 0) if clear else _rgba(pad_color))
        f = frame.convert("RGBA")
        base.alpha_composite(f, ((canvas[0] - f.width) // 2, (canvas[1] - f.height) // 2))
        frame = base
    return frame


def _save(frames, durations, loop, fmt: str, o: dict, quality: int) -> bytes:
    pil = FORMATS[fmt][0]
    first = frames[0]
    kw: dict = {}
    keep = {} if o["strip"] else {k: v for k, v in o["meta"].items() if v}
    if o["meta"].get("icc_profile") and fmt in {"png", "jpg", "webp", "avif", "tiff"}:
        kw["icc_profile"] = o["meta"]["icc_profile"]  # colours shift without it, so it always stays
    if keep.get("exif") and fmt in {"jpg", "webp", "avif", "png", "tiff"}:
        kw["exif"] = keep["exif"]
    if fmt == "jpg":
        kw.update(quality=quality, optimize=True, progressive=o["progressive"], subsampling=o["subsampling"])
    elif fmt == "webp":
        kw.update(quality=quality, method=o["effort"], lossless=o["lossless"], exact=False)
        if o["lossless"]:
            kw["quality"] = 100
    elif fmt == "avif":
        kw.update(quality=100 if o["lossless"] else quality, speed=max(0, min(10, 10 - round(o["effort"] * 10 / 6))))
        if o["lossless"]:
            kw["subsampling"] = "4:4:4"
    elif fmt == "png":
        kw.update(optimize=True)
    elif fmt == "tiff":
        kw.update(compression=o["tiff"])
    elif fmt == "ico":
        side = max(first.size)
        sizes = [s for s in o["ico_sizes"] if s <= 256] or [16, 32, 48]
        square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        square.alpha_composite(first.convert("RGBA"), ((side - first.width) // 2, (side - first.height) // 2))
        buf = io.BytesIO()
        big = square.resize((max(sizes), max(sizes)), Image.Resampling.LANCZOS) if side != max(sizes) else square
        big.save(buf, "ICO", sizes=[(s, s) for s in sorted(sizes)])
        return buf.getvalue()
    if len(frames) > 1:
        kw.update(save_all=True, append_images=frames[1:], duration=durations, loop=loop)
        if fmt == "gif":
            kw.update(disposal=2, optimize=True)
        if fmt == "png":
            kw.update(disposal=1, blend=0)
            kw.pop("optimize", None)
    buf = io.BytesIO()
    first.save(buf, pil, **kw)
    body = buf.getvalue()
    # Pillow's JPEG and PNG writers leave bytes on the table. Both passes below are lossless: the pixels Pillow
    # encoded are the pixels that come out.
    if fmt == "jpg" and o["progressive"]:  # the re-pack always writes progressive scans
        body = _repack_jpeg(body, strip=False)
    elif fmt == "png" and len(frames) == 1:
        body = _repack_png(body, o.get("png_level", 2), strip=False)
    return body


def _fit_quality(encode, max_bytes: int, lo=5, hi=95):
    """Highest quality whose output is at most max_bytes. Returns (bytes, quality, fits)."""
    top = encode(hi)
    if len(top) <= max_bytes:
        return top, hi, True
    best, smallest = None, (top, hi)
    a, b = lo, hi - 1
    while a <= b:
        mid = (a + b) // 2
        out = encode(mid)
        if len(out) < len(smallest[0]):
            smallest = (out, mid)
        if len(out) <= max_bytes:
            best = (out, mid)
            a = mid + 1
        else:
            b = mid - 1
    return (*best, True) if best else (*smallest, False)


def _encode(data: bytes, name: str, o: dict) -> Response:
    t0 = time.time()
    img = _open(data, name)
    src_fmt = _BY_PIL.get(img.format or "", "png")
    fmt = src_fmt if o["format"] == "keep" else o["format"]
    if o.get("repack"):
        # Lossless request: only possible when nothing about the picture changes.
        same = fmt == src_fmt and _kind(data) == fmt and not (fmt == "png" and _is_apng(data))
        untouched = o["width"] <= 0 and o["height"] <= 0 and not (o["max_side"] > 0 and max(img.size) > o["max_side"])
        if same and untouched and _optimisers().get(fmt):
            return _optimise(data, o.get("png_level", 4), o["strip"])
    if fmt not in FORMATS:
        raise HTTPException(400, f"Unknown format. Choose one of: {', '.join(FORMATS)}.")
    if fmt == "avif" and not features.check("avif"):
        raise HTTPException(501, "This backend's Pillow was built without AVIF support.")
    n_frames = getattr(img, "n_frames", 1)
    animated_in = bool(getattr(img, "is_animated", False)) and n_frames > 1
    animate = animated_in and o["animation"] == "keep" and fmt in _ANIMATED_OUT
    if animate and n_frames > _MAX_FRAMES:
        raise HTTPException(413, f"This animation has {n_frames} frames; the limit is {_MAX_FRAMES}.")
    o["meta"] = {"icc_profile": img.info.get("icc_profile"), "exif": img.info.get("exif")}
    orientation = 1
    try:
        orientation = img.getexif().get(0x0112, 1)
    except Exception:
        pass
    if orientation != 1 and o["meta"]["exif"]:
        try:  # the pixels are turned upright below; the old tag would turn them twice
            ex = img.getexif()
            ex[0x0112] = 1
            o["meta"]["exif"] = ex.tobytes()
        except Exception:
            o["meta"]["exif"] = None
    loop = img.info.get("loop", 0) or 0
    frames, durations = [], []
    if animate:
        for f in ImageSequence.Iterator(img):
            frames.append(f.convert("RGBA"))  # converting loads the frame, which is when its duration becomes known
            durations.append(int(img.info.get("duration", 100) or 100))
    else:
        if animated_in:
            img.seek(0)
        f = _upright(img)
        frames.append(f if f.mode in ("RGB", "RGBA", "L") else f.convert("RGBA" if _has_alpha(f) or f.mode in ("P", "LA", "PA") else "RGB"))
        durations.append(0)
    w0, h0 = frames[0].size
    plan = _target_size(w0, h0, o["width"], o["height"], o["fit"], o["max_side"], o["no_upscale"])
    px = (plan[1] or plan[0])
    if px[0] * px[1] > _MAX_PIXELS:
        raise HTTPException(413, "That output size is too large (limit 120 megapixels).")
    resample = _RESAMPLE.get(o["resample"], Image.Resampling.LANCZOS)
    frames = [_geometry(f, plan, resample, o["pad_color"]) for f in frames]
    if fmt in _NO_ALPHA:
        frames = [_flatten(f, o["bg"]) for f in frames]
    elif fmt == "gif" and not animate:
        f = frames[0]
        if f.mode == "RGBA" and f.getchannel("A").getextrema()[0] < 128:
            frames = [f]  # Pillow keeps one transparent index
        else:
            frames = [_flatten(f, o["bg"]).quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)]
    elif fmt == "png" and frames[0].mode == "RGBA" and not animate and not _has_alpha(frames[0]):
        frames = [frames[0].convert("RGB")]
    lossy = fmt in {"jpg", "webp", "avif"} and not (o["lossless"] and fmt != "jpg")
    quality, fits = o["quality"], True
    if lossy and o["target_bytes"] > 0:
        body, quality, fits = _fit_quality(lambda q: _save(frames, durations, loop, fmt, o, q), o["target_bytes"])
    else:
        body = _save(frames, durations, loop, fmt, o, quality)
    out_w, out_h = (plan[1] or (plan[2][2] - plan[2][0], plan[2][3] - plan[2][1]) if plan[2] else plan[1] or plan[0])
    return _send(body, FORMATS[fmt][1], {
        "format": fmt, "source_format": src_fmt, "width": out_w, "height": out_h, "source_width": w0, "source_height": h0,
        "frames": len(frames), "source_frames": n_frames, "animated": len(frames) > 1,
        "quality": quality if lossy else None, "fits_target": fits, "bytes": len(body), "source_bytes": len(data),
        "lossless": False, "optimiser": ("MozJPEG (lossless pass)" if fmt == "jpg" and o["progressive"] and _optimisers()["jpg"]
                                         else "OxiPNG" if fmt == "png" and len(frames) == 1 and _optimisers()["png"] else None),
        "ms": round((time.time() - t0) * 1000),
    })


@router.post("/encode")
async def encode(
    file: UploadFile = File(...),
    format: str = Form("keep"),
    quality: int = Form(82),
    lossless: bool = Form(False),
    target_kb: float = Form(0),
    width: int = Form(0),
    height: int = Form(0),
    fit: str = Form("contain"),
    pad_color: str = Form("transparent"),
    max_side: int = Form(0),
    no_upscale: bool = Form(False),
    resample: str = Form("lanczos"),
    strip: bool = Form(True),
    progressive: bool = Form(True),
    subsampling: str = Form("4:2:0"),
    effort: int = Form(6),
    bg: str = Form("#ffffff"),
    ico_sizes: str = Form("16,32,48,256"),
    tiff_compression: str = Form("tiff_lzw"),
    animation: str = Form("keep"),
    repack: bool = Form(False),
    png_level: int = Form(2),
):
    """Convert, resize and compress with Pillow. Reads anything Pillow reads plus HEIC.

    JPEG output is re-packed by MozJPEG and single-frame PNG output by OxiPNG (`png_level` 0 to 6); both passes
    are lossless. With `repack` set, a JPEG or PNG that keeps its format and size is not re-encoded at all: it is
    only re-packed, so no pixel changes (see POST /image/optimise).

    Animated GIF, WebP and APNG inputs keep every frame when the target is GIF, WebP, PNG (APNG) or AVIF and
    `animation` is "keep"; otherwise the first frame is used. `target_kb` finds the highest quality that fits
    (JPEG, WebP, AVIF). Details about the result come back in the X-Image-Info header as JSON.
    """
    if fit not in {"contain", "cover", "stretch", "pad"}:
        raise HTTPException(400, "fit must be contain, cover, stretch or pad.")
    if subsampling not in {"4:4:4", "4:2:2", "4:2:0"}:
        raise HTTPException(400, "subsampling must be 4:4:4, 4:2:2 or 4:2:0.")
    if tiff_compression not in {"tiff_lzw", "tiff_adobe_deflate", "raw", "packbits"}:
        raise HTTPException(400, "Unknown TIFF compression.")
    try:
        sizes = sorted({int(s) for s in ico_sizes.split(",") if s.strip()})
    except ValueError:
        raise HTTPException(400, "Icon sizes must be numbers separated by commas.")
    o = {
        "format": format.lower().replace("jpeg", "jpg").replace("tif", "tiff").replace("tifff", "tiff"),
        "quality": max(1, min(100, quality)), "lossless": lossless, "target_bytes": int(max(0, target_kb) * 1024),
        "width": max(0, width), "height": max(0, height), "fit": fit, "pad_color": pad_color, "max_side": max(0, max_side),
        "no_upscale": no_upscale, "resample": resample, "strip": strip, "progressive": progressive,
        "subsampling": subsampling, "effort": max(0, min(6, effort)), "bg": bg, "ico_sizes": sizes, "tiff": tiff_compression,
        "animation": animation, "repack": repack, "png_level": max(0, min(6, png_level)),
    }
    data = await _read(file)
    return await run_in_threadpool(_encode, data, file.filename or "", o)


# ---------- decoding for the app ----------

def _decode(data: bytes, name: str, max_side: int) -> Response:
    img = _open(data, name)
    n = getattr(img, "n_frames", 1)
    if getattr(img, "is_animated", False):
        img.seek(0)
    src_fmt = (img.format or "").lower()
    img = _upright(img)
    if img.mode not in ("RGB", "RGBA", "L"):
        img = img.convert("RGBA" if _has_alpha(img) or img.mode in ("LA", "PA", "P") else "RGB")
    w, h = img.size
    if max_side > 0 and max(w, h) > max_side:
        img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "PNG", compress_level=1)
    return _send(buf.getvalue(), "image/png", {"format": src_fmt, "width": w, "height": h, "frames": n})


@router.post("/decode")
async def decode(file: UploadFile = File(...), max_side: int = Form(0)):
    """Turn an image the browser cannot open (TIFF, HEIC, some AVIF) into a PNG it can. First frame only."""
    data = await _read(file)
    return await run_in_threadpool(_decode, data, file.filename or "", max_side)


def _frames(data: bytes, name: str, bg: str) -> Response:
    img = _open(data, name)
    n = getattr(img, "n_frames", 1)
    if n > _MAX_FRAMES:
        raise HTTPException(413, f"This file has {n} frames; the limit is {_MAX_FRAMES}.")
    digits = len(str(n))
    durations = []
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
        for i, f in enumerate(ImageSequence.Iterator(img)):
            frame = f.convert("RGBA")
            durations.append(int(img.info.get("duration", 0) or 0))
            if bg not in ("", "transparent"):
                frame = _flatten(frame, bg)
            b = io.BytesIO()
            frame.save(b, "PNG", compress_level=6)
            z.writestr(f"frame-{str(i + 1).zfill(digits)}.png", b.getvalue())
        z.writestr("frames.json", json.dumps({"width": img.width, "height": img.height, "frames": n, "durations_ms": durations,
                                             "loop": img.info.get("loop", 0), "format": (img.format or "").lower()}))
    return _send(buf.getvalue(), "application/zip", {"frames": n, "width": img.width, "height": img.height,
                                                     "durations_ms": durations[:_MAX_FRAMES], "format": (img.format or "").lower()})


@router.post("/frames")
async def frames(file: UploadFile = File(...), background: str = Form("transparent")):
    """Every frame of an animated GIF, WebP, APNG or AVIF (or every page of a TIFF) as PNG files in a ZIP,
    each drawn as it appears on screen, with a frames.json holding the frame times."""
    data = await _read(file)
    return await run_in_threadpool(_frames, data, file.filename or "", background)
