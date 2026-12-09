import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import type { Mode } from '~/core/types';
import codes from './codes';
import { drawSymbol } from './_codesRun';
import { SYMBOLOGIES, bwipOptions, parseGs1 } from './_bwip';
import { loadZxing, scanFrame, setZxingOverrides } from './_qrscan';

const mode = (id: string) => codes.modes!.find((m) => m.id === id)!;
const run = (id: string, opt: Record<string, unknown> = {}) => { const m: Mode = mode(id); return m.run({ input: {}, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<any>; };

type Img = { data: Uint8ClampedArray; width: number; height: number };
/** Rasterise what bwip-js encoded (its raw module matrix or bar widths) so the reader can be tested without a canvas. */
async function raster(options: Record<string, unknown>, s = 4, quiet = 12): Promise<Img> {
  const bwip: any = await import('bwip-js/browser');
  const lib = bwip.default ?? bwip;
  const { bcid, text, ...rest } = options;
  const keep = Object.fromEntries(Object.entries(rest).filter(([k]) => !['scale', 'paddingwidth', 'paddingheight', 'barcolor', 'backgroundcolor', 'rotate', 'includetext', 'textxalign', 'height'].includes(k)));
  const r = lib.raw({ bcid, text, ...keep })[0];
  let cols: number, rows: number, at: (x: number, y: number) => boolean;
  if (r.pixs) { cols = r.pixx; rows = r.pixy; at = (x, y) => !!r.pixs[y * cols + x]; }
  else {
    const bars: boolean[] = [];
    r.sbs.forEach((w: number, i: number) => { for (let k = 0; k < w; k++) bars.push(i % 2 === 0); });
    cols = bars.length; rows = 30; at = (x) => bars[x];
  }
  const W = (cols + quiet * 2) * s, H = (rows + quiet * 2) * s, data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!at(x, y)) continue;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) { const i = (((y + quiet) * s + dy) * W + (x + quiet) * s + dx) * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
  }
  return { data, width: W, height: H };
}
function sideBySide(a: Img, b: Img): Img {
  const width = a.width + b.width, height = Math.max(a.height, b.height), data = new Uint8ClampedArray(width * height * 4).fill(255);
  const put = (img: Img, ox: number) => { for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), (y * width + ox) * 4); };
  put(a, 0); put(b, a.width);
  return { data, width, height };
}

