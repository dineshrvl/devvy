/**
 * Email authentication records: build and syntax-check SPF, DKIM and DMARC TXT records, and read DMARC aggregate
 * reports (RFC 7489 XML, also zipped or gzipped). Everything is offline: no DNS lookups, so nested SPF includes
 * cannot be followed and their lookups are not counted.
 */

export type Severity = 'error' | 'warning' | 'info';
export interface Issue { severity: Severity; message: string }
export interface RecordCheck { kind: 'spf' | 'dmarc' | 'dkim' | 'unknown'; record: string; issues: Issue[]; terms: { term: string; meaning: string }[]; lookups?: number }

/** A TXT value as copied from a DNS tool: "part one" "part two" are joined, outer quotes removed. */
export function unquoteTxt(s: string): string {
  const t = s.trim();
  const parts = [...t.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
  return parts.length && t.startsWith('"') ? parts.join('') : t;
}

export function detectRecord(s: string): RecordCheck['kind'] {
  const t = unquoteTxt(s).toLowerCase();
  if (t.startsWith('v=spf1')) return 'spf';
  if (t.startsWith('v=dmarc1')) return 'dmarc';
  if (t.startsWith('v=dkim1') || /(^|;)\s*p=[a-z0-9+/=]*\s*(;|$)/i.test(t) && /(^|;)\s*k=/.test(t)) return 'dkim';
  if (/(^|;)\s*p=[a-z0-9+/]{40,}/i.test(t)) return 'dkim';
  return 'unknown';
}

// ---------- SPF ----------

const IP4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const isIp6 = (s: string) => /^[0-9a-f:.]+$/i.test(s) && s.includes(':') && (s.match(/::/g) ?? []).length <= 1;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9_%{}-]([a-z0-9_%{}.-]*[a-z0-9_%{}])?\.)*[a-z0-9_%{}-]+\.?$/i;
const QUAL: Record<string, string> = { '+': 'pass', '-': 'fail', '~': 'softfail', '?': 'neutral' };

