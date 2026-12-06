/** Palette mapping, dithering and the animated-WebP writer. Decoding video frames needs a browser; everything after that is checked here. */
import { describe, expect, it } from 'vitest';
import { decompressFrames, parseGIF } from 'gifuct-js';
import { gifDelays, gifRepeat, mapFrame, muxAnimatedWebp, paletteMapper, samplePixels, webpAnimInfo, webpFrameData } from './_anim';

const rgba = (pixels: number[][]) => Uint8ClampedArray.from(pixels.flatMap(([r, g, b]) => [r, g, b, 255]));
const BW = [[0, 0, 0], [255, 255, 255]];

describe('palette mapping', () => {
  it('maps each colour to its nearest palette entry', () => {
    const near = paletteMapper([[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]);
    expect([near(250, 10, 10), near(10, 240, 20), near(20, 20, 200), near(240, 240, 250), near(30, 20, 10)]).toEqual([1, 2, 3, 4, 0]);
    expect(Array.from(mapFrame(rgba([[0, 0, 0], [255, 255, 255], [200, 200, 200], [60, 60, 60]]), 2, 2, BW))).toEqual([0, 1, 1, 0]);
  });
  it('keeps the average brightness of mid-grey with every kind of dithering', () => {
    const w = 64, h = 64, grey = rgba(Array.from({ length: w * h }, () => [128, 128, 128]));
    expect(new Set(mapFrame(grey, w, h, BW, 'none')).size).toBe(1);                                 // without dithering it is one flat colour
    for (const d of ['bayer', 'floyd_steinberg', 'sierra2_4a', 'sierra2'] as const) {
      const out = mapFrame(grey, w, h, BW, d, 0);
      const white = out.reduce((n, v) => n + v, 0) / out.length;
      expect(white, d).toBeGreaterThan(0.42); expect(white, d).toBeLessThan(0.58);                  // about half the pixels are white
    }
  });
  it('makes the Bayer pattern weaker as the scale rises, like ffmpeg', () => {
    const w = 32, h = 32, grey = rgba(Array.from({ length: w * h }, () => [112, 112, 112]));
    const whites = (scale: number) => mapFrame(grey, w, h, BW, 'bayer', scale).reduce((n, v) => n + v, 0);
    expect(whites(0)).toBeGreaterThan(whites(3)); expect(whites(5)).toBe(0);                        // at scale 5 the offsets are too small to cross the threshold
  });
  it('diffuses error along a gradient instead of banding', () => {
    const w = 256, h = 4, ramp = rgba(Array.from({ length: w * h }, (_, i) => { const v = i % w; return [v, v, v]; }));
    const out = mapFrame(ramp, w, h, BW, 'floyd_steinberg');
    const density = (from: number, to: number) => { let n = 0; for (let y = 0; y < h; y++) for (let x = from; x < to; x++) n += out[y * w + x]; return n / ((to - from) * h); };
    expect(density(0, 64)).toBeLessThan(density(64, 128)); expect(density(64, 128)).toBeLessThan(density(128, 192)); expect(density(128, 192)).toBeLessThan(density(192, 256));
    expect(density(0, 64)).toBeGreaterThan(0.05); expect(density(192, 256)).toBeLessThan(0.97);
  });
  it('samples frames evenly for a shared palette', () => {
    const a = new Uint8Array(4000).fill(10), b = new Uint8Array(4000).fill(200);
    const all = samplePixels([a, b]);
    expect(all).toHaveLength(8000);
    const thin = samplePixels([a, b], 100);
    expect(thin.length / 4).toBeLessThanOrEqual(100); expect(thin[0]).toBe(10); expect(thin[thin.length - 4]).toBe(200); expect(thin[3]).toBe(255);
  });
});

describe('GIF timing and a whole GIF', () => {
  it('spreads rounding so the animation keeps its length', () => {
    expect(gifDelays(4, 12)).toEqual([80, 90, 80, 80]);                                             // 12 fps is 83.3 ms a frame; GIF counts in hundredths
    expect(gifDelays(3, 25)).toEqual([40, 40, 40]); expect(gifDelays(2, 100)).toEqual([20, 20]);    // never faster than players honour
    expect(gifDelays(120, 12).reduce((s, v) => s + v, 0)).toBe(10000);
    expect([gifRepeat(0), gifRepeat(1), gifRepeat(2), gifRepeat(5)]).toEqual([0, -1, 1, 4]);
  });
  it('encodes frames a GIF decoder reads back', async () => {
    // @ts-ignore gifenc ships no type declarations
    const { GIFEncoder, quantize } = (await import('gifenc')) as any;
    const w = 16, h = 12;
    const frames = [0, 1, 2].map((k) => rgba(Array.from({ length: w * h }, (_, i) => [(i % w) * 16, k * 100, Math.floor(i / w) * 20])));
    const palette = quantize(samplePixels(frames), 32, { format: 'rgb565' });
    const gif = GIFEncoder(), delays = gifDelays(frames.length, 10);
    frames.forEach((f, i) => gif.writeFrame(mapFrame(f, w, h, palette, 'sierra2_4a'), w, h, { palette: i === 0 ? palette : undefined, delay: delays[i], ...(i === 0 ? { repeat: gifRepeat(0) } : {}) }));
    gif.finish();
    const bytes: Uint8Array = gif.bytes();
    expect(new TextDecoder().decode(bytes.subarray(0, 6))).toBe('GIF89a');
    const decoded = decompressFrames(parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer), true);
    expect(decoded).toHaveLength(3); expect(decoded.map((d) => d.delay)).toEqual([100, 100, 100]); expect(decoded[0].dims).toMatchObject({ width: w, height: h });
    expect(decoded[2].patch[1]).toBeGreaterThan(150);                                               // the third frame's green channel survived quantising
  });
});

