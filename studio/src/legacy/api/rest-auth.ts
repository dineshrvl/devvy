/**
 * REST API Tester: OAuth 2.0 grants (authorization code with PKCE, device code, password,
 * refresh token, client credentials), OpenID discovery, the in-memory token record, and
 * Digest auth (RFC 7616). Every network call goes through a `send` function given by the
 * caller, so it uses the same engine (backend proxy or browser) as ordinary requests.
 * Nothing here writes to storage: tokens live in the tab's in-memory secrets.
 *
 * PKCE values are made with Web Crypto directly. The oauth4webapi package is not used: it calls
 * Uint8Array.prototype.toBase64, which older desktop web views do not have, and its requests go
 * through fetch, which browser CORS rules would block for most token endpoints.
 */
import type { AuthMeta, Built, OAuthGrant, ResponseData, Secrets } from './rest-model';

export type SendFn = (b: Built) => Promise<ResponseData>;

export const GRANTS: { value: OAuthGrant; label: string }[] = [
  { value: 'authorization_code', label: 'Authorization code (browser sign-in)' },
  { value: 'client_credentials', label: 'Client credentials' },
  { value: 'device_code', label: 'Device code' },
  { value: 'password', label: 'Password (legacy)' },
  { value: 'refresh_token', label: 'Refresh token' },
];

/* ---------------------------------------- helpers ---------------------------------------- */

const te = new TextEncoder();
const b64 = (s: string) => { const b = te.encode(s); let bin = ''; b.forEach((x) => { bin += String.fromCharCode(x); }); return btoa(bin); };
const text = (res: ResponseData) => new TextDecoder().decode(res.body);
function json(res: ResponseData, what: string): any {
  try { return JSON.parse(text(res)); } catch { throw new Error(`${what} answered ${res.status} with a body that is not JSON.`); }
}
const b64url = (bytes: Uint8Array) => { let bin = ''; bytes.forEach((x) => { bin += String.fromCharCode(x); }); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
/** 32 random bytes as base64url: a PKCE code verifier (RFC 7636 section 4.1) or a state value. */
export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
/** The S256 code challenge of a verifier (RFC 7636 section 4.2). */
export const pkceChallenge = async (verifier: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(verifier) as BufferSource)));
const oauthError = (j: any, res: ResponseData) => j?.error_description || j?.error || `${res.status} ${res.statusText}`.trim();

/* ---------------------------------------- discovery ---------------------------------------- */

export interface Discovered { issuer: string; authUrl: string; tokenUrl: string; deviceUrl: string; scopes: string[]; pkceMethods: string[]; source: string }

/** The well-known documents to try for an issuer, in order (OpenID Connect Discovery, then RFC 8414). */
export function discoveryUrls(issuer: string): string[] {
  const raw = issuer.trim().replace(/\/+$/, '');
  if (!raw) throw new Error('Enter the issuer URL.');
  if (/\/\.well-known\//.test(raw)) return [raw];
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Error(`"${issuer}" is not a valid issuer URL.`); }
  const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  const path = u.pathname.replace(/\/+$/, '');
  return [`${base}/.well-known/openid-configuration`, `${u.origin}/.well-known/oauth-authorization-server${path}`];
}

/** Read the endpoints from an issuer's discovery document. */
export async function discover(issuer: string, send: SendFn): Promise<Discovered> {
  let last = '';
  for (const url of discoveryUrls(issuer)) {
    let res: ResponseData;
    try { res = await send({ method: 'GET', url, headers: [['Accept', 'application/json']], missing: [] }); } catch (e) { last = (e as Error).message; continue; }
    if (res.status !== 200) { last = `${url} answered ${res.status}`; continue; }
    let j: any;
    try { j = JSON.parse(text(res)); } catch { last = `${url} did not return JSON`; continue; }
    if (!j.token_endpoint && !j.authorization_endpoint) { last = `${url} names no token or authorization endpoint`; continue; }
    return {
      issuer: String(j.issuer ?? issuer), authUrl: String(j.authorization_endpoint ?? ''), tokenUrl: String(j.token_endpoint ?? ''),
      deviceUrl: String(j.device_authorization_endpoint ?? ''), scopes: Array.isArray(j.scopes_supported) ? j.scopes_supported.map(String) : [],
      pkceMethods: Array.isArray(j.code_challenge_methods_supported) ? j.code_challenge_methods_supported.map(String) : [], source: url,
    };
  }
  throw new Error(`No discovery document was found for this issuer. ${last}.`);
}

