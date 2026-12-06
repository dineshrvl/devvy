/**
 * A forgiving JSON reader.
 *
 * Without `repair` it accepts JSON5 and JSONC: comments, trailing commas, single-quoted strings,
 * unquoted keys, hex numbers, a leading "+" or ".", Infinity and NaN.
 * With `repair` it also mends common damage: Python and JavaScript literals (True, None, undefined),
 * missing commas, missing closing brackets and quotes, curly "smart" quotes, Markdown code fences,
 * wrapper calls such as ObjectId("...") or callback({...}), unquoted text, and several values in a row.
 */
export interface LenientResult { value: unknown; notes: string[] }

const NUMBER = /[+-]?(?:0[xX][0-9a-fA-F]+|Infinity|NaN|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
const STRICT_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
const WORD = /[A-Za-z_$À-￿][\w$À-￿]*/y;
const BARE_KEY = /[^\s:,{}[\]"'=]+/y;
const SPACE = new Set([' ', '\t', '\n', '\r', ' ', ' ', ' ', '﻿', '\v', '\f']);

export function parseLenient(input: string, repair = false): LenientResult {
  let src = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const notes = new Map<string, number>();
  const note = (n: string) => { notes.set(n, (notes.get(n) ?? 0) + 1); };
  if (repair) {
    const fence = /^\s*```[A-Za-z0-9]*[ \t]*\r?\n([\s\S]*?)\r?\n?```\s*$/.exec(src);
    if (fence) { src = fence[1]; note('Markdown code fence removed'); }
  }
  const n = src.length;
  let i = 0;

  const fail = (message: string, at = i): never => {
    const before = src.slice(0, Math.min(at, n));
    const line = before.split('\n').length;
    throw new Error(`Line ${line}, column ${at - before.lastIndexOf('\n')}: ${message}`);
  };
  const found = () => (i >= n ? 'the end of the input' : src[i] === '\n' ? 'a line break' : `"${src[i]}"`);

  const skip = () => {
    for (;;) {
      const c = src[i];
      if (SPACE.has(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; note('Comments'); continue; }
      if (c === '/' && src[i + 1] === '*') {
        const e = src.indexOf('*/', i + 2);
        if (e < 0) { if (!repair) fail('This comment is never closed with */'); i = n; } else i = e + 2;
        note('Comments'); continue;
      }
      if (repair && c === '#') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; note('Comments'); continue; }
      if (repair && c === '.' && src.startsWith('...', i)) { i += 3; note('Ellipsis removed'); continue; }
      return;
    }
  };

  const str = (): string => {
    const open = src[i], start = i++;
    const close = open === '“' || open === '”' ? '”“' : open === '‘' || open === '’' ? '’‘' : open;
    if (open === "'") note('Single-quoted strings'); else if (open !== '"') note('Curly quotes replaced');
    let out = '', seg = i;
    for (;;) {
      if (i >= n) {
        if (!repair) fail('This string is never closed', start);
        note('Unclosed string closed');
        return out + src.slice(seg, i);
      }
      const c = src[i];
      if (close.includes(c)) { out += src.slice(seg, i); i++; return out; }
      if (c === '\\') {
        out += src.slice(seg, i);
        const e = src[i + 1];
        i += 2;
        if (e === 'n') out += '\n'; else if (e === 't') out += '\t'; else if (e === 'r') out += '\r';
        else if (e === 'b') out += '\b'; else if (e === 'f') out += '\f'; else if (e === 'v') out += '\v'; else if (e === '0') out += '\0';
        else if (e === 'u' || e === 'x') {
          const len = e === 'u' ? 4 : 2, hex = src.slice(i, i + len);
          if (!new RegExp(`^[0-9a-fA-F]{${len}}$`).test(hex)) { if (!repair) fail(`\\${e} must be followed by ${len} hex digits`, i - 2); out += e; }
          else { out += String.fromCharCode(parseInt(hex, 16)); i += len; }
        }
        else if (e === '\r') { if (src[i] === '\n') i++; }
        else if (e === '\n' || e === ' ' || e === ' ') { /* line continuation */ }
        else if (e !== undefined) out += e;
        seg = i; continue;
      }
      if (c === '\n' || c === '\r') {
        if (!repair) fail('A string cannot contain a line break. Close it, or write \\n');
        note('Line breaks inside strings kept as \\n');
      }
      i++;
    }
  };

  const setKey = (o: Record<string, unknown>, k: string, v: unknown) => {
    if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
    else o[k] = v;
  };
  const isQuote = (c: string) => c === '"' || c === "'" || (repair && (c === '“' || c === '”' || c === '‘' || c === '’'));

  const object = (): unknown => {
    const start = i++;
    const o: Record<string, unknown> = {};
    let afterComma = false;
    for (;;) {
      skip();
      if (i >= n) { if (!repair) fail('This object is never closed with }', start); note('Missing closing brackets added'); return o; }
      const c = src[i];
      if (c === '}') { i++; if (afterComma) note('Trailing commas'); return o; }
      if (c === ',') { if (!repair) fail('Unexpected comma'); i++; note('Extra commas removed'); continue; }
      let key: string;
      if (isQuote(c)) key = str();
      else {
        WORD.lastIndex = i;
        let m = WORD.exec(src);
        if (!m && repair) { BARE_KEY.lastIndex = i; m = BARE_KEY.exec(src); }
        if (!m) return fail(`Expected a key but found ${found()}`);
        key = m[0]; i += key.length; note('Unquoted keys');
      }
      skip();
      if (src[i] === ':') i++;
      else if (repair && src[i] === '=') { i += src[i + 1] === '>' ? 2 : 1; note('"=" replaced with ":"'); }
      else fail(`Expected ":" after the key "${key}" but found ${found()}`);
      setKey(o, key, value());
      skip();
      afterComma = false;
      if (src[i] === ',') { i++; afterComma = true; continue; }
      if (src[i] === '}' || i >= n) continue;
      if (repair && src[i] === ';') { i++; continue; }
      if (!repair) fail(`Expected "," or "}" but found ${found()}`);
      if (src[i] === ']') { note('Missing closing brackets added'); return o; }
      note('Missing commas added');
    }
  };

  const array = (): unknown => {
    const start = i++;
    const a: unknown[] = [];
    let afterComma = false;
    for (;;) {
      skip();
      if (i >= n) { if (!repair) fail('This array is never closed with ]', start); note('Missing closing brackets added'); return a; }
      const c = src[i];
      if (c === ']') { i++; if (afterComma) note('Trailing commas'); return a; }
      if (c === ',') { if (!repair) fail('Unexpected comma'); i++; note('Extra commas removed'); continue; }
      if (repair && c === '}') { note('Missing closing brackets added'); return a; }
      a.push(value());
      skip();
      afterComma = false;
      if (src[i] === ',') { i++; afterComma = true; continue; }
      if (src[i] === ']' || i >= n) continue;
      if (!repair) fail(`Expected "," or "]" but found ${found()}`);
      if (src[i] === '}') continue;
      note('Missing commas added');
    }
  };

  const value = (): unknown => {
    skip();
    if (i >= n) { if (!repair) fail('The input ends before a value was given'); note('Missing values became null'); return null; }
    const c = src[i];
    if (c === '{') return object();
    if (c === '[') return array();
    if (isQuote(c)) return str();
    NUMBER.lastIndex = i;
    const num = NUMBER.exec(src);
    if (num && !/[A-Za-z_$]/.test(src[i + num[0].length] ?? '')) {
      i += num[0].length;
      const t = num[0];
      if (!STRICT_NUMBER.test(t)) note(/Infinity|NaN/.test(t) ? 'Infinity and NaN (written as null in strict JSON)' : 'Non-standard numbers');
      if (/^[+-]?0[xX]/.test(t)) return (t[0] === '-' ? -1 : 1) * parseInt(t.replace(/^[+-]/, ''), 16);
      if (/Infinity/.test(t)) return t[0] === '-' ? -Infinity : Infinity;
      return Number(t);
    }
    WORD.lastIndex = i;
    const w = WORD.exec(src);
    if (w) {
      const word = w[0];
      const after = i + word.length;
      if (word === 'true') { i = after; return true; }
      if (word === 'false') { i = after; return false; }
      if (word === 'null') { i = after; return null; }
      if (!repair) fail(`"${word}" is not a value. Text must be in quotes`);
      if (word === 'True' || word === 'TRUE') { i = after; note('Python or upper-case literals'); return true; }
      if (word === 'False' || word === 'FALSE') { i = after; note('Python or upper-case literals'); return false; }
      if (word === 'None' || word === 'NULL' || word === 'nil' || word === 'undefined') { i = after; note('None, nil and undefined became null'); return null; }
      let j = after;
      if (word === 'new') { while (src[j] === ' ') j++; WORD.lastIndex = j; const m = WORD.exec(src); if (m) j += m[0].length; }
      if (src[j] === '(') {
        i = j + 1;
        note('Wrapper calls unwrapped');
        skip();
        let inner: unknown = null;
        if (src[i] !== ')') { inner = value(); skip(); while (src[i] === ',') { i++; value(); skip(); } }
        if (src[i] === ')') i++;
        return inner;
      }
      const end = src.slice(i).search(/[,}\]\n:]/);
      const raw = end < 0 ? src.slice(i) : src.slice(i, i + end);
      i += raw.length;
      note('Unquoted text quoted');
      return raw.trim();
    }
    return fail(`Expected a value but found ${found()}`);
  };

  let result = value();
  skip();
  if (repair) {
    while (i < n && (src[i] === ';' || src[i] === ',')) { i++; skip(); }
    if (i < n) {
      const all = [result];
      while (i < n) {
        const at = i;
        all.push(value());
        skip();
        while (i < n && (src[i] === ';' || src[i] === ',')) { i++; skip(); }
        if (i === at) fail(`Unexpected ${found()}`);
      }
      note('Several values in a row wrapped in one array');
      result = all;
    }
  } else if (i < n) fail(`The value is complete, but there is more text after it starting with ${found()}`);
  return { value: result, notes: [...notes].map(([k, c]) => (c > 1 ? `${k} (${c.toLocaleString('en-US')})` : k)) };
}

/** Each non-empty line is its own JSON document (JSON Lines / NDJSON). Returns null when that is not the case. */
export function parseJsonLines(src: string): unknown[] | null {
  const out: unknown[] = [];
  let start = 0;
  while (start < src.length) {
    let end = src.indexOf('\n', start);
    if (end < 0) end = src.length;
    const line = src.slice(start, end).trim();
    start = end + 1;
    if (!line) continue;
    const c = line[0];
    if (c !== '{' && c !== '[' && c !== '"' && !/[-0-9tfn]/.test(c)) return null;
    try { out.push(JSON.parse(line)); } catch { return null; }
  }
  return out.length >= 2 ? out : null;
}
