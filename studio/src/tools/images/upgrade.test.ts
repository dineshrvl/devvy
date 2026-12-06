import { describe, expect, it } from 'vitest';
import { unzlibSync } from 'fflate';
import { centred, dragBoxPx, editBox, gripsOf, hitBox, reshape, snapBox, unrotate } from './_boxes';
import { encodeTiff, isAnimated, stripWebp } from './_codecs';
import { fitColors, keepFormat, savedLabel, sourceFormat } from './_compress';
import { memeTexts, newText, placeAt, regionsToText } from './_markup';
import { activeAdj, applyEdit, autoLevels, curveLut, FLAT_TONE, highlightsShadows, histogram, isFlatTone, NEUTRAL, straightenSize, toneLut } from './_photo';
import { mapToPalette, quantizePng } from './_quant';
import { resample, weights } from './_resample';
import { planResize, PRESETS } from './_resize';

describe('boxes on an image', () => {
  const b = { x: 100, y: 100, w: 200, h: 100 };
  it('finds grips before the inside, and nothing outside', () => {
    expect(hitBox(b, { x: 101, y: 99 }, 6)).toBe('nw'); expect(hitBox(b, { x: 300, y: 150 }, 6)).toBe('e'); expect(hitBox(b, { x: 200, y: 150 }, 6)).toBe('move');
    expect(hitBox(b, { x: 50, y: 50 }, 6)).toBeNull(); expect(hitBox(b, { x: 300, y: 150 }, 6, gripsOf('corners'))).toBe('move'); expect(gripsOf('sides')).toEqual(['e', 'w']);
  });
  it('hit-tests a rotated box in its own frame', () => {
    const p = unrotate({ x: 200, y: 50 }, b, 90); expect(p.x).toBeCloseTo(100); expect(p.y).toBeCloseTo(150);
    expect(hitBox(b, { x: 200, y: 60 }, 4, [], 90)).toBe('move'); expect(hitBox(b, { x: 290, y: 150 }, 4, [], 90)).toBeNull();
  });
  it('moves inside the image only', () => expect(dragBoxPx(b, 'move', { x: 0, y: 0 }, { x: 900, y: -900 }, 500, 400)).toEqual({ x: 300, y: 0, w: 200, h: 100 }));
  it('resizes from an edge, keeping the other edges', () => {
    expect(dragBoxPx(b, 'e', { x: 300, y: 150 }, { x: 350, y: 0 }, 500, 400)).toEqual({ x: 100, y: 100, w: 250, h: 100 });
    expect(dragBoxPx(b, 'w', { x: 100, y: 150 }, { x: 50, y: 0 }, 500, 400)).toEqual({ x: 50, y: 100, w: 250, h: 100 });
    expect(dragBoxPx(b, 'n', { x: 0, y: 100 }, { x: 0, y: 900 }, 500, 400, 0, 10)).toEqual({ x: 100, y: 190, w: 200, h: 10 });
    expect(dragBoxPx(b, 'e', { x: 300, y: 0 }, { x: 9999, y: 0 }, 500, 400).w).toBe(400);
  });
  it('keeps the aspect ratio from edges and corners, inside the image', () => {
    const e = dragBoxPx(b, 'e', { x: 300, y: 150 }, { x: 400, y: 150 }, 500, 400, 2); expect(e.w / e.h).toBeCloseTo(2); expect(e.y + e.h / 2).toBeCloseTo(150);
    const c = dragBoxPx(b, 'se', { x: 300, y: 200 }, { x: 480, y: 210 }, 500, 400, 2); expect(c.w / c.h).toBeCloseTo(2); expect(c.x).toBe(100); expect(c.y).toBe(100); expect(c.x + c.w).toBeLessThanOrEqual(500);
    const far = dragBoxPx(b, 'se', { x: 300, y: 200 }, { x: 5000, y: 5000 }, 500, 400, 1); expect(far.w).toBeCloseTo(300); expect(far.h).toBeCloseTo(300);
  });
  it('draws a new box in any direction', () => {
    expect(dragBoxPx({ x: 0, y: 0, w: 0, h: 0 }, 'new', { x: 200, y: 200 }, { x: 150, y: 120 }, 500, 400)).toEqual({ x: 150, y: 120, w: 50, h: 80 });
  });
  it('snaps, reshapes and edits by number', () => {
    expect(snapBox({ x: -3.2, y: 10.6, w: 9999, h: 0 }, 100, 50)).toEqual({ x: 0, y: 11, w: 100, h: 1 });
    const r = reshape({ x: 0, y: 0, w: 100, h: 400 }, 1, 500, 300); expect(r.w).toBe(300); expect(r.h).toBe(300); expect(r.x).toBe(0);
    expect(centred(400, 200, 1)).toEqual({ x: 100, y: 0, w: 200, h: 200 }); expect(centred(400, 200, 0, 0.5)).toEqual({ x: 100, y: 50, w: 200, h: 100 });
    expect(editBox(b, 'x', 9999, 500, 400).x).toBe(300); expect(editBox(b, 'w', 9999, 500, 400).w).toBe(400);
    const a = editBox(b, 'w', 300, 500, 400, 2); expect(a).toMatchObject({ w: 300, h: 150 }); expect(editBox(b, 'h', NaN, 500, 400).h).toBe(1);
  });
});

