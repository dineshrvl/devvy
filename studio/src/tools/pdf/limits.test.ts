import { describe, expect, it } from 'vitest';
import { MAX_VIEW_PAGES, pageSizes } from './_limits';

const fake = (numPages: number) => {
  let read = 0;
  return { numPages, getPage: async () => { read++; return { getViewport: () => ({ width: 612, height: 792 }) }; }, get read() { return read; } };
};

describe('page-by-page limits', () => {
  it('refuses a PDF longer than the screens open, before reading any page', async () => {
    const big = fake(MAX_VIEW_PAGES + 1);
    await expect(pageSizes(big, 'PDF Studio')).rejects.toThrow(/3,001 pages; PDF Studio opens PDFs of up to 3,000 pages/);
    expect(big.read).toBe(0);
  });
  it('reports progress and stops when asked', async () => {
    const seen: number[] = [];
    const sizes = await pageSizes(fake(60), 'x', (d) => seen.push(d));
    expect(sizes).toHaveLength(60);
    expect(seen).toEqual([25, 50]);
    const ac = new AbortController();
    const doc = fake(100);
    await expect(pageSizes(doc, 'x', (d) => { if (d === 25) ac.abort(); }, ac.signal)).rejects.toThrow();
    expect(doc.read).toBe(25);
  });
});
