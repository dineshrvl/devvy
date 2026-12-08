import { defineTool, Idle, type OptionSpec } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { rename } from '~/tools/_shared/files';
import { entityName } from './_entities';
import { base32Decode, base32Encode, base64ToBytes, bytesToBase64, bytesToHex, hexToBytes, latin1, sniff, utf8, utf8Decode } from './_bytes';

const need = (s: string | undefined) => { if (!s) throw new Idle(); return s; };
const code = (value: string, language?: string) => ({ kind: 'code' as const, value, language });

// ---------- URL ----------

export type UrlEncodeMode = 'component' | 'uri' | 'form' | 'all';
export function urlEncode(s: string, mode: UrlEncodeMode = 'component'): string {
  try {
    if (mode === 'uri') return encodeURI(s);
    if (mode === 'all') return Array.from(utf8(s), (b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
    const strict = encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return mode === 'form' ? strict.replace(/%20/g, '+') : strict;
  } catch { throw new Error('This text contains half of a surrogate pair (a broken emoji or symbol) and cannot be URL-encoded.'); }
}

/** Decode percent-encoding. Sequences that are not valid UTF-8 are left as they are instead of failing. */
export function urlDecode(s: string, plusAsSpace = false): string {
  const src = plusAsSpace ? s.replace(/\+/g, ' ') : s;
  try { return decodeURIComponent(src); }
  catch { return src.replace(/(?:%[0-9a-f]{2})+/gi, (run) => { try { return decodeURIComponent(run); } catch { return run; } }); }
}

// ---------- HTML entities ----------

const BASIC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export interface EntityOptions { scope?: 'basic' | 'nonascii' | 'all'; style?: 'named' | 'decimal' | 'hex' }
export function htmlEncode(s: string, o: EntityOptions = {}): string {
  const scope = o.scope ?? 'basic', style = o.style ?? 'named';
  const numeric = (cp: number) => (style === 'hex' ? `&#x${cp.toString(16).toUpperCase()};` : `&#${cp};`);
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (BASIC[ch]) out += style === 'named' || scope !== 'all' ? BASIC[ch] : numeric(cp);
    else if (scope === 'all' && !/\s/.test(ch)) out += numeric(cp);
    else if (scope === 'nonascii' && cp > 126) out += style === 'named' && entityName(cp) ? `&${entityName(cp)};` : numeric(cp);
    else if (scope === 'all' && cp > 126) out += numeric(cp);
    else out += ch;
  }
  return out;
}

let scratch: HTMLTextAreaElement | null = null;
const entityCache = new Map<string, string>();
const BASIC_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', euro: '\u20ac' };
/**
 * Without a page (workflow runs in Node: the command-line runner, scheduled runs): numeric
 * references and the common named ones; any other name is left as written.
 */
function decodeWithoutDom(m: string): string {
  const body = m.replace(/^&/, '').replace(/;$/, '');
  if (body[0] === '#') {
    const n = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  }
  return BASIC_ENTITIES[body] ?? BASIC_ENTITIES[body.toLowerCase()] ?? m;
}
/** Decode named and numeric character references using the browser's own entity table. */
export function htmlDecode(s: string): string {
  return s.replace(/&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});?/gi, (m) => {
    let v = entityCache.get(m);
    if (v === undefined) {
      if (typeof document === 'undefined') v = decodeWithoutDom(m);
      else {
        scratch ??= document.createElement('textarea');
        scratch.innerHTML = m;
        v = scratch.value;
      }
      entityCache.set(m, v);
    }
    return v;
  });
}

// ---------- ROT ----------

