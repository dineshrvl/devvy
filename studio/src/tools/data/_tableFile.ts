/**
 * Read a data file into a table of text cells: CSV, TSV, Excel, JSON (an array of objects or arrays)
 * and JSON Lines. Used by the Data Profiler (in its worker) and by SQL on Files for Excel sheets.
 * Parquet is binary and needs a Parquet reader: the Data Profiler says so, and DataFrame Studio and
 * SQL on Files read it with pandas or DuckDB.
 */
import { jsonToTable, parseCsv, type Table } from './_csv';
import { readTableFile } from './_join';
import { jsonLinesToRecords } from './_profile';

export const DATA_EXTENSIONS = ['.csv', '.tsv', '.txt', '.xlsx', '.xlsm', '.xls', '.ods', '.json', '.jsonl', '.ndjson', '.parquet'];
export const DATA_ACCEPT = DATA_EXTENSIONS.join(',');

export type DataFormat = 'csv' | 'tsv' | 'excel' | 'json' | 'jsonl' | 'parquet' | 'unknown';
export function formatOf(name: string): DataFormat {
  const n = name.toLowerCase();
  if (/\.(csv|txt)$/.test(n)) return 'csv';
  if (n.endsWith('.tsv')) return 'tsv';
  if (/\.(xlsx|xlsm|xls|ods)$/.test(n)) return 'excel';
  if (n.endsWith('.json')) return 'json';
  if (/\.(jsonl|ndjson)$/.test(n)) return 'jsonl';
  if (n.endsWith('.parquet')) return 'parquet';
  return 'unknown';
}

export const PARQUET_HERE = 'Parquet files are binary: open this one in DataFrame Studio or SQL on Files, which read Parquet, and export it as CSV to profile it here.';

/** A table from text: JSON or JSON Lines when it looks like it, else CSV (the separator is detected). */
export function tableFromText(text: string): Table {
  const s = text.trimStart();
  if (s.startsWith('[') || s.startsWith('{')) {
    try { return jsonToTable(JSON.parse(s), { flatten: true }); } catch { /* not one JSON value */ }
    if (s.startsWith('{')) return jsonToTable(jsonLinesToRecords(s), { flatten: true });
  }
  return parseCsv(text);
}

export async function tableFromFile(f: File, sheet?: string): Promise<Table> {
  switch (formatOf(f.name)) {
    case 'excel': return readTableFile(f, sheet);
    case 'json': return jsonToTable(JSON.parse(await f.text()), { flatten: true });
    case 'jsonl': return jsonToTable(jsonLinesToRecords(await f.text()), { flatten: true });
    case 'parquet': throw new Error(PARQUET_HERE);
    case 'tsv': return parseCsv(await f.text(), { delimiter: '\t' });
    default: return tableFromText(await f.text());
  }
}
