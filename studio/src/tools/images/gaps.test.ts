import { describe, expect, it, vi } from 'vitest';
import { unzlibSync, zlibSync } from 'fflate';
import type { Tool } from '~/core/types';
import { runQueue } from './_batch';
import { angleAt, grow, hitBox, rotateHandle } from './_boxes';
import { crc32 } from './_codecs';
import { colourPlan, COMPRESS_DEFAULTS, keepFormat, sourceFormat, specFor } from './_compress';
import { TARGETS } from './_encode';
import { fitQuality } from './_fit';
import { embedIccJpeg, embedIccPng, embedIccWebp, iccInfo, isAvif, isJxl, readIcc } from './_icc';
import { arrowHead, drawShape, emptyMarkup, lineEnds, resizeLine, shapeFromBox, shapeFromLine, shapeFromPath, simplifyPath, type ShapeStyle } from './_markup';
import { applyEdit, FLAT_TONE, NEUTRAL, NO_GEO } from './_photo';
import { editSteps } from './_photoRender';
import { likeSource } from './_resize';
import { ENCODER_NOTES } from './_targets';
import batch from './batch';
import compress from './compress';
import convert, { specOf } from './convert';
import markup from './markup';
import photo from './photo-editor';
import transform from './transform';

const str = (t: string) => [...t].map((c) => c.charCodeAt(0));
/** A minimal ICC profile: header, one tag (the description), in the old "desc" form or the newer "mluc" form. */
function profile(name: string, space = 'RGB ', mluc = false, size = 400): Uint8Array {
  const p = new Uint8Array(size), v = new DataView(p.buffer);
  v.setUint32(0, size); p.set(str(space), 16); p.set(str('acsp'), 36); v.setUint32(128, 1);
  p.set(str('desc'), 132); v.setUint32(136, 144); v.setUint32(140, 100);
  if (mluc) { p.set(str('mluc'), 144); v.setUint32(152, 1); v.setUint32(156, 12); p.set(str('enUS'), 160); v.setUint32(164, name.length * 2); v.setUint32(168, 28); [...name].forEach((c, i) => v.setUint16(172 + i * 2, c.charCodeAt(0))); }
  else { p.set(str('desc'), 144); v.setUint32(152, name.length + 1); p.set(str(name), 156); }
  for (let i = 300; i < size; i++) p[i] = (i * 31) & 255;
  return p;
}
const jpeg = (...segments: number[][]) => new Uint8Array([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
const seg = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
const chunk = (type: string, data: number[]) => { const body = [...str(type), ...data], c = (crc32(new Uint8Array(body)) ^ 0xffffffff) >>> 0; return [0, 0, data.length >> 8, data.length & 255, ...body, c >>> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255]; };
const png = (...chunks: number[][]) => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]), ...chunks.flat(), ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
const riff = (...chunks: number[][]) => { const body = chunks.flat(); return new Uint8Array([...str('RIFF'), (body.length + 4) & 255, (body.length + 4) >> 8, 0, 0, ...str('WEBP'), ...body]); };
const wchunk = (type: string, data: number[]) => [...str(type), data.length & 255, data.length >> 8, 0, 0, ...data, ...(data.length & 1 ? [0] : [])];

