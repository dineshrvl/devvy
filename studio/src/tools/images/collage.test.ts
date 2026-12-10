import { describe, expect, it } from 'vitest';
import { cascade, cellAt, cellRects, DEFAULT_FIT, exportSize, gridFor, LAYOUTS, pageOf, panBy, sourceRect, swap } from './_collage';
import { findEntry } from '~/core/registry';

describe('collage layout maths', () => {
  it('every layout fills the unit square with cells inside it', () => {
    for (const l of LAYOUTS) {
      if (l.id === 'free') continue;
      let area = 0;
      for (const [x, y, w, h] of l.cells) {
        expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(1 + 1e-9); expect(y + h).toBeLessThanOrEqual(1 + 1e-9);
        area += w * h;
      }
      expect(area, l.id).toBeCloseTo(1, 6);
    }
  });

  it('gridFor picks a grid with one cell per photo, clamped to 2..9', () => {
    for (let n = 2; n <= 9; n++) expect(gridFor(n).cells).toHaveLength(n);
    expect(gridFor(1).cells).toHaveLength(2);
    expect(gridFor(20).cells).toHaveLength(9);
  });

  it('cellRects keeps the margin at the page edge and an equal gap between cells', () => {
    const r = cellRects(gridFor(4).cells, 1000, 1000, 20, 40);
    expect(r[0]).toEqual({ x: 40, y: 40, w: 450, h: 450 });
    expect(r[1].x - (r[0].x + r[0].w)).toBe(20);
    expect(r[2].y - (r[0].y + r[0].h)).toBe(20);
    expect(r[3].x + r[3].w).toBe(960);
    expect(r[3].y + r[3].h).toBe(960);
    // no gap and no margin: cells tile the page exactly
    const z = cellRects(gridFor(2).cells, 1080, 1080, 0, 0);
    expect(z.reduce((s, c) => s + c.w * c.h, 0)).toBe(1080 * 1080);
  });

  it('sourceRect covers the cell (centre crop), zooms in and pans to the edges', () => {
    // 2000x1000 photo into a square cell: crop the middle 1000x1000
    expect(sourceRect(2000, 1000, { w: 500, h: 500 })).toEqual({ x: 500, y: 0, w: 1000, h: 1000 });
    expect(sourceRect(2000, 1000, { w: 500, h: 500 }, { zoom: 2, panX: 50, panY: 50 })).toEqual({ x: 750, y: 250, w: 500, h: 500 });
    expect(sourceRect(2000, 1000, { w: 500, h: 500 }, { zoom: 1, panX: 0, panY: 50 }).x).toBe(0);
    expect(sourceRect(2000, 1000, { w: 500, h: 500 }, { zoom: 1, panX: 100, panY: 50 }).x).toBe(1000);
  });

  it('panBy moves the photo with the pointer and stops at the edges', () => {
    const cell = { w: 500, h: 500 };
    // dragging right reveals the left side of the photo (pan goes down)
    const moved = panBy(DEFAULT_FIT, 2000, 1000, cell, 100, 0);
    expect(moved.panX).toBeLessThan(50);
    expect(moved.panY).toBe(50); // no spare height to pan through
    expect(panBy(DEFAULT_FIT, 2000, 1000, cell, 100000, 0).panX).toBe(0);
    expect(panBy(DEFAULT_FIT, 2000, 1000, cell, -100000, 0).panX).toBe(100);
  });

  it('cellAt, swap and cascade', () => {
    const r = cellRects(gridFor(4).cells, 1000, 1000, 0, 0);
    expect(cellAt(r, 10, 10)).toBe(0);
    expect(cellAt(r, 990, 990)).toBe(3);
    expect(cellAt(r, 2000, 10)).toBe(-1);
    expect(swap(['a', 'b', 'c'], 0, 2)).toEqual(['c', 'b', 'a']);
    const same = ['a']; expect(swap(same, 0, 5)).toBe(same);
    const c = cascade(5, [1, 1.5, 0.6, 1, 2]);
    expect(c).toHaveLength(5);
    for (const [x, y, w, h] of c) { expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0); expect(x + w).toBeLessThanOrEqual(1); expect(y + h).toBeLessThanOrEqual(1); }
  });

  it('exportSize scales and caps very large outputs', () => {
    expect(exportSize(pageOf('ig-square'), 2)).toEqual({ w: 2160, h: 2160 });
    const big = exportSize(pageOf('a4-portrait'), 3);
    expect(Math.max(big.w, big.h)).toBeLessThanOrEqual(16384);
    expect(big.w * big.h).toBeLessThanOrEqual(120_000_000 + 20_000);
    expect(big.w / big.h).toBeCloseTo(2480 / 3508, 2);
  });

  it('the collage screen and its alias pages resolve', () => {
    for (const id of ['collage-maker', 'photo-collage', 'photo-grid', 'photo-mosaic', 'freeform-collage']) expect(findEntry(id)?.tool.id, id).toBe('collage-maker');
  });
});
