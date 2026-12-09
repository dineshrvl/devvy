/** Contact list helpers: email checks, name splitting, phone numbers to E.164, de-duplication and SHA-256 hashing. */

// ---- Email --------------------------------------------------------------------------------------------------
const ROLE = new Set(['admin', 'administrator', 'info', 'information', 'sales', 'support', 'contact', 'contactus', 'hello', 'hi', 'office', 'billing', 'help', 'helpdesk', 'hr', 'jobs', 'careers', 'recruiting', 'marketing', 'noreply', 'no-reply', 'donotreply', 'do-not-reply', 'webmaster', 'postmaster', 'hostmaster', 'abuse', 'team', 'enquiries', 'enquiry', 'inquiries', 'inquiry', 'accounts', 'accounting', 'finance', 'invoices', 'press', 'media', 'pr', 'security', 'privacy', 'legal', 'compliance', 'service', 'customerservice', 'customercare', 'care', 'mail', 'feedback', 'orders', 'shop', 'store', 'reception', 'all', 'everyone', 'staff', 'it', 'tech', 'dev', 'ops', 'root', 'newsletter', 'news', 'partners', 'purchasing', 'procurement']);
/** Free and consumer mailbox providers: an address here says nothing about the employer. */
export const FREE = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'yahoo.co.in', 'yahoo.fr', 'yahoo.de', 'ymail.com', 'rocketmail.com', 'hotmail.com', 'hotmail.co.uk', 'hotmail.fr', 'hotmail.de', 'hotmail.it', 'outlook.com', 'outlook.in', 'live.com', 'live.co.uk', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'protonmail.com', 'proton.me', 'pm.me', 'gmx.com', 'gmx.de', 'gmx.net', 'web.de', 't-online.de', 'mail.com', 'zoho.com', 'zohomail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'qq.com', '163.com', '126.com', 'sina.com', 'naver.com', 'daum.net', 'rediffmail.com', 'comcast.net', 'att.net', 'verizon.net', 'sbcglobal.net', 'btinternet.com', 'sky.com', 'virginmedia.com', 'orange.fr', 'free.fr', 'laposte.net', 'libero.it', 'bigpond.com', 'optusnet.com.au', 'shaw.ca', 'rogers.com', 'tutanota.com', 'fastmail.com', 'hey.com', 'seznam.cz', 'wp.pl', 'o2.pl', 'interia.pl', 'uol.com.br', 'bol.com.br', 'terra.com.br']);
/** A short list of well-known disposable address services. Not complete: new ones appear daily. */
export const DISPOSABLE = new Set(['mailinator.com', '10minutemail.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', 'tempmail.com', 'temp-mail.org', 'tempmail.net', 'yopmail.com', 'trashmail.com', 'getnada.com', 'nada.email', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mintemail.com', 'emailondeck.com', 'moakt.com', 'tempail.com', 'mohmal.com', 'mailnesia.com', 'spamgourmet.com', 'mytemp.email', 'burnermail.io', 'tempr.email', 'discard.email', 'mailcatch.com', 'inboxkitten.com']);
/** Popular providers that typos are compared against. */
const POPULAR = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'googlemail.com', 'protonmail.com', 'hotmail.co.uk', 'yahoo.co.uk', 'yahoo.co.in', 'rediffmail.com', 'comcast.net', 'btinternet.com', 'sbcglobal.net', 'verizon.net'];
const KNOWN_TYPOS: Record<string, string> = { 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmil.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.om': 'gmail.com', 'yahoo.co': 'yahoo.com', 'yaho.com': 'yahoo.com', 'hotmail.co': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'outlook.co': 'outlook.com', 'icloud.co': 'icloud.com', 'aol.co': 'aol.com', 'aol.cm': 'aol.com' };
const TLD_TYPOS: Record<string, string> = { con: 'com', cmo: 'com', ocm: 'com', comm: 'com', coom: 'com', cpm: 'com', vom: 'com', xom: 'com', nte: 'net', ner: 'net', ogr: 'org', orh: 'org' };

/** Optimal string alignment distance (Levenshtein with adjacent swaps), stopping early above `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
/** The domain the user probably meant, when this one looks like a typo of a popular provider or a .com. */
export function suggestDomain(domain: string): string | undefined {
  const d = domain.toLowerCase();
  if (FREE.has(d) || DISPOSABLE.has(d)) return undefined;
  if (KNOWN_TYPOS[d]) return KNOWN_TYPOS[d];
  const dot = d.lastIndexOf('.');
  const tld = d.slice(dot + 1);
  if (TLD_TYPOS[tld]) return d.slice(0, dot + 1) + TLD_TYPOS[tld];
  if (d.length >= 8) for (const p of POPULAR) if (editDistance(d, p, 1) === 1) return p;
  return undefined;
}

export interface EmailCheck { email: string; valid: boolean; issue?: string; role: boolean; free: boolean; disposable: boolean; suggestion?: string; domain: string }
/** Practical syntax check (not every RFC 5322 form): one @, a local part of letters, digits and . _ % + - ' and a domain with a dot. */
const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([A-Za-z0-9¡-￿]([A-Za-z0-9¡-￿-]{0,61}[A-Za-z0-9¡-￿])?\.)+[A-Za-z¡-￿]{2,63}$/;
export function checkEmail(raw: string): EmailCheck {
  const email = raw.trim().replace(/^mailto:/i, '').replace(/^<|>$/g, '').toLowerCase();
  const at = email.lastIndexOf('@');
  const local = at > 0 ? email.slice(0, at) : email, domain = at > 0 ? email.slice(at + 1) : '';
  let issue: string | undefined;
  if (!email) issue = 'Empty';
  else if (at < 0) issue = 'No @';
  else if (/\s/.test(email)) issue = 'Contains a space';
  else if (email.indexOf('@') !== at) issue = 'More than one @';
  else if (local.length > 64) issue = 'Part before the @ is longer than 64 characters';
  else if (!EMAIL.test(email)) issue = /\.\./.test(email) ? 'Two dots in a row' : !domain.includes('.') ? 'Domain has no dot' : 'Not a valid address';
  const suggestion = !issue || issue === 'Not a valid address' ? suggestDomain(domain) : undefined;
  return { email, valid: !issue, issue, domain, role: ROLE.has(local.replace(/[._-]?\d+$/, '')), free: FREE.has(domain), disposable: DISPOSABLE.has(domain), suggestion: suggestion ? `${local}@${suggestion}` : undefined };
}
export function emailStatus(c: EmailCheck): string {
  if (!c.email) return '';
  if (!c.valid) return `Invalid: ${c.issue}`;
  const flags = [c.suggestion && `Possible typo (did you mean ${c.suggestion}?)`, c.disposable && 'Disposable', c.role && 'Role address'].filter(Boolean);
  return flags.length ? flags.join('; ') : 'OK';
}
/** The employer's domain from a work address; empty for free, disposable or invalid addresses. */
export const companyDomain = (c: EmailCheck) => (c.valid && !c.free && !c.disposable ? c.domain : '');

// ---- Names --------------------------------------------------------------------------------------------------
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'professor', 'sir', 'dame', 'lord', 'lady', 'rev', 'fr', 'shri', 'sri', 'smt', 'kum', 'herr', 'frau', 'mme', 'mlle', 'm', 'sr', 'sra', 'srta', 'don', 'dona', 'capt', 'col', 'gen', 'hon']);
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v', 'phd', 'md', 'esq', 'mba', 'cpa', 'dds', 'obe', 'mbe', 'cbe', 'pe', 'rn', 'jd', 'ca', 'cfa']);
const PARTICLES = new Set(['van', 'von', 'de', 'da', 'das', 'do', 'dos', 'del', 'della', 'der', 'den', 'di', 'du', 'la', 'le', 'bin', 'binti', 'bint', 'al', 'el', 'ten', 'ter', 'st', 'mac']);
const bare = (w: string) => w.toLowerCase().replace(/[.,]/g, '');

