"""Audio and video routes for Devvy Studio, built on ffmpeg and ffprobe.

Three ways in:

* Quick routes (`/inspect`, `/uploads/...`) answer straight away.
* `POST /jobs` starts any operation in the background and returns a job id.
  `GET /jobs/{id}` (or the server-sent events at `/jobs/{id}/events`) reports
  percent, speed and time left, read from ffmpeg's `-progress` output.
  `DELETE /jobs/{id}` kills ffmpeg, `GET /jobs/{id}/result` downloads the file.
* The older one-shot routes (`/video-trim`, `/audio-convert`, ...) still work.
  They run the same operation and block until it is done.

Uploads are written to disk in 1 MB chunks and never held in memory, are
limited to DEVVY_MEDIA_MAX_UPLOAD_MB (default 4096), and are checked with
ffprobe before any work starts. Finished jobs and idle uploads are removed
after DEVVY_MEDIA_JOB_TTL seconds (default 1800).

ffmpeg is always started with an argument list, never through a shell. Values
that end up inside a filter string are numbers we formatted ourselves or one
of a fixed set of choices; uploaded file names are never used on disk.
"""
import base64
import json
import math
import os
import platform
import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from typing import Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from starlette.background import BackgroundTask


def _env_int(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, default)))
    except ValueError:
        return default


TIMEOUT = _env_int("DEVVY_MEDIA_TIMEOUT", 3600)          # seconds for one ffmpeg run
MAX_UPLOAD_MB = _env_int("DEVVY_MEDIA_MAX_UPLOAD_MB", 4096)
JOB_TTL = _env_int("DEVVY_MEDIA_JOB_TTL", 1800)          # seconds a finished job or idle upload is kept
MAX_RUNNING = _env_int("DEVVY_MEDIA_MAX_JOBS", 4)        # jobs encoding at the same time
TARGET_TOLERANCE = 0.05                                 # a size-targeted encode further off than this is encoded again
_EXTRA_PATHS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]


def _limit_text() -> str:
    return f"{MAX_UPLOAD_MB / 1024:g} GB" if MAX_UPLOAD_MB >= 1024 else f"{MAX_UPLOAD_MB} MB"


def _too_large() -> HTTPException:
    return HTTPException(413, f"This upload is larger than the {_limit_text()} limit. "
                              "Trim or compress it first, or raise DEVVY_MEDIA_MAX_UPLOAD_MB on the backend.")


def _check_length(request: Request) -> None:
    """Refuse an oversized upload from its Content-Length, before the body is read."""
    try:
        length = int(request.headers.get("content-length") or 0)
    except ValueError:
        length = 0
    # A little slack for multipart boundaries and the other form fields.
    if length > MAX_UPLOAD_MB * 1024 * 1024 + 1024 * 1024:
        raise _too_large()


router = APIRouter(prefix="/media", dependencies=[Depends(_check_length)])

AUDIO_FORMATS = {
    # key: (file extension, mime, takes a bitrate)
    "mp3": ("mp3", "audio/mpeg", True),
    "m4a": ("m4a", "audio/mp4", True),
    "aac": ("aac", "audio/aac", True),
    "ogg": ("ogg", "audio/ogg", True),
    "opus": ("opus", "audio/ogg", True),
    "flac": ("flac", "audio/flac", False),
    "wav": ("wav", "audio/wav", False),
}
VIDEO_MIME = {"mp4": "video/mp4", "webm": "video/webm", "mov": "video/quicktime", "mkv": "video/x-matroska"}
X264_PRESETS = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"]
ANIM_MIME = {"gif": "image/gif", "webp": "image/webp", "apng": "image/apng"}
TEXT_SUBS = {"subrip", "srt", "ass", "ssa", "mov_text", "webvtt", "text"}
# What each container can hold without re-encoding.
COPY_OK = {
    "mp4": ({"h264", "hevc", "av1", "mpeg4", "vp9"}, {"aac", "mp3", "ac3", "eac3", "opus", "alac", "flac"}),
    "mov": ({"h264", "hevc", "prores", "mpeg4", "mjpeg", "dnxhd"}, {"aac", "alac", "mp3", "ac3", "pcm_s16le", "pcm_s24le"}),
    "webm": ({"vp8", "vp9", "av1"}, {"opus", "vorbis"}),
    "mkv": (None, None),  # anything
}


# ---------------------------------------------------------------- ffmpeg basics

def _tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        for d in _EXTRA_PATHS:
            cand = os.path.join(d, name)
            if os.access(cand, os.X_OK):
                path = cand
                break
    if not path:
        raise HTTPException(501, f"{name} is not installed on this computer. Install ffmpeg, then try again: Windows: winget install Gyan.FFmpeg · macOS: brew install ffmpeg · Linux: sudo apt install ffmpeg")
    return path


def _scrub(line: str) -> str:
    """Hide temp paths in error text shown to the user."""
    return re.sub(r"\S*devvy-(?:media|ocr)-\w+[/\\]", "", line)[:400]


def _fail_text(stderr: str, code: int) -> str:
    lines = [l for l in stderr.strip().splitlines() if l.strip()]
    tail = "\n".join(_scrub(l) for l in lines[-4:]) or f"ffmpeg exited with code {code}"
    return f"ffmpeg could not process this file:\n{tail}"


class _Cancelled(Exception):
    pass


class Runner:
    """Starts ffmpeg and waits for it. This plain one is used by the one-shot routes."""

    def run(self, args: List[str], timeout: int = TIMEOUT, duration: float = 0.0, span=(0.0, 1.0), capture: bool = False, stage: str = "") -> str:
        cmd = [_tool("ffmpeg"), "-hide_banner", "-loglevel", "info" if capture else "error", "-nostats", "-nostdin", "-y", *args]
        try:
            proc = subprocess.run(cmd, capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            raise HTTPException(504, f"ffmpeg did not finish within {max(1, timeout // 60)} minutes. Try a shorter clip or a faster preset.")
        err = proc.stderr.decode("utf-8", "replace")
        if proc.returncode != 0:
            raise HTTPException(400, _fail_text(_errors_only(err) if capture else err, proc.returncode))
        return err

    def tick(self, fraction: float, stage: str = "") -> None:
        pass

    def note(self, **extra) -> None:
        pass


def _errors_only(text: str) -> str:
    """With info-level logging the real error is among banner lines; keep the useful tail."""
    lines = [l for l in text.splitlines() if l.strip() and not l.startswith(("  ", "Input #", "Output #", "Stream mapping", "Press ["))]
    return "\n".join(lines[-4:])


@lru_cache(maxsize=None)
def _listing(flag: str) -> str:
    try:
        return subprocess.run([_tool("ffmpeg"), "-hide_banner", flag], capture_output=True, timeout=20).stdout.decode("utf-8", "replace")
    except Exception:
        return ""


def _has_filter(name: str) -> bool:
    return any(len(parts) > 1 and parts[1] == name for parts in (l.split() for l in _listing("-filters").splitlines()))


def _has_encoder(name: str) -> bool:
    return any(len(parts) > 1 and parts[1] == name for parts in (l.split() for l in _listing("-encoders").splitlines()))


def _probe(path: Path) -> dict:
    cmd = [_tool("ffprobe"), "-v", "error", "-show_format", "-show_streams", "-show_chapters", "-of", "json", str(path)]
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=60)
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "ffprobe took too long to read this file.")
    if proc.returncode != 0:
        raise HTTPException(400, "This file could not be read as audio or video.")
    try:
        info = json.loads(proc.stdout or b"{}")
    except ValueError:
        raise HTTPException(400, "This file could not be read as audio or video.")
    if not info.get("streams"):
        raise HTTPException(400, "No audio or video streams were found in this file.")
    return info


def _streams(info: dict, kind: str) -> List[dict]:
    return [s for s in info.get("streams", []) if s.get("codec_type") == kind and not s.get("disposition", {}).get("attached_pic")]


def _stream(info: dict, kind: str) -> Optional[dict]:
    found = _streams(info, kind)
    return found[0] if found else None


def _video(info: dict) -> dict:
    s = _stream(info, "video")
    if not s:
        raise HTTPException(400, "This file has no video track.")
    return s


def _audio(info: dict) -> dict:
    s = _stream(info, "audio")
    if not s:
        raise HTTPException(400, "This file has no audio track.")
    return s


def _length(info: dict) -> float:
    """Length in seconds, or 0 when the file does not say (some live recordings)."""
    for src in (info.get("format", {}), *(info.get("streams", []))):
        try:
            d = float(src.get("duration"))
            if d > 0:
                return d
        except (TypeError, ValueError):
            continue
    return 0.0


def _duration(info: dict) -> float:
    d = _length(info)
    if d <= 0:
        raise HTTPException(400, "The length of this file could not be worked out.")
    return d


def _rate(text) -> float:
    try:
        a, _, b = str(text or "").partition("/")
        v = float(a) / float(b) if b else float(a)
        return v if math.isfinite(v) and v > 0 else 0.0
    except (ValueError, ZeroDivisionError):
        return 0.0


def _fps(v: dict) -> float:
    return _rate(v.get("avg_frame_rate")) or _rate(v.get("r_frame_rate"))


def _rotation(v: dict) -> int:
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        try:
            rot = int(float(sd.get("rotation", 0)))
        except (TypeError, ValueError):
            pass
    return rot


def _dims(v: dict) -> tuple:
    """Displayed width and height, allowing for rotation metadata."""
    w, h = int(v.get("width") or 0), int(v.get("height") or 0)
    return (h, w) if abs(_rotation(v)) % 180 == 90 else (w, h)


@contextmanager
def _job():
    """A temp directory that is removed if the work raises."""
    tmp = Path(tempfile.mkdtemp(prefix="devvy-media-"))
    try:
        yield tmp
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise


def _ext(upload: UploadFile, fallback: str = "bin") -> str:
    m = re.search(r"\.([A-Za-z0-9]{1,5})$", upload.filename or "")
    return m.group(1).lower() if m else fallback


def _save(upload: UploadFile, tmp: Path, stem: str = "input") -> Path:
    """Copy an upload to disk a chunk at a time, enforcing the size limit."""
    dest = tmp / f"{stem}.{_ext(upload)}"
    size, limit = 0, MAX_UPLOAD_MB * 1024 * 1024
    with dest.open("wb") as out:
        while True:
            chunk = upload.file.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > limit:
                raise _too_large()
            out.write(chunk)
    if size == 0:
        raise HTTPException(400, "The uploaded file is empty.")
    return dest


def _send(path: Path, tmp: Path, filename: str, media_type: str) -> FileResponse:
    if not path.exists() or path.stat().st_size == 0:
        shutil.rmtree(tmp, ignore_errors=True)
        raise HTTPException(400, "ffmpeg produced no output for these settings.")
    return FileResponse(str(path), media_type=media_type, filename=filename,
                        background=BackgroundTask(shutil.rmtree, str(tmp), ignore_errors=True))


def _num(v, lo: float, hi: float, label: str) -> float:
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise HTTPException(400, f"{label} must be a number.")
    if not math.isfinite(v) or v < lo or v > hi:
        raise HTTPException(400, f"{label} must be between {lo:g} and {hi:g}.")
    return v


def _choice(v, allowed, label: str) -> str:
    v = str(v)
    if v not in allowed:
        raise HTTPException(400, f"{label} must be one of: {', '.join(allowed)}.")
    return v


def _pf(p: dict, key: str, default: float, lo: float, hi: float, label: str) -> float:
    v = p.get(key, default)
    return _num(default if v is None or v == "" else v, lo, hi, label)


def _pi(p: dict, key: str, default: int, lo: int, hi: int, label: str) -> int:
    return int(round(_pf(p, key, default, lo, hi, label)))


def _pc(p: dict, key: str, default: str, allowed, label: str) -> str:
    v = p.get(key, default)
    return _choice(default if v is None or v == "" else v, allowed, label)


def _pb(p: dict, key: str, default: bool = False) -> bool:
    v = p.get(key, default)
    if isinstance(v, str):
        return v.strip().lower() in ("1", "true", "yes", "on")
    return bool(v)


def _t(seconds: float) -> str:
    return f"{seconds:.3f}"


def _even(n: float) -> int:
    return max(2, int(round(n / 2)) * 2)


def _container(src: Path) -> str:
    """Keep the source's container when we can write it, otherwise use mp4."""
    e = src.suffix.lstrip(".").lower()
    return e if e in VIDEO_MIME else "mp4"


def _result(path: Path, media_type: str, **extra) -> dict:
    return {"path": path, "filename": path.name, "media_type": media_type, "extra": extra}


def _window(p: dict, total: float) -> tuple:
    """Optional start / end (seconds) for an operation. Returns (start, length or 0)."""
    start = _pf(p, "start", 0, 0, 1e6, "Start")
    end = _pf(p, "end", 0, 0, 1e6, "End")
    if end and end <= start:
        raise HTTPException(400, "End must be later than start.")
    if total and start >= total:
        raise HTTPException(400, f"Start is past the end of the file, which is {total:.2f} seconds long.")
    if not end:
        return start, 0.0
    return start, (min(end, total) if total else end) - start


def _atempo(factor: float) -> str:
    """atempo accepts 0.5 to 2 per instance on every ffmpeg version, so chain it."""
    parts = []
    while factor > 2.0:
        parts.append("atempo=2.0")
        factor /= 2.0
    while factor < 0.5:
        parts.append("atempo=0.5")
        factor /= 0.5
    parts.append(f"atempo={factor:.6f}")
    return ",".join(parts)


def _zip(files: List[Path], dest: Path) -> None:
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_STORED) as z:
        for f in files:
            z.write(f, f.name)


# ---------------------------------------------------------------- encoders

def _aac() -> str:
    """Apple's AAC encoder sounds better than ffmpeg's own at the same bitrate; use it where it exists."""
    return "aac_at" if _has_encoder("aac_at") else "aac"


