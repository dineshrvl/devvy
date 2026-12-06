import { defineTool, Idle, type HelpDoc, type KvRow, type OptionSpec, type Output } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { oneFile } from '~/tools/_shared/files';
import { sniff, utf8, utf8Decode, latin1 } from './_bytes';
import { CONTROL, INVISIBLE, charBlock, charCategory, charName, charScript, loadNames, sequenceName, type NameLookup } from './_unicode';
import { entityName } from './_entities';

const need = (s: string | undefined) => { if (!s) throw new Idle(); return s; };
const code = (value: string) => ({ kind: 'code' as const, value });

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

// ---------- text <-> byte values ----------

export function textToRadix(text: string, radix: 2 | 8 | 10 | 16, o: { pad?: boolean; separator?: string } = {}): string {
  const width = radix === 2 ? 8 : radix === 8 ? 3 : radix === 16 ? 2 : 0;
  return Array.from(utf8(text), (b) => (o.pad !== false && width ? b.toString(radix).padStart(width, '0') : b.toString(radix))).join(o.separator ?? ' ');
}

export function radixToBytes(src: string, radix: 2 | 8 | 10 | 16): Uint8Array {
  const width = radix === 2 ? 8 : radix === 8 ? 3 : radix === 16 ? 2 : 0;
  const name = { 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hex' }[radix];
  let tokens = src.trim().split(/[\s,;:|]+/).filter(Boolean).map((t) => t.replace(/^0[bxo]|^\\x?/i, ''));
  if (tokens.length === 1 && width && tokens[0].length > width) {
    const t = tokens[0];
    if (t.length % width) throw new Error(`Without separators, ${name} needs ${width} digits per byte. This has ${t.length} digits, which does not divide evenly.`);
    tokens = t.match(new RegExp(`.{${width}}`, 'g')) ?? [];
  }
  const ok = radix === 2 ? /^[01]+$/ : radix === 8 ? /^[0-7]+$/ : radix === 10 ? /^\d+$/ : /^[0-9a-f]+$/i;
  return Uint8Array.from(tokens.map((t) => {
    if (!ok.test(t)) throw new Error(`"${t}" is not a ${name} number.`);
    const v = parseInt(t, radix);
    if (v > 255) throw new Error(`"${t}" is ${v}, which is larger than one byte (255).`);
    return v;
  }));
}

export function looksLikeRadix(src: string, radix: 2 | 8 | 10 | 16): boolean {
  const tokens = src.trim().split(/[\s,;:|]+/).filter(Boolean);
  if (!tokens.length) return false;
  if (radix === 2) return tokens.every((t) => /^[01]{8,}$/.test(t) && t.length % 8 === 0);
  if (radix === 8) return tokens.length > 1 && tokens.every((t) => /^[0-3]?[0-7]{2}$/.test(t));
  if (radix === 10) return tokens.length > 1 && tokens.every((t) => /^\d{1,3}$/.test(t) && Number(t) <= 255);
  return tokens.every((t) => /^[0-9a-f]{2}$/i.test(t));
}

function bytesAsText(bytes: Uint8Array): string {
  return utf8Decode(bytes) ?? latin1(bytes);
}

function radixMode(id: string, name: string, radix: 2 | 8 | 10, sample: string, description: string, keywords: string[], help?: HelpDoc) {
  const label = { 2: 'binary', 8: 'octal', 10: 'decimal' }[radix];
  const options: OptionSpec[] = [
    { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: `Text to ${label}` }, { value: 'decode', label: `${label[0].toUpperCase()}${label.slice(1)} to text` }] },
    { id: 'separator', label: 'Separator', kind: 'select', default: 'space', showIf: (o) => o.direction !== 'decode',
      choices: [{ value: 'space', label: 'Space' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }, ...(radix === 10 ? [] : [{ value: 'none', label: 'None' }])] },
    ...(radix === 10 ? [] : [{ id: 'pad', label: `Pad to ${radix === 2 ? 8 : 3} digits`, kind: 'toggle', default: true, showIf: (o) => o.direction !== 'decode' && o.separator !== 'none' } as OptionSpec]),
  ];
  return { id, name, description, keywords, help, inputs: [{ id: 'src', kind: 'code' as const, label: `Text or ${label}`, sample }], options,
    run: ({ input, opt }: { input: Record<string, string>; opt: Record<string, any> }): Output => {
      const s = need(input.src);
      if (!s.trim()) throw new Idle();
      const decode = opt.direction === 'decode' || (opt.direction === 'auto' && looksLikeRadix(s, radix));
      if (decode) return code(bytesAsText(radixToBytes(s, radix)));
      const separator = { space: ' ', comma: ', ', newline: '\n', none: '' }[opt.separator as string] ?? ' ';
      return code(textToRadix(s, radix, { pad: opt.separator === 'none' || opt.pad !== false, separator }));
    } };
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

