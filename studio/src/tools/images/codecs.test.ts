import { describe, expect, it } from 'vitest';
import { unzlibSync, zlibSync } from 'fflate';
import { buildIco, crc32, encodeBmp, encodeIndexedPng, isJpeg, isPng, stripJpeg, stripPng } from './_codecs';

const str = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const cat = (...p: (Uint8Array | number[])[]) => Uint8Array.from(p.flatMap((x) => Array.from(x)));

describe('ICO', () => {
  it('writes a directory entry per image with correct offsets', () => {
    const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([4, 5, 6, 7, 8]);
    const ico = buildIco([{ size: 16, png: a }, { size: 256, png: b }]), v = new DataView(ico.buffer);
    expect([v.getUint16(0, true), v.getUint16(2, true), v.getUint16(4, true)]).toEqual([0, 1, 2]);
    expect([ico[6], ico[7]]).toEqual([16, 16]);
    expect([ico[22], ico[23]]).toEqual([0, 0]); // 256 is stored as 0
    expect([v.getUint16(10, true), v.getUint16(12, true)]).toEqual([1, 32]);
    expect([v.getUint32(14, true), v.getUint32(18, true)]).toEqual([3, 38]);
    expect([v.getUint32(30, true), v.getUint32(34, true)]).toEqual([5, 41]);
    expect(Array.from(ico.subarray(38))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(ico.length).toBe(6 + 32 + 8);
  });
  it('refuses an empty icon', () => expect(() => buildIco([])).toThrow(/at least one/));
});

describe('BMP', () => {
  it('writes bottom-up BGR rows padded to four bytes', () => {
    // 1x2: top pixel red, bottom pixel half-transparent blue on white
    const bmp = encodeBmp(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 128]), 1, 2), v = new DataView(bmp.buffer);
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
    expect(v.getUint32(2, true)).toBe(54 + 8); expect(v.getUint32(10, true)).toBe(54);
    expect([v.getInt32(18, true), v.getInt32(22, true), v.getUint16(28, true)]).toEqual([1, 2, 24]);
    expect(Array.from(bmp.subarray(54, 58))).toEqual([255, 127, 127, 0]); // bottom row first: blue over white
    expect(Array.from(bmp.subarray(58, 62))).toEqual([0, 0, 255, 0]);
  });
});

describe('PNG', () => {
  it('computes the standard CRC-32', () => {
    expect((crc32(str('123456789')) ^ 0xffffffff) >>> 0).toBe(0xcbf43926);
    expect((crc32(str('IEND')) ^ 0xffffffff) >>> 0).toBe(0xae426082);
  });
  it('writes a valid palette PNG that decodes back to the indices', () => {
    const index = new Uint8Array([0, 1, 2, 1, 0, 2]);
    const png = encodeIndexedPng(index, 3, 2, [[255, 0, 0, 255], [0, 255, 0, 128], [0, 0, 255, 255]], (d) => zlibSync(d));
    expect(isPng(png)).toBe(true);
    const v = new DataView(png.buffer), chunks: Record<string, Uint8Array> = {};
    for (let o = 8; o < png.length;) {
      const len = v.getUint32(o), type = String.fromCharCode(...png.subarray(o + 4, o + 8));
      expect((crc32(png.subarray(o + 4, o + 8 + len)) ^ 0xffffffff) >>> 0, type).toBe(v.getUint32(o + 8 + len));
      chunks[type] = png.subarray(o + 8, o + 8 + len); o += 12 + len;
    }
    expect(Object.keys(chunks)).toEqual(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
    expect(Array.from(chunks.IHDR)).toEqual([0, 0, 0, 3, 0, 0, 0, 2, 8, 3, 0, 0, 0]);
    expect(Array.from(chunks.PLTE)).toEqual([255, 0, 0, 0, 255, 0, 0, 0, 255]);
    expect(Array.from(chunks.tRNS)).toEqual([255, 128]);
    expect(Array.from(unzlibSync(chunks.IDAT))).toEqual([0, 0, 1, 2, 0, 1, 0, 2]);
  });
  it('leaves out tRNS for an opaque palette and rejects too many colours', () => {
    const png = encodeIndexedPng(new Uint8Array([0]), 1, 1, [[1, 2, 3, 255]], (d) => zlibSync(d));
    expect(String.fromCharCode(...png).includes('tRNS')).toBe(false);
    expect(() => encodeIndexedPng(new Uint8Array(1), 1, 1, Array.from({ length: 257 }, () => [0, 0, 0, 255]), (d) => d)).toThrow(/256/);
  });
  it('strips text, EXIF and time chunks and keeps the rest byte for byte', () => {
    const chunk = (type: string, data: number[]) => cat([0, 0, 0, data.length], str(type), data, [9, 9, 9, 9]);
    const sig = [137, 80, 78, 71, 13, 10, 26, 10], ihdr = chunk('IHDR', [1, 2, 3]), idat = chunk('IDAT', [7, 7]), iend = chunk('IEND', []);
    const r = stripPng(cat(sig, ihdr, chunk('tEXt', [65, 0, 66]), chunk('eXIf', [1]), idat, chunk('tIME', [1, 2]), chunk('iTXt', [3]), iend));
    expect(Array.from(r.bytes)).toEqual(Array.from(cat(sig, ihdr, idat, iend)));
    expect(r.removed).toEqual(['Text (tEXt)', 'EXIF', 'Modified time', 'Text (iTXt)']);
    expect(() => stripPng(new Uint8Array([1, 2, 3]))).toThrow(/Not a PNG/);
  });
});

describe('JPEG', () => {
  const seg = (marker: number, body: Uint8Array | number[]) => cat([0xff, marker, ((body.length + 2) >> 8) & 255, (body.length + 2) & 255], body);
  const soi = [0xff, 0xd8], app0 = seg(0xe0, str('JFIF\0abc')), dqt = seg(0xdb, [1, 2, 3]);
  const tail = cat([0xff, 0xda, 0, 2], [0x12, 0xff, 0x00, 0xe1, 0x34, 0xff, 0xd9]); // scan data containing bytes that look like a marker
  it('removes EXIF, XMP, IPTC and comments and keeps picture data, JFIF and ICC', () => {
    const icc = seg(0xe2, str('ICC_PROFILE\0xx')), adobe = seg(0xee, str('Adobe'));
    const file = cat(soi, app0, seg(0xe1, str('Exif\0\0data')), seg(0xe1, str('http://ns.adobe.com/xap/1.0/\0x')), icc, seg(0xed, str('Photoshop 3.0')), adobe, seg(0xfe, str('hello')), dqt, tail);
    const r = stripJpeg(file);
    expect(Array.from(r.bytes)).toEqual(Array.from(cat(soi, app0, icc, adobe, dqt, tail)));
    expect(r.removed).toEqual(['EXIF', 'XMP', 'IPTC / Photoshop', 'Comment']);
    expect(isJpeg(r.bytes)).toBe(true);
  });
  it('returns a clean file unchanged', () => {
    const file = cat(soi, app0, dqt, tail), r = stripJpeg(file);
    expect(Array.from(r.bytes)).toEqual(Array.from(file)); expect(r.removed).toEqual([]);
  });
  it('rejects files that are not JPEG', () => expect(() => stripJpeg(new Uint8Array([1, 2, 3, 4]))).toThrow(/Not a JPEG/));
});
