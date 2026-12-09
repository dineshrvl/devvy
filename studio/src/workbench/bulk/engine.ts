/**
 * Bulk mode without the screen: read a sheet or a list into rows, map its columns to a mode's inputs and
 * options, run the mode's own `run` once per row or file (core/runner.ts, so {{variables}}, secrets and
 * errors behave as in a single run), take each result apart into columns and files, and name the files.
 * Loaded with the Bulk screen only (BulkView.tsx), never in app-main.
 */
import type { BulkPlan } from '~/core/bulk';
import { runMode } from '~/core/runner';
import type { Mode, OptionSpec, OptValues, Output } from '~/core/types';
import type { Variable } from '~/core/variables';
import type { ApiClient } from '~/platform/api';
import { EXT, toCsv } from '~/lib/util';
import { cell, columnKey, fillRow, formatDate, parseDate, safeFileName, templateFields, uniqueNames, type Row } from '~/tools/_shared/rows';

// ---- settings ------------------------------------------------------------------------------------

/** Where a field's value comes from for each row: a column, or a template of columns. Absent: the same value for every row (the tool's own option). */
export type Source = { col: string } | { tpl: string };

/** Saved with the tab (tab.values[bulkKey(mode.id)].opt), like the tool's options. */
export interface BulkSettings {
  on?: boolean;
  source?: 'rows' | 'files';
  /** By input or option id. null: chosen to be the same for every row (no automatic matching). */
  map?: Record<string, Source | null>;
  /** File names: {column}, {column|filter}, {n}, {file} (the input file's name without its extension). */
  name?: string;
  /** Parts and result columns to keep. Unset: the tool's defaults. */
  keep?: string[] | null;
  header?: 'auto' | 'yes' | 'no';
  sheet?: string;
  combine?: boolean;
}

/** A field a row can fill: a text input of the mode, or one of its options. */
export interface Target { id: string; label: string; kind: 'code' | OptionSpec['kind']; spec?: OptionSpec }

export function targetsOf(mode: Mode): Target[] {
  const out: Target[] = [];
  for (const i of mode.inputs ?? []) if (i.kind === 'code') out.push({ id: i.id, label: i.label ?? 'Input', kind: 'code' });
  for (const o of mode.options ?? []) out.push({ id: o.id, label: o.label, kind: o.kind, spec: o });
  return out;
}

const keysOf = (t: Target): string[] => {
  const keys = [t.id, t.label, t.label.replace(/\([^)]*\)/g, ''), ...[...t.label.matchAll(/\(([^)]+)\)/g)].map((m) => m[1])];
  return [...new Set(keys.map(columnKey).filter(Boolean))];
};

/**
 * Match columns to fields by name ("Amount", "amount", "Interest rate (%)" all find the option `amount` or the
 * label "Interest rate"). The plan's main field takes the first column left over, so a one-column list just works.
 */
export function autoMap(mode: Mode, plan: BulkPlan, columns: string[], saved: Record<string, Source | null> = {}): Record<string, Source | null> {
  const out: Record<string, Source | null> = {};
  const used = new Set<string>();
  const targets = targetsOf(mode);
  for (const t of targets) {
    if (t.id in saved) {
      const s = saved[t.id];
      // A saved column that is not in this sheet falls back to matching again.
      if (s && 'col' in s && !columns.includes(s.col)) continue;
      out[t.id] = s;
      if (s && 'col' in s) used.add(s.col);
    }
  }
  for (const t of targets) {
    if (t.id in out) continue;
    const keys = keysOf(t);
    const col = columns.find((c) => !used.has(c) && keys.includes(columnKey(c)));
    if (col) { out[t.id] = { col }; used.add(col); }
  }
  const main = plan.target && targets.find((t) => t.id === plan.target);
  if (main && !(main.id in out)) {
    const col = columns.find((c) => !used.has(c));
    if (col) out[main.id] = { col };
  }
  return out;
}

// ---- reading rows ----------------------------------------------------------------------------------