describe('colour profiles', () => {
  it('reads the name and colour space from both description forms', () => {
    expect(iccInfo(profile('Display P3'))).toEqual({ name: 'Display P3', space: 'RGB', srgb: false, bytes: 400 });
    expect(iccInfo(profile('Adobe RGB (1998)', 'RGB ', true))?.name).toBe('Adobe RGB (1998)');
    expect(iccInfo(profile('sRGB IEC61966-2.1'))?.srgb).toBe(true); expect(iccInfo(profile('sRGB built-in', 'RGB ', true))?.srgb).toBe(true);
    expect(iccInfo(profile('U.S. Web Coated', 'CMYK'))).toMatchObject({ space: 'CMYK', srgb: false });
    expect(iccInfo(new Uint8Array(200))).toBeNull(); expect(iccInfo(null)).toBeNull(); expect(iccInfo(new Uint8Array(10))).toBeNull();
  });
  it('writes a profile into a JPEG after the JFIF and EXIF blocks, replaces an old one, and reads it back', () => {
    const icc = profile('Display P3'), src = jpeg(seg(0xe0, str('JFIF\0')), seg(0xe1, str('Exif\0\0xx')), seg(0xe2, [...str('ICC_PROFILE\0'), 1, 1, 7, 7, 7]), seg(0xdb, [1, 2, 3]));
    expect(Array.from(readIcc(src)!)).toEqual([7, 7, 7]);
    const out = embedIccJpeg(src, icc);
    expect(Array.from(readIcc(out)!)).toEqual(Array.from(icc));
    // Order: SOI, APP0, APP1, the new APP2, then the quantisation table and the picture, untouched.
    expect([out[3], out[12], out[24]]).toEqual([0xe0, 0xe1, 0xe2]);
    expect(Array.from(out.subarray(out.length - 15))).toEqual(Array.from(src.subarray(src.length - 15)));
    expect(out.length).toBe(src.length - 21 + 18 + icc.length);
    const big = new Uint8Array(150000).map((_, i) => i & 255), many = embedIccJpeg(jpeg(), big);
    expect(Array.from(readIcc(many)!.subarray(65500, 65540))).toEqual(Array.from(big.subarray(65500, 65540))); expect(readIcc(many)!.length).toBe(150000);
    expect(() => embedIccJpeg(new Uint8Array([1, 2]), icc)).toThrow(/JPEG/); expect(readIcc(jpeg(seg(0xe0, [1])))).toBeNull();
  });
  it('writes a profile into a PNG straight after the header and drops chunks that would contradict it', () => {
    const icc = profile('Display P3'), src = png(chunk('sRGB', [0]), chunk('gAMA', [0, 0, 177, 143]), chunk('tEXt', str('a\0b')));
    const out = embedIccPng(src, icc, (d) => zlibSync(d), 'Display P3'), v = new DataView(out.buffer);
    const types: string[] = [];
    for (let o = 8; o < out.length; o += 12 + v.getUint32(o)) { const len = v.getUint32(o); types.push(String.fromCharCode(...out.subarray(o + 4, o + 8))); expect(v.getUint32(o + 8 + len)).toBe((crc32(out.subarray(o + 4, o + 8 + len)) ^ 0xffffffff) >>> 0); }
    expect(types).toEqual(['IHDR', 'iCCP', 'tEXt', 'IDAT', 'IEND']);
    expect(Array.from(readIcc(out, unzlibSync)!)).toEqual(Array.from(icc)); expect(readIcc(src, unzlibSync)).toBeNull(); expect(readIcc(out)).toBeNull();
  });
  it('rewraps a plain WebP in the extended container to carry a profile', () => {
    const icc = profile('Display P3', 'RGB ', false, 301), lossless = wchunk('VP8L', [0x2f, 0, 0, 0, 0x10, 9, 9]), out = embedIccWebp(riff(lossless), icc, 640, 480), v = new DataView(out.buffer);
    expect(String.fromCharCode(...out.subarray(12, 16))).toBe('VP8X'); expect(out[20]).toBe(0x30); // profile and alpha flags
    expect([out[24] | (out[25] << 8), out[27] | (out[28] << 8)]).toEqual([639, 479]);
    expect(v.getUint32(4, true)).toBe(out.length - 8); expect(out.length % 2).toBe(0);
    expect(Array.from(readIcc(out)!)).toEqual(Array.from(icc));
    expect(Array.from(out.subarray(out.length - lossless.length))).toEqual(lossless);
    const opaque = embedIccWebp(riff(wchunk('VP8 ', [1, 2, 3, 4])), icc, 10, 10); expect(opaque[20]).toBe(0x20);
    const again = embedIccWebp(out, profile('Other'), 640, 480); expect(iccInfo(readIcc(again))?.name).toBe('Other'); expect(again[20]).toBe(0x30);
    expect(readIcc(riff(wchunk('VP8 ', [1, 2])))).toBeNull();
  });
  it('recognises JPEG XL and AVIF files by their first bytes', () => {
    expect(isJxl(new Uint8Array([0xff, 0x0a, 1]))).toBe(true); expect(isJxl(new Uint8Array([0, 0, 0, 0x0c, ...str('JXL '), 13, 10, 0x87, 10]))).toBe(true); expect(isJxl(new Uint8Array([0xff, 0xd8]))).toBe(false);
    expect(isAvif(new Uint8Array([0, 0, 0, 28, ...str('ftypavif')]))).toBe(true); expect(isAvif(new Uint8Array([0, 0, 0, 28, ...str('ftypheic')]))).toBe(false);
  });
  it('keeps a profile only where that is possible, and says what happened otherwise', async () => {
    const yes = async () => true, no = async () => false;
    const p3 = new File([embedIccJpeg(jpeg(), profile('Display P3')) as BlobPart], 'a.jpg', { type: 'image/jpeg' });
    expect(await colourPlan(p3, 'jpg', 'keep', yes)).toMatchObject({ convert: 'none', profile: 'Display P3' });
    expect((await colourPlan(p3, 'webp', 'keep', yes)).icc?.length).toBe(400);
    expect(await colourPlan(p3, 'jpg', 'srgb', yes)).toMatchObject({ convert: 'srgb', icc: null, note: 'Colours converted from "Display P3" to sRGB.' });
    expect((await colourPlan(p3, 'avif', 'keep', yes)).note).toMatch(/cannot store a colour profile in AVIF/); expect((await colourPlan(p3, 'jxl', 'keep', yes)).note).toMatch(/JPEG XL/);
    expect(await colourPlan(p3, 'jpg', 'keep', no)).toMatchObject({ convert: 'srgb', icc: null }); expect((await colourPlan(p3, 'jpg', 'keep', no)).note).toMatch(/this browser cannot open a picture without converting/);
    const plain = new File([jpeg() as BlobPart], 'b.jpg'), srgb = new File([embedIccJpeg(jpeg(), profile('sRGB IEC61966-2.1')) as BlobPart], 'c.jpg'), cmyk = new File([embedIccJpeg(jpeg(), profile('Coated', 'CMYK')) as BlobPart], 'd.jpg');
    expect(await colourPlan(plain, 'jpg', 'keep', yes)).toEqual({ convert: 'srgb', icc: null }); expect(await colourPlan(srgb, 'jpg', 'keep', yes)).toEqual({ convert: 'srgb', icc: null });
    expect((await colourPlan(cmyk, 'jpg', 'keep', yes)).note).toMatch(/only RGB profiles can be kept/);
    // Without a browser decoder (as here) the default check answers no, so nothing is ever mislabelled.
    expect((await colourPlan(p3, 'jpg', 'keep')).convert).toBe('srgb');
  });
});

