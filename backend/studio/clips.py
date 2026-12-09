"""Auto clips: find the parts of a long recording that work best as short clips, from its transcript
and loudness, with simple rules on this computer (no AI service).

Plain Python with no imports beyond the standard library; tested on fixture transcripts in
tests/test_captions_clips.py.

1. The words are split into sentences (at . ? ! and at long pauses).
2. Every run of whole sentences between about 0.7 and 1.3 times the target length is a candidate, so
   a clip always starts and ends on a sentence boundary.
3. Each candidate is scored from 0 to 100 on:
   - speech density: words per second (a clip that keeps talking holds attention),
   - energy: how loud it is next to the rest of the recording,
   - a hook: an opening question or a phrase such as "here's the secret" or "the biggest mistake",
   - keywords: the user's topics that it mentions,
   - silence: time with no speech, which counts against it,
   - a clean ending (it ends a sentence) and a length close to the target.
4. The best candidates that do not overlap are kept, up to the number asked for. Each says why it
   scored as it did.
"""
from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional, Sequence

from .captions import SENTENCE_END, join_words

# Opening lines that make people keep watching. Matched case-insensitively against a clip's first sentence.
HOOKS = [
    r"\bhere'?s (the|my|what|why|how|a|one)\b", r"\bthe (secret|truth|problem|trick|key|mistake|reason|lesson)\b",
    r"\b(biggest|most important|number one|#1|worst|best) (thing|mistake|lesson|reason|tip|advice|way|part)\b",
    r"\bnobody (tells|talks|knows)\b", r"\bno ?one (tells|talks|knows)\b", r"\byou (need|have) to\b", r"\bstop (doing|using)\b",
    r"\bwhat (if|happens|nobody)\b", r"\bimagine\b", r"\blet me tell you\b", r"\bi'?ll (tell|show) you\b", r"\bthe (one|only) thing\b",
    r"\b(\d+|two|three|four|five|seven|ten) (ways|reasons|things|tips|steps|mistakes|lessons)\b", r"\bhow to\b", r"\bwhy (do|does|did|is|are)\b",
    r"\bit turns out\b", r"\bthe real reason\b", r"\bi (was|am) wrong\b", r"\bunpopular opinion\b", r"\bsurprising\b",
    r"\bhave you ever\b", r"\bdid you know\b", r"\bthis (changed|is why)\b", r"\bsecret\b",
]
_HOOK_RE = [re.compile(h, re.I) for h in HOOKS]
# Words a clip should not start on: it would begin in the middle of a thought.
CONNECTORS = {"and", "but", "so", "or", "because", "which", "that", "then", "also", "um", "uh", "like"}

WEIGHTS = {"density": 0.22, "energy": 0.14, "hook": 0.2, "keywords": 0.16, "speech": 0.14, "ending": 0.06, "fit": 0.08}
MIN_TARGET, MAX_TARGET = 15.0, 60.0


def sentences(words: Sequence[Dict[str, Any]], pause: float = 1.2, longest: float = 25.0) -> List[Dict[str, Any]]:
    """Split words into sentences: at sentence-ending punctuation, at a pause longer than `pause`
    seconds, and (for speech with no punctuation) once a sentence passes `longest` seconds."""
    out: List[Dict[str, Any]] = []
    cur: List[Dict[str, Any]] = []

    def flush():
        if cur:
            out.append({"start": cur[0]["start"], "end": cur[-1]["end"], "words": list(cur), "text": join_words(cur)})
            cur.clear()

    for w in words:
        if cur and (w["start"] - cur[-1]["end"] > pause or w["end"] - cur[0]["start"] > longest):
            flush()
        cur.append(w)
        if SENTENCE_END.search(str(w["text"])):
            flush()
    flush()
    return out


def _speech_time(words: Sequence[Dict[str, Any]], start: float, end: float, bridge: float = 0.4) -> float:
    """Seconds of [start, end] with speech, counting gaps shorter than `bridge` between words as speech."""
    total, run_s, run_e = 0.0, None, None
    for w in words:
        s, e = max(start, w["start"]), min(end, w["end"])
        if e <= s:
            continue
        if run_e is not None and s - run_e <= bridge:
            run_e = max(run_e, e)
        else:
            if run_e is not None:
                total += run_e - run_s
            run_s, run_e = s, e
    if run_e is not None:
        total += run_e - run_s
    return total


def _keyword_hits(text: str, keywords: Sequence[str]) -> List[str]:
    low = text.lower()
    hits = []
    for k in keywords:
        k = k.strip().lower()
        if k and re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", low) and k not in hits:
            hits.append(k)
    return hits


def hook_of(text: str) -> Optional[str]:
    """The hook phrase a sentence opens with, or a question, or None."""
    for r in _HOOK_RE:
        m = r.search(text)
        if m:
            return m.group(0)
    return None


def _level(energy: Optional[Sequence[float]], hop: float, start: float, end: float) -> Optional[float]:
    if not energy or hop <= 0:
        return None
    a, b = int(start / hop), max(int(start / hop) + 1, int(math.ceil(end / hop)))
    vals = [v for v in energy[a:b] if v is not None and v > -90]
    return sum(vals) / len(vals) if vals else None


def _median(vals: List[float]) -> float:
    s = sorted(vals)
    n = len(s)
    return 0.0 if not n else (s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2)


