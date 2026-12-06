import { defineTool, Idle, type KvRow } from '~/core/types';

const need = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };

/** Parse a URL, adding https:// when the scheme was left off (example.com/path). */
const hasScheme = (s: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(mailto|tel|sms|data|urn|file|about|blob|magnet|geo):/i.test(s);

export function toUrl(src: string): URL {
  const s = src.trim();
  if (hasScheme(s)) { try { return new URL(s); } catch { /* reported below */ } }
  // "localhost:3000/x" would otherwise be read as a URL whose scheme is "localhost".
  else if (/^[^\s/?#@]+\.[^\s/?#]+|^localhost\b|^[^\s/?#:]+:\d+(\/|$)/i.test(s) && !/\s/.test(s)) {
    try { return new URL(`https://${s}`); } catch { /* reported below */ }
  }
  throw new Error(`"${s.length > 80 ? `${s.slice(0, 80)}...` : s}" is not a URL. A URL looks like https://example.com/path?key=value`);
}

const DEFAULT_PORTS: Record<string, string> = { 'http:': '80', 'https:': '443', 'ftp:': '21', 'ws:': '80', 'wss:': '443', 'ssh:': '22' };
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const decodeQuery = (s: string) => safeDecode(s.replace(/\+/g, ' '));

/** Decode one punycode label body (RFC 3492), without the xn-- prefix. */
export function punycodeDecode(input: string): string {
  const out: number[] = [];
  const cut = input.lastIndexOf('-');
  for (let i = 0; i < Math.max(cut, 0); i++) out.push(input.charCodeAt(i));
  let n = 128, bias = 72, i = 0;
  for (let at = cut > 0 ? cut + 1 : 0; at < input.length;) {
    const old = i;
    for (let w = 1, k = 36; ; k += 36) {
      if (at >= input.length) throw new Error('bad punycode');
      const c = input.charCodeAt(at++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : 36;
      if (digit >= 36) throw new Error('bad punycode');
      i += digit * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (digit < t) break;
      w *= 36 - t;
    }
    const size = out.length + 1;
    let delta = old === 0 ? Math.floor((i - old) / 700) : (i - old) >> 1;
    delta += Math.floor(delta / size);
    let k = 0;
    for (; delta > 455; k += 36) delta = Math.floor(delta / 35);
    bias = k + Math.floor((36 * delta) / (delta + 38));
    n += Math.floor(i / size);
    i %= size;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}
/** xn--mnchen-3ya.de becomes münchen.de. Labels that do not decode are left as they are. */
export function hostToUnicode(host: string): string {
  return host.split('.').map((l) => { if (!/^xn--/i.test(l)) return l; try { return punycodeDecode(l.slice(4)); } catch { return l; } }).join('.');
}

// Common public suffixes with more than one part. The full Public Suffix List has thousands of entries and is not bundled,
// so an unusual suffix (for example a city or a hosting provider's domain) is treated as a one-part suffix.
const SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'mil', 'nic', 'res', 'gen', 'firm', 'ind', 'or', 'ne', 'go', 'nom', 'sch', 'ltd', 'plc', 'me', 'info', 'biz']);
const TWO_PART_TLDS = new Set(['uk', 'au', 'in', 'jp', 'nz', 'za', 'br', 'mx', 'ar', 'cn', 'hk', 'sg', 'my', 'id', 'th', 'kr', 'tw', 'tr', 'il', 'ph', 'vn', 'pk', 'bd', 'lk', 'np', 'ng', 'ke', 'gh', 'eg', 'sa', 'ae',
  'co', 've', 'pe', 'uy', 'ec', 'ua', 'pl', 'pt', 'gr', 'cy', 'mt', 'bh', 'kw', 'om', 'qa', 'tz', 'ug', 'zm', 'zw', 'fj', 'pg']);
/** Split a host into subdomain, registrable domain and public suffix. Null for IP addresses and single-label hosts. */
export function splitHost(host: string): { subdomain: string; domain: string; suffix: string } | null {
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return null;
  const labels = host.replace(/\.$/, '').split('.');
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1].toLowerCase(), second = labels[labels.length - 2].toLowerCase();
  const parts = labels.length >= 3 && TWO_PART_TLDS.has(tld) && SECOND_LEVEL.has(second) ? 2 : 1;
  return { subdomain: labels.slice(0, -(parts + 1)).join('.'), domain: labels.slice(-(parts + 1)).join('.'), suffix: labels.slice(-parts).join('.') };
}

export function parseUrl(src: string): KvRow[] {
  const u = toUrl(src);
  const hadScheme = hasScheme(src.trim());
  const rows: KvRow[] = [
    { label: 'Full URL', value: u.href, hint: hadScheme ? undefined : 'https:// was added' },
    { label: 'Scheme', value: u.protocol.replace(/:$/, '') },
  ];
  if (u.username) rows.push({ label: 'Username', value: safeDecode(u.username) });
  if (u.password) rows.push({ label: 'Password', value: safeDecode(u.password) });
  if (u.hostname) {
    rows.push({ label: 'Host', value: u.hostname });
    const unicodeHost = hostToUnicode(u.hostname);
    if (unicodeHost !== u.hostname) rows.push({ label: 'Host (Unicode)', value: unicodeHost, hint: 'Internationalised name; the xn-- form is what is sent on the wire' });
    const d = splitHost(u.hostname);
    if (d) {
      if (d.subdomain) rows.push({ label: 'Subdomain', value: d.subdomain });
      rows.push({ label: 'Registrable domain', value: d.domain, hint: `Public suffix: .${d.suffix}` });
    }
    rows.push({ label: 'Port', value: u.port || DEFAULT_PORTS[u.protocol] || '-', hint: u.port ? undefined : DEFAULT_PORTS[u.protocol] ? 'Default for the scheme' : undefined });
    if (u.origin && u.origin !== 'null') rows.push({ label: 'Origin', value: u.origin });
  }
  rows.push({ label: 'Path', value: u.pathname || '/' });
  const segs = u.pathname.split('/').filter(Boolean).map(safeDecode);
  if (segs.length) rows.push({ label: 'Path segments', value: segs.join('\n') });
  const file = segs[segs.length - 1];
  if (file && /\.[A-Za-z0-9]{1,8}$/.test(file) && !u.pathname.endsWith('/')) rows.push({ label: 'File name', value: file });
  if (u.search) rows.push({ label: 'Query string', value: u.search.slice(1) });
  for (const [k, v] of parseQuery(u.search)) rows.push({ label: `?${k}`, value: v === '' ? '(empty)' : v });
  if (u.hash) rows.push({ label: 'Fragment', value: safeDecode(u.hash.slice(1)) });
  return rows;
}

/** The query part of whatever was pasted: a full URL, "?a=1&b=2" or "a=1&b=2". */
export function queryOf(src: string): string {
  const s = src.trim();
  const q = s.indexOf('?');
  let query = q >= 0 ? s.slice(q + 1) : /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? '' : s;
  const h = query.indexOf('#');
  if (h >= 0) query = query.slice(0, h);
  return query;
}

export function parseQuery(src: string): [string, string][] {
  return queryOf(src).split(/[&\n]/).filter((p) => p.trim() !== '').map((p) => {
    const eq = p.indexOf('=');
    return [decodeQuery(eq < 0 ? p : p.slice(0, eq)).trim(), eq < 0 ? '' : decodeQuery(p.slice(eq + 1))] as [string, string];
  });
}

/** Repeated keys and key[] become arrays. */
export function queryToObject(pairs: [string, string][]): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [rawKey, v] of pairs) {
    const k = rawKey.replace(/\[\]$/, '');
    if (k in out) out[k] = ([] as string[]).concat(out[k], v);
    else out[k] = rawKey.endsWith('[]') ? [v] : v;
  }
  return out;
}

