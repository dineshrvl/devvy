/** Transform steps: JavaScript in the sandbox, plus no-code transforms on lists, tables, text and JSON. */
import { evaluate, getProp, resolveDeep, resolveTemplate, truthy, type EvalInfo } from '../expr';
import type { DataType } from '../model';
import { coerce, isFile, isTable, parseCsv, recordsToTable, tableToCsv, tableToRecords, toText, type WfTable } from '../values';
import { choice, type StepContext, type StepKind } from './types';

// ---------- helpers ----------
interface Listish { items: unknown[]; wasTable: boolean }
async function listOf(v: unknown): Promise<Listish> {
  if (isTable(v)) return { items: tableToRecords(v), wasTable: true };
  if (Array.isArray(v)) return { items: v, wasTable: false };
  if (typeof v === 'string') {
    const t = v.trim();
    if (t.startsWith('[') || t.startsWith('{')) { const j = await coerce(v, 'json', 'data'); return { items: Array.isArray(j) ? j : [j], wasTable: false }; }
    return { items: tableToRecords(parseCsv(v)), wasTable: true };
  }
  if (v === undefined || v === null) return { items: [], wasTable: false };
  return { items: [v], wasTable: false };
}
const back = (items: unknown[], wasTable: boolean): unknown => (wasTable && items.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? recordsToTable(items) : items);
const path = (o: unknown, p: string) => p.split('.').filter(Boolean).reduce<unknown>((x, k) => getProp(x, k), o);
const itemScope = (ctx: StepContext, item: unknown, index: number) => ({ ...ctx.scope, item, index, value: item });
const missingInfo = (): EvalInfo => ({ missing: new Set() });
const fieldList = (s: unknown) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null || a === '') return 1;
  if (b === undefined || b === null || b === '') return -1;
  const na = Number(a), nb = Number(b);
  if (typeof a !== 'object' && typeof b !== 'object' && !Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  return toText(a).localeCompare(toText(b), undefined, { numeric: true, sensitivity: 'base' });
}
const DATA_IN = { id: 'data', label: 'Data', type: 'any' as DataType, required: true, hint: 'A JSON list, a table or CSV text' };

// ---------- JavaScript ----------
const JS_TEMPLATE = `// input is the value on the Input port; inputs holds every port by name.
// vars holds the active environment's variables (secret ones only if this workflow may use them).
// Return the result. console.log lines appear in the run log.
return input;
`;
function plain(v: unknown): unknown {
  if (isTable(v)) return { columns: v.columns, rows: v.rows };
  if (isFile(v)) return { name: v.name, type: v.type, size: v.size };
  if (Array.isArray(v)) return v.map(plain);
  return v;
}

export const jsStep: StepKind = {
  kind: 'js', label: 'JavaScript', group: 'transform', icon: 'Braces',
  description: 'Your own JavaScript, run in the same sandbox as user tools: no network, no access to the app, stopped after the time limit.',
  settings: [
    { id: 'code', label: 'Code', kind: 'code', language: 'javascript', default: JS_TEMPLATE },
    { id: 'timeout', label: 'Time limit', kind: 'number', default: 5, help: 'Seconds. The code is stopped after this.' },
  ],
  create: () => ({ settings: { code: JS_TEMPLATE, timeout: 5 } }),
  ports: () => ({
    inputs: [{ id: 'input', label: 'Input', type: 'any' }, { id: 'second', label: 'Second input', type: 'any' }],
    outputs: [{ id: 'output', label: 'Result', type: 'any', primary: true }, { id: 'logs', label: 'Console', type: 'text' }],
  }),
  async run(ctx) {
    if (!ctx.host.runCode) throw new Error('JavaScript steps need the sandbox, which is not available here.');
    const inputs = Object.fromEntries(Object.entries(ctx.inputs).map(([k, v]) => [k, plain(v)]));
    const vars = Object.fromEntries(ctx.host.env.filter((v) => v.key).map((v) => [v.key, v.value]));
    const code = `const inputs = options.__inputs; input = inputs.input; delete options.__inputs;\n${ctx.settings.code ?? ''}`;
    const r = await ctx.host.runCode(code, { input: '', options: { __inputs: inputs }, vars }, { timeoutMs: Math.max(0.1, Number(ctx.settings.timeout) || 5) * 1000, signal: ctx.signal });
    r.logs.forEach((l) => ctx.log(l));
    if (!r.ok) throw new Error(r.error || 'The code failed.');
    let output: unknown = r.text ?? '';
    if (r.json) { try { output = JSON.parse(r.text ?? 'null'); } catch { /* keep text */ } }
    return { output, logs: r.logs.join('\n') };
  },
};

