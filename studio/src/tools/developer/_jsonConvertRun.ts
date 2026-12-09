// Run functions of json-convert.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { indentOf, parseJson } from './_json';
import { createTable, insertStatements, tableFromJson, type Dialect } from './_sqlgen';
import { TYPE_LANGS, shapeToTypes, type Prim, type Shape, type TypeLang, type TypeOptions } from './_jsonTypes';
import { parseLenient } from './_jsonLenient';
import { jmesSearch } from './_jmespath';
import { CONFIG_FORMATS, convertConfig, type ConfigFormat } from './_config';
import { SCHEMA_DRAFTS, SUPPORTED_DRAFTS } from './json-convert';

// ---------- shape inference (shared by TypeScript and JSON Schema output) ----------

const empty = (): Shape => ({ prims: new Set(), objects: 0, isArray: false });

function stringFormat(s: string): string {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return 'date-time';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'date';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return 'uuid';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'email';
  if (/^https?:\/\/\S+$/.test(s)) return 'uri';
  return '';
}

function merge(into: Shape, v: unknown): Shape {
  if (v === null) into.prims.add('null');
  else if (Array.isArray(v)) {
    into.isArray = true;
    into.items ??= empty();
    for (const x of v) merge(into.items, x);
  } else if (typeof v === 'object') {
    into.objects++;
    into.fields ??= new Map();
    for (const [k, x] of Object.entries(v as object)) {
      let f = into.fields.get(k);
      if (!f) { f = { shape: empty(), count: 0 }; into.fields.set(k, f); }
      f.count++;
      merge(f.shape, x);
    }
  } else if (typeof v === 'string') {
    into.prims.add('string');
    const f = stringFormat(v);
    into.format = into.format === undefined ? f : into.format === f ? f : '';
  } else if (typeof v === 'number') {
    if (Number.isInteger(v)) { into.prims.add('integer'); if (Math.abs(v) > 2147483647) into.big = true; } else into.prims.add('number');
  }
  else if (typeof v === 'boolean') into.prims.add('boolean');
  return into;
}

// ---------- TypeScript ----------

const pascal = (s: string) => {
  const p = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  return /^[A-Za-z_]/.test(p) ? p : `T${p}`;
};
const singular = (s: string) => (/ies$/i.test(s) ? s.replace(/ies$/i, 'y') : /(ses|xes|zes|ches|shes)$/i.test(s) ? s.slice(0, -2) : /[^s]s$/i.test(s) ? s.slice(0, -1) : s);
const propName = (k: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k));

export interface TsOptions { root?: string; style?: 'interface' | 'type'; exported?: boolean; nullAsOptional?: boolean; optional?: 'auto' | 'all' | 'none'; readonly?: boolean }

