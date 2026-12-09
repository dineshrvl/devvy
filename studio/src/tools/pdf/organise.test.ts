import { describe, expect, it } from 'vitest';
import tool from './organise';
import { duplicateOrder, groupLabel, without } from './_organiseRun';
import { bookletOrder, countWords, fillTemplate, formatDate, interleaveOrder, isBlankPixels, nearestSize, parsePageSpec, pagesOrAll, roman, splitGroups, visualToRawSides, batesLabel, hexToRgb01 } from './_pages';
import { asFile, filesOf, makePdf, reload, run, widths } from './_testkit';

describe('page selections', () => {
  it('parses lists, ranges and open ranges', () => {
    expect(parsePageSpec('1-3, 7, 10-', 12)).toEqual([0, 1, 2, 6, 9, 10, 11]);
    expect(parsePageSpec('-2', 5)).toEqual([0, 1]);
    expect(parsePageSpec('4-2', 5)).toEqual([3, 2, 1]);
    expect(parsePageSpec('odd', 5)).toEqual([0, 2, 4]);
    expect(parsePageSpec('even last', 5)).toEqual([1, 3, 4]);
    expect(parsePageSpec('2 2', 5)).toEqual([1, 1]);
    expect(parsePageSpec('', 5)).toEqual([]);
    expect(pagesOrAll('  ', 3)).toEqual([0, 1, 2]);
  });
  it('explains bad input', () => {
    expect(() => parsePageSpec('1-3, x', 5)).toThrow(/"x" is not a page or a range/);
    expect(() => parsePageSpec('9', 5)).toThrow(/Page 9 does not exist: the document has 5 pages/);
    expect(() => parsePageSpec('0', 5)).toThrow(/Pages start at 1/);
    expect(() => parsePageSpec('-', 5)).toThrow(/not a page/);
  });
  it('builds split groups', () => {
    expect(splitGroups(5, 'each', '', 0)).toEqual([[0], [1], [2], [3], [4]]);
    expect(splitGroups(5, 'every', '', 2)).toEqual([[0, 1], [2, 3], [4]]);
    expect(splitGroups(5, 'ranges', '1-2, 3-', 0)).toEqual([[0, 1], [2, 3, 4]]);
    expect(() => splitGroups(5, 'every', '', 0)).toThrow();
    expect(() => splitGroups(5, 'ranges', ' ', 0)).toThrow(/Enter the ranges/);
  });
  it('orders booklets, interleaves and duplicates', () => {
    expect(bookletOrder(8)).toEqual([[7, 0], [1, 6], [5, 2], [3, 4]]);
    expect(bookletOrder(5)).toEqual([[null, 0], [1, null], [null, 2], [3, 4]]);
    expect(interleaveOrder(3, 2)).toEqual([{ src: 0, i: 0 }, { src: 1, i: 0 }, { src: 0, i: 1 }, { src: 1, i: 1 }, { src: 0, i: 2 }]);
    expect(interleaveOrder(2, 2, true).filter((s) => s.src === 1).map((s) => s.i)).toEqual([1, 0]);
    expect(duplicateOrder(3, [1], 2, 'after')).toEqual([0, 1, 1, 1, 2]);
    expect(duplicateOrder(3, [0, 2], 1, 'end')).toEqual([0, 1, 2, 0, 2]);
    expect(without(4, [1, 3])).toEqual([0, 2]);
    expect(groupLabel([2, 3, 4])).toBe('3-5');
    expect(groupLabel([0, 4])).toBe('1_5');
  });
  it('has small helpers that behave', () => {
    expect(visualToRawSides({ top: 1, right: 2, bottom: 3, left: 4 }, 90)).toEqual({ left: 1, top: 2, right: 3, bottom: 4 });
    expect(visualToRawSides({ top: 1, right: 2, bottom: 3, left: 4 }, 180)).toEqual({ bottom: 1, left: 2, top: 3, right: 4 });
    expect(roman(1994)).toBe('mcmxciv');
    expect(fillTemplate('{page}/{pages} {ROMAN} {file}', { page: 4, pages: 9, file: 'a' })).toBe('4/9 IV a');
    expect(formatDate(new Date(2026, 2, 9), 'long')).toBe('9 March 2026');
    expect(formatDate(new Date(2026, 2, 9), 'iso')).toBe('2026-03-09');
    expect(batesLabel('DOC-', 42, 6, '')).toBe('DOC-000042');
    expect(nearestSize(842, 595)).toBe('A4');
    expect(nearestSize(612, 792)).toBe('Letter');
    expect(nearestSize(300, 300)).toBe('Custom');
    expect(countWords("It's a well-known fact: 3 words? No, eight.")).toBe(8);
    expect(hexToRgb01('#ff0000')).toEqual([1, 0, 0]);
    const white = new Uint8ClampedArray(400).fill(255);
    expect(isBlankPixels(white)).toBe(true);
    const inked = white.slice(); for (let i = 0; i < 40; i += 4) inked[i] = inked[i + 1] = inked[i + 2] = 0;
    expect(isBlankPixels(inked)).toBe(false);
    expect(isBlankPixels(inked, 12, 0.2)).toBe(true);
  });
});

