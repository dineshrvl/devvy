import { beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildPdf, type Annot, type PageState } from './_studioSave';
import { addToLibrary, copyToPages, formatDate, handleAngle, loadLibrary, normAngle, remembers, rotatedCorners, rotatedPlacement, saveLibrary, smoothStroke, type SavedSig } from './_signatures';
import { allStreams, makePdf, RED_PNG } from './_testkit';

const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
const sigSrc = `data:image/png;base64,${btoa(String.fromCharCode(...RED_PNG))}`;
const pagesOf = (n: number): PageState[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, src: i, rot: 0 }));
const noRaster = { rasterise: async () => { throw new Error('should not rasterise'); } };

/** The image's corners on the page in PDF units, from the cm operators before its Do. */
function imageCorners(stream: string): { x: number; y: number }[] {
  const at = stream.indexOf('/Image');
  const from = stream.lastIndexOf('\nq\n', at);
  const ops = [...stream.slice(from, at).matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) cm/g)].map((m) => m.slice(1).map(Number));
  // Compose: the last cm applies first (PDF pre-multiplies).
  let M = [1, 0, 0, 1, 0, 0];
  for (const [a, b, c, d, e, f] of ops) M = [a * M[0] + b * M[2], a * M[1] + b * M[3], c * M[0] + d * M[2], c * M[1] + d * M[3], e * M[0] + f * M[2] + M[4], e * M[1] + f * M[3] + M[5]];
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => ({ x: r3(u * M[0] + v * M[2] + M[4]), y: r3(u * M[1] + v * M[3] + M[5]) }));
}