export function jsonToTypeScript(value: unknown, o: TsOptions = {}): string {
  const style = o.style ?? 'interface';
  const decls: { name: string; body: string }[] = [];
  const byBody = new Map<string, string>();
  const used = new Set<string>();

  const unique = (base: string) => { let n = base, i = 2; while (used.has(n)) n = `${base}${i++}`; used.add(n); return n; };

  const render = (s: Shape, hint: string): string => {
    const parts: string[] = [];
    const prims = new Set<string>([...s.prims].map((p) => (p === 'integer' ? 'number' : p)));
    for (const p of ['string', 'number', 'boolean']) if (prims.has(p)) parts.push(p);
    if (s.fields) parts.push(declare(s, hint));
    if (s.isArray) {
      const el = s.items && (s.items.prims.size || s.items.fields || s.items.isArray) ? render(s.items, singular(hint)) : 'unknown';
      parts.push(el.includes(' | ') ? `(${el})[]` : `${el}[]`);
    }
    if (prims.has('null')) parts.push('null');
    return parts.length ? parts.join(' | ') : 'unknown';
  };

  const declare = (s: Shape, hint: string): string => {
    const lines: string[] = [];
    // Reserve the slot first so parents are listed before their children.
    const slot = { name: '', body: '' };
    decls.push(slot);
    for (const [k, f] of s.fields!) {
      let optional = o.optional === 'all' ? true : o.optional === 'none' ? false : f.count < s.objects;
      let shape = f.shape;
      if (o.nullAsOptional && shape.prims.has('null') && (shape.prims.size > 1 || shape.fields || shape.isArray)) {
        shape = { ...shape, prims: new Set([...shape.prims].filter((p) => p !== 'null')) };
        optional = true;
      }
      lines.push(`  ${o.readonly ? 'readonly ' : ''}${propName(k)}${optional ? '?' : ''}: ${render(shape, pascal(k) || 'Item')};`);
    }
    const body = lines.join('\n');
    const known = byBody.get(body);
    if (known) { decls.splice(decls.indexOf(slot), 1); return known; }
    slot.name = unique(pascal(hint) || 'Item');
    slot.body = body;
    byBody.set(body, slot.name);
    return slot.name;
  };

  const rootName = pascal(o.root || 'Root') || 'Root';
  const shape = merge(empty(), value);
  const ex = o.exported === false ? '' : 'export ';
  let alias: { name: string; type: string } | null = null;
  if (shape.fields && !shape.isArray && !shape.prims.size) declare(shape, rootName);
  else if (shape.isArray && !shape.fields && !shape.prims.size) {
    const type = render(shape, rootName);
    alias = { name: unique(`${rootName}List`), type };
  } else {
    used.add(rootName);
    alias = { name: rootName, type: render(shape, `${rootName}Value`) };
  }
  const out = decls.map((d) => (style === 'type'
    ? `${ex}type ${d.name} = {${d.body ? `\n${d.body}\n` : ''}};`
    : `${ex}interface ${d.name} {${d.body ? `\n${d.body}\n` : ''}}`));
  if (alias) out.push(`${ex}type ${alias.name} = ${alias.type};`);
  return out.join('\n\n') + '\n';
}

/** Zod, Go, Python, Rust, Kotlin, Java or C# declarations inferred from sample JSON. */
export function jsonToTypes(value: unknown, lang: TypeLang, o: TypeOptions = {}): string {
  return shapeToTypes(merge(empty(), value), lang, o);
}

/** Sample JSON for the type and schema modes may be JSON5 or JSONC (comments, trailing commas, unquoted keys). */
function parseSample(src: string): unknown {
  try { return JSON.parse(src); }
  catch { try { return parseLenient(src).value; } catch { return parseJson(src); } }
}
export type SchemaDraft = typeof SCHEMA_DRAFTS[number]['value'];

const SUBSCHEMA_MAPS = ['properties', 'patternProperties', 'definitions', 'dependencies'];
const SUBSCHEMA_ONE = ['additionalProperties', 'additionalItems', 'not', 'items'];
const SUBSCHEMA_LIST = ['allOf', 'anyOf', 'oneOf', 'items'];
/**
 * Rewrite a draft 4 schema as the draft 7 schema with the same meaning: `id` becomes `$id`, and the boolean
 * exclusiveMinimum / exclusiveMaximum (which modify minimum / maximum in draft 4) become the numeric form.
 * Only schema positions are walked, so a property that happens to be called "id" is left alone.
 */