describe('encoder settings', () => {
  it('maps the compressor options onto each encoder', () => {
    const o = { ...COMPRESS_DEFAULTS, quality: 62, targetKb: 100, chroma: '444', trellis: true, webpMode: 'near', near: 40, effort: 'small' as const, pngLevel: 5, colors: 64, dither: 50 };
    expect(specFor('jpg', o)).toMatchObject({ target: 'jpg', quality: 62, targetBytes: 102400, progressive: true, chroma: '444', trellis: true });
    expect(specFor('webp', o)).toMatchObject({ target: 'webp', webpMode: 'near', near: 40, effort: 'small' });
    expect(specFor('png', o)).toMatchObject({ target: 'png8', colors: 64, dither: 0.5, pngLevel: 5 }); expect(specFor('png', o, false).target).toBe('png');
    expect(specFor('avif', { ...o, quality: 500, colors: 9999 })).toMatchObject({ quality: 100, colors: 256 });
    expect(COMPRESS_DEFAULTS).toMatchObject({ progressive: true, chroma: 'auto', trellis: false, repack: false, webpMode: 'lossy', lossless: false, effort: 'balanced', pngLevel: 2, colour: 'keep' });
  });
  it('maps the converter options the same way, with sensible values when none are given', () => {
    expect(specOf('jpg', {})).toMatchObject({ target: 'jpg', quality: 90, progressive: true, chroma: 'auto', trellis: false, effort: 'balanced', pngLevel: 2, lossless: false, webpMode: 'lossy' });
    expect(specOf('webp', { lossless: true, effort: 'small', quality: 40 })).toMatchObject({ webpMode: 'lossless', lossless: true, effort: 'small', quality: 40 });
    expect(specOf('jpg', { progressive: false, chroma: '420', trellis: true })).toMatchObject({ progressive: false, chroma: '420', trellis: true });
  });
  it('lists JPEG XL wherever formats are chosen, and no longer sends AVIF to the backend', () => {
    expect(TARGETS.jxl).toMatchObject({ ext: 'jxl', mime: 'image/jxl', lossy: true, alpha: true }); expect(TARGETS.avif.backend).toBeUndefined();
    const any = convert.modes!.find((m) => m.id === 'image-convert')!, opt = (id: string) => any.options!.find((o) => o.id === id) as any;
    expect(opt('target').choices.map((c: { value: string }) => c.value)).toEqual(['png', 'jpg', 'webp', 'avif', 'jxl', 'gif', 'tiff', 'bmp', 'ico']);
    expect(opt('target').choices.every((c: { label: string }) => !/backend/.test(c.label))).toBe(true);
    for (const t of ['webp', 'avif', 'jxl']) { expect(opt('lossless').showIf({ target: t })).toBe(true); expect(opt('effort').showIf({ target: t })).toBe(true); }
    expect(opt('lossless').showIf({ target: 'jpg' })).toBe(false); expect(opt('quality').showIf({ target: 'jxl', lossless: true })).toBe(false); expect(opt('quality').showIf({ target: 'jxl' })).toBe(true);
    for (const id of ['progressive', 'chroma', 'trellis']) { expect(opt(id).showIf({ target: 'jpg' })).toBe(true); expect(opt(id).showIf({ target: 'png' })).toBe(false); }
    expect(opt('pngLevel').showIf({ target: 'png' })).toBe(true); expect(opt('colour').showIf({ target: 'webp' })).toBe(true); expect(opt('colour').showIf({ target: 'avif' })).toBe(false);
    // PNG to JPG, JPG to PNG and JPG to WebP open Any format with the target set: the same settings show.
    const pairs = Object.fromEntries((convert.aliases ?? []).map((a) => [a.id, a.opt as Record<string, unknown>]));
    for (const id of ['quality', 'bg', 'progressive', 'chroma', 'trellis']) expect(opt(id).showIf(pairs['png-to-jpg']), id).toBe(true);
    expect(opt('pngLevel').showIf(pairs['png-to-jpg'])).toBe(false); expect(opt('pngLevel').showIf(pairs['jpg-to-png'])).toBe(true);
    for (const id of ['lossless', 'effort']) expect(opt(id).showIf(pairs['jpg-to-webp']), id).toBe(true);
    const f = (name: string, type = '') => new File(['x'], name, { type });
    expect(sourceFormat(f('a.jxl'))).toBe('jxl'); expect(keepFormat(f('a', 'image/jxl'))).toBe('jxl');
    expect(likeSource(f('a.jxl'))).toBe('jxl'); expect(likeSource(f('a.avif'))).toBe('avif'); expect(likeSource(f('a.gif'))).toBe('png'); expect(likeSource(f('a.heic'))).toBe('jpg'); expect(likeSource(f('a.bmp'))).toBe('png');
  });
  it('target-size search works on any sized result, not only on blobs', async () => {
    const r = await fitQuality(async (q) => ({ size: Math.round(q * 1000), tag: q }), 400);
    expect(r.fits).toBe(true); expect(r.blob.size).toBeLessThanOrEqual(400); expect(r.blob.tag).toBe(r.quality);
  });
});