def _aenc(fmt: str, bitrate=192, quality: str = "", depth=16) -> List[str]:
    """Audio encoder arguments. `quality` (best, high, medium, low) switches MP3 and Vorbis to true VBR."""
    _choice(fmt, AUDIO_FORMATS, "Format")
    q = _choice(quality or "", ["", "cbr", "best", "high", "medium", "low"], "Quality")
    q = "" if q == "cbr" else q
    depth = int(_choice(str(depth or 16), ["16", "24", "32"], "Bit depth"))
    kbps = int(_num(bitrate or 192, 6, 510, "Bitrate"))
    if fmt == "wav":
        return ["-c:a", {16: "pcm_s16le", 24: "pcm_s24le", 32: "pcm_f32le"}[depth]]
    if fmt == "flac":
        return ["-c:a", "flac", "-compression_level", "8", "-sample_fmt", "s16" if depth == 16 else "s32"] + ([] if depth == 16 else ["-bits_per_raw_sample", "24"])
    if fmt == "mp3":
        if q:
            return ["-c:a", "libmp3lame", "-q:a", {"best": "0", "high": "2", "medium": "4", "low": "6"}[q]]
        return ["-c:a", "libmp3lame", "-b:a", f"{min(320, max(32, kbps))}k"]
    if fmt == "ogg":
        if q:
            return ["-c:a", "libvorbis", "-q:a", {"best": "9", "high": "7", "medium": "5", "low": "3"}[q]]
        # Vorbis rejects some bitrate, sample rate and channel combinations, so use its quality scale.
        steps = [(64, 0), (80, 1), (96, 2), (112, 3), (128, 4), (160, 5), (192, 6), (224, 7), (256, 8), (320, 9)]
        return ["-c:a", "libvorbis", "-q:a", str(next((v for limit, v in steps if kbps <= limit), 9))]
    if fmt == "opus":
        return ["-c:a", "libopus", "-b:a", f"{min(510, kbps)}k", "-vbr", "on"]
    return ["-c:a", _aac(), "-b:a", f"{min(320, max(32, kbps))}k"]  # m4a and aac


def _aenc_p(p: dict) -> List[str]:
    return _aenc(str(p.get("format", "mp3")), p.get("bitrate", 192), str(p.get("quality", "") or ""), p.get("bit_depth", 16))


def _audio_out(tmp: Path, p: dict, stem: str = "output") -> Path:
    return tmp / f"{stem}.{AUDIO_FORMATS[_pc(p, 'format', 'mp3', AUDIO_FORMATS, 'Format')][0]}"


def _audio_mime(p: dict) -> str:
    return AUDIO_FORMATS[str(p.get("format", "mp3"))][1]


def video_encoders() -> Dict[str, bool]:
    """Which video codecs this ffmpeg can write. The app only offers these."""
    return {
        "h264": _has_encoder("libx264"), "h265": _has_encoder("libx265"), "vp9": _has_encoder("libvpx-vp9"),
        "av1": _has_encoder("libsvtav1") or _has_encoder("libaom-av1"),
        "h264_hw": _has_encoder("h264_videotoolbox"), "h265_hw": _has_encoder("hevc_videotoolbox"),
        "prores": _has_encoder("prores_ks"),
    }


def _need_codec(codec: str, hw: bool = False) -> None:
    have = video_encoders()
    names = {"h264": "H.264", "h265": "H.265", "vp9": "VP9", "av1": "AV1", "prores": "ProRes"}
    if hw:
        if not have.get(f"{codec}_hw"):
            raise HTTPException(400, f"This machine has no hardware encoder for {names.get(codec, codec)}. Turn hardware encoding off.")
    elif not have.get(codec):
        raise HTTPException(400, f"The ffmpeg on this machine cannot encode {names.get(codec, codec)}.")


def _effort(preset: str) -> int:
    """0 (fastest) to 4 (slowest) from an x264 preset name."""
    return {"ultrafast": 0, "superfast": 0, "veryfast": 0, "faster": 1, "fast": 1, "medium": 2, "slow": 3, "slower": 4, "veryslow": 4}[preset]


def _bpp_kbps(width: int, height: int, fps: float, crf: int) -> int:
    """A bitrate that gives roughly CRF-like quality, for encoders that only take a bitrate."""
    bpp = 0.1 * 2 ** ((23 - crf) / 6)
    return max(150, int(width * height * (fps or 30) * bpp / 1000))


def _vcodec(codec: str, crf: int = 23, preset: str = "medium", hw: bool = False, kbps: int = 0,
            two_pass: int = 0, passlog: str = "", size=(1280, 720, 30.0), av1: str = "") -> List[str]:
    """Video encoder arguments. `crf` is on the x264 scale and is translated for the other codecs.
    `kbps` > 0 switches to a bitrate target; `two_pass` is 1 or 2 for the passes of a two-pass encode."""
    _choice(preset, X264_PRESETS, "Preset")
    _need_codec(codec, hw)
    e = _effort(preset)
    if hw:
        enc = ["-c:v", "h264_videotoolbox" if codec == "h264" else "hevc_videotoolbox", "-allow_sw", "1", "-pix_fmt", "yuv420p"]
        if kbps:
            enc += ["-b:v", f"{kbps}k", "-maxrate", f"{kbps}k", "-bufsize", f"{kbps * 2}k"]
        elif platform.machine() == "arm64":
            enc += ["-q:v", str(int(min(100, max(1, round(106 - 2 * crf)))))]  # constant quality needs Apple silicon
        else:
            enc += ["-b:v", f"{_bpp_kbps(int(size[0]), int(size[1]), size[2], crf)}k"]
        return enc + (["-tag:v", "hvc1"] if codec == "h265" else [])
    if codec == "h264":
        enc = ["-c:v", "libx264", "-preset", preset, "-pix_fmt", "yuv420p"]
        if kbps:
            enc += ["-b:v", f"{kbps}k"] + (["-pass", str(two_pass), "-passlogfile", passlog] if two_pass else [])
        else:
            enc += ["-crf", str(crf)]
        return enc
    if codec == "h265":
        params = ["log-level=error"]
        enc = ["-c:v", "libx265", "-preset", preset, "-pix_fmt", "yuv420p", "-tag:v", "hvc1"]
        if kbps:
            enc += ["-b:v", f"{kbps}k"]
            if two_pass:
                params += [f"pass={two_pass}", f"stats={passlog}.x265"]
        else:
            enc += ["-crf", str(min(51, crf + 4))]
        return enc + ["-x265-params", ":".join(params)]
    if codec == "vp9":
        enc = ["-c:v", "libvpx-vp9", "-row-mt", "1", "-deadline", "good", "-cpu-used", str([5, 4, 2, 1, 0][e]), "-pix_fmt", "yuv420p"]
        if kbps:
            enc += ["-b:v", f"{kbps}k"] + (["-pass", str(two_pass), "-passlogfile", passlog] if two_pass else [])
        else:
            enc += ["-crf", str(min(63, int(round(crf * 1.35)))), "-b:v", "0"]
        return enc
    if codec == "av1":
        if av1 == "libaom-av1":  # asked for by name when a true two-pass AV1 encode is needed
            enc = ["-c:v", "libaom-av1", "-cpu-used", str([8, 8, 6, 5, 4][e]), "-row-mt", "1", "-pix_fmt", "yuv420p", "-b:v", f"{kbps}k"]
            return enc + (["-pass", str(two_pass), "-passlogfile", passlog] if two_pass else [])
        if _has_encoder("libsvtav1"):
            enc = ["-c:v", "libsvtav1", "-preset", str([11, 9, 7, 5, 3][e]), "-pix_fmt", "yuv420p", "-svtav1-params", "tune=0"]
            return enc + (["-b:v", f"{kbps}k"] if kbps else ["-crf", str(min(63, crf + 9))])
        enc = ["-c:v", "libaom-av1", "-cpu-used", str([8, 7, 6, 4, 3][e]), "-row-mt", "1", "-pix_fmt", "yuv420p"]
        return enc + (["-b:v", f"{kbps}k"] if kbps else ["-crf", str(min(63, crf + 9)), "-b:v", "0"])
    if codec == "prores":
        return ["-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0", "-pix_fmt", "yuv422p10le"]
    raise HTTPException(400, "Unknown video codec.")


def _venc(ext: str, crf: int = 20, preset: str = "medium") -> List[str]:
    """Video and audio encoder arguments that suit a container, for edits that must re-encode."""
    if ext == "webm":
        return [*_vcodec("vp9", crf, preset), "-c:a", "libopus", "-b:a", "128k"]
    args = [*_vcodec("h264", crf, preset), "-c:a", _aac(), "-b:a", "160k"]
    if ext in ("mp4", "mov"):
        args += ["-movflags", "+faststart"]
    return args


# ---------------------------------------------------------------- loudness

def _parse_ebur128(text: str) -> dict:
    """Pull the summary numbers out of the ebur128 filter's final report."""
    tail = text[text.rfind("Summary:"):] if "Summary:" in text else text

    def grab(pattern: str) -> Optional[float]:
        m = re.search(pattern, tail)
        try:
            v = float(m.group(1)) if m else None
        except ValueError:
            return None
        return v if v is not None and math.isfinite(v) else None

    return {"integrated_lufs": grab(r"\bI:\s*(-?[\d.]+|-?inf)\s*LUFS"), "range_lu": grab(r"\bLRA:\s*(-?[\d.]+)\s*LU\b"),
            "true_peak_dbtp": grab(r"\bPeak:\s*(-?[\d.]+|-?inf)\s*dBFS"), "threshold_lufs": grab(r"Threshold:\s*(-?[\d.]+)\s*LUFS")}


def measure_loudness(r: Runner, src: Path, span=(0.0, 1.0), duration: float = 0.0) -> dict:
    """EBU R128 integrated loudness, loudness range and true peak of the first audio track."""
    out = r.run(["-i", str(src), "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", os.devnull],
                capture=True, duration=duration, span=span, stage="Measuring loudness")
    return _parse_ebur128(out)


def _loudnorm_json(text: str) -> dict:
    start, end = text.rfind("{"), text.rfind("}")
    try:
        return json.loads(text[start:end + 1]) if 0 <= start < end else {}
    except ValueError:
        return {}


# ---------------------------------------------------------------- operations
#
# Each operation takes (runner, temp dir, source paths, probe results, params) and returns _result(...).
# Parameters arrive as JSON from /jobs or as form fields from the one-shot routes, so they are coerced here.

def _trim_in(p: dict, total: float) -> tuple:
    """Input-side arguments for an optional start / end, plus the length that will be processed."""
    start, length = _window(p, total)
    args = (["-ss", _t(start)] if start else []) + (["-t", _t(length)] if length else [])
    return args, (length or max(0.0, total - start))


def op_audio_convert(r, tmp, srcs, infos, p):
    info = infos[0]
    _audio(info)
    rate = _pc(p, "sample_rate", "0", ["0", "8000", "16000", "22050", "32000", "44100", "48000", "88200", "96000"], "Sample rate")
    channels = _pc(p, "channels", "0", ["0", "1", "2"], "Channels")
    seek, length = _trim_in(p, _length(info))
    args = [*seek, "-i", str(srcs[0]), "-vn", "-map", "0:a:0", *_aenc_p(p)]
    if rate != "0":
        args += ["-ar", rate]
    if channels != "0":
        args += ["-ac", channels]
    if _pc(p, "metadata", "keep", ["keep", "strip"], "Metadata") == "strip":
        args += ["-map_metadata", "-1"]
    out = _audio_out(tmp, p)
    r.run([*args, str(out)], duration=length, stage="Encoding")
    return _result(out, _audio_mime(p))


COPY_AUDIO_EXT = {"aac": ("m4a", "audio/mp4"), "alac": ("m4a", "audio/mp4"), "mp3": ("mp3", "audio/mpeg"), "opus": ("opus", "audio/ogg"),
                  "vorbis": ("ogg", "audio/ogg"), "flac": ("flac", "audio/flac"), "pcm_s16le": ("wav", "audio/wav"), "pcm_s24le": ("wav", "audio/wav")}


def op_extract_audio(r, tmp, srcs, infos, p):
    info = infos[0]
    tracks = _streams(info, "audio")
    if not tracks:
        raise HTTPException(400, "This video has no audio track.")
    track = _pi(p, "track", 1, 1, 64, "Audio track")
    if track > len(tracks):
        raise HTTPException(400, f"This file has {len(tracks)} audio track(s); track {track} does not exist.")
    seek, length = _trim_in(p, _length(info))
    base = [*seek, "-i", str(srcs[0]), "-vn", "-map", f"0:a:{track - 1}"]
    if str(p.get("format", "mp3")) == "copy":
        codec = tracks[track - 1].get("codec_name", "")
        ext, mime = COPY_AUDIO_EXT.get(codec, ("mka", "audio/x-matroska"))
        out = tmp / f"audio.{ext}"
        r.run([*base, "-c:a", "copy", str(out)], duration=length, stage="Copying the audio track")
        return _result(out, mime, copied=True, codec=codec)
    out = _audio_out(tmp, p, "audio")
    r.run([*base, *_aenc_p(p), str(out)], duration=length, stage="Encoding")
    return _result(out, _audio_mime(p), copied=False)


def op_audio_stretch(r, tmp, srcs, infos, p):
    """Change tempo and pitch independently. Uses Rubber Band when ffmpeg has it."""
    info = infos[0]
    audio = _audio(info)
    tempo = _pf(p, "tempo", 1, 0.25, 4, "Tempo")
    semitones = _pf(p, "semitones", 0, -24, 24, "Semitones")
    formant = _pb(p, "formant", False)
    engine = _pc(p, "engine", "auto", ["auto", "rubberband", "basic"], "Engine")
    ratio = 2 ** (semitones / 12)
    try:
        rate = int(audio.get("sample_rate") or 44100)
    except ValueError:
        rate = 44100
    total = _length(info)
    start, length = _window(p, total)
    preview = _pf(p, "preview_seconds", 0, 0, 120, "Preview length")
    if preview:
        length = min(preview, length or preview)
    seek = (["-ss", _t(start)] if start else []) + (["-t", _t(length)] if length else [])
    use_rb = engine != "basic" and _has_filter("rubberband")
    if engine == "rubberband" and not use_rb:
        raise HTTPException(400, "The ffmpeg on this machine was built without Rubber Band.")
    if tempo == 1 and semitones == 0:
        af = "anull"
    elif use_rb:
        af = (f"rubberband=tempo={tempo:.6f}:pitch={ratio:.6f}:pitchq=quality:channels=together"
              f":formant={'preserved' if formant else 'shifted'}:transients={_pc(p, 'transients', 'crisp', ['crisp', 'mixed', 'smooth'], 'Transients')}")
    else:
        # Resample trick: play faster or slower to move the pitch, then restore the length.
        parts = ([f"asetrate={int(round(rate * ratio))}", f"aresample={rate}", _atempo(tempo / ratio)] if semitones else [_atempo(tempo)])
        af = ",".join(parts)
    out = _audio_out(tmp, p)
    span = (length or max(0.0, total - start)) / tempo
    r.run([*seek, "-i", str(srcs[0]), "-vn", "-map", "0:a:0", "-af", af, *_aenc_p(p), str(out)], duration=span, stage="Stretching")
    return _result(out, _audio_mime(p), engine="rubberband" if use_rb else "basic", formant_preserved=bool(use_rb and formant), preview=bool(preview))


