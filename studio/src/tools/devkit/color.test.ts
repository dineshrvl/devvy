import { describe, expect, it } from 'vitest';
import { runMode } from '~/core/runner';
import { COLOUR_MODES, APCA_LEVELS, apcaLc, apcaVerdict, colorFormats, contrast } from './_color';
const tool = { modes: COLOUR_MODES };

describe('modern colour spaces', () => {
  it('writes Display P3, Rec. 2020, linear sRGB and XYZ', async () => {
    const f = await colorFormats('#ff0000');
    expect(f.p3).toBe('color(display-p3 0.9175 0.2003 0.1386)');
    expect(f.rec2020).toMatch(/^color\(rec2020 0\.79\d+ 0\.23\d+ 0\.07\d+\)$/);
    expect(f.srgbLinear).toBe('color(srgb-linear 1 0 0)');
    expect(f.xyz).toMatch(/^color\(xyz-d65 0\.4124 0\.2126 0\.0193\)$/);
    expect(f).toMatchObject({ gamut: 'sRGB', inSrgb: true, inP3: true, inRec2020: true, gamutWarning: '' });
    expect(f.lab).toMatch(/^lab\(54\.29 80\.8\d? 69\.89\)$/);
  });
  it('reports the gamut a wide colour needs', async () => {
    const p3 = await colorFormats('color(display-p3 1 0 0)');
    expect(p3).toMatchObject({ gamut: 'Display P3', inSrgb: false, inP3: true });
    expect(p3.p3).toBe('color(display-p3 1 0 0)'); expect(p3.gamutWarning).toMatch(/Outside sRGB/); expect(p3.hex).toMatch(/^#[0-9a-f]{6}$/);
    expect((await colorFormats('color(rec2020 0 1 0)')).gamut).toBe('Rec. 2020');
    expect((await colorFormats('oklch(70% 0.5 150)')).gamut).toBe('outside Rec. 2020');
    expect((await colorFormats('oklch(70% 0.4 150 / 0.5)')).p3).toMatch(/ \/ 0\.5\)$/);
  });
});

describe('APCA', () => {
  it('matches the published reference values for 0.0.98G-4g', () => {
    expect(apcaLc([136, 136, 136], [255, 255, 255])).toBeCloseTo(63.056469930209424, 6);
    expect(apcaLc([255, 255, 255], [136, 136, 136])).toBeCloseTo(-68.54146436644962, 6);
    expect(apcaLc([0, 0, 0], [170, 170, 170])).toBeCloseTo(58.146262578561334, 6);
    expect(apcaLc([255, 255, 255], [0, 0, 0])).toBeCloseTo(-107.88473318309848, 6);
    expect(apcaLc([0, 0, 0], [255, 255, 255])).toBeCloseTo(106.04067321268862, 6);
    expect(apcaLc([18, 52, 176], [233, 228, 208])).toBeCloseTo(75.57062523625254, 6);
    expect(apcaLc([120, 120, 120], [120, 120, 120])).toBe(0);
  });
  it('is polarity aware and comes with the contrast result', async () => {
    const c = await contrast('#888888', '#ffffff');
    expect(c.apca).toBeCloseTo(63.06, 2); expect(c.ratio).toBeCloseTo(3.54, 1);
    expect((await contrast('#ffffff', '#888888')).apca).toBeLessThan(0);
    expect(apcaVerdict(92)).toMatch(/any text/); expect(apcaVerdict(-63)).toMatch(/16px bold/); expect(apcaVerdict(5)).toMatch(/invisible/);
    expect(APCA_LEVELS.map((l) => l.min)).toEqual([90, 75, 60, 45, 30, 15]);
  });
});

describe('modes', () => {
  const run = (id: string, opt: Record<string, unknown>) => runMode(tool.modes!.find((m) => m.id === id)!, { input: {}, opt, files: {} }, [], {} as any, new AbortController().signal);
  it('exports shades in every format', async () => {
    const r = await run('color-tools', { color: '#3b82f6', name: 'brand' });
    expect(r.error).toBeUndefined();
    const parts = (r.output as any).parts as { title: string; output: any }[];
    expect(parts.map((p) => p.title)).toEqual(expect.arrayContaining(['Formats', 'CSS variables', 'Tailwind config', 'Tailwind 4 @theme', 'SCSS', 'JSON', 'Figma tokens']));
    const rows = parts[0].output.rows as { label: string; value: string }[];
    expect(rows.find((x) => x.label === 'Display P3')!.value).toMatch(/^color\(display-p3 /);
    expect(rows.find((x) => x.label === 'Gamut')!.value).toBe('Inside sRGB');
    expect(parts.find((p) => p.title === 'Tailwind config')!.output.value).toContain("500: '#");
    expect(JSON.parse(parts.find((p) => p.title === 'Figma tokens')!.output.value).color.brand['500']).toMatchObject({ $type: 'color' });
  });
  it('shows APCA next to WCAG and reads any CSS colour', async () => {
    const r = await run('contrast-checker', { fg: '#000000', bg: '#ffffff', fgText: 'oklch(62% 0 0)' });
    const parts = (r.output as any).parts as { title: string; output: any }[];
    const rows = parts[0].output.rows as { label: string; value: string }[];
    expect(rows.find((x) => x.label === 'APCA lightness contrast')!.value).toMatch(/^Lc \d+\.\d$/);
    expect(rows.find((x) => x.label === 'Text')!.value).not.toBe('#000000');
    expect(parts.map((p) => p.title)).toContain('APCA');
  });
});