describe('resampling', () => {
  const flat = (w: number, h: number, c: number[]) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(c, i * 4); return d; };
  it('weights sum to one for every output pixel', () => {
    for (const f of ['box', 'bilinear', 'bicubic', 'lanczos'] as const) for (const [s, d] of [[100, 37], [10, 64], [5, 5]]) {
      const w = weights(s, d, f);
      for (let i = 0; i < d; i++) { let sum = 0; for (let j = 0; j < w.size; j++) sum += w.w[i * w.size + j]; expect(sum).toBeCloseTo(1, 5); expect(w.start[i]).toBeGreaterThanOrEqual(0); }
    }
  });
  it('a flat colour stays flat under every filter, up or down', () => {
    for (const f of ['nearest', 'box', 'bilinear', 'bicubic', 'lanczos'] as const) for (const [w, h] of [[3, 2], [40, 30]]) {
      const out = resample(flat(16, 12, [200, 100, 50, 255]), 16, 12, w, h, f);
      expect(out.length).toBe(w * h * 4); expect(Array.from(out.subarray(0, 4))).toEqual([200, 100, 50, 255]); expect(Array.from(out.subarray(out.length - 4))).toEqual([200, 100, 50, 255]);
    }
  });
  it('halving averages neighbours and nearest picks one', () => {
    const d = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
    expect(resample(d, 2, 1, 1, 1, 'box')[0]).toBe(128); expect([0, 255]).toContain(resample(d, 2, 1, 1, 1, 'nearest')[0]);
  });
  it('transparent pixels do not darken their neighbours', () => {
    const d = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]), out = resample(d, 2, 1, 1, 1, 'box');
    expect(out[0]).toBe(255); expect(out[3]).toBe(128);
  });
});

describe('resize planning', () => {
  it('fits inside by default and works one side out from the other', () => {
    expect(planResize(2000, 1000, { unit: 'pixels', width: 500, height: 0 })).toMatchObject({ outW: 500, outH: 250, dx: 0, dy: 0 });
    expect(planResize(2000, 1000, { unit: 'pixels', width: 500, height: 500 })).toMatchObject({ outW: 500, outH: 250 });
    expect(planResize(2000, 1000, { unit: 'percent', percent: 10 })).toMatchObject({ outW: 200, outH: 100 });
    expect(planResize(2000, 1000, { unit: 'longest', longest: 100, fit: 'cover' })).toMatchObject({ outW: 100, outH: 50, fit: 'contain' });
  });
  it('cover fills and centres the overflow, pad centres inside, stretch ignores the shape', () => {
    expect(planResize(2000, 1000, { unit: 'pixels', width: 500, height: 500, fit: 'cover' })).toMatchObject({ outW: 500, outH: 500, drawW: 1000, drawH: 500, dx: -250, dy: 0 });
    expect(planResize(2000, 1000, { unit: 'pixels', width: 500, height: 500, fit: 'pad' })).toMatchObject({ outW: 500, outH: 500, drawW: 500, drawH: 250, dx: 0, dy: 125 });
    expect(planResize(2000, 1000, { unit: 'pixels', width: 300, height: 700, fit: 'stretch' })).toMatchObject({ outW: 300, outH: 700, drawW: 300, drawH: 700 });
    expect(planResize(2000, 1000, { unit: 'pixels', width: 300, height: 700, keep: false })).toMatchObject({ outW: 300, outH: 700 });
  });
  it('never enlarges when asked, and presets carry their size', () => {
    expect(planResize(200, 100, { unit: 'pixels', width: 800, height: 0, noUp: true })).toMatchObject({ outW: 200, outH: 100 });
    expect(planResize(200, 100, { unit: 'pixels', width: 400, height: 400, fit: 'pad', noUp: true })).toMatchObject({ outW: 400, outH: 400, drawW: 200, drawH: 100, dx: 100, dy: 150 });
    expect(planResize(4000, 3000, { unit: 'preset', preset: 'ig-square', fit: 'cover' })).toMatchObject({ outW: 1080, outH: 1080 });
    expect(planResize(4000, 3000, { unit: 'preset', preset: 'email' })).toMatchObject({ outW: 600, outH: 450 });
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  });
});

