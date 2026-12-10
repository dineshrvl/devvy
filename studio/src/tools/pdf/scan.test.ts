import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { apply, detectQuad, enhance, homography, outputSize, pagesToPdf, quadArea, rotate, warp, type Img, type Quad } from './_scan';

/** A dark desk with a light quadrilateral "page" on it. */
function photo(w: number, h: number, q: Quad, page = 235, desk = 60): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  const inside = (x: number, y: number) => {
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
      if (c !== 0) { if (s === 0) s = Math.sign(c); else if (Math.sign(c) !== s) return false; }
    }
    return true;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = inside(x, y) ? page : desk;
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

describe('document scanner', () => {
  const q: Quad = [{ x: 60, y: 40 }, { x: 250, y: 55 }, { x: 270, y: 330 }, { x: 45, y: 310 }];

  it('finds the corners of a page on a darker desk', () => {
    const found = detectQuad(photo(320, 380, q))!;
    expect(found).not.toBeNull();
    found.forEach((p, i) => { expect(Math.abs(p.x - q[i].x)).toBeLessThan(6); expect(Math.abs(p.y - q[i].y)).toBeLessThan(6); });
  });

  it('finds nothing in a plain picture', () => {
    const data = new Uint8ClampedArray(100 * 100 * 4).fill(128);
    expect(detectQuad({ data, width: 100, height: 100 })).toBeNull();
  });

  it('maps the corners with the homography', () => {
    const to: Quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 150 }, { x: 0, y: 150 }];
    const H = homography(q, to);
    q.forEach((p, i) => { const r = apply(H, p); expect(r.x).toBeCloseTo(to[i].x, 4); expect(r.y).toBeCloseTo(to[i].y, 4); });
  });

  it('straightens the page: the warped result is all page', () => {
    const img = photo(320, 380, q);
    const { w, h } = outputSize(q);
    const out = warp(img, q, w, h);
    expect(out.width).toBe(w);
    let light = 0;
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i] > 200) light++;
    expect(light / (w * h)).toBeGreaterThan(0.97);
  });

  it('caps the output size', () => {
    const big: Quad = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 6000 }, { x: 0, y: 6000 }];
    const s = outputSize(big, 2400);
    expect(Math.max(s.w, s.h)).toBe(2400);
    expect(quadArea(big)).toBe(24_000_000);
  });

  it('makes black and white with an adaptive threshold', () => {
    const img = photo(120, 120, [{ x: 58, y: 30 }, { x: 62, y: 30 }, { x: 62, y: 90 }, { x: 58, y: 90 }], 30, 220); // a stroke of ink on paper
    const bw = enhance(img, 'bw');
    const vals = new Set<number>();
    for (let i = 0; i < bw.data.length; i += 4) vals.add(bw.data[i]);
    expect([...vals].sort()).toEqual([0, 255]);
    expect(bw.data[(60 * 120 + 60) * 4]).toBe(0);
    expect(bw.data[(5 * 120 + 5) * 4]).toBe(255);
  });

  it('rotates a quarter turn', () => {
    const img: Img = { data: new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255]), width: 3, height: 2 };
    const r = rotate(img, 1);
    expect([r.width, r.height]).toEqual([2, 3]);
    expect([r.data[0], r.data[4]]).toEqual([4, 1]);
  });

  it('puts the pages in a PDF, turned to match landscape pages', async () => {
    const jpeg = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='), (c) => c.charCodeAt(0));
    const bytes = await pagesToPdf([{ jpeg, width: 200, height: 100 }, { jpeg, width: 100, height: 200 }], 'a4');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getWidth()).toBeGreaterThan(pdf.getPage(0).getHeight());
    expect(Math.round(pdf.getPage(1).getWidth())).toBe(595);
  });
});
