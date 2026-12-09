"""Video watermark, join and reframe: the ffmpeg arguments, as plain functions.

No imports beyond the standard library and nothing here runs ffmpeg, so every argument list is unit-tested
in tests/test_video_extras.py. The jobs that run them (and check the uploads) are in media_routes.py, which
passes its own encoder arguments in (`venc`), so these use the same encoders as every other video job.

Values that end up inside a filter string are numbers formatted here or one of a fixed set of choices.
Text for a watermark is never put in the filter string: it is written to a file and read with `textfile`.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

# Where a watermark sits. Each is (horizontal, vertical): 0 = left/top edge, 1 = centre, 2 = right/bottom edge.
POSITIONS: Dict[str, Tuple[int, int]] = {
    "top-left": (0, 0), "top": (1, 0), "top-right": (2, 0),
    "left": (0, 1), "center": (1, 1), "right": (2, 1),
    "bottom-left": (0, 2), "bottom": (1, 2), "bottom-right": (2, 2),
}
FITS = ("pad", "blur", "crop")
# Canvas sizes offered for join and reframe.
CANVASES: Dict[str, Tuple[int, int]] = {
    "1920x1080": (1920, 1080), "1280x720": (1280, 720), "1080x1920": (1080, 1920), "720x1280": (720, 1280),
    "1080x1080": (1080, 1080), "1080x1350": (1080, 1350), "3840x2160": (3840, 2160),
}
MAX_JOIN = 50


class SpecError(ValueError):
    """A setting that cannot work; the message is shown to the user."""


def even(n: float) -> int:
    return max(2, int(round(n / 2)) * 2)


def colour(v: Any, fallback: str = "black") -> str:
    """#RRGGBB as ffmpeg's 0xRRGGBB, or the fallback. Never passes anything else into a filter."""
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(v or "").strip())
    return f"0x{m.group(1).upper()}" if m else fallback


def _f(x: float) -> str:
    """A number for a filter string: no exponent, no trailing zeros."""
    s = f"{x:.4f}".rstrip("0").rstrip(".")
    return s if s not in ("", "-0") else "0"


# ---------------------------------------------------------------- watermark

def place(position: str, mx: int, my: int, ow: str = "w", oh: str = "h", mw: str = "W", mh: str = "H") -> Tuple[str, str]:
    """x and y expressions for an overlay of size (ow, oh) on a picture (mw, mh), `mx` and `my` pixels in from the edge
    it is anchored to. At the centre the offsets move it right and down."""
    if position not in POSITIONS:
        raise SpecError(f"Position must be one of: {', '.join(POSITIONS)}.")
    hx, vy = POSITIONS[position]
    x = [str(mx), f"({mw}-{ow})/2+{mx}", f"{mw}-{ow}-{mx}"][hx].replace("+-", "-").replace("--", "+")
    y = [str(my), f"({mh}-{oh})/2+{my}", f"{mh}-{oh}-{my}"][vy].replace("+-", "-").replace("--", "+")
    return x, y


def fade_alpha(fade_in: float, fade_out: float, duration: float) -> str:
    """An alpha expression (0..1 over time t) that fades in over `fade_in` seconds and out over the last `fade_out`."""
    parts = []
    if fade_in > 0:
        parts.append(f"min(1,t/{_f(fade_in)})")
    if fade_out > 0 and duration > 0:
        parts.append(f"min(1,max(0,({_f(duration)}-t)/{_f(fade_out)}))")
    if not parts:
        return "1"
    return parts[0] if len(parts) == 1 else f"min({parts[0]},{parts[1]})"