describe('formats', () => {
  it('writes a readable baseline TIFF', () => {
    const d = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128]), t = encodeTiff(d, 2, 1), v = new DataView(t.buffer);
    expect(String.fromCharCode(t[0], t[1])).toBe('II'); expect(v.getUint16(2, true)).toBe(42);
    const ifd = v.getUint32(4, true), n = v.getUint16(ifd, true), tags = new Map<number, number>();
    for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; tags.set(v.getUint16(e, true), v.getUint16(e + 2, true) === 3 ? v.getUint16(e + 8, true) : v.getUint32(e + 8, true)); }
    expect(tags.get(256)).toBe(2); expect(tags.get(257)).toBe(1); expect(tags.get(277)).toBe(4); expect(tags.get(279)).toBe(8); expect(tags.get(262)).toBe(2);
    expect(Array.from(t.subarray(tags.get(273)!, tags.get(273)! + 8))).toEqual(Array.from(d));
    const rgb = encodeTiff(d, 2, 1, false, [0, 0, 0]); expect(rgb.length).toBe(t.length - 2 - 12); expect(Array.from(rgb.subarray(rgb.length - 6))).toEqual([255, 0, 0, 0, 128, 0]);
  });
  it('tells animations from still images', () => {
    const gif = (frames: number) => { const b = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255]; for (let i = 0; i < frames; i++) b.push(0x21, 0xf9, 4, 0, 5, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0); b.push(0x3b); return new Uint8Array(b); };
    expect(isAnimated(gif(1))).toBe(false); expect(isAnimated(gif(3))).toBe(true);
    const webp = (flags: number) => new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8X'].map((c) => c.charCodeAt(0)), [10, 0, 0, 0, flags, 0, 0, 0]));
    expect(isAnimated(webp(0x02))).toBe(true); expect(isAnimated(webp(0x10))).toBe(false);
    const chunk = (t: string, len: number) => [0, 0, 0, len, ...[...t].map((c) => c.charCodeAt(0)), ...new Array(len).fill(0), 0, 0, 0, 0];
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    expect(isAnimated(new Uint8Array([...sig, ...chunk('IHDR', 13), ...chunk('acTL', 8), ...chunk('IDAT', 2)]))).toBe(true);
    expect(isAnimated(new Uint8Array([...sig, ...chunk('IHDR', 13), ...chunk('IDAT', 2)]))).toBe(false); expect(isAnimated(new Uint8Array([255, 216, 255]))).toBe(false);
  });
  it('cuts EXIF and XMP out of a WebP and fixes the header', () => {
    const str = (t: string) => [...t].map((c) => c.charCodeAt(0));
    const chunk = (t: string, data: number[]) => [...str(t), data.length, 0, 0, 0, ...data, ...(data.length & 1 ? [0] : [])];
    const body = [...chunk('VP8X', [0x0c | 0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...chunk('VP8 ', [1, 2, 3]), ...chunk('EXIF', [9, 9, 9, 9, 9]), ...chunk('XMP ', [7, 7])];
    const file = new Uint8Array([...str('RIFF'), body.length + 4, 0, 0, 0, ...str('WEBP'), ...body]), r = stripWebp(file);
    expect(r.removed).toEqual(['EXIF', 'XMP']); expect(r.bytes.length).toBe(12 + 18 + 12);
    expect(new DataView(r.bytes.buffer).getUint32(4, true)).toBe(r.bytes.length - 8); expect(r.bytes[20]).toBe(0x10); expect(file[20]).toBe(0x1c);
    expect(Array.from(r.bytes.subarray(30))).toEqual(chunk('VP8 ', [1, 2, 3])); expect(() => stripWebp(new Uint8Array(20))).toThrow(/WebP/);
  });
  it('knows what keeping the format means', () => {
    const f = (name: string, type = '') => new File(['x'], name, { type });
    expect(sourceFormat(f('a.JPEG'))).toBe('jpg'); expect(sourceFormat(f('a', 'image/webp'))).toBe('webp'); expect(sourceFormat(f('a.bmp', 'image/bmp'))).toBe('other');
    expect(keepFormat(f('a.heic'))).toBe('jpg'); expect(keepFormat(f('a.tif', 'image/tiff'))).toBe('jpg'); expect(keepFormat(f('a.bmp'))).toBe('png'); expect(keepFormat(f('a.gif'))).toBe('gif');
    expect(savedLabel(1000, 250)).toBe('-75%'); expect(savedLabel(1000, 1080)).toBe('+8.0%'); expect(savedLabel(0, 10)).toBe('-0.0%');
  });
});

