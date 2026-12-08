import { describe, expect, it, vi } from 'vitest';
import { DEVICE_LIMIT, findText, buildQueries } from './_redact';

// Two pages of 3000 matches each: more than the device search lists.
vi.mock('./_pdfjs', () => {
  const items = [{ str: Array.from({ length: 3000 }, () => 'a').join(' '), x: 0, y: 0, width: 5000, height: 10, fontName: 'f', eol: true }];
  return { openPdf: async () => ({ numPages: 2, getPage: async () => ({}) }), closePdf: async () => {}, pageItems: async () => ({ items, width: 400, height: 600 }) };
});

describe('device search limit', () => {
  it('reports a capped device search as cut short', async () => {
    const found = await findText(new Uint8Array(), buildQueries({ terms: ['a'] }), 'device');
    expect(found.matches).toHaveLength(DEVICE_LIMIT);
    expect(found.truncated).toBe(true);
    expect(found.engine).toBe('device');
  });
});