export interface Sheet { columns: string[]; rows: Row[]; sheets: string[]; sheet: string; header: boolean; detected: boolean; note: string }

const SPREADSHEET = /\.(xlsx|xlsm|xlsb|xls|ods)$/i;
export const SHEET_ACCEPT = '.csv,.tsv,.txt,.tab,.xlsx,.xlsm,.xlsb,.xls,.ods,.json,text/csv,text/plain';
const COMMON_HEADERS = ['name', 'email', 'id', 'value', 'text', 'url', 'link', 'code', 'phone', 'number', 'amount', 'date', 'title', 'sku', 'iban', 'gstin', 'pan',
  'ifsc', 'bic', 'swift', 'vat', 'content', 'input', 'file', 'filename', 'description', 'price', 'qty', 'quantity', 'mobile', 'company', 'first', 'last'];

const numeric = (s: string) => /^[-+]?[\d\s,._]*\d([.,]\d+)?%?$/.test(s.trim());
const wordy = (s: string) => s.length <= 40 && !/@|:\/\//.test(s) && /^[\p{L}_#][\p{L}\p{N} _\-./()#%&'?]*$/u.test(s);

/**
 * Is the first row a header? Yes when it names one of the tool's fields or a common column ("email", "amount"),
 * or every cell is a short label and the columns below are not labels too; no for a plain list of values.
 */
export function detectHeader(grid: string[][], hints: string[] = []): boolean {
  if (grid.length < 2) return false;
  const first = grid[0].map((c) => String(c ?? '').trim());
  const named = first.filter(Boolean);
  if (!named.length || !named.every(wordy)) return false;
  if (new Set(named.map(columnKey)).size < named.length) return false;
  const known = new Set([...hints, ...COMMON_HEADERS].map(columnKey));
  if (named.some((c) => known.has(columnKey(c)))) return true;
  const body = grid.slice(1, 200);
  // A label over a column of numbers or dates is a header; a label that recurs in its own column is data.
  let votes = 0;
  first.forEach((h, i) => {
    if (!h) return;
    const col = body.map((r) => String(r[i] ?? '').trim()).filter(Boolean);
    if (!col.length) return;
    if (col.some((v) => columnKey(v) === columnKey(h))) votes -= 2;
    else if (col.filter((v) => numeric(v) || parseDate(v)).length >= col.length * 0.8) votes += 2;
    else if (first.length > 1) votes += 1;
  });
  return votes > 0;
}

/** Split pasted text: tab-separated when it has tabs (copied from a sheet), CSV when every line has the same commas, else one value per line. */
export async function splitPasted(text: string): Promise<string[][]> {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return [];
  if (lines.some((l) => l.includes('\t'))) return lines.map((l) => l.split('\t'));
  const commas = (l: string) => (l.match(/,/g) ?? []).length;
  const full = lines.filter((l) => l.trim());
  if (full.length > 1 && commas(full[0]) > 0 && full.every((l) => commas(l) === commas(full[0])) || /"/.test(text) && commas(full[0]) > 0) {
    const { default: Papa } = await import('papaparse');
    return Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' }).data;
  }
  return lines.map((l) => [l]);
}

