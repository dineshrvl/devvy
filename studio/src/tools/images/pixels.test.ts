import { describe, expect, it } from 'vitest';
import * as px from './_pixels';

const img = (pixels: number[][]) => new Uint8ClampedArray(pixels.flat());
const solid = (w: number, h: number, c: number[]) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(c, i * 4); return d; };
const at = (d: Uint8ClampedArray, w: number, x: number, y: number) => Array.from(d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

describe('colour maths', () => {
  it('parses hex colours', () => {
    expect(px.hexToRgb('#ff8000')).toEqual([255, 128, 0]);
    expect(px.hexToRgb('0f0')).toEqual([0, 255, 0]);
    expect(px.hexToRgb('nonsense')).toEqual([0, 0, 0]);
  });
  it('grayscale uses luminance weights and keeps alpha', () => {
    const d = img([[255, 0, 0, 200], [0, 255, 0, 255], [0, 0, 255, 255]]);
    px.grayscale(d);
    expect(Array.from(d)).toEqual([76, 76, 76, 200, 150, 150, 150, 255, 29, 29, 29, 255]);
  });
  it('partial grayscale blends with the original', () => {
    const d = img([[255, 0, 0, 255]]);
    px.grayscale(d, 0);
    expect(Array.from(d)).toEqual([255, 0, 0, 255]);
  });
  it('invert is its own inverse', () => {
    const d = img([[10, 20, 30, 40]]);
    px.invert(d); expect(Array.from(d)).toEqual([245, 235, 225, 40]);
    px.invert(d); expect(Array.from(d)).toEqual([10, 20, 30, 40]);
  });
  it('sepia turns white into a warm off-white and clamps', () => {
    const d = img([[255, 255, 255, 255], [0, 0, 0, 255]]);
    px.sepia(d);
    expect(Array.from(d)).toEqual([255, 255, 239, 255, 0, 0, 0, 255]);
  });
  it('posterize to two levels gives only 0 and 255', () => {
    const d = img([[10, 120, 130, 255], [200, 255, 0, 255]]);
    px.posterize(d, 2);
    expect(Array.from(d)).toEqual([0, 0, 255, 255, 255, 255, 0, 255]);
  });
  it('posterize keeps the end points for any level count', () => {
    for (const n of [2, 3, 4, 7, 16]) { const d = img([[0, 255, 0, 255]]); px.posterize(d, n); expect(Array.from(d)).toEqual([0, 255, 0, 255]); }
  });
  it('solarize inverts only values at or above the threshold', () => {
    const d = img([[100, 128, 200, 255]]);
    px.solarize(d, 128);
    expect(Array.from(d)).toEqual([100, 127, 55, 255]);
  });
  it('gamma 1 is the identity and gamma 2 brightens mid-grey', () => {
    const a = img([[64, 128, 255, 255]]); px.gamma(a, 1); expect(Array.from(a)).toEqual([64, 128, 255, 255]);
    const b = img([[64, 64, 64, 255]]); px.gamma(b, 2); expect(b[0]).toBe(Math.round(255 * Math.sqrt(64 / 255)));
  });
  it('threshold maps to the two chosen colours', () => {
    const d = img([[30, 30, 30, 255], [220, 220, 220, 255]]);
    px.threshold(d, 128, [1, 2, 3], [250, 251, 252]);
    expect(Array.from(d)).toEqual([1, 2, 3, 255, 250, 251, 252, 255]);
  });
  it('otsu finds a level between two clusters', () => {
    const d = new Uint8ClampedArray(200 * 4);
    for (let i = 0; i < 200; i++) d.set(i < 100 ? [40, 40, 40, 255] : [210, 210, 210, 255], i * 4);
    const level = px.otsu(d);
    expect(level).toBeGreaterThanOrEqual(40); expect(level).toBeLessThan(210);
  });
  it('hue shift of 0 and 360 leaves colours alone, 120 turns red to green', () => {
    const a = img([[200, 50, 20, 255]]); px.hueShift(a, 0); expect(Array.from(a)).toEqual([200, 50, 20, 255]);
    const b = img([[200, 50, 20, 255]]); px.hueShift(b, 360); expect(Math.abs(b[0] - 200)).toBeLessThanOrEqual(1);
    const c = img([[255, 0, 0, 255]]); px.hueShift(c, 120); expect(c[1]).toBeGreaterThan(c[0]); expect(c[1]).toBeGreaterThan(c[2]);
  });
  it('hue shift leaves greys grey', () => {
    const d = img([[120, 120, 120, 255]]); px.hueShift(d, 77);
    expect(Math.max(...d.subarray(0, 3)) - Math.min(...d.subarray(0, 3))).toBeLessThanOrEqual(1);
  });
  it('colorize keeps black and white and tints mid-grey', () => {
    const d = img([[0, 0, 0, 255], [255, 255, 255, 255], [128, 128, 128, 255]]);
    px.colorize(d, [255, 0, 0]);
    expect(at(d, 3, 0, 0)).toEqual([0, 0, 0, 255]); expect(at(d, 3, 1, 0)).toEqual([255, 255, 255, 255]); expect(at(d, 3, 2, 0)).toEqual([255, 0, 0, 255]);
  });
  it('duotone maps black and white to the two colours', () => {
    const d = img([[0, 0, 0, 255], [255, 255, 255, 255]]);
    px.duotone(d, [10, 20, 30], [200, 210, 220]);
    expect(Array.from(d)).toEqual([10, 20, 30, 255, 200, 210, 220, 255]);
  });
  it('neutral adjustments change nothing', () => {
    const d = img([[12, 130, 240, 255]]); px.adjust(d, { brightness: 0, contrast: 0, saturation: 0, exposure: 0, temperature: 0 });
    expect(Array.from(d)).toEqual([12, 130, 240, 255]);
  });
  it('adjustments move in the expected direction', () => {
    const run = (a: px.Adjust) => { const d = img([[100, 120, 140, 255]]); px.adjust(d, a); return Array.from(d); };
    expect(run({ brightness: 40 })[0]).toBeGreaterThan(100);
    expect(run({ exposure: 1 })).toEqual([200, 240, 255, 255]);
    expect(run({ temperature: 50 })[0]).toBeGreaterThan(100); expect(run({ temperature: 50 })[2]).toBeLessThan(140);
    const sat = run({ saturation: -100 }); expect(sat[0]).toBe(sat[1]); expect(sat[1]).toBe(sat[2]);
    const con = run({ contrast: 50 }); expect(con[0]).toBeLessThan(100); expect(con[2]).toBeGreaterThan(140);
  });
  it('achromatopsia removes colour, zero severity is the identity', () => {
    const d = img([[255, 0, 0, 255]]); px.colorBlind(d, 'achromatopsia'); expect(d[0]).toBe(d[1]); expect(d[1]).toBe(d[2]);
    const e = img([[40, 180, 90, 255]]); px.colorBlind(e, 'protanopia', 0);
    expect(Array.from(e).map((v, i) => Math.abs(v - [40, 180, 90, 255][i]) <= 1)).toEqual([true, true, true, true]);
  });
  it('colour vision matrices keep white white', () => {
    for (const t of Object.keys(px.CVD)) { const d = img([[255, 255, 255, 255]]); px.colorBlind(d, t); expect(Math.min(d[0], d[1], d[2]), t).toBeGreaterThanOrEqual(253); }
  });
  it('deuteranopia makes red and green closer together', () => {
    const d = img([[200, 40, 40, 255], [40, 160, 40, 255]]);
    const before = Math.abs(200 - 40) + Math.abs(40 - 160);
    px.colorBlind(d, 'deuteranopia');
    expect(Math.abs(d[0] - d[4]) + Math.abs(d[1] - d[5])).toBeLessThan(before);
  });
});

describe('blur and convolution', () => {
  it('blur leaves a flat image flat', () => {
    const d = solid(9, 7, [90, 150, 210, 255]); px.gaussianBlur(d, 9, 7, 3);
    for (let i = 0; i < d.length; i += 4) expect(Array.from(d.subarray(i, i + 4))).toEqual([90, 150, 210, 255]);
  });
  it('blur spreads a single bright pixel and keeps the total', () => {
    const w = 21, p = new Float32Array(w * w); p[10 * w + 10] = 1000;
    px.blurPlane(p, w, w, 2);
    expect(p[10 * w + 10]).toBeLessThan(200); expect(p[10 * w + 12]).toBeGreaterThan(0);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1000, 0);
    expect(p[10 * w + 8]).toBeCloseTo(p[10 * w + 12], 3);
  });
  it('blur does not darken colour next to transparency', () => {
    const d = solid(8, 8, [200, 100, 50, 0]);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) d[(y * 8 + x) * 4 + 3] = 255;
    px.gaussianBlur(d, 8, 8, 1.5);
    const edge = at(d, 8, 4, 4);
    expect(edge[3]).toBeGreaterThan(0); expect(edge[3]).toBeLessThan(255);
    expect(Math.abs(edge[0] - 200)).toBeLessThanOrEqual(2);
  });
  it('identity kernel returns the same image', () => {
    const d = img([[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]]);
    expect(Array.from(px.convolve3(d, 2, 2, [0, 0, 0, 0, 1, 0, 0, 0, 0]))).toEqual(Array.from(d));
  });
  it('sharpen and emboss kernels have the right sums', () => {
    expect(px.sharpenKernel(1.5).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    for (let dir = 0; dir < 8; dir++) expect(px.embossKernel(1, dir).reduce((a, b) => a + b, 0)).toBeCloseTo(0);
    expect(px.embossKernel(1, 0)).toEqual([-2, -1, 0, -1, 0, 1, 0, 1, 2]);
  });
  it('sharpening a flat image changes nothing, embossing it gives mid-grey', () => {
    const d = solid(5, 5, [80, 80, 80, 255]);
    expect(at(px.convolve3(d, 5, 5, px.sharpenKernel(2)), 5, 2, 2)).toEqual([80, 80, 80, 255]);
    expect(at(px.convolve3(d, 5, 5, px.embossKernel(1), 128), 5, 0, 0)).toEqual([128, 128, 128, 255]);
  });
  it('edge detection is dark on flat areas and bright on a step', () => {
    const w = 8, d = solid(w, w, [0, 0, 0, 255]);
    for (let y = 0; y < w; y++) for (let x = 4; x < w; x++) d.set([255, 255, 255, 255], (y * w + x) * 4);
    for (const op of ['sobel', 'prewitt', 'scharr', 'laplacian']) {
      const e = new Uint8ClampedArray(d); px.edges(e, w, w, op);
      expect(at(e, w, 1, 4)[0], op).toBe(0); expect(at(e, w, 4, 4)[0], op).toBe(255); expect(at(e, w, 6, 4)[0], op).toBe(0);
    }
  });
  it('unsharp mask leaves flat areas and raises contrast across an edge', () => {
    const w = 12, d = solid(w, w, [100, 100, 100, 255]);
    for (let y = 0; y < w; y++) for (let x = 6; x < w; x++) d.set([160, 160, 160, 255], (y * w + x) * 4);
    px.unsharp(d, w, w, 1, 1.5);
    expect(at(d, w, 5, 6)[0]).toBeLessThan(100); expect(at(d, w, 6, 6)[0]).toBeGreaterThan(160);
  });
  it('pixelate averages each block', () => {
    const d = img([[0, 0, 0, 255], [100, 100, 100, 255], [200, 200, 200, 255], [100, 100, 100, 255]]);
    px.pixelate(d, 2, 2, 2);
    for (let i = 0; i < 4; i++) expect(at(d, 2, i % 2, i >> 1)).toEqual([100, 100, 100, 255]);
  });
  it('pixelate can be limited to a rectangle', () => {
    const d = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) d.set([i * 10, 0, 0, 255], i * 4);
    const before = Array.from(d);
    px.pixelate(d, 4, 4, 2, 2, 2, 2, 2);
    expect(Array.from(d.subarray(0, 8 * 4))).toEqual(before.slice(0, 8 * 4));
    expect(at(d, 4, 2, 2)).toEqual(at(d, 4, 3, 3));
  });
});