/* ---------------------------------------- token requests ---------------------------------------- */

export interface TokenSet { accessToken: string; tokenType: string; refreshToken: string; expiresAt: number; scope: string; idToken: string }

export interface TokenParams {
  grant: OAuthGrant; tokenUrl: string; clientId: string; clientSecret: string; scope: string; audience: string; clientAuth: 'body' | 'basic';
  code?: string; redirectUri?: string; codeVerifier?: string; deviceCode?: string; username?: string; password?: string; refreshToken?: string;
}
const GRANT_TYPE: Record<OAuthGrant, string> = {
  client_credentials: 'client_credentials', authorization_code: 'authorization_code', password: 'password', refresh_token: 'refresh_token',
  device_code: 'urn:ietf:params:oauth:grant-type:device_code',
};

/** The token-endpoint request for any grant (RFC 6749 sections 4.1.3, 4.3, 4.4 and 6; RFC 7636; RFC 8628). */
export function tokenRequestFor(p: TokenParams): Built {
  if (!p.tokenUrl.trim()) throw new Error('Enter the token URL, or fill it in from the issuer with Discover.');
  if (!p.clientId.trim()) throw new Error('Enter the client ID.');
  const form = new URLSearchParams({ grant_type: GRANT_TYPE[p.grant] });
  const need = (v: string | undefined, message: string) => { if (!v || !v.trim()) throw new Error(message); return v; };
  if (p.grant === 'authorization_code') {
    form.set('code', need(p.code, 'No authorization code was received.'));
    form.set('redirect_uri', need(p.redirectUri, 'The redirect URI is missing.'));
    if (p.codeVerifier) form.set('code_verifier', p.codeVerifier);
  } else if (p.grant === 'device_code') form.set('device_code', need(p.deviceCode, 'No device code was received.'));
  else if (p.grant === 'password') { form.set('username', need(p.username, 'Enter the username.')); form.set('password', p.password ?? ''); }
  else if (p.grant === 'refresh_token') form.set('refresh_token', need(p.refreshToken, 'There is no refresh token. Paste one, or sign in again.'));
  if (p.scope.trim() && p.grant !== 'authorization_code' && p.grant !== 'device_code') form.set('scope', p.scope.trim());
  if (p.audience.trim() && p.grant !== 'refresh_token') form.set('audience', p.audience.trim());
  const headers: [string, string][] = [['Content-Type', 'application/x-www-form-urlencoded'], ['Accept', 'application/json']];
  // A public client (no secret) always names itself in the body.
  if (p.clientAuth === 'basic' && p.clientSecret) headers.push(['Authorization', `Basic ${b64(`${encodeURIComponent(p.clientId)}:${encodeURIComponent(p.clientSecret)}`)}`]);
  else { form.set('client_id', p.clientId); if (p.clientSecret) form.set('client_secret', p.clientSecret); }
  return { method: 'POST', url: p.tokenUrl.trim(), headers, body: form.toString(), missing: [] };
}

