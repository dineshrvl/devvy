import { describe, expect, it } from 'vitest';
import { autoSlides, carouselPlan, cropToAspect, gridCrop, gridPlan, hiddenShare, SHAPES, shapeOf } from './_split';
import splitter from './post-splitter';
import { runMode } from '~/core/runner';
import { findEntry } from '~/core/registry';
import { bulkPlan } from '~/core/bulk';

describe('profile grid', () => {
  it('cuts 3 x 3 tiles of the chosen shape and numbers them in posting order', () => {
    const p = gridPlan(3, SHAPES['3:4'], 3, 'sunset');
    expect(p.total).toEqual({ w: 3240, h: 4320 });
    expect(p.tiles).toHaveLength(9);
    for (const t of p.tiles) expect(t.rect).toMatchObject({ w: 1080, h: 1440, x: (t.col - 1) * 1080, y: (t.row - 1) * 1440 });
    const first = p.tiles.find((t) => t.order === 1)!, last = p.tiles.find((t) => t.order === 9)!;
    expect(first).toMatchObject({ row: 3, col: 3, filename: 'sunset-01-of-09-row3-col3.jpg' });
    expect(last).toMatchObject({ row: 1, col: 1, filename: 'sunset-09-of-09-row1-col1.jpg' });
    // Sorting by name is the posting order.
    const byName = [...p.tiles].sort((a, b) => a.filename.localeCompare(b.filename)).map((t) => t.order);
    expect(byName).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Every pixel of the grid is in exactly one tile.
    expect(p.tiles.reduce((n, t) => n + t.rect.w * t.rect.h, 0)).toBe(p.total.w * p.total.h);
  });
  it('handles 3 x 1, 3 x 2 and 3 x 4, and clamps silly input', () => {
    expect(gridPlan(1, SHAPES['1:1']).tiles.map((t) => t.order)).toEqual([3, 2, 1]);
    expect(gridPlan(2, SHAPES['4:5']).total).toEqual({ w: 3240, h: 2700 });
    expect(gridPlan(4, SHAPES['3:4']).tiles[0].filename).toBe('grid-12-of-12-row1-col1.jpg');
    expect(gridPlan(0, SHAPES['3:4']).tiles).toHaveLength(3);
    expect(shapeOf('nope')).toBe(SHAPES['3:4']);
  });
  it('knows what the profile grid hides', () => {
    expect(hiddenShare(SHAPES['3:4'])).toBe(0);
    expect(gridCrop(SHAPES['1:1'])).toEqual({ x: 135, y: 0, w: 810, h: 1080 });
    expect(hiddenShare(SHAPES['4:5'])).toBeCloseTo(0.0625, 4);
  });
});

describe('carousel', () => {
  it('picks a slide count from the picture shape and numbers left to right', () => {
    expect(autoSlides(6000 / 2000, SHAPES['4:5'])).toBe(4);
    expect(autoSlides(1, SHAPES['1:1'])).toBe(2);
    expect(autoSlides(100, SHAPES['1:1'])).toBe(20);
    const p = carouselPlan(4, SHAPES['4:5'], 'beach');
    expect(p.total).toEqual({ w: 4320, h: 1350 });
    expect(p.tiles.map((t) => [t.order, t.rect.x, t.filename])).toEqual([
      [1, 0, 'beach-01-of-04.jpg'], [2, 1080, 'beach-02-of-04.jpg'], [3, 2160, 'beach-03-of-04.jpg'], [4, 3240, 'beach-04-of-04.jpg']]);
  });
});

describe('crop', () => {
  it('crops to the aspect around the chosen point', () => {
    expect(cropToAspect(4000, 3000, 1)).toEqual({ x: 500, y: 0, w: 3000, h: 3000 });
    expect(cropToAspect(4000, 3000, 1, 0)).toMatchObject({ x: 0 });
    expect(cropToAspect(1000, 4000, 1, 50, 100)).toEqual({ x: 0, y: 3000, w: 1000, h: 1000 });
    expect(cropToAspect(0, 10, 1)).toEqual({ x: 0, y: 0, w: 0, h: 10 });
  });
});

describe('screen', () => {
  it('is findable, goes idle without a picture and runs in bulk', async () => {
    expect(findEntry('instagram-grid')?.mode?.id).toBe('instagram-grid-maker');
    expect(findEntry('panorama-carousel')?.mode?.id).toBe('carousel-splitter');
    for (const m of splitter.modes!) {
      const r = await runMode(m, { input: {}, opt: {}, files: {} }, [], {} as any, new AbortController().signal);
      expect(r.idle, m.id).toBeDefined();
      expect(bulkPlan(m)?.input, m.id).toBe('files');
    }
  });
});