/** The grid of a file: every cell as the text shown in it. */
export async function readGrid(file: File, sheet?: string): Promise<{ grid: string[][]; sheets: string[]; sheet: string; objects?: Row[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.json$/i.test(file.name)) {
    const { readData } = await import('~/tools/office/_mail');
    const d = await readData(file);
    return { grid: [], sheets: [], sheet: '', objects: d.rows };
  }
  if (SPREADSHEET.test(file.name)) {
    const X = await import('xlsx');
    const { withAstralCharacters } = await import('~/legacy/sheet/xml-chars');
    let wb: import('xlsx').WorkBook;
    try { wb = X.read(withAstralCharacters(bytes), { type: 'array', cellDates: true }); } catch { throw new Error('The spreadsheet could not be read.'); }
    const use = sheet && wb.SheetNames.includes(sheet) ? sheet : wb.SheetNames[0];
    // As displayed in the sheet (dates and amounts as formatted), the way a person reads the row.
    const grid = X.utils.sheet_to_json<string[]>(wb.Sheets[use], { header: 1, defval: '', raw: false, dateNF: 'yyyy-mm-dd', blankrows: false });
    return { grid: grid.map((r) => r.map((c) => String(c ?? ''))), sheets: wb.SheetNames, sheet: use };
  }
  const { decodeText } = await import('~/tools/office/_excel');
  const text = decodeText(bytes).replace(/^﻿/, '');
  if (/\.(tsv|tab)$/i.test(file.name)) return { grid: text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t')), sheets: [], sheet: '' };
  if (/\.txt$/i.test(file.name)) return { grid: await splitPasted(text), sheets: [], sheet: '' };
  const { default: Papa } = await import('papaparse');
  return { grid: Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' }).data, sheets: [], sheet: '' };
}

/** Rows of named values from a grid, with or without a header row (`auto` decides with detectHeader). */
export function gridToSheet(grid: string[][], header: 'auto' | 'yes' | 'no', hints: string[] = []): Pick<Sheet, 'columns' | 'rows' | 'header' | 'detected'> {
  const body = grid.filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
  const detected = detectHeader(body, hints);
  const has = header === 'auto' ? detected : header === 'yes';
  const width = body.reduce((m, r) => Math.max(m, r.length), 0);
  const seen = new Map<string, number>();
  const columns = Array.from({ length: width }, (_, i) => {
    const base = (has ? String(body[0]?.[i] ?? '').trim() : '') || (width === 1 && !has ? 'Value' : `Column ${i + 1}`);
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n > 1 ? `${base} ${n}` : base;
  });
  const rows = (has ? body.slice(1) : body).map((r) => Object.fromEntries(columns.map((c, i) => [c, String(r[i] ?? '')])) as Row);
  return { columns, rows, header: has, detected };
}

/** Read a data file or pasted text into rows. */
export async function readSheet(src: File | string, o: { sheet?: string; header?: 'auto' | 'yes' | 'no'; hints?: string[] } = {}): Promise<Sheet> {
  if (typeof src === 'string') {
    const grid = await splitPasted(src);
    return { ...gridToSheet(grid, o.header ?? 'auto', o.hints), sheets: [], sheet: '', note: '' };
  }
  const g = await readGrid(src, o.sheet);
  if (g.objects) {
    const columns: string[] = [];
    for (const r of g.objects.slice(0, 500)) for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
    const rows = g.objects.map((r) => Object.fromEntries(columns.map((c) => [c, r[c] == null ? '' : typeof r[c] === 'object' ? JSON.stringify(r[c]) : String(r[c])])) as Row);
    return { columns, rows, sheets: [], sheet: '', header: true, detected: true, note: '' };
  }
  return { ...gridToSheet(g.grid, o.header ?? 'auto', o.hints), sheets: g.sheets, sheet: g.sheet, note: '' };
}

// ---- one item's values -----------------------------------------------------------------------------

/** One unit of work: a row (numbered from 1) or a file. */
export interface Item { n: number; row?: Row; file?: File }

const TRUE = /^(1|true|yes|y|on|x|✓|✔)$/i, FALSE = /^(0|false|no|n|off|-)?$/i;

/** A cell's text as the option's value: numbers, yes/no, a choice by value or label, dates. Throws a message naming the problem. */
export function coerce(t: Target, raw: string): unknown {
  const v = raw.trim();
  const spec = t.spec;
  if (!spec) return raw;
  switch (spec.kind) {
    case 'number': case 'range': {
      const clean = v.replace(/[\s_]/g, '').replace(/^(-?)[^\d.,-]+/, '$1').replace(/%$/, '');
      // "1,234.5" and "1.234,5": the last separator is the decimal one when the other comes first.
      const norm = /,\d{1,2}$/.test(clean) && clean.includes('.') ? clean.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(clean) || /,\d{3}/.test(clean) ? clean.replace(/,/g, '') : clean.replace(',', '.');
      const n = Number(norm);
      if (!norm || !Number.isFinite(n)) throw new Error(`${t.label}: "${raw}" is not a number.`);
      return n;
    }
    case 'toggle':
      if (TRUE.test(v)) return true;
      if (FALSE.test(v)) return false;
      throw new Error(`${t.label}: "${raw}" is not yes or no.`);
    case 'select': {
      const k = columnKey(v);
      const c = spec.choices.find((x) => x.value === v) ?? spec.choices.find((x) => columnKey(x.value) === k || columnKey(x.label) === k)
        ?? spec.choices.find((x) => columnKey(x.label).startsWith(k) && k.length >= 2);
      if (!c) throw new Error(`${t.label}: "${raw}" is not one of ${spec.choices.slice(0, 12).map((x) => x.label).join(', ')}${spec.choices.length > 12 ? '…' : ''}.`);
      return c.value;
    }
    case 'date': {
      if (spec.withTime) return v;
      const d = parseDate(v);
      if (!d) throw new Error(`${t.label}: "${raw}" is not a date. Write dates as 2026-03-12 or 12/03/2026.`);
      return formatDate(d, 'YYYY-MM-DD');
    }
    default: return raw;
  }
}

/** A value for a field from a row: its column or template. Undefined: the same for every row. */
export function sourced(s: Source | null | undefined, item: Item): string | undefined {
  if (!s || !item.row) return undefined;
  if ('col' in s) return cell(item.row, s.col) ?? '';
  return fillRow(s.tpl, item.row, item.n);
}

/**
 * The inputs, options and files for one run: the tool's own values (the same for every row) with the row's
 * columns over them, or with the file in the field that takes files. An empty cell keeps the tool's value for
 * an option, and leaves a text input empty (that row is then skipped as having nothing to do).
 */
export async function valuesFor(mode: Mode, plan: BulkPlan, map: Record<string, Source | null>, single: { input: Record<string, string>; opt: OptValues; files: Record<string, File[]> }, item: Item, source: 'rows' | 'files') {
  const input = { ...single.input };
  const opt: OptValues = { ...single.opt };
  const files: Record<string, File[]> = { ...single.files };
  if (source === 'files' && item.file) {
    const spec = (mode.inputs ?? []).find((i) => i.id === plan.target) ?? (mode.inputs ?? []).find((i) => i.kind === 'file') ?? (mode.inputs ?? []).find((i) => i.kind === 'code');
    if (!spec) throw new Error('This tool has no input for files.');
    if (spec.kind === 'file') files[spec.id] = [item.file];
    else {
      input[spec.id] = await item.file.text();
      // A code input with a file input next to it (CSV tools): the file stays out of the way of the text.
      for (const i of mode.inputs ?? []) if (i.kind === 'file') files[i.id] = [];
    }
    return { input, opt, files };
  }
  for (const t of targetsOf(mode)) {
    const raw = sourced(map[t.id], item);
    if (raw === undefined) continue;
    if (t.kind === 'code') { input[t.id] = raw; continue; }
    if (!raw.trim() && t.kind !== 'text') continue;
    opt[t.id] = coerce(t, raw);
  }
  // A row's text replaces anything typed in the single run; a file chosen there for that input would win over it.
  for (const i of mode.inputs ?? []) if (i.kind === 'file' && i.id !== plan.target && (mode.inputs ?? []).some((c) => c.kind === 'code' && map[c.id])) files[i.id] = [];
  return { input, opt, files };
}

// ---- results ---------------------------------------------------------------------------------------

export interface OutFile { part: string; name: string; blob: Blob }
export interface ItemResult {
  status: 'ok' | 'error' | 'skipped';
  message?: string;
  /** Text results by column name, in the order the tool gave them. */
  fields: [string, string][];
  files: OutFile[];
  ms: number;
}

/** Marks the parts of a headline result (a kv `hero`) that are renamed when the table is built. */
export const OUTCOME = '\u0001outcome', NOTE = '\u0001note';

/**
 * A run's output as text columns and files. Text becomes columns when items are rows, and files (named like
 * the input) when items are files; pictures, audio, video, PDFs and other files are always files; a table of
 * one row gives a column per cell and a longer one a CSV file.
 */
export function decompose(o: Output, textAs: 'column' | 'file'): { fields: [string, string][]; files: OutFile[] } {
  const fields: [string, string][] = [], files: OutFile[] = [];
  const have = new Set<string>();
  const field = (name: string, value: string, title?: string) => {
    let k = name;
    if (have.has(k) && title) k = `${title}: ${name}`;
    for (let i = 2; have.has(k); i++) k = `${name} ${i}`;
    have.add(k);
    fields.push([k, value]);
  };
  const walk = (x: Output, title: string | undefined, top: string | undefined) => {
    const part = top ?? title;
    switch (x.kind) {
      case 'code':
        if (textAs === 'file') files.push({ part: part ?? 'Result', name: x.filename ?? `output.${EXT[x.language ?? ''] ?? 'txt'}`, blob: new Blob([x.value], { type: 'text/plain' }) });
        else field(title ?? 'Result', x.value);
        return;
      case 'kv': {
        const [head, ...rest] = x.rows;
        if (x.hero && head) {
          const base = title ?? 'Result';
          field(base, head.value);
          field(base + OUTCOME, head.label);
          if (head.hint) field(base + NOTE, head.hint);
        }
        for (const r of x.hero ? rest : x.rows) field(r.label, r.value, title);
        return;
      }
      case 'table':
        if (x.rows.length === 1 && x.columns.length <= 40 && textAs === 'column') { x.columns.forEach((c, i) => field(c, String(x.rows[0][i] ?? ''), title)); return; }
        files.push({ part: part ?? 'Table', name: x.filename ?? 'table.csv', blob: new Blob([toCsv(x.columns, x.rows)], { type: 'text/csv' }) });
        if (textAs === 'column') field(`${title ?? 'Table'} (rows)`, String(x.rows.length));
        return;
      case 'image': case 'media':
        files.push({ part: part ?? (x.kind === 'image' ? 'Picture' : x.type === 'audio' ? 'Audio' : 'Video'), name: x.filename, blob: x.blob });
        return;
      case 'files':
        for (const f of x.files) files.push({ part: part ?? 'Files', name: f.filename, blob: f.blob });
        return;
      case 'html':
        if (textAs === 'file' || x.filename) files.push({ part: part ?? 'HTML', name: x.filename ?? 'output.html', blob: new Blob([x.source ?? x.html], { type: 'text/html' }) });
        else field(title ?? 'Result', x.source ?? x.html);
        return;
      case 'multi':
        for (const p of x.parts) walk(p.output, p.title, top ?? p.title);
    }
  };
  walk(o, undefined, undefined);
  return { fields, files };
}

/** Which files to keep: the parts named in `keep` when this output has any of them, else all (unless the choice was made by hand). */
export function keptFiles(files: OutFile[], keep: string[] | undefined, explicit: boolean): OutFile[] {
  if (!keep) return files;
  const hit = files.filter((f) => keep.includes(f.part));
  return hit.length || explicit ? hit : files;
}

/** Run one item through the mode. Never throws: a problem is that row's error. */
export async function runItem(o: {
  mode: Mode; plan: BulkPlan; map: Record<string, Source | null>; single: { input: Record<string, string>; opt: OptValues; files: Record<string, File[]> };
  item: Item; source: 'rows' | 'files'; vars: Variable[]; api: ApiClient; signal: AbortSignal; keep?: string[]; keepExplicit?: boolean;
}): Promise<ItemResult> {
  const t0 = performance.now();
  let values;
  try { values = await valuesFor(o.mode, o.plan, o.map, o.single, o.item, o.source); } catch (e) {
    return { status: 'error', message: (e as Error).message || String(e), fields: [], files: [], ms: performance.now() - t0 };
  }
  const r = await runMode(o.mode, values, o.vars, o.api, o.signal);
  const ms = performance.now() - t0;
  if (r.error) return { status: 'error', message: r.error, fields: [], files: [], ms };
  if (!r.output) return { status: 'skipped', message: r.idle || (o.signal.aborted ? 'Cancelled' : 'Nothing to do for this row'), fields: [], files: [], ms };
  const d = decompose(r.output, o.source === 'files' ? 'file' : 'column');
  return { status: 'ok', fields: d.fields, files: keptFiles(d.files, o.keep, !!o.keepExplicit), ms };
}

// ---- the batch --------------------------------------------------------------------------------------

const tick = typeof MessageChannel !== 'undefined'
  ? () => new Promise<void>((resolve) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); resolve(); }; ch.port2.postMessage(0); })
  : () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Runs items a few at a time, keeps every result, and can pause, resume, cancel and retry the failed ones.
 * The page stays responsive: the queue gives the browser a turn every few milliseconds.
 */