/** Read a token-endpoint answer. `now` is for tests. */
export function readTokens(res: ResponseData, now: number = Date.now()): TokenSet {
  const j = json(res, 'The token endpoint');
  if (res.status >= 400 || j.error) { const e = new Error(`Token request failed: ${oauthError(j, res)}`); (e as any).code = j.error; throw e; }
  if (!j.access_token) throw new Error('The token endpoint did not return an access_token.');
  const expiresIn = Number(j.expires_in);
  return {
    accessToken: String(j.access_token), tokenType: String(j.token_type ?? 'Bearer'), refreshToken: j.refresh_token ? String(j.refresh_token) : '',
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? now + expiresIn * 1000 : 0, scope: j.scope ? String(j.scope) : '', idToken: j.id_token ? String(j.id_token) : '',
  };
}

/** The part of a token set that goes into the tab's in-memory secrets. A refresh answer without a new refresh token keeps the old one. */
export const tokensToSecrets = (t: TokenSet, prev?: Pick<Secrets, 'refreshToken'>): Pick<Secrets, 'accessToken' | 'refreshToken' | 'tokenExpiresAt'> =>
  ({ accessToken: t.accessToken, refreshToken: t.refreshToken || prev?.refreshToken || '', tokenExpiresAt: t.expiresAt });

/* ---------------------------------------- expiry and refresh ---------------------------------------- */

/** Seconds before expiry at which a token is renewed. */
export const REFRESH_SKEW_S = 30;
export type TokenStatus = 'none' | 'valid' | 'expiring' | 'expired' | 'unknown';
export function tokenStatus(s: Pick<Secrets, 'accessToken' | 'tokenExpiresAt'>, now: number = Date.now()): TokenStatus {
  if (!s.accessToken) return 'none';
  if (!s.tokenExpiresAt) return 'unknown';
  if (s.tokenExpiresAt <= now) return 'expired';
  return s.tokenExpiresAt - now <= REFRESH_SKEW_S * 1000 ? 'expiring' : 'valid';
}
export function expiryText(s: Pick<Secrets, 'accessToken' | 'tokenExpiresAt'>, now: number = Date.now()): string {
  const st = tokenStatus(s, now);
  if (st === 'none') return 'No token yet';
  if (st === 'unknown') return 'Token held in memory; the server did not say when it expires';
  if (st === 'expired') return 'The token has expired';
  const sec = Math.round((s.tokenExpiresAt - now) / 1000);
  return `Token valid for ${sec >= 120 ? `${Math.round(sec / 60)} min` : `${sec} s`}`;
}

/**
 * Renew the access token when it is about to expire: with the refresh token when there is one,
 * otherwise by asking again for client credentials. Returns null when nothing needs doing or
 * nothing can be done without the user (the caller then sends with the token it has).
 */
export async function refreshIfNeeded(meta: AuthMeta, secrets: Secrets, resolve: (s: string) => string, send: SendFn, now: number = Date.now()): Promise<TokenSet | null> {
  const st = tokenStatus(secrets, now);
  const stale = st === 'expired' || st === 'expiring';
  const base = { tokenUrl: resolve(meta.tokenUrl), clientId: resolve(meta.clientId), clientSecret: resolve(secrets.clientSecret), scope: resolve(meta.scope), audience: resolve(meta.audience), clientAuth: meta.clientAuth };
  if (stale && secrets.refreshToken) return readTokens(await send(tokenRequestFor({ ...base, grant: 'refresh_token', refreshToken: resolve(secrets.refreshToken) })));
  if ((stale || st === 'none') && meta.grant === 'client_credentials' && base.tokenUrl && base.clientId) return readTokens(await send(tokenRequestFor({ ...base, grant: 'client_credentials' })));
  return null;
}

/* ---------------------------------------- authorization code with PKCE ---------------------------------------- */

/** The page of this app that receives the sign-in redirect. This exact address must be registered with the OAuth provider. */
export function defaultRedirectUri(origin: string = typeof window !== 'undefined' ? window.location.origin : ''): string {
  return `${origin}/oauth-callback.html`;
}
export interface AuthStart { url: string; state: string; codeVerifier: string; redirectUri: string }

