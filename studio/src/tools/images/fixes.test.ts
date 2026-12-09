import { describe, expect, it } from 'vitest';
import type { Tool } from '~/core/types';
import { rotateJpegLossless, stripJpeg, turnOrientation } from './_codecs';
import transform, { DEVICE_ONLY_MODES, rotateLoss } from './transform';

const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const tools = Object.values(modules).map((m) => m.default).filter(Boolean);

describe('backend disclosure', () => {
  it('flags every mode that can send its input to the backend', () => {
    // Every image mode decodes through bitmapOf (TIFF and HEIC go to the backend) except the byte-only readers.
    for (const t of tools) for (const m of t.modes ?? []) expect(!!m.usesBackendWhenAvailable, m.id).toBe(!DEVICE_ONLY_MODES.includes(m.id));
    expect(DEVICE_ONLY_MODES).toEqual(['image-metadata']);
  });
  it('flags every custom screen that opens image files, and only those', () => {
    const flagged = tools.filter((t) => t.view && t.usesBackendWhenAvailable).map((t) => t.id).sort();
    expect(flagged).toEqual(['background-remover', 'image-batch', 'image-compare-view', 'image-compressor', 'image-markup', 'photo-editor-view', 'screenshot-beautifier']);
    // The pixel art editor and the webcam screen never read a file through the decoder; the passport photo maker opens JPEG and PNG in the browser only.
    expect(tools.filter((t) => t.view && !t.usesBackendWhenAvailable).map((t) => t.id).sort()).toEqual(['passport-photo', 'pixel-art-editor', 'webcam-camera']);
  });
});

/* ---------- lossless JPEG rotation ---------- */
const SCAN = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12, 0x34, 0x56, 0x78, 0xff, 0xd9];
const JFIF = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
function exifSegment(le: boolean, entries: [number, number, number, number][], extra: number[] = []): number[] {
  const tiff = new Uint8Array(8 + 2 + entries.length * 12 + 4 + extra.length), v = new DataView(tiff.buffer);
  tiff[0] = tiff[1] = le ? 0x49 : 0x4d; v.setUint16(2, 42, le); v.setUint32(4, 8, le); v.setUint16(8, entries.length, le);
  entries.forEach(([tag, type, count, value], i) => { const e = 10 + i * 12; v.setUint16(e, tag, le); v.setUint16(e + 2, type, le); v.setUint32(e + 4, count, le); if (type === 3) v.setUint16(e + 8, value, le); else v.setUint32(e + 8, value, le); });
  tiff.set(extra, 10 + entries.length * 12 + 4);
  const len = 2 + 6 + tiff.length;
  return [0xff, 0xe1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
}
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat(), ...SCAN]);
const tail = (b: Uint8Array) => Array.from(b.subarray(b.length - SCAN.length));
const orientationOf = async (b: Uint8Array) => (await import('exifr')).orientation(b);

describe('turnOrientation', () => {
  it('walks the four upright orientations with quarter turns', () => {
    expect([1, 6, 3, 8].map((o) => turnOrientation(o, 90))).toEqual([6, 3, 8, 1]);
    expect([1, 6, 3, 8].map((o) => turnOrientation(o, 270))).toEqual([8, 1, 6, 3]);
    expect([1, 6, 3, 8].map((o) => turnOrientation(o, 180))).toEqual([3, 8, 1, 6]);
  });
  it('keeps mirrored orientations mirrored', () => {
    expect(turnOrientation(2, 90)).toBe(7); expect(turnOrientation(2, 180)).toBe(4); expect(turnOrientation(5, 90)).toBe(2);
    for (let o = 1; o <= 8; o++) expect(turnOrientation(turnOrientation(turnOrientation(turnOrientation(o, 90), 90), 90), 90)).toBe(o);
  });
});

