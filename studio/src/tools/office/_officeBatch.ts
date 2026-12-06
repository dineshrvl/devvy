/** Many Office files to PDF, one after another, with progress. */
import type { ApiClient } from '~/platform/api';

export type BatchKind = 'word' | 'excel' | 'powerpoint';
export function batchKind(name: string): BatchKind | null {
  if (/\.(docx|docm)$/i.test(name)) return 'word';
  if (/\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/i.test(name)) return 'excel';
  if (/\.(pptx|pptm)$/i.test(name)) return 'powerpoint';
  return null;
}
export const BATCH_ACCEPT = '.docx,.docm,.xlsx,.xlsm,.xlsb,.xls,.ods,.csv,.tsv,.pptx,.pptm';
export interface BatchItem { file: File; status: 'queued' | 'working' | 'done' | 'failed' | 'skipped'; note?: string; blob?: Blob; outName?: string; ms?: number }

export async function convertOne(file: File, api: ApiClient, signal: AbortSignal): Promise<{ blob: Blob; engine: string }> {
  const kind = batchKind(file.name);
  if (kind === 'word') return (await import('./_wordPdf')).docxToPdfBlob(file, api, signal);
  if (kind === 'powerpoint') return (await import('./_pptxPdf')).pptxToPdfBlob(file, api, signal);
  if (kind === 'excel') return (await import('./_excelPdf')).xlsxToPdfBlob(file, api, signal);
  throw new Error('Not a Word, Excel or PowerPoint file. Older .doc, .ppt and .rtf files need to be saved in the current format first.');
}

/** Output names, made unique when two inputs share a base name (report.docx and report.xlsx). */
export function outNames(files: File[]): string[] {
  const seen = new Map<string, number>();
  const bases = files.map((f) => f.name.replace(/\.[^.]+$/, ''));
  const clash = new Set(bases.filter((b, i) => bases.findIndex((x) => x.toLowerCase() === b.toLowerCase()) !== i).map((b) => b.toLowerCase()));
  return files.map((f, i) => {
    const base = clash.has(bases[i].toLowerCase()) ? `${bases[i]}-${f.name.split('.').pop()!.toLowerCase()}` : bases[i];
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return `${base}${n > 1 ? `-${n}` : ''}.pdf`;
  });
}

/** Convert every queued item in order. `onChange` is called after each status change with the item's index. */
export async function runBatch(items: BatchItem[], api: ApiClient, signal: AbortSignal, onChange: (index: number, item: BatchItem) => void, convert = convertOne): Promise<void> {
  const names = outNames(items.map((i) => i.file));
  for (let i = 0; i < items.length; i++) {
    if (signal.aborted) return;
    const it = items[i];
    if (it.status === 'done') continue;
    if (!batchKind(it.file.name)) { items[i] = { ...it, status: 'skipped', note: 'Not a .docx, .xlsx or .pptx file' }; onChange(i, items[i]); continue; }
    items[i] = { ...it, status: 'working', note: undefined };
    onChange(i, items[i]);
    const t0 = Date.now();
    try {
      const r = await convert(it.file, api, signal);
      items[i] = { ...it, status: 'done', blob: r.blob, outName: names[i], note: r.engine, ms: Date.now() - t0 };
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || signal.aborted) { items[i] = { ...it, status: 'queued' }; onChange(i, items[i]); return; }
      items[i] = { ...it, status: 'failed', note: (e as Error).message || 'Conversion failed' };
    }
    onChange(i, items[i]);
  }
}