describe('signing in PDF Studio', () => {
  beforeEach(() => localStorage.clear());

  it('places a turned picture so its centre stays where it was shown', () => {
    // Not turned: the lower-left corner, in y-up units, of a box 30 pt from the top of a 300 pt page.
    expect(rotatedPlacement({ x: 100, y: 30, w: 60, h: 20 }, 0, 300)).toEqual({ x: 100, y: 250, w: 60, h: 20, angle: -0 });
    // Turned 90° clockwise: pdf-lib turns -90° about the corner, which lands at the top left of the turned box.
    const p = rotatedPlacement({ x: 100, y: 30, w: 60, h: 20 }, 90, 300);
    expect([r3(p.x), r3(p.y), p.angle]).toEqual([120, 290, -90]);
    // Turned 180°: the corner is the top right of the box.
    const q = rotatedPlacement({ x: 100, y: 30, w: 60, h: 20 }, 180, 300);
    expect([r3(q.x), r3(q.y)]).toEqual([160, 270]);
    expect(normAngle(270)).toBe(-90);
    expect(normAngle(-450)).toBe(-90);
    expect(rotatedCorners({ x: 0, y: 0, w: 20, h: 10 }, 90).map((c) => [r3(c.x), r3(c.y)])).toEqual([[15, -5], [15, 15], [5, 15], [5, -5]]);
  });

  it('reads the angle of the rotate handle, with optional snapping', () => {
    const box = { x: 0, y: 0, w: 20, h: 20 };
    expect(handleAngle(box, { x: 10, y: -30 })).toBe(0);
    expect(handleAngle(box, { x: 40, y: 10 })).toBe(90);
    expect(handleAngle(box, { x: -20, y: 10 })).toBe(-90);
    expect(handleAngle(box, { x: 30, y: -9 }, 15)).toBe(45);
  });

  it('flattens a turned signature into the page (pdf-lib round trip)', async () => {
    const annots: Annot[] = [{ id: 's', page: 'p0', type: 'image', kind: 'signature', x: 100, y: 30, w: 60, h: 20, rot: 90, src: sigSrc }];
    const out = await PDFDocument.load(await buildPdf(await makePdf(1), pagesOf(1), annots, noRaster));
    const page = out.getPage(0);
    const H = page.getHeight();
    const corners = imageCorners(allStreams(out));
    // The picture's own corners, turned 90° clockwise about the centre (130, 40 from the top).
    const expected = rotatedCorners(annots[0] as Extract<Annot, { type: 'image' }>, 90).map((c) => ({ x: r3(c.x), y: r3(H - c.y) }));
    expect(corners.sort((a, b) => a.x - b.x || a.y - b.y)).toEqual(expected.sort((a, b) => a.x - b.x || a.y - b.y));
  });

  it('puts initials at the same place on every other page, inside smaller pages', () => {
    const pages: PageState[] = [{ id: 'a', src: 0, rot: 0 }, { id: 'b', src: 1, rot: 0, crop: { x: 20, y: 30, w: 150, h: 200 } }, { id: 'c', src: 2, rot: 0 }];
    const sizes = [{ w: 600, h: 800 }, { w: 600, h: 800 }, { w: 200, h: 100 }];
    const init = { id: 'i', page: 'a', type: 'image' as const, kind: 'initials' as const, x: 500, y: 700, w: 40, h: 20, src: sigSrc, rot: 10 };
    let n = 0;
    const copies = copyToPages(init, pages, sizes, () => `n${n++}`);
    expect(copies.map((c) => [c.page, c.x, c.y, c.w, c.h, c.rot])).toEqual([['b', 130, 210, 40, 20, 10], ['c', 160, 80, 40, 20, 10]]);
    expect(new Set(copies.map((c) => c.id)).size).toBe(2);
  });

  it('smooths a stroke through the midpoints and follows pen pressure', () => {
    expect(smoothStroke([{ x: 0, y: 0 }], 4)).toEqual([]);
    const segs = smoothStroke([{ x: 0, y: 0, p: 0 }, { x: 10, y: 0, p: 1 }, { x: 20, y: 10, p: 0.5 }, { x: 30, y: 10 }], 4);
    expect(segs).toHaveLength(2);
    expect(segs[0].from).toEqual({ x: 0, y: 0, p: 0 });
    expect(segs[0].to).toMatchObject({ x: 15, y: 5 });
    expect(segs[1].to).toEqual({ x: 30, y: 10 });
    expect(segs[0].width).toBeGreaterThan(segs[1].width);
  });

  it('keeps signatures on the device only when asked', () => {
    const sig: SavedSig = { id: '1', kind: 'signature', src: sigSrc, w: 1, h: 1 };
    expect(remembers()).toBe(false);
    saveLibrary([sig], false);
    expect(loadLibrary()).toEqual([]);
    saveLibrary([sig], true);
    expect(remembers()).toBe(true);
    expect(loadLibrary()).toEqual([sig]);
    saveLibrary([sig], false);
    expect(localStorage.getItem('devvy:sign:library')).toBeNull();
    // A signature kept by the older studio is still offered, and counts as remembered.
    localStorage.clear();
    localStorage.setItem('devvy:pdf-studio:signature', JSON.stringify({ src: sigSrc, w: 3, h: 2 }));
    expect(remembers()).toBe(true);
    expect(loadLibrary()).toEqual([{ id: 'saved', kind: 'signature', src: sigSrc, w: 3, h: 2 }]);
  });

  it('adds new signatures first and keeps a few of each kind', () => {
    let list: SavedSig[] = [];
    for (let i = 0; i < 8; i++) list = addToLibrary(list, { id: `s${i}`, kind: 'signature', src: `data:image/png;base64,${i}`, w: 1, h: 1 });
    list = addToLibrary(list, { id: 'i', kind: 'initials', src: 'data:image/png;base64,i', w: 1, h: 1 });
    expect(list.map((s) => s.id)).toEqual(['i', 's7', 's6', 's5', 's4', 's3', 's2']);
    expect(addToLibrary(list, { id: 'again', kind: 'signature', src: 'data:image/png;base64,4', w: 1, h: 1 }).filter((s) => s.src.endsWith(',4'))).toHaveLength(1);
  });

  it('writes the date in the chosen layout', () => {
    const d = new Date(2026, 2, 4);
    expect(formatDate(d, 'iso')).toBe('2026-03-04');
    expect(formatDate(d, 'dmy')).toBe('04/03/2026');
    expect(formatDate(d, 'mdy')).toBe('03/04/2026');
    expect(formatDate(d, 'long')).toBe('4 March 2026');
    expect(formatDate(d, 'us-long')).toBe('March 4, 2026');
  });
});