export function rot(s: string, variant: 'rot13' | 'rot5' | 'rot18' | 'rot47' | 'caesar', shift = 13): string {
  const turn = (c: number, base: number, size: number, by: number) => String.fromCharCode(base + ((c - base + by) % size + size) % size);
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    const upper = c >= 65 && c <= 90, lower = c >= 97 && c <= 122, digit = c >= 48 && c <= 57;
    if (ch.length > 1) out += ch;
    else if (variant === 'rot47') out += c >= 33 && c <= 126 ? turn(c, 33, 94, 47) : ch;
    else if ((upper || lower) && variant !== 'rot5') out += turn(c, upper ? 65 : 97, 26, variant === 'caesar' ? shift : 13);
    else if (digit && (variant === 'rot5' || variant === 'rot18')) out += turn(c, 48, 10, 5);
    else out += ch;
  }
  return out;
}

// ---------- Morse ----------

const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...',
  ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', _: '..--.-', '"': '.-..-.', $: '...-..-', '@': '.--.-.',
};
const UNMORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

export const looksLikeMorse = (s: string) => /^[\s.\-·•−–—_/|]+$/.test(s) && /[.\-·•−–—_]/.test(s);

export function morseEncode(s: string, o: { dot?: string; dash?: string; wordGap?: string } = {}): string {
  const skipped = new Set<string>();
  const out = s.split(/\r?\n/).map((line) => line.trim().split(/\s+/).filter(Boolean).map((word) =>
    Array.from(word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()).map((ch) => {
      const m = MORSE[ch];
      if (!m) { skipped.add(ch); return ''; }
      return m.replace(/\./g, o.dot ?? '.').replace(/-/g, o.dash ?? '-');
    }).filter(Boolean).join(' ')).filter(Boolean).join(o.wordGap ?? ' / ')).join('\n');
  if (!out.trim() && skipped.size) throw new Error('None of these characters exist in Morse code. Use letters, digits and common punctuation.');
  return out;
}

export function morseDecode(s: string): string {
  return s.split(/\r?\n/).map((line) => line.replace(/[·•]/g, '.').replace(/[−–—_]/g, '-').trim()
    .split(/\s*[/|]\s*|\s{3,}/).map((word) => word.trim().split(/\s+/).filter(Boolean).map((sym) => UNMORSE[sym] ?? '\ufffd').join('')).join(' ')).join('\n');
}

// ---------- screen ----------

const direction: OptionSpec = { id: 'direction', label: 'Direction', kind: 'select', default: 'encode', choices: [{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }] };
const perLine: OptionSpec = { id: 'lines', label: 'Each line separately', kind: 'toggle', help: 'On: each line is encoded on its own and the line breaks are kept. Off: line breaks are encoded too.' };
const eachLine = (s: string, on: boolean, fn: (t: string) => string) => (on ? s.split('\n').map((l) => (l ? fn(l) : l)).join('\n') : fn(s));

function decodedOutput(bytes: Uint8Array, as: string, name = 'decoded') {
  const t = as === 'file' ? null : as === 'latin1' ? latin1(bytes) : utf8Decode(bytes);
  if (t !== null && (as !== 'auto' || !/[\u0000-\u0008\u000e-\u001f]/.test(t))) return code(t);
  if (as === 'utf8') throw new Error('The decoded bytes are not UTF-8 text. Set "Result" to "File" to save them, or to "Latin-1" to see them as single-byte characters.');
  const kind = sniff(bytes);
  return { kind: 'files' as const, files: [{ blob: new Blob([bytes as BlobPart], { type: kind.mime }), filename: `${name}.${kind.ext}` }] };
}
const resultAs: OptionSpec = { id: 'as', label: 'Result', kind: 'select', default: 'auto',
  help: 'How to show the decoded bytes. Latin-1 shows every byte as one character, which never fails but garbles UTF-8 text.',
  choices: [{ value: 'auto', label: 'Text, or a file if it is binary' }, { value: 'utf8', label: 'Text (UTF-8)' }, { value: 'latin1', label: 'Text (Latin-1)' }, { value: 'file', label: 'File' }] };

const IMAGE_TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp' };

