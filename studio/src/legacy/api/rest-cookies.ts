/**
 * REST API Tester: the cookie jar. The jar itself lives in the Devvy backend's memory (one jar per
 * environment); this file is the client for it and the pure helpers the Cookies manager uses.
 * Cookie values are credentials: nothing here writes them to localStorage or anywhere else.
 */
import { backendBase } from '@/lib/http';

/** A cookie as the jar holds it. `expires` is an ISO date-time, or null for a session cookie. */
export interface StoredCookie {
  name: string; value: string; domain: string; hostOnly: boolean; path: string; expires: string | null;
  secure: boolean; httpOnly: boolean; sameSite: '' | 'Strict' | 'Lax' | 'None'; created?: string;
}
/** What identifies one cookie in a jar. */
export interface CookieKey { name: string; domain: string; path: string }
export interface CookieDomainGroup { domain: string; cookies: StoredCookie[] }
/** `cookies_sent` of a /http/send response. */
export interface SentCookie { name: string; value: string; domain: string; path: string; source?: 'jar' | 'header'; hop?: number; url?: string }
/** `cookies_stored` of a /http/send response: the stored record and what happened to it. */
export interface StoredCookieEvent extends StoredCookie { action: 'added' | 'updated' | 'removed' | 'expired'; url?: string }
export interface RejectedCookie { name: string; reason: string; url?: string }
export interface HttpEngine { http2: boolean; cookie_jar: boolean; version: number; socks_proxy?: boolean }

const ROUTE = '/api/studio/http/cookies';
export const OLD_BACKEND_MESSAGE = 'Restart the Devvy backend to load the cookie jar.';
export const OFFLINE_MESSAGE = 'The Devvy backend is not running. The cookie jar is kept by the backend.';

/** The jar cannot be used: the backend is off (`offline`) or was started before the jar existed (`old`). */
export class CookieJarUnavailable extends Error {
  reason: 'offline' | 'old';
  constructor(reason: 'offline' | 'old') {
    super(reason === 'old' ? OLD_BACKEND_MESSAGE : OFFLINE_MESSAGE);
    this.name = 'CookieJarUnavailable';
    this.reason = reason;
  }
}

/** The jar id for an environment. Requests sent with no environment share the `default` jar. */
export function jarIdFor(envId: string | null | undefined): string {
  const id = (envId ?? '').trim();
  return id ? `env:${id}` : 'default';
}

/** The request fields that make POST /http/send use a jar. Spread them into the proxy payload. */
export function jarFields(jar: string, opts: { send?: boolean; store?: boolean } = {}): { cookie_jar: string; send_cookies: boolean; store_cookies: boolean } {
  return { cookie_jar: jar, send_cookies: opts.send !== false, store_cookies: opts.store !== false };
}

function fromWire(c: any): StoredCookie {
  return {
    name: String(c?.name ?? ''), value: String(c?.value ?? ''), domain: String(c?.domain ?? ''), hostOnly: c?.host_only !== false,
    path: String(c?.path ?? '/'), expires: c?.expires ?? null, secure: !!c?.secure, httpOnly: !!c?.http_only,
    sameSite: (['Strict', 'Lax', 'None'].includes(c?.same_site) ? c.same_site : '') as StoredCookie['sameSite'], created: c?.created ?? undefined,
  };
}
/** Read the cookie fields of a /http/send response (all optional: an older backend sends none). */
export function cookieReport(j: any): { jar: string | null; sent: SentCookie[]; stored: StoredCookieEvent[]; rejected: RejectedCookie[] } {
  return {
    jar: typeof j?.cookie_jar === 'string' ? j.cookie_jar : null,
    sent: Array.isArray(j?.cookies_sent) ? j.cookies_sent : [],
    stored: Array.isArray(j?.cookies_stored) ? j.cookies_stored.map((c: any) => ({ ...fromWire(c), action: c.action ?? 'added', url: c.url })) : [],
    rejected: Array.isArray(j?.cookies_rejected) ? j.cookies_rejected : [],
  };
}