describe('organise modes', () => {
  it('merges files in order', async () => {
    const out = await reload(filesOf(await run(tool, 'pdf-merge', { files: [asFile(await makePdf(2), 'a.pdf'), asFile(await makePdf(3), 'b.pdf')] }))[0]);
    expect(widths(out)).toEqual([210, 220, 210, 220, 230]);
  });
  it('splits three ways', async () => {
    const f = { file: [asFile(await makePdf(5), 'in.pdf')] };
    const each = filesOf(await run(tool, 'pdf-split', f, { how: 'each' }));
    expect(each.map((x) => x.filename)).toEqual(['in-page-1.pdf', 'in-page-2.pdf', 'in-page-3.pdf', 'in-page-4.pdf', 'in-page-5.pdf']);
    const every = filesOf(await run(tool, 'pdf-split', f, { how: 'every', every: 2 }));
    expect(await Promise.all(every.map(async (x) => (await reload(x)).getPageCount()))).toEqual([2, 2, 1]);
    const ranges = filesOf(await run(tool, 'pdf-split', f, { how: 'ranges', ranges: '1, 4-5' }));
    expect(ranges.map((x) => x.filename)).toEqual(['in-pages-1.pdf', 'in-pages-4-5.pdf']);
    expect(widths(await reload(ranges[1]))).toEqual([240, 250]);
  });
  it('extracts, deletes, reorders and reverses', async () => {
    const f = { file: [asFile(await makePdf(5))] };
    expect(widths(await reload(filesOf(await run(tool, 'pdf-extract', f, { pages: '2, 5' }))[0]))).toEqual([220, 250]);
    expect(widths(await reload(filesOf(await run(tool, 'pdf-delete-pages', f, { pages: '1-2, 4' }))[0]))).toEqual([230, 250]);
    await expect(run(tool, 'pdf-delete-pages', f, { pages: 'all' })).rejects.toThrow(/every page/);
    expect(widths(await reload(filesOf(await run(tool, 'pdf-reorder', f, { pages: '3, 1', rest: true }))[0]))).toEqual([230, 210, 220, 240, 250]);
    expect(widths(await reload(filesOf(await run(tool, 'pdf-reorder', f, { pages: '3, 1', rest: false }))[0]))).toEqual([230, 210]);
    expect(widths(await reload(filesOf(await run(tool, 'pdf-reverse', f))[0]))).toEqual([250, 240, 230, 220, 210]);
    await expect(run(tool, 'pdf-extract', f, { pages: '1, 99' })).rejects.toThrow(/Page 99 does not exist/);
  });
  it('rotates only the chosen pages', async () => {
    const out = await reload(filesOf(await run(tool, 'pdf-rotate', { file: [asFile(await makePdf(3))] }, { angle: '270', pages: '2' }))[0]);
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([0, 270, 0]);
  });
  it('duplicates, picks odd and even, and interleaves', async () => {
    const f = { file: [asFile(await makePdf(3))] };
    expect(widths(await reload(filesOf(await run(tool, 'pdf-duplicate', f, { pages: '2', copies: 2 }))[0]))).toEqual([210, 220, 220, 220, 230]);
    const both = filesOf(await run(tool, 'pdf-extract-odd-even', f, { which: 'both' }));
    expect(widths(await reload(both[0]))).toEqual([210, 230]);
    expect(widths(await reload(both[1]))).toEqual([220]);
    const mix = await run(tool, 'pdf-interleave', { a: [asFile(await makePdf(3))], b: [asFile(await makePdf(2))] }, { reverse: true });
    expect(widths(await reload(filesOf(mix)[0]))).toEqual([210, 220, 220, 210, 230]);
  });
  it('imposes booklets and n-up sheets', async () => {
    const f = { file: [asFile(await makePdf(6))] };
    const booklet = await reload(filesOf(await run(tool, 'pdf-booklet', f, { sheet: 'A4' }))[0]);
    expect(booklet.getPageCount()).toBe(4);
    expect(widths(booklet)[0]).toBe(842);
    const nup = await reload(filesOf(await run(tool, 'pdf-n-up', f, { grid: '2x2' }))[0]);
    expect(nup.getPageCount()).toBe(2);
    expect(widths(nup)[0]).toBe(595);
  });
  it('reports unreadable files plainly', async () => {
    await expect(run(tool, 'pdf-reverse', { file: [asFile(new TextEncoder().encode('not a pdf'))] })).rejects.toThrow(/could not be read as a PDF/);
  });
});
