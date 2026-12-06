/**
 * The stateful side of the JSON screens: holds parsed documents and full results so the page
 * only ever receives small previews and pages of tree rows. Runs inside json.worker.ts; the
 * same class runs on the page when Workers are not available, and in tests.
 */
import {
  aggregateDoc, childRows, containersToDepth, docStats, fieldPaths, filterDoc, formatOutput, getAt, mergeDocs, parseLoose, queryDoc, rowOf,
  searchDoc, toJsonPath, toPointer, typeOf, type AggSpec, type FilterSpec, type MergeSpec, type OutFormat, type ParseError, type ParseKind,
  type Row, type SearchSpec, type Seg, type JsonType,
} from './core';

/** Longest text handed to an editor on the page. The full result stays here for Copy and Download. */
export const PREVIEW_CHARS = 1_500_000;
/** Files up to this size are also shown (and editable) in the input editor. */
export const EDITABLE_BYTES = 2_000_000;

export interface DocInfo {
  ok: boolean; kind?: ParseKind; type?: JsonType; count?: number; bytes: number; nodes?: number; depth?: number; ms?: number;
  error?: ParseError; text?: string; head?: string;
}
export interface Preview { preview: string; truncated: boolean; chars: number; key: string }
export interface QueryRow { path: string; pointer: string; segs: Seg[]; type: JsonType; preview: string }
export interface ExtractItem { name: string; expr: string; as?: 'values' | 'paths' | 'pointers' | 'both'; first?: boolean; off?: boolean }

const short = (v: any, n = 120) => { const s = typeof v === 'string' ? v : JSON.stringify(v) ?? 'undefined'; return s.length > n ? `${s.slice(0, n)}...` : s; };

export class JsonEngine {
  private docs = new Map<string, any>();
  private keeps = new Map<string, Set<string>>();
  private results = new Map<string, string>();

  private doc(slot: string): any {
    if (!this.docs.has(slot)) throw new Error('No valid JSON loaded yet.');
    return this.docs.get(slot);
  }
  private keep(key: string, text: string): Preview {
    this.results.set(key, text);
    const truncated = text.length > PREVIEW_CHARS;
    return { preview: truncated ? text.slice(0, PREVIEW_CHARS) : text, truncated, chars: text.length, key };
  }
  private shape(hits: { value: any; path: Seg[] }[], as: ExtractItem['as'], first?: boolean): any {
    const one = (h: { value: any; path: Seg[] }) => (as === 'paths' ? toJsonPath(h.path) : as === 'pointers' ? toPointer(h.path) : as === 'both' ? { path: toJsonPath(h.path), value: h.value } : h.value);
    return first ? (hits.length ? one(hits[0]) : null) : hits.map(one);
  }