export function draft4ToDraft7(schema: unknown, root = true): unknown {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  const out: Record<string, unknown> = { ...(schema as Record<string, unknown>) };
  if (root && typeof out.$schema === 'string') out.$schema = 'http://json-schema.org/draft-07/schema#';
  if (typeof out.id === 'string' && out.$id === undefined) { out.$id = out.id; delete out.id; }
  for (const [flag, bound] of [['exclusiveMinimum', 'minimum'], ['exclusiveMaximum', 'maximum']] as const) {
    if (out[flag] === true && typeof out[bound] === 'number') { out[flag] = out[bound]; delete out[bound]; }
    else if (typeof out[flag] === 'boolean') delete out[flag];
  }
  for (const k of SUBSCHEMA_MAPS) {
    const m = out[k];
    if (m && typeof m === 'object' && !Array.isArray(m)) out[k] = Object.fromEntries(Object.entries(m).map(([name, sub]) => [name, Array.isArray(sub) ? sub : draft4ToDraft7(sub, false)]));
  }
  for (const k of SUBSCHEMA_ONE) if (out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = draft4ToDraft7(out[k], false);
  for (const k of SUBSCHEMA_LIST) if (Array.isArray(out[k])) out[k] = (out[k] as unknown[]).map((sub) => draft4ToDraft7(sub, false));
  return out;
}

export function jsonToSchema(value: unknown, o: { formats?: boolean; required?: boolean; title?: string; draft?: SchemaDraft; closed?: boolean; examples?: boolean } = {}): Record<string, unknown> {
  const build = (s: Shape): Record<string, unknown> => {
    const variants: Record<string, unknown>[] = [];
    const prims = new Set(s.prims);
    if (prims.has('number')) prims.delete('integer');
    if (s.fields) {
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [k, f] of s.fields) { properties[k] = build(f.shape); if (f.count === s.objects) required.push(k); }
      variants.push({ type: 'object', properties, ...(o.required !== false && required.length ? { required } : {}), ...(o.closed ? { additionalProperties: false } : {}) });
    }
    if (s.isArray) variants.push({ type: 'array', ...(s.items && (s.items.prims.size || s.items.fields || s.items.isArray) ? { items: build(s.items) } : {}) });
    for (const p of ['string', 'integer', 'number', 'boolean', 'null'] as Prim[]) {
      if (!prims.has(p)) continue;
      variants.push(p === 'string' && o.formats !== false && s.format ? { type: 'string', format: s.format } : { type: p });
    }
    if (!variants.length) return {};
    if (variants.length === 1) return variants[0];
    if (variants.every((v) => Object.keys(v).length === 1)) return { type: variants.map((v) => v.type) };
    return { anyOf: variants };
  };
  const draft = SCHEMA_DRAFTS.find((d) => d.value === o.draft) ?? SCHEMA_DRAFTS[0];
  return { $schema: draft.uri, ...(o.title ? { title: o.title } : {}), ...build(merge(empty(), value)) };
}

export interface SchemaProblem { path: string; message: string; rule: string; schemaPath?: string }

/** Which draft a schema declares, or null when it says nothing. Throws for drafts that cannot be checked here. */
export function detectDraft(schema: unknown): SchemaDraft | null {
  const declared = String((schema as any)?.$schema ?? '');
  if (!declared) return null;
  if (/2020-12/.test(declared)) return '2020-12';
  if (/2019-09/.test(declared)) return '2019-09';
  if (/draft-07/.test(declared)) return 'draft-07';
  if (/draft-06/.test(declared)) return 'draft-06';
  if (/draft-04/.test(declared)) return 'draft-04';
  if (/draft-03/.test(declared)) throw new Error(`This schema declares draft 3. ${SUPPORTED_DRAFTS}`);
  throw new Error(`The $schema "${declared}" is not a JSON Schema draft this tool knows. ${SUPPORTED_DRAFTS}`);
}

export async function validateAgainstSchema(data: unknown, schema: unknown, draft?: SchemaDraft): Promise<SchemaProblem[]> {
  return (await validateWithDraft(data, schema, draft)).problems;
}

