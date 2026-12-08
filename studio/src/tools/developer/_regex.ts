/** Regex logic for the Regex screen. `regexJob` is self-contained on purpose: it is also run inside a worker. */

export interface RegexMatch { index: number; end: number; text: string; groups: (string | null)[]; named: Record<string, string | null> }
export interface RegexJobInput { pattern: string; flags: string; text: string; replacement?: string; limit?: number; /** Texts for the should-match tests. */ cases?: string[]; /** A test passes only when the whole text matches. */ fullCases?: boolean }
export interface RegexJobResult {
  error?: string;
  matches: RegexMatch[];
  truncated: boolean;
  groupCount: number;
  groupNames: string[];
  replaced: string;
  parts: string[];
  /** For each test text, whether the pattern matched it. */
  caseHits?: boolean[];
}

/** Run every operation the screen shows. Must not use anything defined outside its own body. */
export function regexJob(input: RegexJobInput): RegexJobResult {
  const out: RegexJobResult = { matches: [], truncated: false, groupCount: 0, groupNames: [], replaced: input.text, parts: [] };
  if (!input.pattern) return out;
  const limit = input.limit ?? 5000;
  let re: RegExp;
  try { re = new RegExp(input.pattern, input.flags); }
  catch (e) { out.error = String((e as Error).message).replace(/^Invalid regular expression: /, ''); return out; }
  if (input.cases) {
    const flags = input.flags.replace(input.fullCases ? /[gym]/g : /[gy]/g, '');
    const probe = new RegExp(input.fullCases ? `^(?:${input.pattern})$` : input.pattern, flags);
    out.caseHits = input.cases.map((c) => probe.test(c));
  }
  const text = input.text;
  const every = re.global || re.sticky;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = re.exec(text)) !== null) {
    const named: Record<string, string | null> = {};
    if (m.groups) for (const k of Object.keys(m.groups)) named[k] = m.groups[k] ?? null;
    out.matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], groups: m.slice(1).map((g) => (g === undefined ? null : g)), named });
    if (m[0] === '') {
      // Step over an empty match, by a whole code point when the pattern is in unicode mode.
      const cp = text.codePointAt(re.lastIndex);
      re.lastIndex += re.unicode && cp !== undefined && cp > 0xffff ? 2 : 1;
    }
    if (!every) break;
    if (re.lastIndex > text.length) break;
    if (++guard >= limit) { out.truncated = true; break; }
  }
  // Group count and names come from matching the pattern against the empty string with an always-true alternative.
  try {
    const probe = new RegExp(`${input.pattern}|`, input.flags.replace(/[gy]/g, '')).exec('');
    if (probe) { out.groupCount = probe.length - 1; out.groupNames = probe.groups ? Object.keys(probe.groups) : []; }
  } catch { /* the pattern compiled above, so this only fails for exotic syntax */ }
  try { out.replaced = text.replace(new RegExp(input.pattern, input.flags), input.replacement ?? ''); }
  catch (e) { out.error = String((e as Error).message); }
  const parts = text.split(new RegExp(input.pattern, input.flags.replace(/[gy]/g, '')), 10000);
  out.parts = parts.map((p) => (p === undefined ? '' : p));
  return out;
}

/** Escape text so it matches literally inside a regular expression. */
export const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/-/g, '\\x2d');

/** The name of each capturing group in order, '' for unnamed ones. */
export function groupLabels(pattern: string): string[] {
  const out: string[] = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    if (c !== '(') continue;
    if (pattern[i + 1] !== '?') { out.push(''); continue; }
    const named = /^\(\?<([A-Za-z_$][\w$]*)>/.exec(pattern.slice(i, i + 80));
    if (named) out.push(named[1]);
  }
  return out;
}

/** Split text into plain and matched runs for highlighting. Overlaps cannot happen; empty matches are skipped. */
export function segments(text: string, matches: { index: number; end: number }[]): { text: string; match: number }[] {
  const out: { text: string; match: number }[] = [];
  let at = 0;
  matches.forEach((m, i) => {
    if (m.end <= m.index || m.index < at) return;
    if (m.index > at) out.push({ text: text.slice(at, m.index), match: -1 });
    out.push({ text: text.slice(m.index, m.end), match: i });
    at = m.end;
  });
  if (at < text.length) out.push({ text: text.slice(at), match: -1 });
  return out;
}

/**
 * The list for the Extract tab: whole matches, or one capture group of each match. There is one line per match,
 * so the list stays in step with the matches: a group that took no part in a match gives an empty line.
 */
export function extract(matches: RegexMatch[], group: string, unique = false): string[] {
  let list = matches.map((m) => (group === '0' ? m.text : /^\d+$/.test(group) ? m.groups[Number(group) - 1] : m.named[group]) ?? '');
  if (unique) list = [...new Set(list)];
  return list;
}

