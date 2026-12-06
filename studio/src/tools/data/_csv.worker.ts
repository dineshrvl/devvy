/** Parses CSV off the main thread with Papa Parse, streaming rows back in batches so a very large file never blocks the page. */
import Papa from 'papaparse';

interface Job { id: number; source: File | string; delimiter: string; keepEmptyRows: boolean; chunkSize: number }
const scope = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage(m: unknown): void };

/** UTF-16 files (common from Excel "Unicode text") are named by their byte-order mark; everything else is read as UTF-8. */
async function encodingOf(f: File): Promise<string> {
  const b = new Uint8Array(await f.slice(0, 2).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf-16le';
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf-16be';
  return 'utf-8';
}

scope.onmessage = async (e) => {
  const { id, source, delimiter, keepEmptyRows, chunkSize } = e.data;
  let seen = 0, found = '';
  try {
    const encoding = typeof source === 'string' ? undefined : await encodingOf(source);
    Papa.parse<string[]>(source as any, {
      delimiter, header: false, skipEmptyLines: keepEmptyRows ? false : 'greedy', chunkSize, encoding,
      chunk: (res) => {
        found = found || res.meta.delimiter;
        const errors = res.errors.filter((x) => x.code !== 'UndetectableDelimiter').map((x) => ({ row: seen + (x.row ?? 0) + 1, message: x.message }));
        seen += res.data.length;
        scope.postMessage({ id, type: 'rows', rows: res.data, cursor: res.meta.cursor, errors });
      },
      complete: () => scope.postMessage({ id, type: 'done', delimiter: found || ',' }),
      error: (err: Error) => scope.postMessage({ id, type: 'error', message: err.message }),
    });
  } catch (err) {
    scope.postMessage({ id, type: 'error', message: (err as Error).message });
  }
};
