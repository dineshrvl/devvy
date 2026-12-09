// Run functions of number-bases.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { oneFile } from '~/tools/_shared/files';
import { sniff, utf8 } from './_bytes';
import { CONTROL, INVISIBLE, charBlock, charCategory, charName, charScript, loadNames, sequenceName, type NameLookup } from './_unicode';
import { entityName } from './_entities';
import { need, code } from './number-bases';

// ---------- number bases ----------

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Parse a whole number of any size in base 2-36. `base` 0 means work it out from a 0x / 0b / 0o prefix, else decimal. */
export function parseInBase(src: string, base = 0): { value: bigint; base: number } {
  let s = src.trim().replace(/[\s_]/g, '');
  if (!s) throw new Idle();
  let neg = false;
  if (s[0] === '-' || s[0] === '+') { neg = s[0] === '-'; s = s.slice(1); }
  const prefix = /^0([xbo])/i.exec(s);
  const prefixBase = prefix ? { x: 16, b: 2, o: 8 }[prefix[1].toLowerCase() as 'x' | 'b' | 'o'] : 0;
  let b = base;
  if (prefixBase && (b === 0 || b === prefixBase)) { b = prefixBase; s = s.slice(2); }
  if (b === 0) b = 10;
  if (b === 10) s = s.replace(/,/g, '');
  if (!Number.isInteger(b) || b < 2 || b > 36) throw new Error('The base must be a whole number from 2 to 36.');
  if (!s) throw new Error('Enter some digits after the prefix.');
  if (s.includes('.')) throw new Error('Only whole numbers can be converted. Remove the decimal point.');
  let value = 0n;
  const big = BigInt(b);
  for (const ch of s.toLowerCase()) {
    const d = DIGITS.indexOf(ch);
    if (d < 0 || d >= b) throw new Error(`"${ch}" is not a digit in base ${b}. Base ${b} uses ${b <= 10 ? `0-${b - 1}` : `0-9 and a-${DIGITS[b - 1]}`}.`);
    value = value * big + BigInt(d);
  }
  return { value: neg ? -value : value, base: b };
}

export function toBase(n: bigint, base: number, o: { upper?: boolean; group?: number } = {}): string {
  const neg = n < 0n;
  let s = (neg ? -n : n).toString(base);
  if (o.upper) s = s.toUpperCase();
  if (o.group) { const pad = (o.group - (s.length % o.group)) % o.group; s = ('0'.repeat(base === 10 ? 0 : pad) + s).replace(new RegExp(`\\B(?=(.{${o.group}})+$)`, 'g'), base === 10 ? ',' : ' '); }
  return (neg ? '-' : '') + s;
}

/** A number of any size with an exact fraction part: value = sign * (int + num / den). */
export interface BaseNumber { neg: boolean; int: bigint; num: bigint; den: bigint; base: number }

/**
 * Parse a number with an optional sign and fraction, in base 2-36. `base` 0 means work it out from a
 * 0x / 0b / 0o prefix, else decimal. Fractions are kept exactly, as a ratio.
 */
export function parseNumber(src: string, base = 0): BaseNumber {
  let s = src.trim().replace(/[\s_]/g, '').replace(/−/g, '-');
  if (!s) throw new Idle();
  let neg = false;
  if (s[0] === '-' || s[0] === '+') { neg = s[0] === '-'; s = s.slice(1); }
  const prefix = /^0([xbo])/i.exec(s);
  const prefixBase = prefix ? { x: 16, b: 2, o: 8 }[prefix[1].toLowerCase() as 'x' | 'b' | 'o'] : 0;
  let b = base;
  if (prefixBase && (b === 0 || b === prefixBase)) { b = prefixBase; s = s.slice(2); }
  if (b === 0) b = 10;
  if (!Number.isInteger(b) || b < 2 || b > 36) throw new Error('The base must be a whole number from 2 to 36.');
  if (b === 10) s = s.replace(/,(?=\d{3}(\D|$))/g, '');
  const pieces = s.split('.');
  if (pieces.length > 2) throw new Error('A number can have only one point.');
  const [whole, frac = ''] = pieces;
  if (!whole && !frac) throw new Error(prefix ? 'Enter some digits after the prefix.' : 'Enter some digits.');
  const big = BigInt(b);
  const digits = (text: string) => {
    let v = 0n;
    for (const ch of text.toLowerCase()) {
      const d = DIGITS.indexOf(ch);
      if (d < 0 || d >= b) throw new Error(`"${ch}" is not a digit in base ${b}. Base ${b} uses ${b <= 10 ? `0-${b - 1}` : `0-9 and a-${DIGITS[b - 1]}`}.`);
      v = v * big + BigInt(d);
    }
    return v;
  };
  const int = digits(whole);
  let num = digits(frac), den = big ** BigInt(frac.length);
  const g = gcd(num, den);
  if (g > 1n) { num /= g; den /= g; }
  return { neg: neg && (int !== 0n || num !== 0n), int, num, den, base: b };
}
function gcd(a: bigint, b: bigint): bigint { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; }

