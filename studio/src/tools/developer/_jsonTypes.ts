/** Type declarations in several languages from a shape inferred from sample JSON. */

export type Prim = 'string' | 'integer' | 'number' | 'boolean' | 'null';
export interface Shape {
  prims: Set<Prim>;
  /** Format shared by every string seen, '' when they disagree, undefined when no string was seen. */
  format?: string;
  /** An integer outside the 32-bit range was seen. */
  big?: boolean;
  fields?: Map<string, { shape: Shape; count: number }>;
  objects: number;
  items?: Shape;
  isArray: boolean;
}

export type TypeLang = 'zod' | 'go' | 'python-dataclass' | 'pydantic' | 'rust' | 'kotlin' | 'java' | 'csharp';
export interface TypeOptions {
  root?: string;
  /** 'convention' renames fields to the language's usual style and maps them back to the JSON key; 'keep' leaves legal names alone. */
  naming?: 'convention' | 'keep';
  /** 'auto': optional when a key is missing from some samples. */
  optional?: 'auto' | 'all' | 'none';
  nullAsOptional?: boolean;
  /** Use date, time and UUID types for strings that all look like one. */
  richTypes?: boolean;
  exported?: boolean;
}

type Ty =
  | { k: 'string' | 'integer' | 'number' | 'boolean' | 'any'; format?: string; big?: boolean; nullable?: boolean }
  | { k: 'ref'; name: string; nullable?: boolean }
  | { k: 'array'; of: Ty; nullable?: boolean }
  | { k: 'union'; of: Ty[]; nullable?: boolean };
interface Field { key: string; type: Ty; optional: boolean }
interface Struct { name: string; fields: Field[] }
interface Model { structs: Struct[]; root: Ty; rootName: string }

const words = (s: string): string[] => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.toLowerCase());
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
export const pascalCase = (s: string) => { const p = words(s).map(cap).join(''); return /^[A-Za-z]/.test(p) ? p : `T${p}`; };
export const camelCase = (s: string) => { const w = words(s); const c = w.map((x, i) => (i ? cap(x) : x)).join(''); return /^[A-Za-z]/.test(c) ? c : `_${c}`; };
export const snakeCase = (s: string) => { const c = words(s).join('_'); return /^[A-Za-z]/.test(c) ? c : `_${c}`; };
const singular = (s: string) => (/ies$/i.test(s) ? s.replace(/ies$/i, 'y') : /(ses|xes|zes|ches|shes)$/i.test(s) ? s.slice(0, -2) : /[^s]s$/i.test(s) ? s.slice(0, -1) : s);

function buildModel(shape: Shape, o: TypeOptions): Model {
  const structs: Struct[] = [];
  const bySig = new Map<string, string>();
  const used = new Set<string>();
  const unique = (base: string) => { let n = base, i = 2; while (used.has(n)) n = `${base}${i++}`; used.add(n); return n; };

  const toType = (s: Shape, hint: string): Ty => {
    const vs: Ty[] = [];
    if (s.prims.has('string')) vs.push({ k: 'string', format: s.format || undefined });
    if (s.prims.has('number')) vs.push({ k: 'number' }); else if (s.prims.has('integer')) vs.push({ k: 'integer', big: s.big });
    if (s.prims.has('boolean')) vs.push({ k: 'boolean' });
    if (s.fields) vs.push({ k: 'ref', name: declare(s, hint) });
    if (s.isArray) vs.push({ k: 'array', of: s.items && (s.items.prims.size || s.items.fields || s.items.isArray) ? toType(s.items, singular(hint)) : { k: 'any' } });
    const t: Ty = vs.length === 0 ? { k: 'any' } : vs.length === 1 ? vs[0] : { k: 'union', of: vs };
    return s.prims.has('null') ? { ...t, nullable: true } : t;
  };
  const declare = (s: Shape, hint: string): string => {
    const slot: Struct = { name: '', fields: [] };
    structs.push(slot);
    for (const [key, f] of s.fields!) {
      const type = toType(f.shape, pascalCase(key) || 'Item');
      let optional = o.optional === 'all' ? true : o.optional === 'none' ? false : f.count < s.objects;
      if (o.nullAsOptional && type.nullable && type.k !== 'any') { type.nullable = false; optional = true; }
      slot.fields.push({ key, type, optional });
    }
    const sig = JSON.stringify(slot.fields);
    const known = bySig.get(sig);
    if (known) { structs.splice(structs.indexOf(slot), 1); return known; }
    slot.name = unique(pascalCase(hint) || 'Item');
    bySig.set(sig, slot.name);
    return slot.name;
  };

  const rootName = pascalCase(o.root || 'Root') || 'Root';
  const root = toType(shape, rootName);
  return { structs, root, rootName };
}