describe('animated WebP', () => {
  const chunk = (id: string, body: number[]) => [...id].map((c) => c.charCodeAt(0)).concat([body.length & 255, (body.length >> 8) & 255, 0, 0], body, body.length & 1 ? [0] : []);
  const still = (...chunks: number[][]) => { const body = chunks.flat(); const size = 4 + body.length; return Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([size & 255, (size >> 8) & 255, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), body)); };
  const lossy = still(chunk('VP8 ', [1, 2, 3, 4, 5]));                                               // odd length: padded
  const withAlpha = still(chunk('VP8X', [0x10, 0, 0, 0, 3, 0, 0, 2, 0, 0]), chunk('ICCP', [9, 9]), chunk('ALPH', [7, 7, 7]), chunk('VP8 ', [1, 2, 3, 4]), chunk('EXIF', [1]));
  const lossless = still(chunk('VP8L', [0x2f, 0, 0, 0, 0x10, 9, 9]));                                // the alpha bit is set in its header

  it('takes the picture data out of a still, dropping colour profiles and metadata', () => {
    expect(Array.from(webpFrameData(lossy).data)).toEqual(chunk('VP8 ', [1, 2, 3, 4, 5])); expect(webpFrameData(lossy).alpha).toBe(false);
    const a = webpFrameData(withAlpha);
    expect(a.alpha).toBe(true); expect(Array.from(a.data)).toEqual([...chunk('ALPH', [7, 7, 7]), ...chunk('VP8 ', [1, 2, 3, 4])]);
    expect(webpFrameData(lossless).alpha).toBe(true);
    expect(() => webpFrameData(Uint8Array.from([1, 2, 3]))).toThrow(/did not produce a WebP/);
    expect(() => webpFrameData(still(chunk('EXIF', [1, 2])))).toThrow(/no picture data/);
  });
  it('writes a file with a header, a loop count and one frame chunk per still', () => {
    const out = muxAnimatedWebp([{ webp: lossy, delayMs: 83.4 }, { webp: withAlpha, delayMs: 83.4 }, { webp: lossless, delayMs: 200 }], 320, 180, 2);
    const text = (at: number) => String.fromCharCode(...out.subarray(at, at + 4));
    expect([text(0), text(8), text(12), text(30)]).toEqual(['RIFF', 'WEBP', 'VP8X', 'ANIM']);
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);                       // RIFF size covers the whole file
    expect(out[20]).toBe(0x12);                                                                     // animation and alpha flags
    expect(webpAnimInfo(out)).toEqual({ frames: 3, width: 320, height: 180, plays: 2, durationMs: 83 + 83 + 200 });
    expect(out.length % 2).toBe(0);                                                                 // every chunk is padded to an even length
    expect(webpAnimInfo(muxAnimatedWebp([{ webp: lossy, delayMs: 0 }], 2, 2))).toMatchObject({ frames: 1, plays: 0, durationMs: 1 });
    expect(muxAnimatedWebp([{ webp: lossy, delayMs: 40 }], 2, 2)[20]).toBe(0x02);                   // no alpha flag without alpha
  });
  it('refuses nothing to write and sizes the format cannot hold', () => {
    expect(() => muxAnimatedWebp([], 10, 10)).toThrow(/no frames/);
    expect(() => muxAnimatedWebp([{ webp: lossy, delayMs: 40 }], 20000, 10)).toThrow(/16,384 pixels/);
    expect(webpAnimInfo(lossy)).toBeNull();
  });
});
