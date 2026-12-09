/**
 * Finding and hiding private details in text: contact details, card and account numbers, national
 * ID numbers, secrets and tokens. Used by Redact private details and Find secrets and tokens
 * (clean.ts) and by the ID and Card Checker. Everything runs on the device.
 *
 * Every detector runs over the original text and reports spans; overlapping spans are settled by
 * priority (a token inside a link is a token; digits inside an email are not a phone number), and
 * the text is rebuilt once. Large files are read in slices and cut at line ends, so a 50 MB log
 * never sits in one string and the page gets a turn between slices.
 */
import { checkCard, checkIban, compactId, idTypesFor, maskKeep, type IdType } from '~/tools/_shared/ids';

export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Luhn check for card numbers: at least 12 digits. */
export function luhn(digits: string): boolean {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return digits.length >= 12 && sum % 10 === 0;
}

export const PATTERNS = {
  email: /[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}/g,
  url: /\b(?:(?:https?|ftp):\/\/|www\.)[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}]/gi,
  card: /\b\d(?:[ -]?\d){11,18}\b/g,
  phone: /(?<![\w.])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,5}(?:[\s.-]\d{2,5}){1,4}(?!\w)|(?<![\w.])\+?\d{8,15}(?!\w)/g,
  ip: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
  iban: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g,
};
const digitCount = (s: string) => s.replace(/\D/g, '').length;
export const isPhone = (m: string) => { const n = digitCount(m); return n >= 7 && n <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(m.trim()); };

