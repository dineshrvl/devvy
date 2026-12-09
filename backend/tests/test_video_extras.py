"""Video watermark, join and reframe: the ffmpeg arguments (studio/video_extras.py) and the jobs that run them."""
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio import video_extras as vx  # noqa: E402


def facts(w=640, h=360, dur=4.0, audio=True, vcodec="h264", fps="25/1", rotation=0):
    return {"duration": dur, "has_video": True, "has_audio": audio, "vcodec": vcodec, "width": w, "height": h, "rotation": rotation,
            "pix_fmt": "yuv420p", "fps": fps, "profile": "High", "acodec": "aac" if audio else None,
            "sample_rate": "48000" if audio else "", "channels": 2 if audio else None}


# ---------------------------------------------------------------- watermark

def test_positions_anchor_to_the_right_edges():
    assert vx.place("top-left", 10, 20) == ("10", "20")
    assert vx.place("bottom-right", 10, 20) == ("W-w-10", "H-h-20")
    assert vx.place("center", 0, 0) == ("(W-w)/2+0", "(H-h)/2+0")
    assert vx.place("bottom", 5, -4) == ("(W-w)/2+5", "H-h+4")
    assert vx.place("right", 8, 0, "text_w", "text_h", "w", "h") == ("w-text_w-8", "(h-text_h)/2+0")
    with pytest.raises(vx.SpecError):
        vx.place("somewhere", 0, 0)


def test_watermark_spec_scales_with_the_video_and_offsets_move_right_and_down():
    s = vx.watermark_spec({"position": "bottom-right", "margin": 5, "scale": 20, "opacity": 50}, 1920, 1080, 10)
    assert s["logo_w"] == 384 and s["mx"] == 54 and s["my"] == 54 and s["opacity"] == 0.5
    s = vx.watermark_spec({"position": "bottom-right", "margin": 0, "offset_x": 1, "offset_y": 1}, 1000, 500, 10)
    assert (s["mx"], s["my"]) == (-10, -5)   # one percent further right and down, past the edge it is anchored to
    s = vx.watermark_spec({"position": "top-left", "margin": 0, "offset_x": 1, "offset_y": 1}, 1000, 500, 10)
    assert (s["mx"], s["my"]) == (10, 5)
    s = vx.watermark_spec({"position": "center", "margin": 10}, 1000, 500, 10)
    assert (s["mx"], s["my"]) == (0, 0)      # the margin does not push a centred mark off centre
    assert vx.watermark_spec({"kind": "text", "text_size": 5}, 1280, 720, 4)["font_px"] == 36
    assert vx.watermark_spec({}, 1280, 720, 4)["logo_w"] % 2 == 0


def test_watermark_spec_refuses_bad_settings():
    for bad, msg in [({"opacity": 150}, "Opacity"), ({"kind": "gif"}, "image or text"), ({"position": "nowhere"}, "Position"),
                     ({"fade_in": 3, "fade_out": 3}, "longer than the video"), ({"scale": "big"}, "number")]:
        with pytest.raises(vx.SpecError, match=msg):
            vx.watermark_spec(bad, 640, 360, 4)


def test_fade_alpha_expressions():
    assert vx.fade_alpha(0, 0, 10) == "1"
    assert vx.fade_alpha(1, 0, 10) == "min(1,t/1)"
    assert vx.fade_alpha(0, 2, 10) == "min(1,max(0,(10-t)/2))"
    assert vx.fade_alpha(0.5, 2, 10) == "min(min(1,t/0.5),min(1,max(0,(10-t)/2)))"
    assert vx.fade_alpha(0, 2, 0) == "1"       # unknown length: no fade out


def test_image_watermark_arguments():
    s = vx.watermark_spec({"position": "top-right", "margin": 2, "scale": 10, "opacity": 70, "fade_in": 1, "fade_out": 1}, 1280, 720, 6)
    args = vx.watermark_args("in.mp4", "out.mp4", s, ["-c:v", "libx264"], logo="logo.png")
    assert args[:6] == ["-i", "in.mp4", "-loop", "1", "-i", "logo.png"]
    graph = args[args.index("-filter_complex") + 1]
    assert graph.startswith("[1:v]scale=128:-1:flags=lanczos,format=rgba,colorchannelmixer=aa=0.7,fade=t=in:st=0:d=1:alpha=1,fade=t=out:st=5:d=1:alpha=1[wm]")
    assert "overlay=x='W-w-14':y='14':shortest=1" in graph and graph.endswith("[v]")
    assert args[args.index("-map"):] == ["-map", "[v]", "-map", "0:a:0?", "-c:v", "libx264", "out.mp4"]
    with pytest.raises(vx.SpecError, match="logo"):
        vx.watermark_args("in.mp4", "out.mp4", s, [], logo=None)


