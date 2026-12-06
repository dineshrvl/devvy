import { describe, expect, it } from 'vitest';
import { buildPalette, buildScale, cssVariables, harmonyOffsets, medianCut, parseColours, simulate } from './colour';
import { luminance, parseHex, rgbToHsl } from './_lib';

const hue = (h: string) => rgbToHsl(parseHex(h)).h;
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

describe('palette', () => {
  it('knows the harmony rules', () => {
    expect(harmonyOffsets('complementary')).toEqual([0, 180]);
    expect(harmonyOffsets('triadic')).toEqual([0, 120, 240]);
    expect(harmonyOffsets('split')).toEqual([0, 150, 210]);
    expect(harmonyOffsets('square')).toEqual([0, 90, 180, 270]);
    expect(harmonyOffsets('analogous', 5)).toEqual([-60, -30, 0, 30, 60]);
    expect(harmonyOffsets('mono', 4)).toHaveLength(4);
  });
  it('rotates hue on the HSL wheel and keeps the base colour', async () => {
    const p = await buildPalette('#3b82f6', 'triadic', 'hsl', 3);
    expect(p.map((c) => c.hex)[0]).toBe('#3b82f6');
    expect(hueGap(hue(p[1].hex), hue(p[0].hex) + 120)).toBeLessThan(2);
    expect(hueGap(hue(p[2].hex), hue(p[0].hex) + 240)).toBeLessThan(2);
    const comp = await buildPalette('#ff0000', 'complementary', 'hsl', 2);
    expect(comp[1].hex).toBe('#00ffff');
  });
  it('builds OKLCH and monochrome palettes of valid colours', async () => {
    const p = await buildPalette('#3b82f6', 'tetradic', 'oklch', 4);
    expect(p).toHaveLength(4);
    expect(p.every((c) => /^#[0-9a-f]{6}$/.test(c.hex))).toBe(true);
    const mono = await buildPalette('#3b82f6', 'mono', 'hsl', 5);
    const lum = mono.map((c) => luminance(parseHex(c.hex)));
    expect([...lum].sort((a, b) => a - b)).toEqual(lum);
  });
  it('builds a tint scale from light to dark', async () => {
    const s = await buildScale('#3b82f6');
    expect(s.map((x) => x.step)).toEqual([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);
    const lum = s.map((x) => luminance(parseHex(x.hex)));
    expect([...lum].sort((a, b) => b - a)).toEqual(lum);
  });
  it('writes CSS variables', () => {
    expect(cssVariables([{ name: 'brand-1', hex: '#111111' }])).toBe(':root {\n  --brand-1: #111111;\n}');
  });
});

describe('colour blindness', () => {
  it('finds colours in free text', async () => {
    const c = await parseColours('primary: #F00, rgb(0, 128, 0); teal and #f00 again, hsl(240 100% 50%) nonsense');
    expect(c.map((x) => x.hex)).toEqual(['#ff0000', '#008000', '#008080', '#0000ff']);
  });
  it('leaves greys alone and merges red and green for red-green deficiencies', async () => {
    const s = await simulate(['#808080', '#ff0000', '#00ff00'], 1);
    for (const k of ['prot', 'deuter', 'trit', 'mono']) expect(hueGap(0, 0) + Math.abs(parseHex(s[k][0]).r - 128)).toBeLessThan(3);
    const [r, g] = [parseHex(s.deuter[1]), parseHex(s.deuter[2])];
    // Under deuteranopia both lose most of their red/green difference.
    expect(Math.abs(r.r - r.g)).toBeLessThan(120);
    expect(Math.abs(g.r - g.g)).toBeLessThan(120);
    const grey = parseHex(s.mono[1]);
    expect(grey.r).toBe(grey.g); expect(grey.g).toBe(grey.b);
  });
  it('does nothing at zero severity', async () => {
    expect((await simulate(['#e11d48'], 0)).prot[0]).toBe('#e11d48');
  });
});

describe('median cut', () => {
  const px = (list: [number, number, number, number][]) => { const out: number[] = []; for (const [r, g, b, n] of list) for (let i = 0; i < n; i++) out.push(r, g, b, 255); return out; };
  it('separates distinct colours and reports their share', () => {
    const s = medianCut(px([[255, 0, 0, 600], [0, 0, 255, 300], [0, 255, 0, 100]]), 3);
    expect(s.map((c) => c.hex)).toEqual(['#ff0000', '#0000ff', '#00ff00']);
    expect(s.map((c) => c.share)).toEqual([0.6, 0.3, 0.1]);
  });
  it('averages when asked for fewer colours than exist', () => {
    const s = medianCut(px([[250, 10, 10, 50], [240, 20, 20, 50], [10, 10, 250, 100]]), 2);
    expect(s).toHaveLength(2);
    expect(s.find((c) => c.b > 200)!.hex).toBe('#0a0afa');
    const red = s.find((c) => c.r > 200)!;
    expect(red.r).toBe(245); expect(red.g).toBe(15);
  });
  it('ignores transparent pixels and handles empty input', () => {
    expect(medianCut([255, 0, 0, 0, 0, 255, 0, 255], 4).map((c) => c.hex)).toEqual(['#00ff00']);
    expect(medianCut([], 4)).toEqual([]);
    expect(medianCut(px([[5, 5, 5, 10]]), 8)).toHaveLength(1);
  });
});