describe('rotateJpegLossless', () => {
  it('adds an orientation flag to a JPEG without EXIF and leaves the picture data alone', async () => {
    const src = jpeg(JFIF), r = rotateJpegLossless(src, 90);
    expect(r).toMatchObject({ from: 1, to: 6, how: 'added' });
    expect(tail(r.bytes)).toEqual(SCAN);
    expect(Array.from(r.bytes.subarray(0, 2 + JFIF.length))).toEqual([0xff, 0xd8, ...JFIF]);   // JFIF header stays first
    expect(await orientationOf(r.bytes)).toBe(6);
    expect(Array.from(stripJpeg(r.bytes).bytes)).toEqual(Array.from(src));   // nothing but the new segment differs
  });
  it('rewrites an existing flag in place, in either byte order', async () => {
    for (const le of [true, false]) {
      const src = jpeg(exifSegment(le, [[0x010f, 3, 1, 7], [0x0112, 3, 1, 6], [0x0128, 3, 1, 2]]));
      const r = rotateJpegLossless(src, 90);
      expect(r).toMatchObject({ from: 6, to: 3, how: 'updated' });
      expect(r.bytes.length).toBe(src.length);
      expect(Array.from(r.bytes).filter((v, i) => v !== src[i]).length).toBe(1);   // one byte differs: the flag
      expect(await orientationOf(r.bytes)).toBe(3);
    }
  });
  it('adds the tag to EXIF that has none, without moving existing data', async () => {
    const src = jpeg(JFIF, exifSegment(true, [[0x010f, 3, 1, 7], [0x0128, 3, 1, 2]], [9, 9, 9]));
    const r = rotateJpegLossless(src, 270);
    expect(r).toMatchObject({ from: 1, to: 8, how: 'added' });
    expect(tail(r.bytes)).toEqual(SCAN);
    expect(await orientationOf(r.bytes)).toBe(8);
    const parsed = await (await import('exifr')).parse(r.bytes, { tiff: true, translateKeys: false, translateValues: false } as any);
    expect(parsed[0x0128]).toBe(2); expect(parsed[0x010f]).toBe(7);
  });
  it('rejects files that are not JPEG', () => { expect(() => rotateJpegLossless(new Uint8Array([137, 80, 78, 71]), 90)).toThrow(/Not a JPEG/); });
});

describe('Rotate mode', () => {
  const mode = transform.modes!.find((m) => m.id === 'image-rotate')!;
  const run = (file: File, opt: Record<string, unknown>) => mode.run({ input: {}, files: { file: [file] }, opt: { turn: '90', method: 'lossless', quality: 92, ...opt }, api: {} as any, signal: new AbortController().signal });
  it('turns a JPEG without re-encoding it by default', async () => {
    const src = jpeg(JFIF), out: any = await run(new File([src], 'photo.jpg', { type: 'image/jpeg' }), {});
    expect(out.kind).toBe('multi');
    const bytes = new Uint8Array(await out.parts[0].output.blob.arrayBuffer());
    expect(out.parts[0].output.filename).toBe('photo-rotated-90.jpg');
    expect(tail(bytes)).toEqual(SCAN);
    expect(await orientationOf(bytes)).toBe(6);
    expect(out.parts[1].output.rows.map((r: any) => `${r.label}: ${r.value}`)).toEqual(expect.arrayContaining(['Method: Lossless (orientation flag)', 'Quality loss: None']));
  });
  it('offers both methods and does not promise losslessness for every format', () => {
    const method: any = mode.options!.find((o) => o.id === 'method');
    expect(method.choices.map((c: any) => c.label)).toEqual(['Lossless (orientation flag)', 'Rotate the pixels (re-compressed)']);
    expect(mode.description).not.toMatch(/without quality loss/);
    expect(JSON.stringify(mode.help)).toMatch(/WebP: the pixels are moved exactly .* compressed again/);
  });
  it('says what a pixel rotation costs in each format', () => {
    expect(rotateLoss('jpg', true, 92).value).toBe('Some: re-compressed as JPG at 92%');
    expect(rotateLoss('webp', true, 80).value).toBe('Some: re-compressed as WebP at 80%');
    expect(rotateLoss('png', true, 92).value).toMatch(/^None/);
    expect(rotateLoss('png', false, 92).value).toMatch(/redrawing/);
  });
});
