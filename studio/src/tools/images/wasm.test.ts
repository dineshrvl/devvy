import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { isJpeg, isPng, isWebp } from './_codecs';
import { iccInfo, isAvif, isJxl, readIcc } from './_icc';
import { unzlibSync } from 'fflate';
import { encodeJob, parallelJobs, run } from './_jobs';
import { decodeBytes, encodePixels, flattenPixels, processImage, repackPng, runJob, type Encoded } from './_pipeline';
import { quantizePng } from './_quant';
import { CANVAS_ENCODER, ENCODER } from './_targets';
import { encodePngFast, optimisePng, setWasmLoader, WASM, type WasmName } from './_wasm';

// The real codecs run here: the .wasm files are read from node_modules, exactly the bytes the app bundles.
beforeAll(() => setWasmLoader(async (name: WasmName) => new Uint8Array(readFileSync(resolve(process.cwd(), 'node_modules/@jsquash', WASM[name].file)))));

/** A small photo-like picture: smooth gradients with some texture, and an optional see-through corner. */
function picture(w = 96, h = 64, alpha = false) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, n = ((x * 73856093) ^ (y * 19349663)) & 31;
    data[i] = (x * 255) / w + n; data[i + 1] = (y * 255) / h + (n >> 1); data[i + 2] = 255 - (x + y) + n; data[i + 3] = alpha && x < 16 && y < 16 ? 0 : 255;
  }
  return { data, width: w, height: h };
}
const copy = (p: ReturnType<typeof picture>) => ({ ...p, data: new Uint8ClampedArray(p.data) });
const maxDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
const has = (b: Uint8Array, m1: number, m2: number) => { for (let i = 0; i + 1 < b.length; i++) if (b[i] === m1 && b[i + 1] === m2) return true; return false; };
const enc = (target: string, spec: object = {}, p = picture()): Promise<Encoded> => encodePixels(copy(p), { target, ...spec });

