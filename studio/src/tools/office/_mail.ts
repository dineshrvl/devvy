/**
 * Mail merge logic: read the data file, find the template's fields, build one record per document,
 * fill the template with docxtemplater and join or package the results. No UI here, so it runs in tests.
 */
import { NS, blobOf, bytesOf, els, kids, parseXml, safeName, xmlString } from './_ooxml';
import { W, bodyOf, copyNamespaces, wEl } from './_word';
import { putOrdered } from './_wordEdit';

export type Row = Record<string, unknown>;
export interface Data { rows: Row[]; columns: string[]; sheets: string[]; sheet: string; note: string }

/** Read CSV, TSV, a spreadsheet or JSON into rows of named values. */
export async function readData(file: File, sheet?: string): Promise<Data> {
  const name = file.name.toLowerCase();
  const columnsOf = (rows: Row[]) => { const cols: string[] = []; for (const r of rows.slice(0, 500)) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k); return cols; };
  if (/\.json$/.test(name)) {
    let v: unknown;
    try { v = JSON.parse(await file.text()); } catch (e) { throw new Error(`The JSON file is not valid: ${(e as Error).message}`); }
    let rows: unknown = v, note = '';
    if (!Array.isArray(v) && v && typeof v === 'object') {
      const key = Object.keys(v).find((k) => Array.isArray((v as Row)[k]) && ((v as Row)[k] as unknown[]).every((x) => x && typeof x === 'object'));
      if (key && ((v as Row)[key] as unknown[]).length) { rows = (v as Row)[key]; note = `Records are taken from "${key}".`; } else rows = [v];
    }
    if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === 'object' && !Array.isArray(r))) throw new Error('The JSON must be an array of objects, one object per document.');
    return { rows: rows as Row[], columns: columnsOf(rows as Row[]), sheets: [], sheet: '', note };
  }
  if (/\.(xlsx|xlsm|xlsb|xls|ods)$/.test(name)) {
    const XLSX = await import('xlsx');
    let wb: import('xlsx').WorkBook;
    const { withAstralCharacters } = await import('~/legacy/sheet/xml-chars');
    try { wb = XLSX.read(withAstralCharacters(await bytesOf(file)), { type: 'array', cellDates: true }); } catch { throw new Error('The spreadsheet could not be read.'); }
    const use = sheet && wb.SheetNames.includes(sheet) ? sheet : wb.SheetNames[0];
    // Values are taken as displayed in the sheet (dates and currency as formatted), which is what a letter should show.
    const rows = XLSX.utils.sheet_to_json<Row>(wb.Sheets[use], { defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
    return { rows, columns: columnsOf(rows), sheets: wb.SheetNames, sheet: use, note: '' };
  }
  const { default: Papa } = await import('papaparse');
  const { decodeText } = await import('./_excel');
  const res = Papa.parse<Row>(decodeText(await bytesOf(file)).replace(/^﻿/, ''), { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
  if (!res.meta.fields?.length) throw new Error('The data file has no header row. The first row must name the columns.');
  return { rows: res.data, columns: res.meta.fields.filter(Boolean), sheets: [], sheet: '', note: res.errors.length ? `${res.errors.length} row${res.errors.length === 1 ? '' : 's'} had the wrong number of columns.` : '' };
}

// ---------------------------------------------------------------------------------------------
// Template language: {field}, {#section}...{/section}, {^inverted}...{/inverted}, plus a few extras

const FILTERS: Record<string, (v: unknown, arg?: string) => unknown> = {
  upper: (v) => String(v ?? '').toUpperCase(),
  lower: (v) => String(v ?? '').toLowerCase(),
  title: (v) => String(v ?? '').toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()),
  trim: (v) => String(v ?? '').trim(),
  default: (v, arg) => (v == null || v === '' ? arg ?? '' : v),
  number: (v, arg) => { const n = Number(String(v).replace(/,/g, '')); return isFinite(n) && String(v).trim() !== '' ? n.toLocaleString('en-GB', { minimumFractionDigits: Number(arg) || 0, maximumFractionDigits: Number(arg) || 0 }) : v; },
};
export const FILTER_NAMES = Object.keys(FILTERS);

export interface Expr { path: string; op?: string; right?: string; filters: { name: string; arg?: string }[] }
/** Split a tag such as `total >= 100` or `name | upper` into its parts. */
export function parseTag(tag: string): Expr {
  const parts = tag.split(/\s*\|\s*(?=[a-z]+(?::|$|\s*\|))/);
  const filters = parts.slice(1).map((f) => { const m = /^([a-z]+)(?::\s*(.*))?$/s.exec(f.trim()); return { name: m?.[1] ?? f.trim(), arg: m?.[2]?.trim().replace(/^(["'])(.*)\1$/, '$2') }; }).filter((f) => FILTERS[f.name]);
  const expr = filters.length ? parts[0].trim() : tag.trim();
  const m = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/.exec(expr);
  return m ? { path: m[1].trim(), op: m[2], right: m[3].trim(), filters } : { path: expr, filters };
}
function lookup(scope: unknown, path: string): unknown {
  if (scope == null || typeof scope !== 'object') return undefined;
  if (path in (scope as Row)) return (scope as Row)[path];
  let v: unknown = scope;
  for (const seg of path.split('.')) { if (v == null || typeof v !== 'object' || !(seg in (v as Row))) return undefined; v = (v as Row)[seg]; }
  return v;
}
const numeric = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v.replace(/,/g, ''))) ? Number(v.replace(/,/g, '')) : NaN);
function literal(src: string, scope: unknown): unknown {
  const q = /^(["'“‘])(.*)["'”’]$/s.exec(src);
  if (q) return q[2];
  if (src === 'true') return true;
  if (src === 'false') return false;
  if (isFinite(Number(src))) return Number(src);
  return lookup(scope, src) ?? src;
}
/** The docxtemplater parser: field lookup with dotted paths, comparisons and filters. */
export function parser(tag: string): { get(scope: unknown, context: { scopePathItem?: number[]; num: number; scopeList?: unknown[] }): unknown } {
  // Word turns straight quotes into curly ones as you type; both are accepted.
  const e = parseTag(tag.replace(/[“”]/g, '"').replace(/[‘’]/g, "'"));
  return {
    get(scope, context) {
      let v: unknown;
      if (e.path === '.') v = scope;
      else if (e.path === '$index') { const idx = context.scopePathItem ?? []; v = idx.length ? idx[idx.length - 1] + 1 : undefined; }
      else v = lookup(scope, e.path);
      if (e.op) {
        // Let docxtemplater look in the enclosing scope before deciding a comparison on a missing value.
        if (v === undefined && context.num > 0) return undefined;
        const r = literal(e.right!, scope);
        const a = numeric(v), b = numeric(r);
        const both = !isNaN(a) && !isNaN(b);
        const [x, y] = both ? [a, b] : [String(v ?? ''), String(r ?? '')];
        v = e.op === '==' ? x === y : e.op === '!=' ? x !== y : e.op === '>' ? x > y : e.op === '<' ? x < y : e.op === '>=' ? x >= y : x <= y;
      }
      if (v === undefined && !e.filters.some((f) => f.name === 'default')) return undefined;
      for (const f of e.filters) v = FILTERS[f.name](v, f.arg);
      return v;
    },
  };
}

export interface TemplateInfo { fields: string[]; sections: string[]; tags: string[]; delimiters?: { start: string; end: string } }
function explain(e: any): Error {
  const list: any[] = e?.properties?.errors ?? (e?.properties ? [e] : []);
  if (!list.length) return e instanceof Error ? e : new Error(String(e));
  const lines = list.slice(0, 8).map((x) => `${x.properties?.explanation ?? x.message}${x.properties?.file ? ` (${String(x.properties.file).replace('word/', '')})` : ''}`);
  return new Error(`The template has ${list.length === 1 ? 'a problem' : `${list.length} problems`}: ${lines.join(' ')}`);
}
/**
 * Placeholders are written {name}; many templates use {{name}} instead (Mustache, Handlebars and other
 * merge tools). A template whose text has {{...}} and no single-brace placeholder is read with double braces.
 */
export function delimitersOf(xmlParts: string[]): { start: string; end: string } {
  const text = xmlParts.map((x) => x.replace(/<[^>]+>/g, '')).join('\n');
  const doubled = /\{\{[^{}]+\}\}/.test(text);
  const single = /(^|[^{])\{[^{}]+\}(?!\})/.test(text);
  return doubled && !single ? { start: '{{', end: '}}' } : { start: '{', end: '}' };
}

async function engine(template: Uint8Array, extra: Record<string, unknown> = {}) {
  const [{ default: PizZip }, { default: Docxtemplater }] = await Promise.all([import('pizzip'), import('docxtemplater')]);
  let zip: InstanceType<typeof PizZip>;
  try { zip = new PizZip(template); } catch { throw new Error('The template could not be read as a Word document (.docx).'); }
  if (!zip.file('word/document.xml')) throw new Error('The template is not a Word document (.docx).');
  const delimiters = delimitersOf(zip.file(/^word\/(document|header\d*|footer\d*)\.xml$/).map((f) => f.asText()));
  try { return { doc: new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true, parser: parser as never, delimiters, ...extra }), delimiters }; } catch (e) { throw explain(e); }
}

/** The data fields a template refers to, and which of them open a section (a loop or a condition). */
export async function inspectTemplate(template: Uint8Array): Promise<TemplateInfo> {
  const { default: InspectModule } = await import('docxtemplater/js/inspect-module.js');
  const im = new InspectModule();
  const { delimiters } = await engine(template, { modules: [im] });
  const fields = new Set<string>(), sections = new Set<string>(), tags = new Set<string>();
  const walk = (o: Record<string, unknown>) => {
    for (const [tag, inner] of Object.entries(o)) {
      tags.add(tag);
      const e = parseTag(tag);
      const isSection = !!inner && typeof inner === 'object' && Object.keys(inner as object).length > 0;
      if (e.path !== '.' && e.path !== '$index') { fields.add(e.path); if (isSection) sections.add(e.path); }
      if (e.op && e.right && !/^["'\d“‘]|^(true|false)$/.test(e.right)) fields.add(e.right);
      if (inner && typeof inner === 'object') walk(inner as Record<string, unknown>);
    }
  };
  walk(im.getAllTags() as Record<string, unknown>);
  // getAllTags reports a section with no inner tags as an empty object, like a plain field; structured tags tell them apart.
  const visit = (parts: any[]) => { for (const p of parts ?? []) { if (p.type === 'placeholder' && p.module === 'loop') { const e = parseTag(p.value); if (e.path !== '.') sections.add(e.path); } if (p.subparsed) visit(p.subparsed); } };
  visit(im.getAllStructuredTags() as any[]);
  return { fields: [...fields], sections: [...sections], tags: [...tags], delimiters };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Match template fields to data columns by name, ignoring case, spaces and punctuation. */
export function autoMap(fields: string[], columns: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const leaf = f.split('.').pop()!;
    const hit = columns.find((c) => c === f) ?? columns.find((c) => norm(c) === norm(f)) ?? columns.find((c) => norm(c) === norm(leaf));
    if (hit) out[f] = hit;
  }
  return out;
}

const FALSY = /^(|false|no|n|0|off)$/i;
export interface RecordOptions { mapping: Record<string, string>; sections: string[]; groupBy?: string }
/** One record per document. With `groupBy`, rows that share a value form one record whose `rows` list drives a loop. */
export function buildRecords(rows: Row[], o: RecordOptions): Row[] {
  const one = (row: Row): Row => {
    const rec: Row = { ...row };
    for (const [field, col] of Object.entries(o.mapping)) if (col && col in row && !field.includes('.')) rec[field] = row[col];
    // A section opened on a text column is a yes/no test: "no", "false", "0" and empty hide it.
    for (const s of o.sections) if (typeof rec[s] === 'string') { if (FALSY.test((rec[s] as string).trim())) rec[s] = false; }
    return rec;
  };
  if (!o.groupBy) return rows.map(one);
  const groups = new Map<string, Row[]>();
  for (const r of rows) { const k = String(r[o.groupBy] ?? ''); (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
  return [...groups.values()].map((g) => ({ ...one(g[0]), rows: g.map(one), count: g.length }));
}

export interface FillOptions { missing?: 'blank' | 'keep' }
/** Fill the template with one record and return the document. */
export async function fill(template: Uint8Array, record: Row, o: FillOptions = {}): Promise<Uint8Array> {
  let keep = (v: string) => `{${v}}`;
  const { doc, delimiters } = await engine(template, { nullGetter: (part: { value?: string; module?: string }) => (part.module ? '' : o.missing === 'keep' ? keep(part.value ?? '') : '') });
  keep = (v) => `${delimiters.start}${v}${delimiters.end}`;
  try { doc.render(record); } catch (e) { throw explain(e); }
  return doc.getZip().generate({ type: 'uint8array', compression: 'DEFLATE' });
}

/** A file name from a pattern such as "Letter {last_name}" for record number `i` (from 0). */
export function fileName(pattern: string, record: Row, i: number, ext: string, pad = 3): string {
  const base = (pattern.trim() || 'document-{n}').replace(/\{([^}]+)\}/g, (_m, key: string) => {
    const k = key.trim();
    if (k === 'n') return String(i + 1).padStart(pad, '0');
    const v = lookup(record, k);
    return v == null || typeof v === 'object' ? '' : String(v);
  });
  return `${safeName(base, `document-${i + 1}`)}.${ext}`;
}
/** Make names unique by adding -2, -3 to repeats. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => { const k = n.toLowerCase(), c = (seen.get(k) ?? 0) + 1; seen.set(k, c); return c === 1 ? n : n.replace(/(\.[^.]*)$/, `-${c}$1`); });
}

/**
 * Join documents made from the same template into one file. Because they share styles, numbering and
 * pictures, only the bodies are joined: each starts on a new page as its own section, with page numbers
 * starting again at 1 when asked.
 */
export async function joinFilled(docs: Uint8Array[], o: { restartNumbering?: boolean } = {}): Promise<Blob> {
  if (!docs.length) throw new Error('There are no records to merge.');
  const { default: JSZip } = await import('jszip');
  const base = await JSZip.loadAsync(docs[0]);
  const doc = parseXml(await base.file('word/document.xml')!.async('string'));
  const body = bodyOf(doc);
  const restart = (sect: Element) => {
    if (!o.restartNumbering) return;
    let pg = kids(sect, 'pgNumType')[0];
    if (!pg) { pg = wEl(doc, 'pgNumType'); putOrdered(sect, pg); }
    pg.setAttributeNS(W, 'w:start', '1');
  };
  for (const s of els(doc, W, 'sectPr')) restart(s);
  for (let i = 1; i < docs.length; i++) {
    const z = await JSZip.loadAsync(docs[i]);
    const d = parseXml(await z.file('word/document.xml')!.async('string'));
    copyNamespaces(d.documentElement, doc.documentElement);
    let final = kids(body, 'sectPr')[0];
    const p = wEl(doc, 'p'), pPr = wEl(doc, 'pPr');
    p.appendChild(pPr);
    if (final) pPr.appendChild(final);
    else { const r = wEl(doc, 'r'); r.appendChild(wEl(doc, 'br', { type: 'page' })); p.appendChild(r); }
    body.appendChild(p);
    for (const c of kids(bodyOf(d))) {
      const n = doc.importNode(c, true) as Element;
      body.appendChild(n);
      for (const s of n.localName === 'sectPr' ? [n] : els(n, W, 'sectPr')) { kids(s, 'type').forEach((t) => t.remove()); restart(s); }
    }
    final = kids(body, 'sectPr')[0];
  }
  let id = 1;
  for (const pr of Array.from(doc.getElementsByTagNameNS(NS.wp, 'docPr'))) pr.setAttribute('id', String(id++));
  base.file('word/document.xml', xmlString(doc));
  return blobOf(await base.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}

/** A small letter template and matching data, so the screen can be tried without preparing files. */
export async function sampleTemplate(): Promise<Uint8Array> {
  const D = await import('docx');
  const P = (text: string, o: Record<string, unknown> = {}) => new D.Paragraph({ children: [new D.TextRun(text)], ...o });
  const doc = new D.Document({
    sections: [{ children: [
      P('{company | upper}', { alignment: D.AlignmentType.RIGHT }),
      P('{date}', { alignment: D.AlignmentType.RIGHT }),
      P(''),
      P('Dear {first_name} {last_name},'),
      P('Thank you for your order. Your balance is {balance | number:2} {currency}.'),
      P('{#balance > 500}As your balance is over 500, a 5% discount has been applied.{/}'),
      P('{#vip}As a priority customer you have free delivery.{/vip}{^vip}Delivery is charged at the standard rate.{/vip}'),
      P('Items in this order:'),
      P('{#rows}'),
      P('{$index}. {item} x {qty}'),
      P('{/rows}'),
      P(''),
      P('Yours sincerely,'),
      P('Accounts team'),
    ] }],
  });
  return new Uint8Array(await D.Packer.toArrayBuffer(doc));
}
export const SAMPLE_CSV = `order,first_name,last_name,company,date,balance,currency,vip,item,qty
1001,Ada,Lovelace,Analytical Engines Ltd,3 March 2025,1250.5,GBP,yes,Punch cards,200
1001,Ada,Lovelace,Analytical Engines Ltd,3 March 2025,1250.5,GBP,yes,Gear set,4
1002,Grace,Hopper,Compiler Works,4 March 2025,320,USD,no,Manual,1
1003,Alan,Turing,Bombe & Co,5 March 2025,780,GBP,no,Rotor,3
1003,Alan,Turing,Bombe & Co,5 March 2025,780,GBP,no,Wiring loom,2
`;
