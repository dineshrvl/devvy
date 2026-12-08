import { describe, expect, it, vi } from 'vitest';

const { fileToCanvas, canvasBlob } = vi.hoisted(() => ({ fileToCanvas: vi.fn(), canvasBlob: vi.fn() }));
vi.mock('~/tools/_shared/image', () => ({ fileToCanvas, canvasBlob }));
import { embedImage, jpegOrientation } from './_pdf';

/** SOI, an APP1 EXIF block with one IFD0 entry (orientation), then SOS. */
function jpegWith(orientation: number | null, little = false): Uint8Array<ArrayBuffer> {
  const out: number[] = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]; // APP0 JFIF first, like a camera
  if (orientation !== null) {
    const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
    const u32 = (n: number) => (little ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
    const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    out.push(0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body);
  }
  out.push(0xff, 0xda, 0, 2, 0xff, 0xd9);
  return new Uint8Array(out);
}

describe('Images to PDF keeps photos upright', () => {
  it('reads the EXIF orientation of a JPEG, in either byte order', () => {
    expect(jpegOrientation(jpegWith(6))).toBe(6);
    expect(jpegOrientation(jpegWith(8, true))).toBe(8);
    expect(jpegOrientation(jpegWith(null))).toBe(1);
    expect(jpegOrientation(jpegWith(1))).toBe(1);
    expect(jpegOrientation(Uint8Array.of(0xff, 0xd8, 0xff))).toBe(1);
  });

  it('draws a turned photo upright before embedding it, and embeds an upright one as it is', async () => {
    const canvas = { width: 4000, height: 6000 };
    fileToCanvas.mockResolvedValue({ canvas });
    canvasBlob.mockResolvedValue(new Blob([jpegWith(null)]));
    const doc = { embedJpg: vi.fn(async (b: Uint8Array) => ({ bytes: b })), embedPng: vi.fn() } as any;
    await embedImage(doc, new Blob([jpegWith(6)]));
    expect(fileToCanvas).toHaveBeenCalledTimes(1);
    expect(canvasBlob).toHaveBeenCalledWith(canvas, 'jpg', 0.92);
    expect(jpegOrientation(doc.embedJpg.mock.calls[0][0])).toBe(1);
    await embedImage(doc, new Blob([jpegWith(1)]));
    expect(fileToCanvas).toHaveBeenCalledTimes(1);
    expect(doc.embedJpg).toHaveBeenCalledTimes(2);
  });
});
