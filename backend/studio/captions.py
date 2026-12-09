"""Captions from a transcript: cues, SRT and WebVTT, ASS for burning in, and the ffmpeg arguments
that draw them (Auto captions and Auto clips, studio/media_routes.py).

Plain Python with no imports beyond the standard library, so it loads with the media routes at no
cost and is tested on its own (tests/test_captions_clips.py). The app builds the same cues from an
edited transcript in studio/src/tools/media/_captions.ts; tests/fixtures/captions holds a
transcript and the SRT both must produce.

A transcript is {"language", "duration", "segments": [{"start", "end", "text", "words": [{"start",
"end", "text", "glue"?}]}]}. Times are seconds. `glue` marks a word written straight after the one
before, with no space (Chinese, Japanese, Thai and the like).
"""
from __future__ import annotations

import math
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

SENTENCE_END = re.compile(r"[.!?。！？؟।]['\"”’)\]]*$")
MAX_WORDS = 200_000

# ---------------------------------------------------------------- words


def _num(v: Any, default: float = 0.0) -> float:
    try:
        f = float(v)
        return f if math.isfinite(f) else default
    except (TypeError, ValueError):
        return default


def spread(text: str, start: float, end: float) -> List[Dict[str, Any]]:
    """Words for a line with no word times: the span shared out by the length of each word."""
    parts = [w for w in re.split(r"\s+", text.strip()) if w]
    if not parts:
        return []
    end = max(end, start + 0.2 * len(parts))
    weights = [len(w) + 2 for w in parts]
    total, t, out = sum(weights), start, []
    for w, k in zip(parts, weights):
        d = (end - start) * k / total
        out.append({"start": round(t, 3), "end": round(t + d, 3), "text": w})
        t += d
    return out