describe('help names the encoders', () => {
  const all = ['MozJPEG', 'OxiPNG', 'libwebp', 'libavif', 'libjxl'];
  it('describes each installed encoder and what it is good for', () => {
    expect(ENCODER_NOTES).toHaveLength(5);
    all.forEach((name, i) => expect(ENCODER_NOTES[i]).toContain(name));
    expect(ENCODER_NOTES.join(' ')).toMatch(/Best for photos/); expect(ENCODER_NOTES.join(' ')).not.toMatch(/simply|just /);
  });
  it('on every screen that writes files with them', () => {
    for (const tool of [compress, batch, markup, photo, convert] as Tool[]) { const text = JSON.stringify(tool.help); for (const name of all) expect(text, `${tool.id} ${name}`).toContain(name); }
  });
  it('and on every converter mode and the resize mode, with the encoder that mode uses', () => {
    const uses: Record<string, string> = { 'image-convert': 'MozJPEG', 'png-to-jpg': 'MozJPEG', 'jpg-to-png': 'OxiPNG', 'png-to-webp': 'libwebp', 'jpg-to-webp': 'libwebp', 'webp-to-png': 'OxiPNG', 'webp-to-jpg': 'MozJPEG',
      'avif-to-png': 'OxiPNG', 'avif-to-jpg': 'MozJPEG', 'bmp-to-png': 'OxiPNG', 'gif-to-png': 'Encoder:', 'image-to-ico': 'Encoder:' };
    for (const m of convert.modes!) { expect(uses[m.id], m.id).toBeTruthy(); expect(JSON.stringify(m.help), m.id).toContain(uses[m.id]); }
    expect(JSON.stringify(transform.modes!.find((m) => m.id === 'image-resize')!.help)).toMatch(/MozJPEG.*OxiPNG.*libwebp.*libavif.*libjxl/);
  });
  it('states the limits of colour management where a choice is offered', () => {
    for (const tool of [compress, batch, convert] as Tool[]) expect(JSON.stringify([tool.help, tool.modes?.map((m) => m.help)]), tool.id).toMatch(/Convert to sRGB[^]*8 bits per channel[^]*clipped/);
    for (const tool of [photo, markup] as Tool[]) expect(JSON.stringify(tool.help), tool.id).toMatch(/converted to sRGB[^]*clipped/);
  });
});