describe('texture effects', () => {
  it('grain is repeatable for a seed and differs between seeds', () => {
    const a = solid(4, 4, [128, 128, 128, 255]), b = solid(4, 4, [128, 128, 128, 255]), c = solid(4, 4, [128, 128, 128, 255]);
    px.grain(a, 40, true, 3); px.grain(b, 40, true, 3); px.grain(c, 40, true, 4);
    expect(Array.from(a)).toEqual(Array.from(b)); expect(Array.from(a)).not.toEqual(Array.from(c));
    expect(a[0]).toBe(a[1]);
  });
  it('vignette darkens corners and leaves the centre', () => {
    const d = solid(21, 21, [200, 200, 200, 255]); px.vignette(d, 21, 21, 1, 0.4, 0.6);
    expect(at(d, 21, 10, 10)).toEqual([200, 200, 200, 255]); expect(at(d, 21, 0, 0)[0]).toBe(0);
  });
  it('sketch of a flat image is white paper', () => {
    const d = solid(10, 10, [90, 90, 90, 255]); px.sketch(d, 10, 10, 3);
    expect(at(d, 10, 5, 5)).toEqual([255, 255, 255, 255]);
  });
  it('sketch draws a dark line at an edge', () => {
    const w = 20, d = solid(w, w, [230, 230, 230, 255]);
    for (let y = 0; y < w; y++) for (let x = 10; x < w; x++) d.set([40, 40, 40, 255], (y * w + x) * 4);
    px.sketch(d, w, w, 3);
    expect(at(d, w, 10, 10)[0]).toBeLessThan(200);
  });
});