def watermark_spec(p: Dict[str, Any], width: int, height: int, duration: float) -> Dict[str, Any]:
    """Check and normalise watermark settings against the video's size. Sizes are fractions of the video's width
    (logo) or height (text), so the same settings look the same on a 720p and a 4K file."""
    def num(key, default, lo, hi, label):
        try:
            v = float(p.get(key, default) if p.get(key) not in (None, "") else default)
        except (TypeError, ValueError):
            raise SpecError(f"{label} must be a number.")
        if not (lo <= v <= hi):
            raise SpecError(f"{label} must be between {lo:g} and {hi:g}.")
        return v
    kind = str(p.get("kind") or "image")
    if kind not in ("image", "text"):
        raise SpecError("Watermark must be image or text.")
    position = str(p.get("position") or "bottom-right")
    if position not in POSITIONS:
        raise SpecError(f"Position must be one of: {', '.join(POSITIONS)}.")
    margin = num("margin", 3, 0, 40, "Margin")
    ox, oy = num("offset_x", 0, -100, 100, "Horizontal offset"), num("offset_y", 0, -100, 100, "Vertical offset")
    opacity = num("opacity", 80, 0, 100, "Opacity") / 100
    scale = num("scale", 15, 1, 100, "Logo width")
    text_size = num("text_size", 5, 1, 30, "Text size")
    fade_in, fade_out = num("fade_in", 0, 0, 60, "Fade in"), num("fade_out", 0, 0, 60, "Fade out")
    if duration > 0 and fade_in + fade_out > duration:
        raise SpecError(f"The fades ({fade_in:g} + {fade_out:g} s) are longer than the video ({duration:.1f} s).")
    # Margin is a share of the shorter side, so it is the same visual gap on wide and tall videos.
    # The offsets move it right and down (as a share of the width and height) whichever edge it is anchored to.
    m = int(round(min(width, height) * margin / 100))
    hx, vy = POSITIONS[position]
    dx, dy = int(round(width * ox / 100)), int(round(height * oy / 100))
    return {
        "kind": kind, "position": position, "opacity": opacity,
        "mx": (0 if hx == 1 else m) + (-dx if hx == 2 else dx),
        "my": (0 if vy == 1 else m) + (-dy if vy == 2 else dy),
        "logo_w": even(width * scale / 100), "font_px": max(8, int(round(height * text_size / 100))),
        "fade_in": fade_in, "fade_out": fade_out, "duration": duration,
        "colour": colour(p.get("colour"), "white"), "shadow": bool(p.get("shadow", True)), "box": bool(p.get("box", False)),
    }


def watermark_filter(spec: Dict[str, Any], textfile: Optional[str] = None) -> str:
    """The -filter_complex graph: [0:v] is the video, [1:v] the logo (image watermark). Ends in [v]."""
    alpha = fade_alpha(spec["fade_in"], spec["fade_out"], spec["duration"])
    if spec["kind"] == "text":
        if not textfile:
            raise SpecError("Type the watermark text.")
        x, y = place(spec["position"], spec["mx"], spec["my"], "text_w", "text_h", "w", "h")
        op = _f(spec["opacity"])
        parts = [f"textfile='{textfile}'", f"fontsize={spec['font_px']}", f"fontcolor={spec['colour']}@{op}",
                 f"x='{x}'", f"y='{y}'", f"alpha='{alpha}'"]
        if spec["shadow"]:
            parts += [f"shadowcolor=0x000000@{_f(spec['opacity'] * 0.6)}", f"shadowx={max(1, spec['font_px'] // 20)}", f"shadowy={max(1, spec['font_px'] // 20)}"]
        if spec["box"]:
            parts += [f"box=1", f"boxcolor=0x000000@{_f(spec['opacity'] * 0.5)}", f"boxborderw={max(2, spec['font_px'] // 4)}"]
        return f"[0:v]drawtext={':'.join(parts)},format=yuv420p[v]"
    x, y = place(spec["position"], spec["mx"], spec["my"])
    logo = f"[1:v]scale={spec['logo_w']}:-1:flags=lanczos,format=rgba,colorchannelmixer=aa={_f(spec['opacity'])}"
    fade = []
    if spec["fade_in"] > 0:
        fade.append(f"fade=t=in:st=0:d={_f(spec['fade_in'])}:alpha=1")
    if spec["fade_out"] > 0 and spec["duration"] > 0:
        fade.append(f"fade=t=out:st={_f(max(0.0, spec['duration'] - spec['fade_out']))}:d={_f(spec['fade_out'])}:alpha=1")
    logo = ",".join([logo, *fade])
    return f"{logo}[wm];[0:v][wm]overlay=x='{x}':y='{y}':shortest=1:format=auto,format=yuv420p[v]"


def watermark_args(src, out, spec: Dict[str, Any], venc: List[str], logo=None, textfile: Optional[str] = None) -> List[str]:
    args = ["-i", str(src)]
    if spec["kind"] == "image":
        if logo is None:
            raise SpecError("Add a logo image.")
        # Loop the still so its fades run over time; overlay stops at the end of the video (shortest=1).
        args += ["-loop", "1", "-i", str(logo)]
    graph = watermark_filter(spec, textfile)
    return [*args, "-filter_complex", graph, "-map", "[v]", "-map", "0:a:0?", *venc, str(out)]


# ---------------------------------------------------------------- join