export const FLAGS: { flag: string; name: string; help: string }[] = [
  { flag: 'g', name: 'global', help: 'Find every match, not just the first' },
  { flag: 'i', name: 'ignore case', help: 'A matches a' },
  { flag: 'm', name: 'multiline', help: '^ and $ match at every line' },
  { flag: 's', name: 'dot all', help: '. also matches line breaks' },
  { flag: 'u', name: 'unicode', help: 'Enables \\p{...} and full code points' },
  { flag: 'v', name: 'unicode sets', help: 'Like u, plus set subtraction and intersection inside [ ]. Cannot be combined with u' },
  { flag: 'y', name: 'sticky', help: 'Each match must start where the last one ended' },
  { flag: 'd', name: 'indices', help: 'Also records where each group starts and ends' },
];

export interface LibraryEntry { name: string; group: string; pattern: string; flags: string; note: string; sample: string }

export const LIBRARY: LibraryEntry[] = [
  { group: 'Web', name: 'Email address', flags: 'g', pattern: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
    note: 'Practical check for addresses in running text. It does not cover every form the standard allows.',
    sample: 'Write to ada@example.com or support+billing@mail.example.co.uk, not to ada@localhost.' },
  { group: 'Web', name: 'URL (http or https)', flags: 'g', pattern: 'https?:\\/\\/[^\\s<>"\')\\]]+',
    note: 'Stops at whitespace, quotes and closing brackets.',
    sample: 'Docs are at https://example.com/docs?page=2#intro and (http://localhost:5173/app).' },
  { group: 'Web', name: 'Domain name', flags: 'gi', pattern: '\\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,}\\b',
    note: 'Host names with at least one dot.', sample: 'example.com, api.staging.example.co.uk and my-site.dev are domains; localhost is not.' },
  { group: 'Web', name: 'IPv4 address', flags: 'g', pattern: '\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b',
    note: 'Each part is limited to 0-255.', sample: 'Gateway 192.168.1.1, DNS 8.8.8.8, bad 256.1.1.1, loopback 127.0.0.1' },
  { group: 'Web', name: 'IPv6 address (full form)', flags: 'gi', pattern: '\\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\\b',
    note: 'Eight groups written out. Shortened forms with :: are not matched.', sample: '2001:0db8:85a3:0000:0000:8a2e:0370:7334 and fe80:0:0:0:202:b3ff:fe1e:8329' },
  { group: 'Web', name: 'MAC address', flags: 'gi', pattern: '\\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\\b',
    note: 'Colon or hyphen separated.', sample: 'eth0 00:1A:2B:3C:4D:5E, wlan0 a4-83-e7-12-9f-0c' },
  { group: 'Web', name: 'HTML tag', flags: 'g', pattern: '<\\/?([A-Za-z][A-Za-z0-9-]*)\\b[^>]*>',
    note: 'Group 1 is the tag name. Fine for quick searches; use a parser for real HTML.', sample: '<p class="lead">Hello <b>world</b><br/></p>' },
  { group: 'Web', name: 'URL slug', flags: 'gm', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$',
    note: 'Lowercase words joined by single hyphens, one per line.', sample: 'my-first-post\nNot A Slug\ndouble--hyphen\nrelease-2025-06' },
  { group: 'Web', name: 'Hashtag', flags: 'gu', pattern: '#[\\p{L}\\p{N}_]+', note: 'Letters in any script.', sample: 'Loving #TypeScript and #café life #2025 #día_1' },
  { group: 'Web', name: '@mention', flags: 'g', pattern: '(?<![\\w@])@([A-Za-z0-9_]{1,30})\\b', note: 'Group 1 is the name. Skips email addresses.', sample: 'Thanks @ada_l and @grace! Mail ada@example.com' },
  { group: 'Identifiers', name: 'UUID', flags: 'gi', pattern: '\\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\b',
    note: 'Versions 1 to 8.', sample: 'id=3f2504e0-4f89-41d3-9a0c-0305e82c3301 trace=6ba7b810-9dad-11d1-80b4-00c04fd430c8' },
  { group: 'Identifiers', name: 'Hex colour', flags: 'g', pattern: '#(?:[0-9a-fA-F]{3,4}){1,2}\\b', note: '3, 4, 6 or 8 digits.', sample: 'color: #0a7; background: #10B981; border: #00000080; not #12345' },
  { group: 'Identifiers', name: 'Semantic version', flags: 'g', pattern: '\\bv?(\\d+)\\.(\\d+)\\.(\\d+)(?:-([0-9A-Za-z.-]+))?(?:\\+([0-9A-Za-z.-]+))?\\b',
    note: 'Groups: major, minor, patch, pre-release, build.', sample: 'Upgrade from v1.4.2 to 2.0.0-rc.1+build.5, then 2.0.1' },
  { group: 'Identifiers', name: 'JSON Web Token', flags: 'g', pattern: '\\beyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*',
    note: 'Three Base64URL parts, the first starting with eyJ.', sample: 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl' },
  { group: 'Identifiers', name: 'Card-like number', flags: 'g', pattern: '\\b(?:\\d[ -]?){13,19}\\b',
    note: '13 to 19 digits with optional spaces or hyphens. Useful for redacting; it does not check the checksum.', sample: 'Paid with 4111 1111 1111 1111, ref 5500-0000-0000-0004, order 12345' },
  { group: 'Dates and numbers', name: 'ISO date', flags: 'g', pattern: '\\b(\\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])\\b',
    note: 'YYYY-MM-DD with groups for year, month and day.', sample: 'Released 2025-06-30, patched 2025-07-04, not 2025-13-01.' },
  { group: 'Dates and numbers', name: 'ISO 8601 date and time', flags: 'g', pattern: '\\b\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?',
    note: 'With optional seconds, fraction and offset.', sample: 'start=2025-06-30T14:05:09Z end=2025-06-30T16:05:09.250+02:00 local=2025-06-30T14:05' },
  { group: 'Dates and numbers', name: 'Date with slashes or dots', flags: 'g', pattern: '\\b(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{2}|\\d{4})\\b',
    note: 'Day and month in either order.', sample: 'Due 30/06/2025, invoiced 6.7.25, shipped 12-31-2024' },
  { group: 'Dates and numbers', name: 'Time (24 hour)', flags: 'g', pattern: '\\b([01]\\d|2[0-3]):([0-5]\\d)(?::([0-5]\\d))?\\b',
    note: 'HH:MM with optional seconds.', sample: 'Opens 09:00, closes 17:30:00, never 25:00' },
  { group: 'Dates and numbers', name: 'Number', flags: 'g', pattern: '-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?',
    note: 'Integers, decimals and exponents.', sample: 'Values: 42, -3.14, 6.02e23, 1e-9 and 007' },
  { group: 'Dates and numbers', name: 'Money amount', flags: 'g', pattern: '[$€£¥]\\s?\\d{1,3}(?:[,.\\s]\\d{3})*(?:[.,]\\d{2})?',
    note: 'A currency sign followed by a grouped number.', sample: 'Total $1,299.00, deposit € 250, fee £4.50, was ¥12,000' },
  { group: 'Dates and numbers', name: 'Phone number', flags: 'g', pattern: '(?<!\\w)\\+?\\d[\\d\\s().-]{7,}\\d',
    note: 'Loose international form: at least nine digits with common separators.', sample: 'Call +1 (415) 555-0132 or 020 7946 0958, ext 22' },
  { group: 'Dates and numbers', name: 'US ZIP code', flags: 'g', pattern: '\\b\\d{5}(?:-\\d{4})?\\b', note: 'Five digits, optional +4.', sample: 'Beverly Hills 90210, Schenectady 12345-6789' },
  { group: 'Dates and numbers', name: 'UK postcode', flags: 'gi', pattern: '\\b[A-Z]{1,2}\\d[A-Z\\d]?\\s?\\d[A-Z]{2}\\b', note: 'Standard formats.', sample: 'SW1A 1AA, M1 1AE, EC1A1BB and B33 8TH' },
  { group: 'Text', name: 'Repeated word', flags: 'gi', pattern: '\\b(\\w+)\\s+\\1\\b', note: 'The same word twice in a row.', sample: 'It was the the best of times, it was was the worst.' },
  { group: 'Text', name: 'Trailing whitespace', flags: 'gm', pattern: '[ \\t]+$', note: 'Spaces or tabs at the end of a line.', sample: 'clean line\ntrailing spaces   \ntrailing tab\t\nclean again' },
  { group: 'Text', name: 'Blank line', flags: 'gm', pattern: '^[ \\t]*$\\n?', note: 'Empty lines or lines with only spaces.', sample: 'first\n\nsecond\n   \nthird' },
  { group: 'Text', name: 'Quoted string', flags: 'g', pattern: '"(?:[^"\\\\]|\\\\.)*"', note: 'Double-quoted, with backslash escapes.', sample: 'say("hello"), name = "Ada \\"Countess\\" Lovelace", empty = ""' },
  { group: 'Text', name: 'key=value line', flags: 'gm', pattern: '^\\s*([\\w.-]+)\\s*=\\s*(.*?)\\s*$', note: 'Group 1 is the key, group 2 the value.', sample: 'HOST=localhost\nPORT = 5432\n# comment\nDB_NAME=devvy' },
  { group: 'Text', name: 'File extension', flags: 'gm', pattern: '\\.([A-Za-z0-9]+)$', note: 'Group 1 is the extension, one path per line.', sample: 'report.final.pdf\narchive.tar.gz\nREADME\nphoto.JPG' },
  { group: 'Text', name: 'Strong password check', flags: 'gm', pattern: '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^\\w\\s]).{8,}$',
    note: 'At least 8 characters with a lowercase letter, an uppercase letter, a digit and a symbol.', sample: 'password\nPassw0rd\nP@ssw0rd!\nCorrect-Horse-9' },
];