export interface BuildOptions { base?: string; spaces?: 'percent' | 'plus'; arrays?: 'repeat' | 'brackets' | 'comma' | 'index'; sort?: boolean; skipEmpty?: boolean }

/** Pairs from "key=value" lines, "key: value" lines, or a JSON object. */
export function readPairs(src: string): [string, unknown][] {
  const s = src.trim();
  if (s.startsWith('{')) {
    let obj: unknown;
    try { obj = JSON.parse(s); } catch { throw new Error('This starts like JSON but is not valid JSON. Use {"key": "value"} or one key=value per line.'); }
    return Object.entries(obj as Record<string, unknown>);
  }
  return s.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const m = /^([^=:]+?)\s*[=:]\s?(.*)$/.exec(l);
    return m ? [m[1].trim(), m[2]] as [string, unknown] : [l, ''] as [string, unknown];
  });
}

export function buildQuery(pairs: [string, unknown][], o: BuildOptions = {}): string {
  const enc = (v: string) => {
    const e = encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return o.spaces === 'plus' ? e.replace(/%20/g, '+') : e;
  };
  const str = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  // Group repeated keys so the array style applies to them as well.
  const grouped = new Map<string, unknown[]>();
  for (const [k, v] of pairs) {
    if (!k) continue;
    const list = grouped.get(k) ?? [];
    list.push(...(Array.isArray(v) ? v : [v]));
    grouped.set(k, list);
  }
  let keys = [...grouped.keys()];
  if (o.sort) keys = keys.sort((a, b) => a.localeCompare(b));
  const parts: string[] = [];
  for (const k of keys) {
    let values = grouped.get(k)!.map(str);
    if (o.skipEmpty) values = values.filter((v) => v !== '');
    if (!values.length) continue;
    if (values.length === 1) parts.push(`${enc(k)}=${enc(values[0])}`);
    else if (o.arrays === 'comma') parts.push(`${enc(k)}=${values.map(enc).join(',')}`);
    else values.forEach((v, i) => parts.push(`${enc(k)}${o.arrays === 'brackets' ? '[]' : o.arrays === 'index' ? `[${i}]` : ''}=${enc(v)}`));
  }
  const query = parts.join('&');
  const base = (o.base ?? '').trim();
  if (!base) return query;
  const hashAt = base.indexOf('#');
  const hash = hashAt >= 0 ? base.slice(hashAt) : '';
  const head = hashAt >= 0 ? base.slice(0, hashAt) : base;
  if (!query) return base;
  return `${head}${head.includes('?') ? (/[?&]$/.test(head) ? '' : '&') : '?'}${query}${hash}`;
}

