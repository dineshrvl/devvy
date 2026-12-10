/**
 * HCL (HashiCorp configuration: Terraform .tf and .tfvars, Packer, Nomad). Read: attributes, blocks with
 * labels (resource "aws_instance" "web" { ... } becomes resource.aws_instance.web, as Terraform's JSON form
 * does), lists, objects, strings, heredocs, numbers and booleans. Anything else (references, function calls,
 * arithmetic) is kept as its text inside "${...}". Write: simple HCL, objects as blocks.
 */
import type { Adapter } from './types';
import { asTree, isObj, toPlain, type Obj } from './model';

export function parseHcl(src: string): Obj {
  let i = 0;
  const n = src.length;
  const fail = (msg: string): never => { const line = src.slice(0, i).split('\n').length; throw new Error(`This is not valid HCL. Line ${line}: ${msg}`); };
  const skip = (newlines = true) => {
    for (;;) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || (newlines && c === '\n')) { i++; continue; }
      if (c === '#' || (c === '/' && src[i + 1] === '/')) { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      return;
    }
  };
  const ident = () => { const m = /[A-Za-z_][\w-]*/y; m.lastIndex = i; const r = m.exec(src); if (!r) return null; i += r[0].length; return r[0]; };
  const string = (): string => {
    i++; // opening quote
    let out = '';
    while (i < n && src[i] !== '"') {
      const c = src[i];
      if (c === '\\') {
        const e = src[i + 1];
        const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
        if (e === 'u') { out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)); i += 6; continue; }
        out += map[e] ?? e; i += 2; continue;
      }
      if (c === '$' && src[i + 1] === '{') { const s = i; let depth = 0; do { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; i++; } while (i < n && depth > 0); out += src.slice(s, i); continue; }
      if (c === '\n') fail('a string is not closed');
      out += c; i++;
    }
    if (src[i] !== '"') fail('a string is not closed');
    i++;
    return out;
  };
  const heredoc = (): string => {
    const m = /<<(-?)([A-Za-z_]\w*)[ \t]*\r?\n/y; m.lastIndex = i;
    const r = m.exec(src) ?? fail('a heredoc marker is not valid');
    i += r[0].length;
    const lines: string[] = [];
    for (;;) {
      if (i >= n) fail(`the heredoc ${r[2]} is not closed`);
      let e = src.indexOf('\n', i); if (e < 0) e = n;
      const line = src.slice(i, e).replace(/\r$/, '');
      i = e + 1;
      if (line.trim() === r[2]) break;
      lines.push(line);
    }
    if (r[1]) { const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)![0].length)); return lines.map((l) => l.slice(pad)).join('\n') + '\n'; }
    return lines.join('\n') + '\n';
  };
  /** An expression this reader does not evaluate: its text, to the end of the line or the closing bracket. */
  const raw = (): string => {
    const s = i; let depth = 0;
    while (i < n) {
      const c = src[i];
      if (c === '"') { string(); continue; }
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
      else if ((c === '\n' || c === ',') && depth === 0) break;
      else if (c === '#' && depth === 0) break;
      i++;
    }
    return `\${${src.slice(s, i).trim()}}`;
  };
  const value = (): unknown => {
    skip();
    const c = src[i];
    if (c === '"') return string();
    if (c === '<' && src[i + 1] === '<') return heredoc();
    if (c === '[') {
      i++; const arr: unknown[] = [];
      for (;;) { skip(); if (src[i] === ']') { i++; return arr; } arr.push(value()); skip(); if (src[i] === ',') i++; else if (src[i] !== ']') fail('expected , or ] in a list'); }
    }
    if (c === '{') {
      i++; const obj: Obj = {};
      for (;;) {
        skip(); if (src[i] === '}') { i++; return obj; }
        const k = src[i] === '"' ? string() : ident() ?? fail('expected a key in an object');
        skip(); if (src[i] === '=' || src[i] === ':') i++; else fail('expected = after an object key');
        obj[k] = value(); skip(); if (src[i] === ',') i++;
      }
    }
    const num = /-?\d+(\.\d+)?([eE][+-]?\d+)?(?=\s*($|[\n,\]}#]|\/\/))/y; num.lastIndex = i;
    const m = num.exec(src); if (m) { i += m[0].length; return Number(m[0]); }
    const word = /(true|false|null)(?=\s*($|[\n,\]}#]|\/\/))/y; word.lastIndex = i;
    const w = word.exec(src); if (w) { i += w[1].length; return w[1] === 'null' ? null : w[1] === 'true'; }
    return raw();
  };
  const insert = (into: Obj, type: string, labels: string[], body: Obj) => {
    if (!labels.length) {
      if (!(type in into)) into[type] = body;
      else if (Array.isArray(into[type])) (into[type] as unknown[]).push(body);
      else into[type] = [into[type], body];
      return;
    }
    const cur = into[type];
    const next = isObj(cur) ? cur : (into[type] = {} as Obj) as Obj;
    insert(next, labels[0], labels.slice(1), body);
  };
  const body = (end: string | null): Obj => {
    const out: Obj = {};
    for (;;) {
      skip();
      if (end ? src[i] === end : i >= n) { if (end) i++; return out; }
      if (i >= n) fail('a block is not closed');
      const name = src[i] === '"' ? string() : ident() ?? fail(`unexpected "${src[i]}"`);
      skip(false);
      if (src[i] === '=' && src[i + 1] !== '=') { i++; out[name] = value(); continue; }
      const labels: string[] = [];
      for (;;) {
        skip(false);
        if (src[i] === '"') labels.push(string());
        else if (src[i] === '{') { i++; insert(out, name, labels, body('}')); break; }
        else { const l = ident(); if (!l) fail(`expected = or { after "${name}"`); labels.push(l!); }
      }
    }
  };
  return body(null);
}

const IDENT = /^[A-Za-z_][\w-]*$/;
const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;

export function stringifyHcl(root: Obj, step = '  '): string {
  const expr = (v: unknown, at: string): string => {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'string') { const m = /^\$\{([\s\S]*)\}$/.exec(v); return m && !m[1].includes('${') ? m[1] : q(v); }
    if (typeof v !== 'object') return String(v);
    if (Array.isArray(v)) return v.length ? `[${v.map((x) => expr(x, at)).join(', ')}]` : '[]';
    const e = Object.entries(v as Obj);
    if (!e.length) return '{}';
    return `{\n${e.map(([k, x]) => `${at}${step}${IDENT.test(k) ? k : q(k)} = ${expr(x, at + step)}`).join('\n')}\n${at}}`;
  };
  const block = (o: Obj, at: string): string[] => {
    const lines: string[] = [];
    for (const [k, v] of Object.entries(o)) {
      const name = IDENT.test(k) ? k : q(k);
      if (isObj(v) && Object.keys(v).length && IDENT.test(k)) lines.push(`${at}${name} {`, ...block(v, at + step), `${at}}`);
      else if (Array.isArray(v) && v.length > 1 && v.every((x) => isObj(x)) && IDENT.test(k)) for (const x of v) lines.push(`${at}${name} {`, ...block(x as Obj, at + step), `${at}}`);
      else lines.push(`${at}${name} = ${expr(v, at)}`);
    }
    return lines;
  };
  return block(root, '').join('\n') + '\n';
}

export const hcl: Adapter = {
  id: 'hcl',
  detect: (s) => {
    const t = s.text();
    if (/^\s*(resource|variable|provider|module|output|data|locals|terraform)\s+("[^"]*"\s*)*\{/m.test(t)) return 85;
    return /^\s*[A-Za-z_][\w-]*(\s+"[^"]*")+\s*\{/m.test(t) ? 70 : 0;
  },
  read: async (s, _o, notes) => {
    const v = parseHcl(s.text());
    if (/\$\{/.test(JSON.stringify(v))) notes.push('References, function calls and other expressions are kept as text inside ${...}.');
    return { kind: 'tree', value: v };
  },
  write: async (d, o, notes) => {
    let v = toPlain(asTree(d, o), notes);
    if (!isObj(v)) { v = { [String(o.xmlItem || 'item')]: v }; notes.push('HCL needs named attributes at the top, so the data was put under one name.'); }
    return stringifyHcl(v as Obj);
  },
};