/** Definitions before the things that use them. */
function dependencyOrder(structs: Struct[]): Struct[] {
  const byName = new Map(structs.map((s) => [s.name, s]));
  const done = new Set<string>(), out: Struct[] = [];
  const refs = (t: Ty): string[] => (t.k === 'ref' ? [t.name] : t.k === 'array' ? refs(t.of) : t.k === 'union' ? t.of.flatMap(refs) : []);
  const visit = (s: Struct) => {
    if (done.has(s.name)) return;
    done.add(s.name);
    for (const f of s.fields) for (const r of refs(f.type)) { const d = byName.get(r); if (d) visit(d); }
    out.push(s);
  };
  structs.forEach(visit);
  return out;
}

const RESERVED: Record<string, Set<string>> = {
  go: new Set(),
  python: new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case type id list dict set str int float bool object model_config'.split(' ')),
  rust: new Set('as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await dyn abstract become box do final macro override priv typeof unsized virtual yield try'.split(' ')),
  kotlin: new Set('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(' ')),
  java: new Set('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null record var yield'.split(' ')),
  csharp: new Set(),
  zod: new Set(),
};

/** Field names for one struct: convention or kept, never reserved, never repeated. */
function fieldNames(s: Struct, style: (k: string) => string, reserved: Set<string>, keep: boolean, alsoAvoid: string[] = []): string[] {
  const used = new Set<string>(alsoAvoid);
  return s.fields.map((f) => {
    let n = keep && /^[A-Za-z_][A-Za-z0-9_]*$/.test(f.key) ? f.key : style(f.key);
    if (!n || n === '_') n = style(`field ${f.key}`) || 'field';
    if (reserved.has(n)) n = `${n}_`;
    const base = n;
    for (let i = 2; used.has(n); i++) n = `${base}${i}`;
    used.add(n);
    return n;
  });
}

const HEAD = (lang: string) => `Generated from sample JSON by Devvy (${lang}). Check optional fields and number sizes against your real data.`;

// ---------- Zod ----------

function zod(m: Model, o: TypeOptions): string {
  const ex = o.exported === false ? '' : 'export ';
  const schemaName = (n: string) => `${n[0].toLowerCase()}${n.slice(1)}Schema`;
  const ty = (t: Ty): string => {
    let s: string;
    if (t.k === 'string') {
      const f = o.richTypes !== false ? t.format : '';
      s = `z.string()${f === 'date-time' ? '.datetime({ offset: true })' : f === 'date' ? '.date()' : f === 'email' ? '.email()' : f === 'uri' ? '.url()' : f === 'uuid' ? '.uuid()' : ''}`;
    } else if (t.k === 'integer') s = 'z.number().int()';
    else if (t.k === 'number') s = 'z.number()';
    else if (t.k === 'boolean') s = 'z.boolean()';
    else if (t.k === 'any') s = 'z.unknown()';
    else if (t.k === 'ref') s = schemaName(t.name);
    else if (t.k === 'array') s = `z.array(${ty(t.of)})`;
    else if (t.k === 'union') s = `z.union([${t.of.map(ty).join(', ')}])`;
    else s = 'z.unknown()';
    return t.nullable && t.k !== 'any' ? `${s}.nullable()` : s;
  };
  const key = (k: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k));
  const out = [`// ${HEAD('Zod')}`, "import { z } from 'zod';"];
  for (const s of dependencyOrder(m.structs)) {
    out.push(`${ex}const ${schemaName(s.name)} = z.object({\n${s.fields.map((f) => `  ${key(f.key)}: ${ty(f.type)}${f.optional ? '.optional()' : ''},`).join('\n')}${s.fields.length ? '\n' : ''}});\n${ex}type ${s.name} = z.infer<typeof ${schemaName(s.name)}>;`);
  }
  if (m.root.k !== 'ref') {
    const n = m.root.k === 'array' ? `${m.rootName}List` : m.rootName;
    out.push(`${ex}const ${schemaName(n)} = ${ty(m.root)};\n${ex}type ${n} = z.infer<typeof ${schemaName(n)}>;`);
  }
  return out.join('\n\n') + '\n';
}