/** Build the authorization URL the user signs in at (RFC 6749 4.1.1 with RFC 7636 S256). */
export async function startAuthorization(o: { authUrl: string; clientId: string; scope: string; audience: string; redirectUri: string; usePkce: boolean }): Promise<AuthStart> {
  if (!o.authUrl.trim()) throw new Error('Enter the authorization URL, or fill it in from the issuer with Discover.');
  if (!o.clientId.trim()) throw new Error('Enter the client ID.');
  let url: URL;
  try { url = new URL(o.authUrl.trim()); } catch { throw new Error(`"${o.authUrl}" is not a valid authorization URL.`); }
  const state = randomToken();
  const codeVerifier = o.usePkce ? randomToken() : '';
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', o.clientId.trim());
  url.searchParams.set('redirect_uri', o.redirectUri);
  if (o.scope.trim()) url.searchParams.set('scope', o.scope.trim());
  if (o.audience.trim()) url.searchParams.set('audience', o.audience.trim());
  url.searchParams.set('state', state);
  if (o.usePkce) { url.searchParams.set('code_challenge', await pkceChallenge(codeVerifier)); url.searchParams.set('code_challenge_method', 'S256'); }
  return { url: url.toString(), state, codeVerifier, redirectUri: o.redirectUri };
}

/** Read the code from the address the provider redirected to. Checks the state and reports provider errors. */
export function readCallback(redirected: string, expectedState: string): string {
  let u: URL;
  try { u = new URL(redirected.trim()); } catch { throw new Error('That is not a URL. Paste the whole address the sign-in page redirected to.'); }
  // Some providers answer in the fragment.
  const q = new URLSearchParams(u.search.length > 1 ? u.search.slice(1) : u.hash.replace(/^#/, ''));
  const err = q.get('error');
  if (err) throw new Error(`Sign-in was refused: ${q.get('error_description') || err}`);
  const code = q.get('code');
  if (!code) throw new Error('The redirect address carries no authorization code.');
  if (q.get('state') !== expectedState) throw new Error('The sign-in answer does not belong to this request (state mismatch). Start again.');
  return code;
}

export const CALLBACK_CHANNEL = 'devvy-oauth-callback';
/**
 * Open the sign-in page in a new window and wait for the callback page to report the address
 * it was redirected to (by postMessage or BroadcastChannel). Rejects when the window is closed,
 * blocked or the user cancels through `signal`.
 */
export function waitForCallback(start: AuthStart, signal?: AbortSignal, timeoutMs = 300_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const win = window.open(start.url, 'devvy-oauth', 'popup,width=520,height=720');
    let channel: BroadcastChannel | null = null;
    try { channel = new BroadcastChannel(CALLBACK_CHANNEL); } catch { /* not available */ }
    let closedPoll: ReturnType<typeof setInterval> | undefined;
    const finish = (fn: () => void) => {
      window.removeEventListener('message', onMessage); channel?.close(); clearTimeout(timer); clearInterval(closedPoll);
      try { win?.close(); } catch { /* ignore */ }
      fn();
    };
    const take = (href: unknown) => {
      if (typeof href !== 'string' || !href.startsWith(start.redirectUri)) return;
      try { const code = readCallback(href, start.state); finish(() => resolve(code)); } catch (e) { finish(() => reject(e)); }
    };
    const onMessage = (e: MessageEvent) => { if (e.origin === window.location.origin && e.data?.type === CALLBACK_CHANNEL) take(e.data.href); };
    window.addEventListener('message', onMessage);
    if (channel) channel.onmessage = (e) => { if (e.data?.type === CALLBACK_CHANNEL) take(e.data.href); };
    const timer = setTimeout(() => finish(() => reject(new Error('No sign-in answer arrived within 5 minutes.'))), timeoutMs);
    signal?.addEventListener('abort', () => finish(() => reject(new Error('Sign-in cancelled.'))));
    if (!win) return; // Blocked, or the desktop app opened the system browser: the caller offers pasting the redirect address.
    closedPoll = setInterval(() => { if (win.closed) { clearInterval(closedPoll); setTimeout(() => finish(() => reject(new Error('The sign-in window was closed before it finished. If sign-in opened in another browser, paste the address it ended on.'))), 800); } }, 500);
  });
}