def clip_facts(info: Dict[str, Any]) -> Dict[str, Any]:
    """What matters about one input for joining, from ffprobe's JSON."""
    streams = [s for s in info.get("streams", []) if not (s.get("disposition") or {}).get("attached_pic")]
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    dur = 0.0
    for src in (info.get("format", {}), *(info.get("streams", []))):
        try:
            d = float(src.get("duration"))
            if d > 0:
                dur = d
                break
        except (TypeError, ValueError):
            continue
    rot = 0
    for sd in (v or {}).get("side_data_list", []) or []:
        try:
            rot = int(float(sd.get("rotation", 0)))
        except (TypeError, ValueError):
            pass
    w, h = int((v or {}).get("width") or 0), int((v or {}).get("height") or 0)
    if abs(rot) % 180 == 90:
        w, h = h, w
    return {
        "duration": dur, "has_video": v is not None, "has_audio": a is not None,
        "vcodec": (v or {}).get("codec_name"), "width": w, "height": h, "rotation": rot,
        "pix_fmt": (v or {}).get("pix_fmt"), "fps": str((v or {}).get("r_frame_rate") or ""), "profile": (v or {}).get("profile"),
        "acodec": (a or {}).get("codec_name"), "sample_rate": str((a or {}).get("sample_rate") or ""), "channels": (a or {}).get("channels"),
    }


def copy_blocker(facts: Sequence[Dict[str, Any]]) -> Optional[str]:
    """Why the clips cannot be joined by copying their streams, or None when they can (same codec, size, frame rate,
    pixel format and sound format, no rotation flags)."""
    if not facts:
        return "There are no clips."
    first = facts[0]
    if not first["has_video"]:
        return "The first file has no video."
    keys = [("vcodec", "video codec"), ("width", "width"), ("height", "height"), ("pix_fmt", "pixel format"), ("fps", "frame rate"),
            ("profile", "codec profile"), ("has_audio", "sound"), ("acodec", "audio codec"), ("sample_rate", "sample rate"), ("channels", "channels")]
    for i, f in enumerate(facts[1:], start=2):
        if not f["has_video"]:
            return f"File {i} has no video."
        for k, label in keys:
            if f[k] != first[k]:
                return f"File {i} has a different {label} from file 1."
    if any(f["rotation"] for f in facts):
        return "A clip has a rotation flag."
    return None


def concat_list(paths: Sequence[Any]) -> str:
    """The concat demuxer's list file. A ' inside a path is written as '\\'' as the demuxer expects."""
    return "".join("file '" + str(p).replace("'", "'\\''") + "'\n" for p in paths)


def fit_chain(w: int, h: int, fit: str, fill: str = "black", tag: str = "") -> str:
    """Filters that bring one picture to exactly w x h: letterbox (pad), blurred copy behind (blur) or fill and cut (crop).
    For blur the chain splits the stream, so it needs an input label in front and gives one output."""
    if fit not in FITS:
        raise SpecError(f"Fit must be one of: {', '.join(FITS)}.")
    if fit == "crop":
        return f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h},setsar=1"
    inner = f"scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos"
    if fit == "pad":
        return f"{inner},pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color={fill},setsar=1"
    # blur: a cover-scaled, blurred copy behind the whole picture
    # `tag` keeps the inner labels apart when several clips are fitted in one graph.
    return (f"split=2[bg{tag}][fg{tag}];[bg{tag}]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},gblur=sigma=40,eq=brightness=-0.08[bgb{tag}];"
            f"[fg{tag}]{inner}[fgs{tag}];[bgb{tag}][fgs{tag}]overlay=(W-w)/2:(H-h)/2,setsar=1")


def crossfade_offsets(durations: Sequence[float], fade: float) -> List[float]:
    """Where each xfade starts on the joined timeline: the clips so far, less one fade per join."""
    out, total = [], 0.0
    for i, d in enumerate(durations[:-1]):
        total += d
        out.append(round(total - fade * (i + 1), 3))
    return out