export class Batch {
  results: (ItemResult | undefined)[];
  state: 'idle' | 'running' | 'paused' | 'done' | 'cancelled' = 'idle';
  started = 0;
  finished = 0;
  private ac = new AbortController();
  private wake: (() => void) | null = null;

  constructor(readonly count: number, private readonly work: (index: number, signal: AbortSignal) => Promise<ItemResult>, private readonly concurrency = 4, private readonly onChange: () => void = () => undefined) {
    this.results = new Array(count);
  }

  get counts() {
    let ok = 0, error = 0, skipped = 0;
    for (const r of this.results) if (r) r.status === 'ok' ? ok++ : r.status === 'error' ? error++ : skipped++;
    return { ok, error, skipped, done: ok + error + skipped, total: this.count };
  }

  /** Run these items (all by default); finished ones are kept. */
  async run(indexes: number[] = Array.from({ length: this.count }, (_, i) => i)): Promise<void> {
    if (this.state === 'running' || this.state === 'paused') return;
    this.ac = new AbortController();
    this.state = 'running';
    this.started = performance.now();
    for (const i of indexes) this.results[i] = undefined;
    this.onChange();
    let next = 0;
    let last = performance.now();
    const worker = async () => {
      while (next < indexes.length) {
        if (this.state === 'paused') await new Promise<void>((r) => { this.wake = r; });
        if (this.ac.signal.aborted) return;
        const i = indexes[next++];
        let r: ItemResult;
        try { r = await this.work(i, this.ac.signal); } catch (e) { r = { status: 'error', message: (e as Error)?.message || String(e), fields: [], files: [], ms: 0 }; }
        if (this.ac.signal.aborted) return;
        this.results[i] = r;
        this.onChange();
        if (performance.now() - last > 12) { await tick(); last = performance.now(); }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(this.concurrency, indexes.length)) }, worker));
    this.finished = performance.now();
    if ((this.state as Batch['state']) !== 'cancelled') this.state = 'done';
    this.onChange();
  }

  pause() { if (this.state === 'running') { this.state = 'paused'; this.onChange(); } }
  resume() { if (this.state === 'paused') { this.state = 'running'; const w = this.wake; this.wake = null; w?.(); this.onChange(); } }
  cancel() {
    if (this.state !== 'running' && this.state !== 'paused') return;
    this.state = 'cancelled';
    this.ac.abort();
    const w = this.wake; this.wake = null; w?.();
    this.onChange();
  }
  /** The failed items again. */
  retryFailed(): Promise<void> {
    const failed = this.results.map((r, i) => (r?.status === 'error' ? i : -1)).filter((i) => i >= 0);
    if (this.state === 'cancelled') this.state = 'done';
    return this.run(failed);
  }
  /** Items not run yet (after a cancel). */
  rest(): Promise<void> {
    const todo = this.results.map((r, i) => (r ? -1 : i)).filter((i) => i >= 0);
    if (this.state === 'cancelled') this.state = 'done';
    return this.run(todo);
  }
}

