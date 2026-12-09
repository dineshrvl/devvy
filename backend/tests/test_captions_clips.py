"""Auto captions and Auto clips: cues, SRT/WebVTT/ASS, clip scoring, ffmpeg arguments, the speech add-ons
(downloads mocked) and the jobs' plumbing. No model is downloaded and whisper.cpp is not run here: a real
run is in scripts or by hand (see studio/speech.py)."""
import hashlib
import io
import json
import re
import sys
import threading
import time
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import addons  # noqa: E402
from studio import captions, clips, speech  # noqa: E402

FIX = Path(__file__).parent / "fixtures" / "captions"


def talk():
    return json.loads((FIX / "talk.json").read_text())


def w(start, end, text, **kw):
    return {"start": start, "end": end, "text": text, **kw}


# ---------------------------------------------------------------- SRT and WebVTT

def test_the_fixture_transcript_gives_the_fixture_srt_and_vtt():
    """The same files studio/src/tools/media/captions.test.ts checks the app's cue builder against."""
    cues = captions.build_cues(captions.words_of(talk()["segments"]))
    assert captions.to_srt(cues) == (FIX / "talk.srt").read_text()
    assert captions.to_vtt(cues) == (FIX / "talk.vtt").read_text()


def test_srt_and_vtt_formatting():
    cues = [{"start": 0, "end": 1.5, "lines": [[w(0, 0.5, "Hello"), w(0.5, 1.0, "<world>")]]},
            {"start": 3725.0049, "end": 3726.25, "lines": [[w(3725, 3725.5, "A")], [w(3725.5, 3726, "-->")]]}]
    assert captions.to_srt(cues) == "1\n00:00:00,000 --> 00:00:01,500\nHello <world>\n\n2\n01:02:05,005 --> 01:02:06,250\nA\n-->\n"
    assert captions.to_vtt(cues) == ("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello &lt;world&gt;\n\n"
                                     "01:02:05.005 --> 01:02:06.250\nA\n--&gt;\n")
    assert captions.to_srt(cues, upper=True).count("HELLO") == 1
    assert captions.to_srt([]) == "" and captions.to_vtt([]) == "WEBVTT\n\n"
    assert captions.clock(-1) == "00:00:00,000" and captions.clock(59.9996) == "00:01:00,000"


def test_cues_respect_line_length_lines_sentences_and_pauses():
    words = [w(i * 0.4, i * 0.4 + 0.35, t) for i, t in enumerate(
        "One two three four five six seven eight nine ten eleven twelve. Next sentence".split())]
    words[-2]["start"] += 2  # a pause before "Next"
    words[-2]["end"] += 2
    words[-1]["start"] += 2
    words[-1]["end"] += 2
    cues = captions.build_cues(words, max_chars=20, max_lines=2)
    for c in cues:
        assert len(c["lines"]) <= 2
        assert all(len(captions.join_words(l)) <= 20 for l in c["lines"])
    texts = [" ".join(captions.cue_lines(c)) for c in cues]
    assert texts[-1] == "Next sentence"                 # a new sentence, after a pause, starts a new cue
    assert all("twelve. Next" not in t for t in texts)
    # The sentence is shared out evenly: no cue holds a lone word.
    assert all(len(t.split()) > 1 for t in texts)
    assert all(cues[i]["end"] <= cues[i + 1]["start"] for i in range(len(cues) - 1))
    one = captions.build_cues(words, max_chars=12, max_lines=1)
    assert all(len(c["lines"]) == 1 for c in one)


def test_cues_have_a_maximum_duration_and_long_words_get_their_own_line():
    slow = [w(i * 2.0, i * 2.0 + 0.5, f"w{i}") for i in range(6)]
    cues = captions.build_cues(slow, max_chars=80, max_duration=5, pause=5)
    assert all(c["end"] - c["start"] <= 5.3 or len(c["lines"][0]) == 1 for c in cues) and len(cues) >= 2
    long = [w(0, 1, "Supercalifragilisticexpialidocious"), w(1, 2, "yes")]
    cues = captions.build_cues(long, max_chars=10, max_lines=2)
    assert [captions.cue_lines(c) for c in cues] == [["Supercalifragilisticexpialidocious"], ["yes"]]


