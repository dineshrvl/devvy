import { describe, expect, it } from 'vitest';
import { aspectCrop, clampRect, gridCells, joinLayout, limitSize, parseAspect, parseRegions, ratioLabel, resizeTo, rotatedSize, wrapText } from './_geometry';

describe('resize', () => {
  it('works out the missing side', () => {
    expect(resizeTo(4000, 3000, { unit: 'pixels', width: 800, height: 0 })).toEqual({ w: 800, h: 600 });
    expect(resizeTo(4000, 3000, { unit: 'pixels', width: 0, height: 300 })).toEqual({ w: 400, h: 300 });
    expect(resizeTo(4000, 3000, { unit: 'pixels', width: 0, height: 0 })).toEqual({ w: 4000, h: 3000 });
  });
  it('fits inside both sides when keeping proportions, stretches otherwise', () => {
    expect(resizeTo(4000, 3000, { unit: 'pixels', width: 800, height: 800, keep: true })).toEqual({ w: 800, h: 600 });
    expect(resizeTo(4000, 3000, { unit: 'pixels', width: 800, height: 800, keep: false })).toEqual({ w: 800, h: 800 });
  });
  it('scales by percent and by longest side', () => {
    expect(resizeTo(1000, 500, { unit: 'percent', percent: 25 })).toEqual({ w: 250, h: 125 });
    expect(resizeTo(1000, 500, { unit: 'longest', longest: 200 })).toEqual({ w: 200, h: 100 });
    expect(resizeTo(500, 1000, { unit: 'longest', longest: 200 })).toEqual({ w: 100, h: 200 });
  });
  it('never returns an empty size', () => expect(resizeTo(1000, 2, { unit: 'percent', percent: 1 })).toEqual({ w: 10, h: 1 }));
  it('limitSize only shrinks', () => {
    expect(limitSize(4000, 2000, 1000)).toEqual({ w: 1000, h: 500 });
    expect(limitSize(400, 200, 1000)).toEqual({ w: 400, h: 200 });
    expect(limitSize(400, 200, 0)).toEqual({ w: 400, h: 200 });
  });
});

describe('crop', () => {
  it('parses aspect ratios', () => {
    expect(parseAspect('16:9')).toBeCloseTo(16 / 9); expect(parseAspect('3 / 2')).toBe(1.5); expect(parseAspect('4x5')).toBe(0.8);
    expect(parseAspect('free')).toBe(0); expect(parseAspect('1:0')).toBe(0);
  });
  it('takes the largest box of the aspect, placed by position', () => {
    expect(aspectCrop(1600, 900, 1)).toEqual({ x: 350, y: 0, w: 900, h: 900 });
    expect(aspectCrop(1600, 900, 1, 0, 0.5)).toEqual({ x: 0, y: 0, w: 900, h: 900 });
    expect(aspectCrop(1600, 900, 1, 1, 0.5)).toEqual({ x: 700, y: 0, w: 900, h: 900 });
    expect(aspectCrop(900, 1600, 16 / 9)).toEqual({ x: 0, y: 547, w: 900, h: 506 });
  });
  it('zoom shrinks the box around the chosen point', () => expect(aspectCrop(1000, 1000, 1, 0.5, 0.5, 2)).toEqual({ x: 250, y: 250, w: 500, h: 500 }));
  it('clamps a pixel rectangle to the image', () => {
    expect(clampRect(100, 80, { x: 10, y: 10, w: 500, h: 20 })).toEqual({ x: 10, y: 10, w: 90, h: 20 });
    expect(clampRect(100, 80, { x: 20, y: 30, w: 0, h: 0 })).toEqual({ x: 20, y: 30, w: 80, h: 50 });
    expect(clampRect(100, 80, { x: -5, y: 999, w: 10, h: 10 })).toEqual({ x: 0, y: 79, w: 10, h: 1 });
  });
  it('rotated bounds', () => {
    expect(rotatedSize(200, 100, 90)).toEqual({ w: 100, h: 200 }); expect(rotatedSize(200, 100, 180)).toEqual({ w: 200, h: 100 });
    expect(rotatedSize(200, 100, -90)).toEqual({ w: 100, h: 200 });
    const r = rotatedSize(100, 100, 45); expect(r.w).toBe(141); expect(r.h).toBe(141);
  });
});