/** A kind of secret: its placeholder tag, a plain name, and the pattern. The order is the priority. */
export interface SecretRule { tag: string; name: string; re: RegExp }
export const SECRET_RULES: SecretRule[] = [
  { tag: 'PRIVATE_KEY', name: 'Private key block', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g },
  { tag: 'JWT', name: 'JSON Web Token', re: /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{8,}/g },
  { tag: 'SLACK_WEBHOOK', name: 'Slack webhook URL', re: /https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9_/-]{20,}/g },
  { tag: 'AWS_KEY', name: 'AWS access key ID', re: /\b(?:AKIA|ASIA|ABIA|ACCA|A3T[A-Z0-9])[A-Z0-9]{16}\b/g },
  { tag: 'AWS_SECRET', name: 'AWS secret access key', re: /(?<=\baws_?secret_?(?:access_?)?key["']?\s*[:=]\s*["']?)[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+])/gi },
  { tag: 'GOOGLE_KEY', name: 'Google Cloud API key', re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g },
  { tag: 'GOOGLE_SECRET', name: 'Google OAuth client secret', re: /\bGOCSPX-[A-Za-z0-9_-]{28}(?![A-Za-z0-9_-])/g },
  { tag: 'AZURE_KEY', name: 'Azure storage account key', re: /(?<=\bAccountKey=)[A-Za-z0-9+/]{86}==/g },
  { tag: 'AZURE_SAS', name: 'Azure shared access signature', re: /(?<=[?&;]sig=)[A-Za-z0-9%+/=]{30,}/g },
  { tag: 'AZURE_SECRET', name: 'Microsoft Entra client secret', re: /(?<![A-Za-z0-9_~.-])[A-Za-z0-9_~.-]{3}\dQ~[A-Za-z0-9_~.-]{31,34}(?![A-Za-z0-9_~.-])/g },
  { tag: 'GITHUB_TOKEN', name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,251}|github_pat_[A-Za-z0-9_]{82})\b/g },
  { tag: 'GITLAB_TOKEN', name: 'GitLab token', re: /\b(?:glpat|gldt|glptt|glrt|gloas|glcbt|glsoat|glffct|glimt|glagent)-[A-Za-z0-9_.-]{20,}|\bGR1348941[A-Za-z0-9_-]{20,}/g },
  { tag: 'SLACK_TOKEN', name: 'Slack token', re: /\b(?:xox[abposre]|xapp)-[A-Za-z0-9-]{10,}/g },
  { tag: 'STRIPE_KEY', name: 'Stripe key', re: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,247}\b|\bwhsec_[A-Za-z0-9]{24,}\b/g },
  { tag: 'BEARER', name: 'Bearer token', re: /(?<=\bBearer\s+)[A-Za-z0-9._~+/-]{16,}=*/g },
  { tag: 'URL_PASSWORD', name: 'Password in a link', re: /(?<=\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+(?=@)/gi },
  { tag: 'PASSWORD', name: 'Password or key in a setting', re: /(?<=\b(?:password|passwd|pwd|secret|client_secret|api_?key|apikey|access_?token|auth_?token|refresh_?token)["']?\s*[:=]\s*["']?)[^\s"',;&<>]{4,}/gi },
];

/** Bits per character: how mixed a string is. Random keys score high, words and repeated characters low. */
export function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}
const ENTROPY_CANDIDATE = /(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/_-]{20,}={0,2}(?![A-Za-z0-9+/=_-])/g;
/** A long run of letters, digits and symbols mixed like a generated key. Hex strings (hashes, commit ids) and UUIDs are skipped. */
export function looksRandom(s: string): boolean {
  const core = s.replace(/=+$/, '');
  if (core.length < 20 || /^[0-9a-fA-F-]+$/.test(core) || /^[/_-]|[/_-]$/.test(core)) return false;
  if (!/\d/.test(core) || !/[a-z]/.test(core) || !/[A-Z]/.test(core)) return false;
  if ((core.match(/\//g) ?? []).length > 3) return false; // a path
  return entropy(core) >= Math.min(4.2, Math.log2(core.length) - 0.6);
}

export type Style = 'label' | 'block' | 'text' | 'keep' | 'pseudonym';
export interface RedactOptions {
  emails?: boolean; phones?: boolean; cards?: boolean; ips?: boolean; urls?: boolean; ibans?: boolean;
  /** National ID numbers: 'off', 'all' (the distinctive ones) or a country code. */
  ids?: string;
  secrets?: boolean;
  /** Long random-looking strings that no other rule names. */
  entropy?: boolean;
  /** Any other run of 8 or more digits (account and policy numbers), unchecked. */
  numbers?: boolean;
  custom?: string;
  style?: Style;
  replacement?: string;
  /** For 'keep': letters and digits left visible at each end. */
  keepFirst?: number; keepLast?: number; maskChar?: string;
}

/** What one detector found: a category for the counts, a tag for the placeholder and a plain name. */
interface Span { start: number; end: number; prio: number; kind: string; tag: string; name: string }
export interface Finding { line: number; kind: string; tag: string; name: string; value: string; replacement: string }

const NAMES: Record<string, string> = { email: 'Email address', phone: 'Phone number', card: 'Card number', ip: 'IP address', url: 'Link', iban: 'IBAN', custom: 'Custom match', number: 'Long number', entropy: 'Random-looking string' };

function customRegexes(custom = ''): RegExp[] {
  return custom.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const asRegex = line.match(/^\/(.+)\/([a-z]*)$/);
    try { return asRegex ? new RegExp(asRegex[1], [...new Set(`${asRegex[2]}g`)].join('')) : new RegExp(escapeRegExp(line), 'gi'); }
    catch (e) { throw new Error(`Custom pattern ${line} is not valid: ${(e as Error).message}`); }
  });
}

/** Every detector's matches in a text, before overlaps are settled. */
function detect(s: string, o: RedactOptions, ids: IdType[], custom: RegExp[]): Span[] {
  const out: Span[] = [];
  let prio = 0;
  const each = (re: RegExp, fn: (m: RegExpMatchArray) => Omit<Span, 'start' | 'end' | 'prio'> | null) => {
    const p = prio++;
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) {
      if (!m[0]) continue;
      const hit = fn(m);
      if (hit) out.push({ start: m.index!, end: m.index! + m[0].length, prio: p, ...hit });
    }
  };
  if (o.secrets) for (const r of SECRET_RULES) each(r.re, () => ({ kind: 'secret', tag: r.tag, name: r.name }));
  if (o.urls) each(PATTERNS.url, () => ({ kind: 'url', tag: 'URL', name: NAMES.url }));
  if (o.emails) each(PATTERNS.email, () => ({ kind: 'email', tag: 'EMAIL', name: NAMES.email }));
  if (o.ibans) each(PATTERNS.iban, (m) => (checkIban(m[0]).valid ? { kind: 'iban', tag: 'IBAN', name: NAMES.iban } : null));
  if (o.cards) each(PATTERNS.card, (m) => (luhn(m[0].replace(/\D/g, '')) && checkCard(m[0]).lengthOk ? { kind: 'card', tag: 'CARD', name: NAMES.card } : null));
  for (const t of ids) each(new RegExp(t.find, 'g'), (m) => (t.check(compactId(m[0], t)).valid ? { kind: 'id', tag: t.tag, name: `${t.name} (${t.country})` } : null));
  if (o.ips) each(PATTERNS.ip, () => ({ kind: 'ip', tag: 'IP', name: NAMES.ip }));
  if (o.phones) each(PATTERNS.phone, (m) => (isPhone(m[0]) ? { kind: 'phone', tag: 'PHONE', name: NAMES.phone } : null));
  if (o.entropy) each(ENTROPY_CANDIDATE, (m) => (looksRandom(m[0]) ? { kind: 'entropy', tag: 'SECRET', name: NAMES.entropy } : null));
  if (o.numbers) each(/(?<![\w.-])\d(?:[ -]?\d){7,}(?![\w-])/g, () => ({ kind: 'number', tag: 'NUMBER', name: NAMES.number }));
  for (const re of custom) each(re, () => ({ kind: 'custom', tag: 'CUSTOM', name: NAMES.custom }));
  return out;
}