export interface Formatted { text: string; exact: boolean; repeat?: string }
/**
 * Write a number in another base. A fraction that does not end in that base is cut after `digits` places;
 * `repeat` then holds the block of digits that recurs forever, when it was found.
 */
export function formatNumber(n: BaseNumber, base: number, o: { digits?: number; upper?: boolean; group?: number } = {}): Formatted {
  const max = Math.max(1, Math.min(1000, Math.floor(o.digits ?? 20)));
  let text = toBase(n.int, base, { upper: o.upper, group: o.group });
  let exact = true, repeat: string | undefined;
  if (n.num !== 0n) {
    const big = BigInt(base), seen = new Map<bigint, number>();
    let rem = n.num, out = '';
    while (rem !== 0n && out.length < max) {
      seen.set(rem, out.length);
      rem *= big;
      out += DIGITS[Number(rem / n.den)];
      rem %= n.den;
      const at = seen.get(rem);
      if (at !== undefined) { repeat = out.slice(at); break; }
    }
    if (rem !== 0n) {
      exact = false;
      // Fill the remaining places so the cut-off value is as long as asked for.
      while (out.length < max) { rem *= big; out += DIGITS[Number(rem / n.den)]; rem %= n.den; }
    }
    text += `.${o.upper ? out.toUpperCase() : out}`;
    if (repeat && o.upper) repeat = repeat.toUpperCase();
  }
  return { text: (n.neg ? '-' : '') + text, exact, repeat };
}

/** The bit pattern of a whole number in two's complement at a width, or null when it does not fit as signed or unsigned. */
export function twosComplement(value: bigint, bits: number): { pattern: bigint; signed: bigint; unsigned: bigint; fitsSigned: boolean } | null {
  const size = 1n << BigInt(bits), half = size >> 1n;
  if (value < -half || value >= size) return null;
  const pattern = value < 0n ? value + size : value;
  return { pattern, unsigned: pattern, signed: pattern >= half ? pattern - size : pattern, fitsSigned: value < half };
}

/** IEEE 754 bit patterns of a number, as hex. */
export function ieee754(x: number): { single: string; double: string; singleValue: number } {
  const v = new DataView(new ArrayBuffer(8));
  v.setFloat64(0, x);
  const double = v.getBigUint64(0).toString(16).padStart(16, '0');
  v.setFloat32(0, x);
  return { double, single: v.getUint32(0).toString(16).padStart(8, '0'), singleValue: v.getFloat32(0) };
}

// ---------- unicode ----------

export type EscapeStyle = 'js' | 'es6' | 'python' | 'css' | 'html-hex' | 'html-dec' | 'uplus';
export function unicodeEscape(s: string, style: EscapeStyle = 'js', everything = false): string {
  const h = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (!everything && cp >= 32 && cp < 127) { out += ch; continue; }
    if (!everything && (cp === 10 || cp === 13 || cp === 9)) { out += ch; continue; }
    if (style === 'js') out += Array.from({ length: ch.length }, (_, i) => `\\u${h(ch.charCodeAt(i), 4)}`).join('');
    else if (style === 'es6') out += `\\u{${h(cp, 1)}}`;
    else if (style === 'python') out += cp > 0xffff ? `\\U${h(cp, 8)}` : `\\u${h(cp, 4)}`;
    else if (style === 'css') out += `\\${h(cp, 1)} `;
    else if (style === 'html-hex') out += `&#x${h(cp, 1)};`;
    else if (style === 'html-dec') out += `&#${cp};`;
    else out += `U+${h(cp, 4)}`;
  }
  return out;
}

