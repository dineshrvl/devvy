import { describe, expect, it } from 'vitest';
import { TRACE_PRESETS, optimiseSvg, settingsFrom, subpathCount, toBlackWhite, tolerance, trace, tracePdf, workingSide, type Pixels } from './_trace';
import { parseSvg } from './svg';
import svgTool from './svg';

/** 48 x 32 white picture with a black square, a red disc with a hole, and two single-pixel specks. */
function fixture(): Pixels {
  const w = 48, h = 32, data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => { const i = (y * w + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    set(x, y, 255, 255, 255);
    if (x >= 4 && x < 18 && y >= 8 && y < 22) set(x, y, 0, 0, 0);
    const dx = x - 33, dy = y - 15, r2 = dx * dx + dy * dy;
    if (r2 <= 100 && r2 > 9) set(x, y, 220, 30, 30);
  }
  set(1, 1, 0, 0, 0); set(45, 29, 0, 0, 0);
  return { width: w, height: h, data };
}

describe('image to SVG', () => {
  it('maps presets and options to settings', () => {
    expect(settingsFrom({ preset: 'logo' })).toMatchObject({ mode: 'color', colors: 4, removeBg: true });
    expect(settingsFrom({ preset: 'cut' })).toMatchObject({ mode: 'bw', despeckle: 24, closeGaps: false });
    expect(settingsFrom({ preset: 'logo', colors: '6' }).colors).toBe(6);
    expect(settingsFrom({ preset: 'logo', detail: 99 }).detail).toBe(60); // only Custom reads the fine settings
    expect(settingsFrom({ preset: 'custom', mode: 'bw', detail: 500, smooth: -3 })).toMatchObject({ mode: 'bw', detail: 100, smooth: 0 });
    expect(settingsFrom({ preset: 'nope' }).mode).toBe(TRACE_PRESETS[0].settings.mode);
    expect(tolerance(50)).toBe(1); expect(tolerance(100)).toBeLessThan(0.25); expect(tolerance(1)).toBeGreaterThan(4.5);
    expect(workingSide(50)).toBe(1200);
  });

  it('thresholds to black and white, treating transparency as paper', () => {
    const img: Pixels = { width: 3, height: 1, data: new Uint8ClampedArray([10, 10, 10, 255, 250, 250, 250, 255, 0, 0, 0, 0]) };
    expect([...toBlackWhite(img, 128, false).data]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
    expect([...toBlackWhite(img, 128, true).data.slice(0, 8)]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });

  it('traces colour shapes into valid SVG without the background', async () => {
    const r = await trace(fixture(), { ...settingsFrom({ preset: 'logo' }), colors: 3, despeckle: 4 }, 480, 320);
    const root = parseSvg(r.svg);
    expect(root.getAttribute('viewBox')).toBe('0 0 48 32');
    expect(root.getAttribute('width')).toBe('480');
    // Smoothing blends edge pixels a little, so colours are close to, not exactly, the originals.
    const near = (hex: string, rgb: number[]) => { const n = parseInt(hex.slice(1), 16); return Math.abs((n >> 16) - rgb[0]) + Math.abs(((n >> 8) & 255) - rgb[1]) + Math.abs((n & 255) - rgb[2]) < 40; };
    expect(near(r.background!, [255, 255, 255])).toBe(true);
    expect(r.layers).toHaveLength(2);
    expect(r.layers.some((l) => near(l.color, [0, 0, 0]))).toBe(true);
    expect(r.layers.some((l) => near(l.color, [220, 30, 30]))).toBe(true);
    // Square and ring kept (the ring is one shape with a hole); the specks are below the despeckle size.
    expect(r.shapes).toBeGreaterThanOrEqual(2);
    expect(r.shapes).toBeLessThanOrEqual(4);
    expect(root.querySelectorAll('path').length).toBe(2);
    expect(subpathCount(r.svg)).toBeGreaterThanOrEqual(3); // the ring's hole is its own sub-path
  });

  it('keeps the background when asked and specks when despeckle is off', async () => {
    const r = await trace(fixture(), { ...settingsFrom({ preset: 'custom', colors: '3' }), despeckle: 0, removeBg: false });
    expect(r.layers.some((l) => l.color === '#ffffff')).toBe(true);
    expect(r.shapes).toBeGreaterThanOrEqual(5);
  });

  it('traces black and white with one ink colour for cutting', async () => {
    const r = await trace(fixture(), settingsFrom({ preset: 'cut', ink: '#112233' }));
    expect(r.layers).toHaveLength(1);
    expect(r.layers[0].color).toBe('#112233');
    expect(r.svg).not.toContain('stroke=');
    expect(r.shapes).toBe(2); // the square and the ring; the specks are dropped
  });

  it('optimises the SVG and keeps it scalable', async () => {
    const r = await trace(fixture(), settingsFrom({ preset: 'logo' }));
    const out = await optimiseSvg(r.svg);
    expect(out.length).toBeLessThanOrEqual(r.svg.length);
    expect(parseSvg(out).getAttribute('viewBox')).toBe('0 0 48 32');
  });

  it('writes a vector PDF', async () => {
    const r = await trace(fixture(), settingsFrom({ preset: 'logo' }));
    const pdf = await tracePdf(r, 480, 320);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });

  it('is a bulk-ready mode of SVG Tools with its aliases', () => {
    const m = svgTool.modes!.find((x) => x.id === 'image-to-svg')!;
    expect(m.inputs?.[0]).toMatchObject({ kind: 'file' });
    const ids = (svgTool.aliases ?? []).map((a) => a.id);
    for (const id of ['png-to-svg', 'jpg-to-svg', 'vectorize-image', 'logo-to-svg', 'cricut-svg']) expect(ids).toContain(id);
  });
});
