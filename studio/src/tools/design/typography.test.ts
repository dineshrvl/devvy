import { describe, expect, it } from 'vitest';
import { PAIRS } from './typography';
import { buildIco, featureName, fluidClamp, nearestCommon, pairCss, simplifyRatio, spacingScale, typeScale, fontkitRows } from './_typographyRun';

describe('type scale', () => {
  it('multiplies by the ratio per step', () => {
    const s = typeScale(16, 1.25, 3, 1);
    expect(s.map((x) => x.step)).toEqual([3, 2, 1, 0, -1]);
    expect(s.map((x) => x.px)).toEqual([31.25, 25, 20, 16, 12.8]);
    expect(s[3].rem).toBe(1);
    expect(typeScale(20, 1.5, 1, 0, 10)[0].rem).toBe(3);
  });
});

describe('fluid clamp', () => {
  it('hits both ends exactly', () => {
    const f = fluidClamp(16, 32, 320, 1280);
    expect(f.css).toBe('clamp(1rem, 0.6667rem + 1.6667vw, 2rem)');
    expect(f.at(320)).toBeCloseTo(16); expect(f.at(1280)).toBeCloseTo(32); expect(f.at(800)).toBeCloseTo(24);
    expect(f.at(100)).toBe(16); expect(f.at(5000)).toBe(32);
  });
  it('handles a negative offset and equal viewports', () => {
    expect(fluidClamp(18, 40, 360, 1280).css).toBe('clamp(1.125rem, 0.587rem + 2.3913vw, 2.5rem)');
    expect(fluidClamp(10, 100, 500, 1000).css).toBe('clamp(0.625rem, -5rem + 18vw, 6.25rem)');
    expect(() => fluidClamp(16, 32, 800, 800)).toThrow(/different/);
  });
});

describe('spacing', () => {
  it('builds each kind of scale', () => {
    expect(spacingScale('multiples', 4, 5).map((s) => [s.token, s.px, s.rem])).toEqual([['0', 0, 0], ['0-5', 2, 0.125], ['1', 4, 0.25], ['1-5', 6, 0.375], ['2', 8, 0.5]]);
    expect(spacingScale('geometric', 4, 4, 2).map((s) => s.px)).toEqual([4, 8, 16, 32]);
    expect(spacingScale('fibonacci', 4, 6).map((s) => s.px)).toEqual([4, 8, 12, 20, 32, 52]);
  });
});

describe('aspect ratio', () => {
  it('simplifies', () => {
    expect(simplifyRatio(1920, 1080)).toEqual([16, 9]);
    expect(simplifyRatio(1080, 1350)).toEqual([4, 5]);
    expect(simplifyRatio(2.5, 1)).toEqual([5, 2]);
    expect(nearestCommon(1366 / 768)).toBe('16:9');
    expect(nearestCommon(0.5625)).toBe('9:16');
  });
});

describe('fonts', () => {
  it('has pairs that resolve to CSS with fallbacks', () => {
    expect(new Set(PAIRS.map((p) => p.id)).size).toBe(PAIRS.length);
    for (const p of PAIRS) {
      const css = pairCss(p.id, { headSize: 40, bodySize: 16, headWeight: 700, leading: 1.5 });
      expect(css).toMatch(/h1, h2, h3 \{\n {2}font-family: .+(serif|monospace);/);
      expect(css).not.toContain('undefined');
    }
  });
  it('names OpenType features', () => {
    expect(featureName('liga')).toBe('Standard ligatures');
    expect(featureName('ss03')).toBe('Stylistic set 3');
    expect(featureName('zzzz')).toBe('');
  });
});

describe('ico', () => {
  it('writes a valid directory', () => {
    const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([4, 5, 6, 7, 8]);
    const ico = buildIco([{ size: 16, data: a }, { size: 256, data: b }]);
    const v = new DataView(ico.buffer);
    expect(ico.length).toBe(6 + 32 + 8);
    expect([v.getUint16(0, true), v.getUint16(2, true), v.getUint16(4, true)]).toEqual([0, 1, 2]);
    expect([ico[6], ico[7], v.getUint16(10, true), v.getUint16(12, true), v.getUint32(14, true), v.getUint32(18, true)]).toEqual([16, 16, 1, 32, 3, 38]);
    expect([ico[22], v.getUint32(30, true), v.getUint32(34, true)]).toEqual([0, 5, 41]);
    expect(Array.from(ico.slice(38))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(() => buildIco([])).toThrow();
  });
});

describe('font inspector, WOFF2', () => {
  it('decodes a WOFF2 variable font through fontkit', async () => {
    const { readFileSync } = await import('node:fs');
    const mod: any = await import('@pdf-lib/fontkit');
    const fk = mod.default?.create ? mod.default : mod;
    const bytes = readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
    expect(new TextDecoder('latin1').decode(bytes.subarray(0, 4))).toBe('wOF2');
    const font = fk.create(new Uint8Array(bytes));
    const rows = Object.fromEntries(fontkitRows(font, 'wOF2', bytes.length).map((r) => [r.label, r.value]));
    expect(rows.Family).toMatch(/^Inter/); expect(rows.Format).toBe('WOFF2 with TrueType outlines');
    expect(Number(rows.Glyphs)).toBeGreaterThan(100); expect(rows['Units per em']).toBe('2048');
    expect(rows['Variable axes']).toMatch(/^wght 100–900 \(default 400\)/);
    expect(rows.Tables).toContain('glyf'); expect(rows['Weight class']).toBe('400 (Regular)');
    // Outlines come back from the WOFF2 glyph transform.
    expect(font.layout('Hi').glyphs[0].path.toSVG()).toMatch(/^M/);
  });
});
