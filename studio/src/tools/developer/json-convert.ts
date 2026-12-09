import { defineTool, Idle } from '~/core/types';
import { indentOf, parseJson } from './_json';
import { DIALECTS, createTable, insertStatements, tableFromJson, type Dialect } from './_sqlgen';
import { TYPE_LANGS, shapeToTypes, type Prim, type Shape, type TypeLang, type TypeOptions } from './_jsonTypes';
import { parseLenient } from './_jsonLenient';
import { JMES_HELP, jmesSearch } from './_jmespath';
import { CONFIG_FORMATS, convertConfig, type ConfigFormat } from './_config';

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

// ---------- JSON Schema ----------

export const SCHEMA_DRAFTS = [
  { value: '2020-12', label: 'Draft 2020-12', uri: 'https://json-schema.org/draft/2020-12/schema' },
  { value: '2019-09', label: 'Draft 2019-09', uri: 'https://json-schema.org/draft/2019-09/schema' },
  { value: 'draft-07', label: 'Draft 7', uri: 'http://json-schema.org/draft-07/schema#' },
  { value: 'draft-06', label: 'Draft 6', uri: 'http://json-schema.org/draft-06/schema#' },
  { value: 'draft-04', label: 'Draft 4', uri: 'http://json-schema.org/draft-04/schema#' },
] as const;
export type SchemaDraft = typeof SCHEMA_DRAFTS[number]['value'];
export const SUPPORTED_DRAFTS = 'Supported drafts: 2020-12, 2019-09, draft 7, draft 6 and draft 4 (Ajv 8). A draft 4 schema is rewritten to its draft 7 equivalent before checking, because the ajv-draft-04 package is not installed. Draft 3 is not supported.';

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

// ---------- screen ----------

const USERS = `[
  { "id": 1, "name": "Ada Lovelace", "email": "ada@example.com", "active": true, "joined": "2024-03-14", "tags": ["admin", "math"] },
  { "id": 2, "name": "Linus O'Neil", "email": "linus@example.com", "active": false, "joined": "2025-01-02", "tags": [], "manager": { "id": 1, "name": "Ada Lovelace" } }
]`;
const STORE = `{
  "store": {
    "books": [
      { "title": "Dune", "author": "Frank Herbert", "price": 9.99, "tags": ["sci-fi"] },
      { "title": "Emma", "author": "Jane Austen", "price": 6.5, "tags": ["classic"] },
      { "title": "Neuromancer", "author": "William Gibson", "price": 12, "tags": ["sci-fi", "cyberpunk"] }
    ],
    "open": true
  }
}`;
const YAML_SAMPLE = `service: api
replicas: 3
ports:
  - 8080
  - 8443
env:
  LOG_LEVEL: info
  FEATURES: [search, export]
`;
const need = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };

export default defineTool({
  id: 'json-convert', name: 'JSON Convert', category: 'data', icon: 'Shuffle',
  description: 'Turn JSON into types for nine languages, SQL, YAML or a JSON Schema, validate it against a schema, query it with JSONPath or JMESPath, and convert TOML, INI, .env and .properties files.',
  keywords: ['json', 'convert', 'transform', 'zod', 'pydantic', 'go struct', 'jmespath', 'toml', 'ini', 'dotenv', 'properties'],
  modes: [
    { id: 'json-to-typescript', name: 'JSON to types',
      help: {
        summary: 'Reads a sample of JSON and writes the type definitions that describe it, so you do not have to type them by hand. Output can be TypeScript, Zod, JSON Schema, Go, Python, Rust, Kotlin, Java or C#.',
        steps: [
          'Paste a representative sample, ideally an array with several items so optional fields can be spotted.',
          'Choose the output language and name the root type.',
          'Review the result, then copy or download it.',
        ],
        example: { input: '{"id":1,"name":"Ada","tags":["a"]}', output: 'export interface User {\n  id: number;\n  name: string;\n  tags: string[];\n}', note: 'TypeScript, root type name User.' },
        notes: [
          'The types describe only what is in the sample. A field that is null or an empty array in every sample comes out as null or unknown[]; a field that can hold other values in real data will not be known.',
          'A key missing from some items of an array becomes optional.',
          'Objects with the same fields share one type. Nested types are named after the key they were found under.',
          'JSON with comments, trailing commas or unquoted keys is accepted.',
          'The JSON Schema output here is always draft 2020-12. The JSON Schema mode offers other drafts and more options.',
        ],
      },
      keywords: ['types', 'interface', 'ts', 'typescript', 'zod', 'go struct', 'python dataclass', 'pydantic', 'rust serde', 'kotlin data class', 'java record', 'c# class', 'json schema', 'quicktype'],
      description: 'Infers types from sample JSON (JSON5 and JSONC are read too) and writes them as TypeScript, Zod, JSON Schema, Go, Python, Rust, Kotlin, Java or C#. Keys missing from some array items become optional.',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: USERS }],
      options: [
        { id: 'lang', label: 'Output', kind: 'select', default: 'typescript', choices: [{ value: 'typescript', label: 'TypeScript' }, ...TYPE_LANGS.slice(0, 1).map(({ value, label }) => ({ value, label })), { value: 'json-schema', label: 'JSON Schema (2020-12)' }, ...TYPE_LANGS.slice(1).map(({ value, label }) => ({ value, label }))] },
        { id: 'root', label: 'Root type name', kind: 'text', default: 'User' },
        { id: 'style', label: 'Declare as', kind: 'select', default: 'interface', choices: [{ value: 'interface', label: 'interface' }, { value: 'type', label: 'type alias' }], showIf: (o) => (o.lang ?? 'typescript') === 'typescript' },
        { id: 'exported', label: 'Add export', kind: 'toggle', default: true, showIf: (o) => ['typescript', 'zod'].includes(o.lang ?? 'typescript') },
        { id: 'readonly', label: 'Readonly properties', kind: 'toggle', showIf: (o) => (o.lang ?? 'typescript') === 'typescript' },
        { id: 'naming', label: 'Field names', kind: 'select', default: 'convention', choices: [{ value: 'convention', label: 'Language convention' }, { value: 'keep', label: 'Keep JSON keys where legal' }],
          help: 'Renamed fields are mapped back to the JSON key (serde rename, @SerialName, @JsonProperty, alias). Go fields are always capitalised.',
          showIf: (o) => !['typescript', 'zod', 'json-schema', 'go'].includes(o.lang ?? 'typescript') },
        { id: 'optional', label: 'Optional fields', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Keys missing from some samples' }, { value: 'all', label: 'Every field optional' }, { value: 'none', label: 'Every field required' }] },
        { id: 'nullAsOptional', label: 'Treat null as optional', kind: 'toggle', help: 'A key that is sometimes null becomes optional instead of nullable.', showIf: (o) => o.lang !== 'json-schema' },
        { id: 'richTypes', label: 'Date, time and UUID types', kind: 'toggle', default: true, help: 'Strings that all look like a date, date-time, email, URL or UUID get the matching type or validator where the language has one.', showIf: (o) => !['typescript', 'rust', 'kotlin', 'python-dataclass'].includes(o.lang ?? 'typescript') },
      ],
      run: ({ input, opt }) => {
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
      } },

    { id: 'json-to-sql', name: 'JSON to SQL',
      help: {
        summary: 'Turns a JSON array of objects into SQL: a CREATE TABLE statement with a column for each key, and INSERT statements for each object. Use it to load API data into a database.',
        example: { input: '[{"id":1,"name":"Ada"}]', output: 'CREATE TABLE IF NOT EXISTS "users" (\n  "id" INTEGER NOT NULL,\n  "name" TEXT NOT NULL\n);\n\nINSERT INTO "users" ("id", "name") VALUES (1, \'Ada\');' },
        notes: [
          'The input must be an array of objects, or a single object. Strict JSON only.',
          'Columns are every key found in any object. An object without a key gets NULL there.',
          'Nested objects and arrays are not split into separate tables. They are stored in one column as JSON text.',
          'Column types are guessed from the values. No primary key or index is added.',
        ],
      },
      keywords: ['insert', 'create table'],
      description: 'Builds INSERT statements from an array of objects. Nested values are stored as JSON text.',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON array of objects', sample: USERS }],
      options: [
        { id: 'table', label: 'Table name', kind: 'text', default: 'users' },
        { id: 'dialect', label: 'Database', kind: 'select', default: 'postgresql', choices: DIALECTS },
        { id: 'create', label: 'Include CREATE TABLE', kind: 'toggle', default: true },
        { id: 'batch', label: 'Rows per INSERT', kind: 'number', default: 1, min: 1, max: 1000, step: 1, help: '1 writes a separate statement for each object. A higher number groups rows, which loads faster.' },
      ],
      run: ({ input, opt }) => {
        const { columns, rows } = tableFromJson(parseJson(need(input.src)));
        const d = opt.dialect as Dialect, table = String(opt.table || 'my_table').trim() || 'my_table';
        const parts = [opt.create ? createTable(table, columns, rows, d) : '', insertStatements(table, columns, rows, d, opt.batch)];
        return { kind: 'code', language: 'sql', filename: `${table}.sql`, value: parts.filter(Boolean).join('\n\n') + '\n' };
      } },

    { id: 'yaml-json', name: 'YAML and JSON',
      help: {
        summary: 'Converts YAML to JSON or JSON to YAML. Both hold the same kind of data; YAML is the indentation-based format common in configuration files, JSON the bracketed one common in APIs.',
        example: { input: 'name: api\nports:\n  - 8080', output: '{\n  "name": "api",\n  "ports": [\n    8080\n  ]\n}' },
        notes: [
          'With "Detect automatically", input that parses as JSON and starts with {, [ or a quote is converted to YAML. Everything else is read as YAML.',
          'YAML comments are lost, because JSON has no comments. Anchors and aliases are replaced by the data they refer to.',
          'A YAML file with several documents separated by --- becomes one JSON array.',
          'JSON numbers larger than 9007199254740991 may lose digits. Use JSON Formatter if you need them exact.',
        ],
      },
      keywords: ['yaml to json', 'json to yaml', 'yml'],
      description: 'Converts in either direction. YAML files with several documents become a JSON array.',
      inputs: [{ id: 'src', kind: 'code', language: 'yaml', label: 'YAML or JSON', sample: YAML_SAMPLE }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'yaml-json', label: 'YAML to JSON' }, { value: 'json-yaml', label: 'JSON to YAML' }] },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }] },
      ],
      run: async ({ input, opt }) => {
        const r = await yamlJson(need(input.src), opt.direction, indentOf(opt.indent));
        return { kind: 'code', language: r.language, value: r.value };
      } },

    { id: 'json-path', name: 'JSONPath and JMESPath query',
      help: {
        summary: 'Pulls values out of a JSON document with a query, without writing code. JSONPath and JMESPath are two small query languages for JSON: you describe a path such as "the title of every book under 10" and get the matching values.',
        steps: [
          'Paste the JSON.',
          'Choose the language and type the query.',
          'The matches appear as JSON. For JSONPath, Show can list where each match was found.',
        ],
        example: { input: 'JSONPath $.store.books[?(@.price < 10)].title on the sample', output: '[\n  "Dune",\n  "Emma"\n]' },
        notes: [
          'JSONPath basics: $ is the whole document, .name a key, [0] an item, [*] every item, ..name a key at any depth, [?(@.price < 10)] a filter.',
          'JMESPath has no leading $, writes literals in backticks (`10`) and can reshape results and call functions such as length and sort_by. The supported syntax and functions are listed under the JMESPath option.',
          'JSONPath always returns an array of matches unless "Unwrap a single match" is on. No match gives [].',
          'This is not jq. jq filters will not run here.',
        ],
      },
      keywords: ['query', 'extract', 'jsonpath', 'jmespath', 'filter', 'jq'],
      description: 'JSONPath: $.store.books[*].title   $..price   $.store.books[?(@.price < 10)]   $..books[-1:]. JMESPath: store.books[?price < `10`].title   length(store.books)   store.books[].{t: title, p: price} | sort_by(@, &p).',
      inputs: [{ id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: STORE }],
      options: [
        { id: 'lang', label: 'Language', kind: 'select', default: 'jsonpath', choices: [{ value: 'jsonpath', label: 'JSONPath' }, { value: 'jmespath', label: 'JMESPath' }] },
        { id: 'path', label: 'JSONPath', kind: 'text', default: '$.store.books[?(@.price < 10)].title', placeholder: '$.store.books[*].title', showIf: (o) => (o.lang ?? 'jsonpath') === 'jsonpath' },
        { id: 'jmes', label: 'JMESPath', kind: 'text', default: 'store.books[?price < `10`].title', placeholder: 'store.books[*].title', help: JMES_HELP, showIf: (o) => o.lang === 'jmespath' },
        { id: 'show', label: 'Show', kind: 'select', default: 'value', help: 'A path says where a match was found, for example $[\'store\'][\'books\'][0][\'title\'].', choices: [{ value: 'value', label: 'Matching values' }, { value: 'path', label: 'Paths of the matches' }, { value: 'both', label: 'Paths and values' }], showIf: (o) => (o.lang ?? 'jsonpath') === 'jsonpath' },
        { id: 'first', label: 'Unwrap a single match', kind: 'toggle', help: 'Show one match on its own instead of inside an array.', showIf: (o) => (o.lang ?? 'jsonpath') === 'jsonpath' },
      ],
      run: async ({ input, opt }) => {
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
      } },

    { id: 'json-schema', name: 'JSON Schema',
      help: {
        summary: 'A JSON Schema is a JSON document that describes what other JSON must look like: which keys, which types, which are required. This mode writes a schema from sample JSON, or checks JSON against a schema you supply and lists every place it does not match.',
        steps: [
          'To generate: paste sample JSON and leave the Schema box empty.',
          'To validate: paste the JSON in the first box and the schema in the second.',
          'Each problem is listed with where it is in the JSON, what is wrong and which rule of the schema it breaks.',
        ],
        notes: [
          'A generated schema is a starting point drawn from one sample. It records types and required keys, not limits such as minimum values, lengths or allowed values. Add those by hand.',
          'Supported drafts: 2020-12, 2019-09, draft 7, draft 6 and draft 4. A draft 4 schema is checked by rewriting it to the equivalent draft 7 schema first (id becomes $id; a true exclusiveMinimum or exclusiveMaximum becomes the numeric form), so the "schema rule" shown for a problem uses draft 7 keyword names. Draft 3 schemas are refused.',
          'A schema that refers to other files or URLs with $ref cannot be resolved: nothing is fetched. References inside the same document work.',
          'String formats such as email and date-time are checked when validating.',
        ],
      },
      keywords: ['schema', 'validate', 'ajv', 'generate schema', 'draft 2020-12', 'draft 7', 'draft 4', 'draft-04'],
      description: `Generates a schema from sample JSON. Paste a schema in the second box to validate the JSON against it instead. ${SUPPORTED_DRAFTS}`,
      inputs: [
        { id: 'src', kind: 'code', language: 'json', label: 'JSON', sample: USERS },
        { id: 'schema', kind: 'code', language: 'json', label: 'Schema (optional, to validate)', placeholder: 'Leave empty to generate a schema from the JSON above' },
      ],
      options: [
        { id: 'draft', label: 'Draft', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'From $schema (2020-12 when absent)' }, ...SCHEMA_DRAFTS.map(({ value, label }) => ({ value, label }))],
          help: 'When generating, the draft written into $schema. When validating, the rules used; a choice other than the first overrides the schema\'s own $schema.' },
        { id: 'formats', label: 'Detect string formats', kind: 'toggle', default: true, help: 'date, date-time, email, uri and uuid. Used when generating. Formats are always checked when validating.' },
        { id: 'required', label: 'Mark keys as required', kind: 'toggle', default: true, help: 'Keys present in every sample object are listed as required.' },
        { id: 'closed', label: 'Disallow other keys', kind: 'toggle', help: 'Adds additionalProperties: false to every object when generating.' },
        { id: 'title', label: 'Schema title', kind: 'text', default: '' },
      ],
      run: async ({ input, opt }) => {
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
      } },
    { id: 'config-convert', name: 'Config converter',
      description: 'TOML, INI, .env and .properties to and from JSON and YAML.',
      keywords: ['toml to json', 'json to toml', 'yaml to toml', 'toml to yaml', 'env to json', 'json to env', 'dotenv', 'properties to yaml', 'yaml to properties', 'ini to json', 'json to ini', 'application.properties', 'pyproject', 'cargo.toml', 'config format'],
      help: {
        summary: 'Converts configuration files between TOML (pyproject.toml, Cargo.toml), INI, .env, Java .properties, JSON and YAML. Paste a file, choose what it should become, and copy the result.',
        steps: ['Paste the configuration. Its format is detected; choose it under "From" if the guess is wrong.', 'Choose the format to convert to.', 'Copy or download the result.'],
        example: { input: '[server]\nhost = "0.0.0.0"\nport = 8080', output: '{\n  "server": {\n    "host": "0.0.0.0",\n    "port": 8080\n  }\n}' },
        notes: [
          'Comments are not carried over: JSON has none, and the other formats would put them in the wrong place.',
          'INI, .env and .properties hold only text. With "Read numbers and true/false" on, values such as 8080 and true become numbers and booleans; values with leading zeros stay text.',
          'INI sections become objects, and [a.b] becomes b inside a. Repeated keys written as key[] become a list.',
          'Writing .env, nested keys are joined with "_" in upper case (database.host becomes DATABASE_HOST). Writing .properties, they are joined with dots and lists use [0], [1] as Spring Boot reads them.',
          'TOML has no null, so keys whose value is null are left out; the result says which.',
        ] },
      inputs: [{ id: 'src', kind: 'code', language: 'ini', label: 'Configuration', sample: '# pyproject-style TOML\n[project]\nname = "devvy-demo"\nversion = "1.2.0"\nrequires-python = ">=3.10"\ndependencies = ["requests>=2.31", "rich"]\n\n[tool.ruff]\nline-length = 100\nfix = true' }],
      options: [
        { id: 'from', label: 'From', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, ...CONFIG_FORMATS.map((f) => ({ value: f.value, label: f.label }))] },
        { id: 'to', label: 'To', kind: 'select', default: 'json', choices: CONFIG_FORMATS.map((f) => ({ value: f.value, label: f.label })) },
        { id: 'typed', label: 'Read numbers and true/false', kind: 'toggle', default: true, help: 'For INI, .env and .properties input, which store everything as text.' },
        { id: 'nest', label: 'Nest dotted .properties keys', kind: 'toggle', default: true, help: 'server.port=8080 becomes {"server": {"port": 8080}}. Off keeps "server.port" as one key.' },
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', showIf: (o) => o.to === 'json' || o.to === 'yaml', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }] },
      ],
      run: async ({ input, opt }) => {
        const to = (opt.to ?? 'json') as ConfigFormat;
        const r = await convertConfig(need(input.src), { from: opt.from, to, typed: opt.typed !== false, nest: opt.nest !== false, indent: Number(opt.indent ?? 2) });
        const f = CONFIG_FORMATS.find((x) => x.value === to)!;
        const code = { kind: 'code' as const, language: f.language, value: r.value, filename: to === 'env' ? '.env' : `config.${f.ext}` };
        if (!r.notes.length) return code;
        return { kind: 'multi', parts: [
          { title: f.label, output: code },
          { title: 'Notes', output: { kind: 'kv', rows: [{ label: 'Read as', value: CONFIG_FORMATS.find((x) => x.value === r.from)!.label }, ...r.notes.map((n) => ({ label: 'Note', value: n }))] } },
        ] };
      } },
  ],
});