// ---- the results sheet and file names ----------------------------------------------------------------

/** Result columns in the order first seen, with the headline's outcome named and long notes that never change left out. */
export function resultColumns(results: (ItemResult | undefined)[]): { names: string[]; rename: Map<string, string> } {
  const names: string[] = [];
  const seen = new Set<string>();
  const values = new Map<string, Set<string>>();
  let ok = 0;
  for (const r of results) {
    if (r?.status !== 'ok') continue;
    ok++;
    for (const [k, v] of r.fields) {
      if (!seen.has(k)) { seen.add(k); names.push(k); }
      let s = values.get(k);
      if (!s) values.set(k, (s = new Set()));
      if (s.size < 3) s.add(v);
    }
  }
  const rename = new Map<string, string>();
  const drop = new Set<string>();
  for (const k of names) {
    if (k.endsWith(OUTCOME)) {
      const base = k.slice(0, -OUTCOME.length);
      const labels = values.get(k)!;
      // The same label on every row ("Monthly EMI") names the column; labels that differ ("Valid", "Not valid") are a column of their own.
      if (labels.size === 1) { rename.set(base, [...labels][0]); drop.add(k); } else rename.set(k, base === 'Result' ? 'Outcome' : `${base} outcome`);
    } else if (k.endsWith(NOTE)) {
      const base = k.slice(0, -NOTE.length);
      rename.set(k, base === 'Result' ? 'Details' : `${base} details`);
    } else {
      const v = values.get(k)!;
      if (ok > 1 && v.size === 1 && [...v][0].length > 60) drop.add(k);
    }
  }
  // Two columns must not end up with one name.
  const taken = new Set<string>();
  for (const k of names) {
    if (drop.has(k)) continue;
    let n = rename.get(k) ?? k;
    for (let i = 2; taken.has(n); i++) n = `${rename.get(k) ?? k} ${i}`;
    taken.add(n);
    if (n !== k) rename.set(k, n);
  }
  return { names: names.filter((k) => !drop.has(k)), rename };
}

