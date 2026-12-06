import { beforeAll, describe, expect, it, vi } from 'vitest';

// A device where no bundled codec loads. The browser's own canvas encoder stands in (here: a stand-in that
// writes JPG, PNG and WebP but, like most browsers, not AVIF or JPEG XL).
const made: string[] = [];
vi.mock('./_surface', async (orig) => ({
  ...(await orig<typeof import('./_surface')>()),
  fromPixels: (p: unknown) => p,
  surfaceBlob: async (_c: unknown, mime: string) => {
    if (mime === 'image/avif' || mime === 'image/jxl') throw new Error(`This device cannot encode ${mime.replace('image/', '').toUpperCase()}.`);
    made.push(mime);
    return new Blob([new Uint8Array([9, 9, 9, 9])], { type: mime });
  },
}));

import { encodePixels } from './_pipeline';
import { CANVAS_ENCODER } from './_targets';
import { setWasmLoader } from './_wasm';

const px = () => ({ data: new Uint8ClampedArray(4 * 4 * 4).fill(200), width: 4, height: 4 });
beforeAll(() => setWasmLoader(async () => { throw new Error('offline'); }));

describe('when a codec cannot be loaded', () => {
  it('falls back to the canvas encoder for JPG, PNG and WebP and says which encoder wrote the file', async () => {
    for (const [target, mime] of [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
      const r = await encodePixels(px(), { target, quality: 80 });
      expect(r.encoder, target).toBe(CANVAS_ENCODER); expect(r.fallback, target).toBe(true); expect(r.mime).toBe(mime); expect(r.bytes.length).toBe(4);
    }
    expect(made).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });
  it('says plainly that AVIF and JPEG XL have no fallback', async () => {
    await expect(encodePixels(px(), { target: 'avif' })).rejects.toThrow(/AVIF encoder could not be loaded on this device/);
    await expect(encodePixels(px(), { target: 'jxl' })).rejects.toThrow(/JPEG XL encoder could not be loaded on this device/);
  });
  it('still reduces to a palette, without the OxiPNG pass, and says so', async () => {
    const r = await encodePixels(px(), { target: 'png8', colors: 4 });
    expect(r.bytes[1]).toBe(0x50); expect(r.encoder).toMatch(/OxiPNG could not be loaded/); expect(r.fallback).toBe(true);
  });
});