/* ---------------------------------------- device code (RFC 8628) ---------------------------------------- */

export interface DeviceStart { deviceCode: string; userCode: string; verificationUri: string; verificationUriComplete: string; interval: number; expiresAt: number }

export async function startDevice(o: { deviceUrl: string; clientId: string; clientSecret: string; scope: string; audience: string; clientAuth: 'body' | 'basic' }, send: SendFn, now: number = Date.now()): Promise<DeviceStart> {
  if (!o.deviceUrl.trim()) throw new Error('Enter the device authorization URL, or fill it in from the issuer with Discover.');
  if (!o.clientId.trim()) throw new Error('Enter the client ID.');
  const form = new URLSearchParams();
  if (o.scope.trim()) form.set('scope', o.scope.trim());
  if (o.audience.trim()) form.set('audience', o.audience.trim());
  const headers: [string, string][] = [['Content-Type', 'application/x-www-form-urlencoded'], ['Accept', 'application/json']];
  if (o.clientAuth === 'basic' && o.clientSecret) headers.push(['Authorization', `Basic ${b64(`${encodeURIComponent(o.clientId)}:${encodeURIComponent(o.clientSecret)}`)}`]);
  else { form.set('client_id', o.clientId); if (o.clientSecret) form.set('client_secret', o.clientSecret); }
  const res = await send({ method: 'POST', url: o.deviceUrl.trim(), headers, body: form.toString(), missing: [] });
  const j = json(res, 'The device authorization endpoint');
  if (res.status >= 400 || j.error) throw new Error(`Device authorization failed: ${oauthError(j, res)}`);
  if (!j.device_code || !j.user_code) throw new Error('The device authorization endpoint did not return a device_code and user_code.');
  return {
    deviceCode: String(j.device_code), userCode: String(j.user_code), verificationUri: String(j.verification_uri ?? j.verification_url ?? ''),
    verificationUriComplete: String(j.verification_uri_complete ?? ''), interval: Math.max(1, Number(j.interval) || 5), expiresAt: now + (Number(j.expires_in) || 600) * 1000,
  };
}

/** Ask the token endpoint until the user has approved, honouring authorization_pending and slow_down. */
export async function pollDevice(start: DeviceStart, p: Omit<TokenParams, 'grant' | 'deviceCode'>, send: SendFn, o: { signal?: AbortSignal; sleep?: (ms: number) => Promise<void>; now?: () => number } = {}): Promise<TokenSet> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  let interval = start.interval;
  for (;;) {
    await sleep(interval * 1000);
    if (o.signal?.aborted) throw new Error('Sign-in cancelled.');
    if (now() > start.expiresAt) throw new Error('The code expired before sign-in was completed. Start again.');
    try { return readTokens(await send(tokenRequestFor({ ...p, grant: 'device_code', deviceCode: start.deviceCode })), now()); }
    catch (e) {
      const code = (e as any).code;
      if (code === 'authorization_pending') continue;
      if (code === 'slow_down') { interval += 5; continue; }
      throw e;
    }
  }
}

/* ---------------------------------------- Digest auth (RFC 7616, RFC 2617) ---------------------------------------- */

export interface DigestChallenge { realm: string; nonce: string; qop: string; opaque: string; algorithm: string; userhash: boolean }