// ---------- cleaning ----------

const TRACKING_EXACT = new Set(['fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', 'igsh',
  'twclid', 'ttclid', 'li_fat_id', 'yclid', 'ysclid', '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking', 'vero_id', 'vero_conv',
  'oly_anon_id', 'oly_enc_id', 's_cid', 's_kwcid', 'ef_id', '_ga', '_gl', 'mkt_tok', 'ref_src', 'ref_url', 'srsltid', '_openstat', 'wickedid',
  'rb_clickid', 'cmpid', 'epik', 'irclickid', 'sc_cid', 'scid', 'spm', 'trk', 'trkcampaign', 'mibextid', 'sfnsn', 'wt_mc', 'zanpid', 'awc', 'si']);
const TRACKING_PREFIX = ['utm_', 'pk_', 'mtm_', 'piwik_', 'hsa_', 'stm_', 'matomo_', 'itm_'];

export const isUtm = (key: string) => /^utm_/i.test(key);
export const isTracking = (key: string) => { const k = key.toLowerCase(); return TRACKING_EXACT.has(k) || TRACKING_PREFIX.some((p) => k.startsWith(p)); };

export interface CleanResult { url: string; removed: [string, string][] }

/** Remove query parameters for which `drop` is true. Everything else is left byte for byte as written. */
export function stripParams(src: string, drop: (key: string) => boolean, o: { fragment?: boolean } = {}): CleanResult {
  const removed: [string, string][] = [];
  const hashAt = src.indexOf('#');
  let hash = hashAt >= 0 ? src.slice(hashAt) : '';
  const beforeHash = hashAt >= 0 ? src.slice(0, hashAt) : src;
  const qAt = beforeHash.indexOf('?');
  let out = beforeHash;
  if (qAt >= 0) {
    const kept = beforeHash.slice(qAt + 1).split('&').filter((p) => {
      if (p === '') return false;
      const eq = p.indexOf('=');
      const key = decodeQuery(eq < 0 ? p : p.slice(0, eq));
      if (!drop(key)) return true;
      removed.push([key, eq < 0 ? '' : decodeQuery(p.slice(eq + 1))]);
      return false;
    });
    out = beforeHash.slice(0, qAt) + (kept.length ? `?${kept.join('&')}` : '');
  }
  // Trackers are sometimes placed in the fragment too: #utm_source=x
  if (hash && /^#[^=&]+=/.test(hash)) {
    const keptHash = hash.slice(1).split('&').filter((p) => {
      const key = decodeQuery(p.split('=')[0]);
      if (!drop(key)) return true;
      removed.push([`#${key}`, decodeQuery(p.slice(p.indexOf('=') + 1))]);
      return false;
    });
    hash = keptHash.length ? `#${keptHash.join('&')}` : '';
  }
  if (o.fragment && hash) { removed.push(['(fragment)', hash.slice(1)]); hash = ''; }
  return { url: out + hash, removed };
}