def test_words_follow_an_edited_segment_and_glue_joins_without_spaces():
    seg = {"start": 1, "end": 3, "text": "Hello there", "words": [w(1, 1.5, "Hello"), w(1.6, 2.0, "there")]}
    assert [x["text"] for x in captions.words_of([seg])] == ["Hello", "there"]
    edited = dict(seg, text="Hi there friend")
    got = captions.words_of([edited])
    assert [x["text"] for x in got] == ["Hi", "there", "friend"] and got[0]["start"] == 1 and got[-1]["end"] <= 3.0001
    cjk = {"start": 0, "end": 1, "text": "你好世界", "words": [w(0, 0.3, "你好"), w(0.3, 1, "世界", glue=True)]}
    words = captions.words_of([cjk])
    assert captions.join_words(words) == "你好世界"
    assert captions.words_between(captions.words_of([seg]), 1.55, 3) == [w(0.05, 0.45, "there")]


def test_ass_styles_positions_box_and_word_highlight():
    cues = captions.build_cues([w(0, 0.5, "Hello"), w(0.6, 1.2, "{big}"), w(1.3, 2, "world\\n")])
    plain = captions.to_ass(cues, {"position": "top", "size": 10, "margin": 5}, 1080, 1920)
    style = next(l for l in plain.splitlines() if l.startswith("Style: Default"))
    assert "PlayResX: 1080" in plain and "PlayResY: 1920" in plain
    assert style.split(",")[2] == "192" and style.split(",")[18] == "8" and style.split(",")[21] == "96"
    assert "(big)" in plain and "{big}" not in plain and "world\\n" not in plain   # no override or escape from the text
    boxed = captions.to_ass(cues, {"box": True, "box_opacity": 50, "outline": "#112233"}, 640, 360)
    assert next(l for l in boxed.splitlines() if l.startswith("Style:")).split(",")[15] == "3"
    assert "&H80332211" in boxed  # BGR with alpha
    word = captions.to_ass(cues, {"mode": "word", "highlight": "#ff0000", "uppercase": True}, 640, 360)
    events = [l for l in word.splitlines() if l.startswith("Dialogue:")]
    assert len(events) == 3 and "{\\1c&H0000FF&}HELLO{\\1c&HFFFFFF&}" in events[0]
    kara = captions.to_ass(cues, {"mode": "karaoke"}, 640, 360)
    ev = [l for l in kara.splitlines() if l.startswith("Dialogue:")]
    assert len(ev) == 1 and "{\\kf50}Hello {\\k10}{\\kf60}(big) {\\k10}{\\kf70}world" in ev[0], ev[0]


def test_style_values_are_clamped():
    st = captions.parse_style({"size": 99, "position": "left", "color": "red", "mode": "x", "max_chars": 2, "lines": 9, "box_opacity": -4})
    assert st["size"] == 15 and st["position"] == "bottom" and st["color"] == "#ffffff" and st["mode"] == "none"
    assert st["max_chars"] == 8 and st["lines"] == 3 and st["box_opacity"] == 0
    assert captions.parse_style("nonsense") == captions.parse_style({})


# ---------------------------------------------------------------- crop and ffmpeg arguments

def test_crop_box_for_each_shape():
    assert captions.crop_box(1920, 1080, "9:16") == {"w": 608, "h": 1080, "x": 656, "y": 0, "out_w": 1080, "out_h": 1920}
    left = captions.crop_box(1920, 1080, "9:16", 0)
    right = captions.crop_box(1920, 1080, "9:16", 1)
    assert left["x"] == 0 and right["x"] == 1920 - right["w"]
    assert captions.crop_box(1280, 720, "9:16")["out_w"] == 808          # at most twice the crop
    sq = captions.crop_box(1920, 1080, "1:1")
    assert (sq["w"], sq["h"], sq["out_w"], sq["out_h"]) == (1080, 1080, 1080, 1080)
    tall = captions.crop_box(1080, 1920, "16:9", 0.25)                    # vertical source to wide: crop top and bottom
    assert tall["w"] == 1080 and tall["h"] == 608 and tall["y"] == round((1920 - 608) * 0.25) and tall["out_w"] == 1920
    src = captions.crop_box(3840, 2160, "source")
    assert (src["out_w"], src["out_h"]) == (1920, 1080)
    for shape in ("9:16", "1:1", "4:5", "16:9"):
        b = captions.crop_box(1001, 777, shape, 0.7)
        assert all(b[k] % 2 == 0 for k in ("w", "h", "out_w", "out_h")) and b["x"] + b["w"] <= 1001 and b["y"] + b["h"] <= 777


