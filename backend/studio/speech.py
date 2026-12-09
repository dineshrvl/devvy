"""Speech to text on this computer, for Auto captions and Auto clips (studio/media_routes.py).

The engine is whisper.cpp (MIT) through pywhispercpp's compiled module `_pywhispercpp` (MIT), with
numpy for the audio buffer, and OpenAI's Whisper models (MIT) in whisper.cpp's format. None of them is
in the engine's base: they are add-ons (addons.py) the app downloads with the user's go-ahead, checked
by SHA-256. This module imports none of them until a transcription starts, so loading the media
routes costs nothing, and the model is freed when the job ends, so the engine's memory goes back to
where it was.

Why whisper.cpp rather than faster-whisper (MIT, on CTranslate2): faster-whisper needs CTranslate2,
numpy, tokenizers, PyAV and onnxruntime, about 70 to 110 MB of wheels per platform, and PyAV ships its
own copy of FFmpeg beside the one the media tools use. whisper.cpp is one 1.4 to 4.7 MB wheel plus
numpy (11 to 16 MB) for linux-x64, windows-x64 and macos-arm64 (with Metal and Accelerate on Apple
silicon), and its quantised models are a third of the size of faster-whisper's float16 ones.

The audio is decoded by the engine's ffmpeg to 16 kHz mono float samples. whisper.cpp gives segments
(usually a sentence) and tokens with times; tokens are joined into words. Progress comes from the end
time of each new segment; Cancel is whisper.cpp's abort callback, checked between decoding steps.
"""
from __future__ import annotations

import os
import re
import threading
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import addons

MODELS = {"tiny": "whisper-tiny", "base": "whisper-base", "small": "whisper-small"}
ENGINE = "whispercpp"
SAMPLE_RATE = 16000
LEVEL_HOP = 0.5   # seconds per value of the loudness profile
# One transcription at a time: each holds a model in memory (Small takes about 0.6 GB) and uses every core.
_one_at_a_time = threading.Semaphore(1)
_CJK = re.compile(r"^[぀-ヿ㐀-鿿가-힯฀-๿豈-﫿]")


class NotReady(Exception):
    """The speech engine or the chosen model has not been downloaded yet (HTTP 424 in the routes)."""

    def __init__(self, missing: List[str]):
        self.missing = missing
        sizes = sum(addons.download_size(n) for n in missing)
        names = " and ".join(addons.ADDONS[n]["title"] for n in missing)
        super().__init__(f"{names} {'has' if len(missing) == 1 else 'have'} not been downloaded yet "
                         f"(about {max(1, round(sizes / 1_000_000))} MB). Open Auto captions or Auto clips in Devvy "
                         "and choose Download; it is fetched once and kept on this computer.")


def missing(model: str) -> List[str]:
    """The add-ons a transcription with this model still needs, in the order to download them."""
    if model not in MODELS:
        raise ValueError(f"Unknown model. Choose one of: {', '.join(MODELS)}.")
    out = []
    st = addons.status(ENGINE)["state"]
    if st not in ("installed", "bundled"):
        out.append(ENGINE)
    if not addons.installed(MODELS[model]):
        out.append(MODELS[model])
    return out


def language_code(value: Any) -> str:
    """'auto' or a Whisper language code (en, es, zh, haw...)."""
    v = str(value or "auto").strip().lower()
    if v in ("", "auto", "detect"):
        return "auto"
    if not re.fullmatch(r"[a-z]{2,3}", v):
        raise ValueError("The language must be a code such as en, es or hi, or auto to detect it.")
    return v


def pcm_args(src: Path, out: Path, start: float = 0.0, length: float = 0.0) -> List[str]:
    """ffmpeg arguments to decode the first audio track to 16 kHz mono 32-bit float samples."""
    seek = (["-ss", f"{start:.3f}"] if start > 0 else []) + (["-t", f"{length:.3f}"] if length > 0 else [])
    return [*seek, "-i", str(src), "-map", "0:a:0", "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-acodec", "pcm_f32le", str(out)]


def level_profile(np, audio) -> List[float]:
    """Loudness in dBFS for every LEVEL_HOP seconds of audio (-100 for digital silence)."""
    hop = int(SAMPLE_RATE * LEVEL_HOP)
    n = audio.size // hop
    if n == 0:
        return []
    frames = audio[: n * hop].reshape(n, hop).astype(np.float64)
    rms = np.sqrt((frames * frames).mean(axis=1))
    db = 20 * np.log10(np.maximum(rms, 1e-5))
    return [round(float(v), 1) for v in db]