describe('shapes', () => {
  const st: ShapeStyle = { color: '#ef4444', width: 6, fill: false, opacity: 100 };
  it('a new markup has no shapes, and boxes become rectangles and ellipses', () => {
    expect(emptyMarkup().shapes).toEqual([]);
    expect(shapeFromBox('ellipse', { x: 10, y: 20, w: 30, h: 40 }, st)).toMatchObject({ kind: 'ellipse', x: 10, y: 20, w: 30, h: 40, color: '#ef4444', width: 6 });
  });
  it('a line remembers which way it was drawn', () => {
    const down = shapeFromLine('arrow', { x: 10, y: 10 }, { x: 110, y: 60 }, st), up = shapeFromLine('arrow', { x: 110, y: 60 }, { x: 10, y: 10 }, st), mixed = shapeFromLine('line', { x: 10, y: 60 }, { x: 110, y: 10 }, st);
    expect(down).toMatchObject({ x: 10, y: 10, w: 100, h: 50, flipX: false, flipY: false });
    expect(lineEnds(down)).toEqual([{ x: 10, y: 10 }, { x: 110, y: 60 }]); expect(lineEnds(up)).toEqual([{ x: 110, y: 60 }, { x: 10, y: 10 }]); expect(lineEnds(mixed)).toEqual([{ x: 10, y: 60 }, { x: 110, y: 10 }]);
    const level = shapeFromLine('line', { x: 5, y: 40 }, { x: 95, y: 40 }, st); expect(level.h).toBe(0); expect(lineEnds(level)).toEqual([{ x: 5, y: 40 }, { x: 95, y: 40 }]); // exactly level
    // Its end can still be dragged off the level, and back.
    expect(lineEnds(resizeLine(level, { x: 5, y: 40, w: 60, h: 30 }))).toEqual([{ x: 5, y: 40 }, { x: 65, y: 70 }]); expect(lineEnds(resizeLine(level, { x: 5, y: 10, w: 90, h: 30 }))).toEqual([{ x: 5, y: 40 }, { x: 95, y: 10 }]);
  });
  it('dragging one end of a line moves that end and leaves the other, even across to the far side', () => {
    const s = shapeFromLine('arrow', { x: 10, y: 10 }, { x: 110, y: 60 }, st);
    // The head (bottom right) is dragged up and to the left of the tail: the tail stays at 10,10.
    expect(lineEnds(resizeLine(s, { x: 10, y: 10, w: 40, h: 90 }))).toEqual([{ x: 10, y: 10 }, { x: 50, y: 100 }]);
    const over = resizeLine(s, { x: -30, y: -20, w: 40, h: 30 }); expect(lineEnds(over)).toEqual([{ x: 10, y: 10 }, { x: -30, y: -20 }]); expect(over).toMatchObject({ flipX: true, flipY: true });
    // The tail is dragged while the head stays.
    expect(lineEnds(resizeLine(s, { x: 60, y: 30, w: 50, h: 30 }))).toEqual([{ x: 60, y: 30 }, { x: 110, y: 60 }]);
    // A plain move keeps the direction.
    expect(lineEnds(resizeLine(s, { x: 20, y: 30, w: 100, h: 50 }))).toEqual([{ x: 20, y: 30 }, { x: 120, y: 80 }]);
    // An empty corner is dragged (top right of a line that runs top left to bottom right): both ends follow the box.
    expect(lineEnds(resizeLine(s, { x: 10, y: 0, w: 150, h: 60 }))).toEqual([{ x: 10, y: 0 }, { x: 160, y: 60 }]);
  });
  it('freehand strokes are thinned and stored as shares of their box', () => {
    const straight = Array.from({ length: 50 }, (_, i) => ({ x: i * 2, y: i }));
    expect(simplifyPath(straight, 0.5)).toEqual([straight[0], straight[49]]);
    const corner = [{ x: 0, y: 0 }, { x: 50, y: 0.2 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 100, y: 100 }];
    expect(simplifyPath(corner, 1)).toEqual([corner[0], corner[2], corner[4]]); expect(simplifyPath(corner, 0)).toBe(corner);
    const pen = shapeFromPath([{ x: 20, y: 40 }, { x: 70, y: 90 }, { x: 120, y: 40 }], st);
    expect(pen).toMatchObject({ kind: 'pen', x: 20, y: 40, w: 100, h: 50 }); expect(pen.points).toEqual([[0, 0], [0.5, 1], [1, 0]]);
  });
  it('an arrow head sits at the end, square to the line, and never swallows a short line', () => {
    const h = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 4);
    expect(h.tip).toEqual({ x: 100, y: 0 }); expect(h.base.x).toBe(82); expect(h.left.x).toBe(h.right.x); expect(h.left.y).toBeCloseTo(-h.right.y); expect(Math.abs(h.left.y)).toBeCloseTo(7.56);
    expect(arrowHead({ x: 0, y: 0 }, { x: 10, y: 0 }, 20).base.x).toBeCloseTo(4);
  });
  it('draws each kind with the calls it should', () => {
    const calls: string[] = [], ctx: any = new Proxy({}, { get: (_t, k: string) => (k === 'canvas' ? {} : (...a: unknown[]) => { calls.push(`${k}(${a.map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(',')})`); }), set: (_t, k: string, v) => { calls.push(`${k}=${v}`); return true; } });
    drawShape(ctx, shapeFromBox('rect', { x: 10, y: 10, w: 100, h: 50 }, st));
    expect(calls).toContain('strokeRect(13,13,94,44)'); expect(calls).toContain('lineWidth=6'); expect(calls).toContain('strokeStyle=#ef4444'); expect(calls[0]).toBe('save()'); expect(calls[calls.length - 1]).toBe('restore()');
    calls.length = 0; drawShape(ctx, shapeFromBox('rect', { x: 10, y: 10, w: 100, h: 50 }, { ...st, fill: true, opacity: 40 })); expect(calls).toContain('fillRect(10,10,100,50)'); expect(calls).toContain('globalAlpha=0.4');
    calls.length = 0; drawShape(ctx, shapeFromBox('ellipse', { x: 0, y: 0, w: 100, h: 60 }, st)); expect(calls).toContain(`ellipse(50,30,47,27,0,0,${Math.round(Math.PI * 2)})`); expect(calls).toContain('stroke()');
    calls.length = 0; drawShape(ctx, shapeFromLine('arrow', { x: 0, y: 0 }, { x: 100, y: 0 }, st)); expect(calls.filter((c) => c === 'fill()')).toHaveLength(1); expect(calls).toContain('lineTo(73,0)'); expect(calls).toContain('moveTo(100,0)');
    calls.length = 0; drawShape(ctx, shapeFromLine('line', { x: 0, y: 0 }, { x: 100, y: 40 }, st)); expect(calls).toContain('lineTo(100,40)'); expect(calls).not.toContain('fill()');
    calls.length = 0; drawShape(ctx, shapeFromPath([{ x: 0, y: 0 }, { x: 50, y: 80 }, { x: 100, y: 0 }], st)); expect(calls.some((c) => c.startsWith('quadraticCurveTo(50,80'))).toBe(true); expect(calls).toContain('lineCap=round');
  });
});