  async call(op: string, a: any): Promise<any> {
    switch (op) {
      case 'load': {
        const t0 = Date.now();
        const fromFile = !!a.file;
        const text: string = fromFile ? await (a.file as Blob).text() : String(a.text ?? '');
        const bytes = fromFile ? (a.file as Blob).size : text.length;
        this.keeps.delete(a.slot);
        const r = parseLoose(text);
        const extra = fromFile ? (bytes <= EDITABLE_BYTES ? { text } : { head: text.slice(0, 100_000) }) : {};
        if (!r.ok) { this.docs.delete(a.slot); return { ok: false, bytes, error: r.error, ...extra } as DocInfo; }
        this.docs.set(a.slot, r.value);
        const t = typeOf(r.value);
        const stats = a.stats ? docStats(r.value) : {};
        return { ok: true, kind: r.kind, type: t, count: t === 'array' ? r.value.length : t === 'object' ? Object.keys(r.value).length : 0, bytes, ms: Date.now() - t0, ...stats, ...extra } as DocInfo;
      }
      case 'drop': this.docs.delete(a.slot); this.keeps.delete(a.slot); return true;
      case 'root': return rowOf('$', this.doc(a.slot));
      case 'children': {
        const node = getAt(this.doc(a.slot), a.path);
        return childRows(node, a.offset ?? 0, a.limit ?? 200, { sortKeys: a.sortKeys, keep: a.filtered ? this.keeps.get(a.slot) ?? null : null, pointer: toPointer(a.path) });
      }
      case 'locate': {
        // position of each step of a path among its parent's listed children (after sorting and filtering)
        const out: number[] = []; let node = this.doc(a.slot); const path: Seg[] = a.path;
        const keep = a.filtered ? this.keeps.get(a.slot) ?? null : null;
        for (let i = 0; i < path.length; i++) {
          if (node === null || typeof node !== 'object') break;
          let keys: Seg[] = Array.isArray(node) ? node.map((_: any, j: number) => j) : Object.keys(node);
          if (!Array.isArray(node) && a.sortKeys) keys = [...(keys as string[])].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
          if (keep) { const base = toPointer(path.slice(0, i)); keys = keys.filter((k) => keep.has(base + toPointer([k]))); }
          out.push(Math.max(0, keys.indexOf(path[i])));
          node = node[path[i] as any];
        }
        return out;
      }
      case 'expand': return containersToDepth(this.doc(a.slot), a.depth, a.cap ?? 3000);
      case 'search': {
        if (!a.spec?.q) { this.keeps.delete(a.slot); return { matches: [], total: 0, truncated: false }; }
        const r = searchDoc(this.doc(a.slot), a.spec as SearchSpec, a.cap ?? 5000);
        this.keeps.set(a.slot, r.keep);
        return { matches: r.matches, total: r.total, truncated: r.truncated };
      }
      case 'value': {
        const v = getAt(this.doc(a.slot), a.path);
        return a.raw && typeof v === 'string' ? v : JSON.stringify(v, null, a.indent ?? 2) ?? '';
      }
      case 'node': {
        const v = getAt(this.doc(a.slot), a.path);
        const text = JSON.stringify(v, null, 2) ?? '';
        return { row: rowOf(a.path.length ? a.path[a.path.length - 1] : '$', v), ...this.keep(a.key ?? `node:${a.slot}`, text) };
      }
      case 'pretty': return formatOutput(this.doc(a.slot), a.format ?? 'json', a.indent ?? 2);
      case 'fields': return fieldPaths(this.doc(a.slot), a.at ?? '');
      case 'query': {
        const t0 = Date.now();
        const hits = queryDoc(this.doc(a.slot), a.expr);
        const rows: QueryRow[] = hits.slice(0, a.rows ?? 500).map((h) => ({ path: toJsonPath(h.path), pointer: toPointer(h.path), segs: h.path, type: typeOf(h.value), preview: short(h.value) }));
        const text = formatOutput(this.shape(hits, a.as, a.first), (a.format ?? 'json') as OutFormat, a.indent ?? 2);
        return { ...this.keep(a.key ?? `query:${a.slot}`, text), count: hits.length, rows, ms: Date.now() - t0 };
      }
      case 'extract': {
        const doc = this.doc(a.slot); const combined: Record<string, any> = {};
        const outputs = (a.items as ExtractItem[]).filter((it) => !it.off && it.expr.trim()).map((it, i) => {
          const name = it.name.trim() || `result${i + 1}`;
          try {
            const hits = queryDoc(doc, it.expr);
            const value = this.shape(hits, it.as, it.first);
            combined[name] = value;
            return { name, expr: it.expr, count: hits.length, error: null as string | null, sample: short(value, 200) };
          } catch (e) { return { name, expr: it.expr, count: 0, error: String((e as Error).message), sample: '' }; }
        });
        const names = Object.keys(combined);
        const value = a.single && names.length === 1 ? combined[names[0]] : combined;
        return { ...this.keep(a.key ?? `extract:${a.slot}`, formatOutput(value, (a.format ?? 'json') as OutFormat, a.indent ?? 2)), outputs };
      }
      case 'filter': {
        const t0 = Date.now();
        const r = filterDoc(this.doc(a.slot), a.spec as FilterSpec);
        return { ...this.keep(a.key ?? `filter:${a.slot}`, formatOutput(r.result, (a.format ?? 'json') as OutFormat, a.indent ?? 2)), total: r.total, matched: r.matched, returned: r.returned, ms: Date.now() - t0 };
      }
      case 'aggregate': {
        const r = aggregateDoc(this.doc(a.slot), a.spec as AggSpec);
        return { ...this.keep(a.key ?? `agg:${a.slot}`, formatOutput(r.result, (a.format ?? 'json') as OutFormat, a.indent ?? 2)), groups: r.groups, items: r.items };
      }
      case 'merge': {
        const docs = (a.inputs as { slot: string; name: string }[]).filter((d) => this.docs.has(d.slot)).map((d) => ({ name: d.name, value: this.docs.get(d.slot) }));
        if (!docs.length) throw new Error('Add at least one valid JSON input.');
        const r = mergeDocs(docs, a.spec as MergeSpec);
        if (a.then) {
          // aggregate the merged result without sending it to the page and back
          const g = aggregateDoc(r.result, a.then as AggSpec);
          return { ...this.keep(a.key ?? 'merge', formatOutput(g.result, (a.format ?? 'json') as OutFormat, a.indent ?? 2)), conflicts: r.conflicts, conflictCount: r.conflictCount, note: `${r.note} Then ${g.items} items aggregated into ${g.groups} group${g.groups === 1 ? '' : 's'}.`, used: docs.length };
        }
        return { ...this.keep(a.key ?? 'merge', formatOutput(r.result, (a.format ?? 'json') as OutFormat, a.indent ?? 2)), conflicts: r.conflicts, conflictCount: r.conflictCount, note: r.note, used: docs.length };
      }
      case 'mergedFields': {
        const docs = (a.inputs as { slot: string; name: string }[]).filter((d) => this.docs.has(d.slot)).map((d) => ({ name: d.name, value: this.docs.get(d.slot) }));
        if (!docs.length) return [];
        try { return fieldPaths(mergeDocs(docs, a.spec as MergeSpec).result); } catch { return fieldPaths(docs[0].value); }
      }
      case 'full': return this.results.get(a.key) ?? '';
      default: throw new Error(`Unknown operation: ${op}`);
    }
  }
}
export type { Row };