def words_of(segments: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Every word of a transcript in time order. A segment whose text was edited so that it no longer
    matches its words gets its words shared out across its span again."""
    out: List[Dict[str, Any]] = []
    for seg in segments or []:
        if not isinstance(seg, dict):
            continue
        text = str(seg.get("text") or "").strip()
        start, end = _num(seg.get("start")), _num(seg.get("end"))
        words = [w for w in (seg.get("words") or []) if isinstance(w, dict) and str(w.get("text") or "").strip()]
        if words and join_words(words) == text:
            for w in words:
                item = {"start": _num(w.get("start"), start), "end": _num(w.get("end"), end), "text": str(w["text"]).strip()}
                if w.get("glue"):
                    item["glue"] = True
                out.append(item)
        elif text:
            out += spread(text, start, end)
        if len(out) > MAX_WORDS:
            raise ValueError("The transcript is too long.")
    # Times never run backwards and every word lasts a moment.
    last = 0.0
    for w in out:
        w["start"] = max(w["start"], last)
        w["end"] = max(w["end"], w["start"] + 0.05)
        last = w["start"]
    return out


def join_words(words: Iterable[Dict[str, Any]]) -> str:
    text = ""
    for w in words:
        t = str(w.get("text") or "").strip()
        text += t if (w.get("glue") or not text) else " " + t
    return text


def words_between(words: List[Dict[str, Any]], start: float, end: float, shift: bool = True) -> List[Dict[str, Any]]:
    """The words of a clip, with times from the clip's start when `shift` is set."""
    out = []
    for w in words:
        if w["end"] <= start + 0.02 or w["start"] >= end - 0.02:
            continue
        s, e = max(w["start"], start), min(w["end"], end)
        item = dict(w, start=round(s - start if shift else s, 3), end=round(e - start if shift else e, 3))
        out.append(item)
    return out


# ---------------------------------------------------------------- cues


def split_even(words: List[Dict[str, Any]], n: int) -> List[List[Dict[str, Any]]]:
    """Cut words into at most `n` runs of about the same number of characters, in order."""
    n = max(1, min(int(n), len(words)))
    if n == 1:
        return [list(words)] if words else []
    target = len(join_words(words)) / n
    out: List[List[Dict[str, Any]]] = [[]]
    for i, w in enumerate(words):
        cur = out[-1]
        if cur and len(out) < n:
            now = len(join_words(cur))
            after = len(join_words(cur + [w]))
            # Cut before this word when that leaves the run nearer the target, or when the words left are
            # only just enough for one each in the runs still to come.
            if abs(now - target) <= abs(after - target) or len(words) - i <= n - len(out):
                out.append([])
        out[-1].append(w)
    return out


def lines_of(words: List[Dict[str, Any]], max_chars: int, max_lines: int) -> Optional[List[List[Dict[str, Any]]]]:
    """Words laid out on the fewest balanced lines of at most `max_chars` (a single over-long word may
    have a line to itself). None when they need more than `max_lines` lines."""
    for k in range(1, min(max_lines, len(words)) + 1):
        lines = split_even(words, k)
        if all(len(l) == 1 or len(join_words(l)) <= max_chars for l in lines):
            return lines
    return None


def build_cues(words: List[Dict[str, Any]], max_chars: int = 32, max_lines: int = 2, max_duration: float = 6.0,
               pause: float = 0.8, min_duration: float = 0.8) -> List[Dict[str, Any]]:
    """Group words into cues of at most `max_lines` lines of at most `max_chars` characters.

    Words are first cut into phrases at the end of each sentence and at pauses longer than `pause`. A
    phrase too long for one cue is shared out over the fewest cues that hold it, as evenly as the words
    allow (so a sentence never leaves one word alone on the screen), and no cue lasts longer than
    `max_duration` unless it is a single word. Lines in a cue are balanced the same way. A word longer
    than a line gets a line of its own."""
    max_chars = max(4, int(max_chars))
    max_lines = max(1, int(max_lines))
    phrases: List[List[Dict[str, Any]]] = []
    for w in words:
        prev = phrases[-1][-1] if phrases else None
        if prev is None or w["start"] - prev["end"] > pause or SENTENCE_END.search(prev["text"]):
            phrases.append([])
        phrases[-1].append(w)

    cues: List[Dict[str, Any]] = []
    for phrase in phrases:
        n = max(1, math.ceil(len(join_words(phrase)) / (max_chars * max_lines)))
        while True:
            chunks = split_even(phrase, n)
            laid = [lines_of(c, max_chars, max_lines) for c in chunks]
            fits = all(l is not None and (len(c) == 1 or c[-1]["end"] - c[0]["start"] <= max_duration) for c, l in zip(chunks, laid))
            if fits or n >= len(phrase):
                break
            n += 1
        for c, l in zip(chunks, laid):
            cues.append({"start": c[0]["start"], "end": c[-1]["end"], "lines": l or [c]})
    # Hold each cue on screen a little longer than its last word, without running into the next one.
    for i, c in enumerate(cues):
        nxt = cues[i + 1]["start"] if i + 1 < len(cues) else math.inf
        end = max(c["end"] + 0.25, c["start"] + min_duration)
        c["end"] = round(max(c["end"], min(end, nxt)), 3)
        c["start"] = round(c["start"], 3)
    return cues


def cue_lines(cue: Dict[str, Any], upper: bool = False) -> List[str]:
    out = [join_words(l) for l in cue["lines"]]
    return [l.upper() for l in out] if upper else out


def clock(sec: float, sep: str = ",") -> str:
    ms = max(0, int(round(sec * 1000)))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"


def to_srt(cues: List[Dict[str, Any]], upper: bool = False) -> str:
    blocks = [f"{i}\n{clock(c['start'])} --> {clock(c['end'])}\n" + "\n".join(cue_lines(c, upper)) for i, c in enumerate(cues, 1)]
    return "\n\n".join(blocks) + ("\n" if blocks else "")


def _vtt_text(line: str) -> str:
    return line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("-->", "--&gt;")


def to_vtt(cues: List[Dict[str, Any]], upper: bool = False) -> str:
    blocks = [f"{clock(c['start'], '.')} --> {clock(c['end'], '.')}\n" + "\n".join(_vtt_text(l) for l in cue_lines(c, upper)) for c in cues]
    return "WEBVTT\n\n" + "\n\n".join(blocks) + ("\n" if blocks else "")


def to_text(segments: Iterable[Dict[str, Any]], stamps: bool = True) -> str:
    """A readable transcript: one segment per line, with its start time."""
    lines = []
    for s in segments:
        t = str(s.get("text") or "").strip()
        if t:
            lines.append(f"[{clock(_num(s.get('start')), '.')[:-4]}] {t}" if stamps else t)
    return "\n".join(lines) + ("\n" if lines else "")


# ---------------------------------------------------------------- style

POSITIONS = ("bottom", "middle", "top")
HIGHLIGHTS = ("none", "word", "karaoke")
STYLE_DEFAULTS: Dict[str, Any] = {
    "size": 5.0,          # % of the picture's height
    "position": "bottom",
    "margin": 8.0,        # % of the height, from the top or bottom edge
    "color": "#ffffff",
    "highlight": "#ffd400",
    "outline": "#000000",
    "box": False,
    "box_opacity": 60,    # % for the box behind the text
    "bold": True,
    "uppercase": False,
    "mode": "none",       # word highlight: none, word (the word being said), karaoke (fills as it is said)
    "max_chars": 32,
    "lines": 2,
}


def _colour(v: Any, fallback: str) -> str:
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(v or "").strip())
    return f"#{m.group(1).lower()}" if m else fallback