export function checkSpf(record: string): RecordCheck {
  const rec = unquoteTxt(record);
  const issues: Issue[] = [];
  const terms: RecordCheck['terms'] = [];
  const words = rec.split(/\s+/).filter(Boolean);
  if (words[0]?.toLowerCase() !== 'v=spf1') issues.push({ severity: 'error', message: 'An SPF record must start with v=spf1.' });
  let lookups = 0, sawAll = false;
  const mods = new Set<string>();
  for (const w of words.slice(1)) {
    if (sawAll) { issues.push({ severity: 'warning', message: `"${w}" comes after "all" and is ignored.` }); continue; }
    const mod = /^([a-z][a-z0-9_.-]*)=(.*)$/i.exec(w);
    if (mod) {
      const name = mod[1].toLowerCase();
      if (mods.has(name)) issues.push({ severity: 'error', message: `The ${name}= modifier appears twice.` });
      mods.add(name);
      if (name === 'redirect') { lookups++; if (!DOMAIN.test(mod[2])) issues.push({ severity: 'error', message: `redirect=${mod[2]} is not a domain name.` }); terms.push({ term: w, meaning: `Use the SPF record of ${mod[2]} instead (1 DNS lookup)` }); }
      else if (name === 'exp') terms.push({ term: w, meaning: 'Explanation text for rejected mail' });
      else { issues.push({ severity: 'warning', message: `Unknown modifier ${name}=.` }); terms.push({ term: w, meaning: 'Unknown modifier' }); }
      continue;
    }
    const m = /^([+\-~?]?)([a-z0-9]+)(?:([:/])(.*))?$/i.exec(w);
    if (!m) { issues.push({ severity: 'error', message: `"${w}" is not a valid SPF term.` }); continue; }
    const q = QUAL[m[1] || '+'];
    const mech = m[2].toLowerCase();
    const arg = m[3] === '/' ? `/${m[4]}` : m[4] ?? '';
    const say = (meaning: string) => terms.push({ term: w, meaning: `${meaning}: ${q}` });
    switch (mech) {
      case 'all':
        sawAll = true;
        say('Every other sender');
        if (q === 'pass') issues.push({ severity: 'error', message: '+all lets anyone in the world send as this domain. Use ~all or -all.' });
        if (q === 'neutral') issues.push({ severity: 'warning', message: '?all gives no protection; receivers treat other senders as neutral.' });
        break;
      case 'include':
        lookups++;
        if (!arg || !DOMAIN.test(arg)) issues.push({ severity: 'error', message: `include needs a domain: include:${arg || '…'}.` });
        say(`Senders allowed by ${arg} (1 DNS lookup, plus any inside it)`);
        break;
      case 'a': case 'mx': {
        lookups++;
        const [dom, cidr] = arg.startsWith('/') ? ['', arg.slice(1)] : arg.split('/');
        if (dom && !DOMAIN.test(dom)) issues.push({ severity: 'error', message: `${mech}:${dom} is not a domain name.` });
        if (cidr && !/^\d{1,3}(\/\/\d{1,3})?$/.test(cidr)) issues.push({ severity: 'error', message: `${w} has an invalid prefix length.` });
        say(`${mech === 'a' ? 'The A/AAAA addresses' : 'The mail servers (MX)'} of ${dom || 'this domain'} (1 DNS lookup)`);
        if (mech === 'mx') issues.push({ severity: 'info', message: 'mx costs one lookup, plus one for each MX host (at most 10 MX hosts).' });
        break;
      }
      case 'ptr':
        lookups++;
        issues.push({ severity: 'warning', message: 'ptr is slow and deprecated (RFC 7208); list the addresses instead.' });
        say('Hosts whose reverse DNS matches');
        break;
      case 'exists':
        lookups++;
        if (!arg) issues.push({ severity: 'error', message: 'exists needs a domain.' });
        say(`If ${arg} has an A record (1 DNS lookup)`);
        break;
      case 'ip4': {
        const [ip, cidr] = arg.split('/');
        if (!IP4.test(ip ?? '')) issues.push({ severity: 'error', message: `${w}: "${ip}" is not an IPv4 address.` });
        if (cidr !== undefined && !(/^\d+$/.test(cidr) && Number(cidr) <= 32)) issues.push({ severity: 'error', message: `${w}: the prefix length must be 0 to 32.` });
        if (cidr !== undefined && Number(cidr) < 8) issues.push({ severity: 'warning', message: `${w} allows a very large range of addresses.` });
        say(`IPv4 ${arg}`);
        break;
      }
      case 'ip6': {
        const i = arg.lastIndexOf('/');
        const ip = i > 0 && /^\d+$/.test(arg.slice(i + 1)) ? arg.slice(0, i) : arg;
        const cidr = ip === arg ? undefined : arg.slice(i + 1);
        if (!isIp6(ip)) issues.push({ severity: 'error', message: `${w}: "${ip}" is not an IPv6 address.` });
        if (cidr !== undefined && Number(cidr) > 128) issues.push({ severity: 'error', message: `${w}: the prefix length must be 0 to 128.` });
        say(`IPv6 ${arg}`);
        break;
      }
      default:
        issues.push({ severity: 'error', message: `"${mech}" is not an SPF mechanism.` });
    }
  }
  if (lookups > 10) issues.push({ severity: 'error', message: `This record needs ${lookups} DNS lookups; SPF allows at most 10, so receivers return permerror. Replace includes with ip4/ip6 ranges.` });
  else if (lookups) issues.push({ severity: 'info', message: `${lookups} of the 10 allowed DNS lookups are used here. Includes can use more; those are not followed offline.` });
  if (!sawAll && !mods.has('redirect')) issues.push({ severity: 'warning', message: 'The record has no "all" at the end, so other senders get a neutral result. End it with ~all or -all.' });
  if (sawAll && mods.has('redirect')) issues.push({ severity: 'warning', message: 'redirect= is ignored because the record has an "all".' });
  if (rec.length > 255) issues.push({ severity: 'info', message: `The record is ${rec.length} characters. A single TXT string holds 255, so publish it as several quoted strings.` });
  if (rec.length > 450) issues.push({ severity: 'warning', message: 'Records over about 450 characters may not fit in one DNS reply over UDP.' });
  return { kind: 'spf', record: rec, issues, terms, lookups };
}