export async function validateWithDraft(data: unknown, schema: unknown, forced?: SchemaDraft): Promise<{ problems: SchemaProblem[]; draft: SchemaDraft; declared: boolean }> {
  if (schema === null || typeof schema !== 'object' && typeof schema !== 'boolean') throw new Error('The schema must be a JSON object.');
  const found = detectDraft(schema);
  const draft: SchemaDraft = forced ?? found ?? '2020-12';
  let AjvClass: any;
  if (draft === '2020-12') AjvClass = (await import('ajv/dist/2020')).default;
  else if (draft === '2019-09') AjvClass = (await import('ajv/dist/2019')).default;
  else AjvClass = (await import('ajv')).default;
  const addFormats = (await import('ajv-formats')).default;
  const ajv = new AjvClass({ allErrors: true, strict: false, verbose: false });
  if (draft === 'draft-06') ajv.addMetaSchema((await import('ajv/dist/refs/json-schema-draft-06.json')).default);
  addFormats(ajv);
  let target: unknown = schema;
  if (draft === 'draft-04') { target = draft4ToDraft7(schema); if (typeof target === 'object' && target) delete (target as any).$schema; }
  else if (forced && found && forced !== found && typeof schema === 'object') { target = { ...(schema as object) }; delete (target as any).$schema; }
  let validate: any;
  try { validate = ajv.compile(target); }
  catch (e) { throw new Error(`The schema itself is not valid (${SCHEMA_DRAFTS.find((d) => d.value === draft)!.label}): ${(e as Error).message}`); }
  const problems: SchemaProblem[] = validate(data) ? [] : (validate.errors ?? []).map((e: any) => ({
    path: e.instancePath || '(root)',
    message: e.keyword === 'additionalProperties' ? `${e.message}: "${e.params.additionalProperty}"`
      : e.keyword === 'enum' ? `${e.message}: ${JSON.stringify(e.params.allowedValues)}`
        : e.keyword === 'const' ? `${e.message}: ${JSON.stringify(e.params.allowedValue)}` : e.message ?? 'does not match',
    rule: e.keyword,
    schemaPath: e.schemaPath,
  }));
  return { problems, draft, declared: !!found };
}

// ---------- YAML ----------

