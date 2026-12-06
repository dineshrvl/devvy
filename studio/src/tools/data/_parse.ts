/** CSV parsing off the main thread. Falls back to the in-page parser where Web Workers are not available. */
import { buildParsed, DELIMITERS, parseCsv, type Parsed, type ParseOptions } from './_csv';

export interface StreamOptions extends ParseOptions {
  signal?: AbortSignal;
  /** Called with each batch of raw rows (the header row is part of the first batch) and the share of the input read so far. */
  onRows?: (rows: string[][], progress: number) => void;
  onProgress?: (progress: number, rows: number) => void;
}
const abortError = () => { const e = new Error('Cancelled'); e.name = 'AbortError'; return e; };
export const canUseWorker = () => typeof Worker !== 'undefined' && typeof window !== 'undefined' && !(import.meta as any).env?.VITEST;
/** Below this size the in-page parser finishes within a frame or two, so a worker round trip is not worth it. */
export const WORKER_THRESHOLD = 200_000;

let nextId = 1;
/** Stream raw rows from a file or text through the worker. Resolves with the separator that was found and any parser messages. */
export function streamCsv(source: File | string, o: StreamOptions = {}): Promise<{ delimiter: string; errors: Parsed['errors'] }> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(abortError());
    const worker = new Worker(new URL('./_csv.worker.ts', import.meta.url), { type: 'module' });
    const id = nextId++;
    const total = typeof source === 'string' ? source.length : source.size;
    const errors: Parsed['errors'] = [];
    const stop = () => { worker.terminate(); o.signal?.removeEventListener('abort', onAbort); };
    const onAbort = () => { stop(); reject(abortError()); };
    o.signal?.addEventListener('abort', onAbort);
    worker.onerror = (e) => { stop(); reject(new Error(e.message || 'The file could not be read.')); };
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'rows') {
        for (const x of m.errors) if (errors.length < 1000) errors.push(x);
        o.onRows?.(m.rows, total ? Math.min(1, m.cursor / total) : 1);
      } else if (m.type === 'done') { stop(); resolve({ delimiter: m.delimiter, errors }); }
      else { stop(); reject(new Error(m.message || 'The file could not be read.')); }
    };
    const delimiter = o.delimiter && o.delimiter !== 'auto' ? DELIMITERS[o.delimiter] ?? o.delimiter : '';
    worker.postMessage({ id, source, delimiter, keepEmptyRows: !!o.keepEmptyRows, chunkSize: 2 * 1024 * 1024 });
  });
}

/** Parse a file or text. Large inputs are parsed in a worker; the result is the same as `parseCsv`. */
export async function parseCsvAsync(source: File | string, o: StreamOptions = {}): Promise<Parsed> {
  const size = typeof source === 'string' ? source.length : source.size;
  if (!canUseWorker() || size < WORKER_THRESHOLD) {
    const t = typeof source === 'string' ? source : await source.text();
    return parseCsv(t, o);
  }
  const data: string[][] = [];
  const { delimiter, errors } = await streamCsv(source, {
    ...o,
    onRows: (rows, progress) => { for (const r of rows) data.push(r); o.onProgress?.(progress, data.length); },
  });
  // The in-page parser ignores one trailing line break; match it when empty rows are kept.
  if (o.keepEmptyRows && data.length && data[data.length - 1].length === 1 && data[data.length - 1][0] === '') data.pop();
  if (data.length && data[0].length && data[0][0].charCodeAt(0) === 0xfeff) data[0][0] = data[0][0].slice(1);
  return buildParsed(data, delimiter, errors, o);
}