export interface SpfOptions { includes?: string; ip4?: string; ip6?: string; a?: boolean; mx?: boolean; all?: '-all' | '~all' | '?all' }
const list = (s?: string) => (s ?? '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
export function buildSpf(o: SpfOptions): string {
  const t = ['v=spf1'];
  if (o.a) t.push('a');
  if (o.mx) t.push('mx');
  for (const ip of list(o.ip4)) t.push(`ip4:${ip}`);
  for (const ip of list(o.ip6)) t.push(`ip6:${ip}`);
  for (const d of list(o.includes)) t.push(`include:${d.replace(/^include:/, '')}`);
  t.push(o.all ?? '~all');
  return t.join(' ');
}

/** Well-known senders and the include they publish. */
export const SPF_PROVIDERS: { label: string; include: string }[] = [
  { label: 'Google Workspace', include: '_spf.google.com' },
  { label: 'Microsoft 365', include: 'spf.protection.outlook.com' },
  { label: 'Amazon SES', include: 'amazonses.com' },
  { label: 'Mailchimp (Mandrill)', include: 'servers.mcsv.net' },
  { label: 'SendGrid', include: 'sendgrid.net' },
  { label: 'Mailgun', include: 'mailgun.org' },
  { label: 'Zoho Mail', include: 'zoho.com' },
];

// ---------- tag=value records (DMARC, DKIM) ----------

export function parseTags(rec: string): { tags: [string, string][]; issues: Issue[] } {
  const tags: [string, string][] = [];
  const issues: Issue[] = [];
  for (const part of rec.split(';')) {
    const p = part.trim();
    if (!p) continue;
    const i = p.indexOf('=');
    if (i < 1) { issues.push({ severity: 'error', message: `"${p}" is not a tag=value pair.` }); continue; }
    const k = p.slice(0, i).trim().toLowerCase();
    if (tags.some(([x]) => x === k)) issues.push({ severity: 'error', message: `The ${k} tag appears twice.` });
    tags.push([k, p.slice(i + 1).trim()]);
  }
  return { tags, issues };
}

const DMARC_MEANING: Record<string, string> = {
  v: 'Version', p: 'Policy for this domain', sp: 'Policy for subdomains', pct: 'Share of failing mail the policy applies to',
  rua: 'Where aggregate reports go', ruf: 'Where failure reports go', adkim: 'DKIM alignment (r relaxed, s strict)', aspf: 'SPF alignment (r relaxed, s strict)',
  fo: 'When to send failure reports', rf: 'Failure report format', ri: 'Seconds between aggregate reports', np: 'Policy for subdomains that do not exist', t: 'Testing mode', psd: 'Public suffix domain',
};

export function checkDmarc(record: string): RecordCheck {
  const rec = unquoteTxt(record);
  const { tags, issues } = parseTags(rec);
  const get = (k: string) => tags.find(([x]) => x === k)?.[1];
  if (tags[0]?.[0] !== 'v' || tags[0][1] !== 'DMARC1') issues.unshift({ severity: 'error', message: 'A DMARC record must start with v=DMARC1 (exactly, in capitals).' });
  if (tags[1]?.[0] !== 'p') issues.push({ severity: tags.some(([k]) => k === 'p') ? 'warning' : 'error', message: tags.some(([k]) => k === 'p') ? 'p= should come straight after v=DMARC1.' : 'The p= policy tag is required.' });
  const pol = (k: string) => { const v = get(k); if (v !== undefined && !['none', 'quarantine', 'reject'].includes(v.toLowerCase())) issues.push({ severity: 'error', message: `${k}=${v}: use none, quarantine or reject.` }); };
  pol('p'); pol('sp'); pol('np');
  for (const k of ['adkim', 'aspf']) { const v = get(k); if (v !== undefined && !/^[rs]$/i.test(v)) issues.push({ severity: 'error', message: `${k}=${v}: use r (relaxed) or s (strict).` }); }
  const pct = get('pct');
  if (pct !== undefined && !(/^\d+$/.test(pct) && Number(pct) <= 100)) issues.push({ severity: 'error', message: `pct=${pct}: use a whole number from 0 to 100.` });
  else if (pct !== undefined && Number(pct) < 100) issues.push({ severity: 'info', message: `The policy applies to ${pct}% of failing mail; the rest is treated one step more leniently.` });
  for (const k of ['rua', 'ruf']) {
    const v = get(k);
    if (v === undefined) continue;
    for (const u of v.split(',').map((x) => x.trim())) {
      if (!/^mailto:[^@\s]+@[^@\s!]+(![0-9]+[kmgt]?)?$/i.test(u)) issues.push({ severity: 'error', message: `${k}: "${u}" should be mailto:address@domain.` });
    }
    issues.push({ severity: 'info', message: `If ${k} sends reports to another domain, that domain must publish a <your-domain>._report._dmarc TXT record to accept them.` });
  }
  const fo = get('fo');
  if (fo !== undefined && !/^[01ds](:[01ds])*$/i.test(fo)) issues.push({ severity: 'error', message: `fo=${fo}: use 0, 1, d or s, separated by colons.` });
  const ri = get('ri');
  if (ri !== undefined && !/^\d+$/.test(ri)) issues.push({ severity: 'error', message: `ri=${ri}: use a number of seconds.` });
  for (const [k] of tags) if (!DMARC_MEANING[k]) issues.push({ severity: 'warning', message: `Unknown tag ${k}=. Receivers ignore it.` });
  const p = get('p')?.toLowerCase();
  if (p === 'none') issues.push({ severity: 'info', message: 'p=none only monitors: failing mail is still delivered. Move to quarantine and then reject once the reports look clean.' });
  if (!get('rua')) issues.push({ severity: 'warning', message: 'No rua= address, so you will get no aggregate reports.' });
  const terms = tags.map(([k, v]) => ({ term: `${k}=${v}`, meaning: DMARC_MEANING[k] ?? 'Unknown tag' }));
  return { kind: 'dmarc', record: rec, issues, terms };
}

export interface DmarcOptions { policy: 'none' | 'quarantine' | 'reject'; sp?: string; pct?: number; rua?: string; ruf?: string; adkim?: 'r' | 's'; aspf?: 'r' | 's'; fo?: string }
const mailtos = (s?: string) => list(s).map((a) => (a.startsWith('mailto:') ? a : `mailto:${a}`)).join(',');
export function buildDmarc(o: DmarcOptions): string {
  const t = ['v=DMARC1', `p=${o.policy}`];
  if (o.sp && o.sp !== o.policy && o.sp !== 'same') t.push(`sp=${o.sp}`);
  if (o.pct !== undefined && o.pct < 100) t.push(`pct=${Math.max(0, Math.round(o.pct))}`);
  if (list(o.rua).length) t.push(`rua=${mailtos(o.rua)}`);
  if (list(o.ruf).length) t.push(`ruf=${mailtos(o.ruf)}`);
  if (o.adkim === 's') t.push('adkim=s');
  if (o.aspf === 's') t.push('aspf=s');
  if (o.fo && o.fo !== '0') t.push(`fo=${o.fo}`);
  return t.join('; ');
}

// ---------- DKIM ----------

const DKIM_MEANING: Record<string, string> = { v: 'Version', k: 'Key type', p: 'Public key (Base64)', h: 'Hash algorithms allowed', s: 'Service type', t: 'Flags (y testing, s strict)', n: 'Notes', g: 'Granularity (obsolete)' };

/** Approximate RSA key size from the length of a Base64 SubjectPublicKeyInfo, or the Ed25519 size. */
export function dkimKeyBits(p: string, k = 'rsa'): number | null {
  try {
    const n = atob(p.replace(/\s+/g, '')).length;
    if (k === 'ed25519') return n === 32 || n === 44 ? 256 : null;
    const bits = (n - 38) * 8;
    return [512, 768, 1024, 1536, 2048, 3072, 4096, 8192].reduce((best, b) => (Math.abs(b - bits) < Math.abs(best - bits) ? b : best), 1024);
  } catch { return null; }
}

export function checkDkim(record: string): RecordCheck {
  const rec = unquoteTxt(record);
  const { tags, issues } = parseTags(rec);
  const get = (k: string) => tags.find(([x]) => x === k)?.[1];
  const v = get('v');
  if (v !== undefined && (v !== 'DKIM1' || tags[0][0] !== 'v')) issues.push({ severity: 'error', message: 'v=DKIM1 must be exactly that and come first, or be left out.' });
  const k = (get('k') ?? 'rsa').toLowerCase();
  if (!['rsa', 'ed25519'].includes(k)) issues.push({ severity: 'error', message: `k=${k}: use rsa or ed25519.` });
  const p = get('p');
  if (p === undefined) issues.push({ severity: 'error', message: 'The p= public key tag is required.' });
  else if (p === '') issues.push({ severity: 'warning', message: 'p= is empty: this selector has been revoked and every signature with it fails.' });
  else if (!/^[A-Za-z0-9+/\s]+=*$/.test(p)) issues.push({ severity: 'error', message: 'p= is not valid Base64.' });
  else {
    const bits = dkimKeyBits(p, k);
    if (bits && k === 'rsa' && bits < 1024) issues.push({ severity: 'error', message: `The key is about ${bits} bits. Receivers reject RSA keys under 1024 bits; use 2048.` });
    else if (bits && k === 'rsa' && bits < 2048) issues.push({ severity: 'warning', message: `The key is about ${bits} bits. 2048 bits is recommended.` });
    else if (bits) issues.push({ severity: 'info', message: `The key is ${k === 'rsa' ? 'about ' : ''}${bits} bits (${k.toUpperCase()}).` });
  }
  const t = get('t');
  if (t && t.split(':').includes('y')) issues.push({ severity: 'info', message: 't=y marks the domain as testing: receivers may treat failures as passes.' });
  const h = get('h');
  if (h && h.split(':').every((x) => x.trim().toLowerCase() === 'sha1')) issues.push({ severity: 'warning', message: 'h=sha1 only: SHA-1 signatures are no longer trusted. Allow sha256.' });
  for (const [key] of tags) if (!DKIM_MEANING[key]) issues.push({ severity: 'warning', message: `Unknown tag ${key}=.` });
  if (rec.length > 255) issues.push({ severity: 'info', message: `The record is ${rec.length} characters: publish it as several quoted strings of up to 255 characters each.` });
  return { kind: 'dkim', record: rec, issues, terms: tags.map(([key, val]) => ({ term: key === 'p' && val.length > 40 ? `p=${val.slice(0, 24)}…${val.slice(-8)}` : `${key}=${val}`, meaning: DKIM_MEANING[key] ?? 'Unknown tag' })) };
}

export function checkRecord(record: string): RecordCheck {
  const kind = detectRecord(record);
  if (kind === 'spf') return checkSpf(record);
  if (kind === 'dmarc') return checkDmarc(record);
  if (kind === 'dkim') return checkDkim(record);
  return { kind: 'unknown', record: unquoteTxt(record), issues: [{ severity: 'error', message: 'This is not an SPF (v=spf1), DMARC (v=DMARC1) or DKIM (v=DKIM1 or p=…) record.' }], terms: [] };
}

const pem = (label: string, der: ArrayBuffer) => {
  let b = ''; const u = new Uint8Array(der); for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode(...u.subarray(i, i + 0x8000));
  const s = btoa(b);
  return `-----BEGIN ${label}-----\n${s.match(/.{1,64}/g)!.join('\n')}\n-----END ${label}-----\n`;
};

/** The p= value from a PEM public key (SubjectPublicKeyInfo). */
export function publicKeyFromPem(s: string): string {
  const m = /-----BEGIN (?:RSA )?PUBLIC KEY-----([\s\S]*?)-----END (?:RSA )?PUBLIC KEY-----/.exec(s);
  const body = (m ? m[1] : s).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(body)) throw new Error('Paste a PEM public key (-----BEGIN PUBLIC KEY-----) or its Base64 body.');
  return body;
}