describe('bundled encoders', () => {
  it('every codec file named in the table is in the package', () => {
    for (const name of Object.keys(WASM) as WasmName[]) { expect(readFileSync(resolve(process.cwd(), 'node_modules/@jsquash', WASM[name].file)).length, name).toBeGreaterThan(50_000); expect(typeof WASM[name].url, name).toBe('string'); }
  });

  it('MozJPEG writes a JPG that decodes to the same size, and says so', async () => {
    const r = await enc('jpg', { quality: 80 });
    expect(isJpeg(r.bytes)).toBe(true); expect(r.mime).toBe('image/jpeg'); expect(r.encoder).toBe(ENCODER.jpg); expect(r.quality).toBe(80); expect(r.fallback).toBeFalsy();
    const back = await decodeBytes(r.bytes);
    expect([back.width, back.height]).toEqual([96, 64]); expect(maxDiff(back.data, picture().data)).toBeLessThan(90);
  });
  it('MozJPEG options change the file: progressive scans, chroma subsampling, quality', async () => {
    const prog = await enc('jpg', { quality: 80, progressive: true }), base = await enc('jpg', { quality: 80, progressive: false });
    expect(has(prog.bytes, 0xff, 0xc2)).toBe(true); expect(has(base.bytes, 0xff, 0xc2)).toBe(false); expect(has(base.bytes, 0xff, 0xc0)).toBe(true);
    const full = await enc('jpg', { quality: 80, chroma: '444' }), half = await enc('jpg', { quality: 80, chroma: '420' });
    expect(full.bytes.length).toBeGreaterThan(half.bytes.length);
    // The sampling factors of the first component in the frame header: 0x11 for 4:4:4, 0x22 for 4:2:0.
    const sampling = (b: Uint8Array) => { for (let i = 0; i + 11 < b.length; i++) if (b[i] === 0xff && (b[i + 1] === 0xc2 || b[i + 1] === 0xc0)) return b[i + 11]; return -1; };
    expect(sampling(full.bytes)).toBe(0x11); expect(sampling(half.bytes)).toBe(0x22);
    const low = await enc('jpg', { quality: 30 }); expect(low.bytes.length).toBeLessThan(prog.bytes.length);
    const trellis = await enc('jpg', { quality: 80, trellis: true }); expect(isJpeg(trellis.bytes)).toBe(true);
  });
  it('JPG has no transparency, so see-through pixels take the background colour', async () => {
    const flat = flattenPixels(picture(8, 8, true), '#ff0000');
    expect(Array.from(flat.data.subarray(0, 4))).toEqual([255, 0, 0, 255]);
    const opaque = picture(8, 8); expect(flattenPixels(opaque)).toBe(opaque);
    const r = await enc('jpg', { quality: 95, bg: '#ff0000', chroma: '444' }, picture(96, 64, true)), back = await decodeBytes(r.bytes);
    expect(back.data[0]).toBeGreaterThan(215); expect(back.data[1]).toBeLessThan(40); expect(back.data[2]).toBeLessThan(40);
  });

  it('OxiPNG is lossless and smaller than an unoptimised PNG', async () => {
    const p = picture(96, 64, true), r = await enc('png', { pngLevel: 3 }, p), fast = await encodePngFast(copy(p));
    expect(isPng(r.bytes)).toBe(true); expect(r.encoder).toBe(ENCODER.png);
    expect(r.bytes.length).toBeLessThan(fast.length);
    expect(maxDiff((await decodeBytes(r.bytes)).data, p.data)).toBe(0);
    const again = await optimisePng(fast, 3); expect(again.length).toBeLessThan(fast.length); expect(maxDiff((await decodeBytes(again)).data, p.data)).toBe(0);
    const packed = await repackPng(fast, 2); expect(packed.encoder).toMatch(/pixels unchanged/); expect(packed.bytes.length).toBeLessThan(fast.length);
    await expect(repackPng(new Uint8Array([1, 2, 3]))).rejects.toThrow(/Not a PNG/);
    expect((await enc('png', { fast: true }, p)).encoder).toMatch(/not optimised/);
  });
  it('palette PNG is quantised first, then packed by OxiPNG', async () => {
    const p = picture(), r = await enc('png8', { colors: 32, dither: 0.5, pngLevel: 3 }, p), plain = await quantizePng({ ...copy(p), colors: 32, dither: 0.5 });
    expect(isPng(r.bytes)).toBe(true); expect(r.bytes[25]).toBe(3); expect(r.colors).toBe(32); expect(r.encoder).toBe(ENCODER.png8);
    expect(r.bytes.length).toBeLessThanOrEqual(plain.length);
    expect((await decodeBytes(r.bytes)).width).toBe(96);
  });

  it('WebP: lossy, near-lossless and lossless', async () => {
    const p = picture(96, 64, true), lossy = await enc('webp', { quality: 75 }, p), exact = await enc('webp', { webpMode: 'lossless' }, p), near = await enc('webp', { webpMode: 'near', near: 20 }, p);
    for (const r of [lossy, exact, near]) expect(isWebp(r.bytes)).toBe(true);
    expect(lossy.encoder).toBe('libwebp'); expect(exact.encoder).toBe('libwebp, lossless'); expect(near.encoder).toBe('libwebp, near-lossless');
    expect(lossy.quality).toBe(75); expect(exact.quality).toBeUndefined();
    const visible = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let m = 0; for (let i = 0; i < a.length; i += 4) if (b[i + 3]) m = Math.max(m, Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); return m; };
    const back = await decodeBytes(exact.bytes); expect(visible(back.data, p.data)).toBe(0); expect(back.data[3]).toBe(0);
    expect(lossy.bytes.length).toBeLessThan(exact.bytes.length);
    expect(visible((await decodeBytes(near.bytes)).data, p.data)).toBeGreaterThan(0);
    const small = await enc('webp', { quality: 75, effort: 'small' }, p); expect(small.bytes.length).toBeLessThanOrEqual(lossy.bytes.length * 1.05);
  });

  it('AVIF is written and read back on the device', async () => {
    const r = await enc('avif', { quality: 60, effort: 'fast' });
    expect(isAvif(r.bytes)).toBe(true); expect(r.mime).toBe('image/avif'); expect(r.encoder).toBe(ENCODER.avif);
    const back = await decodeBytes(r.bytes); expect([back.width, back.height]).toEqual([96, 64]); expect(maxDiff(back.data, picture().data)).toBeLessThan(90);
    const exact = await enc('avif', { lossless: true, effort: 'fast' }); expect(exact.encoder).toMatch(/lossless/); expect(exact.bytes.length).toBeGreaterThan(r.bytes.length);
  });

  it('JPEG XL is written and read back on the device, lossy and lossless', async () => {
    const p = picture(), r = await enc('jxl', { quality: 75, effort: 'fast' }, p);
    expect(isJxl(r.bytes)).toBe(true); expect(r.mime).toBe('image/jxl'); expect(r.encoder).toBe(ENCODER.jxl);
    const back = await decodeBytes(r.bytes); expect([back.width, back.height]).toEqual([96, 64]); expect(maxDiff(back.data, p.data)).toBeLessThan(90);
    const exact = await enc('jxl', { lossless: true, effort: 'fast' }, p); expect(exact.encoder).toBe('libjxl, lossless');
    // The file is exact (an independent decoder returns every value). The bundled decoder rounds a handful of very
    // dark red values one level down, which is the tolerance allowed here.
    const round = (await decodeBytes(exact.bytes)).data;
    let off = 0; for (let i = 0; i < round.length; i++) if (round[i] !== p.data[i]) off++;
    expect(maxDiff(round, p.data)).toBeLessThanOrEqual(1); expect(off).toBeLessThan(p.data.length / 500);
  });

  it('finds the best quality, or the most colours, under a target size', async () => {
    const top = await enc('jpg', { quality: 95 }), target = Math.round(top.bytes.length * 0.5);
    const fit = await enc('jpg', { targetBytes: target });
    expect(fit.fits).toBe(true); expect(fit.bytes.length).toBeLessThanOrEqual(target); expect(fit.quality).toBeGreaterThan(1); expect(fit.quality).toBeLessThan(95);
    const never = await enc('jpg', { targetBytes: 50 }); expect(never.fits).toBe(false);
    const pal = await enc('png8', { colors: 256 }), few = await enc('png8', { colors: 256, targetBytes: Math.round(pal.bytes.length * 0.6) });
    expect(few.fits).toBe(true); expect(few.colors).toBeLessThan(256); expect(few.bytes.length).toBeLessThanOrEqual(Math.round(pal.bytes.length * 0.6));
  });

  it('stores a colour profile in JPG, PNG and WebP results and leaves AVIF and JPEG XL alone', async () => {
    const icc = new Uint8Array(70000); // larger than one JPEG segment holds
    icc.set([...'RGB '].map((c) => c.charCodeAt(0)), 16); icc.set([...'acsp'].map((c) => c.charCodeAt(0)), 36);
    new DataView(icc.buffer).setUint32(128, 1); icc.set([...'desc'].map((c) => c.charCodeAt(0)), 132);
    const v = new DataView(icc.buffer); v.setUint32(136, 144); v.setUint32(140, 40);
    icc.set([...'desc'].map((c) => c.charCodeAt(0)), 144); v.setUint32(152, 11); icc.set([...'Display P3\0'].map((c) => c.charCodeAt(0)), 156);
    for (let i = 200; i < icc.length; i++) icc[i] = (i * 7) & 255;
    expect(iccInfo(icc)).toMatchObject({ name: 'Display P3', space: 'RGB', srgb: false });
    for (const [target, spec] of [['jpg', {}], ['png', {}], ['png8', { colors: 16 }], ['webp', {}], ['webp', { webpMode: 'lossless' }]] as const) {
      const r = await enc(target, { ...spec, icc }, picture(96, 64, true)), got = readIcc(r.bytes, unzlibSync);
      expect(got && got.length, target).toBe(icc.length); expect(Array.from(got!.subarray(0, 300)), target).toEqual(Array.from(icc.subarray(0, 300))); expect(got![69999]).toBe(icc[69999]);
      const back = await decodeBytes(r.bytes); expect([back.width, back.height], target).toEqual([96, 64]); // still a valid file
    }
    const plain = await enc('jxl', { effort: 'fast' }), tagged = await enc('jxl', { effort: 'fast', icc });
    expect(tagged.bytes.length).toBe(plain.bytes.length);
  });
});

