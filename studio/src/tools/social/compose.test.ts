import { describe, expect, it } from 'vitest';
import {
  PRESETS, TEMPLATES, commit, defaultDesign, exportName, fitRect, gradientLine, historyOf, hitTest, layerBox, layoutText, logoRect, makeTemplate, pointInBox, presetLabel,
  redo, reviveDesign, safeBox, shapeLayer, snap, starPoints, stickerLayer, textLayer, undo, wrapText,
} from './_compose';

describe('fitRect', () => {
  it('covers and crops around the chosen point', () => {
    expect(fitRect(2000, 1000, 1000, 1000, 'cover')).toEqual({ x: -500, y: 0, w: 2000, h: 1000 });
    expect(fitRect(2000, 1000, 1000, 1000, 'cover', 0, 50)).toMatchObject({ x: 0 });
    expect(fitRect(2000, 1000, 1000, 1000, 'cover', 100, 50)).toMatchObject({ x: -1000 });
    expect(fitRect(1000, 2000, 1000, 1000, 'cover', 50, 100)).toEqual({ x: 0, y: -1000, w: 1000, h: 2000 });
  });
  it('contains and centres', () => {
    expect(fitRect(2000, 1000, 1000, 1000, 'contain')).toEqual({ x: 0, y: 250, w: 1000, h: 500 });
    expect(fitRect(500, 500, 1000, 400, 'contain', 0, 50)).toEqual({ x: 0, y: 0, w: 400, h: 400 });
  });
  it('zooms around the position and survives an empty source', () => {
    expect(fitRect(1000, 1000, 1000, 1000, 'cover', 50, 50, 2)).toEqual({ x: -500, y: -500, w: 2000, h: 2000 });
    expect(fitRect(0, 0, 300, 200, 'cover')).toEqual({ x: 0, y: 0, w: 300, h: 200 });
  });
});

describe('wrapText', () => {
  const measure = (s: string) => s.length * 10;
  it('wraps on words and keeps line breaks', () => {
    expect(wrapText(measure, 'the quick brown fox', 100)).toEqual(['the quick', 'brown fox']);
    expect(wrapText(measure, 'one\n\ntwo three', 200)).toEqual(['one', '', 'two three']);
    expect(wrapText(measure, 'supercalifragilistic word', 100)).toEqual(['supercalifragilistic', 'word']);
    expect(wrapText(measure, '   ', 100)).toEqual([]);
  });
});

describe('presets', () => {
  it('have sane sizes and guides inside the frame', () => {
    for (const p of PRESETS) {
      expect(p.w).toBeGreaterThan(0); expect(p.h).toBeGreaterThan(0);
      for (const b of [safeBox(p), ...(p.avoid ?? [])]) {
        expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(p.w); expect(b.y + b.h).toBeLessThanOrEqual(p.h);
      }
    }
    expect(safeBox({ w: 1000, h: 500 })).toEqual({ x: 25, y: 25, w: 950, h: 450 });
  });
  it('names exports with the exact size', () => {
    const yt = PRESETS.find((p) => p.id === 'youtube-thumbnail-image')!;
    expect(exportName(yt, 'png')).toBe('youtube-thumbnail-1280x720.png');
    expect(exportName(PRESETS[0], 'jpg', 'photo')).toBe('photo-link-preview-1200x630.jpg');
    expect(presetLabel(yt)).toBe('YouTube · Thumbnail · 1280 × 720');
  });
});

describe('placement', () => {
  it('places the logo by corner', () => {
    expect(logoRect(1000, 500, 200, 100, 20, 'tl', 4)).toEqual({ x: 20, y: 20, w: 200, h: 100 });
    expect(logoRect(1000, 500, 200, 100, 20, 'br', 4)).toEqual({ x: 780, y: 380, w: 200, h: 100 });
    expect(logoRect(1000, 500, 200, 100, 20, 'tc', 4)).toMatchObject({ x: 400, y: 20 });
  });
  it('matches CSS gradient directions', () => {
    const l = gradientLine(100, 100, 180);
    expect(l.y0).toBeCloseTo(0); expect(l.y1).toBeCloseTo(100);
  });
});

describe('sizes', () => {
  const size = (id: string) => { const p = PRESETS.find((x) => x.id === id)!; return `${p.w}x${p.h}`; };
  it('match the platform guidance checked in December 2026', () => {
    expect(size('instagram-post-image')).toBe('1080x1080'); expect(size('instagram-portrait')).toBe('1080x1350');
    expect(size('instagram-portrait-3x4')).toBe('1080x1440'); expect(size('instagram-story-image')).toBe('1080x1920');
    expect(size('linkedin-post-image')).toBe('1200x627'); expect(size('linkedin-banner-image')).toBe('1584x396');
    expect(size('x-header-image')).toBe('1500x500'); expect(size('youtube-thumbnail-image')).toBe('1280x720');
    expect(size('youtube-banner-image')).toBe('2560x1440'); expect(size('pinterest-pin')).toBe('1000x1500');
    // Facebook shows covers at 820 x 312 on computers; the preset is exactly twice that.
    expect(size('facebook-cover')).toBe('1640x624');
  });
  it('marks the 3:4 grid crop on Instagram feed posts', () => {
    const sq = safeBox(PRESETS.find((p) => p.id === 'instagram-post-image')!);
    expect(sq.w / 1080).toBeCloseTo(3 / 4, 5);
    const yt = safeBox(PRESETS.find((p) => p.id === 'youtube-banner-image')!);
    expect([yt.w, yt.h]).toEqual([1546, 423]);
  });
});