/** Read a "Digest ..." WWW-Authenticate value. Returns null for other schemes. */
export function parseDigestChallenge(header: string): DigestChallenge | null {
  const m = /(?:^|,\s*)Digest\s+(.*)$/is.exec(header ?? '');
  if (!m) return null;
  const p: Record<string, string> = {};
  for (const x of m[1].matchAll(/([a-z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/gi)) p[x[1].toLowerCase()] = x[2] !== undefined ? x[2].replace(/\\(.)/g, '$1') : x[3];
  if (!p.nonce) return null;
  return { realm: p.realm ?? '', nonce: p.nonce, qop: p.qop ?? '', opaque: p.opaque ?? '', algorithm: p.algorithm ?? '', userhash: p.userhash === 'true' };
}

/** MD5 (RFC 1321) of bytes, as lowercase hex. Web Crypto has no MD5, and Digest's default algorithm needs it. */
export function md5(input: Uint8Array | string): string {
  const data = typeof input === 'string' ? te.encode(input) : input;
  const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const len = data.length; const padded = new Uint8Array((((len + 8) >> 6) + 1) * 64);
  padded.set(data); padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (len * 8) >>> 0, true); view.setUint32(padded.length - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301; let b0 = 0xefcdab89; let c0 = 0x98badcfe; let d0 = 0x10325476;
  for (let off = 0; off < padded.length; off += 64) {
    let a = a0; let b = b0; let c = c0; let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number; let g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; } else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const x = (a + f + K[i] + view.getUint32(off + g * 4, true)) >>> 0;
      a = d; d = c; c = b; b = (b + ((x << S[i]) | (x >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setUint32(i * 4, v, true));
  return [...new Uint8Array(out.buffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function sha(name: 'SHA-256' | 'SHA-512', input: Uint8Array | string): Promise<string> {
  const buf = await crypto.subtle.digest(name, (typeof input === 'string' ? te.encode(input) : input) as BufferSource);
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** The Authorization header that answers a Digest challenge. `cnonce` and `nc` are for tests. */
export async function digestAuthorization(c: DigestChallenge, o: { username: string; password: string; method: string; uri: string; body?: Uint8Array | string; cnonce?: string; nc?: number }): Promise<string> {
  const alg = (c.algorithm || 'MD5').toUpperCase();
  const base = alg.replace(/-SESS$/, '');
  const H = async (x: Uint8Array | string): Promise<string> => {
    if (base === 'MD5') return md5(x);
    if (base === 'SHA-256') return sha('SHA-256', x);
    if (base === 'SHA-512-256') throw new Error('Digest auth with SHA-512-256 is not supported: Web Crypto does not offer that hash.');
    throw new Error(`Digest auth: the server asked for the unknown algorithm "${c.algorithm}".`);
  };
  const qops = c.qop.split(',').map((q) => q.trim().toLowerCase()).filter(Boolean);
  const qop = qops.includes('auth') ? 'auth' : qops.includes('auth-int') ? 'auth-int' : '';
  const cnonce = o.cnonce ?? [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const nc = (o.nc ?? 1).toString(16).padStart(8, '0');
  let ha1 = await H(`${o.username}:${c.realm}:${o.password}`);
  if (alg.endsWith('-SESS')) ha1 = await H(`${ha1}:${c.nonce}:${cnonce}`);
  const ha2 = await H(qop === 'auth-int' ? `${o.method}:${o.uri}:${await H(o.body ?? '')}` : `${o.method}:${o.uri}`);
  const response = await H(qop ? `${ha1}:${c.nonce}:${nc}:${cnonce}:${qop}:${ha2}` : `${ha1}:${c.nonce}:${ha2}`);
  const q = (s: string) => `"${s.replace(/(["\\])/g, '\\$1')}"`;
  const username = c.userhash ? await H(`${o.username}:${c.realm}`) : o.username;
  const parts = [`username=${q(username)}`, `realm=${q(c.realm)}`, `nonce=${q(c.nonce)}`, `uri=${q(o.uri)}`, `response="${response}"`];
  if (c.algorithm) parts.push(`algorithm=${c.algorithm}`);
  if (c.opaque) parts.push(`opaque=${q(c.opaque)}`);
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (c.userhash) parts.push('userhash=true');
  return `Digest ${parts.join(', ')}`;
}