const extOf = (name: string) => /\.[A-Za-z0-9]{1,6}$/.exec(name)?.[0] ?? '';
export const stemOf = (name: string) => name.replace(/\.[A-Za-z0-9]{1,6}$/, '');

/** The row values a file name template can use: the row's columns, or the input file's name and folder. */
export function nameRow(item: Item): Row {
  if (item.row) return item.row;
  const path = (item.file as (File & { webkitRelativePath?: string }) | undefined)?.webkitRelativePath || item.file?.name || '';
  return { file: stemOf(item.file?.name ?? ''), name: stemOf(item.file?.name ?? ''), ext: extOf(item.file?.name ?? '').slice(1), folder: path.split('/').slice(0, -1).join('/') };
}

/** Columns a template names that the items do not have. */
export function templateProblems(tpl: string, columns: string[]): string[] {
  const keys = new Set(columns.map(columnKey));
  return templateFields(tpl).filter((f) => !keys.has(columnKey(f)));
}

/** A name template to start from: the first column that sounds like a name or an id, else the row number; for files, the file's name. */
export function defaultTemplate(source: 'rows' | 'files', columns: string[]): string {
  if (source === 'files') return '{file}';
  const pick = ['name', 'filename', 'file', 'id', 'sku', 'code', 'title', 'slug', 'number', 'ref', 'reference'];
  for (const p of pick) { const c = columns.find((x) => columnKey(x) === p); if (c) return `{n}-{${c}}`; }
  return '{n}';
}