describe('palette PNG', () => {
  const palette = [[0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 0]];
  it('maps to the nearest colour and sends clear pixels to the clear entry', () => {
    const d = new Uint8ClampedArray([10, 10, 10, 255, 250, 240, 250, 255, 255, 255, 255, 0]);
    expect(Array.from(mapToPalette(d, 3, 1, palette))).toEqual([0, 1, 2]);
  });
  it('dithering turns mid grey into a mix of black and white with the same average', () => {
    const w = 32, d = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) d.set([128, 128, 128, 255], i * 4);
    const two = palette.slice(0, 2), plain = mapToPalette(d, w, w, two, 0), mixed = mapToPalette(d, w, w, two, 1);
    expect(new Set(plain).size).toBe(1);
    const white = mixed.reduce((n, v) => n + v, 0) / mixed.length; expect(white).toBeGreaterThan(0.42); expect(white).toBeLessThan(0.58);
  });
  it('produces a valid 8-bit palette PNG with the requested number of colours', async () => {
    const w = 16, d = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) d.set([(i * 7) & 255, (i * 13) & 255, (i * 29) & 255, i % 9 ? 255 : 0], i * 4);
    const png = await quantizePng({ data: d, width: w, height: w, colors: 8, dither: 0.5 }), v = new DataView(png.buffer, png.byteOffset);
    expect(Array.from(png.subarray(0, 4))).toEqual([137, 80, 78, 71]); expect(v.getUint32(16)).toBe(w); expect(png[24]).toBe(8); expect(png[25]).toBe(3);
    let o = 8, plte = 0, idat: Uint8Array | null = null, trns = false;
    while (o < png.length) { const len = v.getUint32(o), type = String.fromCharCode(...png.subarray(o + 4, o + 8)); if (type === 'PLTE') plte = len / 3; if (type === 'tRNS') trns = true; if (type === 'IDAT') idat = png.subarray(o + 8, o + 8 + len); o += 12 + len; }
    expect(plte).toBeGreaterThan(1); expect(plte).toBeLessThanOrEqual(8); expect(trns).toBe(true);
    const raw = unzlibSync(idat!); expect(raw.length).toBe((w + 1) * w); expect(Math.max(...raw)).toBeLessThan(plte);
  });
  it('finds the most colours that fit a size', async () => {
    const encode = async (n: number) => new Blob([new Uint8Array(n * 10)]);
    const r = await fitColors(encode, 1000); expect(r).toMatchObject({ colors: 100, fits: true });
    expect((await fitColors(encode, 99999)).colors).toBe(256); expect(await fitColors(encode, 5)).toMatchObject({ colors: 2, fits: false });
  });
});