/** Keep the highest-priority span wherever two overlap (earlier and then longer on a tie). */
function settle(spans: Span[]): Span[] {
  spans.sort((a, b) => a.prio - b.prio || a.start - b.start || b.end - a.end);
  const kept: Span[] = []; // sorted by start
  const at = (pos: number) => { let lo = 0, hi = kept.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (kept[mid].start < pos) lo = mid + 1; else hi = mid; } return lo; };
  for (const sp of spans) {
    const i = at(sp.start);
    if (i > 0 && kept[i - 1].end > sp.start) continue;
    if (i < kept.length && kept[i].start < sp.end) continue;
    kept.splice(i, 0, sp);
  }
  return kept;
}

/**
 * One redaction run: the counts, the consistent pseudonyms and the findings carry over from one
 * piece of text to the next, so a file read in slices gives the same result as the whole text.
 */
export class Redactor {
  readonly counts: Record<string, number> = {};
  readonly byTag: Record<string, number> = {};
  readonly findings: Finding[] = [];
  /** Placeholder per distinct value, per tag, for the pseudonym style. */
  readonly pseudonyms = new Map<string, Map<string, string>>();
  /** Each placeholder and the first value it replaced. */
  readonly originals = new Map<string, string>();
  /** The plain name of each tag found ("AWS access key ID"). */
  readonly names = new Map<string, string>();
  private ids: IdType[];
  private custom: RegExp[];
  private line = 1;
  constructor(private o: RedactOptions, private maxFindings = 5000) {
    this.ids = idTypesFor(o.ids);
    this.custom = customRegexes(o.custom);
  }
  private replace(sp: Span, m: string): string {
    const o = this.o;
    switch (o.style) {
      case 'block': return m.replace(/\S/g, '█');
      case 'text': return o.replacement ?? '';
      case 'keep': return sp.tag === 'PRIVATE_KEY' ? `[${sp.tag}]` : maskKeep(m, o.keepFirst ?? 0, o.keepLast ?? 4, o.maskChar || '•');
      case 'pseudonym': {
        let map = this.pseudonyms.get(sp.tag);
        if (!map) this.pseudonyms.set(sp.tag, (map = new Map()));
        const key = ['card', 'iban', 'id', 'phone'].includes(sp.kind) ? m.replace(/[^\p{L}\p{N}+]/gu, '').toUpperCase() : m.trim().toLowerCase();
        let p = map.get(key);
        if (!p) { map.set(key, (p = `<${sp.tag}_${map.size + 1}>`)); this.originals.set(p, m); }
        return p;
      }
      default: return `[${sp.tag}]`;
    }
  }
  /** Redact one piece of text. Pieces must be given in order. */
  run(s: string): string {
    const spans = settle(detect(s, this.o, this.ids, this.custom));
    const parts: string[] = [];
    let pos = 0, line = this.line, lineAt = 0;
    for (const sp of spans) {
      const m = s.slice(sp.start, sp.end);
      const rep = this.replace(sp, m);
      this.counts[sp.kind] = (this.counts[sp.kind] ?? 0) + 1;
      this.byTag[sp.tag] = (this.byTag[sp.tag] ?? 0) + 1;
      this.names.set(sp.tag, sp.name);
      if (this.findings.length < this.maxFindings) {
        for (let i = s.indexOf('\n', lineAt); i !== -1 && i < sp.start; i = s.indexOf('\n', i + 1)) { line++; lineAt = i + 1; }
        this.findings.push({ line, kind: sp.kind, tag: sp.tag, name: sp.name, value: m, replacement: rep });
      }
      parts.push(s.slice(pos, sp.start), rep);
      pos = sp.end;
    }
    parts.push(s.slice(pos));
    for (let i = s.indexOf('\n', lineAt); i !== -1; i = s.indexOf('\n', i + 1)) line++;
    this.line = line;
    return parts.join('');
  }
  get total(): number { return Object.values(this.counts).reduce((a, b) => a + b, 0); }
}