// ---------- no-code ----------
export const pickStep: StepKind = {
  kind: 'pick', label: 'Pick and rename fields', group: 'transform', icon: 'Columns3',
  description: 'Keeps only the fields you list, in that order, optionally under new names. Works on a list of objects, a table or one object.',
  settings: [{ id: 'fields', label: 'Fields', kind: 'text', placeholder: 'id, name as full_name, address.city as city', help: 'Comma-separated. "a.b as c" reads a nested field and names it c.' }],
  create: () => ({ settings: { fields: '' } }),
  ports: () => ({ inputs: [DATA_IN], outputs: [{ id: 'output', label: 'Result', type: 'any', primary: true }] }),
  async run(ctx) {
    const specs = fieldList(ctx.settings.fields).map((f) => { const m = /^(.+?)\s+as\s+(.+)$/i.exec(f); const from = (m ? m[1] : f).trim(); return { from, to: (m ? m[2] : from.split('.').pop()!).trim() }; });
    if (!specs.length) throw new Error('List at least one field to keep.');
    const one = (o: unknown) => Object.fromEntries(specs.map((s) => [s.to, path(o, s.from)]));
    const v = ctx.inputs.data;
    if (v && typeof v === 'object' && !Array.isArray(v) && !isTable(v)) return { output: one(v) };
    const { items, wasTable } = await listOf(v);
    return { output: back(items.map(one), wasTable) };
  },
};

export const filterStep: StepKind = {
  kind: 'filter', label: 'Filter rows', group: 'transform', icon: 'Filter',
  description: 'Keeps the items for which a condition is true. In the condition, item is the current row and index its position (from 0).',
  settings: [{ id: 'where', label: 'Keep when', kind: 'expr', placeholder: 'item.age >= 18 && item.country == "NL"' }],
  create: () => ({ settings: { where: '' } }),
  ports: () => ({ inputs: [DATA_IN], outputs: [{ id: 'output', label: 'Kept', type: 'any', primary: true }, { id: 'rejected', label: 'Left out', type: 'any' }, { id: 'count', label: 'Count kept', type: 'number' }] }),
  async run(ctx) {
    const expr = String(ctx.settings.where ?? '').trim();
    if (!expr) throw new Error('Write the condition rows must meet.');
    const { items, wasTable } = await listOf(ctx.inputs.data);
    const kept: unknown[] = [], out: unknown[] = [];
    items.forEach((item, i) => (truthy(evaluate(expr, itemScope(ctx, item, i), missingInfo())) ? kept : out).push(item));
    return { output: back(kept, wasTable), rejected: back(out, wasTable), count: kept.length };
  },
};