// ---------- Go ----------

function go(m: Model, o: TypeOptions): string {
  let usesTime = false;
  const base = (t: Ty): string => {
    if (t.k === 'string') { if (o.richTypes !== false && t.format === 'date-time') { usesTime = true; return 'time.Time'; } return 'string'; }
    if (t.k === 'integer') return t.big ? 'int64' : 'int';
    if (t.k === 'number') return 'float64';
    if (t.k === 'boolean') return 'bool';
    if (t.k === 'ref') return t.name;
    if (t.k === 'array') return `[]${ty(t.of, false)}`;
    return 'any';
  };
  const ty = (t: Ty, optional: boolean): string => { const b = base(t); return (t.nullable || optional) && t.k !== 'array' && t.k !== 'any' && t.k !== 'union' ? `*${b}` : b; };
  const blocks: string[] = [];
  for (const s of m.structs) {
    // Go fields must be exported (capitalised) for encoding/json, so names always follow the convention.
    const names = fieldNames(s, pascalCase, RESERVED.go, false);
    const types = s.fields.map((f) => ty(f.type, f.optional));
    const w1 = Math.max(0, ...names.map((n) => n.length)), w2 = Math.max(0, ...types.map((t) => t.length));
    blocks.push(`type ${s.name} struct {\n${s.fields.map((f, i) => `\t${names[i].padEnd(w1)} ${types[i].padEnd(w2)} \`json:"${f.key.replace(/"/g, '\\"')}${f.optional ? ',omitempty' : ''}"\``).join('\n')}${s.fields.length ? '\n' : ''}}`);
  }
  if (m.root.k !== 'ref') blocks.push(`type ${m.root.k === 'array' ? `${m.rootName}List` : m.rootName} ${ty(m.root, false)}`);
  return [`// ${HEAD('Go, encoding/json')}`, 'package main', ...(usesTime ? ['import "time"'] : []), ...blocks].join('\n\n') + '\n';
}

// ---------- Python ----------

