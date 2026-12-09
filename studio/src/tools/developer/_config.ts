/**
 * Config file formats: JSON, YAML, TOML, INI, .env and Java .properties, read into plain data and written back.
 * TOML goes through smol-toml and YAML through js-yaml; INI, .env and .properties are parsed here.
 */

export type ConfigFormat = 'json' | 'yaml' | 'toml' | 'ini' | 'env' | 'properties';
export const CONFIG_FORMATS: { value: ConfigFormat; label: string; language: string; ext: string }[] = [
  { value: 'json', label: 'JSON', language: 'json', ext: 'json' },
  { value: 'yaml', label: 'YAML', language: 'yaml', ext: 'yaml' },
  { value: 'toml', label: 'TOML', language: 'ini', ext: 'toml' },
  { value: 'ini', label: 'INI', language: 'ini', ext: 'ini' },
  { value: 'env', label: '.env', language: 'shell', ext: 'env' },
  { value: 'properties', label: '.properties', language: 'ini', ext: 'properties' },
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** Text that looks like a number or true/false becomes one; everything else stays text. Leading zeros and long digit runs stay text. */
export function typed(v: string): unknown {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

/** Put `value` at a dotted path, making objects on the way. A key that is already a value keeps its value under "" so nothing is lost. */
function setPath(root: Obj, path: string[], value: unknown) {
  let o = root;
  for (const k of path.slice(0, -1)) {
    const cur = o[k];
    if (isObj(cur)) o = cur;
    else { const next: Obj = cur === undefined ? {} : { '': cur }; o[k] = next; o = next; }
  }
  const last = path[path.length - 1];
  if (isObj(o[last]) && !isObj(value)) (o[last] as Obj)[''] = value; else o[last] = value;
}

// ---------- INI ----------

export function parseIni(src: string, o: { typed?: boolean } = {}): Obj {
  const out: Obj = {};
  let section: Obj = out;
  src.replace(/\r\n?/g, '\n').split('\n').forEach((raw, n) => {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) return;
    const sec = /^\[([^\]]+)\]\s*(?:[;#].*)?$/.exec(line);
    if (sec) {
      // [a.b] is section b inside a; a repeated section adds to the one already read.
      section = out;
      for (const k of sec[1].trim().split('.').map((x) => x.trim())) {
        const cur = section[k];
        if (isObj(cur)) section = cur;
        else { const next: Obj = cur === undefined ? {} : { '': cur }; section[k] = next; section = next; }
      }
      return;
    }
    const m = /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(line);
    if (!m) throw new Error(`INI line ${n + 1}: expected "key = value" or "[section]", found "${line.slice(0, 40)}".`);
    let key = m[1].trim();
    let v = m[2];
    const quoted = /^"(.*)"\s*(?:[;#].*)?$|^'(.*)'\s*(?:[;#].*)?$/.exec(v);
    if (quoted) v = quoted[1] ?? quoted[2];
    else v = v.replace(/\s+[;#].*$/, '').trim();
    const value = o.typed !== false && !quoted ? typed(v) : v;
    if (key.endsWith('[]')) {
      key = key.slice(0, -2);
      const list = Array.isArray(section[key]) ? section[key] as unknown[] : [];
      list.push(value); section[key] = list;
    } else section[key] = value;
  });
  return out;
}

const iniValue = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /^\s|\s$|[;#"=]/.test(s) ? JSON.stringify(s) : s;
};
export function stringifyIni(data: unknown): string {
  if (!isObj(data)) throw new Error('INI needs an object at the top level: key = value pairs and [sections].');
  const lines: string[] = [];
  const write = (o: Obj, path: string[]) => {
    const scalars = Object.entries(o).filter(([, v]) => !isObj(v));
    const tables = Object.entries(o).filter(([, v]) => isObj(v)) as [string, Obj][];
    if (path.length && (scalars.length || !tables.length)) { if (lines.length) lines.push(''); lines.push(`[${path.join('.')}]`); }
    for (const [k, v] of scalars) {
      if (Array.isArray(v)) for (const x of v) lines.push(`${k}[] = ${iniValue(typeof x === 'object' && x !== null ? JSON.stringify(x) : x)}`);
      else lines.push(`${k} = ${iniValue(v instanceof Date ? v.toISOString() : v)}`);
    }
    for (const [k, v] of tables) write(v, [...path, k]);
  };
  write(data, []);
  return lines.join('\n');
}

// ---------- .env ----------

const ENV_ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\', $: '$' };
export function parseEnv(src: string, o: { typed?: boolean } = {}): Obj {
  const out: Obj = {};
  const text = src.replace(/\r\n?/g, '\n');
  let i = 0, line = 1;
  while (i < text.length) {
    const end = text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i);
    const raw = text.slice(i, end);
    const t = raw.trim();
    if (!t || t.startsWith('#')) { i = end + 1; line++; continue; }
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*/.exec(t);
    if (!m) throw new Error(`.env line ${line}: expected NAME=value, found "${t.slice(0, 40)}".`);
    const start = i + raw.indexOf(t) + m[0].length;
    const q = text[start];
    let value: string;
    if (q === '"' || q === "'" || q === '`') {
      // Quoted values may span lines.
      let j = start + 1, v = '';
      while (j < text.length && text[j] !== q) {
        if (q === '"' && text[j] === '\\' && j + 1 < text.length) { v += ENV_ESCAPES[text[j + 1]] ?? `\\${text[j + 1]}`; j += 2; continue; }
        if (text[j] === '\n') line++;
        v += text[j++];
      }
      if (j >= text.length) throw new Error(`.env: the value of ${m[1]} has no closing ${q}.`);
      value = v;
      const nl = text.indexOf('\n', j);
      i = nl < 0 ? text.length : nl + 1;
      out[m[1]] = value;
    } else {
      value = text.slice(start, end).replace(/\s+#.*$/, '').trim();
      out[m[1]] = o.typed ? typed(value) : value;
      i = end + 1;
    }
    line++;
  }
  return out;
}

const envName = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase() || 'VALUE';
const envValue = (v: unknown) => {
  const s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /^[A-Za-z0-9_./:@,+-]*$/.test(s) ? s : `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\$/g, '\\$')}"`;
};
/** Nested keys are joined with "_" and written in upper case: {db: {host}} becomes DB_HOST. Arrays become JSON text. */
export function stringifyEnv(data: unknown): string {
  if (!isObj(data)) throw new Error('.env needs an object at the top level: NAME=value pairs.');
  const lines: string[] = [];
  const walk = (o: Obj, prefix: string) => {
    for (const [k, v] of Object.entries(o)) {
      const name = prefix ? `${prefix}_${envName(k)}` : envName(k);
      if (isObj(v)) walk(v, name); else lines.push(`${name}=${envValue(v)}`);
    }
  };
  walk(data, '');
  return lines.join('\n');
}

// ---------- .properties ----------

function unescapeProp(s: string): string {
  return s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) => (c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ t: '\t', n: '\n', r: '\r', f: '\f' } as Record<string, string>)[c] ?? c));
}
/** Java .properties: "key=value", "key: value" or "key value", # and ! comments, backslash line continuations and \uXXXX escapes. */
export function parseProperties(src: string, o: { typed?: boolean; nest?: boolean } = {}): Obj {
  const out: Obj = {};
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  for (let n = 0; n < lines.length; n++) {
    let line = lines[n].replace(/^\s+/, '');
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    // An odd number of backslashes at the end continues the line.
    while (/(^|[^\\])(\\\\)*\\$/.test(line) && n + 1 < lines.length) line = line.slice(0, -1) + lines[++n].replace(/^\s+/, '');
    const m = /^((?:\\.|[^\s:=\\])*)\s*(?:[:=]\s*|\s+|$)([\s\S]*)$/.exec(line)!;
    const key = unescapeProp(m[1]);
    const raw = unescapeProp(m[2]);
    const value = o.typed ? typed(raw.trim()) : raw;
    if (o.nest) setPath(out, key.split('.'), value); else out[key] = value;
  }
  return out;
}

const escapeProp = (s: string, key: boolean) => {
  let r = s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  if (key) r = r.replace(/([ :=#!])/g, '\\$1'); else r = r.replace(/^([ #!])/, '\\$1');
  return r;
};
/** Nested keys are joined with dots; arrays use [0], [1]... as Spring Boot reads them. */
export function stringifyProperties(data: unknown): string {
  if (!isObj(data)) throw new Error('.properties needs an object at the top level: key=value pairs.');
  const lines: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (isObj(v)) { for (const [k, x] of Object.entries(v)) walk(x, path ? (k === '' ? path : `${path}.${k}`) : k); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    lines.push(`${escapeProp(path, true)}=${escapeProp(v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v), false)}`);
  };
  walk(data, '');
  return lines.join('\n');
}

// ---------- detection and conversion ----------

export function detectConfig(src: string, filename = ''): ConfigFormat {
  const name = filename.toLowerCase();
  const ext = /(^|[\\/])\.env(\.[a-z]+)?$/.test(name) ? 'env' : name.match(/\.([a-z]+)$/)?.[1] ?? '';
  const byExt: Record<string, ConfigFormat> = { json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'env', properties: 'properties' };
  if (byExt[ext]) return byExt[ext];
  const t = src.trim();
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return 'json'; } catch { /* TOML tables also start with [ */ } }
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^[#;!]/.test(l));
  if (!lines.length) return 'yaml';
  if (lines.every((l) => /^(export\s+)?[A-Z_][A-Z0-9_]*=/.test(l))) return 'env';
  const hasSection = lines.some((l) => /^\[[^\]]+\]$/.test(l));
  const eqLines = lines.filter((l) => /^[^=:\s]+\s*=/.test(l)).length;
  if (hasSection || eqLines) {
    // TOML values are typed: quoted strings, numbers, booleans, arrays, inline tables, dates.
    const tomlish = lines.filter((l) => /^[\w."'-]+\s*=\s*("|'|\[|\{|-?\d|true\b|false\b|inf\b|nan\b)/.test(l)).length;
    if (hasSection && tomlish === eqLines) return 'toml';
    if (!hasSection && eqLines === lines.length && tomlish === eqLines) return 'toml';
    if (hasSection) return 'ini';
    if (lines.every((l) => /^[\w.-]+\s*=/.test(l)) && lines.some((l) => /^\w+(\.\w+)+\s*=/.test(l))) return 'properties';
    if (lines.every((l) => /^[\w.-]+\s*=/.test(l))) return 'properties';
  }
  if (lines.some((l) => /^[\w.-]+\s*:\s/.test(l) || /^- /.test(l) || /^[\w.-]+:$/.test(l))) return 'yaml';
  return 'properties';
}

/** Dates (TOML and YAML timestamps) become ISO text for the formats that have no date type. */
const plain = (v: unknown): unknown => (v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.map(plain) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v);
/** TOML has no null: keys whose value is null are left out, and their names returned. */
function dropNulls(v: unknown, path: string, dropped: string[]): unknown {
  if (Array.isArray(v)) return v.filter((x) => x !== null).map((x, i) => dropNulls(x, `${path}[${i}]`, dropped));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (x === null ? (dropped.push(path ? `${path}.${k}` : k), []) : [[k, dropNulls(x, path ? `${path}.${k}` : k, dropped)]])));
  return v;
}

export interface ConvertOptions { from?: ConfigFormat | 'auto'; to: ConfigFormat; typed?: boolean; nest?: boolean; indent?: number; filename?: string }
export interface ConvertResult { value: string; from: ConfigFormat; notes: string[] }

export async function parseConfig(src: string, from: ConfigFormat, o: { typed?: boolean; nest?: boolean } = {}): Promise<unknown> {
  const label = CONFIG_FORMATS.find((f) => f.value === from)!.label;
  try {
    switch (from) {
      case 'json': return JSON.parse(src);
      case 'yaml': { const yaml = await import('js-yaml'); const docs = yaml.loadAll(src) as unknown[]; return docs.length === 1 ? docs[0] : docs; }
      case 'toml': { const { parse } = await import('smol-toml'); return parse(src); }
      case 'ini': return parseIni(src, o);
      case 'env': return parseEnv(src, o);
      case 'properties': return parseProperties(src, o);
    }
  } catch (e) {
    const msg = (e as Error).message;
    throw new Error(msg.startsWith(label) || msg.startsWith('INI') || msg.startsWith('.env') ? msg : `This is not valid ${label}. ${msg}`);
  }
}

export async function stringifyConfig(data: unknown, to: ConfigFormat, indent = 2, notes: string[] = []): Promise<string> {
  switch (to) {
    case 'json': return JSON.stringify(plain(data), null, indent) ?? 'null';
    case 'yaml': { const yaml = await import('js-yaml'); return yaml.dump(data, { indent, lineWidth: -1, noRefs: true }); }
    case 'toml': {
      if (!isObj(data)) throw new Error('TOML needs a table (an object) at the top level, not a list or a single value.');
      const dropped: string[] = [];
      const clean = dropNulls(data, '', dropped);
      if (dropped.length) notes.push(`TOML has no null, so ${dropped.length === 1 ? 'this key was' : 'these keys were'} left out: ${dropped.slice(0, 10).join(', ')}${dropped.length > 10 ? '…' : ''}.`);
      const { stringify } = await import('smol-toml');
      return stringify(clean);
    }
    case 'ini': return stringifyIni(plain(data));
    case 'env': return stringifyEnv(plain(data));
    case 'properties': return stringifyProperties(plain(data));
  }
}

export async function convertConfig(src: string, o: ConvertOptions): Promise<ConvertResult> {
  const from = !o.from || o.from === 'auto' ? detectConfig(src, o.filename) : o.from;
  const notes: string[] = [];
  const data = await parseConfig(src, from, { typed: o.typed, nest: o.nest });
  const value = await stringifyConfig(data, o.to, o.indent ?? 2, notes);
  if ((from === 'yaml' || from === 'toml' || from === 'ini' || from === 'properties' || from === 'env') && /(^|\n)\s*[#;!]/.test(src)) notes.push('Comments are not carried over.');
  if (o.to === 'env' && isObj(data) && Object.values(data).some(isObj)) notes.push('Nested keys were joined with "_" in upper case, as .env has no sections.');
  return { value, from, notes };
}