// ---------- screen ----------

const BASE_CHOICES = [{ value: '0', label: 'Detect (0x, 0b, 0o prefix, else decimal)' }, { value: '2', label: 'Binary (2)' }, { value: '8', label: 'Octal (8)' }, { value: '10', label: 'Decimal (10)' }, { value: '16', label: 'Hexadecimal (16)' }, { value: '32', label: 'Base 32' }, { value: '36', label: 'Base 36' }, { value: 'custom', label: 'Another base (2-36)' }];

export default defineTool({
  id: 'number-bases', name: 'Number Bases & Characters', category: 'developer', icon: 'Binary',
  description: 'Convert numbers between bases, text to binary, octal, ASCII and Unicode code points, and inspect characters and bytes.',
  keywords: ['binary', 'hex', 'octal', 'ascii', 'unicode', 'radix'],
  modes: [
    { id: 'number-base-converter', name: 'Number base converter',
      help: {
        summary: 'Converts a number between decimal (base 10), hexadecimal (16), binary (2), octal (8) and any other base from 2 to 36. It can also show how a negative number is stored in a fixed number of bits (two\'s complement).',
        steps: [
          'Type the number. A 0x, 0b or 0o prefix marks it as hex, binary or octal; otherwise choose the base under "Written in".',
          'Read the result in each base.',
          'To see how a signed integer is stored, choose a two\'s complement width such as 32 bits.',
        ],
        example: { input: '255', output: 'Decimal: 255\nHexadecimal: ff\nBinary: 11111111\nOctal: 377\nBase 36: 73' },
        notes: [
          'Whole numbers of any length are converted exactly; there is no 64-bit limit.',
          'Fractions are exact too. Where a fraction never ends in the target base (0.1 in binary, for example) it is cut at "Fraction places" and the repeating digits are named.',
          'Two\'s complement applies to whole numbers only.',
          'The IEEE 754 rows show how the value is stored as a floating-point number, which may be a rounded value. The hint beside each row shows what is actually stored.',
        ],
      },
      keywords: ['radix', 'hex to decimal', 'binary to decimal', 'base 36', 'twos complement', 'binary fraction', 'signed', 'negative binary'],
      description: 'Numbers of any size, with fractions and negative values, between any bases from 2 to 36. Choose a bit width to see two\'s complement. Spaces and underscores between digits are ignored.',
      options: [
        { id: 'value', label: 'Number', kind: 'text', default: '255', placeholder: '255, -42, 0xff, 0b1111, 10.625' },
        { id: 'from', label: 'Written in', kind: 'select', default: '0', choices: BASE_CHOICES },
        { id: 'fromCustom', label: 'Input base', kind: 'number', default: 7, min: 2, max: 36, step: 1, showIf: (o) => o.from === 'custom' },
        { id: 'to', label: 'Extra output base', kind: 'number', default: 36, min: 2, max: 36, step: 1, help: 'Decimal, hex, binary and octal are always shown. This adds one more base of your choice.' },
        { id: 'width', label: 'Two\'s complement width', kind: 'select', default: '0', help: 'Two\'s complement is how computers store negative whole numbers. Choose the size of the integer type, for example 32 bits for an int.', choices: [{ value: '0', label: 'Off' }, { value: '8', label: '8 bits' }, { value: '16', label: '16 bits' }, { value: '32', label: '32 bits' }, { value: '64', label: '64 bits' }, { value: '128', label: '128 bits' }, { value: 'custom', label: 'Another width' }] },
        { id: 'widthCustom', label: 'Width', kind: 'number', default: 24, min: 2, max: 4096, step: 1, unit: 'bits', showIf: (o) => o.width === 'custom' },
        { id: 'reading', label: 'Read the input as', kind: 'select', default: 'value', showIf: (o) => !!o.width && o.width !== '0',
          help: 'With "bit pattern", ff at 8 bits is read as -1.',
          choices: [{ value: 'value', label: 'A value (minus sign for negatives)' }, { value: 'bits', label: 'A two\'s complement bit pattern' }] },
        { id: 'digits', label: 'Fraction places', kind: 'number', default: 20, min: 1, max: 1000, step: 1, help: 'Where a fraction does not end in the target base, it is cut after this many places.' },
        { id: 'ieee', label: 'Show IEEE 754 float bits', kind: 'toggle', help: 'Adds the bit patterns used to store the value as a 32-bit float and a 64-bit double.' },
        { id: 'group', label: 'Group digits', kind: 'toggle', help: 'Binary in fours, hex in fours, decimal in thousands.' },
        { id: 'upper', label: 'Uppercase letters', kind: 'toggle' },
      ],
      run: ({ opt }) => {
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
      } },

    radixMode('binary-converter', 'Text and binary', 2, 'Hi there', 'Each UTF-8 byte becomes eight binary digits.', ['text to binary', 'binary to text', 'bits'],
      {
        summary: 'Writes text as the ones and zeros a computer stores it as, eight binary digits for each byte, and turns such binary back into text.',
        example: { input: 'Hi', output: '01001000 01101001' },
        notes: [
          'With "Detect automatically", input made only of groups of 8 (or 16, 24...) ones and zeros is decoded; anything else is encoded.',
          'Text is stored as UTF-8, so characters outside ASCII (accented letters, emoji) take two to four bytes each.',
          'To convert a number, not text, to binary, use Number base converter.',
        ],
      }),
    radixMode('octal-converter', 'Text and octal', 8, 'Hi there', 'Each UTF-8 byte becomes an octal number from 000 to 377.', ['text to octal', 'octal to text'],
      {
        summary: 'Writes each byte of the text as an octal (base 8) number from 000 to 377, and turns such numbers back into text. Octal byte values appear in escape sequences such as \\110 in C and shell strings.',
        example: { input: 'Hi', output: '110 151' },
        notes: [
          'With "Detect automatically", input is decoded only if it is two or more three-digit octal numbers. Set Direction yourself for a single value.',
          'To convert a number, not text, to octal, use Number base converter.',
        ],
      }),
    radixMode('ascii-converter', 'Text and ASCII codes', 10, 'Hi there', 'Each character becomes its decimal byte value. Characters outside ASCII use several UTF-8 bytes.', ['char codes', 'ascii to text', 'decimal bytes'],
      {
        summary: 'Writes each character of the text as its ASCII code, a number from 0 to 127 that stands for a letter, digit or symbol, and turns a list of such codes back into text.',
        example: { input: 'Hi', output: '72 105' },
        notes: [
          'With "Detect automatically", input made of two or more numbers from 0 to 255 is decoded to text. To encode text that is itself only numbers, such as "10 20", set Direction to "Text to decimal".',
          'Characters outside ASCII are shown as their UTF-8 bytes, so "é" gives 195 169. For Unicode numbers, use Code points.',
        ],
      }),

    { id: 'ascii-table', name: 'ASCII table',
      help: {
        summary: 'A reference table of the ASCII character set: each of the 128 basic characters with its number in decimal, hex, octal and binary, its HTML code and its name. Use it to look up a control character or a character code.',
        notes: [
          'Filter by a single character (A), a number (65), a hex value (0x41) or part of a name (tab).',
          'A one-character filter matches that character or that decimal number, so "7" finds both the digit 7 and code 7.',
          'Latin-1 adds codes 128 to 255: accented Western European letters and symbols.',
        ],
      },
      keywords: ['character codes', 'control characters', 'chart'],
      options: [
        { id: 'range', label: 'Show', kind: 'select', default: 'ascii', choices: [{ value: 'ascii', label: 'ASCII (0-127)' }, { value: 'printable', label: 'Printable only (32-126)' }, { value: 'control', label: 'Control characters (0-31, 127)' }, { value: 'latin1', label: 'ASCII and Latin-1 (0-255)' }] },
        { id: 'find', label: 'Filter', kind: 'text', placeholder: 'a character, a number or part of a name' },
      ],
      run: ({ opt }) => {
        let rows = opt.range === 'printable' ? asciiRows(32, 126) : opt.range === 'latin1' ? asciiRows(0, 255) : asciiRows(0, 127);
        if (opt.range === 'control') rows = rows.filter((r) => (r[0] as number) < 32 || r[0] === 127);
        const q = String(opt.find ?? '');
        if (q) {
          const lower = q.toLowerCase().trim();
          rows = rows.filter((r) => (q.length === 1 ? r[4] === q || String(r[0]) === q
            : String(r[0]) === lower || String(r[1]).toLowerCase() === lower.replace(/^0x/, '') || String(r[4]).toLowerCase() === lower || String(r[6]).toLowerCase().includes(lower)));
        }
        return { kind: 'table', columns: ['Dec', 'Hex', 'Oct', 'Binary', 'Char', 'HTML', 'Name'], rows, filename: 'ascii-table.csv' };
      } },

    { id: 'unicode-converter', name: 'Unicode escapes',
      help: {
        summary: 'Writes non-ASCII characters as escape sequences such as \\u00E9, so text can be placed in source code or config files that must stay plain ASCII, and turns escapes back into readable text.',
        example: { input: 'Café 😀', output: 'Caf\\u00E9 \\uD83D\\uDE00', note: 'JavaScript style. The emoji needs two \\u escapes there.' },
        notes: [
          'With "Detect automatically", input containing anything that looks like an escape is decoded; otherwise it is encoded.',
          'Decoding understands \\uXXXX, \\u{X}, \\UXXXXXXXX, \\xXX, U+XXXX and numeric HTML references (&#233; and &#xE9;) mixed in one text. Named HTML entities such as &eacute; and escapes such as \\n are left as they are.',
          'Line breaks and tabs are kept as they are unless "Escape ASCII too" is on.',
        ],
      },
      keywords: ['\\u escape', 'unicode escape', 'unescape'],
      description: 'Writes characters as escape sequences, or turns \\uXXXX, \\u{X}, \\UXXXXXXXX, \\xXX, U+XXXX and &#...; back into text.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text or escapes', sample: 'Café → naïve 😀' }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to escapes' }, { value: 'decode', label: 'Escapes to text' }] },
        { id: 'style', label: 'Escape style', kind: 'select', default: 'js', showIf: (o) => o.direction !== 'decode', choices: [
          { value: 'js', label: 'JavaScript, Java, JSON  \\u00E9' }, { value: 'es6', label: 'JavaScript code point  \\u{E9}' }, { value: 'python', label: 'Python  \\u00E9 / \\U0001F600' },
          { value: 'css', label: 'CSS  \\E9' }, { value: 'html-hex', label: 'HTML hex  &#xE9;' }, { value: 'html-dec', label: 'HTML decimal  &#233;' }, { value: 'uplus', label: 'U+00E9' }] },
        { id: 'everything', label: 'Escape ASCII too', kind: 'toggle', help: 'Off: only characters outside plain ASCII are escaped. On: every character, including letters, digits and line breaks.', showIf: (o) => o.direction !== 'decode' },
      ],
      run: ({ input, opt }) => {
        const s = need(input.src);
        const decode = opt.direction === 'decode' || (opt.direction === 'auto' && /\\u\{?[0-9a-f]{1,6}|\\U[0-9a-f]{8}|\\x[0-9a-f]{2}|&#x?[0-9a-f]+;|U\+[0-9a-f]{4,6}/i.test(s));
        return code(decode ? unicodeUnescape(s) : unicodeEscape(s, opt.style, !!opt.everything));
      } },

    { id: 'code-point-converter', name: 'Code points',
      help: {
        summary: 'A code point is the number Unicode gives to a character, written like U+0041 for "A". This lists the code point of every character in a text, or builds text from a list of code points.',
        example: { input: 'Hi 😀', output: 'U+0048 U+0069 U+0020 U+1F600' },
        notes: [
          '"Detect automatically" only decodes when every item has a prefix: U+, 0x or &#. For bare numbers, set Direction to "Code points to text".',
          'When decoding bare numbers, they are read as decimal if Notation is "65" and as hex otherwise.',
          'An emoji or accented letter that looks like one character can be several code points. Unicode inspector explains such sequences.',
        ],
      },
      keywords: ['U+ notation', 'codepoint', 'char code'],
      description: 'Lists the code point of every character, or builds text from a list such as U+0048 U+0069.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text or code points', sample: 'Héllo 😀' }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to code points' }, { value: 'decode', label: 'Code points to text' }] },
        { id: 'style', label: 'Notation', kind: 'select', default: 'uplus', choices: [{ value: 'uplus', label: 'U+0041' }, { value: 'hex', label: '0x41' }, { value: 'decimal', label: '65' }, { value: 'html', label: '&#x41;' }] },
        { id: 'separator', label: 'Separator', kind: 'select', default: 'space', showIf: (o) => o.direction !== 'decode', choices: [{ value: 'space', label: 'Space' }, { value: 'comma', label: 'Comma' }, { value: 'newline', label: 'New line' }] },
      ],
      run: ({ input, opt }) => {
        const s = need(input.src);
        if (!s.trim()) throw new Idle();
        const decode = opt.direction === 'decode' || (opt.direction === 'auto' && s.trim().split(/[\s,;]+/).every((t) => /^(U\+|0x|&#x?)[0-9a-f]+;?$/i.test(t)));
        if (decode) return code(fromCodePoints(s, opt.style === 'decimal'));
        return code(toCodePoints(s, opt.style, { space: ' ', comma: ', ', newline: '\n' }[opt.separator as string] ?? ' '));
      } },

    { id: 'unicode-inspector', name: 'Unicode inspector',
      help: {
        summary: 'Shows exactly which characters a piece of text is made of: the official name, code point, script and byte encoding of each one. Use it to find out what an odd symbol is, why two strings that look the same do not match, or whether text hides invisible characters.',
        steps: [
          'Paste the text.',
          'Read the Characters tab for one row per character. Set List to "Only invisible and control characters" to find hidden ones.',
          'Check Summary for warnings, Sequences for emoji and accents built from several code points, and Normalisation to compare composed and decomposed forms.',
        ],
        notes: [
          'Only the first 20,000 characters are inspected.',
          'The full table of Unicode names is loaded the first time you use this, so the first run takes a moment longer.',
          'Normalisation matters when "é" is stored as one code point in one string and as "e" plus a combining accent in another: they look the same but compare as different. NFC and NFD are the two standard ways to make them match.',
          'Summary warns when Latin, Cyrillic or Greek letters are mixed, which can mean a look-alike (spoofed) word, and when direction controls are present.',
        ],
      },
      keywords: ['character info', 'utf-8 bytes', 'utf-16', 'what character is this', 'unicode name', 'script', 'block', 'normalization', 'nfc', 'nfd', 'grapheme', 'emoji sequence', 'html entity', 'css escape'],
      description: 'Every character with its official Unicode name, category, script, block, UTF-8 and UTF-16 bytes and HTML, CSS, JavaScript and URL escapes, plus emoji sequences, the four normalisation forms and warnings about hidden or look-alike characters.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'Aé ​中한€ 😀é Ω ﬁ 👩‍💻🇮🇳' }],
      options: [
        { id: 'show', label: 'List', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'Every character' }, { value: 'nonascii', label: 'Only non-ASCII' }, { value: 'hidden', label: 'Only invisible and control characters' }, { value: 'unique', label: 'Each different character once, with a count' }] },
      ],
      run: async ({ input, opt }) => {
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
      } },

    { id: 'hex-viewer', name: 'Hex viewer',
      help: {
        summary: 'Shows the raw bytes of any file: the position (offset), each byte in hexadecimal, and the same bytes as text where they are printable. Use it to check a file signature, look for a byte order mark, or see why a file will not open.',
        steps: [
          'Add a file.',
          'To look further into the file, set "Start at offset" and "Bytes to show".',
          'Use the Table tab to read, the Text dump tab to copy, and the File tab for the size and detected type.',
        ],
        notes: [
          'At most 1,048,576 bytes (1 MB) are shown at a time. Move the start offset to see other parts. Files of any size can be opened because only the chosen part is read.',
          'In the ASCII column a dot stands for any byte that is not a printable ASCII character.',
          'This is a viewer. Bytes cannot be edited.',
          '"Type from first bytes" recognises a small set of common formats (PNG, JPEG, GIF, WebP, PDF, ZIP, gzip, MP3, MP4, WOFF2).',
        ],
      },
      keywords: ['hex dump', 'xxd', 'binary file', 'bytes'],
      description: 'Shows the bytes of any file as offset, hex and ASCII. Nothing is uploaded.',
      inputs: [{ id: 'file', kind: 'file', label: 'File', hint: 'Any file' }],
      options: [
        { id: 'width', label: 'Bytes per row', kind: 'select', default: '16', choices: [{ value: '8', label: '8' }, { value: '16', label: '16' }, { value: '24', label: '24' }, { value: '32', label: '32' }] },
        { id: 'start', label: 'Start at offset', kind: 'text', default: '0', placeholder: '0 or 0x1f0', help: 'Decimal, or hex with a 0x prefix.' },
        { id: 'length', label: 'Bytes to show', kind: 'number', default: 4096, min: 16, max: 1048576, step: 256, unit: 'bytes' },
        { id: 'upper', label: 'Uppercase hex', kind: 'toggle' },
      ],
      run: async (ctx) => {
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
      } },

    { id: 'whitespace-visualizer', name: 'Whitespace visualizer',
      help: {
        summary: 'Makes invisible characters visible: spaces show as ·, tabs as →, line endings as ↵, and unusual ones such as no-break or zero-width spaces as labels like [NBSP] and [ZWSP]. Use it when text that looks right fails to match, parse or align.',
        example: { input: 'a b	c', output: 'a·b→	c' },
        notes: [
          'The "Characters found" tab counts each kind and gives the line and column of its first occurrence.',
          'Summary reports mixed line endings (Windows CRLF and Unix LF in one file), mixed tab and space indentation, and lines with trailing whitespace.',
          'A carriage return shows as ␍, so a Windows line ending appears as ␍↵.',
          'The marked text is for reading only. Do not copy it back as your cleaned text.',
        ],
      },
      keywords: ['invisible characters', 'zero width', 'nbsp', 'show tabs', 'hidden characters'],
      description: 'Marks spaces, tabs, line endings and invisible characters such as no-break and zero-width spaces.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'name:\tDevvy \nprice:\u00a042\u200b USD\r\n  indented\u200d line\n\tmixed' }],
      options: [
        { id: 'spaces', label: 'Mark ordinary spaces', kind: 'toggle', default: true },
        { id: 'lineEnds', label: 'Mark line endings', kind: 'toggle', default: true },
      ],
      run: ({ input, opt }) => {
        const r = visualizeWhitespace(need(input.src), { spaces: !!opt.spaces, lineEnds: !!opt.lineEnds });
        return { kind: 'multi', parts: [
          { title: 'Marked text', output: { kind: 'code', value: r.shown } },
          { title: 'Characters found', output: { kind: 'table', columns: ['Character', 'Code point', 'Shown as', 'Count', 'First at (line:col)'], rows: r.found, filename: 'whitespace.csv' } },
          { title: 'Summary', output: { kind: 'kv', rows: r.summary } },
        ] };
      } },
  ],
});
