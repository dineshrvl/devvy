/**
 * Image to text: read the text in photos, screenshots and scans with Tesseract, either on the Devvy
 * engine (every language, ocr_routes.py) or on this device (tesseract.js in WebAssembly, vendored by
 * scripts/runtimes.mjs and fetched from this app's own address on first use). Both give the text and
 * Tesseract's word table (TSV), from which the layout and tables are rebuilt here.
 */
import type { KvRow, Output, RunContext } from '~/core/types';
import { Idle } from '~/core/types';
import { languageName } from './_ocrLangs';
import { readyLanguage } from './ocr';

export interface OcrWord { text: string; left: number; top: number; width: number; height: number; conf: number; block: number; line: number }

/** Words (level 5 rows) from Tesseract's TSV output. Empty words and the header are skipped. */
export function parseTsv(tsv: string): OcrWord[] {
  const out: OcrWord[] = [];
  for (const row of tsv.split(/\r?\n/)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const text = c.slice(11).join('\t').trim();
    if (!text) continue;
    out.push({ text, block: +c[2], line: +c[2] * 1e6 + +c[3] * 1e3 + +c[4], left: +c[6], top: +c[7], width: +c[8], height: +c[9], conf: +c[10] });
  }
  return out;
}

const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** Words grouped into rows as they sit on the picture (not as Tesseract's blocks), top to bottom, each left to right. */
export function visualRows(words: OcrWord[]): OcrWord[][] {
  const rows: { cy: number; h: number; words: OcrWord[] }[] = [];
  for (const w of [...words].sort((a, b) => a.top + a.height / 2 - (b.top + b.height / 2))) {
    const cy = w.top + w.height / 2;
    const row = rows.find((r) => Math.abs(r.cy - cy) < Math.max(r.h, w.height) * 0.55);
    if (row) { row.words.push(w); row.cy = (row.cy * (row.words.length - 1) + cy) / row.words.length; row.h = Math.max(row.h, w.height); }
    else rows.push({ cy, h: w.height, words: [w] });
  }
  return rows.sort((a, b) => a.cy - b.cy).map((r) => r.words.sort((a, b) => a.left - b.left));
}

/** The width of one character, from the words themselves. */
const charWidth = (words: OcrWord[]) => Math.max(1, median(words.map((w) => w.width / Math.max(1, [...w.text].length))));

/**
 * The text laid out as on the picture: words placed at their column in a fixed-width grid, and blank
 * lines where there is a large gap between rows. Columns of a form or receipt stay lined up.
 */
export function layoutText(words: OcrWord[]): string {
  if (!words.length) return '';
  const cw = charWidth(words);
  const lineH = Math.max(1, median(words.map((w) => w.height)));
  const left = Math.min(...words.map((w) => w.left));
  const lines: string[] = [];
  let prevBottom: number | null = null;
  for (const row of visualRows(words)) {
    const top = Math.min(...row.map((w) => w.top));
    if (prevBottom !== null) for (let gap = top - prevBottom; gap > lineH * 1.4 && lines.length && lines[lines.length - 1] !== ''; gap -= lineH * 2) lines.push('');
    let line = '';
    for (const w of row) {
      const col = Math.round((w.left - left) / cw);
      line += line ? ' '.repeat(Math.max(1, col - [...line].length)) : ' '.repeat(Math.max(0, col));
      line += w.text;
    }
    lines.push(line.replace(/\s+$/, ''));
    prevBottom = Math.max(...row.map((w) => w.top + w.height));
  }
  return lines.join('\n');
}

/**
 * A table from the words: rows as on the picture, a new cell wherever the gap between two words is
 * wider than about two characters, and cells lined up into columns by where they overlap across rows.
 * Rows with a single cell (titles, notes) are kept as one cell in the first column.
 */
export function wordsToTable(words: OcrWord[]): string[][] {
  if (!words.length) return [];
  const cw = charWidth(words);
  type Cell = { l: number; r: number; text: string };
  const rows: Cell[][] = visualRows(words).map((row) => {
    const cells: Cell[] = [];
    for (const w of row) {
      const last = cells[cells.length - 1];
      if (last && w.left - last.r < Math.max(cw * 2.2, w.height * 0.9)) { last.text += ` ${w.text}`; last.r = Math.max(last.r, w.left + w.width); }
      else cells.push({ l: w.left, r: w.left + w.width, text: w.text });
    }
    return cells;
  });
  // Columns: merge the spans of cells from rows that have more than one cell.
  const spans: { l: number; r: number }[] = [];
  for (const c of rows.filter((r) => r.length > 1).flat().sort((a, b) => a.l - b.l)) {
    const s = spans[spans.length - 1];
    if (s && c.l <= s.r) s.r = Math.max(s.r, c.r); else spans.push({ l: c.l, r: c.r });
  }
  if (!spans.length) return rows.map((r) => [r.map((c) => c.text).join(' ')]);
  return rows.map((cells) => {
    const out = new Array<string>(spans.length).fill('');
    for (const c of cells) {
      let best = 0, score = -Infinity;
      spans.forEach((s, i) => { const overlap = Math.min(s.r, c.r) - Math.max(s.l, c.l); const sc = overlap > 0 ? overlap : -Math.abs((s.l + s.r) / 2 - (c.l + c.r) / 2); if (sc > score) { score = sc; best = i; } });
      out[best] = out[best] ? `${out[best]} ${c.text}` : c.text;
    }
    return out;
  });
}

/** Tesseract text with form feeds and trailing spaces removed and blank runs collapsed. */
export const tidy = (t: string) => t.replace(/\f/g, '').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();

export interface Recognised { text: string; tsv: string; pdf?: Uint8Array }
export interface OcrEngine {
  kind: 'engine' | 'device';
  /** Languages it can read now. */
  languages: string[];
  recognise(image: Blob, o: { lang: string; psm: number; pdf: boolean }, signal: AbortSignal): Promise<Recognised>;
}

/** Where the work is done. Swapped in tests (image-to-text.test.ts). */
export const engines = {
  /** Tesseract on the Devvy engine, or null when the engine is not running or has no Tesseract. */
  async engine(ctx: RunContext): Promise<OcrEngine | null> {
    let info: { available: boolean; languages: string[] };
    try { info = await ctx.api.json('GET', '/studio/ocr/engine', undefined, ctx.signal); } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; return null; }
    if (!info?.available) return null;
    return {
      kind: 'engine', languages: info.languages ?? [],
      async recognise(image, o, signal) {
        const form = new FormData();
        form.append('file', image, (image as File).name || 'image.png'); form.append('lang', o.lang); form.append('psm', String(o.psm)); form.append('tsv', 'true');
        const r = await ctx.api.form<{ text: string; tsv?: string }>('/studio/ocr/image', form, signal);
        let pdf: Uint8Array | undefined;
        if (o.pdf) {
          const page = await imagePdf(image);
          const f2 = new FormData();
          f2.append('file', new Blob([page.bytes as BlobPart], { type: 'application/pdf' }), 'image.pdf');
          f2.append('images', page.png, 'page-1.png'); f2.append('page_numbers', '1'); f2.append('lang', o.lang); f2.append('dpi', String(page.dpi));
          pdf = new Uint8Array(await (await ctx.api.blob('/studio/ocr/searchable-pdf', f2, signal)).arrayBuffer());
        }
        return { text: r.text ?? '', tsv: r.tsv ?? '', pdf };
      },
    };
  },
  /** tesseract.js on this device, or an error saying why it cannot run here. */
  async device(lang: string): Promise<OcrEngine> {
    const { deviceEngine } = await import('./_ocrDevice');
    return deviceEngine(lang);
  },
};