/** Title Case for names typed in all capitals or all lower case: "o'neil-mcdonald" -> "O'Neil-McDonald". Mixed case is kept. */
export function nameCase(s: string): string {
  if (s !== s.toUpperCase() && s !== s.toLowerCase()) return s;
  return s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, p, c) => p + c.toUpperCase())
    .replace(/\bMc(\p{L})/gu, (_, c) => `Mc${c.toUpperCase()}`);
}
export interface NameParts { title: string; first: string; middle: string; last: string; suffix: string }
/** Split a full name. Handles "Last, First", titles (Dr, Mrs), suffixes (Jr, PhD) and surname particles (van, de, bin). */
export function splitName(raw: string, fixCase = true): NameParts {
  let s = raw.trim().replace(/\s+/g, ' ');
  const out: NameParts = { title: '', first: '', middle: '', last: '', suffix: '' };
  if (!s) return out;
  // "Smith, John" (but not "John Smith, Jr")
  const comma = s.split(',').map((x) => x.trim()).filter(Boolean);
  if (comma.length >= 2 && !comma.slice(1).every((p) => p.split(' ').every((w) => SUFFIXES.has(bare(w))))) {
    const rest = comma.slice(2).join(' ');
    s = `${comma[1]} ${comma[0]}${rest ? ` ${rest}` : ''}`;
  } else s = comma.join(' ');
  let words = s.split(' ');
  const titles: string[] = [], suffixes: string[] = [];
  while (words.length > 1 && TITLES.has(bare(words[0]))) titles.push(words.shift()!);
  while (words.length > 1 && SUFFIXES.has(bare(words[words.length - 1]))) suffixes.unshift(words.pop()!);
  // Particles typed in one case become lower case inside a name ("VAN DER BERG" -> "van der Berg").
  if (fixCase) words = words.map((w, k) => (k > 0 && PARTICLES.has(w.toLowerCase()) && (w === w.toUpperCase() || w === w.toLowerCase()) ? w.toLowerCase() : nameCase(w)));
  out.title = titles.join(' '); out.suffix = suffixes.join(' ');
  if (words.length === 1) { out.first = words[0]; return out; }
  let i = words.length - 1;
  while (i > 1 && PARTICLES.has(words[i - 1].toLowerCase())) i--;
  out.first = words[0];
  out.middle = words.slice(1, i).join(' ');
  out.last = words.slice(i).join(' ');
  return out;
}