def test_ffmpeg_arguments_for_a_clip_and_for_burning():
    box = captions.crop_box(1920, 1080, "9:16")
    args = captions.clip_args(Path("/in/v.mp4"), 12.5, 40, box, Path("C:\\tmp\\it's.ass"), Path("/out/clip.mp4"), ["-c:v", "libx264"])
    assert args[:4] == ["-ss", "12.500", "-t", "27.500"] and args[4:6] == ["-i", str(Path("/in/v.mp4"))]
    vf = args[args.index("-vf") + 1]
    assert vf.startswith("crop=608:1080:656:0,scale=1080:1920:flags=lanczos,setsar=1,ass=filename='")
    assert "C\\:\\\\tmp\\\\it\\'s.ass" in vf                                  # colon, backslash and quote escaped
    assert args[-3:] == ["-c:v", "libx264", str(Path("/out/clip.mp4"))]
    bare = captions.clip_args("in.mp4", 0, 5, None, None, "out.mp4", [])
    assert "-vf" not in bare
    burn = captions.burn_args("in.mov", "subs.ass", "out.mov", ["-crf", "20"])
    assert burn == ["-i", "in.mov", "-map", "0:v:0", "-map", "0:a:0?", "-vf", "ass=filename='subs.ass'", "-crf", "20", "out.mov"]
    assert speech.pcm_args(Path("a.mp4"), Path("a.f32"))[-6:] == ["16000", "-f", "f32le", "-acodec", "pcm_f32le", "a.f32"]


# ---------------------------------------------------------------- clip scoring

def _talk_words():
    return captions.words_of(talk()["segments"])


def test_sentences_split_at_punctuation_and_pauses():
    s = clips.sentences(_talk_words())
    assert s[0]["text"] == "Welcome back to the show!" and s[2]["text"].endswith("months?")
    unpunctuated = [w(i, i + 0.5, "word") for i in range(10)] + [w(20, 20.5, "after")]
    assert [len(x["words"]) for x in clips.sentences(unpunctuated)] == [10, 1]


def test_clips_cut_on_sentence_boundaries_and_do_not_overlap():
    tr = talk()
    words = _talk_words()
    found = clips.find_clips(words, target=20, count=3, energy=tr["levels"], hop=tr["level_hop"])
    assert len(found) == 3 and [c["rank"] for c in found] == [1, 2, 3]
    starts = {s["start"] for s in clips.sentences(words)}
    ends = {s["end"] for s in clips.sentences(words)}
    for c in found:
        assert c["start"] in starts and c["end"] in ends
        assert 14 <= c["duration"] <= 26 and 0 <= c["score"] <= 100 and c["reasons"]
    ordered = sorted(found, key=lambda c: c["start"])
    assert all(a["end"] <= b["start"] for a, b in zip(ordered, ordered[1:]))
    assert found == sorted(found, key=lambda c: -c["score"])


def test_hooks_keywords_density_energy_and_silence_change_the_ranking():
    def sentence(t0, text, rate):
        out, t = [], t0
        for word in text.split():
            out.append(w(round(t, 2), round(t + 0.8 / rate, 2), word))
            t += 1 / rate
        return out
    # Three 20-second stretches: a dull slow one with long silences, a hook with the keyword, and a plain one.
    dull = []
    for k in range(4):
        dull += sentence(k * 5.0, "the weather was nice and the sandwiches were fine.", 3)
    hook = sentence(30, "Here's the secret nobody tells you about pricing your product?", 3) + \
        sentence(34, "Most founders charge too little and never raise their prices at all.", 3) + \
        sentence(39, "Double your price and watch what happens to your pricing power today.", 3) + \
        sentence(44, "Customers who pay more complain less and stay longer with you.", 3)
    plain = sentence(60, "We moved offices last spring to a bigger building downtown.", 2.5) + \
        sentence(65, "The new desks arrived late but everyone liked them in the end.", 2.5) + \
        sentence(70, "Parking is easier now and lunch places are close by.", 2.5) + \
        sentence(75, "Overall it was a good move for the team.", 2.5)
    words = dull + hook + plain
    energy = [-30.0] * 200
    for i in range(60, 100):
        energy[i] = -18.0   # the hook stretch is louder
    found = clips.find_clips(words, target=18, count=3, keywords=["pricing"], energy=energy, hop=0.5)
    best = found[0]
    assert 29 <= best["start"] <= 31
    assert any("hook" in r or "question" in r for r in best["reasons"])
    assert "Mentions pricing" in best["reasons"] and "Louder and livelier than the rest" in best["reasons"]
    dull_clip = next(c for c in found if c["start"] < 25)
    assert dull_clip["score"] < best["score"] and any("silence" in r or "Slow" in r for r in dull_clip["reasons"])
    # Without the keyword the hook still wins; the keyword weight is shared out, not lost.
    assert 29 <= clips.find_clips(words, target=18, count=1)[0]["start"] <= 31