/** Turn \uXXXX, \u{X}, \UXXXXXXXX, \xXX, U+XXXX and numeric HTML references back into characters. */
export function unicodeUnescape(s: string): string {
  const cp = (hex: string, raw: string) => { const n = parseInt(hex, 16); return n <= 0x10ffff ? String.fromCodePoint(n) : raw; };
  return s
    .replace(/\\u\{([0-9a-f]{1,6})\}/gi, (m, x) => cp(x, m))
    .replace(/\\U([0-9a-fA-F]{8})/g, (m, x) => cp(x, m))
    .replace(/((?:\\u[0-9a-fA-F]{4})+)/g, (m) => String.fromCharCode(...m.split('\\u').slice(1).map((x) => parseInt(x, 16))))
    .replace(/\\x([0-9a-f]{2})/gi, (m, x) => cp(x, m))
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, x) => cp(x, m))
    .replace(/&#(\d{1,7});/g, (m, d) => (Number(d) <= 0x10ffff ? String.fromCodePoint(Number(d)) : m))
    .replace(/U\+([0-9a-f]{4,6})\s?/gi, (m, x) => cp(x, m));
}

export type PointStyle = 'uplus' | 'hex' | 'decimal' | 'html';
export function toCodePoints(s: string, style: PointStyle = 'uplus', separator = ' '): string {
  return Array.from(s, (ch) => {
    const cp = ch.codePointAt(0)!;
    const h = cp.toString(16).toUpperCase();
    return style === 'uplus' ? `U+${h.padStart(4, '0')}` : style === 'hex' ? `0x${h}` : style === 'html' ? `&#x${h};` : String(cp);
  }).join(separator);
}