async function call(method: string, path: string, query?: Record<string, string | undefined>, body?: unknown): Promise<any> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) qs.set(k, v);
  const q = qs.toString();
  const url = `${backendBase()}${path}${q ? `?${q}` : ''}`;
  let res: Response;
  try {
    res = await fetch(url, { method, signal: AbortSignal.timeout(8000), ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  } catch { throw new CookieJarUnavailable('offline'); }
  // A backend from before the jar has no such route: 404, or 405 for a method it does not know.
  if (res.status === 404 || res.status === 405) throw new CookieJarUnavailable('old');
  let j: any = null;
  try { j = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const d = j?.detail;
    throw new Error(typeof d === 'string' ? d : Array.isArray(d) ? d.map((x: any) => x?.msg ?? String(x)).join('; ') : `The backend answered ${res.status}.`);
  }
  return j;
}

export const cookieApi = {
  /** Every cookie of a jar, expired ones included (they are dropped the next time the jar is used). */
  async list(jar: string): Promise<StoredCookie[]> {
    const j = await call('GET', ROUTE, { jar });
    return (j?.cookies ?? []).map(fromWire);
  },
  /** Add a cookie, or change one. When the name, domain or path was edited pass the old key as `replace`. */
  async save(jar: string, cookie: StoredCookie, replace?: CookieKey): Promise<StoredCookie> {
    const j = await call('PUT', ROUTE, undefined, {
      jar, name: cookie.name.trim(), value: cookie.value, domain: cookie.domain.trim(), path: cookie.path.trim() || '/', expires: cookie.expires || null,
      secure: cookie.secure, http_only: cookie.httpOnly, same_site: cookie.sameSite, host_only: cookie.hostOnly,
      ...(replace ? { replace: { name: replace.name, domain: replace.domain, path: replace.path } } : {}),
    });
    return fromWire(j?.cookie);
  },
  async remove(jar: string, key: CookieKey): Promise<number> {
    return (await call('DELETE', ROUTE, { jar, name: key.name, domain: key.domain, path: key.path }))?.removed ?? 0;
  },
  async clearDomain(jar: string, domain: string): Promise<number> {
    return (await call('DELETE', ROUTE, { jar, domain }))?.removed ?? 0;
  },
  async clear(jar: string): Promise<number> {
    return (await call('DELETE', ROUTE, { jar }))?.removed ?? 0;
  },
  async jars(): Promise<{ id: string; count: number }[]> {
    return (await call('GET', `${ROUTE}/jars`))?.jars ?? [];
  },
  /** What the backend's HTTP proxy can do. Throws CookieJarUnavailable('old') for a backend that needs a restart. */
  async engine(): Promise<HttpEngine> {
    return call('GET', '/api/studio/http/engine');
  },
};

/* ----------------------------------------------------------------------------------------- */
/* Pure helpers                                                                               */
/* ----------------------------------------------------------------------------------------- */

export const cookieKey = (c: CookieKey): string => `${c.name}\n${c.domain}\n${c.path}`;

export function isExpired(c: Pick<StoredCookie, 'expires'>, now: number = Date.now()): boolean {
  if (!c.expires) return false;
  const t = Date.parse(c.expires);
  return Number.isFinite(t) && t <= now;
}

/** Cookies grouped by domain, domains A to Z, cookies by path then name. */
export function groupByDomain(cookies: StoredCookie[]): CookieDomainGroup[] {
  const map = new Map<string, StoredCookie[]>();
  for (const c of cookies) { const list = map.get(c.domain); if (list) list.push(c); else map.set(c.domain, [c]); }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, list]) => ({ domain, cookies: [...list].sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name)) }));
}

/** Cookies whose name, value, domain or path contains the text. */
export function filterCookies(cookies: StoredCookie[], query: string): StoredCookie[] {
  const q = query.trim().toLowerCase();
  if (!q) return cookies;
  return cookies.filter((c) => [c.name, c.value, c.domain, c.path].some((v) => v.toLowerCase().includes(q)));
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const isIp = (host: string) => IPV4.test(host) || host.includes(':');
const cleanHost = (h: string) => h.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
/** https, or a host browsers treat as secure over plain http. The same rule the backend uses. */
export function isSecureOrigin(scheme: string, host: string): boolean {
  return scheme === 'https' || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}
export function domainMatches(host: string, c: Pick<StoredCookie, 'domain' | 'hostOnly'>): boolean {
  if (host === c.domain) return true;
  return !c.hostOnly && !isIp(host) && host.endsWith(`.${c.domain}`);
}
export function pathMatches(requestPath: string, cookiePath: string): boolean {
  const p = requestPath || '/';
  if (p === cookiePath) return true;
  return p.startsWith(cookiePath) && (cookiePath.endsWith('/') || p[cookiePath.length] === '/');
}

/**
 * The jar's cookies that would be sent to a URL, in sending order (longer paths first, then
 * older cookies). Mirrors the backend's matching so the UI can show it before a request is sent.
 */
export function matchingCookies(cookies: StoredCookie[], url: string, now: number = Date.now()): StoredCookie[] {
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url.trim()) ? url.trim() : `http://${url.trim()}`); } catch { return []; }
  const scheme = u.protocol.replace(':', '').toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') return [];
  const host = cleanHost(u.hostname);
  const secureOk = isSecureOrigin(scheme, host);
  return cookies
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !isExpired(c, now) && domainMatches(host, c) && pathMatches(u.pathname, c.path) && (!c.secure || secureOk))
    .sort((a, b) => b.c.path.length - a.c.path.length || (Date.parse(a.c.created ?? '') || 0) - (Date.parse(b.c.created ?? '') || 0) || a.i - b.i)
    .map(({ c }) => c);
}
/** The Cookie header the jar would add to a request for this URL ('' when none match). */
export function cookieHeaderPreview(cookies: StoredCookie[], url: string, now: number = Date.now()): string {
  return matchingCookies(cookies, url, now).map((c) => `${c.name}=${c.value}`).join('; ');
}