def test_a_short_recording_is_one_clip_and_limits_are_clamped():
    words = [w(0, 0.4, "Short."), w(1, 1.5, "Very short.")]
    found = clips.find_clips(words, target=5, count=99)
    assert len(found) == 1 and found[0]["start"] == 0 and found[0]["end"] == 1.5
    assert clips.find_clips([], 30) == []
    assert clips.hook_of("Let me tell you a story") == "Let me tell you"
    assert clips.hook_of("Nothing to see") is None


# ---------------------------------------------------------------- whisper tokens to words

def test_tokens_become_words():
    toks = [{"text": " Hello", "start": 0, "end": 0.4}, {"text": ",", "start": 0.4, "end": 0.4},
            {"text": " wor", "start": 0.5, "end": 0.7}, {"text": "ld", "start": 0.7, "end": 0.9}, {"text": " ", "start": 1, "end": 1},
            {"text": "你好", "start": 1, "end": 1.2}, {"text": "世界", "start": 1.2, "end": 1.5}]
    assert speech.tokens_to_words(toks) == [w(0, 0.4, "Hello,"), w(0.5, 0.9, "world"), w(1, 1.2, "你好"), w(1.2, 1.5, "世界", glue=True)]
    assert speech.language_code("") == "auto" and speech.language_code("EN") == "en"
    with pytest.raises(ValueError):
        speech.language_code("english!")


def test_level_profile():
    np = pytest.importorskip("numpy")
    audio = np.concatenate([np.zeros(8000, dtype=np.float32), np.full(8000, 0.5, dtype=np.float32)])
    assert speech.level_profile(np, audio) == [-100.0, -6.0]


# ---------------------------------------------------------------- add-ons: entries, requirements, models (downloads mocked)

def test_speech_addons_are_pinned_for_the_three_platforms():
    for key in ("linux-x86_64", "windows-amd64", "macos-arm64"):
        for name in ("numpy", "whispercpp"):
            wh = addons.wheel_for(name, key)
            assert wh and len(wh["sha256"]) == 64 and "cp313" in wh["file"] and wh["size"] < 20_000_000
    assert addons.ADDONS["whispercpp"]["requires"] == ["numpy"] and addons.ADDONS["whispercpp"]["licence"] == "MIT"
    for m in ("tiny", "base", "small"):
        spec = addons.ADDONS[f"whisper-{m}"]
        f = spec["wheels"]["any"]
        assert spec["kind"] == "model" and len(f["sha256"]) == 64 and f["host"] == "https://huggingface.co"
        assert re.fullmatch(r"/ggerganov/whisper\.cpp/resolve/[0-9a-f]{40}/", f["url"])  # pinned revision
    assert addons.ADDONS["whisper-tiny"]["wheels"]["any"]["size"] < addons.ADDONS["whisper-small"]["wheels"]["any"]["size"]


def test_a_python_specific_addon_is_unavailable_on_another_python(monkeypatch):
    monkeypatch.setitem(addons.ADDONS["whispercpp"], "python", "3.99")
    st = addons.status("whispercpp")
    assert st["state"] == "unavailable" and "Python 3.99" in st["error"] and st["size"] is None
    with pytest.raises(RuntimeError, match="Python 3.99"):
        addons.install("whispercpp")