export async function yamlJson(src: string, direction: 'auto' | 'yaml-json' | 'json-yaml', space: string | number = 2): Promise<{ value: string; language: 'json' | 'yaml' }> {
  const yaml = await import('js-yaml');
  let dir = direction;
  let parsed: unknown;
  if (dir === 'auto') {
    try { parsed = JSON.parse(src); dir = /^\s*[[{"]/.test(src) ? 'json-yaml' : 'yaml-json'; } catch { dir = 'yaml-json'; }
  }
  if (dir === 'json-yaml') {
    parsed = parsed !== undefined ? parsed : parseJson(src);
    return { language: 'yaml', value: yaml.dump(parsed, { indent: typeof space === 'number' ? space : 2, lineWidth: -1, noRefs: true }) };
  }
  let docs: unknown[];
  try { docs = yaml.loadAll(src) as unknown[]; }
  catch (e) { throw new Error(`This is not valid YAML. ${(e as Error).message}`); }
  return { language: 'json', value: JSON.stringify(docs.length === 1 ? docs[0] : docs, null, space) ?? 'null' };
}
const need = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };

export function runJsonToTypescript({ input, opt }: RunContext): Output | Promise<Output> {
  const data = parseSample(need(input.src));
  const lang = String(opt.lang ?? 'typescript');
  const optional = opt.optional as 'auto' | 'all' | 'none';
  if (lang === 'typescript') return { kind: 'code', language: 'typescript', filename: 'types.ts',
    value: jsonToTypeScript(data, { root: opt.root, style: opt.style, exported: !!opt.exported, nullAsOptional: !!opt.nullAsOptional, optional, readonly: !!opt.readonly }) };
  if (lang === 'json-schema') return { kind: 'code', language: 'json', filename: 'schema.json',
    value: JSON.stringify(jsonToSchema(data, { formats: opt.richTypes !== false, required: optional !== 'all', title: String(opt.root ?? '').trim() }), null, 2) };
  const meta = TYPE_LANGS.find((l) => l.value === lang);
  if (!meta) throw new Error(`Unknown output: ${lang}`);
  return { kind: 'code', language: meta.language, filename: `types.${meta.ext}`,
    value: jsonToTypes(data, meta.value, { root: opt.root, naming: opt.naming, optional, nullAsOptional: !!opt.nullAsOptional, richTypes: opt.richTypes !== false, exported: !!opt.exported }) };
}

export function runJsonToSql({ input, opt }: RunContext): Output | Promise<Output> {
  const { columns, rows } = tableFromJson(parseJson(need(input.src)));
  const d = opt.dialect as Dialect, table = String(opt.table || 'my_table').trim() || 'my_table';
  const parts = [opt.create ? createTable(table, columns, rows, d) : '', insertStatements(table, columns, rows, d, opt.batch)];
  return { kind: 'code', language: 'sql', filename: `${table}.sql`, value: parts.filter(Boolean).join('\n\n') + '\n' };
}

export async function runYamlJson({ input, opt }: RunContext): Promise<Output> {
  const r = await yamlJson(need(input.src), opt.direction, indentOf(opt.indent));
  return { kind: 'code', language: r.language, value: r.value };
}

export async function runJsonPath({ input, opt }: RunContext): Promise<Output> {
  const data = parseSample(need(input.src));
  if (opt.lang === 'jmespath') {
    const expr = String(opt.jmes ?? '').trim();
    if (!expr) throw new Idle('Enter a JMESPath expression such as store.books[*].title');
    return { kind: 'code', language: 'json', value: JSON.stringify(jmesSearch(data, expr), null, 2) };
  }
  const path = String(opt.path ?? '').trim();
  if (!path) throw new Idle('Enter a JSONPath such as $.store.books[*].title');
  const { JSONPath } = await import('jsonpath-plus');
  let found: any[];
  try { found = JSONPath({ path, json: data as any, resultType: 'all', wrap: true }) as any[]; }
  catch (e) { throw new Error(`The JSONPath could not be read: ${(e as Error).message}`); }
  const list = found.map((f) => (opt.show === 'path' ? f.path : opt.show === 'both' ? { path: f.path, value: f.value } : f.value));
  return { kind: 'code', language: 'json', value: JSON.stringify(opt.first && list.length === 1 ? list[0] : list, null, 2) };
}

export async function runJsonSchema({ input, opt }: RunContext): Promise<Output> {
  const data = parseSample(need(input.src));
  const draft = SCHEMA_DRAFTS.find((d) => d.value === opt.draft)?.value;
  if (!input.schema?.trim()) {
    return { kind: 'code', language: 'json', filename: 'schema.json',
      value: JSON.stringify(jsonToSchema(data, { formats: !!opt.formats, required: !!opt.required, title: String(opt.title ?? '').trim(), draft, closed: !!opt.closed }), null, 2) };
  }
  let schema: unknown;
  try { schema = parseSample(input.schema); } catch (e) { throw new Error(`Schema: ${(e as Error).message}`); }
  const r = await validateWithDraft(data, schema, draft);
  const label = SCHEMA_DRAFTS.find((d) => d.value === r.draft)!.label;
  const how = draft ? 'chosen in the options' : r.declared ? 'declared by the schema' : 'assumed because the schema has no $schema';
  if (!r.problems.length) return { kind: 'kv', hero: true, rows: [
    { label: 'Result', value: 'Valid', hint: 'The JSON matches the schema.' },
    { label: 'Checked as', value: label, hint: how },
  ] };
  return { kind: 'multi', parts: [
    { title: `${r.problems.length} ${r.problems.length === 1 ? 'problem' : 'problems'}`, output: { kind: 'table', columns: ['Where', 'Problem', 'Rule', 'Schema location'], rows: r.problems.map((p) => [p.path, p.message, p.rule, p.schemaPath ?? '']), filename: 'schema-errors.csv' } },
    { title: 'Checked as', output: { kind: 'kv', rows: [{ label: 'Draft', value: label, hint: how }, { label: 'Engine', value: 'Ajv 8 with ajv-formats' }] } },
  ] };
}

export async function runConfigConvert({ input, opt }: RunContext): Promise<Output> {
  const to = (opt.to ?? 'json') as ConfigFormat;
  const r = await convertConfig(need(input.src), { from: opt.from, to, typed: opt.typed !== false, nest: opt.nest !== false, indent: Number(opt.indent ?? 2) });
  const f = CONFIG_FORMATS.find((x) => x.value === to)!;
  const code = { kind: 'code' as const, language: f.language, value: r.value, filename: to === 'env' ? '.env' : `config.${f.ext}` };
  if (!r.notes.length) return code;
  return { kind: 'multi', parts: [
    { title: f.label, output: code },
    { title: 'Notes', output: { kind: 'kv', rows: [{ label: 'Read as', value: CONFIG_FORMATS.find((x) => x.value === r.from)!.label }, ...r.notes.map((n) => ({ label: 'Note', value: n }))] } },
  ] };
}
