/**
 * Join two tables by a key column, as VLOOKUP / XLOOKUP or Power Query's Merge would: inner, left, right, full outer,
 * and the two anti joins (rows of one file with no match in the other). Runs on the device.
 */
import { columnIndex, parseCsv, type Table } from './_csv';

export type JoinKind = 'inner' | 'left' | 'right' | 'full' | 'left-anti' | 'right-anti';
export const JOIN_KINDS: { value: JoinKind; label: string }[] = [
  { value: 'left', label: 'Left: every row of A, with B’s columns where the key matches (VLOOKUP)' },
  { value: 'inner', label: 'Inner: only rows whose key is in both files' },
  { value: 'full', label: 'Full: every row of both files' },
  { value: 'right', label: 'Right: every row of B, with A’s columns where the key matches' },
  { value: 'left-anti', label: 'Only in A: rows of A whose key is not in B' },
  { value: 'right-anti', label: 'Only in B: rows of B whose key is not in A' },
];

export interface JoinOptions {
  kind?: JoinKind;
  /** Key column in A and in B, by name or 1-based number. Several columns are separated by commas and must be given in the same order. */
  keyA: string; keyB?: string;
  /** Columns of B to bring across (names or numbers, comma-separated). Empty brings every column except B's key. */
  columnsB?: string;
  ignoreCase?: boolean;
  trim?: boolean;
  /** When a key appears several times in B: every match (as SQL does) or only the first (as VLOOKUP does). */
  duplicates?: 'all' | 'first';
}

export interface JoinResult {
  table: Table;
  stats: { rowsA: number; rowsB: number; matchedA: number; unmatchedA: number; unmatchedB: number; duplicateKeysB: number; rows: number };
}

const refs = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function joinTables(a: Table, b: Table, o: JoinOptions): JoinResult {
  const kind = o.kind ?? 'left';
  const ka = refs(o.keyA).map((r) => columnIndex(a, r));
  const kb = refs(o.keyB?.trim() ? o.keyB : o.keyA).map((r) => columnIndex(b, r));
  if (!ka.length) throw new Error('Name the key column of file A.');
  if (ka.length !== kb.length) throw new Error(`File A has ${ka.length} key columns and file B ${kb.length}. Name the same number in each.`);
  const trim = o.trim !== false;
  const keyOf = (r: string[], cols: number[]) => cols.map((i) => { let v = r[i] ?? ''; if (trim) v = v.trim(); if (o.ignoreCase) v = v.toLowerCase(); return v; }).join('\u0001');
  const bCols = o.columnsB?.trim() ? refs(o.columnsB).map((r) => columnIndex(b, r)) : b.columns.map((_, i) => i).filter((i) => !kb.includes(i));

  const index = new Map<string, number[]>();
  b.rows.forEach((r, i) => { const k = keyOf(r, kb); const l = index.get(k); if (l) l.push(i); else index.set(k, [i]); });
  const duplicateKeysB = [...index.values()].filter((l) => l.length > 1).length;

  // Column names: A's columns, then B's chosen columns; a clash gets B's file label so no two columns share a name.
  const taken = new Set(a.columns.map((c) => c.toLowerCase()));
  const bNames = bCols.map((i) => { let n = b.columns[i]; if (taken.has(n.toLowerCase())) n = `${n} (B)`; taken.add(n.toLowerCase()); return n; });
  const blankA = a.columns.map(() => ''), blankB = bCols.map(() => '');
  const pickB = (r: string[]) => bCols.map((i) => r[i] ?? '');

  const rows: string[][] = [];
  const usedB = new Set<number>();
  let matchedA = 0;
  if (kind === 'right-anti') {
    const keysA = new Set(a.rows.map((r) => keyOf(r, ka)));
    const rowsB = b.rows.filter((r) => !keysA.has(keyOf(r, kb)));
    const unmatchedA = a.rows.filter((r) => !index.has(keyOf(r, ka))).length;
    return { table: { columns: b.columns, rows: rowsB }, stats: { rowsA: a.rows.length, rowsB: b.rows.length, matchedA: a.rows.length - unmatchedA, unmatchedA, unmatchedB: rowsB.length, duplicateKeysB, rows: rowsB.length } };
  }
  const antiRows: string[][] = [];
  for (const r of a.rows) {
    const hits = index.get(keyOf(r, ka));
    if (hits) {
      matchedA++;
      if (kind === 'left-anti') continue;
      for (const j of o.duplicates === 'first' ? hits.slice(0, 1) : hits) { usedB.add(j); rows.push([...r, ...pickB(b.rows[j])]); }
      if (o.duplicates === 'first') hits.forEach((j) => usedB.add(j));
    } else if (kind === 'left' || kind === 'full') rows.push([...r, ...blankB]);
    else if (kind === 'left-anti') antiRows.push(r);
  }
  const unmatchedB = b.rows.filter((_, j) => !usedB.has(j));
  if (kind === 'right' || kind === 'full') {
    for (const r of unmatchedB) {
      // B's key values go into A's key columns, so the joined key column is never empty.
      const left = [...blankA];
      ka.forEach((ai, n) => { left[ai] = r[kb[n]] ?? ''; });
      rows.push([...left, ...pickB(r)]);
    }
  }
  const stats = { rowsA: a.rows.length, rowsB: b.rows.length, matchedA, unmatchedA: a.rows.length - matchedA, unmatchedB: unmatchedB.length, duplicateKeysB, rows: 0 };
  if (kind === 'left-anti') return { table: { columns: a.columns, rows: antiRows }, stats: { ...stats, rows: antiRows.length } };
  return { table: { columns: [...a.columns, ...bNames], rows }, stats: { ...stats, rows: rows.length } };
}

const isSheet = (name: string) => /\.(xlsx|xlsm|xls|ods)$/i.test(name);

/** A CSV, TSV or spreadsheet file (first sheet, or the named one) as a table of text. */
export async function readTableFile(f: File, sheet?: string): Promise<Table> {
  if (!isSheet(f.name)) return parseCsv(await f.text());
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array', cellDates: true });
  const name = sheet?.trim() ? (wb.SheetNames.find((s) => s.toLowerCase() === sheet.trim().toLowerCase()) ?? wb.SheetNames[Number(sheet) - 1]) : wb.SheetNames[0];
  if (!name || !wb.Sheets[name]) throw new Error(`${f.name} has no sheet called "${sheet}". Its sheets are: ${wb.SheetNames.join(', ')}.`);
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false, dateNF: 'yyyy-mm-dd' });
  const width = Math.max(0, ...aoa.map((r) => r.length));
  const cell = (v: unknown) => (v == null ? '' : String(v));
  const head = (aoa[0] ?? []).map(cell);
  const columns = Array.from({ length: width }, (_, i) => head[i]?.trim() || `Column ${i + 1}`);
  return { columns, rows: aoa.slice(1).map((r) => Array.from({ length: width }, (_, i) => cell(r[i]))) };
}