describe('decoding and whole-file jobs', () => {
  it('refuses bytes that are not an image it knows', async () => {
    await expect(decodeBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).rejects.toMatchObject({ name: 'DecodeError' });
  });
  it('opens a JPEG XL file with its own decoder and converts it, with no browser decoder involved', async () => {
    const jxl = await enc('jxl', { lossless: true, effort: 'fast' }), stages: string[] = [];
    const r = await processImage({ source: new Blob([jxl.bytes as BlobPart], { type: 'image/jxl' }), out: { target: 'webp', webpMode: 'lossless' } }, (s) => stages.push(s));
    expect(isWebp(r.bytes)).toBe(true); expect([r.width, r.height, r.srcWidth, r.srcHeight]).toEqual([96, 64, 96, 64]);
    expect(maxDiff((await decodeBytes(r.bytes)).data, picture().data)).toBeLessThanOrEqual(1);
    expect(stages[0]).toBe('Opening'); expect(stages).toContain('Encoding'); expect(stages[stages.length - 1]).toBe('Done');
  });
  it('stops between steps when asked', async () => {
    await expect(processImage({ source: picture(), out: { target: 'jpg' } }, undefined, () => true)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('runs through the job runner on the page when there are no workers', async () => {
    expect(typeof Worker).toBe('undefined'); expect(parallelJobs()).toBe(1);
    const r = await encodeJob(copy(picture()), { target: 'jpg', quality: 70 });
    expect(isJpeg(r.bytes)).toBe(true); expect(r.encoder).toBe('MozJPEG');
    const ac = new AbortController(); ac.abort();
    await expect(run({ kind: 'encode', pixels: copy(picture()), spec: { target: 'png' } }, { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' });
    const decoded = await runJob({ kind: 'decode', bytes: r.bytes }); expect((decoded as { width: number }).width).toBe(96);
  });
  it('names the canvas fallback differently from every bundled encoder', () => expect(Object.values(ENCODER)).not.toContain(CANVAS_ENCODER));
});