/**
 * The name of every kept file in the ZIP: the template filled from its row (or input file), the extension the
 * tool gave, -2, -3 for duplicates, and the tool's own name added when one row gives several files of a kind.
 */
export function fileNames(items: Item[], results: (ItemResult | undefined)[], template: string): string[][] {
  const flat: string[] = [];
  const shape: number[] = [];
  items.forEach((item, i) => {
    const r = results[i];
    const files = r?.status === 'ok' ? r.files : [];
    shape.push(files.length);
    if (!files.length) return;
    let base: string;
    // A slash typed in the template makes a folder; one inside a value ("A/1") does not.
    const row = Object.fromEntries(Object.entries(nameRow(item)).map(([k, v]) => [k, String(v ?? '').replace(/[\\/]+/g, '-')]));
    try { base = fillRow(template || '{n}', row, item.n); } catch { base = String(item.n); }
    const byExt = new Map<string, number>();
    for (const f of files) byExt.set(extOf(f.name).toLowerCase(), (byExt.get(extOf(f.name).toLowerCase()) ?? 0) + 1);
    for (const f of files) {
      const ext = extOf(f.name) || '.bin';
      let stem = base.replace(/\.[A-Za-z0-9]{1,6}$/, (m) => (m.toLowerCase() === ext.toLowerCase() ? '' : m));
      if ((byExt.get(ext.toLowerCase()) ?? 0) > 1) stem = `${stem}-${stemOf(f.name)}`;
      // Folders in a template ("{team}/{name}") are kept as folders in the ZIP, each part made safe.
      const parts = stem.split('/').map((p, k, all) => safeFileName(p, k === all.length - 1 ? `item-${item.n}` : 'folder'));
      flat.push(`${parts.join('/')}${ext}`);
    }
  });
  const unique = uniqueNames(flat);
  const out: string[][] = [];
  let k = 0;
  for (const n of shape) { out.push(unique.slice(k, k + n)); k += n; }
  return out;
}