def join_graph(facts: Sequence[Dict[str, Any]], w: int, h: int, fps: float, fit: str = "pad", fill: str = "black",
               fade: float = 0.0, sample_rate: int = 48000) -> str:
    """The -filter_complex for a re-encoded join: every clip brought to the same size, frame rate and sound format
    (silence for a clip with none), then concatenated, or chained with crossfades. Ends in [v] and [a]."""
    n = len(facts)
    if n < 2:
        raise SpecError("Add at least two videos to join.")
    durs = [f["duration"] for f in facts]
    if any(d <= 0 for d in durs):
        raise SpecError("The length of a clip could not be read, so it cannot be joined.")
    if fade > 0 and fade > min(durs) / 2:
        raise SpecError(f"The crossfade ({fade:g} s) must be at most half the shortest clip ({min(durs):.2f} s).")
    parts = []
    r = _f(fps)
    for i, f in enumerate(facts):
        chain = fit_chain(w, h, fit, fill, str(i))
        tail = f"fps={r},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS"
        parts.append(f"[{i}:v:0]{chain},{tail}[v{i}]" if fit != "blur" else f"[{i}:v:0]{chain}[vb{i}];[vb{i}]{tail}[v{i}]")
        d = _f(f["duration"])
        if f["has_audio"]:
            parts.append(f"[{i}:a:0]aresample={sample_rate},aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:{d},asetpts=PTS-STARTPTS[a{i}]")
        else:
            parts.append(f"anullsrc=r={sample_rate}:cl=stereo,atrim=0:{d},aformat=sample_fmts=fltp:channel_layouts=stereo[a{i}]")
    if fade <= 0:
        parts.append("".join(f"[v{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[v][a]")
        return ";".join(parts)
    offs = crossfade_offsets(durs, fade)
    fd = _f(fade)
    prev_v, prev_a = "v0", "a0"
    for i in range(1, n):
        last = i == n - 1
        ov, oa = ("v", "a") if last else (f"x{i}", f"y{i}")
        parts.append(f"[{prev_v}][v{i}]xfade=transition=fade:duration={fd}:offset={_f(offs[i - 1])}[{ov}]")
        parts.append(f"[{prev_a}][a{i}]acrossfade=d={fd}[{oa}]")
        prev_v, prev_a = ov, oa
    return ";".join(parts)


def joined_length(durations: Sequence[float], fade: float) -> float:
    return max(0.0, sum(durations) - fade * max(0, len(durations) - 1))


def join_args(srcs: Sequence[Any], graph: str, venc: List[str], out) -> List[str]:
    args: List[str] = []
    for s in srcs:
        args += ["-i", str(s)]
    return [*args, "-filter_complex", graph, "-map", "[v]", "-map", "[a]", *venc, str(out)]


def copy_join_args(listfile, out) -> List[str]:
    return ["-f", "concat", "-safe", "0", "-i", str(listfile), "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy",
            "-movflags", "+faststart", str(out)]


def join_canvas(choice: str, facts: Sequence[Dict[str, Any]]) -> Tuple[int, int]:
    """The joined video's size: a fixed canvas, or the first clip's (even) size."""
    if choice in CANVASES:
        return CANVASES[choice]
    if choice in ("", "first"):
        f = facts[0]
        if not f["width"] or not f["height"]:
            raise SpecError("The size of the first clip could not be read; choose a size.")
        return even(f["width"]), even(f["height"])
    raise SpecError(f"Size must be first or one of: {', '.join(CANVASES)}.")


def join_fps(choice: Any, facts: Sequence[Dict[str, Any]]) -> float:
    """A fixed rate, or the first clip's rate (30 when it cannot be read)."""
    try:
        v = float(choice)
        if v > 0:
            return min(120.0, v)
    except (TypeError, ValueError):
        pass
    a, _, b = (facts[0].get("fps") or "").partition("/")
    try:
        r = float(a) / float(b) if b else float(a)
    except (ValueError, ZeroDivisionError):
        r = 0.0
    return round(r, 3) if 1 <= r <= 120 else 30.0


# ---------------------------------------------------------------- reframe and platform fixes

def fit_args(src, out, w: int, h: int, fit: str, fill: str, venc: List[str], *, max_seconds: float = 0.0,
             fps: float = 0.0, keep_audio: bool = True) -> List[str]:
    """One video brought to w x h (or left at its size when w or h is 0), optionally cut to its first `max_seconds`
    and capped to a frame rate. Used by Reframe and by the platform checker's fixes."""
    chain = [fit_chain(w, h, fit, fill)] if w and h else ["scale=trunc(iw/2)*2:trunc(ih/2)*2"]
    if fps > 0:
        chain.append(f"fps={_f(fps)}")
    chain.append("format=yuv420p")
    graph = f"[0:v:0]{','.join(chain)}[v]"
    args = ["-i", str(src)]
    if max_seconds > 0:
        args = ["-t", _f(max_seconds), *args]
    args += ["-filter_complex", graph, "-map", "[v]"]
    args += ["-map", "0:a:0?"] if keep_audio else ["-an"]
    return [*args, *venc, str(out)]