describe('layers', () => {
  const measure = (s: string) => s.length * 10;
  it('lays text out around its centre and wraps inside the box width', () => {
    const l = textLayer({ text: 'aaaa bbbb cccc', size: 100, width: 50, x: 50, y: 50, lineHeight: 1 });
    const t = layoutText(measure, l, 1080, 1080);
    expect(t.size).toBe(100); expect(t.box.w).toBe(540); expect(t.lines).toEqual(['aaaa bbbb cccc']);
    expect(t.box.x).toBe(270); expect(t.box.y).toBe(490);
    const narrow = layoutText(measure, { ...l, width: 10 }, 1080, 1080);
    expect(narrow.lines).toEqual(['aaaa bbbb', 'cccc']); expect(narrow.box.h).toBe(200);
    expect(layoutText(measure, { ...l, upper: true }, 1080, 1080).lines[0]).toBe('AAAA BBBB CCCC');
  });
  it('scales text with the shorter side and adds letter spacing to the measure', () => {
    expect(layoutText(measure, textLayer({ size: 100 }), 2160, 4000).size).toBe(200);
    const t = layoutText(measure, textLayer({ text: 'abcd', size: 100, spacing: 10 }), 1080, 1080);
    expect(t.textW).toBe(40 + 3 * 10);
  });
  it('gives every layer a box and finds the top one under a point', () => {
    const shape = shapeLayer({ w: 50, h: 50, x: 50, y: 50 }), sticker = stickerLayer({ size: 10, x: 50, y: 50 });
    expect(layerBox(measure, shape, 1000, 1000)).toEqual({ x: 250, y: 250, w: 500, h: 500 });
    expect(hitTest(measure, [shape, sticker], 1000, 1000, 500, 500)).toBe(sticker.id);
    expect(hitTest(measure, [shape, sticker], 1000, 1000, 300, 300)).toBe(shape.id);
    expect(hitTest(measure, [shape, { ...sticker, hidden: true }], 1000, 1000, 500, 500)).toBe(shape.id);
    expect(hitTest(measure, [shape], 1000, 1000, 10, 10)).toBeNull();
  });
  it('hit tests rotated boxes', () => {
    const b = { x: 0, y: 40, w: 100, h: 20 };
    expect(pointInBox(50, 5, b)).toBe(false);
    expect(pointInBox(50, 5, b, 90)).toBe(true);
    expect(pointInBox(5, 50, b, 90)).toBe(false);
  });
  it('snaps near a target only', () => {
    expect(snap(50.8, [50])).toEqual({ v: 50, hit: 50 });
    expect(snap(53, [50])).toEqual({ v: 53, hit: null });
  });
  it('builds star outlines', () => {
    const pts = starPoints(5, 0.4);
    expect(pts).toHaveLength(10); expect(pts[0][0]).toBeCloseTo(0); expect(pts[0][1]).toBeCloseTo(-0.5);
  });
});

describe('templates and saved designs', () => {
  it('make fresh layers with unique ids each time', () => {
    for (const t of TEMPLATES) {
      const a = t.make(), b = t.make();
      expect(a.layers.length).toBeGreaterThan(0);
      expect(new Set([...a.layers, ...b.layers].map((l) => l.id)).size).toBe(a.layers.length + b.layers.length);
    }
    expect(makeTemplate('nope').layers).toHaveLength(2);
    expect(defaultDesign(true).layers[0]).toMatchObject({ type: 'text', text: 'DV' });
  });
  it('upgrades a design saved by the single-title version', () => {
    const d = reviveDesign({ bgType: 'color', color: '#112233', title: 'Old title', subtitle: 'Old sub', titleSize: 80, shadow: true, font: 'serif', align: 'left' });
    expect(d.color).toBe('#112233');
    expect(d.layers.map((l) => l.type === 'text' && l.text)).toEqual(['Old title', 'Old sub']);
    expect(d.layers[0]).toMatchObject({ size: 80, shadow: 'soft', font: 'serif', align: 'left' });
    expect('title' in d).toBe(false);
    expect(reviveDesign(null).layers).toHaveLength(2);
    expect(reviveDesign({ layers: [{ type: 'text', text: 'x' }, { type: 'bogus' }], bgType: 'image' })).toMatchObject({ bgType: 'gradient', layers: [{ text: 'x', weight: 700 }] });
  });
});

describe('undo history', () => {
  it('undoes and redoes', () => {
    let h = historyOf(1);
    h = commit(h, 2); h = commit(h, 3);
    expect(h.past).toEqual([1, 2]);
    h = undo(h); expect(h.present).toBe(2); expect(h.future).toEqual([3]);
    h = redo(h); expect(h.present).toBe(3);
    h = undo(undo(undo(h))); expect(h.present).toBe(1); expect(undo(h)).toBe(h);
    h = commit(h, 9); expect(h.future).toEqual([]); expect(redo(h)).toBe(h);
  });
  it('merges a run of changes with the same key into one step', () => {
    let h = historyOf(0);
    h = commit(h, 1, 'drag', 1000); h = commit(h, 2, 'drag', 1100); h = commit(h, 3, 'drag', 1200);
    expect(h.past).toEqual([0]); expect(undo(h).present).toBe(0);
    h = commit(h, 4, 'drag', 5000); expect(h.past).toEqual([0, 3]);
    h = commit(h, 5, 'other', 5001); expect(h.past).toEqual([0, 3, 4]);
    expect(commit(h, 5)).toBe(h);
  });
  it('caps the number of steps', () => {
    let h = historyOf(0);
    for (let i = 1; i <= 150; i++) h = commit(h, i);
    expect(h.past).toHaveLength(100); expect(h.past[0]).toBe(50);
  });
});