export const mapStep: StepKind = {
  kind: 'map', label: 'Map each item', group: 'transform', icon: 'Shuffle',
  description: 'Turns every item into something new: an expression (item.price * 2), a text template ("{{item.first}} {{item.last}}") or a JSON template ({"id": "{{item.id}}"}).',
  settings: [{ id: 'template', label: 'Each item becomes', kind: 'expr', placeholder: '{"name": "{{item.first}} {{item.last}}", "age": "{{item.age}}"}' }],
  create: () => ({ settings: { template: '' } }),
  ports: () => ({ inputs: [DATA_IN], outputs: [{ id: 'output', label: 'Result', type: 'any', primary: true }] }),
  async run(ctx) {
    const tpl = String(ctx.settings.template ?? '').trim();
    if (!tpl) throw new Error('Write what each item becomes.');
    let json: unknown;
    if (/^[[{]/.test(tpl)) { try { json = JSON.parse(tpl); } catch { /* an expression such as [item.a, item.b] */ } }
    const { items, wasTable } = await listOf(ctx.inputs.data);
    const out = items.map((item, i) => {
      const scope = itemScope(ctx, item, i);
      if (json !== undefined) return resolveDeep(json, scope, missingInfo());
      if (tpl.includes('{{')) return resolveTemplate(tpl, scope, missingInfo());
      return evaluate(tpl, scope, missingInfo());
    });
    return { output: back(out, wasTable) };
  },
};

export const sortStep: StepKind = {
  kind: 'sort', label: 'Sort', group: 'transform', icon: 'ArrowDownWideNarrow',
  description: 'Sorts a list or table by one or more fields. Numbers sort as numbers; empty values go last.',
  settings: [
    { id: 'by', label: 'Sort by', kind: 'text', placeholder: 'last_name, -age', help: 'Comma-separated fields; put - before a field to reverse it. Leave empty to sort plain values.' },
    { id: 'dir', label: 'Direction', kind: 'select', choices: choice(['asc', 'Ascending'], ['desc', 'Descending']), default: 'asc' },
  ],
  create: () => ({ settings: { by: '', dir: 'asc' } }),
  ports: () => ({ inputs: [DATA_IN], outputs: [{ id: 'output', label: 'Sorted', type: 'any', primary: true }] }),
  async run(ctx) {
    const keys = fieldList(ctx.settings.by).map((k) => (k.startsWith('-') ? { k: k.slice(1), d: -1 } : { k, d: 1 }));
    const dir = ctx.settings.dir === 'desc' ? -1 : 1;
    const v = ctx.inputs.data;
    const { items, wasTable } = typeof v === 'string' && !/^\s*[[{]/.test(v) && !v.includes(',') ? { items: v.split(/\r?\n/), wasTable: false } : await listOf(v);
    const sorted = [...items].sort((a, b) => {
      if (!keys.length) return dir * compareValues(a, b);
      for (const { k, d } of keys) { const c = compareValues(path(a, k), path(b, k)); if (c) return c * d * dir; }
      return 0;
    });
    return { output: typeof v === 'string' && !wasTable && !/^\s*[[{]/.test(v) ? sorted.join('\n') : back(sorted, wasTable) };
  },
};

export const dedupeStep: StepKind = {
  kind: 'dedupe', label: 'Remove duplicates', group: 'transform', icon: 'CopyMinus',
  description: 'Keeps the first of each set of equal items. Compare whole items, or only the fields you list.',
  settings: [
    { id: 'by', label: 'Compare fields', kind: 'text', placeholder: 'email', help: 'Comma-separated. Empty compares whole items (or lines, for text).' },
    { id: 'ci', label: 'Ignore case', kind: 'toggle', default: false },
  ],
  create: () => ({ settings: { by: '', ci: false } }),
  ports: () => ({ inputs: [DATA_IN], outputs: [{ id: 'output', label: 'Unique', type: 'any', primary: true }, { id: 'removed', label: 'Removed', type: 'number' }] }),
  async run(ctx) {
    const v = ctx.inputs.data;
    const lines = typeof v === 'string' && !/^\s*[[{]/.test(v) && !v.includes(',');
    const { items, wasTable } = lines ? { items: (v as string).split(/\r?\n/), wasTable: false } : await listOf(v);
    const by = fieldList(ctx.settings.by);
    const seen = new Set<string>();
    const out = items.filter((it) => {
      let k = JSON.stringify(by.length ? by.map((f) => path(it, f)) : it);
      if (ctx.settings.ci) k = k.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
    return { output: lines ? (out as string[]).join('\n') : back(out, wasTable), removed: items.length - out.length };
  },
};

export const joinStep: StepKind = {
  kind: 'join', label: 'Join two tables', group: 'transform', icon: 'Merge',
  description: 'Combines rows of two lists or tables that share a key, like a database join. Right-side fields whose names are taken get a right_ prefix.',
  settings: [
    { id: 'leftKey', label: 'Left key', kind: 'text', placeholder: 'id' },
    { id: 'rightKey', label: 'Right key', kind: 'text', placeholder: 'user_id', help: 'Empty uses the left key name.' },
    { id: 'type', label: 'Join', kind: 'select', choices: choice(['inner', 'Only matching rows (inner)'], ['left', 'All left rows (left)'], ['full', 'All rows from both (full)']), default: 'inner' },
  ],
  create: () => ({ settings: { leftKey: 'id', rightKey: '', type: 'inner' } }),
  ports: () => ({
    inputs: [{ id: 'left', label: 'Left', type: 'any', required: true }, { id: 'right', label: 'Right', type: 'any', required: true }],
    outputs: [{ id: 'output', label: 'Joined', type: 'any', primary: true }],
  }),
  async run(ctx) {
    const lk = String(ctx.settings.leftKey ?? '').trim();
    const rk = String(ctx.settings.rightKey ?? '').trim() || lk;
    if (!lk) throw new Error('Set the key field to join on.');
    const L = await listOf(ctx.inputs.left), R = await listOf(ctx.inputs.right);
    const index = new Map<string, Record<string, unknown>[]>();
    for (const r of R.items as Record<string, unknown>[]) { const k = toText(path(r, rk)); index.set(k, [...(index.get(k) ?? []), r]); }
    const used = new Set<Record<string, unknown>>();
    const merge = (l: Record<string, unknown>, r?: Record<string, unknown>) => {
      const o: Record<string, unknown> = { ...l };
      for (const [k, v] of Object.entries(r ?? {})) { if (k === rk && rk === lk) continue; o[k in o ? `right_${k}` : k] = v; }
      return o;
    };
    const out: Record<string, unknown>[] = [];
    for (const l of L.items as Record<string, unknown>[]) {
      const hits = index.get(toText(path(l, lk))) ?? [];
      if (hits.length) hits.forEach((r) => { used.add(r); out.push(merge(l, r)); });
      else if (ctx.settings.type !== 'inner') out.push(merge(l));
    }
    if (ctx.settings.type === 'full') for (const r of R.items as Record<string, unknown>[]) if (!used.has(r)) out.push(merge(rk === lk ? { [lk]: path(r, rk) } : {}, r));
    return { output: back(out, L.wasTable || R.wasTable) };
  },
};

export const splitStep: StepKind = {
  kind: 'split', label: 'Split text', group: 'transform', icon: 'SplitSquareHorizontal',
  description: 'Splits text into a list: by lines, commas, a separator you choose, or a regular expression.',
  settings: [
    { id: 'by', label: 'Split at', kind: 'select', choices: choice(['lines', 'Each line'], ['comma', 'Commas'], ['whitespace', 'Spaces and line breaks'], ['custom', 'This text'], ['regex', 'Regular expression']), default: 'lines' },
    { id: 'sep', label: 'Separator', kind: 'text', showIf: (s) => s.by === 'custom' || s.by === 'regex', placeholder: ';' },
    { id: 'trim', label: 'Trim each part', kind: 'toggle', default: true },
    { id: 'dropEmpty', label: 'Drop empty parts', kind: 'toggle', default: true },
  ],
  create: () => ({ settings: { by: 'lines', trim: true, dropEmpty: true } }),
  ports: () => ({ inputs: [{ id: 'text', label: 'Text', type: 'text', required: true }], outputs: [{ id: 'output', label: 'Parts', type: 'json', primary: true }, { id: 'count', label: 'Count', type: 'number' }] }),
  async run(ctx) {
    const t = String(ctx.inputs.text ?? '');
    const by = ctx.settings.by ?? 'lines';
    let parts: string[];
    if (by === 'lines') parts = t.split(/\r?\n/);
    else if (by === 'comma') parts = t.split(',');
    else if (by === 'whitespace') parts = t.split(/\s+/);
    else if (by === 'regex') { let re: RegExp; try { re = new RegExp(String(ctx.settings.sep ?? '')); } catch (e) { throw new Error(`The regular expression is not valid: ${(e as Error).message}`); } parts = t.split(re); }
    else parts = t.split(String(ctx.settings.sep ?? ''));
    if (ctx.settings.trim !== false) parts = parts.map((p) => (p ?? '').trim());
    if (ctx.settings.dropEmpty !== false) parts = parts.filter((p) => p !== '' && p !== undefined);
    return { output: parts, count: parts.length };
  },
};

function deepMerge(a: unknown, b: unknown): unknown {
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const o: Record<string, unknown> = { ...(a as Record<string, unknown>) };
    for (const [k, v] of Object.entries(b)) { if (k === '__proto__') continue; o[k] = k in o ? deepMerge(o[k], v) : v; }
    return o;
  }
  return b === undefined ? a : b;
}

export const mergeJsonStep: StepKind = {
  kind: 'merge-json', label: 'Merge JSON', group: 'transform', icon: 'Combine',
  description: 'Combines two JSON values: objects field by field (deep or top level only), or two lists one after the other.',
  settings: [{ id: 'how', label: 'How', kind: 'select', choices: choice(['deep', 'Deep merge (B wins)'], ['shallow', 'Top-level fields only (B wins)'], ['concat', 'Join lists']), default: 'deep' }],
  create: () => ({ settings: { how: 'deep' } }),
  ports: () => ({ inputs: [{ id: 'a', label: 'A', type: 'json', required: true }, { id: 'b', label: 'B', type: 'json' }], outputs: [{ id: 'output', label: 'Merged', type: 'json', primary: true }] }),
  async run(ctx) {
    const { a, b } = ctx.inputs;
    if (ctx.settings.how === 'concat') return { output: [...(Array.isArray(a) ? a : [a]), ...(b === undefined ? [] : Array.isArray(b) ? b : [b])] };
    if (ctx.settings.how === 'shallow') return { output: { ...(a as object), ...(b as object) } };
    return { output: deepMerge(a, b) };
  },
};

export const parseStep: StepKind = {
  kind: 'parse', label: 'Parse', group: 'transform', icon: 'FileJson',
  description: 'Reads text as data: JSON, CSV or TSV (a table), YAML, JSON Lines, or one item per line.',
  settings: [{ id: 'format', label: 'Format', kind: 'select', choices: choice(['auto', 'Detect'], ['json', 'JSON'], ['csv', 'CSV'], ['tsv', 'TSV'], ['yaml', 'YAML'], ['ndjson', 'JSON Lines'], ['lines', 'Lines']), default: 'auto' }],
  create: () => ({ settings: { format: 'auto' } }),
  ports: (step) => ({
    inputs: [{ id: 'text', label: 'Text', type: 'text', required: true }],
    outputs: [{ id: 'output', label: 'Data', type: step.settings.format === 'csv' || step.settings.format === 'tsv' ? 'table' : step.settings.format === 'auto' ? 'any' : 'json', primary: true }],
  }),
  async run(ctx) {
    const t = String(ctx.inputs.text ?? '');
    let f = ctx.settings.format ?? 'auto';
    if (f === 'auto') { const s = t.trim(); f = /^[[{]/.test(s) ? (s.split('\n').length > 1 && /^\{.*\}$/m.test(s.split('\n')[1] ?? '') && !s.startsWith('[') ? 'ndjson' : 'json') : /^[\w"' -]+,/.test(s) ? 'csv' : /\t/.test(s.split('\n')[0]) ? 'tsv' : /^[\w-]+\s*:/m.test(s) ? 'yaml' : 'lines'; }
    switch (f) {
      case 'json': return { output: await coerce(t, 'json', 'text') };
      case 'csv': return { output: parseCsv(t, ',') };
      case 'tsv': return { output: parseCsv(t, '\t') };
      case 'yaml': { const YAML = await import('yaml'); try { return { output: YAML.parse(t) }; } catch (e) { throw new Error(`The text is not valid YAML: ${(e as Error).message.split('\n')[0]}`); } }
      case 'ndjson': return { output: t.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => { try { return JSON.parse(l); } catch { throw new Error(`Line ${i + 1} is not valid JSON.`); } }) };
      default: return { output: t.split(/\r?\n/).filter((l) => l.trim() !== '') };
    }
  },
};

export const stringifyStep: StepKind = {
  kind: 'stringify', label: 'Format as text', group: 'transform', icon: 'FileText',
  description: 'Writes data as text: JSON (pretty or compact), YAML, CSV, JSON Lines, or one item per line.',
  settings: [
    { id: 'format', label: 'Format', kind: 'select', choices: choice(['json', 'JSON'], ['yaml', 'YAML'], ['csv', 'CSV'], ['ndjson', 'JSON Lines'], ['lines', 'Lines']), default: 'json' },
    { id: 'indent', label: 'Indent', kind: 'select', choices: choice(['2', '2 spaces'], ['4', '4 spaces'], ['0', 'None (one line)']), default: '2', showIf: (s) => !s.format || s.format === 'json' },
  ],
  create: () => ({ settings: { format: 'json', indent: '2' } }),
  ports: () => ({ inputs: [{ id: 'data', label: 'Data', type: 'any', required: true }], outputs: [{ id: 'output', label: 'Text', type: 'text', primary: true }] }),
  async run(ctx) {
    const v = ctx.inputs.data;
    const data = isTable(v) ? tableToRecords(v) : v;
    switch (ctx.settings.format ?? 'json') {
      case 'yaml': { const YAML = await import('yaml'); return { output: YAML.stringify(data) }; }
      case 'csv': return { output: tableToCsv(isTable(v) ? v : (await coerce(v, 'table', 'data')) as WfTable) };
      case 'ndjson': return { output: (Array.isArray(data) ? data : [data]).map((x) => JSON.stringify(x)).join('\n') };
      case 'lines': return { output: (Array.isArray(data) ? data : [data]).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') };
      default: return { output: typeof data === 'string' ? data : JSON.stringify(data, null, Number(ctx.settings.indent ?? 2)) };
    }
  },
};

export const toTableStep: StepKind = {
  kind: 'to-table', label: 'Make table', group: 'transform', icon: 'Table2',
  description: 'Turns a list of objects, JSON text or CSV text into a table, with one column per field.',
  ports: () => ({ inputs: [{ id: 'data', label: 'Data', type: 'any', required: true }], outputs: [{ id: 'output', label: 'Table', type: 'table', primary: true }, { id: 'rows', label: 'Row count', type: 'number' }] }),
  async run(ctx) {
    const t = (await coerce(ctx.inputs.data, 'table', 'data')) as WfTable;
    return { output: t, rows: t.rows.length };
  },
};