def parse_style(raw: Any) -> Dict[str, Any]:
    """A caption style from the app, every value checked and clamped (unknown keys are ignored)."""
    p = raw if isinstance(raw, dict) else {}
    d = STYLE_DEFAULTS

    def num(key, lo, hi):
        v = _num(p.get(key), d[key])
        return min(hi, max(lo, v))

    return {
        "size": num("size", 2, 15), "position": p.get("position") if p.get("position") in POSITIONS else d["position"],
        "margin": num("margin", 0, 45), "color": _colour(p.get("color"), d["color"]),
        "highlight": _colour(p.get("highlight"), d["highlight"]), "outline": _colour(p.get("outline"), d["outline"]),
        "box": bool(p.get("box", d["box"])), "box_opacity": int(num("box_opacity", 0, 100)),
        "bold": bool(p.get("bold", d["bold"])), "uppercase": bool(p.get("uppercase", d["uppercase"])),
        "mode": p.get("mode") if p.get("mode") in HIGHLIGHTS else d["mode"],
        "max_chars": int(num("max_chars", 8, 80)), "lines": int(num("lines", 1, 3)),
    }


def ass_colour(hex_colour: str, alpha: int = 0) -> str:
    """#RRGGBB and an alpha (0 opaque .. 255 clear) to ASS's &HAABBGGRR."""
    h = _colour(hex_colour, "#ffffff")[1:]
    return f"&H{alpha:02X}{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def _tag_colour(hex_colour: str) -> str:
    """#RRGGBB as an override tag colour, &HBBGGRR&."""
    h = _colour(hex_colour, "#ffffff")[1:]
    return f"&H{h[4:6]}{h[2:4]}{h[0:2]}&".upper()


