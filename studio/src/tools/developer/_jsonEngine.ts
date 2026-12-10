/**
 * The document engine behind JSON Studio. It owns the parsed value and answers small questions about it
 * (which rows are visible, what a query returns, a page of table rows), so it can live in a Web Worker and
 * keep a 50 MB document off the UI thread. It has no DOM dependencies and also runs on the main thread.
 */
import { describeJsonError, jsonStats, pathOf, sortKeys, typeOfJson, type JsonStats } from './_json';
import { parseJsonLines, parseLenient } from './_jsonLenient';
import { jmesSearch } from './_jmespath';
import { cloneLossless, isBigNum, parseLossless, stringifyLossless } from './_jsonLossless';
import { runQuery, type QueryLang } from './_jsonQuery';

/** Above this many characters the text editor is not used; the document stays in the engine only. */
export const EDITOR_LIMIT = 4_000_000;
/** Children shown per object or array before a "show more" row. */
export const CHUNK = 2000;
const MAX_ROWS = 400_000;
const RESULT_PREVIEW = 400_000;
/** Size of one part of the text when a large document is edited in parts. */
export const PART_CHARS = 1_000_000;
export const BIG_NOTE = 'This document has numbers too large or too precise for an ordinary JavaScript number (integers above 2^53, or more than 17 significant digits). They are kept exactly as written and saved back unchanged.';

interface Row { v: unknown; k: string | number | null; p: Row | null; d: number; more?: number }
type Container = Record<string, unknown> | unknown[];

export interface RowInfo { key: string | number | null; depth: number; type: string; text: string; count: number; open: boolean; hit: boolean }
export interface Snap {
  version: number; rows: number; canUndo: boolean; canRedo: boolean; chars: number; capped?: boolean;
  /** The whole document as text, only while it is small enough for the editor. */
  text?: string; stats?: JsonStats;
}
export interface LoadResult extends Snap { ok: boolean; error?: string; canRepair?: boolean; repairNotes?: string[]; notes: string[]; empty?: boolean }
/** `positions` are the rows the search opened, to step through; `count` is every hit, which can be more (see SEARCH_OPEN_LIMIT). */
export interface SearchResult { count: number; positions: number[]; rows: number; version: number }
/** The search opens the tree down to this many hits; the rest are counted but not opened. */
export const SEARCH_OPEN_LIMIT = 500;
/** "3 of 12 found", or "3 of the first 500 · 2,345 found" when not every hit can be stepped through. */
export function searchStatus(r: Pick<SearchResult, 'count' | 'positions'>, cursor: number): string {
  const num = (n: number) => n.toLocaleString('en-US');
  if (!r.positions.length) return `${num(r.count)} found`;
  if (r.positions.length < r.count) return `${num(cursor + 1)} of the first ${num(r.positions.length)} · ${num(r.count)} found`;
  return `${num(cursor + 1)} of ${num(r.count)} found`;
}

/**
 * The engine methods a caller may use by name, from the worker or on the main thread. Anything else
 * (private helpers, Object.prototype members such as constructor) is refused.
 */
export const ENGINE_METHODS = new Set([
  'loadBlob', 'load', 'repair', 'window', 'toggle', 'expandAll', 'expandToLevel', 'collapseAll', 'search', 'pathAt', 'valueText', 'edit', 'sortAllKeys', 'undo', 'redo',
  'format', 'serialize', 'blob', 'textParts', 'textPart', 'applyPart', 'query', 'resultBlob', 'resultText', 'useResult', 'tableOpen', 'tableSort', 'tableRows',
  'tableCsv', 'tableApplySort',
]);
/** Call one public engine method by name. */
export function callEngine(engine: JsonEngine, method: string, args: unknown[]): unknown {
  if (!ENGINE_METHODS.has(method)) throw new Error(`Unknown request: ${method}`);
  return (engine as unknown as Record<string, (...a: unknown[]) => unknown>)[method](...args);
}
export interface QueryResult { count: number; text: string; truncated: boolean; chars: number; ms: number }
export interface TableInfo { ok: boolean; reason?: string; path: string; columns: string[]; total: number; sortable: boolean; columnsCapped?: boolean }
export interface TablePage { keys: (string | number)[]; cells: string[][] }
export type EditOp =
  | { op: 'set'; i: number; text: string }
  | { op: 'rename'; i: number; key: string }
  | { op: 'remove'; i: number }
  | { op: 'duplicate'; i: number }
  | { op: 'add'; i: number; key?: string; text: string }
  | { op: 'sort'; i: number; desc?: boolean; by?: string };