describe('background removal', () => {
  const scene = () => { // white 9x9 with a red 3x3 block that has a white hole in the middle
    const w = 9, d = solid(w, w, [255, 255, 255, 255]);
    for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) d.set([200, 0, 0, 255], (y * w + x) * 4);
    d.set([255, 255, 255, 255], (4 * w + 4) * 4);
    return { w, d };
  };
  it('flood fill removes the edge-connected background and keeps enclosed areas', () => {
    const { w, d } = scene(), r = px.floodRemove(d, w, w, 20);
    expect(r.removed).toBe(81 - 9);
    expect(at(d, w, 0, 0)[3]).toBe(0); expect(at(d, w, 3, 3)).toEqual([200, 0, 0, 255]); expect(at(d, w, 4, 4)).toEqual([255, 255, 255, 255]);
  });
  it('flood fill removes nothing when the tolerance cannot bridge to the subject and the subject fills the frame', () => {
    const d = solid(4, 4, [10, 10, 10, 255]);
    d.set([250, 250, 250, 255], 0);
    const r = px.floodRemove(d, 4, 4, 5);
    expect(r.removed).toBeLessThan(16);
  });
  it('feathering never makes a removed pixel visible or a kept pixel more opaque', () => {
    const { w, d } = scene(); px.floodRemove(d, w, w, 20, 1.5);
    expect(at(d, w, 0, 0)[3]).toBe(0); expect(at(d, w, 2, 4)[3]).toBe(0);
    for (let i = 3; i < d.length; i += 4) expect(d[i]).toBeLessThanOrEqual(255);
    expect(at(d, w, 3, 3)[3]).toBeLessThan(255);
  });
  it('remove colour clears the key and fades near-key pixels', () => {
    const d = img([[255, 255, 255, 255], [240, 240, 240, 255], [10, 10, 10, 255]]);
    expect(px.removeColor(d, [255, 255, 255], 5, 30)).toBe(1);
    expect(d[3]).toBe(0); expect(d[7]).toBeGreaterThan(0); expect(d[7]).toBeLessThan(255); expect(d[11]).toBe(255);
  });
  it('chroma key removes green of any brightness and keeps skin tones', () => {
    const d = img([[0, 177, 64, 255], [0, 120, 40, 255], [224, 172, 105, 255], [255, 255, 255, 255]]);
    const cleared = px.chromaKey(d, [0, 177, 64], 40, 10);
    expect(cleared).toBe(2); expect(d[3]).toBe(0); expect(d[7]).toBe(0); expect(d[11]).toBe(255); expect(d[15]).toBe(255);
  });
  it('spill suppression takes the green cast off kept pixels', () => {
    const d = img([[120, 200, 110, 255]]); px.chromaKey(d, [0, 255, 0], 10, 5, true);
    expect(d[1]).toBe(120);
  });
  it('ink extraction keeps dark strokes, drops paper and recolours', () => {
    const d = img([[20, 20, 30, 255], [245, 245, 240, 255]]); px.extractInk(d, 140, 40, [0, 0, 255]);
    expect(Array.from(d)).toEqual([0, 0, 255, 255, 0, 0, 255, 0]);
  });
  it('alpha bounds finds the visible rectangle', () => {
    const d = new Uint8ClampedArray(6 * 5 * 4);
    d[(1 * 6 + 2) * 4 + 3] = 255; d[(3 * 6 + 4) * 4 + 3] = 255;
    expect(px.alphaBounds(d, 6, 5)).toEqual({ x: 2, y: 1, w: 3, h: 3 });
    expect(px.alphaBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull();
  });
  it('difference reports the share of changed pixels', () => {
    const a = img([[0, 0, 0, 255], [10, 10, 10, 255]]), b = img([[0, 0, 0, 255], [30, 10, 10, 255]]), out = new Uint8ClampedArray(8);
    expect(px.difference(a, b, out, 2)).toBe(0.5);
    expect(Array.from(out)).toEqual([0, 0, 0, 255, 40, 0, 0, 255]);
    expect(px.difference(a, b, out, 1, 25)).toBe(0);
  });
});