describe('photo editor tone and geometry', () => {
  it('a straight curve changes nothing and curves pass through their points without overshoot', () => {
    expect(Array.from(curveLut([[0, 0], [255, 255]]))).toEqual(Array.from({ length: 256 }, (_, i) => i));
    const lut = curveLut([[0, 0], [64, 32], [128, 200], [255, 255]]);
    expect(lut[64]).toBe(32); expect(lut[128]).toBe(200); expect(lut[0]).toBe(0); expect(lut[255]).toBe(255);
    for (let i = 1; i < 256; i++) expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1]);
    expect(curveLut([[0, 255], [255, 0]])[0]).toBe(255); expect(isFlatTone(FLAT_TONE)).toBe(true); expect(isFlatTone({ ...FLAT_TONE, points: [[0, 0], [128, 140], [255, 255]] })).toBe(false);
  });
  it('levels stretch between the black and white points and gamma moves the midtones', () => {
    const l = toneLut({ ...FLAT_TONE, black: 50, white: 200 });
    expect(l[50]).toBe(0); expect(l[20]).toBe(0); expect(l[200]).toBe(255); expect(l[125]).toBe(128);
    expect(toneLut({ ...FLAT_TONE, gamma: 2 })[128]).toBeGreaterThan(170); expect(toneLut({ ...FLAT_TONE, gamma: 0.5 })[128]).toBeLessThan(80);
  });
  it('auto levels clip the empty ends of the histogram', () => {
    const d = new Uint8ClampedArray(400 * 4);
    for (let i = 0; i < 400; i++) { const v = 60 + (i % 100); d.set([v, v, v, 255], i * 4); }
    const h = histogram(d); expect(h.reduce((a, b) => a + b, 0)).toBe(400);
    const a = autoLevels(h, 0.005); expect(a.black).toBeGreaterThanOrEqual(60); expect(a.black).toBeLessThan(64); expect(a.white).toBeLessThanOrEqual(159); expect(a.white).toBeGreaterThan(155);
    const flat = new Uint32Array(256); flat[128] = 100; expect(autoLevels(flat)).toEqual({ black: 0, white: 255 });
  });
  it('shadows lift dark tones and leave highlights, highlights do the reverse', () => {
    const px = () => new Uint8ClampedArray([40, 40, 40, 255, 220, 220, 220, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
    const s = px(); highlightsShadows(s, 0, 100); expect(s[0]).toBeGreaterThan(55); expect(Math.abs(s[4] - 220)).toBeLessThan(6); expect(s[8]).toBe(0); expect(s[12]).toBe(255);
    const h = px(); highlightsShadows(h, -100, 0); expect(h[4]).toBeLessThan(200); expect(Math.abs(h[0] - 40)).toBeLessThan(6);
    const c = new Uint8ClampedArray([80, 40, 20, 255]); highlightsShadows(c, 0, 60); expect(c[0] / c[1]).toBeCloseTo(2, 0); expect(c[0]).toBeGreaterThan(80);
  });
  it('a switched-off group is neutral, and tone and detail run through applyEdit', () => {
    const a = { ...NEUTRAL, exposure: 50, saturation: 30, sharpen: 40 };
    expect(activeAdj(a, { light: true })).toMatchObject({ exposure: 0, saturation: 30, sharpen: 40 }); expect(activeAdj(a, { color: true, detail: true })).toMatchObject({ exposure: 50, saturation: 0, sharpen: 0 });
    const d = new Uint8ClampedArray([100, 100, 100, 255]); applyEdit(d, 1, 1, NEUTRAL, 1, { ...FLAT_TONE, black: 100 }); expect(d[0]).toBe(0);
    const old = new Uint8ClampedArray([10, 20, 30, 255]); applyEdit(old, 1, 1, { brightness: 0, contrast: 0, saturation: 0, exposure: 100, temperature: 0, blur: 0, vignette: 0 } as any); expect(Array.from(old)).toEqual([40, 80, 120, 255]);
    const edge = new Uint8ClampedArray(8 * 4); for (let i = 0; i < 8; i++) edge.set(i < 4 ? [60, 60, 60, 255] : [180, 180, 180, 255], i * 4);
    applyEdit(edge, 8, 1, { ...NEUTRAL, sharpen: 100 }); expect(edge[12]).toBeLessThan(60); expect(edge[16]).toBeGreaterThan(180);
  });
  it('straightening trims just enough to hide the corners', () => {
    expect(straightenSize(1000, 500, 0)).toMatchObject({ w: 1000, h: 500, zoom: 1 });
    const s = straightenSize(1000, 500, 10); expect(s.w / s.h).toBeCloseTo(2, 1); expect(s.zoom).toBeCloseTo(Math.cos(Math.PI / 18) + 2 * Math.sin(Math.PI / 18));
    expect(straightenSize(500, 1000, -10).zoom).toBeCloseTo(s.zoom);
  });
});

describe('markup', () => {
  it('places a watermark at the nine positions with a margin', () => {
    expect(placeAt('tl', 1000, 500, 200, 50, 10)).toEqual({ x: 10, y: 10 }); expect(placeAt('br', 1000, 500, 200, 50, 10)).toEqual({ x: 790, y: 440 }); expect(placeAt('mc', 1000, 500, 200, 50, 10)).toEqual({ x: 400, y: 225 });
  });
  it('starts text inside the image and builds the meme layout', () => {
    const t = newText(1000, 600); expect(t.x).toBe(100); expect(t.w).toBe(800); expect(t.size).toBe(60);
    const [top, bottom] = memeTexts(1000, 600); expect(top.upper).toBe(true); expect(top.font).toBe('impact'); expect(top.outline).toBeGreaterThan(0); expect(top.y).toBeLessThan(60); expect(bottom.y).toBeGreaterThan(400); expect(top.id).not.toBe(bottom.id);
    expect(regionsToText([{ id: 'a', x: 1.4, y: 2.6, w: 30, h: 40 }, { id: 'b', x: 0, y: 0, w: 5, h: 5 }])).toBe('1, 3, 30, 40\n0, 0, 5, 5');
  });
});