def test_text_watermark_reads_its_text_from_a_file():
    s = vx.watermark_spec({"kind": "text", "position": "bottom", "colour": "#ff0000", "box": True, "opacity": 100}, 1280, 720, 4)
    graph = vx.watermark_filter(s, "/tmp/x/watermark.txt")
    assert graph.startswith("[0:v]drawtext=textfile='/tmp/x/watermark.txt':fontsize=36:fontcolor=0xFF0000@1")
    assert "x='(w-text_w)/2+0'" in graph and "y='h-text_h-22'" in graph and "box=1" in graph and "shadowcolor" in graph
    with pytest.raises(vx.SpecError, match="text"):
        vx.watermark_filter(s, None)
    assert vx.colour("not a colour; rm -rf", "white") == "white"


# ---------------------------------------------------------------- join

def test_matching_clips_are_copied_and_any_difference_says_why():
    assert vx.copy_blocker([facts(), facts()]) is None
    assert vx.copy_blocker([facts(), facts(w=1280, h=720)]) == "File 2 has a different width from file 1."
    assert vx.copy_blocker([facts(), facts(vcodec="hevc")]) == "File 2 has a different video codec from file 1."
    assert vx.copy_blocker([facts(), facts(audio=False)]) == "File 2 has a different sound from file 1."
    assert vx.copy_blocker([facts(), facts(fps="30/1")]) == "File 2 has a different frame rate from file 1."
    assert vx.copy_blocker([facts(rotation=90), facts(rotation=90)]) == "A clip has a rotation flag."
    assert vx.copy_blocker([]) == "There are no clips."


def test_concat_list_quotes_paths():
    assert vx.concat_list(["/a/b.mp4", "/c/it's.mp4"]) == "file '/a/b.mp4'\nfile '/c/it'\\''s.mp4'\n"
    assert vx.copy_join_args("list.txt", "out.mp4")[:6] == ["-f", "concat", "-safe", "0", "-i", "list.txt"]


def test_join_graph_pads_each_clip_and_fills_missing_sound():
    g = vx.join_graph([facts(), facts(w=1080, h=1920, audio=False, dur=2.5)], 1280, 720, 30, "pad", "0x112233")
    assert "[0:v:0]scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x112233,setsar=1,fps=30" in g
    assert "anullsrc=r=48000:cl=stereo,atrim=0:2.5" in g and "[0:a:0]aresample=48000" in g
    assert g.endswith("[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]")


def test_join_graph_crossfades_at_the_right_offsets():
    durs = [4.0, 3.0, 5.0]
    assert vx.crossfade_offsets(durs, 1) == [3.0, 5.0]
    assert vx.joined_length(durs, 1) == 10.0
    g = vx.join_graph([facts(dur=d) for d in durs], 640, 360, 25, "crop", fade=1)
    assert "[v0][v1]xfade=transition=fade:duration=1:offset=3[x1]" in g and "[x1][v2]xfade=transition=fade:duration=1:offset=5[v]" in g
    assert "[a0][a1]acrossfade=d=1[y1]" in g and "[y1][a2]acrossfade=d=1[a]" in g
    assert "crop=640:360" in g
    with pytest.raises(vx.SpecError, match="half the shortest"):
        vx.join_graph([facts(dur=4), facts(dur=1)], 640, 360, 25, fade=1)
    with pytest.raises(vx.SpecError, match="two videos"):
        vx.join_graph([facts()], 640, 360, 25)
    with pytest.raises(vx.SpecError, match="length"):
        vx.join_graph([facts(), facts(dur=0)], 640, 360, 25)


def test_blur_fit_keeps_labels_apart_per_clip():
    g = vx.join_graph([facts(), facts()], 1080, 1920, 30, "blur")
    assert "[bg0]" in g and "[bg1]" in g and "gblur" in g and g.count("split=2") == 2
    with pytest.raises(vx.SpecError):
        vx.fit_chain(10, 10, "stretch")


def test_join_canvas_and_rate():
    assert vx.join_canvas("first", [facts(w=643, h=359)]) == (644, 360)
    assert vx.join_canvas("1080x1920", [facts()]) == (1080, 1920)
    with pytest.raises(vx.SpecError):
        vx.join_canvas("99x99", [facts()])
    assert vx.join_fps("0", [facts(fps="30000/1001")]) == 29.97
    assert vx.join_fps("24", [facts()]) == 24
    assert vx.join_fps("", [facts(fps="0/0")]) == 30.0


def test_fit_args_trim_and_cap_the_frame_rate():
    a = vx.fit_args("in.mov", "out.mp4", 1080, 1920, "pad", "black", ["-c:v", "libx264"], max_seconds=60, fps=30)
    assert a[:4] == ["-t", "60", "-i", "in.mov"]
    assert a[a.index("-filter_complex") + 1].endswith(",fps=30,format=yuv420p[v]")
    a = vx.fit_args("in.mov", "out.mp4", 0, 0, "pad", "black", [])
    assert "scale=trunc(iw/2)*2:trunc(ih/2)*2" in a[a.index("-filter_complex") + 1] and "-t" not in a


