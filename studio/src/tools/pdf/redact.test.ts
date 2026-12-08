import { afterEach, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import tool from './security';
import { pdfBackend, type RedactReport } from './_backend';
import { accept, buildQueries, describeOutcome, deviceFind, DEVICE_REASON, luhn, PATTERNS, redactDocument, toRegExp } from './_redact';
import { toOutputRect, buildPdf } from './_studioSave';
import type { TextItem } from './_pdfjs';
import { allStreams, asFile, filesOf, hex, makePdf, RED_PNG, reload, run } from './_testkit';

const item = (str: string, x: number, y: number, width: number, eol = false): TextItem => ({ str, x, y, width, height: 10, fontName: 'f', eol });
const real = { ...pdfBackend };
afterEach(() => { Object.assign(pdfBackend, real); });
const report = (pages: RedactReport['pages'], raster: number[] = []): RedactReport => ({ pages, raster_pages: raster, metadata_removed: 0, layers_removed: 0, signatures_invalidated: false });
const down = async () => { throw new Error('Backend not connected. Start the Devvy backend to use this tool.'); };

describe('search and redact', () => {
  it('recognises card numbers by their check digit and phone numbers by length', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('4111111111111112')).toBe(false);
    expect(accept('card', '4111 1111 1111 1111')).toBe(true);
    expect(accept('card', '1234 5678 9012 3456')).toBe(false);
    expect(accept('phone', '+1 415 555 2671')).toBe(true);
    expect(accept('phone', '12-34')).toBe(false);
    expect(accept('email', 'a@b.co')).toBe(true);
  });
  it('builds searches from words, ready patterns and a custom pattern', () => {
    expect(buildQueries({ terms: [' Jane Doe ', ''], kinds: ['email', 'nope'], regex: 'INV-\\d+', matchCase: true, wholeWord: true })).toEqual([
      { kind: 'text', value: 'Jane Doe', case: true, whole_word: true }, { kind: 'email', whole_word: true }, { kind: 'regex', value: 'INV-\\d+', case: true }]);
    expect(buildQueries({})).toEqual([]);
    expect('x jane   doe y'.match(toRegExp({ kind: 'text', value: 'Jane Doe' }))![0]).toBe('jane   doe');
    expect('party art'.search(toRegExp({ kind: 'text', value: 'art', whole_word: true }))).toBe(6);
    expect('a.b'.match(toRegExp({ kind: 'text', value: 'a.b' }))).toBeTruthy();
    expect('axb'.match(toRegExp({ kind: 'text', value: 'a.b' }))).toBeNull();
    expect(() => toRegExp({ kind: 'regex', value: '(' })).toThrow(/not valid/);
    for (const [k, p] of Object.entries(PATTERNS)) expect(() => new RegExp(p.source, p.flags), k).not.toThrow();
    expect('mail jane.doe@example.com now'.match(toRegExp({ kind: 'email' }))![0]).toBe('jane.doe@example.com');
    expect('ssn 078-05-1120.'.match(toRegExp({ kind: 'ssn' }))![0]).toBe('078-05-1120');
    expect('on 03/04/2021 and 2021-04-03'.match(toRegExp({ kind: 'date' }))).toEqual(['03/04/2021', '2021-04-03']);
    expect('pay DE89 3704 0044 0532 0130 00 today'.match(toRegExp({ kind: 'iban' }))![0]).toBe('DE89 3704 0044 0532 0130 00');
  });
  it('matches built-in patterns regardless of capitals and honours whole word for them', () => {
    // A lowercase IBAN is still an account number.
    expect('pay de89 3704 0044 0532 0130 00 today'.match(toRegExp({ kind: 'iban' }))![0]).toBe('de89 3704 0044 0532 0130 00');
    expect('JANE.DOE@EXAMPLE.COM'.match(toRegExp({ kind: 'email' }))![0]).toBe('JANE.DOE@EXAMPLE.COM');
    for (const k of Object.keys(PATTERNS)) expect(() => toRegExp({ kind: k, whole_word: true }), k).not.toThrow();
    expect('ref078-05-1120'.match(toRegExp({ kind: 'ssn', whole_word: true }))).toBeNull();
    expect('ref 078-05-1120'.match(toRegExp({ kind: 'ssn', whole_word: true }))![0]).toBe('078-05-1120');
  });
  it('boxes a rotated run along its angle, not as if it were upright', () => {
    // A run turned 90 degrees (reading downwards) at baseline (100, 50), 100 pt long and 10 pt high.
    const down: TextItem = { ...item('ABCDEFGHIJ', 100, 50, 100), angle: Math.PI / 2 };
    const [m] = deviceFind([{ items: [down] }], buildQueries({ terms: ['ABCDEFGHIJ'] }));
    const r = m.rects[0];
    // Turned clockwise, the tops of the letters face right: the box covers x 100 to 110 and y 50 to 150.
    expect(r.x).toBeLessThanOrEqual(100); expect(r.x + r.w).toBeGreaterThanOrEqual(110);
    expect(r.y).toBeLessThanOrEqual(50); expect(r.y + r.h).toBeGreaterThanOrEqual(150);
    expect(r.w).toBeLessThan(20);
    // At 45 degrees the box spans both directions.
    const tilt: TextItem = { ...item('ABCDEFGHIJ', 100, 200, 100), angle: -Math.PI / 4 };
    const t = deviceFind([{ items: [tilt] }], buildQueries({ terms: ['ABCDEFGHIJ'] }))[0].rects[0];
    expect(t.x + t.w).toBeGreaterThanOrEqual(100 + 100 * Math.SQRT1_2);
    expect(t.y).toBeLessThanOrEqual(200 - 100 * Math.SQRT1_2);
  });
  it('stops at the limit across pages', () => {
    const pages = Array.from({ length: 3 }, () => ({ items: [item('a a a', 0, 0, 50)] }));
    expect(deviceFind(pages, buildQueries({ terms: ['a'] }), 4)).toHaveLength(4);
  });
  it('finds matches on the device and estimates a box inside the line', () => {
    const pages = [{ items: [item('Name: Jane Doe lives', 10, 100, 200, true), item('Card 4111 1111 1111 1111', 10, 120, 240, true), item('and 1234 5678 9012 3456', 10, 140, 230, true), item('Call Jane', 10, 160, 90), item('Doe now', 110, 160, 70, true)] }, { items: [item('jane doe again', 5, 50, 140)] }];
    const found = deviceFind(pages, buildQueries({ terms: ['Jane Doe'], kinds: ['card'] }));
    expect(found.map((m) => [m.page, m.kind, m.text, m.rects.length])).toEqual([[1, 'text', 'Jane Doe', 1], [1, 'text', 'Jane Doe', 2], [1, 'card', '4111 1111 1111 1111', 1], [2, 'text', 'jane doe', 1]]);
    // "Jane Doe" is characters 6 to 13 of a 20 character run that starts at x 10 and is 200 pt wide, padded by 1.2 pt each side.
    const r = found[0].rects[0];
    expect([r.x, r.w, r.h].map((n) => Math.round(n * 10) / 10)).toEqual([68.8, 82.4, 12.4]);
    expect(r.y).toBeCloseTo(99.2);
    // A phrase that is split over two runs gives one box in each.
    expect(found[1].rects.map((b) => Math.round(b.x))).toEqual([59, 109]);
    expect(deviceFind(pages, buildQueries({ terms: ['absent'] }))).toEqual([]);
  });
  it('maps a box on the source page to the saved page after crop and rotation', () => {
    const view = { x: 10, y: 20, w: 200, h: 100 };
    expect(toOutputRect({ x: 30, y: 50, w: 40, h: 10 }, view, 0)).toEqual({ x: 20, y: 30, w: 40, h: 10 });
    // Turned clockwise the visible area is 100 wide and 200 tall; the box's left edge becomes its top edge.
    expect(toOutputRect({ x: 30, y: 50, w: 40, h: 10 }, view, 90)).toEqual({ x: 60, y: 20, w: 10, h: 40 });
    expect(toOutputRect({ x: 30, y: 50, w: 40, h: 10 }, view, 180)).toEqual({ x: 140, y: 60, w: 40, h: 10 });
    expect(toOutputRect({ x: 30, y: 50, w: 40, h: 10 }, view, 270)).toEqual({ x: 30, y: 140, w: 10, h: 40 });
    expect(toOutputRect({ x: 70, y: 60, w: -40, h: -10 }, view, 0)).toEqual({ x: 20, y: 30, w: 40, h: 10 });
  });
  it('keeps pages the backend edited as they are and rasterises only the ones it could not', async () => {
    const bytes = await makePdf(3, { prefix: 'Secret' });
    const calls: number[] = [];
    const hooks = { rasterise: async (src: number) => { calls.push(src); return { data: RED_PNG, width: 200, height: 300 }; } };
    const pages = [0, 1, 2].map((i) => ({ id: `p${i}`, src: i, rot: 0 }));
    const annots = [0, 1].map((i) => ({ id: `r${i}`, page: `p${i}`, type: 'redact' as const, x: 1, y: 1, w: 5, h: 5 }));
    const out = await PDFDocument.load(await buildPdf(bytes, pages, annots, hooks, { textRedacted: new Set([0]), forceRaster: new Set([2]) }));
    expect(calls).toEqual([1, 2]);
    const s = allStreams(out);
    expect(s).toContain(hex('Secret 1'));
    expect(s).not.toContain(hex('Secret 2'));
    expect(s).not.toContain(hex('Secret 3'));
  });
  it('uses the backend result untouched when every page could be edited', async () => {
    const bytes = await makePdf(2);
    const edited = await makePdf(2, { prefix: 'Edited' });
    let sent: unknown;
    pdfBackend.redact = async (_b, rects, opts) => { sent = [rects, opts]; return { bytes: edited, report: report([{ page: 2, method: 'content', areas: 1, glyphs: 4 }]) }; };
    const res = await redactDocument(bytes, [{ page: 2, x: 1, y: 2, w: 3, h: 4 }], { engine: 'auto', stripMetadata: true, pageCount: 2, rasterise: async () => { throw new Error('should not rasterise'); } });
    expect(sent).toEqual([[{ page: 2, x: 1, y: 2, w: 3, h: 4 }], { stripMetadata: true, removeHiddenLayers: undefined }]);
    expect(res.bytes).toBe(edited);
    expect([res.engine, res.textPages, res.picturePages, res.rebuilt]).toEqual(['backend', [2], [], false]);
    expect(describeOutcome(res)).toBe('Text removed from the file on page 2; the rest of that page is still selectable text.');
  });
  it('replaces a page the backend could not edit with a picture and says why', async () => {
    const bytes = await makePdf(2, { prefix: 'Secret' });
    pdfBackend.redact = async () => ({ bytes, report: report([{ page: 1, method: 'content', areas: 1 }, { page: 2, method: 'raster', areas: 1, reason: 'a font has no width table' }], [2]) });
    const shot: unknown[] = [];
    const res = await redactDocument(bytes, [{ page: 1, x: 1, y: 1, w: 9, h: 9 }, { page: 2, x: 5, y: 6, w: 7, h: 8 }], { pageCount: 2, rasterise: async (i, r) => { shot.push([i, r]); return { data: RED_PNG, width: 220, height: 300 }; } });
    expect(shot).toEqual([[1, [{ x: 5, y: 6, w: 7, h: 8 }]]]);
    expect(res.picturePages).toEqual([{ page: 2, reason: 'a font has no width table' }]);
    const s = allStreams(await PDFDocument.load(res.bytes));
    expect(s).toContain(hex('Secret 1'));
    expect(s).not.toContain(hex('Secret 2'));
    expect(describeOutcome(res)).toContain('Page 2 was replaced with a picture because a font has no width table.');
    expect(describeOutcome(res)).toContain('Bookmarks, fillable form fields and attachments are not kept');
  });
  it('falls back to pictures on this device when the backend is not running, unless the backend was demanded', async () => {
    const bytes = await makePdf(2, { prefix: 'Secret' });
    pdfBackend.redact = down;
    const res = await redactDocument(bytes, [{ page: 1, x: 1, y: 1, w: 9, h: 9 }], { engine: 'auto', removeHiddenLayers: true, pageCount: 2, rasterise: async () => ({ data: RED_PNG, width: 210, height: 300 }) });
    expect([res.engine, res.textPages, res.picturePages]).toEqual(['device', [], [{ page: 1, reason: DEVICE_REASON }]]);
    expect(allStreams(await PDFDocument.load(res.bytes))).not.toContain(hex('Secret 1'));
    expect(describeOutcome(res)).toMatch(/Page 1 was replaced with a picture on this device.*Hidden layers were not removed/);
    await expect(redactDocument(bytes, [{ page: 1, x: 1, y: 1, w: 9, h: 9 }], { engine: 'backend', pageCount: 2, rasterise: async () => ({ data: RED_PNG, width: 1, height: 1 }) })).rejects.toThrow(/Backend not connected/);
    pdfBackend.redact = async () => { throw new Error('Rectangles must be a JSON list'); };
    await expect(redactDocument(bytes, [{ page: 1, x: 1, y: 1, w: 9, h: 9 }], { engine: 'auto', pageCount: 2, rasterise: async () => ({ data: RED_PNG, width: 1, height: 1 }) })).rejects.toThrow(/Rectangles must be/);
  });

  it('lists matches for review first and only changes the file when asked to apply', async () => {
    const bytes = await makePdf(2);
    const edited = await makePdf(2, { prefix: 'Clean' });
    const asked: unknown[] = [];
    pdfBackend.find = async (_b, queries) => { asked.push(queries); return { matches: [{ page: 1, kind: 'text', text: 'Sheet', rects: [{ x: 20, y: 135, w: 40, h: 18 }] }, { page: 2, kind: 'email', text: 'a@b.co', rects: [{ x: 1, y: 2, w: 3, h: 4 }, { x: 5, y: 6, w: 7, h: 8 }] }], unread_pages: [], truncated: false }; };
    let redacted: unknown = null;
    pdfBackend.redact = async (_b, rects) => { redacted = rects; return { bytes: edited, report: report([{ page: 1, method: 'content', areas: 1, glyphs: 5, annotations: 1 }, { page: 2, method: 'content', areas: 2, glyphs: 6, images_cropped: 1 }]) }; };
    const review: any = await run(tool, 'pdf-search-redact', { file: [asFile(bytes, 'doc.pdf')] }, { terms: 'Sheet\n', email: true, engine: 'auto' });
    expect(asked[0]).toEqual([{ kind: 'text', value: 'Sheet', case: false, whole_word: false }, { kind: 'email' }]);
    expect(redacted).toBeNull();
    expect(review.parts.map((p: any) => p.title)).toEqual(['Matches', 'Review']);
    expect(review.parts[0].output.rows).toEqual([[1, 'Word or phrase', 'Sheet', 1, 20, 135, 40, 18], [2, 'Email addresses', 'a@b.co', 2, 1, 2, 3, 4]]);
    expect(review.parts[1].output.rows[0]).toMatchObject({ label: 'To be redacted', value: '2 matches on 2 pages' });
    expect(filesOf(review)).toEqual([]);
    const done: any = await run(tool, 'pdf-search-redact', { file: [asFile(bytes, 'doc.pdf')] }, { terms: 'Sheet', email: true, apply: true, pages: '2' });
    expect(redacted).toEqual([{ page: 2, x: 1, y: 2, w: 3, h: 4 }, { page: 2, x: 5, y: 6, w: 7, h: 8 }]);
    expect(filesOf(done)[0].filename).toBe('doc-redacted.pdf');
    expect(allStreams(await reload(filesOf(done)[0]))).toContain(hex('Clean 1'));
    const rows = done.parts[1].output.rows;
    expect(rows[0].value).toBe('1 match on 1 page');
    expect(rows.find((r: any) => r.label === 'Method').value).toBe('Devvy backend: text removed from the file');
    expect(rows.find((r: any) => r.label === 'Removed').value).toBe('11 letters, 1 pictures, 1 links or annotations');
    pdfBackend.find = async () => ({ matches: [], unread_pages: [{ page: 2, reason: 'a font has no width table' }], truncated: false });
    const none: any = await run(tool, 'pdf-search-redact', { file: [asFile(bytes)] }, { terms: 'x' });
    expect(none.rows.map((r: any) => r.label)).toEqual(['Matches', 'Found by', 'Page 2 not searched']);
    await expect(run(tool, 'pdf-search-redact', { file: [asFile(bytes)] }, {})).rejects.toThrow(/idle: Type a word or phrase/);
    await expect(run(tool, 'pdf-search-redact', { file: [asFile(bytes)] }, { regex: '(' })).rejects.toThrow(/not valid/);
  });
});