def op_audio_normalize(r, tmp, srcs, infos, p):
    """EBU R128 loudness normalisation (two-pass loudnorm) or plain peak normalisation."""
    info = infos[0]
    audio = _audio(info)
    mode = _pc(p, "mode", "loudness", ["loudness", "peak"], "Mode")
    total = _length(info)
    try:
        rate = int(audio.get("sample_rate") or 48000)
    except ValueError:
        rate = 48000
    out = _audio_out(tmp, p)
    src = ["-i", str(srcs[0]), "-vn", "-map", "0:a:0"]
    before = measure_loudness(r, srcs[0], span=(0.0, 0.2), duration=total)
    if before.get("integrated_lufs") is None and mode == "loudness":
        raise HTTPException(400, "This audio is silent (or too short to measure), so there is nothing to normalise.")
    extra = {"mode": mode, "before": before}
    if mode == "peak":
        target = _pf(p, "target_peak", -1, -30, 0, "Target peak")
        peak = before.get("true_peak_dbtp")
        if peak is None:
            raise HTTPException(400, "This audio is silent, so there is nothing to normalise.")
        gain = target - peak
        r.run([*src, "-af", f"volume={gain:.3f}dB", *_aenc_p(p), str(out)], duration=total, span=(0.2, 0.85), stage="Applying gain")
        extra.update(gain_db=round(gain, 2), method="gain")
    else:
        i = _pf(p, "target_lufs", -16, -70, -5, "Target loudness")
        tp = _pf(p, "true_peak", -1.5, -9, 0, "True peak limit")
        lra = _pf(p, "lra", 11, 1, 50, "Loudness range")
        if _pb(p, "keep_dynamics", True) and before.get("range_lu"):
            # loudnorm only applies one steady gain when the target range is at least the measured one;
            # otherwise it compresses. Widening the target keeps the original dynamics.
            lra = min(50.0, max(lra, math.ceil(before["range_lu"]) + 1.0))
        base = f"loudnorm=I={i:.2f}:TP={tp:.2f}:LRA={lra:.2f}"
        m = _loudnorm_json(r.run([*src, "-af", f"{base}:print_format=json", "-f", "null", os.devnull], capture=True, duration=total, span=(0.2, 0.45), stage="Analysing (pass 1 of 2)"))
        try:
            vals = {k: float(m[k]) for k in ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")}
            ok = all(math.isfinite(v) for v in vals.values())
        except (KeyError, ValueError, TypeError):
            ok = False
        if not ok:
            raise HTTPException(400, "The loudness of this audio could not be measured. It may be silent.")
        second = (f"{base}:measured_I={vals['input_i']:.2f}:measured_TP={vals['input_tp']:.2f}:measured_LRA={vals['input_lra']:.2f}"
                  f":measured_thresh={vals['input_thresh']:.2f}:offset={vals['target_offset']:.2f}:linear=true:print_format=json")
        # loudnorm works at 192 kHz inside, so bring the result back to the source rate.
        log = r.run([*src, "-af", second, "-ar", str(rate), *_aenc_p(p), str(out)], capture=True, duration=total, span=(0.45, 0.85), stage="Normalising (pass 2 of 2)")
        kind = str(_loudnorm_json(log).get("normalization_type", "")).lower()
        extra.update(target_lufs=i, true_peak_limit=tp, method=kind or "linear", gain_db=round(i - vals["input_i"], 2))
    extra["after"] = measure_loudness(r, out, span=(0.85, 1.0), duration=total)
    return _result(out, _audio_mime(p), **extra)


def op_mute_video(r, tmp, srcs, infos, p):
    _video(infos[0])
    ext = _container(srcs[0])
    out = tmp / f"muted.{ext}"
    r.run(["-i", str(srcs[0]), "-map", "0:v", "-c:v", "copy", "-an", str(out)], duration=_length(infos[0]), stage="Copying the picture")
    return _result(out, VIDEO_MIME[ext])


def _sub_plan(info: dict, fmt: str, choice: str, notes: List[str]) -> List[str]:
    subs = _streams(info, "subtitle")
    if choice == "none" or not subs:
        return ["-sn"]
    picked = list(range(len(subs))) if choice == "all" else [int(choice) - 1]
    if picked[0] >= len(subs):
        raise HTTPException(400, f"This file has {len(subs)} subtitle track(s); track {choice} does not exist.")
    maps, kept = [], 0
    for k in picked:
        text = subs[k].get("codec_name") in TEXT_SUBS
        if fmt != "mkv" and not text:
            notes.append(f"Subtitle track {k + 1} is picture-based ({subs[k].get('codec_name')}) and only fits in MKV, so it was left out.")
            continue
        maps += ["-map", f"0:s:{k}"]
        kept += 1
    if not kept:
        return ["-sn"]
    return [*maps, "-c:s", {"mp4": "mov_text", "mov": "mov_text", "webm": "webvtt", "mkv": "copy"}[fmt]]


def op_video_convert(r, tmp, srcs, infos, p):
    """Change container and codecs. Streams that already suit the new container are copied, not re-encoded."""
    info = infos[0]
    v = _video(info)
    fmt = _pc(p, "format", "mp4", VIDEO_MIME, "Format")
    vcodec = _pc(p, "codec", "auto", ["auto", "copy", "h264", "h265", "vp9", "av1", "prores"], "Video codec")
    acodec = _pc(p, "audio_codec", "auto", ["auto", "copy", "aac", "opus", "mp3", "flac", "pcm", "none"], "Audio codec")
    step = {"high": 0, "medium": 1, "low": 2}[_pc(p, "quality", "medium", ["high", "medium", "low"], "Quality")]
    preset = _pc(p, "preset", "medium", X264_PRESETS, "Preset")
    hw = _pb(p, "hardware", False)
    height = _pi(p, "max_height", 0, 0, 4320, "Maximum height")
    fps = _pf(p, "fps", 0, 0, 240, "Frame rate")
    a_choice = str(p.get("audio_track", "first") or "first")
    s_choice = str(p.get("subtitles", "none") or "none")
    meta = _pc(p, "metadata", "keep", ["keep", "strip"], "Metadata")
    a_kbps = _pi(p, "audio_kbps", 160, 32, 512, "Audio bitrate")
    total = _length(info)
    seek, length = _trim_in(p, total)
    trimmed = bool(seek)
    notes: List[str] = []
    vok, aok = COPY_OK[fmt]
    src_v = v.get("codec_name", "")
    sw, sh = _dims(v)
    scale = bool(height and sh > height)

    # --- video
    if fmt == "webm" and vcodec in ("h264", "h265", "prores"):
        raise HTTPException(400, "WebM files need VP9 or AV1 video. Choose one of those, or Automatic.")
    if fmt == "mov" and vcodec in ("vp9", "av1"):
        raise HTTPException(400, "MOV files do not carry VP9 or AV1 well. Choose H.264, H.265 or ProRes.")
    if vcodec == "prores" and fmt not in ("mov", "mkv"):
        raise HTTPException(400, "ProRes needs a MOV or MKV file.")
    if vcodec == "auto":
        can_copy = (vok is None or src_v in vok) and not scale and not fps and not trimmed
        vcodec = "copy" if can_copy else ("vp9" if fmt == "webm" else "h264")
    if vcodec == "copy":
        if vok is not None and src_v not in vok:
            raise HTTPException(400, f"The {src_v or 'source'} video cannot be copied into a {fmt.upper()} file. Choose a codec to re-encode it.")
        if scale or fps:
            notes.append("Resizing and frame-rate changes need a re-encode, so they were skipped while copying.")
        if trimmed:
            notes.append("The video was copied, so the cut starts at the nearest keyframe before the chosen start.")
        venc = ["-c:v", "copy"] + (["-tag:v", "hvc1"] if src_v == "hevc" and fmt in ("mp4", "mov") else [])
        vf: List[str] = []
        video_note = f"copied ({src_v})"
    else:
        crf = [18, 23, 28][step]
        out_h = min(sh, height) if scale else sh
        venc = _vcodec(vcodec, crf, preset, hw=hw and vcodec in ("h264", "h265"), size=(sw * out_h / max(1, sh), out_h, fps or _fps(v)))
        filters = ([f"scale=-2:{_even(height)}:flags=lanczos"] if scale else []) + ([f"fps={fps:.3f}"] if fps else [])
        vf = ["-vf", ",".join(filters)] if filters else []
        video_note = f"re-encoded to {vcodec}" + (" (hardware)" if hw and vcodec in ("h264", "h265") else "")

    # --- audio
    tracks = _streams(info, "audio")
    amap: List[str] = []
    audio_note = "none"
    if acodec == "none" or a_choice == "none" or not tracks:
        aenc = ["-an"]
    else:
        if a_choice == "all":
            picked = list(range(len(tracks)))
        elif a_choice == "first":
            picked = [0]
        else:
            k = int(_num(a_choice, 1, 64, "Audio track")) - 1
            if k >= len(tracks):
                raise HTTPException(400, f"This file has {len(tracks)} audio track(s); track {k + 1} does not exist.")
            picked = [k]
        for k in picked:
            amap += ["-map", f"0:a:{k}"]
        src_codecs = {tracks[k].get("codec_name", "") for k in picked}
        if acodec == "auto":
            if aok is None or src_codecs <= aok:
                acodec = "copy"
            else:
                acodec = "opus" if fmt == "webm" else "pcm" if vcodec == "prores" else "aac"
        if acodec == "copy":
            if aok is not None and not src_codecs <= aok:
                raise HTTPException(400, f"The {', '.join(sorted(src_codecs))} audio cannot be copied into a {fmt.upper()} file. Choose an audio codec to re-encode it.")
            aenc = ["-c:a", "copy"]
            audio_note = f"copied ({', '.join(sorted(src_codecs))})"
        else:
            if fmt == "webm" and acodec != "opus":
                raise HTTPException(400, "WebM files need Opus audio.")
            if fmt in ("mp4", "webm") and acodec == "pcm":
                raise HTTPException(400, "Uncompressed audio needs a MOV or MKV file.")
            if fmt == "mov" and acodec in ("opus", "flac"):
                raise HTTPException(400, "MOV files do not carry Opus or FLAC audio well. Choose AAC or uncompressed.")
            aenc = {"aac": ["-c:a", _aac(), "-b:a", f"{min(320, a_kbps)}k"], "opus": ["-c:a", "libopus", "-b:a", f"{a_kbps}k"],
                    "mp3": ["-c:a", "libmp3lame", "-b:a", f"{min(320, a_kbps)}k"], "flac": ["-c:a", "flac"], "pcm": ["-c:a", "pcm_s16le"]}[acodec]
            audio_note = f"re-encoded to {acodec}"

    smap = _sub_plan(info, fmt, _choice(s_choice, ["none", "all", *[str(n) for n in range(1, 33)]], "Subtitles"), notes)
    tail = ["-map_metadata", "-1", "-map_chapters", "-1"] if meta == "strip" else ["-map_metadata", "0"]
    if fmt in ("mp4", "mov"):
        tail += ["-movflags", "+faststart"]
    out = tmp / f"output.{fmt}"
    remuxed = vcodec == "copy" and not audio_note.startswith("re-encoded")
    r.run([*seek, "-i", str(srcs[0]), "-map", "0:v:0", *amap, *smap, *vf, *venc, *aenc, *tail, str(out)], duration=length,
          stage="Copying streams" if remuxed else "Encoding")
    return _result(out, VIDEO_MIME[fmt], video=video_note, audio=audio_note, notes=notes, remuxed=remuxed)


def _sample_bitrate(r, src: Path, tmp: Path, total: float, vf: List[str], venc: List[str], span) -> float:
    """Encode three short samples and return the average video bits per second, to estimate the final size."""
    take = 2.0
    points = [total * f for f in (0.2, 0.5, 0.8)]
    bits = secs = 0.0
    for k, at in enumerate(points):
        part = tmp / f"sample{k}.mkv"
        lo = span[0] + (span[1] - span[0]) * k / len(points)
        hi = span[0] + (span[1] - span[0]) * (k + 1) / len(points)
        try:
            r.run(["-ss", _t(max(0.0, at - take / 2)), "-t", _t(take), "-i", str(src), "-map", "0:v:0", *vf, *venc, "-an", "-f", "matroska", str(part)],
                  duration=take, span=(lo, hi), stage="Estimating the size", timeout=300)
        except HTTPException:
            continue
        if part.exists():
            bits += part.stat().st_size * 8
            secs += take
            part.unlink()
    return bits / secs if secs else 0.0


def op_video_compress(r, tmp, srcs, infos, p):
    """Shrink a video at a chosen quality, or to land near a target size."""
    info = infos[0]
    v = _video(info)
    codec = _pc(p, "codec", "h264", ["h264", "h265", "vp9", "av1"], "Codec")
    hw = _pb(p, "hardware", False) and codec in ("h264", "h265")
    crf = _pi(p, "crf", 28, 0, 51, "CRF")
    preset = _pc(p, "preset", "medium", X264_PRESETS, "Preset")
    target_mb = _pf(p, "target_mb", 0, 0, 100000, "Target size")
    max_height = _pi(p, "max_height", 0, 0, 4320, "Maximum height")
    fps = _pf(p, "fps", 0, 0, 240, "Frame rate")
    audio_kbps = _pi(p, "audio_kbps", 128, 0, 320, "Audio bitrate")
    two_pass = _pb(p, "two_pass", True)
    total = _duration(info)
    has_audio = _stream(info, "audio") is not None and audio_kbps > 0
    sw, sh = _dims(v)
    out_h = min(sh, max_height) if max_height else sh
    out_w = sw * out_h / max(1, sh)
    size = (out_w, out_h, fps or _fps(v))
    filters = ([f"scale=-2:'min({int(max_height)},ih)':flags=lanczos"] if max_height else []) + ([f"fps={fps:.3f}"] if fps else [])
    vf = ["-vf", ",".join(filters)] if filters else []
    ext = "webm" if codec == "vp9" else "mp4"
    audio = (["-c:a", "libopus", "-b:a", f"{audio_kbps}k"] if ext == "webm" else ["-c:a", _aac(), "-b:a", f"{audio_kbps}k"]) if has_audio else ["-an"]
    tail = ["-movflags", "+faststart"] if ext == "mp4" else []
    common = ["-i", str(srcs[0]), "-map", "0:v:0", *vf]
    out = tmp / f"compressed.{ext}"
    source_bytes = srcs[0].stat().st_size
    audio_bytes = audio_kbps * 1000 / 8 * total if has_audio else 0
    extra = {"codec": codec, "hardware": hw, "source_bytes": source_bytes, "duration": round(total, 3)}
    if target_mb > 0:
        if total <= 0:
            raise HTTPException(400, "The length of this video could not be read, so a target size cannot be worked out.")
        target_bytes = int(target_mb * 1024 * 1024)
        total_kbps = target_mb * 8 * 1024 / total
        video_kbps = int(total_kbps * 0.97 - (audio_kbps if has_audio else 0))
        if video_kbps < 40:
            raise HTTPException(400, "That target size is too small for a video of this length. Choose a larger size, a lower audio bitrate, or trim the video first.")
        extra.update(estimated_bytes=target_bytes, target_bytes=target_bytes, video_kbps=video_kbps)
        r.note(**extra)
        log = str(tmp / "pass")
        notes: List[str] = []

        def single(kbps: int, use_hw: bool, span, stage: str) -> int:
            r.run([*common, "-map", "0:a:0?", *_vcodec(codec, crf, preset, hw=use_hw, kbps=kbps, size=size), *audio, *tail, str(out)], duration=total, span=span, stage=stage)
            return out.stat().st_size

        def first_pass(kbps: int, span, soft: str = "") -> None:
            r.run([*common, *_vcodec(codec, crf, preset, kbps=kbps, two_pass=1, passlog=log, size=size, av1=soft), "-an", "-f", "null", os.devnull],
                  duration=total, span=span, stage="Analysing (pass 1 of 2)")

        def second_pass(kbps: int, span, soft: str = "", stage: str = "Encoding (pass 2 of 2)") -> int:
            r.run([*common, "-map", "0:a:0?", *_vcodec(codec, crf, preset, kbps=kbps, two_pass=2, passlog=log, size=size, av1=soft), *audio, *tail, str(out)],
                  duration=total, span=span, stage=stage)
            return out.stat().st_size

        def miss(size_now: int) -> float:
            return (size_now - target_bytes) / target_bytes

        # AV1 two-pass needs libaom; SVT-AV1 through ffmpeg encodes in one pass whatever it is asked.
        av1_two = "libaom-av1" if codec == "av1" and _has_encoder("libaom-av1") else ""
        can_two = two_pass and not hw and codec != "av1"
        two_log = False
        if can_two:
            first_pass(video_kbps, (0.0, 0.40))
            final = second_pass(video_kbps, (0.40, 0.88))
            passes, two_log = 2, True
        else:
            final = single(video_kbps, hw, (0.0, 0.55), "Encoding")
            passes = 1
            first_miss = miss(final)
            software_two = codec in ("h264", "h265", "vp9") or bool(av1_two)
            if abs(first_miss) > TARGET_TOLERANCE and software_two:
                # A one-pass encode (hardware, AV1, or two-pass switched off) missed: use the software two-pass encoder instead.
                what = "hardware encoder" if hw else "one-pass AV1 encode" if codec == "av1" else "one-pass encode"
                notes.append(f"The {what} came out {abs(first_miss) * 100:.1f}% {'over' if first_miss > 0 else 'under'} the target, so the video was encoded again with the software two-pass encoder.")
                extra["fallback"] = "Software two-pass, after a one-pass result missed the target"
                hw = False
                extra["hardware"] = False
                first_pass(video_kbps, (0.55, 0.70), av1_two)
                final = second_pass(video_kbps, (0.70, 0.90), av1_two)
                passes, two_log = 2, True
        # Even two-pass overshoots at very low bitrates, where every frame has a minimum cost, and a one-pass corrected
        # encode can land short. Correct the bitrate by how far off the result is and encode again (pass 2 only, reusing
        # the analysis) until the file is within the tolerance. Twice at most: each correction is a whole encode.
        kbps = video_kbps
        for attempt in range(2):
            off = miss(final)
            if abs(off) <= TARGET_TOLERANCE:
                break
            video_bytes = max(1.0, final - audio_bytes)
            wanted = max(1.0, target_bytes * 0.98 - audio_bytes)
            corrected = max(40, min(int(kbps * 1.6), int(kbps * wanted / video_bytes)))
            if corrected == kbps:
                break
            notes.append(f"The result was {abs(off) * 100:.1f}% {'over' if off > 0 else 'under'} the target, so it was encoded again at {corrected} kbps instead of {kbps} kbps.")
            before, kbps = final, corrected
            span = (0.90 + 0.05 * attempt, 0.95 + 0.05 * attempt)
            final = second_pass(kbps, span, av1_two, "Encoding again to fit the size") if two_log else single(kbps, hw, span, "Encoding again to fit the size")
            if off < 0 and final <= before:
                break  # more bits did not make it bigger: the picture is already as good as this encoder makes it
        final_miss = miss(final)
        if final_miss > TARGET_TOLERANCE:
            notes.append("The file is still over the target: at this resolution and length the encoder cannot go lower. Reduce the resolution or frame rate, shorten the video, or raise the target.")
        elif final_miss < -TARGET_TOLERANCE:
            notes.append("The file is smaller than the target because the picture needs no more data than this at these settings.")
        extra.update(passes=passes, video_kbps=kbps, miss_percent=round(final_miss * 100, 1), notes=notes,
                     pass_note=("Two-pass" if passes == 2 else "Single pass") + (", bitrate corrected after a first result" if kbps != video_kbps else ""))
    else:
        venc = _vcodec(codec, crf, preset, hw=hw, size=size)
        start = 0.0
        if total >= 12:
            bps = _sample_bitrate(r, srcs[0], tmp, total, vf, venc, (0.0, 0.08))
            if bps:
                extra["estimated_bytes"] = int(bps * total / 8 + audio_bytes)
                r.note(**extra)
            start = 0.08
        r.run([*common, "-map", "0:a:0?", *venc, *audio, *tail, str(out)], duration=total, span=(start, 1.0), stage="Encoding")
    final = out.stat().st_size if out.exists() else 0
    extra.update(final_bytes=final, saved_percent=round((1 - final / source_bytes) * 100, 1) if source_bytes else 0, width=_even(out_w), height=_even(out_h))
    return _result(out, VIDEO_MIME[ext], **extra)


def op_video_trim(r, tmp, srcs, infos, p):
    """Keep the part between start and end. end = 0 means "to the end"."""
    info = infos[0]
    mode = _pc(p, "mode", "precise", ["precise", "fast"], "Mode")
    total = _length(info)
    seek, length = _trim_in(p, total)
    ext = _container(srcs[0])
    out = tmp / f"trimmed.{ext}"
    if mode == "fast":
        # Stream copy: instant, but the cut lands on the nearest keyframe before the start.
        r.run([*seek, "-i", str(srcs[0]), "-map", "0", "-c", "copy", "-avoid_negative_ts", "make_zero", str(out)], duration=length, stage="Copying streams")
    else:
        _video(info)
        r.run([*seek, "-i", str(srcs[0]), "-map", "0:v:0", "-map", "0:a:0?", *_venc(ext, _pi(p, "crf", 18, 0, 51, "CRF")), str(out)], duration=length, stage="Encoding")
    return _result(out, VIDEO_MIME[ext], mode=mode, length=round(length, 3))


def _filter_video(r, tmp, srcs, infos, p, name: str, vf: str, audio_filter: str = "", drop_audio: bool = False, out_length: float = 0.0):
    """Shared body for single-filter video edits."""
    info = infos[0]
    _video(info)
    ext = _container(srcs[0])
    seek, length = _trim_in(p, _length(info))
    args = [*seek, "-i", str(srcs[0]), "-map", "0:v:0", "-vf", vf]
    enc = _venc(ext, _pi(p, "crf", 20, 0, 51, "CRF"))
    if drop_audio:
        args += ["-an"]
        cut = enc.index("-c:a")
        enc = enc[:cut] + enc[cut + 4:]
    else:
        args += ["-map", "0:a:0?"]
        if audio_filter and _stream(info, "audio"):
            args += ["-af", audio_filter]
    out = tmp / f"{name}.{ext}"
    r.run([*args, *enc, str(out)], duration=out_length or length, stage="Encoding")
    return _result(out, VIDEO_MIME[ext])


def op_video_crop(r, tmp, srcs, infos, p):
    width = _pi(p, "width", 0, 2, 16384, "Width")
    height = _pi(p, "height", 0, 2, 16384, "Height")
    x = _pi(p, "x", 0, 0, 16384, "Left offset")
    y = _pi(p, "y", 0, 0, 16384, "Top offset")
    sw, sh = _dims(_video(infos[0]))
    if x + width > sw or y + height > sh:
        raise HTTPException(400, f"The crop area does not fit. The video is {sw} x {sh} pixels; the area ends at {x + width} x {y + height}.")
    w, h = _even(width), _even(height)
    if w > width and x + w > sw:
        w -= 2
    if h > height and y + h > sh:
        h -= 2
    res = _filter_video(r, tmp, srcs, infos, p, "cropped", f"crop={w}:{h}:{x}:{y}")
    res["extra"].update(width=w, height=h, x=x, y=y)
    return res


def op_video_resize(r, tmp, srcs, infos, p):
    """Scale to a size. Leave one side at 0 to keep the shape."""
    width = _pi(p, "width", 0, 0, 8192, "Width")
    height = _pi(p, "height", 0, 0, 8192, "Height")
    if not width and not height:
        raise HTTPException(400, "Enter a width, a height, or both.")
    w = str(_even(width)) if width else "-2"
    h = str(_even(height)) if height else "-2"
    return _filter_video(r, tmp, srcs, infos, p, "resized", f"scale={w}:{h}:flags=lanczos,setsar=1")


def op_video_rotate(r, tmp, srcs, infos, p):
    filters = {"90": "transpose=1", "180": "hflip,vflip", "270": "transpose=2", "flip-h": "hflip", "flip-v": "vflip"}
    rotation = _pc(p, "rotation", "90", filters, "Rotation")
    ext = _container(srcs[0])
    if _pb(p, "lossless", False) and rotation in ("90", "180", "270") and ext in ("mp4", "mov"):
        # Rewrite the display rotation flag only: instant, no quality loss. Players turn the picture on playback.
        v = _video(infos[0])
        turn = (_rotation(v) - int(rotation)) % 360  # the flag counts anticlockwise
        turn = turn - 360 if turn > 180 else turn
        out = tmp / f"rotated.{ext}"
        r.run(["-display_rotation:v:0", str(turn), "-i", str(srcs[0]), "-map", "0", "-c", "copy", str(out)], duration=_length(infos[0]), stage="Rewriting the rotation flag")
        return _result(out, VIDEO_MIME[ext], lossless=True)
    res = _filter_video(r, tmp, srcs, infos, p, "rotated", filters[rotation])
    res["extra"]["lossless"] = False
    return res


def op_video_speed(r, tmp, srcs, infos, p):
    """Faster or slower playback. Audio keeps its pitch."""
    f = _pf(p, "speed", 2, 0.25, 4, "Speed")
    audio = f"rubberband=tempo={f:.6f}:pitchq=quality" if _has_filter("rubberband") else _atempo(f)
    return _filter_video(r, tmp, srcs, infos, p, "speed", f"setpts=PTS/{f:.6f}", audio_filter=audio,
                         drop_audio=not _pb(p, "keep_audio", True), out_length=_length(infos[0]) / f)


DITHERS = {"bayer": "bayer", "floyd_steinberg": "floyd_steinberg", "sierra2_4a": "sierra2_4a", "sierra2": "sierra2", "none": "none"}


def _palette_filters(p: dict) -> tuple:
    colors = _pi(p, "colors", 256, 2, 256, "Colours")
    stats = _pc(p, "palette", "diff", ["full", "diff", "single"], "Palette")
    dither = _pc(p, "dither", "sierra2_4a", DITHERS, "Dithering")
    use = f"paletteuse=dither={dither}" + (f":bayer_scale={_pi(p, 'bayer_scale', 3, 0, 5, 'Bayer scale')}" if dither == "bayer" else "")
    use += ":new=1" if stats == "single" else ":diff_mode=rectangle"
    return f"palettegen=max_colors={colors}:stats_mode={stats}", use, stats


def _anim_encode(r, tmp: Path, inputs: List[str], pre: str, fmt: str, p: dict, out: Path, duration: float, span=(0.0, 1.0)) -> None:
    """Write an animated GIF, WebP or APNG from the frames `pre` produces."""
    loops = _pi(p, "loop_count", 0, 0, 1000, "Loop count")  # 0 = forever, 1 = play once, n = play n times
    if "loop" in p and "loop_count" not in p:
        loops = 0 if _pb(p, "loop", True) else 1
    if fmt == "gif":
        gen, use, stats = _palette_filters(p)
        loop = ["-loop", "0" if loops == 0 else "-1" if loops == 1 else str(loops - 1)]
        if stats == "single":
            r.run([*inputs, "-filter_complex", f"{pre},split[a][b];[a]{gen}[p];[b][p]{use}", *loop, str(out)], duration=duration, span=span, stage="Encoding GIF")
            return
        palette = tmp / f"palette-{out.stem}.png"
        mid = span[0] + (span[1] - span[0]) * 0.3
        r.run([*inputs, "-filter_complex", f"{pre},{gen}", "-frames:v", "1", "-update", "1", str(palette)], span=(span[0], mid), stage="Building the colour palette")
        r.run([*inputs, "-i", str(palette), "-filter_complex", f"{pre}[x];[x][{len([a for a in inputs if a == '-i'])}:v]{use}", *loop, str(out)],
              duration=duration, span=(mid, span[1]), stage="Encoding GIF")
    elif fmt == "webp":
        if not _has_encoder("libwebp_anim") and not _has_encoder("libwebp"):
            raise HTTPException(400, "The ffmpeg on this machine cannot write WebP.")
        lossless = _pb(p, "lossless", False)
        r.run([*inputs, "-filter_complex", pre, "-c:v", "libwebp_anim" if _has_encoder("libwebp_anim") else "libwebp", "-lossless", "1" if lossless else "0",
               "-quality", str(_pi(p, "quality", 75, 0, 100, "Quality")), "-compression_level", "4", "-loop", str(loops), "-an", str(out)],
              duration=duration, span=span, stage="Encoding WebP")
    else:
        r.run([*inputs, "-filter_complex", pre, "-c:v", "apng", "-plays", str(loops), "-pred", "mixed", "-f", "apng", "-an", str(out)],
              duration=duration, span=span, stage="Encoding APNG")


def op_video_to_gif(r, tmp, srcs, infos, p):
    info = infos[0]
    v = _video(info)
    fmt = _pc(p, "format", "gif", ANIM_MIME, "Format")
    fps = _pf(p, "fps", 12, 1, 50, "Frame rate")
    width = _pi(p, "width", 480, 0, 4000, "Width")
    start = _pf(p, "start", 0, 0, 1e6, "Start")
    duration = _pf(p, "duration", 0, 0, 600, "Length")
    if not duration and p.get("end"):
        end = _pf(p, "end", 0, 0, 1e6, "End")
        if end <= start:
            raise HTTPException(400, "End must be later than start.")
        duration = end - start
    total = _length(info)
    if total and start >= total:
        raise HTTPException(400, f"Start is past the end of the video, which is {total:.2f} seconds long.")
    length = min(duration, total - start) if duration and total else duration or max(0.0, total - start)
    if length > 600:
        raise HTTPException(400, "Animations are limited to 10 minutes. Set a shorter length.")
    crop = ""
    if p.get("crop_w") and p.get("crop_h"):
        crop = f",crop={_even(_pi(p, 'crop_w', 0, 2, 16384, 'Crop width'))}:{_even(_pi(p, 'crop_h', 0, 2, 16384, 'Crop height'))}:{_pi(p, 'crop_x', 0, 0, 16384, 'Crop left')}:{_pi(p, 'crop_y', 0, 0, 16384, 'Crop top')}"
    sw, _sh = _dims(v)
    scale = f",scale={min(width, sw) if _pb(p, 'no_upscale', True) else width}:-1:flags=lanczos" if width else ""
    speed = _pf(p, "speed", 1, 0.25, 4, "Speed")
    tempo = f"setpts=PTS/{speed:.4f}," if speed != 1 else ""
    pre = f"[0:v]{tempo}fps={fps:.3f}{crop}{scale}" + (",reverse" if _pb(p, "reverse", False) else "")
    seek = (["-ss", _t(start)] if start else []) + (["-t", _t(length)] if length else [])
    out = tmp / f"output.{ 'png' if fmt == 'apng' else fmt}"
    extra = {"format": fmt, "frames": int(round(length * fps / speed)) if length else None, "length": round(length / speed, 3)}
    first = 0.0
    if length > 3:
        # A one-second sample from the middle gives a fair idea of the final size before the full encode.
        sample = tmp / f"sample.{out.suffix.lstrip('.')}"
        try:
            _anim_encode(r, tmp, ["-ss", _t(start + length / 2 - 0.5), "-t", "1", "-i", str(srcs[0])], pre, fmt, p, sample, 1.0, span=(0.0, 0.08))
            extra["estimated_bytes"] = int(sample.stat().st_size * length)  # the sample covers one second of the source
            r.note(**extra)
            sample.unlink()
        except (HTTPException, OSError):
            pass
        first = 0.08
    _anim_encode(r, tmp, [*seek, "-i", str(srcs[0])], pre, fmt, p, out, length / speed, span=(first, 1.0))
    extra["final_bytes"] = out.stat().st_size if out.exists() else 0
    return _result(out, ANIM_MIME[fmt], **extra)


def op_images_to_gif(r, tmp, srcs, infos, p):
    """An animation from still images, in the order they were uploaded."""
    fmt = _pc(p, "format", "gif", ANIM_MIME, "Format")
    delay = _pi(p, "delay_ms", 500, 20, 10000, "Frame delay")
    width = _pi(p, "width", 480, 16, 4000, "Width")
    background = _pc(p, "background", "white", ["white", "black"], "Background")
    if len(srcs) < 2:
        raise HTTPException(400, "Add at least two images.")
    if len(srcs) > 300:
        raise HTTPException(400, "Use 300 images or fewer.")
    fw, fh = _dims(_video(infos[0]))
    if not fw or not fh:
        raise HTTPException(400, "The first image could not be read.")
    w = _even(width)
    h = _even(w * fh / fw)
    # Bring every image to the same canvas first, so mixed sizes and formats are safe.
    fit = f"scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color={background},format=rgba"
    for i, src in enumerate(srcs):
        try:
            r.run(["-i", str(src), "-frames:v", "1", "-vf", fit, str(tmp / f"frame{i:04d}.png")], timeout=60,
                  span=(0.6 * i / len(srcs), 0.6 * (i + 1) / len(srcs)), stage="Preparing the images")
        except HTTPException as e:
            if e.status_code == 400:
                raise HTTPException(400, f"Image {i + 1} could not be read as an image.")
            raise
    out = tmp / f"animation.{'png' if fmt == 'apng' else fmt}"
    _anim_encode(r, tmp, ["-framerate", f"1000/{delay}", "-i", str(tmp / "frame%04d.png")], "[0:v]null", fmt, p, out, len(srcs) * delay / 1000, span=(0.6, 1.0))
    return _result(out, ANIM_MIME[fmt], frames=len(srcs))


def slide_durations(text: str, count: int, default: float) -> List[float]:
    """Seconds each picture stays on screen: a comma-separated list, the last value repeated, or `default` for all."""
    vals: List[float] = []
    for part in (text or "").replace(";", ",").split(","):
        part = part.strip()
        if not part:
            continue
        try:
            v = float(part)
        except ValueError:
            raise HTTPException(400, f"Slide times must be numbers of seconds, separated by commas (not \"{part}\").")
        if not 0.1 <= v <= 3600:
            raise HTTPException(400, "Each slide time must be between 0.1 and 3600 seconds.")
        vals.append(v)
    if not vals:
        vals = [default]
    return [vals[i] if i < len(vals) else vals[-1] for i in range(count)]


def op_images_to_video(r, tmp, srcs, infos, p):
    """An MP4 slideshow from still pictures (the slides of a deck), each shown for its own number of seconds."""
    if not srcs:
        raise HTTPException(400, "Add at least one picture.")
    if len(srcs) > 1000:
        raise HTTPException(400, "Use 1000 pictures or fewer.")
    fps = _pi(p, "fps", 30, 1, 60, "Frame rate")
    default = _pf(p, "seconds", 5, 0.1, 3600, "Seconds per slide")
    times = slide_durations(str(p.get("durations") or ""), len(srcs), default)
    fw, fh = _dims(_video(infos[0]))
    if not fw or not fh:
        raise HTTPException(400, "The first picture could not be read.")
    width = _pi(p, "width", 0, 0, 7680, "Width")
    w = _even(width or fw)
    h = _even(w * fh / fw)
    # The concat list shows each picture for its time; the last one is listed twice so its time is kept.
    lines = []
    for src, t in zip(srcs, times):
        lines += [f"file '{src.name}'", f"duration {t:.3f}"]
    lines.append(f"file '{srcs[-1].name}'")
    (tmp / "slides.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    vf = f"scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,fps={fps},format=yuv420p"
    out = tmp / "slides.mp4"
    total = sum(times)
    r.run(["-f", "concat", "-safe", "0", "-i", str(tmp / "slides.txt"), "-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "20",
           "-tune", "stillimage", "-movflags", "+faststart", "-t", f"{total:.3f}", str(out)], duration=total, stage="Making the video")
    return _result(out, "video/mp4", slides=len(srcs), seconds=round(total, 3))


def op_video_frames(r, tmp, srcs, infos, p):
    """One image every `interval` seconds, as a zip."""
    info = infos[0]
    _video(info)
    interval = _pf(p, "interval", 1, 0.01, 3600, "Interval")
    fmt = _pc(p, "format", "jpg", ["jpg", "png", "webp"], "Format")
    width = _pi(p, "width", 0, 0, 8192, "Width")
    total = _duration(info)
    seek, length = _trim_in(p, total)
    count = length / interval
    if count > 500:
        raise HTTPException(400, f"That would save about {int(count)} images. Use a longer interval so there are 500 or fewer.")
    vf = f"fps=1/{interval:.4f}" + (f",scale={int(width)}:-2:flags=lanczos" if width else "")
    quality = ["-q:v", "3"] if fmt == "jpg" else ["-c:v", "libwebp", "-quality", "90"] if fmt == "webp" else []
    quality += ["-f", "image2"]
    frames_dir = tmp / "frames"
    frames_dir.mkdir()
    r.run([*seek, "-i", str(srcs[0]), "-vf", vf, "-fps_mode", "vfr", *quality, str(frames_dir / f"frame-%04d.{fmt}")], duration=length, stage="Saving frames")
    frames = sorted(frames_dir.iterdir())
    if not frames:
        raise HTTPException(400, "No frames could be read from this video.")
    out = tmp / "frames.zip"
    _zip(frames, out)
    return _result(out, "application/zip", count=len(frames))


def _shots(r, src: Path, folder: Path, times: List[float], vf: str, span=(0.0, 1.0), stage: str = "Reading frames") -> List[Path]:
    made = []
    for i, at in enumerate(times):
        shot = folder / f"thumb-{i + 1:03d}.png"
        try:
            Runner.run(r, ["-ss", _t(at), "-i", str(src), "-frames:v", "1", "-vf", vf, str(shot)], timeout=120)
        except HTTPException as e:
            if e.status_code != 400:
                raise
        r.tick(span[0] + (span[1] - span[0]) * (i + 1) / len(times), stage)
        if shot.exists() and shot.stat().st_size:
            made.append(shot)
    return made


def op_video_thumbnails(r, tmp, srcs, infos, p):
    """Evenly spaced frames: one contact sheet image, or separate images in a zip."""
    info = infos[0]
    _video(info)
    layout = _pc(p, "layout", "grid", ["grid", "frames"], "Layout")
    fmt = _pc(p, "format", "jpg", ["jpg", "png"], "Format")
    columns = _pi(p, "columns", 4, 1, 12, "Columns")
    rows = _pi(p, "rows", 3, 1, 12, "Rows")
    count = _pi(p, "count", 12, 1, 100, "Number of frames")
    width = _pi(p, "width", 320, 32, 1920, "Thumbnail width")
    n = columns * rows if layout == "grid" else count
    total = _duration(info)
    shots = tmp / "shots"
    shots.mkdir()
    # Middle of each equal slice, so the first and last frames are not black leaders.
    made = _shots(r, srcs[0], shots, [total * (i + 0.5) / n for i in range(n)], f"scale={_even(width)}:-2:flags=lanczos", span=(0.0, 0.9))
    if not made:
        raise HTTPException(400, "No frames could be read from this video.")
    quality = ["-q:v", "3"] if fmt == "jpg" else []
    if layout == "grid":
        # Renumber so the image sequence has no gaps if a seek near the end produced nothing.
        for i, shot in enumerate(made):
            shot.rename(shots / f"tile-{i + 1:03d}.png")
        out = tmp / f"contact-sheet.{fmt}"
        grid_rows = math.ceil(len(made) / columns)
        Runner.run(r, ["-framerate", "1", "-i", str(shots / "tile-%03d.png"),
                       "-vf", f"tile={columns}x{grid_rows}:padding=6:margin=6:color=0x16181d", "-frames:v", "1", *quality, str(out)])
        return _result(out, "image/jpeg" if fmt == "jpg" else "image/png")
    if fmt == "jpg":
        converted = []
        for shot in made:
            jpg = shot.with_suffix(".jpg")
            Runner.run(r, ["-i", str(shot), *quality, str(jpg)], timeout=60)
            converted.append(jpg)
        made = converted
    out = tmp / "thumbnails.zip"
    _zip(made, out)
    return _result(out, "application/zip", count=len(made))


# ---------------------------------------------------------------- subtitles

SUB_CODEC = {"mp4": "mov_text", "mov": "mov_text", "mkv": "srt", "webm": "webvtt"}
MAX_SUBTITLE_CHARS = 5_000_000


def _filter_path(path: Path) -> str:
    """A file path written inside a filter argument: backslashes, colons and quotes have meaning there."""
    return str(path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")


def _ass_colour(text, fallback: str) -> str:
    """#RRGGBB to the &HBBGGRR form libass styles use."""
    m = re.fullmatch(r"#?([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})", str(text or ""))
    return f"&H00{m.group(3)}{m.group(2)}{m.group(1)}".upper() if m else fallback


def _subtitle_file(tmp: Path, srcs: List[Path], p: dict) -> Path:
    """The subtitles to use: SRT text sent with the settings, or the second uploaded file."""
    text = p.get("srt")
    if isinstance(text, str) and text.strip():
        if len(text) > MAX_SUBTITLE_CHARS:
            raise HTTPException(413, "The subtitle text is too long.")
        dest = tmp / "subtitles.srt"
        dest.write_text(text.replace("\r\n", "\n"), encoding="utf-8")
        return dest
    if len(srcs) > 1:
        ext = srcs[1].suffix.lower()
        if ext not in (".srt", ".vtt", ".ass", ".ssa"):
            raise HTTPException(400, "Subtitles must be an SRT, WebVTT or ASS file.")
        return srcs[1]
    raise HTTPException(400, "Send the subtitles to add.")


def op_video_subtitles(r, tmp, srcs, infos, p):
    """Burn subtitles into the picture, or add them as a track the viewer can switch on and off."""
    info = infos[0]
    _video(info)
    mode = _pc(p, "mode", "burn", ["burn", "soft"], "Mode")
    subs = _subtitle_file(tmp, srcs, p)
    ext = _container(srcs[0])
    seek, length = _trim_in(p, _length(info))
    if mode == "soft":
        fmt = _pc(p, "format", ext, list(VIDEO_MIME), "Container")
        language = re.sub(r"[^a-z]", "", str(p.get("language") or "und").lower())[:3] or "und"
        title = re.sub(r"[\x00-\x1f]", " ", str(p.get("title") or ""))[:80]
        out = tmp / f"subtitled.{fmt}"
        keep = len(_streams(info, "subtitle")) if fmt != "webm" else 0
        v, a = _video(info), _stream(info, "audio")
        vok, aok = COPY_OK[fmt]
        if (vok is not None and v.get("codec_name") not in vok) or (a and aok is not None and a.get("codec_name") not in aok):
            raise HTTPException(400, f"The video or sound in this file does not fit in {fmt.upper()} without re-encoding. Choose MKV, which holds anything, or convert the video first.")
        # Subtitle times must follow the trim, so the subtitle input is cut the same way as the video.
        args = [*seek, "-i", str(srcs[0]), *seek, "-i", str(subs), "-map", "0:v:0", "-map", "0:a?"]
        if keep:
            args += ["-map", "0:s?"]
        args += ["-map", "1:0", "-c:v", "copy", "-c:a", "copy", "-c:s", SUB_CODEC[fmt], f"-metadata:s:s:{keep}", f"language={language}"]
        if title:
            args += [f"-metadata:s:s:{keep}", f"title={title}"]
        if _pb(p, "default", True):
            args += [f"-disposition:s:{keep}", "default"]
        if fmt in ("mp4", "mov"):
            args += ["-movflags", "+faststart"]
        r.run([*args, str(out)], duration=length, stage="Adding the subtitle track")
        return _result(out, VIDEO_MIME[fmt], mode=mode, tracks=keep + 1, codec=SUB_CODEC[fmt])
    if not _has_filter("subtitles"):
        raise HTTPException(501, "The ffmpeg on this machine was built without libass, so it cannot draw subtitles onto video. Install a full ffmpeg build, or burn the subtitles in on this device.")
    size = _pf(p, "size", 0.05, 0.01, 0.3, "Text size")
    margin = _pf(p, "margin", 0.05, 0, 0.45, "Margin")
    box = _pb(p, "box", False)
    # libass lays text out on a 288-line script unless told otherwise, whatever the real height of the video.
    style = ",".join([
        f"FontSize={max(6, round(288 * size * 1.2))}", f"PrimaryColour={_ass_colour(p.get('color'), '&H00FFFFFF')}",
        f"OutlineColour={_ass_colour(p.get('outline'), '&H00000000')}", f"BackColour={_ass_colour(p.get('outline'), '&H00000000')}",
        f"BorderStyle={3 if box else 1}", f"Outline={1 if box else 1.2}", "Shadow=0",
        # force_style reads Alignment in the old SSA numbering: 2 is bottom centre, 6 (4 for "top" plus 2) is top centre.
        f"Alignment={6 if _pc(p, 'position', 'bottom', ['bottom', 'top'], 'Position') == 'top' else 2}",
        f"MarginV={max(0, round(288 * margin))}", f"Bold={1 if _pb(p, 'bold', False) else 0}",
    ])
    vf = f"subtitles=filename='{_filter_path(subs)}':force_style='{style}'"
    if seek:
        # With the seek before the input, frame times restart at zero; put the original times back so cues line up.
        start = _pf(p, "start", 0, 0, 1e6, "Start")
        vf = f"setpts=PTS+{start:.3f}/TB,{vf},setpts=PTS-STARTPTS"
    out = tmp / f"subtitled.{ext}"
    enc = _venc(ext, _pi(p, "crf", 20, 0, 51, "CRF"))
    r.run([*seek, "-i", str(srcs[0]), "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf, *enc, str(out)], duration=length, stage="Drawing the subtitles")
    return _result(out, VIDEO_MIME[ext], mode=mode)


# ---------------------------------------------------------------- speech to text: Auto captions and Auto clips
# The logic is in captions.py (cues, SRT, WebVTT, ASS, crop and ffmpeg arguments), clips.py (scoring) and
# speech.py (whisper.cpp, an add-on). They are imported when one of these jobs runs, not with this module.

MAX_SEGMENTS = 50_000
MAX_KEYWORDS = 50


def _cancel_event(r) -> Optional[threading.Event]:
    job = getattr(r, "job", None)
    return job.cancel if job is not None else None


def _transcribe(r, tmp: Path, src: Path, info: dict, p: dict, span=(0.0, 1.0)) -> dict:
    """Decode the sound with ffmpeg and transcribe it with whisper.cpp. Raises 424 when the engine or the
    model has not been downloaded, so the app can offer the download."""
    from . import speech
    _audio(info)
    model = _pc(p, "model", "tiny", list(speech.MODELS), "Model")
    try:
        language = speech.language_code(p.get("language"))
        gone = speech.missing(model)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if gone:
        raise HTTPException(424, str(speech.NotReady(gone)))
    total = _length(info)
    lo, hi = span
    cut = lo + (hi - lo) * 0.06
    pcm = tmp / "speech.f32"
    r.run(speech.pcm_args(src, pcm), duration=total, span=(lo, cut), stage="Reading the sound")
    stop = _cancel_event(r)

    def progress(frac: float, stage: str) -> None:
        r.tick(cut + (hi - cut) * frac, stage)

    try:
        tr = speech.transcribe(pcm, model, language, total, progress=progress, cancelled=(stop.is_set if stop else None))
    except speech.NotReady as e:
        raise HTTPException(424, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except (RuntimeError, OSError) as e:
        raise HTTPException(500, f"Transcription failed: {e}")
    finally:
        pcm.unlink(missing_ok=True)
    if tr is None:
        raise _Cancelled()
    return tr


def _segments(p: dict, key: str = "segments") -> list:
    segs = p.get(key)
    if not isinstance(segs, list) or not segs:
        raise HTTPException(400, "Send the transcript to use (its segments).")
    if len(segs) > MAX_SEGMENTS:
        raise HTTPException(413, "The transcript is too long.")
    return segs


def _words(segs: list) -> list:
    from . import captions
    try:
        return captions.words_of(segs)
    except ValueError as e:
        raise HTTPException(413, str(e))


def _need_ass() -> None:
    if not _has_filter("ass"):
        raise HTTPException(501, "The ffmpeg on this machine was built without libass, so it cannot draw captions onto video. Install a full ffmpeg build.")


def _json_result(tmp: Path, name: str, data: dict, **extra) -> dict:
    out = tmp / name
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return _result(out, "application/json", **extra)


def op_transcribe(r, tmp, srcs, infos, p):
    """Speech to text: the transcript with word times, and captions as SRT and WebVTT, as one JSON file."""
    from . import captions
    tr = _transcribe(r, tmp, srcs[0], infos[0], p, (0.0, 0.98))
    style = captions.parse_style(p.get("style"))
    cues = captions.cues_for(captions.words_of(tr["segments"]), style)
    tr.update(srt=captions.to_srt(cues, style["uppercase"]), vtt=captions.to_vtt(cues, style["uppercase"]),
              text=captions.to_text(tr["segments"]), cues=len(cues))
    words = sum(len(s["words"]) for s in tr["segments"])
    return _json_result(tmp, "transcript.json", tr, language=tr["language"], segments=len(tr["segments"]), words=words)


def op_captions_burn(r, tmp, srcs, infos, p):
    """Draw captions from an (edited) transcript onto the video, in a caption style."""
    from . import captions
    info = infos[0]
    w, h = _dims(_video(info))
    _need_ass()
    style = captions.parse_style(p.get("style"))
    cues = captions.cues_for(_words(_segments(p)), style)
    if not cues:
        raise HTTPException(400, "The transcript has no words to show.")
    ass = tmp / "captions.ass"
    ass.write_text(captions.to_ass(cues, style, w, h), encoding="utf-8")
    ext = _container(srcs[0])
    out = tmp / f"captioned.{ext}"
    r.run(captions.burn_args(srcs[0], ass, out, _venc(ext, _pi(p, "crf", 20, 0, 51, "CRF"))), duration=_length(info), stage="Drawing the captions")
    return _result(out, VIDEO_MIME[ext], cues=len(cues), style=style["mode"])


def _keywords(p: dict) -> list:
    raw = p.get("keywords") or []
    if isinstance(raw, str):
        raw = re.split(r"[,\n;]+", raw)
    if not isinstance(raw, list):
        raise HTTPException(400, "Keywords must be a list of words or phrases.")
    out = [re.sub(r"\s+", " ", str(k)).strip()[:60] for k in raw]
    return [k for k in out if k][:MAX_KEYWORDS]


def op_clips_find(r, tmp, srcs, infos, p):
    """Transcribe (or take the transcript sent with the settings) and pick the best short clips."""
    from . import clips
    tr = p.get("transcript")
    if not (isinstance(tr, dict) and isinstance(tr.get("segments"), list)):
        tr = _transcribe(r, tmp, srcs[0], infos[0], p, (0.0, 0.95))
    r.tick(0.96, "Scoring the candidates")
    target = _pf(p, "target", 30, clips.MIN_TARGET, clips.MAX_TARGET, "Clip length")
    count = _pi(p, "count", 5, 1, 20, "Number of clips")
    levels = tr.get("levels") if isinstance(tr.get("levels"), list) else None
    found = clips.find_clips(_words(_segments(tr)), target, count, _keywords(p), levels, float(tr.get("level_hop") or 0.5))
    return _json_result(tmp, "clips.json", {"transcript": tr, "clips": found, "target": target}, clips=len(found))


def op_clip_export(r, tmp, srcs, infos, p):
    """One clip: cut, cropped to a shape (centre or a chosen position), with the captions drawn on."""
    from . import captions
    info = infos[0]
    sw, sh = _dims(_video(info))
    total = _length(info)
    start = _pf(p, "start", 0, 0, 1e6, "Start")
    end = _pf(p, "end", 0, 0, 1e6, "End")
    if total:
        end = min(end, total)
    if end <= start:
        raise HTTPException(400, "The clip must end after it starts.")
    if end - start > 600:
        raise HTTPException(400, "A clip can be at most 10 minutes long.")
    aspect = _pc(p, "aspect", "9:16", ["9:16", "1:1", "4:5", "16:9", "source"], "Shape")
    box = captions.crop_box(sw, sh, aspect, _pf(p, "position", 0.5, 0, 1, "Crop position"))
    ass = None
    if _pb(p, "captions", True) and p.get("segments"):
        style = captions.parse_style(p.get("style"))
        cues = captions.cues_for(captions.words_between(_words(_segments(p)), start, end), style)
        if cues:
            _need_ass()
            ass = tmp / "clip.ass"
            ass.write_text(captions.to_ass(cues, style, box["out_w"], box["out_h"]), encoding="utf-8")
    out = tmp / "clip.mp4"
    r.run(captions.clip_args(srcs[0], start, end, box, ass, out, _venc("mp4", _pi(p, "crf", 20, 0, 51, "CRF"))),
          duration=end - start, stage="Exporting the clip")
    return _result(out, "video/mp4", width=box["out_w"], height=box["out_h"], start=round(start, 3), end=round(end, 3), captions=ass is not None)


# ---------------------------------------------------------------- watermark, join, reframe (studio/video_extras.py)

MAX_WATERMARK_CHARS = 200


def _extras_call(fn, *a, **kw):
    """Run a video_extras builder, turning its setting errors into a 400 with the same message."""
    from . import video_extras
    try:
        return fn(*a, **kw)
    except video_extras.SpecError as e:
        raise HTTPException(400, str(e))


def op_video_watermark(r, tmp, srcs, infos, p):
    """A logo (the second uploaded file) or a line of text over the whole video."""
    from . import video_extras as vx
    info = infos[0]
    w, h = _dims(_video(info))
    total = _length(info)
    spec = _extras_call(vx.watermark_spec, p, w, h, total)
    textfile = logo = None
    if spec["kind"] == "text":
        text = str(p.get("text") or "").strip()
        if not text:
            raise HTTPException(400, "Type the watermark text.")
        if len(text) > MAX_WATERMARK_CHARS:
            raise HTTPException(400, f"Keep the watermark text under {MAX_WATERMARK_CHARS} characters.")
        if not _has_filter("drawtext"):
            raise HTTPException(501, "The ffmpeg on this machine cannot draw text (it was built without the drawtext filter). Use a logo image instead.")
        tf = tmp / "watermark.txt"
        tf.write_text(text, encoding="utf-8")
        textfile = _filter_path(tf)
    else:
        if len(srcs) < 2:
            raise HTTPException(400, "Add a logo image (PNG with transparency works best).")
        try:
            _video(_probe(srcs[1]))
        except HTTPException:
            raise HTTPException(400, "The logo could not be read as an image.")
        logo = srcs[1]
    ext = _container(srcs[0])
    out = tmp / f"watermarked.{ext}"
    r.run(_extras_call(vx.watermark_args, srcs[0], out, spec, _venc(ext, _pi(p, "crf", 20, 0, 51, "CRF")), logo, textfile),
          duration=total, stage="Adding the watermark")
    return _result(out, VIDEO_MIME[ext], kind=spec["kind"], position=spec["position"])


def op_video_join(r, tmp, srcs, infos, p):
    """Join clips in the order sent. Copies the streams when every clip matches and no crossfade is asked for;
    otherwise brings each to one size, frame rate and sound format and encodes once."""
    from . import video_extras as vx
    if len(srcs) < 2:
        raise HTTPException(400, "Add at least two videos to join.")
    if len(srcs) > vx.MAX_JOIN:
        raise HTTPException(400, f"Join at most {vx.MAX_JOIN} clips at a time.")
    all_infos = [infos[0]]
    for i, src in enumerate(srcs[1:], start=2):
        try:
            all_infos.append(_probe(src))
        except HTTPException as e:
            raise HTTPException(e.status_code, f"File {i} could not be read: {e.detail}")
    facts = [vx.clip_facts(i) for i in all_infos]
    for i, f in enumerate(facts, start=1):
        if not f["has_video"]:
            raise HTTPException(400, f"File {i} has no video.")
    mode = _pc(p, "mode", "auto", ["auto", "copy", "encode"], "Mode")
    fade = _pf(p, "crossfade", 0, 0, 10, "Crossfade")
    blocker = vx.copy_blocker(facts)
    if mode == "copy" and (blocker or fade):
        raise HTTPException(400, f"These clips cannot be joined without re-encoding: {blocker or 'a crossfade needs re-encoding.'} Choose Automatic.")
    out = tmp / "joined.mp4"
    total = vx.joined_length([f["duration"] for f in facts], fade)
    if mode != "encode" and not blocker and not fade:
        ext = _container(srcs[0])
        out = tmp / f"joined.{ext}"
        lst = tmp / "list.txt"
        lst.write_text(vx.concat_list(srcs), encoding="utf-8")
        args = vx.copy_join_args(lst, out)
        if ext not in ("mp4", "mov"):
            args.remove("-movflags")
            args.remove("+faststart")
        r.run(args, duration=total, stage="Joining (copying, no re-encode)")
        return _result(out, VIDEO_MIME[ext], copied=True, clips=len(srcs), length=round(total, 3))
    w, h = _extras_call(vx.join_canvas, str(p.get("size") or "first"), facts)
    fps = vx.join_fps(p.get("fps"), facts)
    fit = _pc(p, "fit", "pad", vx.FITS, "Fit")
    graph = _extras_call(vx.join_graph, facts, w, h, fps, fit, vx.colour(p.get("colour"), "black"), fade)
    r.run(vx.join_args(srcs, graph, _venc("mp4", _pi(p, "crf", 20, 0, 51, "CRF")), out), duration=total, stage="Joining (re-encoding)")
    return _result(out, "video/mp4", copied=False, clips=len(srcs), width=w, height=h, fps=fps, length=round(total, 3), reason=blocker or "")


def op_video_fit(r, tmp, srcs, infos, p):
    """Reframe to a size with padding, a blurred background or a crop; optionally cut to a length, cap the frame
    rate and aim for a file size or a bitrate ceiling. The platform checker's fixes run through here."""
    from . import video_extras as vx
    info = infos[0]
    _video(info)
    total = _length(info)
    w = _pi(p, "width", 0, 0, 8192, "Width")
    h = _pi(p, "height", 0, 0, 8192, "Height")
    if bool(w) != bool(h):
        raise HTTPException(400, "Give both a width and a height, or neither.")
    w, h = (vx.even(w), vx.even(h)) if w else (0, 0)
    fit = _pc(p, "fit", "pad", vx.FITS, "Fit")
    max_s = _pf(p, "max_seconds", 0, 0, 86400, "Longest length")
    fps = _pf(p, "fps", 0, 0, 120, "Frame rate")
    length = min(total, max_s) if (max_s and total) else (max_s or total)
    target_mb = _pf(p, "target_mb", 0, 0, 1e6, "Target size")
    max_kbps = _pi(p, "max_kbps", 0, 0, 500000, "Highest bitrate")
    akbps = 128
    if target_mb:
        if length <= 0:
            raise HTTPException(400, "The length of this video could not be read, so a target size cannot be worked out.")
        kbps = int(target_mb * 1024 * 1024 * 8 / length * 0.97 / 1000) - akbps
        if max_kbps:
            kbps = min(kbps, max_kbps)
        if kbps < 40:
            raise HTTPException(400, f"{target_mb:g} MB is too small for {length:.0f} seconds of video.")
        venc = [*_vcodec("h264", kbps=kbps), "-maxrate", f"{kbps}k", "-bufsize", f"{kbps * 2}k"]
    else:
        venc = _vcodec("h264", _pi(p, "crf", 20, 0, 51, "CRF"))
        if max_kbps:
            venc += ["-maxrate", f"{max_kbps}k", "-bufsize", f"{max_kbps * 2}k"]
    venc += ["-c:a", _aac(), "-b:a", f"{akbps}k", "-ar", "48000", "-movflags", "+faststart"]
    out = tmp / "fitted.mp4"
    r.run(_extras_call(vx.fit_args, srcs[0], out, w, h, fit, vx.colour(p.get("colour"), "black"), venc,
                       max_seconds=max_s, fps=fps, keep_audio=True), duration=length, stage="Encoding")
    return _result(out, "video/mp4", width=w, height=h, fit=fit, length=round(length, 3))


# ---------------------------------------------------------------- tags

TAG_KEYS = ["title", "artist", "album", "album_artist", "date", "track", "disc", "genre", "composer", "comment"]
TAG_EXT = {"mp3": "audio/mpeg", "m4a": "audio/mp4", "mp4": "audio/mp4", "aac": "audio/aac", "flac": "audio/flac", "ogg": "audio/ogg", "oga": "audio/ogg", "opus": "audio/ogg",
           "wav": "audio/wav", "aiff": "audio/aiff", "aif": "audio/aiff", "wma": "audio/x-ms-wma", "mka": "audio/x-matroska"}
COVER_OK = {"mp3", "m4a", "mp4", "flac"}


def op_audio_tags(r, tmp, srcs, infos, p):
    """Rewrite the descriptive tags of an audio file without touching the audio. Optionally replace or remove the cover picture."""
    info = infos[0]
    _audio(info)
    ext = srcs[0].suffix.lstrip(".").lower()
    if ext not in TAG_EXT:
        raise HTTPException(400, f"Tags cannot be written into .{ext or 'this kind of'} files. Supported: {', '.join(sorted(TAG_EXT))}.")
    tags = p.get("tags") or {}
    if not isinstance(tags, dict):
        raise HTTPException(400, "The tags could not be read.")
    cover = _pc(p, "cover", "keep", ["keep", "remove", "replace"], "Cover")
    notes: List[str] = []
    has_pic = any(s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") for s in info.get("streams", []))
    args = ["-i", str(srcs[0])]
    maps = ["-map", "0:a"]
    if cover == "replace":
        if len(srcs) < 2:
            raise HTTPException(400, "Send the new cover picture.")
        if ext not in COVER_OK:
            notes.append(f"Cover art cannot be written into .{ext} files by ffmpeg; the tags were written without it.")
        else:
            args += ["-i", str(srcs[1])]
            maps += ["-map", "1:v:0"]
    elif cover == "keep" and has_pic and ext in COVER_OK:
        maps += ["-map", "0:v?"]
    out = tmp / f"tagged.{ext}"
    meta: List[str] = []
    # ffmpeg stores text tags on the first stream of an Ogg file, on the container everywhere else.
    scope = "-metadata:s:a:0" if ext in ("ogg", "oga", "opus") else "-metadata"
    for key in TAG_KEYS:
        if key in tags:
            value = re.sub(r"[\x00-\x08\x0b-\x1f]", " ", str(tags[key] if tags[key] is not None else ""))[:4000]
            meta += [scope, f"{key}={value}"]  # an empty value removes the tag
    if _pb(p, "clear_others", False):
        args_meta = ["-map_metadata", "-1"]
    else:
        args_meta = ["-map_metadata", "0"]
    pic = ["-c:v", "mjpeg" if cover == "replace" and srcs[-1].suffix.lower() not in (".jpg", ".jpeg", ".png") else "copy", "-disposition:v:0", "attached_pic"] if "-map" in maps[2:] else []
    fmt = ["-id3v2_version", "3", "-write_id3v1", "1"] if ext == "mp3" else ["-movflags", "+faststart"] if ext in ("m4a", "mp4") else []
    r.run([*args, *maps, "-c:a", "copy", *pic, *args_meta, *meta, *fmt, str(out)], duration=_length(info), stage="Writing the tags", timeout=600)
    return _result(out, TAG_EXT[ext], notes=notes, cover=cover)


OPS: Dict[str, Callable] = {
    "audio-convert": op_audio_convert, "extract-audio": op_extract_audio, "audio-stretch": op_audio_stretch, "audio-normalize": op_audio_normalize,
    "mute-video": op_mute_video, "video-convert": op_video_convert, "video-compress": op_video_compress, "video-trim": op_video_trim,
    "video-crop": op_video_crop, "video-resize": op_video_resize, "video-rotate": op_video_rotate, "video-speed": op_video_speed,
    "video-to-gif": op_video_to_gif, "images-to-gif": op_images_to_gif, "images-to-video": op_images_to_video, "video-frames": op_video_frames, "video-thumbnails": op_video_thumbnails,
    "video-subtitles": op_video_subtitles, "audio-tags": op_audio_tags,
    "transcribe": op_transcribe, "captions-burn": op_captions_burn, "clips-find": op_clips_find, "clip-export": op_clip_export,
    "video-watermark": op_video_watermark, "video-join": op_video_join, "video-fit": op_video_fit,
}


# ---------------------------------------------------------------- uploads and jobs

_LOCK = threading.RLock()
_UPLOADS: Dict[str, dict] = {}
_JOBS: Dict[str, "Job"] = {}
_SWEEPER: Optional[threading.Thread] = None


class Job:
    def __init__(self, op: str, tmp: Path, owns_tmp: bool = True):
        self.id = uuid.uuid4().hex
        self.op = op
        self.tmp = tmp
        self.state = "queued"       # queued, running, done, error, cancelled
        self.percent: Optional[float] = None
        self.stage = "Waiting to start"
        self.speed: Optional[float] = None
        self.error = ""
        self.status_code = 0
        self.extra: dict = {}
        self.result: Optional[dict] = None
        self.created = time.time()
        self.started = 0.0
        self.finished = 0.0
        self.proc: Optional[subprocess.Popen] = None
        self.cancel = threading.Event()
        self.upload_id: Optional[str] = None

    def public(self) -> dict:
        now = time.time()
        elapsed = ((self.finished or now) - self.started) if self.started else 0.0
        eta = None
        if self.state == "running" and self.percent and self.percent >= 1 and elapsed > 1:
            eta = round(elapsed * (100 - self.percent) / self.percent, 1)
        res = self.result or {}
        size = res["path"].stat().st_size if self.state == "done" and res.get("path") and res["path"].exists() else None
        return {"id": self.id, "op": self.op, "state": self.state, "percent": None if self.percent is None else round(self.percent, 1),
                "eta": eta, "speed": self.speed, "stage": self.stage, "elapsed": round(elapsed, 1), "error": self.error,
                "filename": res.get("filename"), "media_type": res.get("media_type"), "size": size, "extra": self.extra}


class JobRunner(Runner):
    """Runs ffmpeg for a job: reads `-progress` lines for percent and speed, and stops when the job is cancelled."""

    def __init__(self, job: Job):
        self.job = job

    def tick(self, fraction: float, stage: str = "") -> None:
        if self.job.cancel.is_set():
            raise _Cancelled()
        self.job.percent = max(0.0, min(100.0, fraction * 100))
        if stage:
            self.job.stage = stage

    def note(self, **extra) -> None:
        self.job.extra = {**self.job.extra, **extra}

    def run(self, args, timeout=TIMEOUT, duration=0.0, span=(0.0, 1.0), capture=False, stage="") -> str:
        job = self.job
        if job.cancel.is_set():
            raise _Cancelled()
        if stage:
            job.stage = stage
        lo, hi = span
        job.percent = max(job.percent or 0.0, lo * 100)
        cmd = [_tool("ffmpeg"), "-hide_banner", "-loglevel", "info" if capture else "error", "-nostats", "-nostdin", "-y",
               "-progress", "pipe:1", "-stats_period", "0.25", *args]
        with tempfile.TemporaryFile(dir=str(job.tmp)) as errfile:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=errfile, bufsize=1, universal_newlines=True)
            job.proc = proc
            timed_out = threading.Event()

            def expire():
                timed_out.set()
                _kill(proc)

            timer = threading.Timer(timeout, expire)
            timer.daemon = True
            timer.start()
            try:
                if job.cancel.is_set():  # cancelled between the check above and the start
                    _kill(proc)
                for line in proc.stdout:  # type: ignore[union-attr]
                    key, _, value = line.strip().partition("=")
                    if key in ("out_time_us", "out_time_ms") and duration > 0:
                        try:
                            frac = min(1.0, max(0.0, int(value) / 1e6 / duration))
                            job.percent = max(job.percent or 0.0, (lo + (hi - lo) * frac) * 100)
                        except ValueError:
                            pass
                    elif key == "speed":
                        try:
                            job.speed = round(float(value.rstrip("x")), 2)
                        except ValueError:
                            pass
                proc.wait()
            finally:
                timer.cancel()
                if proc.poll() is None:
                    _kill(proc)
                job.proc = None
            errfile.seek(0)
            err = errfile.read().decode("utf-8", "replace")
        if job.cancel.is_set():
            raise _Cancelled()
        if timed_out.is_set():
            raise HTTPException(504, f"ffmpeg did not finish within {max(1, timeout // 60)} minutes. Try a shorter clip or a faster preset.")
        if proc.returncode != 0:
            raise HTTPException(400, _fail_text(_errors_only(err) if capture else err, proc.returncode))
        job.percent = max(job.percent or 0.0, hi * 100)
        return err


def _kill(proc: subprocess.Popen) -> None:
    try:
        proc.kill()
        proc.wait(timeout=5)
    except Exception:
        pass


def _work(job: Job, srcs: List[Path], infos: List[dict], params: dict) -> None:
    # Wait for a free slot so a burst of jobs does not start a dozen encoders at once.
    while not job.cancel.is_set():
        with _LOCK:
            if sum(1 for j in _JOBS.values() if j.state == "running") < MAX_RUNNING:
                job.state = "running"
                break
        time.sleep(0.2)
    job.started = time.time()
    try:
        if job.cancel.is_set():
            raise _Cancelled()
        job.stage = "Starting"
        res = OPS[job.op](JobRunner(job), job.tmp, srcs, infos, params)
        path = res["path"]
        if not path.exists() or path.stat().st_size == 0:
            raise HTTPException(400, "ffmpeg produced no output for these settings.")
        # Keep only the result; inputs and scratch files can be large.
        for item in job.tmp.iterdir():
            if item != path:
                shutil.rmtree(item, ignore_errors=True) if item.is_dir() else item.unlink(missing_ok=True)
        job.result = res
        job.extra = {**job.extra, **res.get("extra", {})}
        job.finished = time.time()
        job.percent, job.stage, job.state = 100.0, "Done", "done"
    except _Cancelled:
        shutil.rmtree(job.tmp, ignore_errors=True)
        job.stage, job.state = "Cancelled", "cancelled"
    except HTTPException as e:
        shutil.rmtree(job.tmp, ignore_errors=True)
        job.stage, job.error, job.status_code, job.state = "Failed", str(e.detail), e.status_code, "error"
    except Exception as e:  # pragma: no cover - defensive
        shutil.rmtree(job.tmp, ignore_errors=True)
        job.stage, job.error, job.status_code, job.state = "Failed", f"The job stopped unexpectedly: {type(e).__name__}", 500, "error"
    finally:
        job.finished = job.finished or time.time()
        job.speed = None
        if job.upload_id:
            with _LOCK:
                if job.upload_id in _UPLOADS:
                    _UPLOADS[job.upload_id]["touched"] = time.time()


def sweep(now: Optional[float] = None) -> int:
    """Remove finished jobs and idle uploads older than JOB_TTL. Returns how many were removed."""
    now = now or time.time()
    removed = 0
    with _LOCK:
        for jid, job in list(_JOBS.items()):
            if job.finished and now - job.finished > JOB_TTL:
                shutil.rmtree(job.tmp, ignore_errors=True)
                del _JOBS[jid]
                removed += 1
        busy = {j.upload_id for j in _JOBS.values() if j.state in ("queued", "running")}
        for uid, up in list(_UPLOADS.items()):
            if uid not in busy and now - up["touched"] > JOB_TTL:
                shutil.rmtree(up["dir"], ignore_errors=True)
                del _UPLOADS[uid]
                removed += 1
    return removed


def _ensure_sweeper() -> None:
    global _SWEEPER
    with _LOCK:
        if _SWEEPER and _SWEEPER.is_alive():
            return

        def loop():
            while True:
                time.sleep(min(60, max(1, JOB_TTL / 4)))
                try:
                    sweep()
                except Exception:
                    pass

        _SWEEPER = threading.Thread(target=loop, name="devvy-media-sweeper", daemon=True)
        _SWEEPER.start()


def _upload(upload_id: str) -> dict:
    with _LOCK:
        up = _UPLOADS.get(upload_id)
        if up:
            up["touched"] = time.time()
    if not up:
        raise HTTPException(404, "This upload has expired. Choose the file again.")
    return up


def _get_job(job_id: str) -> Job:
    job = _JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "This job no longer exists. Finished jobs are removed after a while; run it again.")
    return job


def _describe(info: dict, path: Path) -> dict:
    """The few facts the app's editors need about a file."""
    v, a = _stream(info, "video"), _stream(info, "audio")
    out: dict = {"duration": round(_length(info), 3), "size": path.stat().st_size, "has_audio": a is not None, "has_video": v is not None,
                 "audio_tracks": len(_streams(info, "audio")), "subtitle_tracks": len(_streams(info, "subtitle"))}
    if v:
        w, h = _dims(v)
        out.update(width=w, height=h, fps=round(_fps(v), 3), video_codec=v.get("codec_name"), rotation=_rotation(v))
    if a:
        out.update(audio_codec=a.get("codec_name"), sample_rate=a.get("sample_rate"), channels=a.get("channels"))
    return out


@router.get("/status")
def status():
    """Which tools and optional filters this machine has."""
    found = {n: bool(shutil.which(n) or any(os.access(os.path.join(d, n), os.X_OK) for d in _EXTRA_PATHS)) for n in ("ffmpeg", "ffprobe")}
    return {**found, "rubberband": found["ffmpeg"] and _has_filter("rubberband")}


@router.get("/capabilities")
def capabilities():
    """Encoders, filters and limits, so the app only offers what this machine can do."""
    found = status()
    if not found["ffmpeg"]:
        return {**found, "max_upload_mb": MAX_UPLOAD_MB, "video_encoders": {}, "audio_formats": [], "animation_formats": [], "filters": {}, "operations": sorted(OPS)}
    version = (_listing("-version").splitlines() or [""])[0].replace("ffmpeg version ", "").split(" ")[0]
    audio = {"mp3": _has_encoder("libmp3lame"), "m4a": True, "aac": True, "ogg": _has_encoder("libvorbis"), "opus": _has_encoder("libopus"), "flac": True, "wav": True}
    anim = {"gif": True, "webp": _has_encoder("libwebp_anim") or _has_encoder("libwebp"), "apng": _has_encoder("apng")}
    return {**found, "version": version, "max_upload_mb": MAX_UPLOAD_MB, "job_ttl_seconds": JOB_TTL,
            "video_encoders": video_encoders(), "aac_encoder": _aac(),
            "audio_formats": [k for k, ok in audio.items() if ok], "animation_formats": [k for k, ok in anim.items() if ok],
            "filters": {n: _has_filter(n) for n in ("rubberband", "loudnorm", "ebur128", "subtitles", "ass")}, "operations": sorted(OPS)}


def _cover(src: Path, info: dict, tmp: Path) -> Optional[str]:
    """Embedded cover art as a data URL, scaled down to at most 600 pixels wide."""
    videos = [s for s in info.get("streams", []) if s.get("codec_type") == "video"]
    for k, s in enumerate(videos):
        if s.get("disposition", {}).get("attached_pic"):
            out = tmp / "cover.jpg"
            try:
                Runner().run(["-i", str(src), "-map", f"0:v:{k}", "-frames:v", "1", "-vf", "scale='min(600,iw)':-2", "-q:v", "3", str(out)], timeout=60)
                return "data:image/jpeg;base64," + base64.b64encode(out.read_bytes()).decode("ascii")
            except (HTTPException, OSError):
                return None
    return None


@router.post("/inspect")
def inspect(file: UploadFile = File(...), loudness: bool = Form(False), cover: bool = Form(False)):
    """ffprobe's view of a file: container, streams, tags and chapters. Optionally EBU R128 loudness and the cover art."""
    with _job() as tmp:
        src = _save(file, tmp)
        info = _probe(src)
        out: dict = {}
        if loudness and _stream(info, "audio"):
            try:
                out["loudness"] = measure_loudness(Runner(), src)
            except HTTPException:
                out["loudness"] = None
        if cover:
            out["cover"] = _cover(src, info, tmp)
        shutil.rmtree(tmp, ignore_errors=True)
    fmt = info.get("format", {})
    fmt.pop("filename", None)
    return {"format": fmt, "streams": info.get("streams", []), "chapters": info.get("chapters", []), **out}


@router.post("/uploads")
def create_upload(file: UploadFile = File(...)):
    """Store a file once so an editor can ask for frames and then run a job without sending it again."""
    _ensure_sweeper()
    sweep()
    with _job() as tmp:
        src = _save(file, tmp)
        info = _probe(src)
        uid = uuid.uuid4().hex
        with _LOCK:
            _UPLOADS[uid] = {"dir": tmp, "path": src, "info": info, "touched": time.time()}
        return {"id": uid, **_describe(info, src), "expires_in": JOB_TTL}


@router.delete("/uploads/{upload_id}")
def delete_upload(upload_id: str):
    with _LOCK:
        up = _UPLOADS.pop(upload_id, None)
    if up:
        shutil.rmtree(up["dir"], ignore_errors=True)
    return {"deleted": bool(up)}


@router.get("/uploads/{upload_id}/frame")
def upload_frame(upload_id: str, t: float = 0, width: int = 960):
    """One frame at time `t`, for previews when the app itself cannot play the file."""
    up = _upload(upload_id)
    _video(up["info"])
    _num(t, 0, 1e6, "Time")
    _num(width, 32, 4096, "Width")
    with _job() as tmp:
        out = tmp / "frame.jpg"
        Runner().run(["-ss", _t(t), "-i", str(up["path"]), "-frames:v", "1", "-vf", f"scale='min({int(width)},iw)':-2", "-q:v", "3", str(out)], timeout=60)
        return _send(out, tmp, out.name, "image/jpeg")


@router.get("/uploads/{upload_id}/strip")
def upload_strip(upload_id: str, count: int = 16, height: int = 72, start: float = 0, end: float = 0):
    """A row of `count` evenly spaced thumbnails in one image, for a timeline."""
    up = _upload(upload_id)
    _video(up["info"])
    _num(count, 2, 60, "Count")
    _num(height, 24, 360, "Height")
    total = _duration(up["info"])
    lo = min(max(0.0, start), total)
    hi = min(end, total) if end and end > lo else total
    with _job() as tmp:
        shots = tmp / "shots"
        shots.mkdir()
        made = _shots(Runner(), up["path"], shots, [lo + (hi - lo) * (i + 0.5) / count for i in range(count)], f"scale=-2:{_even(height)}")
        if not made:
            raise HTTPException(400, "No frames could be read from this video.")
        for i, shot in enumerate(made):
            shot.rename(shots / f"tile-{i + 1:03d}.png")
        out = tmp / "strip.jpg"
        Runner().run(["-framerate", "1", "-i", str(shots / "tile-%03d.png"), "-vf", f"tile={len(made)}x1", "-frames:v", "1", "-q:v", "4", str(out)], timeout=60)
        return _send(out, tmp, out.name, "image/jpeg")


@router.post("/jobs")
def start_job(op: str = Form(...), params: str = Form("{}"), upload_id: str = Form(""),
              file: Optional[UploadFile] = File(None), files: List[UploadFile] = File([])):
    """Start an operation in the background. Send one `file`, several `files`, or the id of an earlier upload."""
    if op not in OPS:
        raise HTTPException(400, f"Unknown operation. Choose one of: {', '.join(sorted(OPS))}.")
    try:
        p = json.loads(params or "{}")
        if not isinstance(p, dict):
            raise ValueError
    except ValueError:
        raise HTTPException(400, "The job settings could not be read.")
    _ensure_sweeper()
    sweep()
    with _job() as tmp:
        uploads = ([file] if file is not None else []) + list(files or [])
        if upload_id:
            up = _upload(upload_id)
            srcs, infos = [up["path"]], [up["info"]]
        elif uploads:
            srcs = [_save(u, tmp, f"input{i:04d}" if len(uploads) > 1 else "input") for i, u in enumerate(uploads)]
            try:
                infos = [_probe(srcs[0])]  # validate before any work is queued
            except HTTPException as e:
                raise HTTPException(e.status_code, e.detail if len(srcs) == 1 else f"The first file could not be read: {e.detail}")
        else:
            raise HTTPException(400, "Send a file to work on.")
        job = Job(op, tmp)
        job.upload_id = upload_id or None
        with _LOCK:
            _JOBS[job.id] = job
        threading.Thread(target=_work, args=(job, srcs, infos, p), name=f"devvy-media-{job.id[:8]}", daemon=True).start()
        return job.public()


@router.get("/jobs/{job_id}")
def job_status(job_id: str):
    return _get_job(job_id).public()


@router.get("/jobs/{job_id}/events")
def job_events(job_id: str):
    """Server-sent events: one JSON status line about every half second until the job ends."""
    job = _get_job(job_id)

    def stream():
        last = ""
        while True:
            now = json.dumps(job.public())
            if now != last:
                yield f"data: {now}\n\n"
                last = now
            if job.state in ("done", "error", "cancelled"):
                return
            time.sleep(0.4)

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.delete("/jobs/{job_id}")
def cancel_job(job_id: str):
    """Stop a running job (ffmpeg is killed) or forget a finished one and delete its result."""
    job = _get_job(job_id)
    was = job.state
    if was in ("done", "error", "cancelled"):
        shutil.rmtree(job.tmp, ignore_errors=True)
        with _LOCK:
            _JOBS.pop(job_id, None)
        return {"id": job_id, "state": "deleted" if was == "done" else was}
    job.cancel.set()
    proc = job.proc
    if proc is not None:
        _kill(proc)
    return {"id": job_id, "state": "cancelling"}


@router.get("/jobs/{job_id}/result")
def job_result(job_id: str):
    job = _get_job(job_id)
    if job.state == "error":
        raise HTTPException(job.status_code or 400, job.error)
    if job.state == "cancelled":
        raise HTTPException(409, "This job was cancelled.")
    if job.state != "done" or not job.result:
        raise HTTPException(409, "This job has not finished yet.")
    path = job.result["path"]
    if not path.exists():
        raise HTTPException(410, "The result of this job has been removed. Run it again.")
    return FileResponse(str(path), media_type=job.result["media_type"], filename=job.result["filename"])


# ---------------------------------------------------------------- one-shot routes

def _sync(op: str, uploads: List[UploadFile], params: dict) -> FileResponse:
    """Run an operation and answer with the file. Blocks until ffmpeg is done."""
    with _job() as tmp:
        srcs = [_save(u, tmp, f"input{i:04d}" if len(uploads) > 1 else "input") for i, u in enumerate(uploads)]
        res = OPS[op](Runner(), tmp, srcs, [_probe(srcs[0])], params)
        return _send(res["path"], tmp, res["filename"], res["media_type"])


@router.post("/audio-convert")
def audio_convert(file: UploadFile = File(...), format: str = Form("mp3"), bitrate: int = Form(192), sample_rate: int = Form(0), channels: int = Form(0),
                  quality: str = Form(""), bit_depth: int = Form(16)):
    return _sync("audio-convert", [file], dict(format=format, bitrate=bitrate, sample_rate=sample_rate, channels=channels, quality=quality, bit_depth=bit_depth))


@router.post("/extract-audio")
def extract_audio(file: UploadFile = File(...), format: str = Form("mp3"), bitrate: int = Form(192)):
    return _sync("extract-audio", [file], dict(format=format, bitrate=bitrate))


@router.post("/audio-pitch")
def audio_pitch(file: UploadFile = File(...), semitones: float = Form(2), format: str = Form("mp3"), bitrate: int = Form(192), formant: bool = Form(False)):
    """Shift pitch without changing length."""
    return _sync("audio-stretch", [file], dict(semitones=semitones, format=format, bitrate=bitrate, formant=formant))


@router.post("/audio-tempo")
def audio_tempo(file: UploadFile = File(...), tempo: float = Form(1.25), format: str = Form("mp3"), bitrate: int = Form(192)):
    """Change speed without changing pitch."""
    return _sync("audio-stretch", [file], dict(tempo=tempo, format=format, bitrate=bitrate))


@router.post("/mute-video")
def mute_video(file: UploadFile = File(...)):
    return _sync("mute-video", [file], {})


@router.post("/video-convert")
def video_convert(file: UploadFile = File(...), format: str = Form("mp4"), codec: str = Form("auto"), quality: str = Form("medium")):
    return _sync("video-convert", [file], dict(format=format, codec=codec, quality=quality))


@router.post("/video-compress")
def video_compress(file: UploadFile = File(...), crf: int = Form(28), preset: str = Form("medium"), target_mb: float = Form(0),
                   max_height: int = Form(0), audio_kbps: int = Form(128), codec: str = Form("h264"), hardware: bool = Form(False)):
    return _sync("video-compress", [file], dict(crf=crf, preset=preset, target_mb=target_mb, max_height=max_height, audio_kbps=audio_kbps, codec=codec, hardware=hardware))


@router.post("/video-trim")
def video_trim(file: UploadFile = File(...), start: float = Form(0), end: float = Form(0), mode: str = Form("precise")):
    return _sync("video-trim", [file], dict(start=start, end=end, mode=mode))


@router.post("/video-crop")
def video_crop(file: UploadFile = File(...), width: int = Form(...), height: int = Form(...), x: int = Form(0), y: int = Form(0)):
    return _sync("video-crop", [file], dict(width=width, height=height, x=x, y=y))


@router.post("/video-resize")
def video_resize(file: UploadFile = File(...), width: int = Form(0), height: int = Form(0)):
    return _sync("video-resize", [file], dict(width=width, height=height))


@router.post("/video-rotate")
def video_rotate(file: UploadFile = File(...), rotation: str = Form("90"), lossless: bool = Form(False)):
    return _sync("video-rotate", [file], dict(rotation=rotation, lossless=lossless))


@router.post("/video-speed")
def video_speed(file: UploadFile = File(...), speed: float = Form(2), keep_audio: bool = Form(True)):
    return _sync("video-speed", [file], dict(speed=speed, keep_audio=keep_audio))


@router.post("/video-to-gif")
def video_to_gif(file: UploadFile = File(...), fps: float = Form(12), width: int = Form(480), start: float = Form(0), duration: float = Form(0),
                 loop: bool = Form(True), format: str = Form("gif")):
    return _sync("video-to-gif", [file], dict(fps=fps, width=width, start=start, duration=duration, loop=loop, format=format))


@router.post("/images-to-gif")
def images_to_gif(files: List[UploadFile] = File(...), delay_ms: int = Form(500), width: int = Form(480), background: str = Form("white"),
                  loop: bool = Form(True), format: str = Form("gif")):
    return _sync("images-to-gif", list(files), dict(delay_ms=delay_ms, width=width, background=background, loop=loop, format=format))


@router.post("/images-to-video")
def images_to_video(files: List[UploadFile] = File(...), seconds: float = Form(5), durations: str = Form(""), fps: int = Form(30), width: int = Form(0)):
    """An MP4 from pictures in upload order: PowerPoint to video sends the drawn slides here when the browser cannot encode video."""
    return _sync("images-to-video", list(files), dict(seconds=seconds, durations=durations, fps=fps, width=width))


@router.post("/video-frames")
def video_frames(file: UploadFile = File(...), interval: float = Form(1), format: str = Form("jpg"), width: int = Form(0)):
    return _sync("video-frames", [file], dict(interval=interval, format=format, width=width))


@router.post("/video-thumbnails")
def video_thumbnails(file: UploadFile = File(...), layout: str = Form("grid"), columns: int = Form(4), rows: int = Form(3),
                     count: int = Form(12), width: int = Form(320), format: str = Form("jpg")):
    return _sync("video-thumbnails", [file], dict(layout=layout, columns=columns, rows=rows, count=count, width=width, format=format))
