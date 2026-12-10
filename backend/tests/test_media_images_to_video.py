"""Pictures to an MP4 slideshow (PowerPoint to video on the engine): slide times and the ffmpeg command."""
from pathlib import Path

import pytest
from fastapi import HTTPException

from studio import media_routes as m


def test_slide_durations_repeat_the_last_value_and_default():
    assert m.slide_durations("", 3, 4) == [4, 4, 4]
    assert m.slide_durations("2, 3.5", 4, 5) == [2, 3.5, 3.5, 3.5]
    assert m.slide_durations("1;2;3;9", 2, 5) == [1, 2]
    with pytest.raises(HTTPException):
        m.slide_durations("two", 2, 5)
    with pytest.raises(HTTPException):
        m.slide_durations("0", 1, 5)


class FakeRunner:
    def __init__(self):
        self.args = None

    def run(self, args, **kw):
        self.args = args
        Path(args[-1]).write_bytes(b"mp4")
        return ""


def test_images_to_video_lists_each_slide_for_its_time(tmp_path):
    srcs = []
    for i in range(3):
        p = tmp_path / f"input{i:04d}.png"
        p.write_bytes(b"png")
        srcs.append(p)
    info = {"streams": [{"codec_type": "video", "width": 1280, "height": 720}], "format": {}}
    r = FakeRunner()
    res = m.op_images_to_video(r, tmp_path, srcs, [info], {"durations": "2,3", "seconds": 5, "fps": 25})
    listing = (tmp_path / "slides.txt").read_text().splitlines()
    assert listing == ["file 'input0000.png'", "duration 2.000", "file 'input0001.png'", "duration 3.000",
                       "file 'input0002.png'", "duration 3.000", "file 'input0002.png'"]
    assert "libx264" in r.args and r.args[r.args.index("-t") + 1] == "8.000"
    assert "fps=25" in r.args[r.args.index("-vf") + 1]
    assert res["media_type"] == "video/mp4" and res["extra"]["slides"] == 3