export function fromCodePoints(src: string, bareIsDecimal = false): string {
  const tokens = src.trim().split(/[\s,;]+/).filter(Boolean);
  return tokens.map((t) => {
    const m = /^(U\+|0x|\\u\{?|&#x|&#)?([0-9a-f]+)[;}]?$/i.exec(t);
    if (!m) throw new Error(`"${t}" is not a code point. Use forms such as U+0041, 0x41 or 65.`);
    const decimal = m[1] === '&#' || (!m[1] && bareIsDecimal);
    if (decimal && !/^\d+$/.test(m[2])) throw new Error(`"${t}" is not a decimal number.`);
    const n = parseInt(m[2], decimal ? 10 : 16);
    if (n > 0x10ffff) throw new Error(`"${t}" is above U+10FFFF, the last Unicode code point.`);
    return String.fromCodePoint(n);
  }).join('');
}

const hex4 = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
function visible(cp: number, ch: string): string {
  if (cp < 32) return CONTROL[cp][0];
  if (cp === 32) return 'SP';
  if (INVISIBLE[cp]) return INVISIBLE[cp][0].replace(/^\[|\]$/g, '');
  if (cp >= 0x7f && cp < 0xa0) return 'CTRL';
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `VS${cp - 0xfe00 + 1}`;
  if (cp >= 0xd800 && cp <= 0xdfff) return '?';
  return /^\p{M}$/u.test(ch) ? `◌${ch}` : ch;
}

export function inspect(text: string): (string | number)[][] {
  const rows: (string | number)[][] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const lone = cp >= 0xd800 && cp <= 0xdfff;
    const cat = charCategory(cp);
    const u8 = lone ? '(lone surrogate)' : Array.from(utf8(ch), (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    const u16 = Array.from({ length: ch.length }, (_, i) => ch.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join(' ');
    rows.push([visible(cp, ch), hex4(cp), charName(cp), `${cat.label} (${cat.code})`, charBlock(cp), u8, u16, cp, `&#${cp};`]);
  }
  return rows;
}

export interface CharInfo {
  char: string; shown: string; cp: number; codePoint: string; name: string; category: string; script: string; block: string;
  utf8: string; utf16: string; html: string; css: string; js: string; url: string;
}
const HEX = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');

/** Everything about one code point. `nameOf` is the full name table when loaded, else the built-in rules. */
export function charInfo(ch: string, nameOf: NameLookup = charName): CharInfo {
  const cp = ch.codePointAt(0)!;
  const lone = cp >= 0xd800 && cp <= 0xdfff;
  const cat = charCategory(cp);
  const bytes = lone ? [] : Array.from(utf8(ch));
  const named = entityName(cp);
  return {
    char: ch, shown: visible(cp, ch), cp, codePoint: hex4(cp), name: nameOf(cp), category: `${cat.label} (${cat.code})`, script: charScript(cp), block: charBlock(cp) || 'No block',
    utf8: lone ? '(lone surrogate)' : bytes.map((b) => HEX(b, 2)).join(' '),
    utf16: Array.from({ length: ch.length }, (_, i) => HEX(ch.charCodeAt(i), 4)).join(' '),
    html: named ? `&${named};` : `&#x${HEX(cp, 1)};`,
    css: `\\${HEX(cp, 1)}`,
    js: cp > 0xffff ? `\\u{${HEX(cp, 1)}}` : `\\u${HEX(cp, 4)}`,
    url: lone ? '' : bytes.map((b) => `%${HEX(b, 2)}`).join(''),
  };
}

/** Split text into user-perceived characters (grapheme clusters). */
export function graphemes(text: string): string[] {
  const Seg = (Intl as any).Segmenter;
  if (Seg) return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(text), (s: any) => s.segment as string);
  // Without a segmenter, keep combining marks, joiners and variation selectors with the character before them.
  return text.match(/\P{M}(?:\p{M}|‍\P{M}|[︀-️])*|\p{M}+/gu) ?? [];
}

export const FORMS = ['NFC', 'NFD', 'NFKC', 'NFKD'] as const;
const FORM_NAME: Record<(typeof FORMS)[number], string> = {
  NFC: 'Composed (canonical)', NFD: 'Decomposed (canonical)', NFKC: 'Composed (compatibility)', NFKD: 'Decomposed (compatibility)',
};
export function normalForms(text: string): { form: string; label: string; same: boolean; text: string; codePoints: number; bytes: number; points: string }[] {
  return FORMS.map((form) => {
    const t = text.normalize(form);
    return { form, label: FORM_NAME[form], same: t === text, text: t, codePoints: Array.from(t).length, bytes: utf8(t).length, points: toCodePoints(t.length > 400 ? t.slice(0, 400) : t) };
  });
}

const BIDI = new Set([0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]);
/** Counts and warnings for a whole text. */
export function textSummary(text: string): { label: string; value: string; hint?: string }[] {
  const chars = Array.from(text);
  const scripts = new Map<string, number>();
  let invisible = 0, bidi = 0, lone = 0, combining = 0, astral = 0, ascii = 0;
  for (const ch of chars) {
    const cp = ch.codePointAt(0)!;
    if (cp < 128) ascii++;
    if (cp > 0xffff) astral++;
    if (cp >= 0xd800 && cp <= 0xdfff) { lone++; continue; }
    if (BIDI.has(cp)) bidi++;
    if (cp !== 0x20 && cp !== 0x0a && cp !== 0x0d && cp !== 0x09 && (INVISIBLE[cp] || /^\p{Cf}$/u.test(ch) || cp < 32 || (cp >= 0x7f && cp < 0xa0))) invisible++;
    if (/^\p{M}$/u.test(ch)) combining++;
    if (/^\p{L}$/u.test(ch)) { const s = charScript(cp); scripts.set(s, (scripts.get(s) ?? 0) + 1); }
  }
  const letterScripts = [...scripts.entries()].sort((a, b) => b[1] - a[1]);
  const mixed = ['Latin', 'Cyrillic', 'Greek', 'Armenian', 'Cherokee'].filter((s) => scripts.has(s));
  const forms = normalForms(text).filter((f) => f.same).map((f) => f.form);
  return [
    { label: 'Characters as a reader sees them', value: graphemes(text).length.toLocaleString('en-US'), hint: 'Grapheme clusters: a letter with its accents, or a whole emoji sequence, counts once' },
    { label: 'Code points', value: chars.length.toLocaleString('en-US'), hint: astral ? `${astral.toLocaleString('en-US')} outside the Basic Multilingual Plane (two UTF-16 units each)` : undefined },
    { label: 'UTF-8 bytes', value: (lone ? new TextEncoder().encode(text).length : utf8(text).length).toLocaleString('en-US') },
    { label: 'UTF-16 code units', value: text.length.toLocaleString('en-US'), hint: 'What string length reports in JavaScript, Java and C#' },
    { label: 'ASCII only', value: ascii === chars.length ? 'Yes' : `No: ${(chars.length - ascii).toLocaleString('en-US')} non-ASCII` },
    { label: 'Scripts (letters)', value: letterScripts.length ? letterScripts.map(([s, n]) => `${s} ${n}`).join(', ') : 'None' },
    ...(mixed.length > 1 ? [{ label: 'Mixed look-alike scripts', value: mixed.join(' + '), hint: 'Letters from these scripts can look identical (for example Latin a and Cyrillic а). Check for spoofed words.' }] : []),
    { label: 'Already normalised as', value: forms.length ? forms.join(', ') : 'None of NFC, NFD, NFKC, NFKD' },
    { label: 'Combining marks', value: String(combining) },
    { label: 'Invisible or control characters', value: String(invisible), hint: invisible ? 'Not counting ordinary spaces, tabs and line breaks' : undefined },
    ...(bidi ? [{ label: 'Direction controls', value: String(bidi), hint: 'These can reorder how text is displayed and are used to disguise code and file names' }] : []),
    ...(lone ? [{ label: 'Lone surrogates', value: String(lone), hint: 'Halves of a UTF-16 pair with no partner: this text is not valid Unicode' }] : []),
  ];
}

export function asciiRows(from: number, to: number): (string | number)[][] {
  const rows: (string | number)[][] = [];
  for (let i = from; i <= to; i++) {
    const ch = i < 32 ? CONTROL[i][0] : i === 32 ? 'SP' : i === 127 ? 'DEL' : i >= 128 && i < 160 ? '' : i === 160 ? 'NBSP' : i === 173 ? 'SHY' : String.fromCharCode(i);
    const name = i < 32 ? CONTROL[i][1] : i === 127 ? 'Delete' : i >= 128 && i < 160 ? 'C1 control' : sentence(charName(i)) || (i >= 160 ? `Latin-1 ${/\p{L}/u.test(String.fromCharCode(i)) ? 'letter' : 'symbol'}` : '');
    rows.push([i, i.toString(16).toUpperCase().padStart(2, '0'), i.toString(8).padStart(3, '0'), i.toString(2).padStart(8, '0'), ch, i < 32 || i === 127 ? '' : `&#${i};`, name]);
  }
  return rows;
}
const sentence = (s: string) => (s ? s[0] + s.slice(1).toLowerCase().replace(/\b(latin)\b/, 'Latin') : s);

// ---------- hex dump ----------

export function hexDump(bytes: Uint8Array, start = 0, width = 16, upper = false): { rows: string[][]; text: string } {
  const rows: string[][] = [];
  const pad = Math.max(8, (start + bytes.length).toString(16).length);
  for (let i = 0; i < bytes.length; i += width) {
    const slice = bytes.subarray(i, i + width);
    let hex = '', ascii = '';
    slice.forEach((b, j) => {
      const h = b.toString(16).padStart(2, '0');
      hex += (j ? (j % 8 === 0 ? '  ' : ' ') : '') + (upper ? h.toUpperCase() : h);
      ascii += b >= 32 && b < 127 ? String.fromCharCode(b) : '.';
    });
    const off = (start + i).toString(16).padStart(pad, '0');
    rows.push([upper ? off.toUpperCase() : off, hex, ascii]);
  }
  const hexWidth = width * 3 - 1 + Math.floor((width - 1) / 8);
  return { rows, text: rows.map((r) => `${r[0]}  ${r[1].padEnd(hexWidth)}  |${r[2]}|`).join('\n') };
}

// ---------- whitespace ----------

export interface WhitespaceReport { shown: string; found: (string | number)[][]; summary: { label: string; value: string }[] }

export function visualizeWhitespace(text: string, o: { spaces?: boolean; lineEnds?: boolean } = {}): WhitespaceReport {
  const counts = new Map<number, { n: number; line: number; col: number }>();
  let shown = '', line = 1, col = 1;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const known = INVISIBLE[cp];
    const control = !known && (cp < 32 || (cp >= 0x7f && cp < 0xa0));
    if (known || control) {
      const c = counts.get(cp);
      if (c) c.n++; else counts.set(cp, { n: 1, line, col });
    }
    if (cp === 0x20) shown += o.spaces === false ? ' ' : known[0];
    else if (cp === 0x09) shown += `${known[0]}\t`;
    else if (cp === 0x0a) shown += `${o.lineEnds === false ? '' : known[0]}\n`;
    else if (cp === 0x0d) shown += o.lineEnds === false ? '' : known[0];
    else if (known) shown += known[0];
    else if (control) shown += `[${hex4(cp)}]`;
    else shown += ch;
    if (cp === 0x0a) { line++; col = 1; } else col++;
  }
  const lines = text.split('\n');
  const crlf = (text.match(/\r\n/g) ?? []).length, lf = (text.match(/\n/g) ?? []).length - crlf, cr = (text.match(/\r(?!\n)/g) ?? []).length;
  const endings = [crlf && `CRLF (${crlf})`, lf && `LF (${lf})`, cr && `CR (${cr})`].filter(Boolean) as string[];
  const tabIndent = lines.filter((l) => /^\t/.test(l)).length, spaceIndent = lines.filter((l) => /^ /.test(l)).length;
  const hidden = [...counts.entries()].filter(([cp]) => ![0x20, 0x09, 0x0a, 0x0d].includes(cp)).reduce((n, [, c]) => n + c.n, 0);
  const found = [...counts.entries()].sort((a, b) => b[1].n - a[1].n).map(([cp, c]) =>
    [INVISIBLE[cp]?.[1] ?? (cp < 32 ? CONTROL[cp][1] : 'Control character'), hex4(cp), INVISIBLE[cp]?.[0] ?? `[${hex4(cp)}]`, c.n, `${c.line}:${c.col}`]);
  return { shown, found, summary: [
    { label: 'Hidden or unusual characters', value: String(hidden) },
    { label: 'Line endings', value: endings.length > 1 ? `Mixed: ${endings.join(', ')}` : endings[0] ?? 'None (single line)' },
    { label: 'Lines with trailing whitespace', value: String(lines.filter((l) => /[ \t\u00a0]+\r?$/.test(l)).length) },
    { label: 'Indentation', value: tabIndent && spaceIndent ? `Mixed: ${tabIndent} lines start with a tab, ${spaceIndent} with a space` : tabIndent ? 'Tabs' : spaceIndent ? 'Spaces' : 'None' },
    { label: 'Lines', value: String(lines.length) },
  ] };
}

export function runNumberBaseConverter({ opt }: RunContext): Output | Promise<Output> {
  const raw = String(opt.value ?? '');
  if (!raw.trim()) throw new Idle('Enter a number');
  let n = parseNumber(raw, opt.from === 'custom' ? Number(opt.fromCustom) : Number(opt.from));
  const g = (k: number) => (opt.group ? k : 0);
  const extra = Math.min(36, Math.max(2, Math.round(Number(opt.to) || 36)));
  const places = Number(opt.digits) || 20;
  const bits = opt.width === 'custom' ? Math.min(4096, Math.max(2, Math.round(Number(opt.widthCustom) || 24))) : Number(opt.width) || 0;
  const whole = n.num === 0n;
  const rows: KvRow[] = [];
  let twos: ReturnType<typeof twosComplement> = null, twosNote = '';
  if (bits) {
    if (!whole) twosNote = 'Two\'s complement applies to whole numbers only.';
    else {
      let value = n.neg ? -n.int : n.int;
      if (opt.reading === 'bits') {
        if (n.neg) throw new Error('A bit pattern has no minus sign. Switch "Read the input as" to a value, or remove the sign.');
        if (value >= 1n << BigInt(bits)) throw new Error(`This pattern needs ${value.toString(2).length} bits, which is more than the ${bits}-bit width.`);
        twos = twosComplement(value, bits);
        value = twos!.signed;
        n = { ...n, neg: value < 0n, int: value < 0n ? -value : value };
      } else {
        twos = twosComplement(value, bits);
        if (!twos) twosNote = `Does not fit in ${bits} bits. A signed ${bits}-bit number holds ${(-(1n << BigInt(bits - 1))).toLocaleString('en-US')} to ${((1n << BigInt(bits - 1)) - 1n).toLocaleString('en-US')}.`;
      }
    }
  }
  const fmt = (base: number, group: number, label: string) => {
    const f = formatNumber(n, base, { digits: places, upper: !!opt.upper, group });
    rows.push({ label, value: f.exact ? f.text : `${f.text}…`,
      hint: f.exact ? undefined : f.repeat ? `Never ends in base ${base}: the digits ${f.repeat.length > 24 ? `${f.repeat.slice(0, 24)}… (${f.repeat.length} digits)` : f.repeat} repeat forever` : `Cut after ${places} places; it does not end in base ${base}` });
  };
  fmt(10, g(3), 'Decimal'); fmt(16, g(4), 'Hexadecimal'); fmt(2, g(4), 'Binary'); fmt(8, g(3), 'Octal');
  if (![2, 8, 10, 16].includes(extra)) fmt(extra, 0, `Base ${extra}`);
  if (twos) {
    const hexWidth = Math.ceil(bits / 4);
    const bin = twos.pattern.toString(2).padStart(bits, '0'), hx = twos.pattern.toString(16).padStart(hexWidth, '0');
    rows.push(
      { label: `Two's complement, ${bits}-bit binary`, value: opt.group ? bin.replace(/\B(?=(.{4})+$)/g, ' ') : bin },
      { label: `Two's complement, ${bits}-bit hex`, value: opt.upper ? hx.toUpperCase() : hx },
      { label: `As signed ${bits}-bit`, value: twos.signed.toString(), hint: twos.fitsSigned ? undefined : 'The top bit is set, so a signed reading is negative' },
      { label: `As unsigned ${bits}-bit`, value: twos.unsigned.toString() },
    );
  } else if (twosNote) rows.push({ label: `Two's complement, ${bits}-bit`, value: 'Not available', hint: twosNote });
  if (opt.ieee) {
    const x = Number(formatNumber(n, 10, { digits: 40 }).text);
    const f = ieee754(x);
    rows.push(
      { label: 'IEEE 754 double (64-bit)', value: `0x${opt.upper ? f.double.toUpperCase() : f.double}`, hint: `Stored as ${x}` },
      { label: 'IEEE 754 single (32-bit)', value: `0x${opt.upper ? f.single.toUpperCase() : f.single}`, hint: `Stored as ${f.singleValue}` },
    );
  }
  rows.push({ label: 'Read as', value: `Base ${n.base}${opt.reading === 'bits' && twos ? `, ${bits}-bit two's complement` : ''}` });
  if (whole) rows.push({ label: 'Bits needed', value: String(n.int === 0n ? 1 : n.int.toString(2).length + (n.neg ? 1 : 0)), hint: n.neg ? 'Including a sign bit' : undefined });
  return { kind: 'kv', rows };
}

export function runAsciiTable({ opt }: RunContext): Output | Promise<Output> {
  let rows = opt.range === 'printable' ? asciiRows(32, 126) : opt.range === 'latin1' ? asciiRows(0, 255) : asciiRows(0, 127);
  if (opt.range === 'control') rows = rows.filter((r) => (r[0] as number) < 32 || r[0] === 127);
  const q = String(opt.find ?? '');
  if (q) {
    const lower = q.toLowerCase().trim();
    rows = rows.filter((r) => (q.length === 1 ? r[4] === q || String(r[0]) === q
      : String(r[0]) === lower || String(r[1]).toLowerCase() === lower.replace(/^0x/, '') || String(r[4]).toLowerCase() === lower || String(r[6]).toLowerCase().includes(lower)));
  }
  return { kind: 'table', columns: ['Dec', 'Hex', 'Oct', 'Binary', 'Char', 'HTML', 'Name'], rows, filename: 'ascii-table.csv' };
}

export function runUnicodeConverter({ input, opt }: RunContext): Output | Promise<Output> {
  const s = need(input.src);
  const decode = opt.direction === 'decode' || (opt.direction === 'auto' && /\\u\{?[0-9a-f]{1,6}|\\U[0-9a-f]{8}|\\x[0-9a-f]{2}|&#x?[0-9a-f]+;|U\+[0-9a-f]{4,6}/i.test(s));
  return code(decode ? unicodeUnescape(s) : unicodeEscape(s, opt.style, !!opt.everything));
}

export function runCodePointConverter({ input, opt }: RunContext): Output | Promise<Output> {
  const s = need(input.src);
  if (!s.trim()) throw new Idle();
  const decode = opt.direction === 'decode' || (opt.direction === 'auto' && s.trim().split(/[\s,;]+/).every((t) => /^(U\+|0x|&#x?)[0-9a-f]+;?$/i.test(t)));
  if (decode) return code(fromCodePoints(s, opt.style === 'decimal'));
  return code(toCodePoints(s, opt.style, { space: ' ', comma: ', ', newline: '\n' }[opt.separator as string] ?? ' '));
}

export async function runUnicodeInspector({ input, opt }: RunContext): Promise<Output> {
  const full = need(input.src);
  const LIMIT = 20000;
  const s = full.length > LIMIT ? Array.from(full).slice(0, LIMIT).join('') : full;
  const nameOf = await loadNames();
  let infos = Array.from(s, (ch) => charInfo(ch, nameOf));
  const hidden = (i: CharInfo) => i.cp < 32 || (i.cp >= 0x7f && i.cp < 0xa0) || !!INVISIBLE[i.cp] && i.cp !== 0x20 || /^\p{Cf}$/u.test(i.char);
  if (opt.show === 'nonascii') infos = infos.filter((i) => i.cp > 127);
  else if (opt.show === 'hidden') infos = infos.filter(hidden);
  const counts = new Map<number, number>();
  if (opt.show === 'unique') {
    for (const i of infos) counts.set(i.cp, (counts.get(i.cp) ?? 0) + 1);
    infos = infos.filter((i, at) => infos.findIndex((x) => x.cp === i.cp) === at).sort((a, b) => counts.get(b.cp)! - counts.get(a.cp)! || a.cp - b.cp);
  }
  const unique = opt.show === 'unique';
  const clusters = graphemes(s);
  const clusterRows: (string | number)[][] = [];
  for (const c of clusters.slice(0, 5000)) {
    const pts = Array.from(c);
    if (pts.length < 2) continue;
    const seq = await sequenceName(c);
    clusterRows.push([c, pts.length, toCodePoints(c), seq || pts.map((p) => nameOf(p.codePointAt(0)!)).join(' + '), seq ? 'Named sequence' : /\p{M}/u.test(c) ? 'Base with combining marks' : 'Cluster']);
  }
  const forms = normalForms(s);
  return { kind: 'multi', parts: [
    { title: 'Characters', output: { kind: 'table', filename: 'characters.csv',
      columns: ['Char', 'Code point', 'Name', 'Category', 'Script', 'Block', 'UTF-8', 'UTF-16', 'Decimal', 'HTML', 'CSS', 'JavaScript', 'URL', ...(unique ? ['Count'] : [])],
      rows: infos.map((i) => [i.shown, i.codePoint, i.name, i.category, i.script, i.block, i.utf8, i.utf16, i.cp, i.html, i.css, i.js, i.url, ...(unique ? [counts.get(i.cp)!] : [])]) } },
    { title: 'Summary', output: { kind: 'kv', rows: [...textSummary(s), ...(full.length > LIMIT ? [{ label: 'Note', value: `Only the first ${LIMIT.toLocaleString('en-US')} characters were inspected` }] : [])] } },
    { title: 'Sequences', output: clusterRows.length
      ? { kind: 'table', filename: 'sequences.csv', columns: ['Shown', 'Code points', 'Made of', 'Name', 'Kind'], rows: clusterRows }
      : { kind: 'kv', rows: [{ label: 'Sequences', value: 'None', hint: 'No character here is built from several code points (no combining accents, emoji sequences or flags)' }] } },
    { title: 'Normalisation', output: { kind: 'table', filename: 'normalisation.csv', columns: ['Form', 'Meaning', 'Same as the input', 'Code points', 'UTF-8 bytes', 'Text', 'Code point list'],
      rows: forms.map((f) => [f.form, f.label, f.same ? 'Yes' : 'No', f.codePoints, f.bytes, f.text, f.points]) } },
  ] };
}

export async function runHexViewer(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const startText = String(ctx.opt.start ?? '0').trim() || '0';
  const start = /^0x/i.test(startText) ? parseInt(startText, 16) : parseInt(startText, 10);
  if (!Number.isFinite(start) || start < 0) throw new Error('The start offset must be a number such as 0, 512 or 0x200.');
  if (start >= f.size && f.size > 0) throw new Error(`The start offset is past the end of the file, which is ${f.size.toLocaleString('en-US')} bytes long.`);
  const length = Math.min(1048576, Math.max(1, Math.round(Number(ctx.opt.length) || 4096)));
  const bytes = new Uint8Array(await f.slice(start, start + length).arrayBuffer());
  const head = start === 0 ? bytes : new Uint8Array(await f.slice(0, 16).arrayBuffer());
  const dump = hexDump(bytes, start, Number(ctx.opt.width) || 16, !!ctx.opt.upper);
  const kind = sniff(head);
  return { kind: 'multi', parts: [
    { title: 'Table', output: { kind: 'table', columns: ['Offset', 'Hex', 'ASCII'], rows: dump.rows, filename: `${f.name}.hex.csv` } },
    { title: 'Text dump', output: { kind: 'code', value: dump.text, filename: `${f.name}.hex.txt` } },
    { title: 'File', output: { kind: 'kv', rows: [
      { label: 'Name', value: f.name }, { label: 'Size', value: `${f.size.toLocaleString('en-US')} bytes (${formatBytes(f.size)})` },
      { label: 'Type reported', value: f.type || 'unknown' }, { label: 'Type from first bytes', value: kind.ext === 'bin' ? 'not recognised' : kind.mime },
      { label: 'Showing', value: `bytes ${start.toLocaleString('en-US')} to ${(start + bytes.length - (bytes.length ? 1 : 0)).toLocaleString('en-US')}` },
    ] } },
  ] };
}

export function runWhitespaceVisualizer({ input, opt }: RunContext): Output | Promise<Output> {
  const r = visualizeWhitespace(need(input.src), { spaces: !!opt.spaces, lineEnds: !!opt.lineEnds });
  return { kind: 'multi', parts: [
    { title: 'Marked text', output: { kind: 'code', value: r.shown } },
    { title: 'Characters found', output: { kind: 'table', columns: ['Character', 'Code point', 'Shown as', 'Count', 'First at (line:col)'], rows: r.found, filename: 'whitespace.csv' } },
    { title: 'Summary', output: { kind: 'kv', rows: r.summary } },
  ] };
}