def make_wheel(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


@pytest.fixture
def mirror(monkeypatch, tmp_path):
    served = {}
    slow = {"on": False}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            data = served.get(self.path)
            if data is None:
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            step = 1 << 16
            for i in range(0, len(data), step):
                try:
                    self.wfile.write(data[i:i + step])
                    self.wfile.flush()
                except OSError:
                    return
                if slow["on"]:
                    time.sleep(0.05)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    monkeypatch.setenv("DEVVY_ADDON_MIRROR", url)
    monkeypatch.setenv("DEVVY_MODEL_MIRROR", url)
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    key = addons.platform_key()

    def wheel(name, files, requires=(), module=None):
        data = make_wheel(files)
        monkeypatch.setitem(addons.ADDONS, name, {
            "title": name, "version": "1.0", "module": module or name, "licence": "MIT", "purpose": "test", "requires": list(requires),
            "wheels": {key: {"file": f"{name}-1.0-py3-none-any.whl", "url": "/p/", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}}})
        served[f"/p/{name}-1.0-py3-none-any.whl"] = data

    def model(name, data):
        monkeypatch.setitem(addons.ADDONS, name, {
            "title": name, "version": "q5_1", "kind": "model", "module": None, "licence": "MIT", "purpose": "test",
            "wheels": {"any": {"file": f"{name}.bin", "url": "/m/", "host": "https://example.invalid", "size": len(data),
                               "sha256": hashlib.sha256(data).hexdigest()}}})
        served[f"/m/{name}.bin"] = data
    yield wheel, model, slow
    srv.shutdown()
    srv.server_close()


def _wait(name, states=("installed", "failed", "not-installed")):
    for _ in range(500):
        st = addons.status(name)
        if st["state"] in states:
            return st
        time.sleep(0.02)
    raise AssertionError(st)


def test_an_addon_with_a_requirement_installs_both_with_one_progress(mirror):
    wheel, _, _ = mirror
    wheel("devvy_fake_base", {"devvy_fake_base/__init__.py": "X = 1\n"})
    wheel("devvy_fake_top", {"devvy_fake_top/__init__.py": "import devvy_fake_base\nY = devvy_fake_base.X + 1\n",
                             # a Windows-style wheel: files under .data/platlib go to the top
                             "devvy_fake_top-1.0.data/platlib/helper.dll": "dll"}, requires=["devvy_fake_base"])
    both = addons.ADDONS["devvy_fake_base"]["wheels"][addons.platform_key()]["size"] + addons.ADDONS["devvy_fake_top"]["wheels"][addons.platform_key()]["size"]
    st = addons.status("devvy_fake_top")
    assert st["state"] == "not-installed" and st["size"] == both
    with pytest.raises(addons.AddonMissing):
        addons.require("devvy_fake_top")
    seen = []
    addons.install("devvy_fake_top", lambda d, t: seen.append((d, t)))
    try:
        assert seen[-1] == (both, both) and all(t == both for _, t in seen)
        assert addons.installed("devvy_fake_base") and addons.require("devvy_fake_top").Y == 2
        assert (addons.target("devvy_fake_top") / "helper.dll").is_file()
        assert not (addons.target("devvy_fake_top") / "devvy_fake_top-1.0.data").exists()
        assert addons.status("devvy_fake_top")["state"] == "installed"
    finally:
        for n in ("devvy_fake_top", "devvy_fake_base"):
            addons.remove(n)
            sys.modules.pop(n, None)


def test_a_model_is_downloaded_checked_and_kept_as_a_file(mirror):
    _, model, _ = mirror
    data = b"ggml" + bytes(range(256)) * 300
    model("devvy-fake-model", data)
    assert addons.model_file("devvy-fake-model") is None
    assert addons.start_install("devvy-fake-model")["state"] == "downloading"
    assert _wait("devvy-fake-model")["state"] == "installed"
    f = addons.model_file("devvy-fake-model")
    assert f.read_bytes() == data and f.name == "devvy-fake-model.bin"
    assert not list((addons.root() / ".download").iterdir())
    with pytest.raises(ValueError, match="data file"):
        addons.require("devvy-fake-model")
    addons.remove("devvy-fake-model")
    assert addons.model_file("devvy-fake-model") is None


def test_a_model_download_can_be_cancelled_and_a_bad_one_is_refused(mirror):
    _, model, slow = mirror
    model("devvy-slow-model", b"x" * (1 << 16) * 40)
    slow["on"] = True
    addons.start_install("devvy-slow-model")
    for _ in range(200):
        if addons.status("devvy-slow-model")["done"] > 0:
            break
        time.sleep(0.02)
    addons.remove("devvy-slow-model")              # Cancel in the app
    slow["on"] = False
    st = _wait("devvy-slow-model", ("not-installed",))
    assert st["state"] == "not-installed"
    time.sleep(0.2)
    assert not addons.installed("devvy-slow-model") and not list((addons.root() / ".download").iterdir())
    model("devvy-bad-model", b"abc")
    addons.ADDONS["devvy-bad-model"]["wheels"]["any"]["sha256"] = "0" * 64
    with pytest.raises(RuntimeError, match="checksum"):
        addons.install("devvy-bad-model")
    assert addons.model_file("devvy-bad-model") is None


def test_speech_reports_what_is_missing(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(addons, "bundled", lambda name: False)
    assert speech.missing("tiny") == ["whispercpp", "whisper-tiny"]
    err = speech.NotReady(speech.missing("base"))
    assert "Speech-to-text engine (whisper.cpp) and Whisper Base model have not been downloaded" in str(err)
    with pytest.raises(ValueError):
        speech.missing("large")


# ---------------------------------------------------------------- the jobs (ffmpeg, no transcription)

ffmpeg = pytest.mark.skipif(not __import__("shutil").which("ffmpeg"), reason="needs ffmpeg")


@pytest.fixture
def media(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from studio import media_routes
    app = FastAPI()
    app.include_router(media_routes.router, prefix="/api/studio")
    c = TestClient(app)
    src = tmp_path / "v.mp4"
    import subprocess
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=4", "-f", "lavfi", "-i",
                    "sine=frequency=300:duration=4", "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", str(src)], check=True)

    def run(op, params, path=src):
        with open(path, "rb") as f:
            j = c.post("/api/studio/media/jobs", data={"op": op, "params": json.dumps(params)}, files={"file": ("v.mp4", f, "video/mp4")}).json()
        for _ in range(600):
            s = c.get(f"/api/studio/media/jobs/{j['id']}").json()
            if s["state"] in ("done", "error", "cancelled"):
                break
            time.sleep(0.05)
        body = c.get(f"/api/studio/media/jobs/{j['id']}/result").content if s["state"] == "done" else None
        return s, body
    return run


SEGS = [{"start": 0.2, "end": 1.8, "text": "Hello from Devvy.", "words": [w(0.2, 0.6, "Hello"), w(0.7, 1.0, "from"), w(1.1, 1.8, "Devvy.")]},
        {"start": 2.0, "end": 3.6, "text": "Short clips.", "words": [w(2.0, 2.6, "Short"), w(2.7, 3.6, "clips.")]}]


@ffmpeg
def test_clip_export_job_crops_and_draws_captions(media):
    st, body = media("clip-export", {"start": 1.0, "end": 3.5, "aspect": "9:16", "segments": SEGS, "style": {"mode": "word"}})
    assert st["state"] == "done", st
    assert st["extra"]["width"] == 404 and st["extra"]["height"] == 718 and st["extra"]["captions"] is True and body[4:8] == b"ftyp"
    st, _ = media("clip-export", {"start": 3, "end": 2})
    assert st["state"] == "error" and "end after it starts" in st["error"]


@ffmpeg
def test_burn_and_scoring_jobs(media):
    st, body = media("captions-burn", {"segments": SEGS, "style": {"box": True}})
    assert st["state"] == "done", st
    assert st["extra"]["cues"] == 2 and len(body) > 1000
    st, body = media("clips-find", {"transcript": {"segments": SEGS, "levels": [-20] * 8, "level_hop": 0.5}, "target": 15, "count": 2})
    assert st["state"] == "done", st
    got = json.loads(body)
    assert got["clips"][0]["start"] == 0.2 and got["transcript"]["segments"] == SEGS
    st, _ = media("captions-burn", {"segments": []})
    assert st["state"] == "error" and "transcript" in st["error"]


@ffmpeg
def test_transcribe_job_asks_for_the_download_first(media, monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "empty"))
    monkeypatch.setattr(addons, "bundled", lambda name: False)
    st, _ = media("transcribe", {"model": "tiny"})
    assert st["state"] == "error" and "not been downloaded" in st["error"]
    st, _ = media("transcribe", {"model": "huge"})
    assert st["state"] == "error" and "Model must be one of" in st["error"]
