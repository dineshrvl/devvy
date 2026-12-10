/**
 * Bulk create (mail merge for designs): one design per row of a sheet. Text boxes take {{column}} tokens (with
 * the same filters as the other row tools: {{name|upper}}) or are bound to a column whole; picture frames bound
 * to a column take the picture whose file name is in that cell; QR codes bound to a column encode its value.
 */
import { cell, fillRow, safeFileName, uniqueNames, type Row } from '~/tools/_shared/rows';
import { fitText } from './render';
import type { Asset, Design, El } from './model';

const TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Column names a design asks for: bound elements and {{tokens}}. */
export function designFields(d: Design): string[] {
  const out: string[] = [];
  const add = (s: string) => { const k = s.split('|')[0].trim(); if (k && k !== 'n' && !out.includes(k)) out.push(k); };
  for (const p of d.pages) for (const e of p.els) {
    if (e.bind) add(e.bind);
    if (e.type === 'text') for (const m of e.text.matchAll(TOKEN)) add(m[1]);
  }
  return out;
}

/** Fill {{tokens}} from a row. A column that is not there is an error naming it. */
export const fillTokens = (text: string, row: Row, n: number) => text.replace(TOKEN, (_m, inner: string) => fillRow(`{${inner}}`, row, n));

export interface MergeAssets {
  /** Pictures chosen for bound frames, by file name (lower case, with and without the extension). */
  images?: Map<string, Asset>;
  /** New markup for a bound QR code or barcode. */
  code?: (kind: 'qr' | 'barcode', value: string, color: string) => Promise<{ markup: string; vw: number; vh: number }>;
}

/** One row's copy of a design. */
export async function mergeRow(d: Design, row: Row, n: number, a: MergeAssets = {}): Promise<Design> {
  const assets = { ...d.assets };
  const pages = [];
  for (const p of d.pages) {
    const els: El[] = [];
    for (const e of p.els) {
      const v = e.bind ? cell(row, e.bind) : undefined;
      if (e.bind && v === undefined) throw new Error(`There is no column named "${e.bind}". Columns: ${Object.keys(row).join(', ') || 'none'}.`);
      if (e.type === 'text') {
        const text = fillTokens(v ?? e.text, row, n);
        els.push(text === e.text ? e : fitText({ ...e, text }));
      } else if (e.type === 'image' && v !== undefined) {
        const key = v.trim().toLowerCase(), pic = a.images?.get(key) ?? a.images?.get(key.replace(/\.[a-z0-9]+$/, ''));
        if (!pic) { els.push(e); continue; }
        const id = `bulk-${key}`;
        assets[id] = pic;
        els.push({ ...e, asset: id, nw: pic.w, nh: pic.h, original: undefined, posX: 50, posY: 50, zoom: 1 });
      } else if (e.type === 'code' && v !== undefined && a.code) {
        els.push({ ...e, value: v, ...(await a.code(e.kind, v, e.color)) });
      } else els.push(e);
    }
    pages.push({ ...p, els });
  }
  return { ...d, assets, pages };
}

/** File names for the rows: from a column when one is chosen, else numbered. */
export function rowNames(rows: Row[], column: string | undefined, base: string, ext: string): string[] {
  return uniqueNames(rows.map((r, i) => `${safeFileName(column ? cell(r, column) ?? '' : '', `${base}-${i + 1}`)}.${ext}`));
}

/** Every row's design in one, page after page (for one combined PDF). */
export function combine(designs: Design[]): Design {
  const [first] = designs;
  return { ...first, pages: designs.flatMap((d) => d.pages), assets: Object.assign({}, ...designs.map((d) => d.assets)) };
}

export const MAX_ROWS = 1000;