/** A new RSA key pair for DKIM, made with WebCrypto on the device. */
export async function generateDkimKey(bits = 2048): Promise<{ publicKey: string; privatePem: string }> {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const spki = await crypto.subtle.exportKey('spki', kp.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  return { publicKey: pem('PUBLIC KEY', spki).replace(/-----[^-]+-----|\s/g, ''), privatePem: pem('PRIVATE KEY', pkcs8) };
}

export const buildDkim = (publicKey: string, o: { testing?: boolean } = {}) => `v=DKIM1; k=rsa; ${o.testing ? 't=y; ' : ''}p=${publicKey}`;
/** A long TXT value split into quoted strings of at most 255 characters, as DNS zone files and most DNS panels need. */
export const splitTxt = (s: string) => (s.length <= 255 ? `"${s}"` : (s.match(/.{1,255}/g) ?? []).map((x) => `"${x}"`).join(' '));

// ---------- DMARC aggregate reports ----------

export interface DmarcRow {
  sourceIp: string; count: number; disposition: string; dkim: string; spf: string; headerFrom: string; envelopeFrom: string;
  dkimAuth: string; spfAuth: string;
}
export interface DmarcReport { org: string; email: string; reportId: string; begin: Date | null; end: Date | null; domain: string; policy: string; rows: DmarcRow[] }

export function parseDmarcReport(xml: string): DmarcReport {
  const doc = new DOMParser().parseFromString(xml.replace(/^﻿/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This is not valid XML.');
  const root = doc.documentElement;
  if (root.localName !== 'feedback') throw new Error('This is not a DMARC aggregate report: the XML has no <feedback> root element.');
  const kid = (el: Element | null | undefined, name: string) => (el ? Array.from(el.children).find((c) => c.localName === name) ?? null : null);
  const kids = (el: Element | null | undefined, name: string) => (el ? Array.from(el.children).filter((c) => c.localName === name) : []);
  const txt = (el: Element | null | undefined, ...path: string[]) => { let e = el ?? null; for (const p of path) e = kid(e, p); return e?.textContent?.trim() ?? ''; };
  const meta = kid(root, 'report_metadata');
  const pol = kid(root, 'policy_published');
  const epoch = (s: string) => (/^\d+$/.test(s) ? new Date(Number(s) * 1000) : null);
  const rows = kids(root, 'record').map((r) => {
    const row = kid(r, 'row'), ev = kid(row, 'policy_evaluated'), auth = kid(r, 'auth_results');
    const fmtAuth = (name: string) => kids(auth, name).map((a) => `${txt(a, 'domain')}${txt(a, 'selector') ? ` (${txt(a, 'selector')})` : ''}: ${txt(a, 'result')}`).join(', ');
    return {
      sourceIp: txt(row, 'source_ip'), count: Number(txt(row, 'count')) || 0, disposition: txt(ev, 'disposition'), dkim: txt(ev, 'dkim'), spf: txt(ev, 'spf'),
      headerFrom: txt(r, 'identifiers', 'header_from'), envelopeFrom: txt(r, 'identifiers', 'envelope_from'), dkimAuth: fmtAuth('dkim'), spfAuth: fmtAuth('spf'),
    };
  });
  const policy = ['p', 'sp', 'pct', 'adkim', 'aspf'].map((k) => [k, txt(pol, k)]).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
  return { org: txt(meta, 'org_name'), email: txt(meta, 'email'), reportId: txt(meta, 'report_id'), begin: epoch(txt(meta, 'date_range', 'begin')), end: epoch(txt(meta, 'date_range', 'end')), domain: txt(pol, 'domain'), policy, rows };
}

/** DMARC passes when either aligned DKIM or aligned SPF passed. */
export const rowPasses = (r: DmarcRow) => r.dkim === 'pass' || r.spf === 'pass';

/** The XML documents in a report file: plain XML, gzip, or a ZIP with one or more XML files. */
export async function reportXmls(f: Blob & { name?: string }): Promise<{ name: string; xml: string }[]> {
  const b = new Uint8Array(await f.arrayBuffer());
  const name = f.name ?? 'report';
  const { gunzipSync, unzipSync, strFromU8 } = await import('fflate');
  if (b[0] === 0x1f && b[1] === 0x8b) return [{ name, xml: strFromU8(gunzipSync(b)) }];
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const files = unzipSync(b);
    const out = Object.entries(files).filter(([n]) => /\.xml$/i.test(n)).map(([n, d]) => ({ name: n, xml: strFromU8(d) }));
    if (!out.length) throw new Error(`${name} is a ZIP file with no .xml report inside.`);
    return out;
  }
  return [{ name, xml: new TextDecoder().decode(b) }];
}
