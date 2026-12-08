import { describe, expect, it } from 'vitest';
import { applyEdit, boxToPixels, centredBox, dragBox, isNeutral, NEUTRAL } from './_photo';
import { cellToHex, deserialize, floodFill, gridToRgba, hexToCell, linePoints, resizeGrid, serialize } from './_pixelart';
import { cameraError, shotName } from './_webcam';
import { compositeFrames } from './gif';
import { affineBounds, matrixOf, metaRows } from './transform';
import { applyLook, LOOKS } from './filters';
import { borderColor } from './background';
import { fitQuality } from './compress';
import { anchor } from './annotate';
import { relativeCrop, runQueue, uniqueNames } from './batch';

describe('photo editor', () => {
  it('neutral settings leave pixels alone', () => {
    const d = new Uint8ClampedArray([10, 20, 30, 255, 200, 100, 50, 255]), before = Array.from(d);
    expect(isNeutral(NEUTRAL)).toBe(true);
    applyEdit(d, 2, 1, NEUTRAL); expect(Array.from(d)).toEqual(before);
  });
  it('full exposure is two stops', () => {
    const d = new Uint8ClampedArray([10, 20, 30, 255]); applyEdit(d, 1, 1, { ...NEUTRAL, exposure: 100 });
    expect(Array.from(d)).toEqual([40, 80, 120, 255]);
  });
  it('centred crop box has the requested pixel aspect', () => {
    const b = centredBox(2000, 1000, 1, 0.9), p = boxToPixels(b, 2000, 1000);
    expect(p.w).toBe(p.h); expect(p.h).toBe(900); expect(p.x).toBe(550);
    const free = centredBox(2000, 1000, 0); expect(free.x).toBeCloseTo(0.05); expect(free.w).toBe(0.9); expect(free.h).toBe(0.9);
  });
  it('moving a box keeps it inside the image', () => {
    const b = dragBox({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 'move', { x: 0.3, y: 0.3 }, { x: 0.9, y: 0.2 });
    expect(b.x).toBeCloseTo(0.5); expect(b.y).toBeCloseTo(0); expect(b.w).toBe(0.5);
  });
  it('dragging a corner keeps the opposite corner fixed', () => {
    const b = dragBox({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 'nw', { x: 0.2, y: 0.2 }, { x: 0.1, y: 0.3 });
    expect(b.x).toBeCloseTo(0.1); expect(b.y).toBeCloseTo(0.3); expect(b.x + b.w).toBeCloseTo(0.6); expect(b.y + b.h).toBeCloseTo(0.6);
  });
  it('a new box honours the aspect and stays in bounds', () => {
    const b = dragBox({ x: 0, y: 0, w: 0, h: 0 }, 'new', { x: 0.5, y: 0.5 }, { x: 1.4, y: 0.6 }, 2);
    expect(b.w / b.h).toBeCloseTo(2); expect(b.x + b.w).toBeLessThanOrEqual(1.0000001); expect(b.y + b.h).toBeLessThanOrEqual(1.0000001);
    const up = dragBox({ x: 0, y: 0, w: 0, h: 0 }, 'new', { x: 0.5, y: 0.5 }, { x: 0.3, y: 0.2 });
    expect(up.x).toBeCloseTo(0.3); expect(up.y).toBeCloseTo(0.2); expect(up.w).toBeCloseTo(0.2); expect(up.h).toBeCloseTo(0.3);
  });
  it('pixel box is never empty or outside', () => expect(boxToPixels({ x: 0.999, y: 0.999, w: 0, h: 0.5 }, 100, 100)).toEqual({ x: 99, y: 99, w: 1, h: 1 }));
});

describe('pixel art', () => {
  it('converts colours both ways', () => {
    expect(hexToCell('#ff8000')).toBe(0xffff8000); expect(cellToHex(0xffff8000)).toBe('#ff8000'); expect(cellToHex(hexToCell('#000'))).toBe('#000000');
    expect(hexToCell('#000000')).not.toBe(0);
  });
  it('flood fill stops at other colours and does not wrap around rows', () => {
    const R = hexToCell('#ff0000'), B = hexToCell('#0000ff');
    // . R .
    // . R .
    // . R .
    const g = new Uint32Array([0, R, 0, 0, R, 0, 0, R, 0]), out = floodFill(g, 3, 0, 0, B);
    expect(Array.from(out)).toEqual([B, R, 0, B, R, 0, B, R, 0]);
    expect(Array.from(g)).toEqual([0, R, 0, 0, R, 0, 0, R, 0]);
    expect(Array.from(floodFill(g, 3, 1, 0, R))).toEqual(Array.from(g));
  });
  it('line covers both ends without gaps', () => {
    expect(linePoints(0, 0, 3, 0)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
    expect(linePoints(2, 2, 0, 0)).toEqual([[2, 2], [1, 1], [0, 0]]);
    const p = linePoints(0, 0, 5, 2);
    expect(p[0]).toEqual([0, 0]); expect(p[p.length - 1]).toEqual([5, 2]);
    for (let i = 1; i < p.length; i++) expect(Math.max(Math.abs(p[i][0] - p[i - 1][0]), Math.abs(p[i][1] - p[i - 1][1]))).toBe(1);
  });
  it('resizing keeps the top-left cells', () => {
    const g = new Uint32Array([1, 2, 3, 4]);
    expect(Array.from(resizeGrid(g, 2, 3))).toEqual([1, 2, 0, 3, 4, 0, 0, 0, 0]);
    expect(Array.from(resizeGrid(resizeGrid(g, 2, 3), 3, 1))).toEqual([1]);
  });
  it('exports RGBA with transparent empty cells', () => {
    expect(Array.from(gridToRgba(new Uint32Array([0, hexToCell('#102030')]), 1).subarray(0, 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(gridToRgba(new Uint32Array([hexToCell('#102030'), 0, 0, 0]), 2).subarray(0, 4))).toEqual([16, 32, 48, 255]);
  });
  it('round-trips through storage, including black, and rejects bad data', () => {
    const g = new Uint32Array([0, hexToCell('#000000'), hexToCell('#ffffff'), hexToCell('#12ab9f')]);
    const back = deserialize(serialize(g, 2));
    expect(back?.n).toBe(2); expect(Array.from(back!.grid)).toEqual(Array.from(g));
    expect(deserialize(null)).toBeNull(); expect(deserialize('{"n":3,"cells":"1,2"}')).toBeNull(); expect(deserialize('nope')).toBeNull();
  });
});

describe('webcam', () => {
  it('explains each kind of failure', () => {
    expect(cameraError({ name: 'NotAllowedError' }).title).toMatch(/blocked/);
    expect(cameraError({ name: 'NotAllowedError' }, true).title).toMatch(/VS Code does not allow the camera/);
    expect(cameraError({ name: 'NotFoundError' }).title).toMatch(/No camera/);
    expect(cameraError({ name: 'NotReadableError' }).title).toMatch(/busy/);
    expect(cameraError({ name: 'Unsupported' }).title).toMatch(/not available/);
    expect(cameraError(new Error('boom')).hint).toBe('boom');
  });
  it('names photos by local time', () => expect(shotName(new Date(2026, 0, 5, 9, 3, 7), 'jpg')).toBe('photo-20260105-090307.jpg'));
});

describe('gif frames', () => {
  const patch = (w: number, h: number, c: number[]) => { const p = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) p.set(c, i * 4); return p; };
  const px = (d: Uint8ClampedArray, i: number) => Array.from(d.subarray(i * 4, i * 4 + 4));
  it('draws patches over the previous frame', () => {
    const frames = [...compositeFrames([
      { dims: { top: 0, left: 0, width: 2, height: 2 }, patch: patch(2, 2, [255, 0, 0, 255]), disposalType: 1 },
      { dims: { top: 1, left: 1, width: 1, height: 1 }, patch: patch(1, 1, [0, 0, 255, 255]), disposalType: 1 },
    ], 2, 2)];
    expect(px(frames[0], 3)).toEqual([255, 0, 0, 255]);
    expect(px(frames[1], 0)).toEqual([255, 0, 0, 255]); expect(px(frames[1], 3)).toEqual([0, 0, 255, 255]);
    expect(frames[0]).not.toBe(frames[1]);
  });
  it('honours clear and restore disposal, and transparent patch pixels', () => {
    const frames = [...compositeFrames([
      { dims: { top: 0, left: 0, width: 2, height: 1 }, patch: patch(2, 1, [9, 9, 9, 255]), disposalType: 1 },
      { dims: { top: 0, left: 0, width: 1, height: 1 }, patch: patch(1, 1, [1, 1, 1, 255]), disposalType: 3 },
      { dims: { top: 0, left: 1, width: 1, height: 1 }, patch: patch(1, 1, [2, 2, 2, 255]), disposalType: 2 },
      { dims: { top: 0, left: 0, width: 2, height: 1 }, patch: patch(2, 1, [5, 5, 5, 0]), disposalType: 1 },
    ], 2, 1)];
    expect(px(frames[1], 0)).toEqual([1, 1, 1, 255]);
    expect(px(frames[2], 0)).toEqual([9, 9, 9, 255]); expect(px(frames[2], 1)).toEqual([2, 2, 2, 255]);
    expect(px(frames[3], 0)).toEqual([9, 9, 9, 255]); expect(px(frames[3], 1)).toEqual([0, 0, 0, 0]);
  });
  it('ignores patch pixels outside the screen', () => {
    const frames = [...compositeFrames([{ dims: { top: 0, left: 1, width: 2, height: 2 }, patch: patch(2, 2, [7, 7, 7, 255]) }], 2, 1)];
    expect(Array.from(frames[0])).toEqual([0, 0, 0, 0, 7, 7, 7, 255]);
  });
});

describe('transform', () => {
  it('identity, scale and quarter turn matrices', () => {
    expect(matrixOf({})).toEqual([1, 0, 0, 1]);
    expect(matrixOf({ scaleX: 2, scaleY: -1 }).map((v) => v + 0)).toEqual([2, 0, 0, -1]);
    const m = matrixOf({ rotate: 90 });
    expect(m[0]).toBeCloseTo(0); expect(m[1]).toBeCloseTo(1); expect(m[2]).toBeCloseTo(-1); expect(m[3]).toBeCloseTo(0);
  });
  it('bounds of the transformed image', () => {
    expect(affineBounds(200, 100, matrixOf({ rotate: 90 }))).toMatchObject({ w: 100, h: 200 });
    expect(affineBounds(200, 100, matrixOf({ scaleX: 0.5, scaleY: 2 }))).toMatchObject({ w: 100, h: 200, minX: 0, minY: 0 });
    const skew = affineBounds(100, 100, matrixOf({ skewX: 45 })); expect(skew.w).toBe(200); expect(skew.h).toBe(100);
    const flip = affineBounds(100, 50, matrixOf({ scaleX: -1 })); expect(flip.w).toBe(100); expect(flip.minX).toBe(-100);
  });
  it('formats metadata rows', () => {
    const rows = metaRows({ Make: 'Canon', FNumber: 2.8000000001, ISO: 100, LensInfo: [24, 70], Thumb: new Uint8Array(12), Empty: '', Nothing: undefined, DateTimeOriginal: new Date(2024, 4, 3, 10, 20, 30) });
    expect(rows.map((r) => r.label)).toEqual(['Make', 'FNumber', 'ISO', 'Lens Info', 'Thumb', 'Date Time Original']);
    expect(rows[1].value).toBe('2.8'); expect(rows[3].value).toBe('24, 70'); expect(rows[4].value).toBe('12 bytes of binary data');
    expect(rows[5].value).toContain('2024');
    expect(metaRows(undefined)).toEqual([]);
  });
});

describe('filters, background, compress, annotate, batch', () => {
  it('the None look and zero strength change nothing; Noir removes colour', () => {
    const base = [200, 60, 30, 255];
    const a = new Uint8ClampedArray(base); applyLook(a, 'none'); expect(Array.from(a)).toEqual(base);
    const b = new Uint8ClampedArray(base); applyLook(b, 'vivid', 0); expect(Array.from(b)).toEqual(base);
    const c = new Uint8ClampedArray(base); applyLook(c, 'noir'); expect(c[0]).toBe(c[1]); expect(c[1]).toBe(c[2]); expect(c[3]).toBe(255);
    const half = new Uint8ClampedArray(base); applyLook(half, 'noir', 0.5);
    expect(half[0]).toBeLessThan(200); expect(half[0]).toBeGreaterThan(c[0]);
    expect(Object.keys(LOOKS).length).toBeGreaterThan(5);
  });
  it('border colour is the most common edge colour, not the average', () => {
    const w = 10, d = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) d.set([0, 180, 60, 255], i * 4);
    for (let x = 0; x < 4; x++) d.set([250, 250, 250, 255], x * 4);
    expect(borderColor(d, w, w)).toEqual([0, 180, 60]);
  });
  it('finds the highest quality that fits the target size', async () => {
    const encode = async (q: number) => new Blob([new Uint8Array(Math.round(q * 1000))]);
    const r = await fitQuality(encode, 500);
    expect(r.fits).toBe(true); expect(r.blob.size).toBeLessThanOrEqual(500); expect(r.blob.size).toBeGreaterThan(470);
    const top = await fitQuality(encode, 5000); expect(top.quality).toBe(0.95);
    const none = await fitQuality(encode, 10); expect(none.fits).toBe(false); expect(none.blob.size).toBeLessThan(100);
  });
  it('position anchors', () => { expect(anchor('tl')).toEqual([0, 0]); expect(anchor('mc')).toEqual([0.5, 0.5]); expect(anchor('br')).toEqual([1, 1]); expect(anchor('')).toEqual([0.5, 0.5]); });
  it('a batch carries on past a failed file, reports each file, and can be stopped', async () => {
    const files = [new File(['aaaa'], 'a.png'), new File(['bb'], 'b.png'), new File(['c'], 'c.png')];
    const log: string[] = [];
    const r = await runQueue(files, async (f) => { if (f.name === 'b.png') throw new Error('bad file'); return { blob: new Blob(['a']), filename: f.name.replace('png', 'webp') }; },
      (i, p) => log.push(`${i}:${p.status}${p.error ? `:${p.error}` : ''}${p.filename ? `:${p.filename}` : ''}`), undefined, 1);
    expect(r).toEqual({ done: 2, failed: 1, stopped: false });
    expect(log).toEqual(['0:working', '0:done:a.webp', '1:working', '1:failed:bad file', '2:working', '2:done:c.webp']);
    const ac = new AbortController(), seen: number[] = [];
    const s = await runQueue(files, async (f) => { seen.push(files.indexOf(f)); ac.abort(); return { blob: new Blob(['x']), filename: f.name }; }, () => undefined, ac.signal, 1);
    expect(s.stopped).toBe(true); expect(seen).toEqual([0]); expect(s.done).toBe(1);
  });
  it('runs files side by side without losing or repeating any', async () => {
    const files = Array.from({ length: 7 }, (_, i) => new File(['x'], `${i}.png`)), done: string[] = [];
    let live = 0, peak = 0;
    const r = await runQueue(files, async (f) => { live++; peak = Math.max(peak, live); await new Promise((res) => setTimeout(res, 2)); live--; done.push(f.name); return { blob: new Blob(['y']), filename: f.name }; }, () => undefined, undefined, 3);
    expect(r.done).toBe(7); expect(done.sort()).toEqual(files.map((f) => f.name)); expect(peak).toBe(3);
  });
  it('keeps names unique for the ZIP', () => expect(uniqueNames(['a.png', 'b.png', 'a.png', 'A.png', 'a'])).toEqual(['a.png', 'b.png', 'a-1.png', 'A-2.png', 'a']));
  it('applies one crop frame to pictures of other sizes', () => {
    expect(relativeCrop(1000, 500, { x: 0.25, y: 0, w: 0.5, h: 1 })).toEqual({ x: 250, y: 0, w: 500, h: 500 });
    const sq = relativeCrop(400, 1000, { x: 0, y: 0, w: 1, h: 1 }, 1); expect(sq).toEqual({ x: 0, y: 300, w: 400, h: 400 });
    const edge = relativeCrop(1000, 1000, { x: 0.8, y: 0.8, w: 0.2, h: 0.2 }, 2); expect(edge.w / edge.h).toBe(2); expect(edge.x + edge.w).toBeLessThanOrEqual(1000);
  });
});