describe('regions', () => {
  it('reads pixels and percentages', () => {
    expect(parseRegions('10, 20, 30, 40\n50% 50% 25% 10%', 200, 100)).toEqual([{ x: 10, y: 20, w: 30, h: 40 }, { x: 100, y: 50, w: 50, h: 10 }]);
  });
  it('clips to the image and skips empty lines and empty areas', () => {
    expect(parseRegions('\n150,50,100,100\n\n300,0,10,10', 200, 100)).toEqual([{ x: 150, y: 50, w: 50, h: 50 }]);
  });
  it('explains bad input', () => {
    expect(() => parseRegions('1,2,3', 10, 10)).toThrow(/Region 1: write four values/);
    expect(() => parseRegions('1,2,3,4\na,2,3,4', 10, 10)).toThrow(/Region 2: "a" is not a number/);
  });
});

describe('grid and layout', () => {
  it('grid cells cover every pixel exactly once', () => {
    const cells = gridCells(100, 50, 3, 3);
    expect(cells).toHaveLength(9);
    expect(cells.reduce((n, c) => n + c.w * c.h, 0)).toBe(5000);
    expect(cells[0]).toEqual({ x: 0, y: 0, w: 33, h: 17 }); expect(cells[8]).toEqual({ x: 67, y: 33, w: 33, h: 17 });
  });
  it('aspect ratio label is reduced', () => { expect(ratioLabel(1920, 1080)).toBe('16:9'); expect(ratioLabel(500, 500)).toBe('1:1'); });
  it('joins side by side at natural size, aligned to the centre', () => {
    const l = joinLayout([{ w: 100, h: 50 }, { w: 60, h: 100 }], { direction: 'horizontal', gap: 10 });
    expect(l).toEqual({ w: 170, h: 100, boxes: [{ x: 0, y: 25, w: 100, h: 50 }, { x: 110, y: 0, w: 60, h: 100 }] });
  });
  it('scales to a common height or width when matching', () => {
    expect(joinLayout([{ w: 100, h: 50 }, { w: 60, h: 100 }], { direction: 'horizontal', match: true })).toEqual({ w: 260, h: 100, boxes: [{ x: 0, y: 0, w: 200, h: 100 }, { x: 200, y: 0, w: 60, h: 100 }] });
    expect(joinLayout([{ w: 100, h: 50 }, { w: 50, h: 100 }], { direction: 'vertical', match: true, gap: 4, padding: 3 })).toEqual({ w: 106, h: 260, boxes: [{ x: 3, y: 3, w: 100, h: 50 }, { x: 3, y: 57, w: 100, h: 200 }] });
  });
  it('lays out a grid in equal columns', () => {
    const l = joinLayout([{ w: 100, h: 100 }, { w: 100, h: 50 }, { w: 50, h: 50 }], { direction: 'grid', columns: 2, gap: 10 });
    expect(l.w).toBe(210); expect(l.h).toBe(160);
    expect(l.boxes).toEqual([{ x: 0, y: 0, w: 100, h: 100 }, { x: 110, y: 25, w: 100, h: 50 }, { x: 25, y: 110, w: 50, h: 50 }]);
  });
  it('wraps text by measured width and keeps line breaks', () => {
    const m = (s: string) => s.length * 10;
    expect(wrapText('one two three four', 80, m)).toEqual(['one two', 'three', 'four']);
    expect(wrapText('a\n\nb', 80, m)).toEqual(['a', '', 'b']);
    expect(wrapText('supercalifragilistic', 50, m)).toEqual(['supercalifragilistic']);
  });
});