const HOSTNAME = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*$/;
/** The domain as the jar stores it: lower case, no leading dot; a pasted URL is reduced to its host. */
export function normaliseDomain(input: string): string {
  let d = input.trim().toLowerCase();
  if (d.includes('://')) { try { d = new URL(d).hostname; } catch { /* keep as typed */ } }
  return d.replace(/^\.+/, '').replace(/\.$/, '').replace(/^\[|\]$/g, '');
}

export type CookieField = 'name' | 'value' | 'domain' | 'path' | 'expires' | 'secure';
/** What is wrong with a cookie the user typed, by field. Empty when it can be saved. */
export function validateCookie(c: StoredCookie): Partial<Record<CookieField, string>> {
  const e: Partial<Record<CookieField, string>> = {};
  const name = c.name.trim();
  if (!name) e.name = 'Give the cookie a name.';
  // eslint-disable-next-line no-control-regex
  else if (/[\x00-\x20\x7f=;,]/.test(name)) e.name = 'A name cannot contain spaces or any of = ; ,';
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f;]/.test(c.value)) e.value = 'A value cannot contain a semicolon or a line break. Percent-encode them.';
  else if (new TextEncoder().encode(name + c.value).length > 4096) e.value = 'The name and value together are larger than 4096 bytes.';
  const domain = normaliseDomain(c.domain);
  if (!domain) e.domain = 'Give the cookie a domain, for example api.example.com.';
  else if (!isIp(domain) && !HOSTNAME.test(domain)) e.domain = 'Use a host name such as api.example.com, without a port or path.';
  else if (!c.hostOnly && !isIp(domain) && !domain.includes('.')) e.domain = 'A single-label name cannot include subdomains. Turn off "Include subdomains".';
  const path = c.path.trim() || '/';
  if (!path.startsWith('/') || path.includes(';')) e.path = 'The path must start with / and cannot contain a semicolon.';
  if (c.expires && !Number.isFinite(Date.parse(c.expires))) e.expires = 'The expiry is not a date and time.';
  const lower = name.toLowerCase();
  if (lower.startsWith('__secure-') && !c.secure) e.secure = 'A name starting with __Secure- needs Secure turned on.';
  if (lower.startsWith('__host-') && !(c.secure && c.hostOnly && path === '/')) e.secure = 'A name starting with __Host- needs Secure turned on, the path / and no subdomains.';
  return e;
}

/** ISO date-time -> the value of an <input type="datetime-local"> in the user's time zone ('' for a session cookie). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
/** The value of an <input type="datetime-local"> -> ISO date-time in UTC (null when empty or not a date). */
export function fromLocalInput(local: string): string | null {
  if (!local.trim()) return null;
  const d = new Date(local);
  return Number.isFinite(d.getTime()) ? d.toISOString().replace(/\.\d{3}Z$/, 'Z') : null;
}

/** "in 3 days", "expired 2 h ago", "Session". */
export function expiryLabel(c: Pick<StoredCookie, 'expires'>, now: number = Date.now()): string {
  if (!c.expires) return 'Session';
  const t = Date.parse(c.expires);
  if (!Number.isFinite(t)) return 'Session';
  const s = Math.abs(t - now) / 1000;
  const span = s < 60 ? `${Math.max(1, Math.round(s))} s` : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h`
    : s < 86400 * 365 ? `${Math.round(s / 86400)} d` : `${Math.round(s / (86400 * 365))} y`;
  return t <= now ? `Expired ${span} ago` : `In ${span}`;
}

export function emptyCookie(domain = ''): StoredCookie {
  return { name: '', value: '', domain, hostOnly: true, path: '/', expires: null, secure: false, httpOnly: false, sameSite: '' };
}