export default defineTool({
  id: 'encoders', name: 'Encode & Decode', category: 'developer', icon: 'Binary',
  description: 'Base64, Base32, hex, URL and HTML encoding, ROT13, Morse code and image data URIs.',
  keywords: ['encode', 'decode', 'escape', 'unescape'],
  modes: [
    { id: 'base64', name: 'Base64 encode',
      help: {
        summary: 'Base64 writes any data using only letters, digits, "+" and "/", so it can travel through places that only accept plain text, such as JSON, email or a URL. This encodes text, or any file, as Base64.',
        steps: [
          'Type or paste text, or add a file. If a file is added, the text is ignored.',
          'Turn on "URL-safe alphabet" if the result will go in a URL or a file name.',
          'Copy the result.',
        ],
        example: { input: 'Hello', output: 'SGVsbG8=' },
        notes: [
          'Base64 is not encryption. Anyone can decode it.',
          'The result is about a third larger than the input.',
          'Text is encoded as UTF-8 before it is converted.',
          'A data: URI is never wrapped, whatever "Wrap lines at" says.',
        ],
      },
      keywords: ['btoa', 'base64url', 'data url'],
      description: 'Encodes text as UTF-8 and then Base64. Add a file to encode the file instead.',
      inputs: [
        { id: 'src', kind: 'code', label: 'Text', sample: 'Hello, Devvy! Привет' },
        { id: 'file', kind: 'file', label: 'Or a file', hint: 'Any file. It replaces the text above.' },
      ],
      options: [
        { id: 'urlSafe', label: 'URL-safe alphabet (- and _)', kind: 'toggle', help: 'Uses - and _ in place of + and /, which have a meaning in URLs and file names. JWTs use this form.' },
        { id: 'padding', label: 'Keep = padding', kind: 'toggle', default: true, help: 'The = signs at the end fill the last group. Turn off where = is not allowed; decoders can work without it.' },
        { id: 'wrap', label: 'Wrap lines at', kind: 'select', default: '0', choices: [{ value: '0', label: 'No wrapping' }, { value: '64', label: '64 characters (PEM)' }, { value: '76', label: '76 characters (MIME)' }] },
        { id: 'dataUri', label: 'Output a data: URI', kind: 'toggle', help: 'Adds the data:type;base64, prefix so the result can be used directly as a link or image source.', showIf: (o) => !o.urlSafe },
      ],
      run: async ({ input, files, opt }) => {
        const file = files.file?.[0];
        if (!file && !input.src) throw new Idle();
        const bytes = file ? new Uint8Array(await file.arrayBuffer()) : utf8(input.src);
        const b64 = bytesToBase64(bytes, { urlSafe: !!opt.urlSafe, padding: !!opt.padding, wrap: opt.dataUri && !opt.urlSafe ? 0 : Number(opt.wrap) });
        return code(opt.dataUri && !opt.urlSafe ? `data:${file ? file.type || 'application/octet-stream' : 'text/plain;charset=utf-8'};base64,${b64}` : b64);
      } },

    { id: 'base64-decode', name: 'Base64 decode',
      help: {
        summary: 'Turns Base64 back into the original text or file. Use it to read a Base64 value from a config file, an email source or an API response.',
        example: { input: 'SGVsbG8=', output: 'Hello' },
        notes: [
          'Standard and URL-safe Base64 are both read. Missing "=" padding, line breaks and a leading "data:...;base64," are all accepted.',
          'If the decoded bytes are not readable text (an image or a PDF, for example) you get a file to download. Its type is guessed from the first bytes; unknown types are saved as .bin.',
          'To decode the parts of a JWT, use the JWT tool: it also reads the claims.',
        ],
      },
      keywords: ['atob', 'base64url'],
      description: 'Reads standard or URL-safe Base64, with or without padding, line breaks or a data: prefix.',
      inputs: [{ id: 'src', kind: 'code', label: 'Base64', sample: 'SGVsbG8sIERldnZ5ISDQn9GA0LjQstC10YI=' }],
      options: [resultAs],
      run: ({ input, opt }) => { if (!input.src?.trim()) throw new Idle(); return decodedOutput(base64ToBytes(input.src), opt.as); } },

    { id: 'base32-encoder', name: 'Base32',
      help: {
        summary: 'Base32 writes data using only the letters A to Z and the digits 2 to 7, so it survives being typed by hand or read aloud. It is the usual format for two-factor (TOTP) secrets. This converts text to Base32 and back.',
        example: { input: 'Hello', output: 'JBSWY3DP' },
        notes: [
          'Encoding takes text only, as UTF-8. There is no file input.',
          'Decoding ignores spaces, line breaks, missing "=" padding and letter case.',
          'The result is about 60% larger than the input.',
        ],
      },
      keywords: ['base32 decode', 'rfc 4648', 'totp secret'],
      inputs: [{ id: 'src', kind: 'code', label: 'Text or Base32', sample: 'Hello, Devvy!' }],
      options: [
        direction,
        { id: 'variant', label: 'Alphabet', kind: 'select', default: 'rfc', help: 'Use Standard unless the other system asks for base32hex.', choices: [{ value: 'rfc', label: 'Standard (A-Z, 2-7)' }, { value: 'hex', label: 'Extended hex (0-9, A-V)' }] },
        { id: 'padding', label: 'Keep = padding', kind: 'toggle', default: true, showIf: (o) => o.direction !== 'decode' },
        { ...resultAs, showIf: (o) => o.direction === 'decode' },
      ],
      run: ({ input, opt }) => {
        if (opt.direction === 'decode') { if (!input.src?.trim()) throw new Idle(); return decodedOutput(base32Decode(input.src, opt.variant), opt.as); }
        return code(base32Encode(utf8(need(input.src)), opt.variant, !!opt.padding));
      } },

    { id: 'hex-encoder', name: 'Hex encode',
      help: {
        summary: 'Shows each byte of the text as two hexadecimal digits (base 16, using 0 to 9 and a to f). Use it to see exactly which bytes a piece of text is made of, or to build a byte literal for code.',
        example: { input: 'Hello', output: '48 65 6c 6c 6f' },
        notes: [
          'Text is encoded as UTF-8, so a character outside ASCII gives more than one byte: "é" is c3 a9.',
        ],
      },
      keywords: ['hexadecimal', 'text to hex', 'bytes'],
      description: 'Shows the UTF-8 bytes of the text as hexadecimal.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'Hello, Devvy!' }],
      options: [
        { id: 'format', label: 'Format', kind: 'select', default: 'space', choices: [
          { value: 'plain', label: '48656c6c6f' }, { value: 'space', label: '48 65 6c 6c 6f' }, { value: 'colon', label: '48:65:6c:6c:6f' },
          { value: '0x', label: '0x48, 0x65, 0x6c' }, { value: 'x', label: '\\x48\\x65\\x6c' }, { value: 'percent', label: '%48%65%6c' }] },
        { id: 'upper', label: 'Uppercase digits', kind: 'toggle' },
      ],
      run: ({ input, opt }) => {
        const f: Record<string, { separator?: string; prefix?: string }> = { plain: {}, space: { separator: ' ' }, colon: { separator: ':' }, '0x': { separator: ', ', prefix: '0x' }, x: { prefix: '\\x' }, percent: { prefix: '%' } };
        return code(bytesToHex(utf8(need(input.src)), { upper: !!opt.upper, ...f[opt.format] }));
      } },

    { id: 'hex-decoder', name: 'Hex decode',
      help: {
        summary: 'Turns hexadecimal bytes back into text or a file.',
        example: { input: '48 65 6c 6c 6f', output: 'Hello' },
        notes: [
          'Spaces, commas, colons, semicolons, hyphens, underscores and the prefixes 0x, \\x and % are ignored, so most layouts paste in as they are.',
          'There must be an even number of digits: two per byte.',
          'If the bytes are not readable text you get a file to download.',
        ],
      },
      keywords: ['hex to text', 'hexadecimal'],
      description: 'Reads hex bytes in any common layout: plain, spaced, colon-separated, 0x.. or \\x.. prefixes.',
      inputs: [{ id: 'src', kind: 'code', label: 'Hex', sample: '48 65 6c 6c 6f 2c 20 44 65 76 76 79 21' }],
      options: [resultAs],
      run: ({ input, opt }) => { if (!input.src?.trim()) throw new Idle(); return decodedOutput(hexToBytes(input.src), opt.as); } },

    { id: 'url-encoder', name: 'URL encode',
      help: {
        summary: 'Replaces characters that have a special meaning in a web address (spaces, &, ?, / and others) with % codes, so a value can be placed in a URL without breaking it. This is also called percent-encoding.',
        example: { input: 'Ada Lovelace & co', output: 'Ada%20Lovelace%20%26%20co', note: 'With "A value".' },
        notes: [
          'Choose "A value" for one query parameter or path segment. Choose "A whole URL" when the input is a complete address whose : / ? & = must keep working.',
          'Non-ASCII characters are encoded as their UTF-8 bytes: "ö" becomes %C3%B6.',
        ],
      },
      keywords: ['percent encoding', 'encodeURIComponent', 'urlencode'],
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'name=Ada Lovelace & co/ö?' }],
      options: [
        { id: 'mode', label: 'Encode', kind: 'select', default: 'component', choices: [
          { value: 'component', label: 'A value (everything reserved)' }, { value: 'uri', label: 'A whole URL (keeps : / ? & =)' },
          { value: 'form', label: 'Form data (spaces become +)' }, { value: 'all', label: 'Every character' }] },
        perLine,
      ],
      run: ({ input, opt }) => code(eachLine(need(input.src), !!opt.lines, (t) => urlEncode(t, opt.mode))) },

    { id: 'url-decoder', name: 'URL decode',
      help: {
        summary: 'Turns % codes in a URL back into the characters they stand for, so an encoded address or query string is readable.',
        example: { input: 'Ada%20Lovelace%20%26%20co', output: 'Ada Lovelace & co' },
        notes: [
          'A % code that is not valid UTF-8 is left as it is instead of causing an error.',
          '"Decode until nothing changes" stops after 8 extra passes.',
          'To split a URL into its parts, use URL Tools.',
        ],
      },
      keywords: ['percent decoding', 'decodeURIComponent', 'urldecode'],
      inputs: [{ id: 'src', kind: 'code', label: 'Encoded text', sample: 'name%3DAda%20Lovelace%20%26%20co%2F%C3%B6%3F' }],
      options: [
        { id: 'plus', label: 'Treat + as a space', kind: 'toggle', help: 'Turn on for form data and query strings.' },
        { id: 'repeat', label: 'Decode until nothing changes', kind: 'toggle', help: 'For text that was encoded more than once, such as %2520.' },
      ],
      run: ({ input, opt }) => {
        let s = urlDecode(need(input.src), !!opt.plus);
        if (opt.repeat) for (let i = 0; i < 8; i++) { const n = urlDecode(s); if (n === s) break; s = n; }
        return code(s);
      } },

    { id: 'html-entities', name: 'HTML entities encode',
      help: {
        summary: 'Replaces characters that HTML treats as markup (& < > " \') with entities such as &lt;, so text can be shown on a web page as written instead of being read as tags.',
        example: { input: '<a href="x">Tom & Jerry</a>', output: '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;' },
        notes: [
          'Names come from the HTML 4 list (&copy;, &eacute;, &euro; and about 250 more). A character with no name there is written as a number.',
          '"Every character" leaves spaces and line breaks alone.',
        ],
      },
      keywords: ['escape html', 'htmlspecialchars', '&amp;'],
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: '<a href="/café?x=1&y=2">Café — 5 € © 2025</a>' }],
      options: [
        { id: 'scope', label: 'Escape', kind: 'select', default: 'basic', choices: [
          { value: 'basic', label: 'Only & < > " \'' }, { value: 'nonascii', label: 'Those and all non-ASCII characters' }, { value: 'all', label: 'Every character' }] },
        { id: 'style', label: 'Entity style', kind: 'select', default: 'named', choices: [
          { value: 'named', label: 'Named where possible (&copy;)' }, { value: 'decimal', label: 'Decimal (&#169;)' }, { value: 'hex', label: 'Hex (&#xA9;)' }] },
      ],
      run: ({ input, opt }) => code(htmlEncode(need(input.src), { scope: opt.scope, style: opt.style }), 'html') },

    { id: 'html-decode', name: 'HTML entities decode',
      help: {
        summary: 'Turns HTML entities such as &amp;, &eacute; and &#169; back into the characters they stand for.',
        example: { input: '&lt;p&gt;Caf&eacute; &amp; &#169;&lt;/p&gt;', output: '<p>Café & ©</p>' },
        notes: [
          'Every named entity the browser knows is decoded, with or without the closing semicolon where HTML allows that.',
          'HTML tags are not removed. To strip tags, use HTML to text.',
        ],
      },
      keywords: ['unescape html', 'html_entity_decode'],
      description: 'Turns named and numeric character references back into characters. Tags are left alone.',
      inputs: [{ id: 'src', kind: 'code', label: 'HTML', sample: '&lt;p&gt;Caf&eacute; &mdash; 5 &euro; &amp;amp; &#169; &#x27;25&lt;/p&gt;' }],
      options: [{ id: 'repeat', label: 'Decode until nothing changes', kind: 'toggle', help: 'For text that was escaped more than once, such as &amp;amp;lt;.' }],
      run: ({ input, opt }) => {
        let s = htmlDecode(need(input.src));
        if (opt.repeat) for (let i = 0; i < 8; i++) { const n = htmlDecode(s); if (n === s) break; s = n; }
        return code(s, 'html');
      } },

    { id: 'rot13', name: 'ROT13 and Caesar',
      help: {
        summary: 'Simple letter-shifting ciphers. ROT13 moves each letter 13 places along the alphabet and is used to hide spoilers and puzzle answers. Caesar does the same with a shift you choose.',
        steps: [
          'Paste the text and choose a cipher.',
          'To decode ROT13, ROT5, ROT18 or ROT47, run the encoded text through the same cipher again.',
          'To decode a Caesar shift, use the opposite shift: -3 undoes 3.',
        ],
        example: { input: 'Hello, World!', output: 'Uryyb, Jbeyq!', note: 'ROT13.' },
        notes: [
          'These give no security at all. Do not use them to protect anything.',
          'Only the unaccented letters A to Z and the digits are moved. Accented letters and other scripts pass through unchanged.',
        ],
      },
      keywords: ['rot47', 'rot5', 'caesar cipher', 'shift'],
      description: 'ROT13, ROT5, ROT18 and ROT47 undo themselves: run the output through again to get the original back.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'Hello, World! 2025' }],
      options: [
        { id: 'variant', label: 'Cipher', kind: 'select', default: 'rot13', choices: [
          { value: 'rot13', label: 'ROT13 (letters)' }, { value: 'rot5', label: 'ROT5 (digits)' }, { value: 'rot18', label: 'ROT18 (letters and digits)' },
          { value: 'rot47', label: 'ROT47 (all printable ASCII)' }, { value: 'caesar', label: 'Caesar with a custom shift' }] },
        { id: 'shift', label: 'Shift', kind: 'range', default: 3, min: -25, max: 25, step: 1, showIf: (o) => o.variant === 'caesar' },
      ],
      run: ({ input, opt }) => code(rot(need(input.src), opt.variant, Number(opt.shift) || 0)) },

    { id: 'morse-code', name: 'Morse code',
      help: {
        summary: 'Converts text to Morse code (dots and dashes) and Morse code back to text.',
        example: { input: 'SOS', output: '... --- ...' },
        notes: [
          'With "Detect automatically", input made only of dots, dashes, spaces and slashes is decoded; anything else is encoded.',
          'When encoding, accents are removed and characters with no Morse code are left out without a warning.',
          'When decoding, separate letters with a space and words with " / ", "|" or three spaces. The result is in capitals. A code that is not recognised shows as �.',
        ],
      },
      keywords: ['morse translator', 'dots and dashes'],
      description: 'Letters are separated by a space and words by a slash.',
      inputs: [{ id: 'src', kind: 'code', label: 'Text or Morse', sample: 'SOS save our ship' }],
      options: [
        { id: 'direction', label: 'Direction', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect automatically' }, { value: 'encode', label: 'Text to Morse' }, { value: 'decode', label: 'Morse to text' }] },
        { id: 'symbols', label: 'Symbols', kind: 'select', default: 'ascii', showIf: (o) => o.direction !== 'decode', choices: [{ value: 'ascii', label: '. and -' }, { value: 'pretty', label: '· and −' }] },
      ],
      run: ({ input, opt }) => {
        const s = need(input.src);
        if (!s.trim()) throw new Idle();
        const decode = opt.direction === 'decode' || (opt.direction === 'auto' && looksLikeMorse(s));
        return code(decode ? morseDecode(s) : morseEncode(s, opt.symbols === 'pretty' ? { dot: '·', dash: '−' } : {}));
      } },

    { id: 'image-to-base64', name: 'Image to Base64',
      help: {
        summary: 'Turns an image file into a data URI: the whole image written as text that can be pasted straight into HTML or CSS, so the page needs no separate image file. Best for small icons and logos.',
        steps: [
          'Add an image.',
          'Copy from the tab you need: the full data URI, the Base64 only, a CSS background rule or an <img> tag.',
        ],
        notes: [
          'Images above 12 MB are refused.',
          'The data URI is about a third larger than the file, and the browser cannot cache it separately from the page. Link to large images instead.',
          'The image is not resized or recompressed.',
        ],
      },
      keywords: ['data uri', 'data url', 'inline image', 'embed'],
      description: 'Makes a data URI from an image, with ready-to-paste CSS and HTML.',
      inputs: [{ id: 'file', kind: 'file', label: 'Image', accept: 'image/*', hint: 'PNG, JPEG, SVG, WebP, GIF, AVIF or ICO' }],
      run: async ({ files }) => {
        const f = files.file?.[0];
        if (!f) throw new Idle('Choose an image to begin');
        if (f.size > 12 * 1024 * 1024) throw new Error(`This image is ${formatBytes(f.size)}. Data URIs above 12 MB are not practical; link to the file instead.`);
        const mime = f.type || IMAGE_TYPES[f.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';
        const b64 = bytesToBase64(new Uint8Array(await f.arrayBuffer()));
        const uri = `data:${mime};base64,${b64}`;
        let size = '', dims = '';
        try {
          const bmp = await createImageBitmap(f);
          size = `${bmp.width} × ${bmp.height} px`;
          dims = ` width="${bmp.width}" height="${bmp.height}"`;
          bmp.close?.();
        } catch { /* not decodable here, e.g. some SVGs */ }
        const base = rename(f.name, '', '').replace(/\.$/, '');
        return { kind: 'multi', parts: [
          { title: 'Data URI', output: { kind: 'code', value: uri, filename: `${base}.datauri.txt` } },
          { title: 'Base64 only', output: { kind: 'code', value: b64, filename: `${base}.base64.txt` } },
          { title: 'CSS', output: { kind: 'code', language: 'css', value: `.image {\n  background-image: url("${uri}");\n  background-repeat: no-repeat;\n  background-size: contain;\n}\n`, filename: `${base}.css` } },
          { title: 'HTML', output: { kind: 'code', language: 'html', value: `<img src="${uri}" alt=""${dims}>\n`, filename: `${base}.html` } },
          { title: 'Details', output: { kind: 'kv', rows: [
            { label: 'File', value: f.name }, { label: 'Type', value: mime }, ...(size ? [{ label: 'Dimensions', value: size }] : []),
            { label: 'Original size', value: formatBytes(f.size) }, { label: 'Data URI size', value: formatBytes(uri.length), hint: 'Base64 is about a third larger than the file.' },
          ] } },
        ] };
      } },
  ],
});