/** A plain-language status for the sheet. */
export const statusText = (r: ItemResult | undefined) => (!r ? 'Not run' : r.status === 'ok' ? 'Done' : r.status === 'error' ? 'Failed' : 'Skipped');

/**
 * The sheet that goes back to the user: every original column as it was, the results as new columns, then
 * Status, Error and Output files. For files, the first column is the file's name.
 */
export function resultSheet(items: Item[], columns: string[], results: (ItemResult | undefined)[], names: string[][], keepFields?: (name: string) => boolean): { columns: string[]; rows: string[][] } {
  const rc = resultColumns(results);
  const added = rc.names.filter((k) => !keepFields || keepFields(rc.rename.get(k) ?? k));
  const isFiles = items.some((i) => i.file);
  const base = isFiles ? ['File'] : columns;
  const taken = new Set(base.map((c) => c.toLowerCase()));
  const head = added.map((k) => { let n = rc.rename.get(k) ?? k; while (taken.has(n.toLowerCase())) n = `${n} (result)`; taken.add(n.toLowerCase()); return n; });
  const rows = items.map((item, i) => {
    const r = results[i];
    const map = new Map(r?.fields ?? []);
    const orig = isFiles ? [(item.file as (File & { webkitRelativePath?: string }) | undefined)?.webkitRelativePath || item.file?.name || ''] : columns.map((c) => String(item.row?.[c] ?? ''));
    return [...orig, ...added.map((k) => map.get(k) ?? ''), statusText(r), r && r.status !== 'ok' ? r.message ?? '' : '', (names[i] ?? []).join('; ')];
  });
  return { columns: [...base, ...head, 'Status', 'Error', 'Output files'], rows };
}

/** The results summary: one line per row or file. */
export function summarySheet(items: Item[], results: (ItemResult | undefined)[], names: string[][]): { columns: string[]; rows: string[][] } {
  return {
    columns: ['Row', 'Input', 'Status', 'Error', 'Output file', 'Time (ms)'],
    rows: items.map((item, i) => {
      const r = results[i];
      return [String(item.n), item.file ? item.file.name : String(Object.values(item.row ?? {})[0] ?? ''), statusText(r), r && r.status !== 'ok' ? r.message ?? '' : '', (names[i] ?? []).join('; '), r ? String(Math.round(r.ms)) : ''];
    }),
  };
}