def _ass_time(sec: float) -> str:
    cs = max(0, int(round(sec * 100)))
    h, cs = divmod(cs, 360_000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _ass_escape(text: str) -> str:
    """Braces start override tags and a backslash starts an escape in ASS: neither may come from the text."""
    return text.replace("\\", "⧵").replace("{", "(").replace("}", ")").replace("\n", " ")


def to_ass(cues: List[Dict[str, Any]], style: Dict[str, Any], width: int, height: int) -> str:
    """An ASS script that draws the cues on a `width` x `height` picture in the given style."""
    st = parse_style(style)
    width, height = max(16, int(width)), max(16, int(height))
    size = max(8, round(height * st["size"] / 100))
    margin_v = round(height * st["margin"] / 100)
    margin_h = round(width * 0.05)
    align = {"bottom": 2, "middle": 5, "top": 8}[st["position"]]
    base, hi = ass_colour(st["color"]), ass_colour(st["highlight"])
    box_alpha = round(255 * (100 - st["box_opacity"]) / 100)
    if st["box"]:
        outline_c, border, outline, shadow = ass_colour(st["outline"], box_alpha), 3, max(2, round(size * 0.18)), 0
    else:
        outline_c, border, outline, shadow = ass_colour(st["outline"]), 1, max(1, round(size * 0.08)), 0
    karaoke = st["mode"] == "karaoke"
    # With karaoke timing (\kf) ASS fills each word from SecondaryColour to PrimaryColour as it is said.
    primary, secondary = (hi, base) if karaoke else (base, hi)
    head = "\n".join([
        "[Script Info]", "; Made by Devvy (Auto captions)", "ScriptType: v4.00+", f"PlayResX: {width}", f"PlayResY: {height}",
        "WrapStyle: 0", "ScaledBorderAndShadow: yes", "YCbCr Matrix: TV.709", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
        "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Default,Arial,{size},{primary},{secondary},{outline_c},{ass_colour(st['outline'], box_alpha)},{-1 if st['bold'] else 0},0,0,0,"
        f"100,100,0,0,{border},{outline},{shadow},{align},{margin_h},{margin_h},{margin_v},1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ])
    events: List[str] = []
    up = (lambda s: s.upper()) if st["uppercase"] else (lambda s: s)

    def line_text(words: List[Dict[str, Any]], current: Optional[int] = None, offset: int = 0) -> str:
        out = ""
        for k, w in enumerate(words):
            t = _ass_escape(up(str(w["text"])))
            if current is not None and offset + k == current:
                t = "{\\1c" + _tag_colour(st["highlight"]) + "}" + t + "{\\1c" + _tag_colour(st["color"]) + "}"
            out += t if (w.get("glue") or not out) else " " + t
        return out

    for c in cues:
        lines = c["lines"]
        if st["mode"] == "word":
            flat = [w for l in lines for w in l]
            for i, w in enumerate(flat):
                s = c["start"] if i == 0 else w["start"]
                e = flat[i + 1]["start"] if i + 1 < len(flat) else c["end"]
                if e - s < 0.01:
                    continue
                parts, off = [], 0
                for l in lines:
                    parts.append(line_text(l, i, off))
                    off += len(l)
                events.append(f"Dialogue: 0,{_ass_time(s)},{_ass_time(e)},Default,,0,0,0,," + "\\N".join(parts))
        elif karaoke:
            # \k times add up from the start of the event, so they are kept in whole centiseconds to avoid drift.
            done, parts = 0, []
            for l in lines:
                text = ""
                for w in l:
                    text += "" if (w.get("glue") or not text) else " "
                    gap = round((w["start"] - c["start"]) * 100) - done
                    if gap >= 1:
                        text += "{\\k%d}" % gap
                        done += gap
                    dur = max(1, round((w["end"] - c["start"]) * 100) - done)
                    text += "{\\kf%d}" % dur + _ass_escape(up(str(w["text"])))
                    done += dur
                parts.append(text)
            events.append(f"Dialogue: 0,{_ass_time(c['start'])},{_ass_time(c['end'])},Default,,0,0,0,," + "\\N".join(parts))
        else:
            events.append(f"Dialogue: 0,{_ass_time(c['start'])},{_ass_time(c['end'])},Default,,0,0,0,," + "\\N".join(line_text(l) for l in lines))
    return head + "\n" + "\n".join(events) + "\n"


def cues_for(words: List[Dict[str, Any]], style: Dict[str, Any]) -> List[Dict[str, Any]]:
    st = parse_style(style)
    return build_cues(words, max_chars=st["max_chars"], max_lines=st["lines"])


# ---------------------------------------------------------------- picture geometry and ffmpeg arguments

ASPECTS = {"9:16": (9, 16), "1:1": (1, 1), "4:5": (4, 5), "16:9": (16, 9)}
# The size the short-video sites ask for, per shape. A clip is scaled towards it, never past twice the
# size of its crop (more would only blur), and never larger than it.
STANDARD = {"9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350), "16:9": (1920, 1080)}
MAX_UPSCALE = 2.0


def _even(n: float) -> int:
    return max(2, int(round(n / 2)) * 2)


def crop_box(src_w: int, src_h: int, aspect: str, pos: float = 0.5) -> Dict[str, int]:
    """The part of the picture to keep for an aspect ratio ("9:16", "1:1", "4:5", "16:9" or "source"),
    and the size to scale it to.

    `pos` (0 to 1) places the crop across the spare width, or the spare height when the picture is
    taller than the shape: 0 is the left (top) edge, 0.5 the centre, 1 the right (bottom) edge.
    """
    src_w, src_h = max(2, int(src_w)), max(2, int(src_h))
    pos = min(1.0, max(0.0, float(pos)))
    if aspect not in ASPECTS:
        f = min(1.0, 1920 / max(src_w, src_h))
        return {"w": src_w - src_w % 2, "h": src_h - src_h % 2, "x": 0, "y": 0, "out_w": _even(src_w * f), "out_h": _even(src_h * f)}
    aw, ah = ASPECTS[aspect]
    if src_w * ah > src_h * aw:   # wider than the shape: crop the sides
        ch = src_h - src_h % 2
        cw = min(src_w - src_w % 2, _even(ch * aw / ah))
        x, y = int(round((src_w - cw) * pos)), 0
    else:                          # taller than the shape: crop top and bottom
        cw = src_w - src_w % 2
        ch = min(src_h - src_h % 2, _even(cw * ah / aw))
        x, y = 0, int(round((src_h - ch) * pos))
    x, y = max(0, min(x, src_w - cw)), max(0, min(y, src_h - ch))
    std_w, _ = STANDARD[aspect]
    f = min(std_w / cw, MAX_UPSCALE)
    out_w = _even(cw * f)
    out_h = _even(out_w * ah / aw)
    return {"w": int(cw), "h": int(ch), "x": int(x), "y": int(y), "out_w": int(out_w), "out_h": int(out_h)}


def filter_path(path) -> str:
    """A file path inside a filter argument: backslashes, colons and quotes have meaning there."""
    return str(path).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")


def burn_args(src, ass_path, out, venc: List[str]) -> List[str]:
    """ffmpeg arguments (after the program name and global flags) to draw an ASS file onto a whole video."""
    return ["-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-vf", f"ass=filename='{filter_path(ass_path)}'", *venc, str(out)]


def clip_args(src, start: float, end: float, box: Optional[Dict[str, int]], ass_path, out, venc: List[str]) -> List[str]:
    """ffmpeg arguments for one clip: cut [start, end), crop and scale to `box`, draw the captions.

    The seek goes before the input, so frame times restart at zero and the ASS file is timed from the
    clip's start."""
    vf: List[str] = []
    if box:
        vf.append(f"crop={box['w']}:{box['h']}:{box['x']}:{box['y']}")
        if (box["out_w"], box["out_h"]) != (box["w"], box["h"]):
            vf.append(f"scale={box['out_w']}:{box['out_h']}:flags=lanczos")
        vf.append("setsar=1")
    if ass_path is not None:
        vf.append(f"ass=filename='{filter_path(ass_path)}'")
    args = ["-ss", f"{start:.3f}", "-t", f"{max(0.05, end - start):.3f}", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?"]
    if vf:
        args += ["-vf", ",".join(vf)]
    return [*args, *venc, str(out)]


def size_of(box: Optional[Dict[str, int]], src_w: int, src_h: int) -> Tuple[int, int]:
    return (box["out_w"], box["out_h"]) if box else (src_w, src_h)