/** A one-page PDF holding the picture at its size (for the engine's searchable PDF). PNG and JPEG are embedded as they are. */
async function imagePdf(image: Blob): Promise<{ bytes: Uint8Array; png: Blob; dpi: number }> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const data = new Uint8Array(await image.arrayBuffer());
  let png = image;
  let img;
  if (data[0] === 0x89 && data[1] === 0x50) img = await doc.embedPng(data);
  else if (data[0] === 0xff && data[1] === 0xd8) img = await doc.embedJpg(data);
  else {
    const bmp = await createImageBitmap(image);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    png = await c.convertToBlob({ type: 'image/png' });
    img = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
  }
  const dpi = img.width > 2400 ? 300 : 200;
  const page = doc.addPage([(img.width * 72) / dpi, (img.height * 72) / dpi]);
  page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  return { bytes: await doc.save(), png, dpi };
}

/** Small screenshots read better at twice the size: Tesseract expects letters at least about 20 px tall. */
async function prepare(image: File): Promise<Blob> {
  if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') return image;
  try {
    const bmp = await createImageBitmap(image);
    if (bmp.width >= 1200 || bmp.width * bmp.height > 4_000_000) { bmp.close(); return image; }
    const c = new OffscreenCanvas(bmp.width * 2, bmp.height * 2);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await c.convertToBlob({ type: 'image/png' });
  } catch { return image; }
}

const READABLE = /^image\/(png|jpe?g|webp|bmp|gif)$|\.(png|jpe?g|webp|bmp|gif)$/i;

/** Pick the engine for these languages: the Devvy engine when it is running and has them, else this device. */
export async function pickEngine(ctx: RunContext, wanted: string[]): Promise<{ engine: OcrEngine; note?: string }> {
  const where = String(ctx.opt.engine ?? 'auto');
  const lang = wanted.join('+');
  if (where !== 'device') {
    const e = await engines.engine(ctx);
    if (e) {
      let missing = wanted.filter((l) => !e.languages.includes(l));
      if (missing.length && ctx.opt.download) { const ready = await readyLanguage(ctx, e.languages); e.languages = ready.installed; missing = []; }
      if (!missing.length) return { engine: e };
      if (where === 'engine' || !wanted.every((l) => l === 'eng')) {
        throw new Error(`Tesseract on the Devvy engine has no data for ${missing.map(languageName).join(', ')}. Download ${missing.length === 1 ? 'it' : 'them'} in OCR Languages, then run again.`);
      }
    } else if (where === 'engine') throw new Error('The Devvy engine is not running, or Tesseract is not installed on it. Start the desktop app, or choose "This device".');
  }
  return { engine: await engines.device(lang) };
}