def tokens_to_words(tokens: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Join whisper tokens ({text, start, end}) into words. A token that starts with a space starts a
    new word, punctuation and word pieces join the word before, and in scripts written without spaces
    each token is a word of its own, glued to the one before."""
    words: List[Dict[str, Any]] = []
    space = False
    for t in tokens:
        text = t["text"]
        if not text.strip():
            space = space or bool(text)
            continue
        body = text.strip()
        spaced, space = space or text.startswith(" "), False
        if not words or spaced:
            words.append({"start": t["start"], "end": t["end"], "text": body})
        elif _CJK.match(body):
            words.append({"start": t["start"], "end": t["end"], "text": body, "glue": True})
        else:
            words[-1]["text"] += body
            words[-1]["end"] = max(words[-1]["end"], t["end"])
    return words


def transcribe(pcm: Path, model: str, language: str = "auto", duration: float = 0.0,
               progress: Optional[Callable[[float, str], None]] = None,
               cancelled: Optional[Callable[[], bool]] = None, threads: int = 0) -> Dict[str, Any]:
    """Transcribe 16 kHz mono float32 samples. `progress(fraction, stage)` is called as segments come;
    `cancelled()` returning True stops whisper.cpp at its next step (the result is then None)."""
    gone = missing(model)
    if gone:
        raise NotReady(gone)
    np = addons.require("numpy")
    pw = addons.require(ENGINE)
    with _one_at_a_time:
        if cancelled and cancelled():
            return None  # type: ignore[return-value]
        audio = np.fromfile(str(pcm), dtype=np.float32)
        duration = duration or audio.size / SAMPLE_RATE
        levels = level_profile(np, audio)
        pw.whisper_log_set(lambda *a: None)  # whisper.cpp writes a lot to stderr
        if progress:
            progress(0.0, "Loading the speech model")
        cparams = pw.whisper_context_default_params()
        ctx = pw.whisper_init_from_file_with_params(str(addons.model_file(MODELS[model])), cparams)
        if ctx is None:
            raise RuntimeError("The speech model could not be loaded. Remove it in Settings and download it again.")
        try:
            params = pw.whisper_full_default_params(pw.whisper_sampling_strategy.WHISPER_SAMPLING_GREEDY)
            if language != "auto" and pw.whisper_lang_id(language) < 0:
                raise ValueError(f"Whisper does not know the language code {language}.")
            params.language = language
            params.translate = False
            params.token_timestamps = True
            params.suppress_nst = True          # no [Music], (laughs) and the like
            params.print_progress = params.print_realtime = params.print_timestamps = params.print_special = False
            params.n_threads = threads or max(1, min(8, (os.cpu_count() or 2) - 1))
            stop = {"now": False}

            def on_segment(*_a):
                n = pw.whisper_full_n_segments(ctx)
                if n and progress and duration > 0:
                    try:
                        progress(min(1.0, pw.whisper_full_get_segment_t1(ctx, n - 1) / 100 / duration), "Transcribing")
                    except BaseException:  # never raise into whisper.cpp
                        stop["now"] = True

            def abort() -> bool:
                if not stop["now"] and cancelled:
                    try:
                        stop["now"] = bool(cancelled())
                    except BaseException:
                        stop["now"] = True
                return stop["now"]

            pw.assign_new_segment_callback(params, on_segment)
            pw.assign_abort_callback(params, abort)
            if progress:
                progress(0.0, "Transcribing")
            rc = pw.whisper_full(ctx, params, audio, audio.size)
            if stop["now"]:
                return None  # type: ignore[return-value]
            if rc != 0:
                raise RuntimeError(f"whisper.cpp stopped with code {rc}.")
            eot = pw.whisper_token_eot(ctx)
            segments = []
            for i in range(pw.whisper_full_n_segments(ctx)):
                tokens = []
                for j in range(pw.whisper_full_n_tokens(ctx, i)):
                    d = pw.whisper_full_get_token_data(ctx, i, j)
                    if d.id >= eot:
                        continue
                    tokens.append({"text": pw.whisper_full_get_token_text(ctx, i, j), "start": d.t0 / 100, "end": d.t1 / 100})
                raw = pw.whisper_full_get_segment_text(ctx, i)
                text = (raw.decode("utf-8", "replace") if isinstance(raw, bytes) else str(raw)).strip()
                if not text:
                    continue
                s0, s1 = pw.whisper_full_get_segment_t0(ctx, i) / 100, pw.whisper_full_get_segment_t1(ctx, i) / 100
                words = tokens_to_words(tokens)
                for w in words:  # token times can stray outside their segment
                    w["start"] = round(min(max(w["start"], s0), s1), 2)
                    w["end"] = round(min(max(w["end"], w["start"]), s1), 2)
                segments.append({"start": round(s0, 2), "end": round(s1, 2), "text": text, "words": words})
            lang = pw.whisper_lang_str(pw.whisper_full_lang_id(ctx)) or language
            return {"language": lang, "language_detected": language == "auto", "model": model, "duration": round(duration, 3),
                    "segments": segments, "levels": levels, "level_hop": LEVEL_HOP, "engine": "whisper.cpp"}
        finally:
            pw.whisper_free(ctx)