export type Indent = number | string;

const isC = (v: unknown): v is Container => v !== null && typeof v === 'object' && !isBigNum(v);
const sizeOf = (v: Container) => (Array.isArray(v) ? v.length : Object.keys(v).length);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const rank = (v: unknown) => (v === null || v === undefined ? 4 : typeof v === 'number' || isBigNum(v) ? 0 : typeof v === 'boolean' ? 1 : typeof v === 'string' ? 2 : 3);

/** Numbers, then booleans, then text (numeric-aware), then objects and arrays, then null and missing values. */
export function compareJson(a: unknown, b: unknown): number {
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return Number(a) - Number(b);
  if (ra === 1) return Number(a) - Number(b);
  if (ra === 2) return collator.compare(a as string, b as string) || ((a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0);
  return 0;
}

/** Read what a person typed into a value box: JSON when it is JSON, otherwise plain text. */
export function parseTyped(text: string): unknown {
  const t = text.trim();
  if (t === '') return '';
  try { return parseLossless(t).value; } catch { /* not strict JSON */ }
  if (/^[[{'"]/.test(t)) { try { return parseLenient(t).value; } catch { /* keep as text */ } }
  return text;
}

const getIn = (v: unknown, path: string[]): unknown => {
  let cur: any = v;
  for (const k of path) { if (cur === null || typeof cur !== 'object') return undefined; cur = cur[k]; }
  return cur;
};
const shallow = (c: Container): unknown => (Array.isArray(c) ? c.slice() : Object.entries(c));
function restore(c: Container, snap: unknown) {
  if (Array.isArray(c)) { c.length = 0; const s = snap as unknown[]; for (let i = 0; i < s.length; i++) c.push(s[i]); }
  else { for (const k of Object.keys(c)) delete c[k]; for (const [k, v] of snap as [string, unknown][]) c[k] = v; }
}
const cellText = (v: unknown): string => {
  if (v === undefined) return '';
  if (v === null) return 'null';
  if (typeof v === 'string') return v.length > 300 ? `${v.slice(0, 300)}…` : v;
  if (typeof v !== 'object' || isBigNum(v)) return String(v);
  if (Array.isArray(v)) return v.length <= 6 && v.every((x) => x === null || typeof x !== 'object') ? stringifyLossless(v) : `[ ] ${v.length.toLocaleString('en-US')} items`;
  return `{ } ${Object.keys(v).length.toLocaleString('en-US')} keys`;
};
const csvCell = (v: unknown): string => {
  const s = v === undefined || v === null ? '' : typeof v === 'object' && !isBigNum(v) ? stringifyLossless(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export class JsonEngine {
  private root: unknown = undefined;
  private has = false;
  private rows: Row[] = [];
  private open = new Set<object>();
  private shown = new Map<object, number>();
  private version = 0;
  private q = '';
  private undoStack: { c: Container | null; before: unknown; after: unknown }[] = [];
  private redoStack: { c: Container | null; before: unknown; after: unknown }[] = [];
  private indent: Indent = 2;
  private chars = 0;
  private capped = false;
  private failed: { src: string; repaired?: { value: unknown; notes: string[] } } | null = null;
  private result: unknown = undefined;
  private table: { c: Container; keys: string[] | null; cols: string[][]; order: Uint32Array | null; segs: (string | number)[] } | null = null;

  // ---------- loading ----------

  async loadBlob(blob: Blob, o: { repair?: boolean } = {}): Promise<LoadResult> { return this.load(await blob.text(), o); }

  load(text: string, o: { repair?: boolean; keepOpen?: boolean } = {}): LoadResult {
    const keep = o.keepOpen && this.has ? this.openPaths() : null;
    const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    this.reset();
    if (!src.trim()) return { ...this.snap(), ok: false, empty: true, notes: [] };
    let value: unknown;
    const notes: string[] = [];
    let rewritten = false;
    try { const r = parseLossless(src); value = r.value; if (r.big) notes.push(BIG_NOTE); }
    catch (strictError) {
      try {
        const r = parseLenient(src);
        value = r.value;
        notes.push(`Read as JSON5 / JSONC. Not strict JSON because of: ${r.notes.join(', ').toLowerCase() || 'relaxed syntax'}. Format rewrites it as strict JSON.`);
      } catch {
        const lines = parseJsonLines(src);
        if (lines) { value = lines; notes.push(`Read as JSON Lines: ${lines.length.toLocaleString('en-US')} documents, shown as one array.`); }
        else {
          let repaired: { value: unknown; notes: string[] } | undefined;
          try { repaired = parseLenient(src, true); } catch { /* beyond repair */ }
          if (o.repair && repaired) { value = repaired.value; notes.push(`Repaired: ${repaired.notes.join(', ').toLowerCase()}.`); rewritten = true; }
          else {
            this.failed = { src, repaired };
            return { ...this.snap(), ok: false, error: describeJsonError(src, strictError as Error), canRepair: !!repaired, repairNotes: repaired?.notes, notes: [] };
          }
        }
      }
    }
    this.setRoot(value);
    this.chars = src.length;
    if (keep) this.reopen(keep); else this.openDepth(2);
    this.rebuild();
    const s = this.snap(true);
    if (rewritten) { const t = this.textIfSmall(true); if (t !== undefined) s.text = t; }
    return { ...s, ok: true, notes };
  }

  /** Load the repaired reading of the last text that failed to parse. */
  repair(): LoadResult {
    if (!this.failed) return { ...this.snap(), ok: this.has, notes: [] };
    return this.load(this.failed.src, { repair: true });
  }

  private reset() {
    this.root = undefined; this.has = false; this.rows = []; this.open = new Set(); this.shown = new Map();
    this.undoStack = []; this.redoStack = []; this.q = ''; this.failed = null; this.table = null; this.result = undefined; this.chars = 0;
    this.version++;
  }
  private setRoot(v: unknown) { this.root = v; this.has = true; }

  private snap(withStats = false): Snap {
    return { version: this.version, rows: this.rows.length, canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0, chars: this.chars,
      capped: this.capped, ...(withStats && this.has ? { stats: jsonStats(this.root) } : {}) };
  }
  private textIfSmall(force = false): string | undefined {
    if (!this.has || (!force && this.chars > EDITOR_LIMIT)) return undefined;
    const t = this.serialize();
    this.chars = t.length;
    return t.length > EDITOR_LIMIT ? undefined : t;
  }
  /** A snapshot after a change to the document: new text and statistics when the document is small. */
  private changed(): Snap {
    this.version++;
    this.table = null;
    this.rebuild();
    const small = this.chars <= EDITOR_LIMIT;
    const text = small ? this.textIfSmall() : undefined;
    return { ...this.snap(small), ...(text !== undefined ? { text } : {}) };
  }

  // ---------- visible rows ----------

  private kids(r: Row, out: Row[]) {
    const v = r.v as any, arr = Array.isArray(v);
    const keys = arr ? null : Object.keys(v);
    const total = arr ? v.length : keys!.length;
    const lim = Math.min(total, this.shown.get(v) ?? CHUNK);
    for (let j = 0; j < lim; j++) {
      const k = arr ? j : keys![j];
      const c: Row = { v: v[k], k, p: r, d: r.d + 1 };
      out.push(c);
      if (isC(c.v) && this.open.has(c.v)) { if (out.length < MAX_ROWS) this.kids(c, out); else { this.open.delete(c.v); this.capped = true; } }
    }
    if (lim < total) out.push({ v: undefined, k: null, p: r, d: r.d + 1, more: total - lim });
  }
  private rebuild() {
    this.capped = false;
    if (!this.has) { this.rows = []; return; }
    const root: Row = { v: this.root, k: null, p: null, d: 0 };
    const out = [root];
    if (isC(this.root) && this.open.has(this.root)) this.kids(root, out);
    this.rows = out;
  }
  private openDepth(depth: number) {
    const walk = (v: unknown, d: number) => {
      if (!isC(v) || d >= depth) return;
      this.open.add(v);
      const arr = Array.isArray(v), keys = arr ? null : Object.keys(v);
      const lim = Math.min(arr ? v.length : keys!.length, CHUNK);
      for (let j = 0; j < lim; j++) walk(arr ? v[j] : (v as any)[keys![j]], d + 1);
    };
    walk(this.root, 0);
  }
  private segs(r: Row): (string | number)[] {
    const out: (string | number)[] = [];
    for (let c: Row | null = r; c && c.p; c = c.p) if (c.k !== null) out.push(c.k);
    return out.reverse();
  }
  private openPaths(): (string | number)[][] {
    const out: (string | number)[][] = [];
    for (const r of this.rows) { if (out.length >= 5000) break; if (isC(r.v) && this.open.has(r.v)) out.push(this.segs(r)); }
    return out;
  }
  private reopen(paths: (string | number)[][]) {
    for (const p of paths) {
      let cur: any = this.root;
      for (const k of p) { if (!isC(cur)) break; cur = (cur as any)[k]; }
      if (isC(cur)) this.open.add(cur);
    }
  }

  window(start: number, count: number): RowInfo[] {
    const q = this.q, out: RowInfo[] = [];
    const end = Math.min(this.rows.length, start + count);
    for (let i = Math.max(0, start); i < end; i++) {
      const r = this.rows[i];
      if (r.more !== undefined) { out.push({ key: null, depth: r.d, type: 'more', text: '', count: r.more, open: false, hit: false }); continue; }
      const c = isC(r.v);
      let text = '';
      if (!c) { text = String(r.v); if (text.length > 400) text = `${text.slice(0, 400)}…`; }
      out.push({ key: r.k, depth: r.d, type: typeOfJson(r.v), text, count: c ? sizeOf(r.v as Container) : 0, open: c && this.open.has(r.v as object), hit: !!q && this.isHit(r, q) });
    }
    return out;
  }
  private isHit(r: Row, q: string) {
    if (r.more !== undefined) return false;
    return (typeof r.k === 'string' && r.k.toLowerCase().includes(q)) || (!isC(r.v) && String(r.v).toLowerCase().includes(q));
  }

  toggle(i: number): Snap {
    const r = this.rows[i];
    if (!r) return this.snap();
    if (r.more !== undefined && r.p) {
      const c = r.p.v as Container;
      this.shown.set(c, (this.shown.get(c) ?? CHUNK) + CHUNK * 5);
      this.rebuild();
    } else if (isC(r.v)) {
      if (this.open.has(r.v)) {
        this.open.delete(r.v);
        let j = i + 1;
        while (j < this.rows.length && this.rows[j].d > r.d) j++;
        this.rows.splice(i + 1, j - i - 1);
      } else {
        this.open.add(r.v);
        const add: Row[] = [];
        this.kids(r, add);
        this.rows = this.rows.slice(0, i + 1).concat(add, this.rows.slice(i + 1));
      }
    }
    return this.snap();
  }
  /** Open everything under row `i` (the whole document by default), until the row budget is used up. */
  expandAll(i = 0): Snap {
    const start = this.rows[i]?.v;
    let budget = MAX_ROWS / 2, capped = false;
    const queue: unknown[] = [start];
    for (let h = 0; h < queue.length; h++) {
      const v = queue[h];
      if (!isC(v)) continue;
      const n = Math.min(sizeOf(v), this.shown.get(v) ?? CHUNK);
      if (budget - n < 0) { capped = true; break; }
      budget -= n;
      this.open.add(v);
      const arr = Array.isArray(v), keys = arr ? null : Object.keys(v);
      for (let j = 0; j < n; j++) { const c = arr ? v[j] : (v as any)[keys![j]]; if (isC(c)) queue.push(c); }
    }
    this.rebuild();
    return { ...this.snap(), capped: capped || this.capped };
  }
  /** Open the document down to `level` (1 shows the top-level keys), closing everything deeper, within the row budget. */
  expandToLevel(level: number): Snap {
    this.open = new Set();
    let budget = MAX_ROWS / 2, capped = false;
    let layer: unknown[] = [this.root];
    for (let d = 0; d < Math.max(1, Math.floor(level)) && layer.length; d++) {
      const next: unknown[] = [];
      for (const v of layer) {
        if (!isC(v)) continue;
        const n = Math.min(sizeOf(v), this.shown.get(v) ?? CHUNK);
        if (budget - n < 0) { capped = true; break; }
        budget -= n;
        this.open.add(v);
        const arr = Array.isArray(v), keys = arr ? null : Object.keys(v);
        for (let j = 0; j < n; j++) { const c = arr ? v[j] : (v as any)[keys![j]]; if (isC(c)) next.push(c); }
      }
      if (capped) break;
      layer = next;
    }
    this.rebuild();
    return { ...this.snap(), capped: capped || this.capped };
  }
  collapseAll(): Snap {
    this.open = new Set();
    if (isC(this.root)) this.open.add(this.root);
    this.rebuild();
    return this.snap();
  }

  /** Find keys and values containing the text (case-insensitive) and open the tree down to the first SEARCH_OPEN_LIMIT of them. */
  search(query: string): SearchResult {
    const q = query.trim().toLowerCase();
    this.q = q;
    if (!q || !this.has) return { count: 0, positions: [], rows: this.rows.length, version: this.version };
    let count = 0;
    const anc: Container[] = [], idx: number[] = [];
    const walk = (v: unknown, k: string | number | null) => {
      let hit = typeof k === 'string' && k.toLowerCase().includes(q);
      if (isC(v)) {
        anc.push(v);
        if (Array.isArray(v)) for (let j = 0; j < v.length; j++) { idx.push(j); walk(v[j], j); idx.pop(); }
        else { let j = 0; for (const key in v) { idx.push(j++); walk(v[key], key); idx.pop(); } }
        anc.pop();
      } else if (String(v).toLowerCase().includes(q)) hit = true;
      if (hit && ++count <= SEARCH_OPEN_LIMIT) {
        for (let a = 0; a < anc.length; a++) {
          this.open.add(anc[a]);
          const at = idx[a];
          if (at >= (this.shown.get(anc[a]) ?? CHUNK)) this.shown.set(anc[a], (Math.floor(at / CHUNK) + 1) * CHUNK);
        }
      }
    };
    walk(this.root, null);
    this.rebuild();
    const positions: number[] = [];
    for (let i = 0; i < this.rows.length && positions.length < SEARCH_OPEN_LIMIT; i++) if (this.isHit(this.rows[i], q)) positions.push(i);
    return { count, positions, rows: this.rows.length, version: this.version };
  }

  // ---------- one row ----------

  pathAt(i: number): { path: string; pointer: string } {
    const r = this.rows[i];
    if (!r) return { path: '$', pointer: '' };
    const s = this.segs(r);
    return { path: pathOf(s), pointer: s.map((k) => `/${String(k).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('') };
  }
  /** The value at a row as text: strings raw (or as JSON when `asJson`), everything else as JSON. */
  valueText(i: number, asJson = false, pretty = true): string {
    const r = this.rows[i];
    if (!r || r.more !== undefined) return '';
    if (typeof r.v === 'string' && !asJson) return r.v;
    return stringifyLossless(r.v, pretty ? 2 : undefined);
  }

  // ---------- editing ----------

  private mutate(c: Container | null, fn: () => void) {
    const before = c ? shallow(c) : this.root;
    fn();
    this.undoStack.push({ c, before, after: c ? shallow(c) : this.root });
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }
  private rewrite(o: Record<string, unknown>, entries: [string, unknown][]) {
    for (const k of Object.keys(o)) delete o[k];
    for (const [k, v] of entries) o[k] = v;
  }

  edit(e: EditOp): Snap {
    const r = this.rows[e.i];
    if (!r || r.more !== undefined) throw new Error('That row is no longer there.');
    const parent = r.p ? (r.p.v as Container) : null;
    const k = r.k as string | number;
    if (e.op === 'set') {
      const val = parseTyped(e.text);
      if (parent) this.mutate(parent, () => { (parent as any)[k] = val; }); else this.mutate(null, () => { this.root = val; });
      if (isC(val)) this.open.add(val);
    } else if (e.op === 'rename') {
      if (!parent || Array.isArray(parent)) throw new Error('Only keys of an object can be renamed.');
      if (e.key === k) return this.snap();
      if (Object.prototype.hasOwnProperty.call(parent, e.key)) throw new Error(`This object already has a key called "${e.key}".`);
      this.mutate(parent, () => this.rewrite(parent, Object.entries(parent).map(([a, b]) => [a === k ? e.key : a, b])));
    } else if (e.op === 'remove') {
      if (!parent) throw new Error('The top-level value cannot be removed. Clear the document instead.');
      this.mutate(parent, () => { if (Array.isArray(parent)) parent.splice(k as number, 1); else delete parent[k as string]; });
    } else if (e.op === 'duplicate') {
      if (!parent) throw new Error('The top-level value cannot be duplicated.');
      const copy = r.v === undefined ? null : cloneLossless(r.v);
      this.mutate(parent, () => {
        if (Array.isArray(parent)) parent.splice((k as number) + 1, 0, copy);
        else {
          let name = `${k}_copy`, n = 2;
          while (Object.prototype.hasOwnProperty.call(parent, name)) name = `${k}_copy${n++}`;
          const entries: [string, unknown][] = [];
          for (const [a, b] of Object.entries(parent)) { entries.push([a, b]); if (a === k) entries.push([name, copy]); }
          this.rewrite(parent, entries);
        }
      });
    } else if (e.op === 'add') {
      // Add inside an object or array; on a plain value, add next to it.
      const into = isC(r.v) ? r.v : parent;
      if (!into) throw new Error('A plain top-level value has nowhere to add to. Replace it with {} or [] first.');
      const val = parseTyped(e.text);
      this.mutate(into, () => {
        if (Array.isArray(into)) { if (into === r.v) into.push(val); else into.splice((k as number) + 1, 0, val); }
        else {
          const base = (e.key ?? '').trim() || 'newKey';
          let name = base, n = 2;
          while (Object.prototype.hasOwnProperty.call(into, name)) name = `${base}${n++}`;
          into[name] = val;
        }
      });
      this.open.add(into);
      const size = sizeOf(into);
      if (size > (this.shown.get(into) ?? CHUNK)) this.shown.set(into, size);
    } else if (e.op === 'sort') {
      const v = r.v;
      if (!isC(v)) throw new Error('Only objects and arrays can be sorted.');
      const dir = e.desc ? -1 : 1;
      if (Array.isArray(v)) {
        const by = (e.by ?? '').trim();
        const path = by ? by.split('.') : [];
        this.mutate(v, () => { v.sort((a, b) => dir * compareJson(path.length ? getIn(a, path) : a, path.length ? getIn(b, path) : b)); });
      } else this.mutate(v, () => this.rewrite(v, Object.entries(v).sort((a, b) => dir * collator.compare(a[0], b[0]))));
    }
    return this.changed();
  }

  /** Sort the keys of every object in the document. */
  sortAllKeys(desc = false): Snap {
    if (!this.has) return this.snap();
    const keep = this.openPaths();
    this.mutate(null, () => { this.root = sortKeys(this.root, desc); });
    this.open = new Set(); this.shown = new Map();
    this.reopen(keep);
    return this.changed();
  }
  private apply(e: { c: Container | null }, snapshot: unknown) {
    if (e.c) restore(e.c, snapshot);
    else { const keep = this.openPaths(); this.root = snapshot; this.reopen(keep); }
  }
  undo(): Snap {
    const e = this.undoStack.pop();
    if (!e) return this.snap();
    this.apply(e, e.before);
    this.redoStack.push(e);
    return this.changed();
  }
  redo(): Snap {
    const e = this.redoStack.pop();
    if (!e) return this.snap();
    this.apply(e, e.after);
    this.undoStack.push(e);
    return this.changed();
  }

  // ---------- output ----------

  /** Set the indentation used for text and exports, and return the reformatted text while it is small. */
  format(indent: Indent): Snap {
    this.indent = indent;
    const text = this.textIfSmall(this.chars <= EDITOR_LIMIT * 4);
    return { ...this.snap(), ...(text !== undefined ? { text } : {}) };
  }
  serialize(indent: Indent = this.indent): string {
    return this.has ? stringifyLossless(this.root, indent === 0 ? undefined : indent) : '';
  }
  /** The document as a file, without sending a huge string between threads. */
  blob(indent: Indent = this.indent): Blob { return new Blob([this.serialize(indent)], { type: 'application/json' }); }

  // ---------- the text in parts, for documents too large for one editor ----------

  private parts: { version: number; text: string; cuts: number[]; lines: number[] } | null = null;
  private partition() {
    if (this.parts?.version === this.version) return this.parts;
    const text = this.serialize(this.indent === 0 ? 2 : this.indent);
    const cuts = [0], lines = [1];
    let line = 1, at = 0;
    while (text.length - at > PART_CHARS) {
      let end = text.indexOf('\n', at + PART_CHARS);
      if (end < 0) break;
      end++;
      for (let i = text.indexOf('\n', at); i >= 0 && i < end; i = text.indexOf('\n', i + 1)) line++;
      cuts.push(end); lines.push(line);
      at = end;
    }
    cuts.push(text.length);
    return (this.parts = { version: this.version, text, cuts, lines });
  }
  /** How many parts the document's text has, and the line each starts on. */
  textParts(): { parts: number; lines: number[]; chars: number } {
    if (!this.has) return { parts: 0, lines: [], chars: 0 };
    const p = this.partition();
    return { parts: p.cuts.length - 1, lines: p.lines, chars: p.text.length };
  }
  textPart(n: number): string {
    const p = this.partition();
    return n >= 0 && n < p.cuts.length - 1 ? p.text.slice(p.cuts[n], p.cuts[n + 1]) : '';
  }
  /** Replace one part with edited text and read the whole document again. A text that does not parse changes nothing. */
  applyPart(n: number, edited: string): LoadResult {
    const p = this.partition();
    if (n < 0 || n >= p.cuts.length - 1) throw new Error('That part of the document is no longer there.');
    const tail = p.text.slice(p.cuts[n + 1]);
    const full = p.text.slice(0, p.cuts[n]) + (tail && !edited.endsWith('\n') ? `${edited}\n` : edited) + tail;
    try { parseLossless(full); }
    catch (strict) {
      try { parseLenient(full); }
      catch { throw new Error(describeJsonError(full, strict as Error).replace(/Line (\d+)/, (_m, l) => `Line ${l} of the whole document (line ${Number(l) - p.lines[n] + 1} of this part)`)); }
    }
    return this.load(full, { keepOpen: true });
  }

  // ---------- queries ----------

  async query(lang: QueryLang, expr: string, show: 'value' | 'path' = 'value'): Promise<QueryResult> {
    if (!this.has) throw new Error('There is no document to query.');
    const t0 = Date.now();
    // jq reads the text itself, so it keeps big numbers exact; the others work on the parsed value.
    const r = await runQuery(lang, expr, { value: this.root, text: lang === 'jq' ? () => this.jqText() : undefined, paths: show === 'path' });
    this.result = r.value;
    const text = stringifyLossless(r.value, 2);
    return { count: r.count, text: text.length > RESULT_PREVIEW ? text.slice(0, RESULT_PREVIEW) : text, truncated: text.length > RESULT_PREVIEW, chars: text.length, ms: Date.now() - t0 };
  }
  private jqCache: { version: number; text: string } | null = null;
  private jqText(): string {
    if (this.jqCache?.version !== this.version) this.jqCache = { version: this.version, text: this.serialize(0) };
    return this.jqCache.text;
  }
  resultBlob(): Blob { return new Blob([stringifyLossless(this.result ?? null, 2)], { type: 'application/json' }); }
  resultText(): string { return stringifyLossless(this.result ?? null, 2); }
  /** Make the last query result the document. Undo brings the previous document back. */
  useResult(): Snap {
    if (this.result === undefined) return this.snap();
    const copy = cloneLossless(this.result);
    this.mutate(null, () => { this.root = copy; });
    this.open = new Set(); this.shown = new Map();
    this.openDepth(2);
    this.chars = 0;
    return this.changed();
  }

  // ---------- table ----------

  /** Show the array (or object of objects) at row `i` as a table. Looks inside for the first array when the row is not one. */
  tableOpen(i = 0): TableInfo {
    this.table = null;
    const r = this.rows[i] ?? this.rows[0];
    const none = (reason: string): TableInfo => ({ ok: false, reason, path: '$', columns: [], total: 0, sortable: false });
    if (!r || !this.has) return none('There is no document yet.');
    let target: Container | null = null;
    let segs = this.segs(r);
    const tabular = (v: unknown): v is unknown[] => Array.isArray(v) && v.length > 0;
    if (tabular(r.v)) target = r.v;
    else if (isC(r.v)) {
      const queue: { v: unknown; s: (string | number)[] }[] = [{ v: r.v, s: segs }];
      for (let h = 0; h < queue.length && h < 20000 && !target; h++) {
        const { v, s } = queue[h];
        if (!isC(v) || Array.isArray(v)) continue;
        for (const key of Object.keys(v)) {
          const c = v[key];
          if (tabular(c) && isC(c[0])) { target = c; segs = [...s, key]; break; }
          if (isC(c) && !Array.isArray(c)) queue.push({ v: c, s: [...s, key] });
        }
      }
      if (!target) target = r.v;
    }
    if (!target) return none('Select an array or an object in the tree to see it as a table.');
    const arr = Array.isArray(target);
    const keys = arr ? null : Object.keys(target);
    const total = arr ? (target as unknown[]).length : keys!.length;
    if (!total) return none('This value is empty.');
    const cols = new Map<string, string[]>();
    let capped = false;
    const collect = (v: unknown, prefix: string[]) => {
      if (isC(v) && !Array.isArray(v) && prefix.length < 3 && Object.keys(v).length) { for (const k of Object.keys(v)) collect(v[k], [...prefix, k]); return; }
      const id = prefix.join('\u0000');
      if (!cols.has(id)) { if (cols.size >= 200) capped = true; else cols.set(id, prefix); }
    };
    const sample = Math.min(total, 3000);
    for (let j = 0; j < sample; j++) collect(arr ? (target as unknown[])[j] : (target as any)[keys![j]], []);
    this.table = { c: target, keys, cols: [...cols.values()], order: null, segs };
    return { ok: true, path: pathOf(segs), columns: this.table.cols.map((c) => (c.length ? c.join('.') : 'value')), total, sortable: arr, columnsCapped: capped };
  }
  private tableRow(n: number): { key: string | number; v: unknown } {
    const t = this.table!;
    const at = t.order ? t.order[n] : n;
    return t.keys ? { key: t.keys[at], v: (t.c as any)[t.keys[at]] } : { key: at, v: (t.c as unknown[])[at] };
  }
  tableSort(col: number | null, desc = false): void {
    const t = this.table;
    if (!t) return;
    if (col === null || !t.cols[col]) { t.order = null; return; }
    const path = t.cols[col];
    const total = t.keys ? t.keys.length : (t.c as unknown[]).length;
    const vals = new Array(total);
    for (let j = 0; j < total; j++) vals[j] = getIn(t.keys ? (t.c as any)[t.keys[j]] : (t.c as unknown[])[j], path);
    const order = new Uint32Array(total);
    for (let j = 0; j < total; j++) order[j] = j;
    const dir = desc ? -1 : 1;
    // Missing values stay last in both directions.
    t.order = order.sort((a, b) => {
      const ea = vals[a] === null || vals[a] === undefined, eb = vals[b] === null || vals[b] === undefined;
      if (ea || eb) return ea === eb ? a - b : ea ? 1 : -1;
      return dir * compareJson(vals[a], vals[b]) || a - b;
    });
  }
  tableRows(start: number, count: number): TablePage {
    const t = this.table;
    if (!t) return { keys: [], cells: [] };
    const total = t.keys ? t.keys.length : (t.c as unknown[]).length;
    const keys: (string | number)[] = [], cells: string[][] = [];
    for (let n = Math.max(0, start); n < Math.min(total, start + count); n++) {
      const { key, v } = this.tableRow(n);
      keys.push(key);
      cells.push(t.cols.map((p) => cellText(getIn(v, p))));
    }
    return { keys, cells };
  }
  tableCsv(): Blob {
    const t = this.table;
    if (!t) return new Blob([''], { type: 'text/csv' });
    const total = t.keys ? t.keys.length : (t.c as unknown[]).length;
    const parts: string[] = [[t.keys ? 'key' : '#', ...t.cols.map((c) => (c.length ? c.join('.') : 'value'))].map(csvCell).join(',') + '\n'];
    let buf = '';
    for (let n = 0; n < total; n++) {
      const { key, v } = this.tableRow(n);
      buf += [csvCell(key), ...t.cols.map((p) => csvCell(getIn(v, p)))].join(',') + '\n';
      if (buf.length > 1_000_000) { parts.push(buf); buf = ''; }
    }
    parts.push(buf);
    return new Blob(parts, { type: 'text/csv' });
  }
  /** Reorder the array in the document to match the table's current sort. */
  tableApplySort(): Snap {
    const t = this.table;
    if (!t || !t.order || !Array.isArray(t.c)) return this.snap();
    const c = t.c, order = t.order;
    this.mutate(c, () => { const copy = c.slice(); for (let j = 0; j < order.length; j++) c[j] = copy[order[j]]; });
    return this.changed();
  }
}