describe('rotate handle', () => {
  const b = { x: 100, y: 100, w: 200, h: 100 };
  it('sits above the box and turns with it', () => {
    expect(rotateHandle(b, 0, 24)).toEqual({ x: 200, y: 76 });
    const r = rotateHandle(b, 90, 24); expect(r.x).toBeCloseTo(274); expect(r.y).toBeCloseTo(150);
  });
  it('reads the angle from where the handle is dragged, settles when nearly level, and steps with Shift', () => {
    expect(angleAt(b, { x: 200, y: 0 })).toBe(0); expect(angleAt(b, { x: 300, y: 150 })).toBe(90); expect(angleAt(b, { x: 200, y: 300 })).toBe(180); expect(angleAt(b, { x: 100, y: 150 })).toBe(-90);
    expect(angleAt(b, { x: 300, y: 50 })).toBe(45); expect(angleAt(b, { x: 204, y: 50 })).toBe(0); expect(angleAt(b, { x: 220, y: 50 })).toBeCloseTo(11.3);
    expect(angleAt(b, { x: 220, y: 50 }, 15)).toBe(15); expect(angleAt(b, { x: 100, y: 60 }, 15)).toBe(-45);
    for (const deg of [-135, -30, 20, 77, 160]) { const h = rotateHandle(b, deg, 24); expect(angleAt(b, h)).toBeCloseTo(deg, 0); }
  });
  it('thin shapes get a margin that still counts as a click', () => {
    const line = { x: 10, y: 50, w: 100, h: 1 };
    expect(hitBox(line, { x: 60, y: 56 }, 0, [])).toBeNull(); expect(hitBox(grow(line, 8), { x: 60, y: 56 }, 0, [])).toBe('move');
  });
});

