import { beforeEach, describe, expect, it, vi } from 'vitest';

// jsdom has no canvas, so the drawing layer is replaced by stand-ins that record what was asked of them.
const raster = vi.fn(async (_f: Blob, width = 0) => ({ width: width || 300, height: Math.round((width || 300) / 2) }) as unknown as HTMLCanvasElement);
const encode = vi.fn();
vi.mock('./_canvas', async (orig) => ({ ...(await orig<typeof import('./_canvas')>()), rasterSvg: (f: Blob, w?: number) => raster(f, w) }));
vi.mock('~/tools/_shared/image', async (orig) => ({
  ...(await orig<typeof import('~/tools/_shared/image')>()),
  makeCanvas: (w: number, h: number) => ({ canvas: { width: w, height: h }, ctx: { drawImage: vi.fn() } }),
  canvasBlob: async (_c: unknown, type = 'png') => { if (type === 'avif') throw new Error('This device cannot encode AVIF.'); return new Blob([new Uint8Array([1, 2, 3])], { type: `image/${type}` }); },
}));
vi.mock('./_backend', async (orig) => ({ ...(await orig<typeof import('./_backend')>()), serverEncode: (...a: unknown[]) => encode(...a) }));

import { svgIcoBlob } from './_encode';
import tool, { convertFile } from './convert';

const svg = () => new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 150"/>'], 'logo.svg', { type: 'image/svg+xml' });
const signal = new AbortController().signal;
beforeEach(() => { raster.mockClear(); encode.mockReset(); });

describe('ICO from SVG', () => {
  it('draws the SVG separately at each icon size instead of scaling one drawing', async () => {
    const blob = await svgIcoBlob(svg(), [48, 16, 256]);
    expect(blob.type).toBe('image/x-icon');
    // One probe for the proportions, then one drawing per size at that size's own width.
    expect(raster.mock.calls.map((c) => c[1] ?? 0)).toEqual([0, 16, 48, 256]);
    const head = new DataView(await blob.arrayBuffer());
    expect(head.getUint16(4, true)).toBe(3);
  });
  it('is what the converter uses for SVG to ICO, on the device', async () => {
    const r = await convertFile({ opt: { s16: true, s32: true }, signal }, svg(), 'ico');
    expect(raster.mock.calls.map((c) => c[1] ?? 0)).toEqual([0, 16, 32]);
    expect(encode).not.toHaveBeenCalled();
    expect(r.rows.find((x) => x.label === 'Sizes')?.hint).toMatch(/separately at each size/);
  });
  it('no longer tells the user to set a width for ICO, or claims more than it does', () => {
    // Image to ICO is Any format with the target set to ICO.
    const ico = tool.modes!.find((m) => m.id === 'image-convert')!;
    expect(ico.options!.find((o) => o.id === 'svgWidth')!.showIf!({ target: 'ico' })).toBe(false);
    expect(JSON.stringify(ico.help)).toMatch(/drawn separately at each icon size/);
  });
});

describe('SVG to AVIF', () => {
  it('falls back to the backend, sending the drawing, when the device cannot encode AVIF', async () => {
    encode.mockResolvedValue({ blob: new Blob(['avif'], { type: 'image/avif' }), info: { width: 300, height: 150 } });
    const r = await convertFile({ opt: { quality: 70 }, signal }, svg(), 'avif');
    expect(r.blob.type).toBe('image/avif');
    const [sent, values] = encode.mock.calls[0];
    expect((sent as File).type).toBe('image/png');   // the drawing is uploaded, not the SVG
    expect((sent as File).name).toBe('logo.png');
    expect(values).toMatchObject({ format: 'avif', quality: 70 });
    expect(r.rows.find((x) => x.label === 'Engine')?.value).toMatch(/Drawn on this device, encoded by the backend/);
  });
  it('says so when neither the device nor the backend can write it', async () => {
    encode.mockResolvedValue(null);
    await expect(convertFile({ opt: {}, signal }, svg(), 'avif')).rejects.toThrow(/This device could not write AVIF .*the backend, which also can, is not running/);
  });
  it('still converts SVG to PNG without the backend', async () => {
    const r = await convertFile({ opt: {}, signal }, svg(), 'png');
    expect(encode).not.toHaveBeenCalled();
    expect(r.rows.find((x) => x.label === 'Engine')?.value).toBe('On this device');
  });
});
