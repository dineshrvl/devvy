import { describe, expect, it } from 'vitest';
import { runMode } from '~/core/runner';
import colour from './colour';
import picker from './colour-picker';
import { toCssVariables, toDesignTokens, toJson, toScss, toTailwindConfig, toTailwindTheme, type Palette } from './_export';
import { describeColour, eyeDropperProblem, maxChroma, oklchCss, pushRecent, sliderTrack } from './_picker';

const P: Palette = { brand: { DEFAULT: '#3b82f6', 50: '#eff6ff', 500: '#3b82f6' }, accent: '#f59e0b' };

describe('palette exports', () => {
  it('writes CSS variables and SCSS', () => {
    expect(toCssVariables(P)).toBe(':root {\n  --brand-50: #eff6ff;\n  --brand-500: #3b82f6;\n  --brand: #3b82f6;\n  --accent: #f59e0b;\n}');
    const scss = toScss(P);
    expect(scss).toContain('$brand-500: #3b82f6;'); expect(scss).toContain('$accent: #f59e0b;'); expect(scss).toMatch(/\$brand: \(\n  50: #eff6ff,\n  500: #3b82f6,\n\);/);
    expect(toScss({ a: '#000000' })).toBe('$a: #000000;');
  });
  it('writes Tailwind 3 config and Tailwind 4 theme', () => {
    const cfg = toTailwindConfig(P);
    expect(cfg).toContain('module.exports'); expect(cfg).toContain("500: '#3b82f6'"); expect(cfg).toContain("DEFAULT: '#3b82f6'"); expect(cfg).toContain("accent: '#f59e0b'");
    expect(toTailwindTheme(P)).toContain('@theme {\n  --color-brand-50: #eff6ff;');
  });
  it('writes JSON and design tokens', () => {
    expect(JSON.parse(toJson(P))).toEqual(P);
    expect(JSON.parse(toDesignTokens(P))).toEqual({ color: {
      brand: { 50: { $type: 'color', $value: '#eff6ff' }, 500: { $type: 'color', $value: '#3b82f6' }, base: { $type: 'color', $value: '#3b82f6' } },
      accent: { $type: 'color', $value: '#f59e0b' } } });
  });
  it('is offered by the palette generator', async () => {
    const mode = colour.modes!.find((m) => m.id === 'palette-generator')!;
    const r = await runMode(mode, { input: {}, opt: { scale: true }, files: {} }, [], {} as any, new AbortController().signal);
    const titles = (r.output as any).parts.map((p: any) => p.title);
    expect(titles).toEqual(['Preview', 'CSS variables', 'Tailwind config', 'Tailwind 4 @theme', 'SCSS', 'JSON', 'Figma tokens', 'Values']);
    expect((r.output as any).parts[7].output.rows[0][4]).toMatch(/^oklch\(/);
  });
});

describe('colour picker', () => {
  it('describes a colour in every space with contrast both ways', async () => {
    const d = await describeColour('#3b82f6');
    expect(d.hex).toBe('#3b82f6'); expect(d.ok.l).toBeCloseTo(0.623, 2); expect(d.ok.h).toBeCloseTo(259.8, 0);
    expect(d.p3).toMatch(/^color\(display-p3 /); expect(d.gamut).toBe('sRGB');
    expect(d.onWhite.ratio).toBeCloseTo(3.68, 1); expect(d.onWhite.apca).toBeGreaterThan(0); expect(d.onBlack.apca).toBeLessThan(0);
    expect((await describeColour('3b82f6')).ok.l).toBeCloseTo(d.ok.l, 5);
    const wide = await describeColour('oklch(70% 0.3 150)');
    expect(wide.inSrgb).toBe(false); expect(wide.ok.c).toBeCloseTo(0.3); expect(wide.gamutWarning).not.toBe('');
    await expect(describeColour('nope')).rejects.toThrow();
  });
  it('finds the gamut edge and draws slider tracks', async () => {
    const srgb = await maxChroma(0.7, 150, 'rgb'), p3 = await maxChroma(0.7, 150, 'p3');
    expect(srgb).toBeGreaterThan(0.1); expect(p3).toBeGreaterThan(srgb); expect(p3).toBeLessThan(0.4);
    expect(await maxChroma(1, 0)).toBeLessThan(0.01);
    const track = await sliderTrack({ l: 0.6, c: 0.1, h: 30 }, 'l', 1, 4);
    expect(track).toMatch(/^linear-gradient\(to right, #000000, (#[0-9a-f]{6}, ){3}#ffffff\)$/);
    expect(oklchCss({ l: 0.6238, c: 0.19, h: 260 })).toBe('oklch(62.38% 0.19 260)');
  });
  it('keeps recent colours unique and capped', () => {
    expect(pushRecent(['#111111', '#222222'], '#222222')).toEqual(['#222222', '#111111']);
    expect(pushRecent(['#111111'], '#ABCDEF')).toEqual(['#abcdef', '#111111']);
    expect(pushRecent(Array.from({ length: 30 }, (_, i) => `#0000${String(i).padStart(2, '0')}`), '#ffffff')).toHaveLength(24);
  });
  it('explains a missing eyedropper and registers its aliases', () => {
    expect(eyeDropperProblem({})).toMatch(/Chrome, Edge and Opera/); expect(eyeDropperProblem({ EyeDropper: class {} })).toBe('');
    expect(picker.aliases!.map((a) => a.id)).toEqual(['color-picker', 'eyedropper', 'oklch-picker']);
    // The picker is the first mode, a view of its own; Shades and tokens and the contrast checker follow it.
    expect(picker.modes![0].id).toBe('pick-colour');
    expect(typeof picker.modes![0].view).toBe('function');
    expect(picker.aliases!.every((a) => a.mode === 'pick-colour')).toBe(true);
  });
});