// ---- Phone --------------------------------------------------------------------------------------------------
type Lib = typeof import('libphonenumber-js/min');
let lib: Promise<Lib> | undefined;
/** libphonenumber-js with its smallest metadata (about 80 KB), loaded on first use. */
export const phoneLib = () => (lib ??= import('libphonenumber-js/min'));

export interface PhoneCheck { input: string; e164: string; country: string; status: string; valid: boolean }
export function toE164(L: Lib, raw: string, country: string): PhoneCheck {
  const input = raw.trim();
  if (!input) return { input, e164: '', country: '', status: '', valid: false };
  const cleaned = input.replace(/^00(?=[1-9])/, '+').replace(/^\+\s*\+/, '+');
  const cc = L.isSupportedCountry(country) ? country : undefined;
  let p: ReturnType<Lib['parsePhoneNumberFromString']>;
  try { p = L.parsePhoneNumberFromString(cleaned, cc as any); } catch { p = undefined; }
  if (!p) return { input, e164: '', country: '', status: /\d/.test(input) ? (cleaned.startsWith('+') || cc ? 'Not a phone number' : 'No country code: choose a default country') : 'Not a phone number', valid: false };
  const valid = p.isValid();
  return { input, e164: p.number, country: p.country ?? '', valid, status: valid ? (p.ext ? `OK (extension ${p.ext} dropped)` : 'OK') : p.isPossible() ? 'Possible but not a valid number for this country' : 'Wrong length for this country' };
}

// ---- Hashing ------------------------------------------------------------------------------------------------
export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
/**
 * The normalised text that is hashed. Emails: trimmed and lower case (what Google Customer Match and Meta ask for).
 * Phones: E.164 with "+" (Google) or digits only with the country code (Meta). Other text: trimmed.
 */
export function hashInput(v: string, kind: 'email' | 'phone-plus' | 'phone-digits' | 'trim' | 'raw', phone?: (s: string) => string): string {
  if (kind === 'raw') return v;
  const t = v.trim();
  if (!t) return '';
  if (kind === 'email') return t.toLowerCase();
  if (kind === 'phone-plus' || kind === 'phone-digits') {
    const e = phone?.(t) || (t.startsWith('+') ? `+${t.replace(/\D/g, '')}` : '');
    if (!e) return '';
    return kind === 'phone-plus' ? e : e.replace(/\D/g, '');
  }
  return t;
}

// ---- Columns and duplicates ---------------------------------------------------------------------------------
export function findColumns(columns: string[], rows: string[][]) {
  const lower = columns.map((c) => c.toLowerCase().trim());
  const first = (re: RegExp) => lower.findIndex((c) => re.test(c));
  let email = first(/e-?mail/);
  if (email < 0) email = columns.findIndex((_, i) => { const v = rows.slice(0, 50).map((r) => r[i]?.trim()).filter(Boolean); return v.length > 0 && v.filter((x) => x.includes('@')).length / v.length > 0.5; });
  const phones = lower.map((c, i) => (/phone|mobile|cell|tel\b|telephone|whatsapp|contact (no|number)/.test(c) ? i : -1)).filter((i) => i >= 0);
  return {
    email, phones,
    name: first(/^(full[ _-]?name|name|contact( name)?|contact[ _-]?name|customer( name)?|person)$/),
    first: first(/^first[ _-]?name$|^given[ _-]?name$|^forename$/),
    last: first(/^(last|sur|family)[ _-]?name$|^surname$/),
    company: first(/^(company|organi[sz]ation|account|employer)([ _-]?name)?$/),
  };
}

/** Groups rows that share any key (union-find). Returns, for each row, the index of the first row in its group. */
export function duplicateGroups(keys: string[][]): number[] {
  const parent = keys.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map<string, number>();
  keys.forEach((ks, i) => {
    for (const k of ks) {
      if (!k) continue;
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else { const a = find(i), b = find(j); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }
    }
  });
  return keys.map((_, i) => find(i));
}
