/**
 * What a bulk run gives back: the sheet as CSV or Excel, the files as a ZIP written a file at a time, and the
 * PDFs and pictures as one combined PDF. Everything is made on this device.
 */
import { toCsv } from '~/lib/util';

export interface SheetData { name: string; columns: string[]; rows: string[][] }

/** CSV with a byte order mark, so Excel opens accented names and symbols correctly. */
export const csvBlob = (s: Pick<SheetData, 'columns' | 'rows'>) => new Blob(['﻿', toCsv(s.columns, s.rows)], { type: 'text/csv;charset=utf-8' });

/** An .xlsx with one sheet each. Every value stays text, as it was read, so codes with leading zeros survive. */
export async function xlsxBlob(sheets: SheetData[]): Promise<Blob> {
  const X = await import('xlsx');
  const wb = X.utils.book_new();
  for (const s of sheets) {
    // A cell holds at most 32,767 characters in Excel.
    const ws = X.utils.aoa_to_sheet([s.columns, ...s.rows.map((r) => r.map((v) => (v.length > 32_767 ? `${v.slice(0, 32_760)}…` : v)))]);
    ws['!cols'] = s.columns.map((c, i) => ({ wch: Math.min(60, Math.max(c.length, ...s.rows.slice(0, 200).map((r) => (r[i] ?? '').length)) + 2) }));
    if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] };
    X.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const out = X.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Formats that are compressed already: stored as they are, which is faster and no bigger. */
const STORED = /\.(png|jpe?g|gif|webp|avif|jxl|heic|mp4|m4a|mp3|ogg|opus|webm|mov|mkv|zip|docx|xlsx|pptx|odt|ods|gz|7z|pdf|ico)$/i;

/**
 * A ZIP of many files, one at a time: each file is read, compressed (text) or stored (pictures, PDFs, media),
 * handed to the archive and let go. The archive is collected in pieces of a few megabytes, which the browser
 * can keep outside the page's memory.
 */
export async function zipBlob(entries: { name: string; blob: Blob }[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Blob> {
  const { Zip, ZipDeflate, ZipPassThrough } = await import('fflate');
  const pieces: Blob[] = [];
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  const flush = () => { if (pending.length) { pieces.push(new Blob(pending as BlobPart[])); pending = []; pendingBytes = 0; } };
  let fail: Error | null = null;
  let finished!: () => void;
  const done = new Promise<void>((resolve) => { finished = resolve; });
  const zip = new Zip((err, chunk, final) => {
    if (err) { fail = err; finished(); return; }
    pending.push(chunk);
    pendingBytes += chunk.length;
    if (pendingBytes > 8 * 1024 * 1024) flush();
    if (final) { flush(); finished(); }
  });
  let i = 0;
  for (const e of entries) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const file = STORED.test(e.name) ? new ZipPassThrough(e.name) : new ZipDeflate(e.name, { level: 6 });
    zip.add(file);
    // Large files go in slices, so one big video does not need a second copy in memory.
    const step = 4 * 1024 * 1024;
    if (e.blob.size === 0) file.push(new Uint8Array(0), true);
    for (let at = 0; at < e.blob.size; at += step) {
      const part = new Uint8Array(await e.blob.slice(at, at + step).arrayBuffer());
      file.push(part, at + step >= e.blob.size);
    }
    onProgress?.(++i, entries.length);
    if (fail) throw fail;
  }
  zip.end();
  await done;
  if (fail) throw fail;
  return new Blob(pieces, { type: 'application/zip' });
}

/**
 * One PDF of every PDF and picture, in order: PDF pages are copied, PNG and JPEG pictures each get a page of their
 * size, and other pictures (WebP, AVIF, SVG) are drawn to PNG first. Other files are left out and counted.
 */
export async function combinedPdf(files: { name: string; blob: Blob }[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ blob: Blob; skipped: number; pages: number }> {
  const { PDFDocument } = await import('pdf-lib');
  const out = await PDFDocument.create();
  let skipped = 0, i = 0;
  for (const f of files) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const name = f.name.toLowerCase();
    try {
      if (name.endsWith('.pdf')) {
        const src = await PDFDocument.load(new Uint8Array(await f.blob.arrayBuffer()), { ignoreEncryption: false });
        for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
      } else if (/\.(png|jpe?g|webp|avif|gif|bmp|svg)$/.test(name)) {
        const isJpg = /\.jpe?g$/.test(name);
        const bytes = /\.(png|jpe?g)$/.test(name) ? new Uint8Array(await f.blob.arrayBuffer()) : await toPng(f.blob);
        const img = isJpg ? await out.embedJpg(bytes) : await out.embedPng(bytes);
        // 96 pictures per inch, the size a browser shows them at.
        const w = img.width * 0.75, h = img.height * 0.75;
        out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
      } else skipped++;
    } catch { skipped++; }
    onProgress?.(++i, files.length);
  }
  if (!out.getPageCount()) throw new Error('None of the results is a PDF or a picture, so there is nothing to combine.');
  const bytes = await out.save();
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), skipped, pages: out.getPageCount() };
}

async function toPng(blob: Blob): Promise<Uint8Array> {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}