/** Run Image to text on the files of `ctx`. */
export async function imageToText(ctx: RunContext, wanted: string[]): Promise<Output> {
  const files = ctx.files.file ?? [];
  if (!files.length) throw new Idle();
  const bad = files.filter((f) => !READABLE.test(f.type) && !READABLE.test(f.name));
  if (bad.length === files.length) throw new Error(`${bad.length === 1 ? `"${bad[0].name}" is` : 'These files are'} not a picture this tool can read. Use PNG, JPEG, WebP, BMP or GIF (convert HEIC and TIFF first with Image Converter).`);
  const { engine } = await pickEngine(ctx, wanted);
  const lang = wanted.join('+');
  const psm = Number(ctx.opt.psm ?? 3) || 3;
  const keepLayout = !!ctx.opt.layout, wantTable = !!ctx.opt.table, wantPdf = !!ctx.opt.pdf;
  const texts: string[] = [], tableRows: string[][] = [], pdfs: Uint8Array[] = [], perFile: (string | number)[][] = [];
  let words = 0;
  for (const f of files) {
    ctx.signal.throwIfAborted();
    if (bad.includes(f)) { perFile.push([f.name, 'Skipped: not a PNG, JPEG, WebP, BMP or GIF picture', 0, '']); continue; }
    const r = await engine.recognise(await prepare(f), { lang, psm, pdf: wantPdf }, ctx.signal);
    const ws = parseTsv(r.tsv);
    const text = keepLayout && ws.length ? layoutText(ws) : tidy(r.text);
    words += ws.length || (text.match(/\S+/g)?.length ?? 0);
    texts.push(files.length > 1 ? `--- ${f.name} ---\n${text}` : text);
    if (wantTable) for (const row of wordsToTable(ws)) tableRows.push(files.length > 1 ? [f.name, ...row] : row);
    if (r.pdf) pdfs.push(r.pdf);
    const conf = ws.length ? Math.round(ws.reduce((n, w) => n + Math.max(0, w.conf), 0) / ws.length) : null;
    perFile.push([f.name, 'Read', ws.length || (text.match(/\S+/g)?.length ?? 0), conf === null ? '' : `${conf}%`]);
  }
  const base = files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : 'images';
  const parts: { title: string; output: Output }[] = [{ title: 'Text', output: { kind: 'code', value: texts.join('\n\n'), filename: `${base}.txt` } }];
  if (wantTable) {
    const width = Math.max(1, ...tableRows.map((r) => r.length));
    const cols = Array.from({ length: width }, (_, i) => (files.length > 1 ? (i === 0 ? 'File' : `Column ${i}`) : `Column ${i + 1}`));
    parts.push({ title: 'Table', output: { kind: 'table', columns: cols, rows: tableRows.map((r) => [...r, ...new Array(width - r.length).fill('')]), filename: `${base}.csv` } });
  }
  if (wantPdf && pdfs.length) parts.push({ title: 'PDF', output: { kind: 'files', files: [{ blob: new Blob([(await mergePdfs(pdfs)) as BlobPart], { type: 'application/pdf' }), filename: `${base}-searchable.pdf` }] } });
  const notes: KvRow[] = [
    { label: 'Words', value: words.toLocaleString('en-US') },
    { label: lang.includes('+') ? 'Languages' : 'Language', value: wanted.map(languageName).join(', ') },
    { label: 'Read by', value: engine.kind === 'engine' ? 'Tesseract on the Devvy engine' : 'Tesseract on this device', hint: engine.kind === 'device' ? 'Nothing was uploaded.' : 'The pictures were sent to the Devvy engine on this computer.' },
  ];
  if (files.length > 1) parts.push({ title: 'Files', output: { kind: 'table', columns: ['File', 'Result', 'Words', 'Confidence'], rows: perFile, filename: 'image-to-text.csv' } });
  parts.push({ title: 'Notes', output: { kind: 'kv', rows: notes } });
  return { kind: 'multi', parts };
}

/** One PDF from several one-page searchable PDFs, in order. */
export async function mergePdfs(pdfs: Uint8Array[]): Promise<Uint8Array> {
  if (pdfs.length === 1) return pdfs[0];
  const { PDFDocument } = await import('pdf-lib');
  const out = await PDFDocument.create();
  for (const b of pdfs) { const src = await PDFDocument.load(b); for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p); }
  return out.save();
}