# ---------------------------------------------------------------- the jobs

ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")


def make(path, size="640x360", rate=25, dur=2, audio=True, codec="libx264"):
    args = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate={rate}:duration={dur}"]
    if audio:
        args += ["-f", "lavfi", "-i", f"sine=frequency=300:duration={dur}", "-c:a", "aac"]
    subprocess.run([*args, "-shortest", "-c:v", codec, "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(path)], check=True)
    return path


@pytest.fixture
def media(tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from studio import media_routes
    app = FastAPI()
    app.include_router(media_routes.router, prefix="/api/studio")
    c = TestClient(app)

    def run(op, params, paths):
        handles = [open(p, "rb") for p in paths]
        try:
            files = [("files", (Path(p).name, h, "application/octet-stream")) for p, h in zip(paths, handles)]
            j = c.post("/api/studio/media/jobs", data={"op": op, "params": json.dumps(params)}, files=files).json()
        finally:
            for h in handles:
                h.close()
        for _ in range(1200):
            s = c.get(f"/api/studio/media/jobs/{j['id']}").json()
            if s["state"] in ("done", "error", "cancelled"):
                break
            time.sleep(0.05)
        body = c.get(f"/api/studio/media/jobs/{j['id']}/result").content if s["state"] == "done" else None
        out = None
        if body:
            out = tmp_path / f"out-{op}-{time.time_ns()}.{s['filename'].rsplit('.', 1)[-1]}"
            out.write_bytes(body)
        return s, out
    return run


def probe(path):
    return json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(path)], capture_output=True, check=True).stdout)


@ffmpeg
def test_watermark_job_with_a_logo_and_with_text(media, tmp_path):
    v = make(tmp_path / "v.mp4")
    logo = tmp_path / "logo.png"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=red@0.5:s=200x100,format=rgba", "-frames:v", "1", str(logo)], check=True)
    st, out = media("video-watermark", {"position": "bottom-right", "scale": 20, "fade_in": 0.5, "fade_out": 0.5}, [v, logo])
    assert st["state"] == "done", st
    info = probe(out)
    assert float(info["format"]["duration"]) == pytest.approx(2, abs=0.2)
    assert {s["codec_type"] for s in info["streams"]} == {"video", "audio"}
    st, _ = media("video-watermark", {}, [v])
    assert st["state"] == "error" and "logo" in st["error"]
    st, out = media("video-watermark", {"kind": "text", "text": "© Devvy: 'quoted', 100%", "position": "top-left"}, [v])
    if "drawtext" in st.get("error", ""):
        pytest.skip("this ffmpeg has no drawtext")
    assert st["state"] == "done", st
    st, _ = media("video-watermark", {"kind": "text", "text": "  "}, [v])
    assert st["state"] == "error" and "Type the watermark text" in st["error"]


@ffmpeg
def test_join_copies_matching_clips_and_re_encodes_mixed_ones(media, tmp_path):
    a, b = make(tmp_path / "a.mp4", dur=2), make(tmp_path / "b.mp4", dur=3)
    st, out = media("video-join", {}, [a, b])
    assert st["state"] == "done", st
    assert st["extra"]["copied"] is True
    assert float(probe(out)["format"]["duration"]) == pytest.approx(5, abs=0.3)

    tall = make(tmp_path / "tall.mp4", size="360x640", rate=30, dur=2, audio=False)
    st, out = media("video-join", {"size": "1280x720", "fps": "30", "fit": "blur", "crossfade": 0.5}, [a, tall, b])
    assert st["state"] == "done", st
    assert st["extra"]["copied"] is False and "different" in st["extra"]["reason"]
    info = probe(out)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    assert (v["width"], v["height"]) == (1280, 720)
    assert any(s["codec_type"] == "audio" for s in info["streams"])
    assert float(info["format"]["duration"]) == pytest.approx(6, abs=0.3)   # 2 + 2 + 3 less two half-second fades

    st, _ = media("video-join", {"mode": "copy"}, [a, tall])
    assert st["state"] == "error" and "cannot be joined without re-encoding" in st["error"]
    st, _ = media("video-join", {}, [a])
    assert st["state"] == "error" and "at least two" in st["error"]


@ffmpeg
def test_fit_job_pads_trims_and_aims_for_a_size(media, tmp_path):
    v = make(tmp_path / "wide.mp4", size="640x360", dur=3)
    st, out = media("video-fit", {"width": 360, "height": 640, "fit": "pad", "max_seconds": 1.5, "fps": 15, "target_mb": 0.5}, [v])
    assert st["state"] == "done", st
    info = probe(out)
    s = next(x for x in info["streams"] if x["codec_type"] == "video")
    assert (s["width"], s["height"]) == (360, 640) and s["r_frame_rate"] == "15/1"
    assert float(info["format"]["duration"]) == pytest.approx(1.5, abs=0.2)
    st, _ = media("video-fit", {"width": 360}, [v])
    assert st["state"] == "error" and "both" in st["error"]