beforeAll(() => {
  const wasm = readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm');
  setZxingOverrides({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
});

describe('2D, GS1 and postal generator', () => {
  it('draws every symbology from its sample value', async () => {
    for (const s of SYMBOLOGIES) {
      const r = await drawSymbol(s.id, s.sample, { maxiMode: '4' }).catch((e) => { throw new Error(`${s.id}: ${e.message}`); });
      expect(r.svg.startsWith('<svg'), s.id).toBe(true);
      expect(r.width, s.id).toBeGreaterThan(10);
      expect(r.svg, s.id).toContain('<path');
    }
    expect(SYMBOLOGIES.length).toBeGreaterThanOrEqual(34);
  });
  it('sets only the options a symbology takes', () => {
    expect(bwipOptions('datamatrix', 'x', { dmShape: 'dmre' })).toMatchObject({ bcid: 'datamatrix', format: 'rectangle', dmre: true });
    expect(bwipOptions('pdf417', 'x', { columns: 5, pdfEc: '4', compact: true })).toMatchObject({ bcid: 'pdf417compact', columns: 5, eclevel: 4, rowmult: 3 });
    expect(bwipOptions('pdf417', 'x', { columns: 0, pdfEc: 'auto' })).not.toHaveProperty('eclevel');
    expect(bwipOptions('azteccode', '25', { aztec: 'rune' })).toMatchObject({ bcid: 'aztecrune' });
    expect(bwipOptions('maxicode', 'UPSN', { maxiMode: '2', maxiPost: '15238-2802', maxiCountry: '840', maxiService: '1' })).toMatchObject({ mode: 2, parse: true, text: '152382802^029840^029001^029UPSN' });
    expect(bwipOptions('gs1-128', '(01)1', { text: true, height: 100, scale: 2 })).toMatchObject({ includetext: true });
    expect(bwipOptions('datamatrix', 'x', { clear: true })).not.toHaveProperty('backgroundcolor');
    expect(bwipOptions('databarexpandedstacked', 'x', { segments: 5 }).segments).toBe(6);
  });
  it('runs the modes: files, details and plain errors', async () => {
    const dm = await run('barcode-2d');
    expect(dm.parts.map((p: any) => p.title)).toEqual(expect.arrayContaining(['SVG', 'PDF', 'Details']));
    expect(dm.parts.find((p: any) => p.title === 'Details').output.rows[0]).toEqual({ label: 'Symbology', value: 'Data Matrix' });
    const pdf = dm.parts.find((p: any) => p.title === 'PDF').output.files[0].blob as Blob;
    expect(new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    const maxi = await run('barcode-2d', { type: 'maxicode', maxiMode: '2', value: 'UPSN' });
    expect(maxi.parts.find((p: any) => p.title === 'Details').output.rows[0].value).toBe('MaxiCode');
    await expect(run('barcode-2d', { type: 'maxicode', maxiMode: '2', maxiPost: '' })).rejects.toThrow(/cannot be drawn as MaxiCode: .*postcode/i);
    await expect(run('barcode-2d', { type: 'microqrcode', value: 'x'.repeat(60) })).rejects.toThrow(/cannot be drawn as Micro QR code/);
    const gs1 = await run('gs1-barcode');
    const rows = gs1.parts.find((p: any) => p.title === 'Details').output.rows;
    expect(rows).toEqual(expect.arrayContaining([
      { label: '(01) GTIN (product number)', value: '09521234543213', hint: undefined },
      { label: '(17) Expiry date', value: '2027-12-31', hint: 'Encoded as 271231' },
      { label: '(10) Batch or lot', value: 'ABC123', hint: undefined }]));
    await expect(run('gs1-barcode', { value: '(01)09521234543210' })).rejects.toThrow(/cannot be drawn as GS1-128: AI 01: Bad checksum/);
    await expect(run('gs1-barcode', { value: '0109521234543213' })).rejects.toThrow(/starts with an application identifier in brackets/);
    for (const type of ['databaromni', 'databarexpandedstacked', 'gs1datamatrix', 'gs1qrcode']) {
      const v = SYMBOLOGIES.find((s) => s.id === type)!.sample;
      expect((await run('gs1-barcode', { type, value: v })).parts.length).toBeGreaterThanOrEqual(3);
    }
    const post = await run('postal-barcode');
    expect(post.parts.find((p: any) => p.title === 'Details').output.rows[0].value).toBe('USPS Intelligent Mail (IMb)');
    await expect(run('postal-barcode', { type: 'postnet', value: '12' })).rejects.toThrow(/cannot be drawn as USPS POSTNET/);
  });
  it('reads GS1 element strings', () => {
    const e = parseGs1('(01)09521234543213(3103)000123(15)270600(3922)1250');
    expect(e.map((x) => [x.ai, x.shown])).toEqual([['01', '09521234543213'], ['3103', '0.123'], ['15', '2027-06-end of month'], ['3922', '12.50']]);
    expect(e[1].title).toBe('Net weight, kg');
    expect(() => parseGs1('(01)')).toThrow(/no value/);
    expect(() => parseGs1('(01)123 trailing (x)')).toThrow(/pairs/);
  });
});

describe('ZXing reader', () => {
  const read = async (img: Img) => scanFrame((await loadZxing())!, img);
  it('loads from the given WebAssembly binary', async () => { expect(await loadZxing()).toBeTypeOf('function'); });
  it('reads what the generator draws, with the type named', async () => {
    const cases: [string, string, Record<string, any>, string, string][] = [
      ['datamatrix', 'DEVVY-2026-0042', {}, 'Data Matrix', 'DEVVY-2026-0042'],
      ['datamatrix', 'rect', { dmShape: 'rectangle' }, 'Data Matrix', 'rect'],
      ['pdf417', 'Boarding pass 0042', { columns: 4, pdfEc: '3' }, 'PDF417', 'Boarding pass 0042'],
      ['azteccode', 'Ticket 0042', {}, 'Aztec', 'Ticket 0042'],
      ['qrcode', 'https://example.com', { qrEc: 'H' }, 'QR code', 'https://example.com'],
      ['microqrcode', '0042', {}, 'Micro QR code', '0042'],
      ['rectangularmicroqrcode', 'DEVVY-0042', {}, 'rMQR code', 'DEVVY-0042'],
      ['gs1datamatrix', '(01)09521234543213(10)ABC123', {}, 'Data Matrix', '(01)09521234543213(10)ABC123'],
      ['gs1-128', '(01)09521234543213(10)ABC123', {}, 'Code 128', '(01)09521234543213(10)ABC123'],
      ['databaromni', '(01)09521234543213', {}, 'GS1 DataBar Omnidirectional', '(01)09521234543213'],
      ['databarexpanded', '(01)09521234543213(3103)000123', {}, 'GS1 DataBar Expanded', '(01)09521234543213(3103)000123'],
    ];
    for (const [id, value, opt, format, text] of cases) {
      const hits = await read(await raster(bwipOptions(id, value, opt)));
      expect(hits.map((h) => [h.format, h.text]), id).toEqual([[format, text]]);
      expect(hits[0].corners, id).toHaveLength(4);
    }
    const gs1 = (await read(await raster(bwipOptions('gs1datamatrix', '(01)09521234543213', {}))))[0];
    expect(gs1.content).toBe('GS1');
    const qr = (await read(await raster(bwipOptions('qrcode', 'hello', { qrEc: 'H' }))))[0];
    expect(qr.ecLevel).toBe('H');
  });
  it('reads several codes in one picture', async () => {
    const img = sideBySide(await raster(bwipOptions('datamatrix', 'first', {})), sideBySide(await raster(bwipOptions('qrcode', 'second', {})), await raster(bwipOptions('azteccode', 'third', {}))));
    const hits = await read(img);
    expect(hits.map((h) => `${h.format}:${h.text}`).sort()).toEqual(['Aztec:third', 'Data Matrix:first', 'QR code:second']);
    expect(hits.find((h) => h.text === 'second')!.corners![0].x).toBeGreaterThan(img.width / 4);
  });
  it('finds nothing in a blank picture', async () => {
    expect(await read({ data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 })).toEqual([]);
  });
});