export function redact(input: string, o: RedactOptions): { value: string; counts: Record<string, number>; byTag: Record<string, number>; findings: Finding[]; pseudonyms: Map<string, Map<string, string>> } {
  const r = new Redactor(o);
  const value = r.run(input);
  return { value, counts: r.counts, byTag: r.byTag, findings: r.findings, pseudonyms: r.pseudonyms };
}

/** Slices read from a file at a time. */
export const SLICE = 1 << 20;
/** A private key block is carried into the next slice when it starts near a cut, up to this much. */
const CARRY_LIMIT = 256 * 1024;

/**
 * Redact a file in slices, cut at line ends, giving the page a turn between slices. The result is
 * a list of text parts for a Blob, so the whole output is never one string either.
 */
export async function redactFile(file: Blob, o: RedactOptions, opts: { signal?: AbortSignal; onProgress?: (share: number) => void; slice?: number } = {}): Promise<{ parts: string[]; redactor: Redactor }> {
  const r = new Redactor(o);
  const size = opts.slice ?? SLICE;
  const decoder = new TextDecoder('utf-8');
  const parts: string[] = [];
  let pending = '';
  const flush = (text: string, last: boolean) => {
    let cut = last ? text.length : text.lastIndexOf('\n') + 1;
    if (!last && cut > 0 && o.secrets) {
      // Do not cut a private key block in two: hold it back for the next slice.
      const begin = text.lastIndexOf('-----BEGIN', cut);
      if (begin !== -1 && text.indexOf('-----END', begin) === -1 && cut - begin < CARRY_LIMIT) cut = text.lastIndexOf('\n', begin) + 1;
    }
    if (cut <= 0) return text;
    parts.push(r.run(text.slice(0, cut)));
    return text.slice(cut);
  };
  for (let at = 0; at < file.size; at += size) {
    opts.signal?.throwIfAborted();
    const bytes = new Uint8Array(await file.slice(at, Math.min(file.size, at + size)).arrayBuffer());
    pending = flush(pending + decoder.decode(bytes, { stream: true }), false);
    // A very long line with no break: cut it anyway rather than hold the whole file.
    if (pending.length > 4 * size) pending = flush(pending, true);
    opts.onProgress?.(Math.min(1, (at + size) / file.size));
    await new Promise((res) => setTimeout(res, 0));
  }
  pending += decoder.decode();
  if (pending) flush(pending, true);
  return { parts, redactor: r };
}