function python(m: Model, o: TypeOptions, pydantic: boolean): string {
  const imports = new Set<string>();
  let usesAny = false, usesAlias = false, usesField = false;
  const ty = (t: Ty): string => {
    let s: string;
    if (t.k === 'string') {
      const f = pydantic && o.richTypes !== false ? t.format : '';
      if (f === 'date-time') { imports.add('from datetime import datetime'); s = 'datetime'; }
      else if (f === 'date') { imports.add('from datetime import date'); s = 'date'; }
      else if (f === 'uuid') { imports.add('from uuid import UUID'); s = 'UUID'; }
      else s = 'str';
    } else if (t.k === 'integer') s = 'int';
    else if (t.k === 'number') s = 'float';
    else if (t.k === 'boolean') s = 'bool';
    else if (t.k === 'any') { usesAny = true; return 'Any'; }
    else if (t.k === 'ref') s = t.name;
    else if (t.k === 'array') s = `list[${ty(t.of)}]`;
    else if (t.k === 'union') s = t.of.map(ty).join(' | ');
    else s = 'Any';
    return t.nullable ? `${s} | None` : s;
  };
  const blocks: string[] = [];
  for (const s of dependencyOrder(m.structs)) {
    const names = fieldNames(s, snakeCase, RESERVED.python, o.naming === 'keep');
    const lines = s.fields.map((f, i) => {
      const renamed = names[i] !== f.key;
      let type = ty(f.type);
      if (f.optional && !/\| None$/.test(type) && type !== 'Any') type += ' | None';
      if (pydantic) {
        if (renamed) { usesAlias = usesField = true; return { req: !f.optional, text: `    ${names[i]}: ${type} = Field(${f.optional ? 'default=None, ' : ''}alias=${JSON.stringify(f.key)})` }; }
        return { req: !f.optional, text: `    ${names[i]}: ${type}${f.optional ? ' = None' : ''}` };
      }
      return { req: !f.optional, text: `    ${names[i]}: ${type}${f.optional ? ' = None' : ''}${renamed ? `  # JSON key ${JSON.stringify(f.key)}` : ''}` };
    });
    // Dataclass fields without a default must come first.
    const ordered = pydantic ? lines : [...lines.filter((l) => l.req), ...lines.filter((l) => !l.req)];
    const body = ordered.map((l) => l.text);
    if (pydantic && lines.some((l) => l.text.includes('alias='))) body.unshift('    model_config = ConfigDict(populate_by_name=True)', '');
    blocks.push(`${pydantic ? '' : '@dataclass\n'}class ${s.name}${pydantic ? '(BaseModel)' : ''}:\n${body.length ? body.join('\n') : '    pass'}`);
  }
  if (m.root.k !== 'ref') blocks.push(`${m.root.k === 'array' ? `${m.rootName}List` : m.rootName} = ${ty(m.root)}`);
  const head = [`# ${HEAD(pydantic ? 'Python, pydantic v2' : 'Python 3.10+ dataclasses')}`, 'from __future__ import annotations', ''];
  if (!pydantic) head.push('from dataclasses import dataclass');
  for (const i of [...imports].sort()) head.push(i);
  if (usesAny) head.push('from typing import Any');
  if (pydantic) head.push(`from pydantic import BaseModel${usesAlias ? ', ConfigDict' : ''}${usesField ? ', Field' : ''}`);
  return head.join('\n') + '\n\n\n' + blocks.join('\n\n\n') + '\n';
}

// ---------- Rust ----------

function rust(m: Model, o: TypeOptions): string {
  const ty = (t: Ty, optional = false): string => {
    let s: string;
    if (t.k === 'string') s = 'String';
    else if (t.k === 'integer') s = 'i64';
    else if (t.k === 'number') s = 'f64';
    else if (t.k === 'boolean') s = 'bool';
    else if (t.k === 'ref') s = t.name;
    else if (t.k === 'array') s = `Vec<${ty(t.of)}>`;
    else return optional ? 'Option<serde_json::Value>' : 'serde_json::Value';
    return t.nullable || optional ? `Option<${s}>` : s;
  };
  const blocks: string[] = [];
  for (const s of m.structs) {
    const names = fieldNames(s, snakeCase, RESERVED.rust, o.naming === 'keep');
    const lines = s.fields.flatMap((f, i) => {
      const attrs: string[] = [];
      if (names[i] !== f.key) attrs.push(`rename = ${JSON.stringify(f.key)}`);
      if (f.optional) attrs.push('default', 'skip_serializing_if = "Option::is_none"');
      return [...(attrs.length ? [`    #[serde(${attrs.join(', ')})]`] : []), `    pub ${names[i]}: ${ty(f.type, f.optional)},`];
    });
    blocks.push(`#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]\npub struct ${s.name} {\n${lines.join('\n')}${lines.length ? '\n' : ''}}`);
  }
  if (m.root.k !== 'ref') blocks.push(`pub type ${m.root.k === 'array' ? `${m.rootName}List` : m.rootName} = ${ty(m.root)};`);
  return [`// ${HEAD('Rust, serde and serde_json')}`, 'use serde::{Deserialize, Serialize};', ...blocks].join('\n\n') + '\n';
}

// ---------- Kotlin ----------

function kotlin(m: Model, o: TypeOptions): string {
  let usesElement = false, usesName = false;
  const ty = (t: Ty, optional = false): string => {
    let s: string;
    if (t.k === 'string') s = 'String';
    else if (t.k === 'integer') s = t.big ? 'Long' : 'Int';
    else if (t.k === 'number') s = 'Double';
    else if (t.k === 'boolean') s = 'Boolean';
    else if (t.k === 'ref') s = t.name;
    else if (t.k === 'array') s = `List<${ty(t.of)}>`;
    else { usesElement = true; s = 'JsonElement'; }
    return t.nullable || optional ? `${s}?` : s;
  };
  const blocks: string[] = [];
  for (const s of m.structs) {
    const names = fieldNames(s, camelCase, RESERVED.kotlin, o.naming === 'keep');
    const lines = s.fields.map((f, i) => {
      const renamed = names[i] !== f.key;
      if (renamed) usesName = true;
      return `    ${renamed ? `@SerialName(${JSON.stringify(f.key).replace(/\$/g, '\\$')}) ` : ''}val ${names[i]}: ${ty(f.type, f.optional)}${f.optional ? ' = null' : ''},`;
    });
    blocks.push(lines.length ? `@Serializable\ndata class ${s.name}(\n${lines.join('\n')}\n)` : `@Serializable\nclass ${s.name}`);
  }
  if (m.root.k !== 'ref') blocks.push(`typealias ${m.root.k === 'array' ? `${m.rootName}List` : m.rootName} = ${ty(m.root)}`);
  const imports = [...(usesName ? ['import kotlinx.serialization.SerialName'] : []), 'import kotlinx.serialization.Serializable', ...(usesElement ? ['import kotlinx.serialization.json.JsonElement'] : [])];
  return [`// ${HEAD('Kotlin, kotlinx.serialization')}`, imports.join('\n'), ...blocks].join('\n\n') + '\n';
}

// ---------- Java ----------

function java(m: Model, o: TypeOptions): string {
  const imports = new Set<string>();
  const ty = (t: Ty, boxed: boolean): string => {
    const box = boxed || !!t.nullable;
    if (t.k === 'string') {
      const f = o.richTypes !== false ? t.format : '';
      if (f === 'date-time') { imports.add('java.time.OffsetDateTime'); return 'OffsetDateTime'; }
      if (f === 'date') { imports.add('java.time.LocalDate'); return 'LocalDate'; }
      if (f === 'uuid') { imports.add('java.util.UUID'); return 'UUID'; }
      return 'String';
    }
    if (t.k === 'integer') return t.big ? (box ? 'Long' : 'long') : box ? 'Integer' : 'int';
    if (t.k === 'number') return box ? 'Double' : 'double';
    if (t.k === 'boolean') return box ? 'Boolean' : 'boolean';
    if (t.k === 'ref') return t.name;
    if (t.k === 'array') { imports.add('java.util.List'); return `List<${ty(t.of, true)}>`; }
    return 'Object';
  };
  const blocks: string[] = [];
  for (const s of m.structs) {
    const names = fieldNames(s, camelCase, RESERVED.java, o.naming === 'keep');
    const lines = s.fields.map((f, i) => {
      const renamed = names[i] !== f.key;
      if (renamed) imports.add('com.fasterxml.jackson.annotation.JsonProperty');
      return `    ${renamed ? `@JsonProperty(${JSON.stringify(f.key)}) ` : ''}${ty(f.type, f.optional)} ${names[i]}`;
    });
    blocks.push(`public record ${s.name}(${lines.length ? `\n${lines.join(',\n')}\n` : ''}) {}`);
  }
  if (m.root.k !== 'ref') blocks.push(`// The top-level value is ${ty(m.root, true)}.`);
  const head = [`// ${HEAD('Java 17 records, Jackson')}\n// Optional and nullable fields use boxed types and may be null. Java allows one public type per file: split these up or nest them.`];
  if (imports.size) head.push([...imports].sort().map((i) => `import ${i};`).join('\n'));
  return [...head, ...blocks].join('\n\n') + '\n';
}

// ---------- C# ----------

function csharp(m: Model, o: TypeOptions): string {
  const usings = new Set<string>(['System.Text.Json.Serialization']);
  const isValue = (t: Ty) => t.k === 'integer' || t.k === 'number' || t.k === 'boolean' || (t.k === 'string' && o.richTypes !== false && ['date-time', 'date', 'uuid'].includes(t.format ?? ''));
  const ty = (t: Ty, optional = false): string => {
    let s: string;
    if (t.k === 'string') {
      const f = o.richTypes !== false ? t.format : '';
      if (f === 'date-time') { usings.add('System'); s = 'DateTimeOffset'; }
      else if (f === 'date') { usings.add('System'); s = 'DateOnly'; }
      else if (f === 'uuid') { usings.add('System'); s = 'Guid'; }
      else s = 'string';
    } else if (t.k === 'integer') s = t.big ? 'long' : 'int';
    else if (t.k === 'number') s = 'double';
    else if (t.k === 'boolean') s = 'bool';
    else if (t.k === 'ref') s = t.name;
    else if (t.k === 'array') { usings.add('System.Collections.Generic'); s = `List<${ty(t.of)}>`; }
    else { usings.add('System.Text.Json'); s = 'JsonElement'; }
    return t.nullable || optional ? `${s}?` : s;
  };
  const blocks: string[] = [];
  for (const s of m.structs) {
    // A property may not share its class's name.
    const names = fieldNames(s, pascalCase, RESERVED.csharp, o.naming === 'keep', [s.name]);
    const lines = s.fields.map((f, i) => {
      const nullable = f.optional || !!f.type.nullable;
      const required = !nullable && !isValue(f.type) ? 'required ' : '';
      return `    [JsonPropertyName(${JSON.stringify(f.key)})]\n    public ${required}${ty(f.type, f.optional)} ${names[i]} { get; set; }`;
    });
    blocks.push(`public class ${s.name}\n{\n${lines.join('\n\n')}${lines.length ? '\n' : ''}}`);
  }
  if (m.root.k !== 'ref') blocks.push(`// The top-level value is ${ty(m.root)}.`);
  return [`// ${HEAD('C# 11, System.Text.Json')}`, [...usings].sort().map((u) => `using ${u};`).join('\n'), ...blocks].join('\n\n') + '\n';
}

export const TYPE_LANGS: { value: TypeLang; label: string; language: string; ext: string }[] = [
  { value: 'zod', label: 'Zod schemas', language: 'typescript', ext: 'ts' },
  { value: 'go', label: 'Go structs', language: 'go', ext: 'go' },
  { value: 'python-dataclass', label: 'Python dataclasses', language: 'python', ext: 'py' },
  { value: 'pydantic', label: 'Python pydantic models', language: 'python', ext: 'py' },
  { value: 'rust', label: 'Rust structs (serde)', language: 'rust', ext: 'rs' },
  { value: 'kotlin', label: 'Kotlin data classes', language: 'kotlin', ext: 'kt' },
  { value: 'java', label: 'Java records', language: 'java', ext: 'java' },
  { value: 'csharp', label: 'C# classes', language: 'csharp', ext: 'cs' },
];

export function shapeToTypes(shape: Shape, lang: TypeLang, o: TypeOptions = {}): string {
  const m = buildModel(shape, o);
  switch (lang) {
    case 'zod': return zod(m, o);
    case 'go': return go(m, o);
    case 'python-dataclass': return python(m, o, false);
    case 'pydantic': return python(m, o, true);
    case 'rust': return rust(m, o);
    case 'kotlin': return kotlin(m, o);
    case 'java': return java(m, o);
    case 'csharp': return csharp(m, o);
    default: throw new Error(`Unknown language: ${lang}`);
  }
}
