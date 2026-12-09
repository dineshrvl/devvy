import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import { Idle, type Mode, type Output, type Tool } from '~/core/types';
import random from './random';
import codes, { FORMATS } from './codes';
import { checkEan, checkUpc, vcard, wifiPayload } from './_codesRun';
import calculator from './calculator';
import clocks from './clocks';
import sound from './sound';

const mode = (tool: Tool, id: string) => tool.modes!.find((m) => m.id === id)!;
const run = (tool: Tool, id: string, opt: Record<string, unknown> = {}, input: Record<string, string> = {}) => {
  const m: Mode = mode(tool, id);
  return m.run({ input, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal: new AbortController().signal });
};
const kvRows = (o: Output) => { const k = o.kind === 'multi' ? o.parts.find((p) => p.output.kind === 'kv')!.output : o; if (k.kind !== 'kv') throw new Error('not kv'); return k.rows; };

describe('random screen', () => {
  it('draws one number in range by default', async () => {
    for (let i = 0; i < 50; i++) { const n = Number(kvRows(await run(random, 'random-number'))[0].value); expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(100); }
  });
  it('draws many numbers, sorted and unique', async () => {
    const o = await run(random, 'random-number', { min: 1, max: 20, count: 20, unique: true, sort: true });
    expect(o.kind === 'multi' && o.parts[0].output.kind === 'code' && o.parts[0].output.value).toBe(Array.from({ length: 20 }, (_, i) => i + 1).join('\n'));
    const d = await run(random, 'random-number', { min: 0, max: 1, count: 5, type: 'dec', places: 3 });
    if (d.kind === 'multi' && d.parts[0].output.kind === 'code') for (const v of d.parts[0].output.value.split('\n')) { expect(Number(v)).toBeGreaterThanOrEqual(0); expect(Number(v)).toBeLessThanOrEqual(1); expect(v.split('.')[1]?.length ?? 0).toBeLessThanOrEqual(3); }
    await expect((async () => run(random, 'random-number', { min: 1, max: 3, count: 5, unique: true }))()).rejects.toThrow(/only 3/);
    await expect((async () => run(random, 'random-number', { count: 0 }))()).rejects.toThrow(/at least one/);
  });
  it('picks, shuffles and makes teams', async () => {
    const src = 'a\nb\nc\nd\ne\nf';
    await expect((async () => run(random, 'random-picker'))()).rejects.toThrow(Idle);
    expect('abcdef').toContain(kvRows(await run(random, 'random-picker', {}, { src }))[0].value);
    const three = kvRows(await run(random, 'random-picker', { count: 3 }, { src })).slice(1).map((r) => r.value);
    expect(new Set(three).size).toBe(3);
    await expect((async () => run(random, 'random-picker', { count: 7 }, { src }))()).rejects.toThrow(/not possible/);
    const sh = await run(random, 'random-picker', { what: 'shuffle' }, { src });
    expect(sh.kind === 'code' && sh.value.split('\n').map((l) => l.replace(/^\d+\. /, '')).sort().join('')).toBe('abcdef');
    const teams = kvRows(await run(random, 'random-picker', { what: 'teams', teams: 4 }, { src }));
    expect(teams.map((t) => t.value.split('\n').length)).toEqual([2, 2, 1, 1]);
    expect(kvRows(await run(random, 'random-picker', { what: 'teams', teams: 2, dedupe: true }, { src: 'a\na\nb' })).flatMap((t) => t.value.split('\n')).sort()).toEqual(['a', 'b']);
  });
  it('makes names', async () => {
    const o = await run(random, 'random-name', { count: 5 });
    expect(o.kind === 'code' && o.value.split('\n').every((n) => /\S+ \S+/.test(n))).toBe(true);
    const t = await run(random, 'random-name', { count: 3, type: 'all', locale: 'en_IN', sex: 'female' });
    expect(t.kind === 'table' && t.rows.length === 3 && t.rows.every((r) => /^[^@\s]+@example\.com$/.test(String(r[2])))).toBe(true);
    expect(kvRows(await run(random, 'random-name', { count: 1, type: 'user' }))[0].value).toMatch(/^\S+$/);
  });
  it('makes colours in the requested family', async () => {
    const o = await run(random, 'random-color', { count: 8, kind: 'grey' });
    const table = o.kind === 'multi' ? o.parts.find((p) => p.output.kind === 'table')!.output : null;
    expect(table && table.kind === 'table' && table.rows.length).toBe(8);
    if (table && table.kind === 'table') for (const r of table.rows) { expect(String(r[0])).toMatch(/^#([0-9a-f]{2})\1\1$/); expect(String(r[2])).toMatch(/^hsl\(0, 0%, \d+%\)$/); }
    expect(kvRows(await run(random, 'random-color', { count: 1 }))[0].value).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('rolls dice', async () => {
    for (let i = 0; i < 30; i++) { const t = Number(kvRows(await run(random, 'dice-roller'))[0].value); expect(t).toBeGreaterThanOrEqual(5); expect(t).toBeLessThanOrEqual(15); }
    const many = await run(random, 'dice-roller', { dice: 'd20', times: 10 });
    expect(many.kind === 'multi' && many.parts[1].output.kind === 'table' && many.parts[1].output.rows.length).toBe(10);
    await expect((async () => run(random, 'dice-roller', { dice: 'two dice' }))()).rejects.toThrow(/not dice notation/);
  });
});

describe('codes screen', () => {
  it('waits for input and reports bad input before drawing anything', async () => {
    await expect((async () => run(codes, 'qr-generator', { content: '  ' }))()).rejects.toThrow(Idle);
    await expect((async () => run(codes, 'wifi-qr', { ssid: '' }))()).rejects.toThrow(Idle);
    await expect((async () => run(codes, 'wifi-qr', { password: 'short' }))()).rejects.toThrow(/8 to 63/);
    await expect((async () => run(codes, 'vcard-qr', { first: '', last: '', org: '' }))()).rejects.toThrow(Idle);
    await expect((async () => run(codes, 'ean-barcode', { value: '5901234123458' }))()).rejects.toThrow(/check digit is wrong/);
    await expect((async () => run(codes, 'ean-barcode', { value: '' }))()).rejects.toThrow(Idle);
    await expect((async () => run(codes, 'upc-barcode', { value: '1234' }))()).rejects.toThrow(/11 or 12 digits/);
    await expect((async () => run(codes, 'barcode-generator', { value: 'abc', format: 'CODE39' }))()).rejects.toThrow(/capital letters/);
    await expect((async () => run(codes, 'barcode-generator', { value: '123', format: 'ITF' }))()).rejects.toThrow(/even number/);
    await expect((async () => run(codes, 'barcode-generator', { value: '12345678', format: 'EAN13' }))()).rejects.toThrow(/12 or 13 digits/);
    await expect((async () => run(codes, 'barcode-generator', { value: '2', format: 'pharmacode' }))()).rejects.toThrow(/3 to 131070/);
    expect(mode(codes, 'qr-scanner')).toBeUndefined(); // now its own screen with a camera: see qr-scanner.test.tsx
  });
  it('produces text the QR library can encode, as SVG, at every error correction level', async () => {
    const QR = (await import('qrcode')).default;
    for (const text of ['https://example.com', wifiPayload('Guest Network', 'welcome-2026', 'WPA'), vcard({ first: 'Alex', last: 'Morgan', email: 'alex@example.com' })]) {
      for (const level of ['L', 'M', 'Q', 'H'] as const) {
        const svg = await QR.toString(text, { type: 'svg', errorCorrectionLevel: level, margin: 4, width: 256, color: { dark: '#112233', light: '#ffffff00' } });
        expect(svg).toMatch(/^<svg[^>]+viewBox/);
        expect(svg).toContain('#112233');
        expect(QR.create(text, { errorCorrectionLevel: level }).modules.size).toBeGreaterThanOrEqual(21);
      }
    }
    await expect(QR.toString('x'.repeat(4000), { type: 'svg', errorCorrectionLevel: 'H' })).rejects.toThrow(/too big|too long|data/i);
  });
  it('draws every listed barcode format as SVG', async () => {
    const JsBarcode = (await import('jsbarcode')).default;
    const samples: Record<string, string> = { CODE128: 'DEVVY-2026-0042', CODE39: 'ABC-123', CODE93: 'ABC-123', ITF: '123456', ITF14: '1234567890123', MSI: '123456', MSI10: '123456', MSI11: '123456', MSI1010: '123456', MSI1110: '123456', UPCE: '01234565', codabar: 'A12345B', pharmacode: '1234',
      EAN13: checkEan('590123412345').code, EAN8: checkEan('9638507').code, UPC: checkUpc('03600029145').code };
    expect(Object.keys(samples).sort()).toEqual(Object.keys(FORMATS).sort());
    for (const [format, value] of Object.entries(samples)) {
      if (FORMATS[format].test) expect(FORMATS[format].test!(value), format).toBe(true);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      JsBarcode(svg, value, { format, width: 2, height: 80, displayValue: false, lineColor: '#000000', background: '#ffffff' });
      expect(svg.querySelectorAll('rect').length, format).toBeGreaterThan(1);
      expect(new XMLSerializer().serializeToString(svg)).toContain('http://www.w3.org/2000/svg');
    }
    const bad = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expect(() => JsBarcode(bad, 'abc', { format: 'EAN13' })).toThrow();
  });
});

describe('custom screens', () => {
  it('declare a view and their search entries', async () => {
    expect(calculator.aliases!.map((a) => a.id)).toEqual(['scientific-calculator', 'scientific-calculator-pro']);
    expect(clocks.aliases!.map((a) => a.id)).toEqual(['stopwatch', 'timer', 'countdown-timer', 'pomodoro-timer', 'world-clock', 'metronome']);
    expect(sound.aliases!.map((a) => a.id)).toEqual(['tone-generator', 'noise-generator']);
    for (const t of [calculator, clocks, sound]) expect(typeof (await t.view!()).default).toBe('function');
  }, 30000); // importing three whole screens takes seconds when the other test files are running too
});