describe('progress', () => {
  it('photo adjustments report each step that runs', () => {
    const d = new Uint8ClampedArray(16 * 16 * 4).fill(120), seen: string[] = [];
    applyEdit(d, 16, 16, { ...NEUTRAL, exposure: 20, vibrance: 30, sharpen: 40, grain: 10 }, 1, { ...FLAT_TONE, gamma: 1.2 }, (done, total) => seen.push(`${done}/${total}`));
    expect(seen).toEqual(['1/5', '2/5', '3/5', '4/5', '5/5']);
    const none: string[] = []; applyEdit(d, 16, 16, NEUTRAL, 1, FLAT_TONE, () => none.push('x')); expect(none).toEqual([]);
    expect(editSteps({ adj: { ...NEUTRAL, exposure: 20, blur: 4 }, tone: FLAT_TONE, off: {}, geo: NO_GEO })).toBe(2);
    expect(editSteps({ adj: { ...NEUTRAL, exposure: 20, blur: 4 }, tone: FLAT_TONE, off: { light: true }, geo: NO_GEO })).toBe(1);
  });
  it('the batch queue passes each file its own progress and stops reporting once stopped', async () => {
    const files = [new File(['a'], 'a.png'), new File(['b'], 'b.png')], log: string[] = [];
    const r = await runQueue(files, async (f, _signal, onProgress) => { onProgress('Encoding', 0.4); onProgress('Done', 1); return { blob: new Blob(['x']), filename: f.name }; },
      (i, p) => { if (p.stage) log.push(`${i}:${p.stage}:${p.progress}`); }, undefined, 1);
    expect(r.done).toBe(2); expect(log).toEqual(['0:Encoding:0.4', '0:Done:1', '1:Encoding:0.4', '1:Done:1']);
    const ac = new AbortController(), after = vi.fn();
    await runQueue(files, async (f, _s, onProgress) => { ac.abort(); onProgress('Encoding', 0.5); return { blob: new Blob(['x']), filename: f.name }; }, (_i, p) => { if (p.stage) after(); }, ac.signal, 1);
    expect(after).not.toHaveBeenCalled();
  });
});
