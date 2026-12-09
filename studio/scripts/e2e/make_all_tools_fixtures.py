"""Small real files for scripts/e2e/all-tools.mjs: one per kind of file a tool takes.

    python3 make_all_tools_fixtures.py <folder>

Needs Pillow, reportlab, python-docx, python-pptx and openpyxl (the backend's requirements).
Audio and video come from ffmpeg when it is on the PATH; without it those tools get no file.
"""
import io
import math
import os
import shutil
import struct
import subprocess
import sys
import wave
import zipfile

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
here = os.path.dirname(os.path.abspath(__file__))
p = lambda name: os.path.join(out, name)  # noqa: E731


def images():
    from PIL import Image, ImageDraw
    img = Image.new('RGB', (320, 200), (240, 240, 235))
    d = ImageDraw.Draw(img)
    d.rectangle((20, 20, 140, 120), fill=(30, 110, 200))
    d.ellipse((160, 40, 290, 170), fill=(220, 70, 60))
    d.text((24, 150), 'Devvy e2e 123', fill=(0, 0, 0))
    img.save(p('sample.png'))
    img.save(p('sample-2.png'))
    img.save(p('sample.jpg'), quality=88)
    img.save(p('sample.webp'))
    img.save(p('sample.bmp'))
    img.convert('P').save(p('sample.gif'))
    frames = [img.rotate(a).convert('P') for a in (0, 10, 20)]
    frames[0].save(p('anim.gif'), save_all=True, append_images=frames[1:], duration=100, loop=0)
    try:
        img.save(p('sample.avif'))
    except Exception:  # Pillow without AVIF: ffmpeg below may make one
        pass
    rgba = Image.new('RGBA', (200, 200), (255, 255, 255, 255))
    ImageDraw.Draw(rgba).ellipse((40, 40, 160, 160), fill=(20, 160, 90, 255))
    rgba.save(p('logo.png'))


def pdf():
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    for name, pages in (('sample.pdf', 3), ('sample-2.pdf', 2)):
        c = canvas.Canvas(p(name), pagesize=A4)
        for i in range(pages):
            c.setFont('Helvetica', 18)
            c.drawString(72, 760, f'{name} page {i + 1}')
            c.setFont('Helvetica', 11)
            for j in range(20):
                c.drawString(72, 720 - j * 18, f'Line {j + 1}: The quick brown fox jumps over the lazy dog. Invoice 2026-{j:03d}')
            c.showPage()
        c.save()


def office():
    import docx
    import openpyxl
    from pptx import Presentation
    from pptx.util import Inches
    d = docx.Document()
    d.add_heading('Sample document', 1)
    d.add_paragraph('Hello from the all-tools smoke test. Ünïcödé ✓.')
    t = d.add_table(rows=2, cols=2)
    for r in range(2):
        for c in range(2):
            t.cell(r, c).text = f'r{r}c{c}'
    d.save(p('sample.docx'))
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Data'
    ws.append(['name', 'qty', 'price'])
    for i in range(1, 21):
        ws.append([f'item {i}', i, i * 1.5])
    ws['E1'] = '=SUM(B2:B21)'
    wb.save(p('sample.xlsx'))
    pr = Presentation()
    for i in range(2):
        s = pr.slides.add_slide(pr.slide_layouts[1])
        s.shapes.title.text = f'Slide {i + 1}'
        s.placeholders[1].text = 'A point\nAnother point'
    pr.slide_width = Inches(10)
    pr.save(p('sample.pptx'))


def text():
    rows = ['name,email,age,city'] + [f'Person {i},p{i}@example.com,{20 + i},City {i % 5}' for i in range(30)]
    open(p('sample.csv'), 'w').write('\n'.join(rows) + '\n')
    open(p('sample.txt'), 'w').write('The quick brown fox jumps over the lazy dog.\nSecond line, ünïcödé ✓.\n')
    open(p('sample.json'), 'w').write('{"name": "devvy", "items": [1, 2, 3], "nested": {"ok": true}}\n')
    open(p('sample.html'), 'w').write('<!doctype html><html><head><title>Sample</title></head><body><h1>Hello</h1><p>A paragraph.</p></body></html>\n')
    open(p('sample.srt'), 'w').write('1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nSecond line\n')
    with zipfile.ZipFile(p('sample.zip'), 'w') as z:
        z.writestr('a.txt', 'alpha')
        z.writestr('dir/b.txt', 'beta')


def audio_video():
    with wave.open(p('sample.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(22050)
        w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(2 * math.pi * 440 * i / 22050))) for i in range(22050 * 2)))
    if not shutil.which('ffmpeg'):
        return
    run = lambda *a: subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *a], check=False)  # noqa: E731
    run('-i', p('sample.wav'), p('sample.mp3'))
    run('-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440',
        '-t', '2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', p('sample.mp4'))
    run('-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-t', '2', '-c:v', 'libvpx', p('sample.webm'))
    if not os.path.exists(p('sample.avif')):
        run('-i', p('sample.png'), '-c:v', 'libaom-av1', '-still-picture', '1', p('sample.avif'))


def font():
    src = os.path.join(here, '..', '..', 'public', 'fonts', 'NotoSans-Regular.ttf')
    if os.path.exists(src):
        shutil.copy(src, p('sample.ttf'))


for step in (images, pdf, office, text, audio_video, font):
    try:
        step()
    except Exception as e:  # one missing library should not stop the rest
        print(f'fixtures: {step.__name__} skipped: {e}', file=sys.stderr)
print(out)