def score_window(sents: Sequence[Dict[str, Any]], energy: Optional[Sequence[float]], hop: float, target: float,
                 keywords: Sequence[str], loud_ref: Optional[float]) -> Dict[str, Any]:
    """Score one run of sentences. Returns the parts, the total and the reasons."""
    start, end = sents[0]["start"], sents[-1]["end"]
    dur = max(0.1, end - start)
    words = [w for s in sents for w in s["words"]]
    text = " ".join(s["text"] for s in sents)
    density = len(words) / dur
    speech = min(1.0, _speech_time(words, start, end) / dur)
    first = sents[0]["text"]
    hook = hook_of(first)
    question = first.rstrip().endswith("?")
    later_q = any(s["text"].rstrip().endswith("?") for s in sents[1:])
    hits = _keyword_hits(text, keywords)
    level = _level(energy, hop, start, end)
    loud = 0.0 if level is None or loud_ref is None else max(-1.0, min(1.0, (level - loud_ref) / 6.0))
    ending = 1.0 if SENTENCE_END.search(sents[-1]["text"]) else 0.0
    opener = re.sub(r"\W", "", str(words[0]["text"]).lower()) if words else ""
    fit = max(0.0, 1.0 - abs(dur - target) / target)

    parts = {
        "density": max(0.0, min(1.0, (density - 1.0) / 2.0)),          # 1 word/s scores 0, 3 words/s or more scores 1
        "energy": (loud + 1) / 2,
        "hook": 1.0 if (hook or question) else (0.4 if later_q else 0.0),
        "keywords": min(1.0, len(hits) / 2) if keywords else 0.0,
        "speech": max(0.0, (speech - 0.5) / 0.5),                       # half silence scores 0
        "ending": ending,
        "fit": fit,
    }
    weights = dict(WEIGHTS)
    if not keywords:  # no topics given: share their weight out over the rest
        spare = weights.pop("keywords")
        total_w = sum(weights.values())
        weights = {k: v + spare * v / total_w for k, v in weights.items()}
        parts.pop("keywords")
    total = sum(weights[k] * parts[k] for k in weights)
    if opener in CONNECTORS:
        total -= 0.05
    total = max(0.0, min(1.0, total))

    reasons: List[str] = []
    if question:
        reasons.append("Opens with a question")
    elif hook:
        reasons.append(f'Opens with a hook ("{hook}")')
    elif later_q:
        reasons.append("Asks a question")
    if hits:
        reasons.append("Mentions " + ", ".join(hits))
    if density >= 2.6:
        reasons.append(f"Fast, dense speech ({density:.1f} words/s)")
    elif density < 1.6:
        reasons.append(f"Slow speech ({density:.1f} words/s)")
    if level is not None and loud >= 0.25:
        reasons.append("Louder and livelier than the rest")
    elif level is not None and loud <= -0.4:
        reasons.append("Quieter than the rest")
    if speech < 0.75:
        reasons.append(f"{round((1 - speech) * 100)}% silence")
    elif speech >= 0.92:
        reasons.append("Hardly any silence")
    if not ending:
        reasons.append("Ends mid-sentence")
    if opener in CONNECTORS:
        reasons.append(f'Starts on "{opener}"')
    return {"start": round(start, 3), "end": round(end, 3), "duration": round(dur, 3), "score": round(total * 100),
            "parts": {k: round(v, 3) for k, v in parts.items()}, "reasons": reasons, "text": text,
            "hook": hook or (first if question else None), "keywords": hits, "words_per_second": round(density, 2)}


def find_clips(words: Sequence[Dict[str, Any]], target: float = 30.0, count: int = 5, keywords: Sequence[str] = (),
               energy: Optional[Sequence[float]] = None, hop: float = 0.5) -> List[Dict[str, Any]]:
    """The `count` best clips of about `target` seconds that do not overlap, best first."""
    target = min(MAX_TARGET, max(MIN_TARGET, float(target)))
    count = max(1, min(50, int(count)))
    keywords = [k for k in (str(k).strip() for k in keywords) if k][:50]
    sents = sentences(words)
    if not sents:
        return []
    lo, hi = max(5.0, target * 0.7), target * 1.3
    loud_ref = _median([v for v in (energy or []) if v is not None and v > -90]) if energy else None
    cands: List[Dict[str, Any]] = []
    for i in range(len(sents)):
        for j in range(i, len(sents)):
            dur = sents[j]["end"] - sents[i]["start"]
            if dur > hi:
                break
            if dur >= lo:
                cands.append(score_window(sents[i:j + 1], energy, hop, target, keywords, loud_ref))
    if not cands:
        # Too short for the target: offer the whole recording as one clip.
        cands = [score_window(sents, energy, hop, target, keywords, loud_ref)]
    cands.sort(key=lambda c: (-c["score"], abs(c["duration"] - target), c["start"]))
    picked: List[Dict[str, Any]] = []
    for c in cands:
        if all(c["end"] <= p["start"] + 0.01 or c["start"] >= p["end"] - 0.01 for p in picked):
            picked.append(c)
            if len(picked) >= count:
                break
    for n, c in enumerate(picked, 1):
        c["id"] = f"clip-{n}"
        c["rank"] = n
    return picked