function cleanLines(src: string, drop: (key: string) => boolean, o: { fragment?: boolean } = {}) {
  const table: (string | number)[][] = [];
  const out = src.split(/\r?\n/).map((line, i) => {
    const t = line.trim();
    if (!t || !/[?#]/.test(t)) return line;
    const r = stripParams(t, drop, o);
    for (const [k, v] of r.removed) table.push([i + 1, k, v]);
    return r.url;
  }).join('\n');
  return { out, table };
}

const list = (s: unknown) => new Set(String(s ?? '').split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean));
const TRACKED = 'https://shop.example.com/products/desk-lamp?color=black&utm_source=newsletter&utm_medium=email&utm_campaign=spring_sale&fbclid=IwAR0abc123&gclid=Cj0KCQ#reviews';

export default defineTool({
  id: 'url-tools', name: 'URL Tools', category: 'developer', icon: 'Link',
  description: 'Take URLs apart, read and build query strings, remove tracking parameters and build UTM campaign links.',
  keywords: ['url', 'link', 'query string', 'utm', 'tracking'],
  modes: [
    { id: 'url-parser', name: 'Parse URL',
      help: {
        summary: 'Splits a web address into its parts: scheme, host, port, path, each query parameter and the fragment (the part after #). Use it to see what a long link really points to or to debug a redirect.',
        example: { input: 'https://api.example.com:8443/v2/users?size=large#top', output: 'Scheme: https\nHost: api.example.com\nSubdomain: api\nRegistrable domain: example.com\nPort: 8443\nPath: /v2/users\n?size: large\nFragment: top', note: 'Main rows only.' },
        notes: [
          'Only the first line is read. Paste one URL.',
          'If the scheme is missing (example.com/path), https:// is added and the result says so.',
          'Percent-encoded values are shown decoded. A username or password in the URL is shown in plain text.',
          'The registrable domain is worked out from a short built-in list of two-part suffixes such as co.uk and com.au. For less common suffixes (github.io, for example) the split may be wrong.',
          'Nothing is fetched. The URL is only read as text.',
        ],
      },
      keywords: ['split url', 'url parts', 'hostname', 'components'],
      inputs: [{ id: 'src', kind: 'code', label: 'URL', sample: 'https://ada:secret@api.example.com:8443/v2/users/42/avatar.png?size=large&tags=a&tags=b&q=caf%C3%A9+au+lait#section-2' }],
      run: ({ input }) => ({ kind: 'kv', rows: parseUrl(need(input.src).trim().split(/\r?\n/)[0]) }) },

    { id: 'query-string-parser', name: 'Parse query string',
      help: {
        summary: 'Lists the parameters in a query string (the part of a URL after the question mark) as a decoded table and as JSON.',
        example: { input: 'https://example.com/search?q=caf%C3%A9+au+lait&tags=a&tags=b', output: '{\n  "q": "café au lait",\n  "tags": [\n    "a",\n    "b"\n  ]\n}', note: 'The JSON tab.' },
        notes: [
          'A plus sign is read as a space, as in web forms.',
          'In the JSON, a key that appears more than once, or ends in [], becomes an array. The table keeps every pair in its original order.',
          'Nested keys such as user[name]=Ada are not expanded: the key stays "user[name]".',
          'All values are text. Numbers and true/false are not converted.',
        ],
      },
      keywords: ['query params', 'search params', 'decode query'],
      description: 'Paste a full URL or just the part after the question mark.',
      inputs: [{ id: 'src', kind: 'code', label: 'URL or query string', sample: 'https://example.com/search?q=caf%C3%A9+au+lait&page=2&tags=a&tags=b&filter[]=new&filter[]=sale&debug' }],
      run: ({ input }) => {
        const pairs = parseQuery(need(input.src));
        if (!pairs.length) throw new Error('There is no query string here. Paste a URL with a ? in it, or text such as a=1&b=2.');
        return { kind: 'multi', parts: [
          { title: 'Table', output: { kind: 'table', columns: ['Key', 'Value'], rows: pairs, filename: 'query.csv' } },
          { title: 'JSON', output: { kind: 'code', language: 'json', value: JSON.stringify(queryToObject(pairs), null, 2), filename: 'query.json' } },
        ] };
      } },

    { id: 'query-string-builder', name: 'Build query string',
      help: {
        summary: 'Builds a correctly encoded query string from a list of names and values, and attaches it to a base URL if you give one.',
        steps: [
          'Write one parameter per line as key=value (key: value also works), or paste a JSON object.',
          'Set the Base URL, or clear it to get only the query string.',
          'Repeat a key on several lines to send a list, and choose how lists are written under "Repeated keys".',
        ],
        example: { input: 'q=café au lait\npage=2', output: 'https://example.com/search?q=caf%C3%A9%20au%20lait&page=2' },
        notes: [
          'Lines starting with # are ignored.',
          'Write values as plain text. Anything already percent-encoded is encoded a second time (%20 becomes %2520).',
          'If the base URL already has a query string, the new parameters are added after it. A #fragment on the base URL stays at the end.',
          'In JSON input, arrays become repeated keys and nested objects are sent as JSON text.',
        ],
      },
      keywords: ['make query', 'encode params', 'search params'],
      description: 'Write one key=value per line, or paste a JSON object. Values are percent-encoded for you.',
      inputs: [{ id: 'src', kind: 'code', label: 'Parameters', sample: 'q=café au lait\npage=2\ntags=a\ntags=b\nredirect=https://example.com/done?ok=1' }],
      options: [
        { id: 'base', label: 'Base URL', kind: 'text', default: 'https://example.com/search', placeholder: 'optional' },
        { id: 'spaces', label: 'Spaces as', kind: 'select', default: 'percent', choices: [{ value: 'percent', label: '%20' }, { value: 'plus', label: '+ (form style)' }] },
        { id: 'arrays', label: 'Repeated keys', kind: 'select', default: 'repeat', choices: [{ value: 'repeat', label: 'tags=a&tags=b' }, { value: 'brackets', label: 'tags[]=a&tags[]=b' }, { value: 'index', label: 'tags[0]=a&tags[1]=b' }, { value: 'comma', label: 'tags=a,b' }] },
        { id: 'sort', label: 'Sort keys', kind: 'toggle', help: 'Puts the parameters in alphabetical order. Useful for cache keys and request signing.' },
        { id: 'skipEmpty', label: 'Leave out empty values', kind: 'toggle' },
      ],
      run: ({ input, opt }) => ({ kind: 'code', value: buildQuery(readPairs(need(input.src)), opt as BuildOptions) }) },

    { id: 'url-cleaner', name: 'Remove tracking',
      help: {
        summary: 'Removes the parameters that advertising and analytics systems add to links to follow clicks, such as utm_source, fbclid and gclid. Use it before sharing a link.',
        example: { input: 'https://shop.example.com/lamp?color=black&utm_source=newsletter&fbclid=abc#reviews', output: 'https://shop.example.com/lamp?color=black#reviews' },
        notes: [
          'One URL per line. Lines without a ? or # are passed through unchanged.',
          'Removal is by parameter name from a built-in list of about 70 names and prefixes. A tracker not on the list stays; add it under "Also remove".',
          'The Removed tab lists what was taken out of each line.',
          'Tracking built into the path, and short links that redirect (bit.ly, t.co), cannot be cleaned: nothing is fetched or followed.',
          'A few listed names can be needed by a site. If a cleaned link stops working, add the name to "Never remove".',
        ],
      },
      keywords: ['clean link', 'strip tracking', 'fbclid', 'gclid', 'privacy'],
      description: 'Removes utm_*, fbclid, gclid, msclkid and other known tracking parameters. One URL per line; other parameters are untouched.',
      inputs: [{ id: 'src', kind: 'code', label: 'URLs', sample: `${TRACKED}\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ&si=AbCdEf123&t=42` }],
      options: [
        { id: 'extra', label: 'Also remove', kind: 'text', placeholder: 'ref, source, session_id', help: 'Extra parameter names, separated by commas.' },
        { id: 'keep', label: 'Never remove', kind: 'text', placeholder: 'si, ref_src', help: 'Parameter names to keep even though they are on the tracking list.' },
        { id: 'fragment', label: 'Remove the #fragment', kind: 'toggle' },
        { id: 'all', label: 'Remove the whole query string', kind: 'toggle', help: 'Removes every parameter except those listed under "Never remove".' },
      ],
      run: ({ input, opt }) => {
        const extra = list(opt.extra), keep = list(opt.keep);
        const r = cleanLines(need(input.src), (k) => { const l = k.toLowerCase(); return !keep.has(l) && (!!opt.all || extra.has(l) || isTracking(k)); }, { fragment: !!opt.fragment });
        return { kind: 'multi', parts: [
          { title: 'Clean URLs', output: { kind: 'code', value: r.out } },
          { title: `Removed (${r.table.length})`, output: { kind: 'table', columns: ['Line', 'Parameter', 'Value'], rows: r.table, filename: 'removed-parameters.csv' } },
        ] };
      } },

    { id: 'utm-builder', name: 'UTM builder',
      help: {
        summary: 'Adds UTM parameters to a link. These are five standard labels (source, medium, campaign, term, content) that analytics tools such as Google Analytics read to report which campaign a visitor came from.',
        steps: [
          'Enter the page the link should open.',
          'Fill in Source, Medium and Campaign. The other fields are optional.',
          'Copy the Campaign URL and use it in the email, advert or post.',
        ],
        example: { input: 'Page URL https://example.com/pricing, source newsletter, medium email, campaign spring_launch', output: 'https://example.com/pricing?utm_source=newsletter&utm_medium=email&utm_campaign=spring_launch' },
        notes: [
          'Other parameters already on the page URL are kept, and a #fragment stays at the end.',
          'The Campaign ID is never lower-cased or changed.',
          'Anyone who sees the link can read these values. Do not put private information in them.',
        ],
      },
      keywords: ['campaign url', 'utm_source', 'google analytics', 'tracking link'],
      description: 'Adds campaign parameters to a link. Existing utm_ parameters on the URL are replaced.',
      options: [
        { id: 'url', label: 'Page URL', kind: 'text', default: 'https://example.com/pricing' },
        { id: 'source', label: 'Source (utm_source)', kind: 'text', default: 'newsletter', help: 'Where the traffic comes from: newsletter, google, linkedin.' },
        { id: 'medium', label: 'Medium (utm_medium)', kind: 'text', default: 'email', help: 'The channel: email, cpc, social, referral.' },
        { id: 'campaign', label: 'Campaign (utm_campaign)', kind: 'text', default: 'spring_launch', help: 'A name for this promotion, the same on every link that belongs to it.' },
        { id: 'term', label: 'Term (utm_term)', kind: 'text', placeholder: 'optional, paid keywords' },
        { id: 'content', label: 'Content (utm_content)', kind: 'text', placeholder: 'optional, to tell ads or links apart' },
        { id: 'id', label: 'Campaign ID (utm_id)', kind: 'text', placeholder: 'optional' },
        { id: 'tidy', label: 'Lowercase, spaces to underscores', kind: 'toggle', default: true, help: 'Analytics tools treat Email and email as different values.' },
      ],
      run: ({ opt }) => {
        const raw = String(opt.url ?? '').trim();
        if (!raw) throw new Idle('Enter the page URL');
        const u = toUrl(raw);
        const tidy = (v: unknown) => { const s = String(v ?? '').trim(); return opt.tidy ? s.toLowerCase().replace(/\s+/g, '_') : s; };
        const fields: [string, string][] = [['utm_source', tidy(opt.source)], ['utm_medium', tidy(opt.medium)], ['utm_campaign', tidy(opt.campaign)], ['utm_term', tidy(opt.term)], ['utm_content', tidy(opt.content)], ['utm_id', String(opt.id ?? '').trim()]];
        const used = fields.filter(([, v]) => v);
        if (!used.length) throw new Idle('Fill in at least the source');
        const base = stripParams(u.href, isUtm).url;
        const full = buildQuery(used, { base });
        const missing = ['utm_source', 'utm_medium', 'utm_campaign'].filter((k) => !used.some(([key]) => key === k));
        return { kind: 'kv', hero: true, rows: [
          { label: 'Campaign URL', value: full, hint: missing.length ? `Usually also set: ${missing.join(', ')}` : `${full.length} characters` },
          ...used.map(([k, v]) => ({ label: k, value: v })),
          { label: 'Query string only', value: buildQuery(used) },
        ] };
      } },

    { id: 'utm-cleaner', name: 'Remove UTM parameters',
      help: {
        summary: 'Removes only the utm_ parameters from links and leaves everything else, including other trackers, in place.',
        example: { input: 'https://example.com/?id=7&utm_source=x&gclid=abc', output: 'https://example.com/?id=7&gclid=abc' },
        notes: [
          'One URL per line. To also remove fbclid, gclid and similar, use Remove tracking.',
        ],
      },
      keywords: ['strip utm', 'clean campaign link'],
      description: 'Removes only the utm_ campaign parameters. One URL per line.',
      inputs: [{ id: 'src', kind: 'code', label: 'URLs', sample: TRACKED }],
      run: ({ input }) => {
        const r = cleanLines(need(input.src), isUtm);
        return { kind: 'multi', parts: [
          { title: 'Clean URLs', output: { kind: 'code', value: r.out } },
          { title: `Removed (${r.table.length})`, output: { kind: 'table', columns: ['Line', 'Parameter', 'Value'], rows: r.table, filename: 'removed-utm.csv' } },
        ] };
      } },
  ],
});
