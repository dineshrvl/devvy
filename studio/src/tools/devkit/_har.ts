/**
 * HAR (HTTP Archive) files: a request table and waterfall, and a sanitiser that removes cookies, auth headers,
 * tokens and secrets before a HAR is shared. Session tokens taken from uploaded HAR files led to the 2023 Okta
 * support breach; sanitising here keeps the original on the device.
 */

export interface HarNameValue { name: string; value: string; [k: string]: unknown }
export interface HarEntry {
  startedDateTime: string; time: number;
  request: { method: string; url: string; httpVersion?: string; headers: HarNameValue[]; queryString?: HarNameValue[]; cookies?: HarNameValue[]; postData?: { mimeType?: string; text?: string; params?: HarNameValue[] }; [k: string]: unknown };
  response: { status: number; statusText?: string; headers: HarNameValue[]; cookies?: HarNameValue[]; content?: { size?: number; mimeType?: string; text?: string; encoding?: string }; redirectURL?: string; bodySize?: number; _transferSize?: number; [k: string]: unknown };
  timings?: Record<string, number>;
  [k: string]: unknown;
}
export interface Har { log: { version?: string; creator?: { name?: string; version?: string }; pages?: unknown[]; entries: HarEntry[]; [k: string]: unknown } }

export function parseHar(src: string): Har {
  let doc: unknown;
  try { doc = JSON.parse(src); } catch (e) { throw new Error(`This is not a HAR file: it is not valid JSON. ${(e as Error).message}`); }
  const log = (doc as Har)?.log;
  if (!log || !Array.isArray(log.entries)) throw new Error('This JSON is not a HAR file: it has no log.entries list.');
  return doc as Har;
}

export interface HarRow { index: number; method: string; url: string; host: string; status: number; type: string; size: number; time: number; wait: number; start: number }

export function harRows(har: Har): HarRow[] {
  const entries = har.log.entries;
  const t0 = Math.min(...entries.map((e) => Date.parse(e.startedDateTime)).filter((t) => !isNaN(t)));
  return entries.map((e, i) => {
    let host = '';
    try { host = new URL(e.request.url).host; } catch { /* not a URL */ }
    const size = e.response._transferSize ?? (e.response.bodySize !== undefined && e.response.bodySize >= 0 ? e.response.bodySize : e.response.content?.size ?? 0);
    return {
      index: i + 1, method: e.request.method, url: e.request.url, host, status: e.response.status,
      type: (e.response.content?.mimeType ?? '').split(';')[0], size: Math.max(0, Number(size) || 0), time: Math.max(0, Number(e.time) || 0),
      wait: Math.max(0, Number(e.timings?.wait) || 0), start: isFinite(t0) ? Math.max(0, Date.parse(e.startedDateTime) - t0) : 0,
    };
  });
}

// ---------- sanitising ----------

export const REDACTED = '[REDACTED]';
/** Header names that carry credentials or session state. */
const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|x-amz-security-token|x-goog-api-key|x-session-id|x-refresh-token)$|token|secret|session|auth|key|password/i;
/** Query, form and JSON field names whose values are secrets. */
const SECRET_FIELD = /^(access_token|refresh_token|id_token|token|code|code_verifier|client_secret|password|passwd|pwd|secret|api_key|apikey|key|sig|signature|session|sessionid|session_id|sid|auth|jwt|otp|state|nonce|saml(response|request)|assertion|x-amz-signature|x-amz-credential|x-amz-security-token)$|token|secret|password|passwd|session|apikey|api_key|signature|credential/i;
/** A JSON Web Token anywhere in text. */
const JWT = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g;

export interface SanitizeOptions { cookies?: boolean; authHeaders?: boolean; queryParams?: boolean; bodies?: boolean; removeResponseBodies?: boolean; removePostData?: boolean; extraNames?: string }
export interface SanitizeReport { cookies: number; headers: number; query: number; bodyFields: number; tokens: number; responseBodies: number; postBodies: number; names: Map<string, number> }

export function sanitizeHar(har: Har, o: SanitizeOptions = {}): { har: Har; report: SanitizeReport } {
  const opt = { cookies: true, authHeaders: true, queryParams: true, bodies: true, removeResponseBodies: false, removePostData: false, ...o };
  const extra = (opt.extraNames ?? '').split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out: Har = JSON.parse(JSON.stringify(har));
  const report: SanitizeReport = { cookies: 0, headers: 0, query: 0, bodyFields: 0, tokens: 0, responseBodies: 0, postBodies: 0, names: new Map() };
  const note = (name: string) => report.names.set(name.toLowerCase(), (report.names.get(name.toLowerCase()) ?? 0) + 1);
  const secretField = (n: string) => SECRET_FIELD.test(n) || extra.includes(n.toLowerCase());
  const scrubText = (s: string) => s.replace(JWT, () => { report.tokens++; return REDACTED; }).replace(BEARER, (_, kind) => { report.tokens++; return `${kind} ${REDACTED}`; });

  const scrubJson = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(scrubJson);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      // Short generic names (code, state, key) are secrets in a URL but usually not in a JSON body.
      if (secretField(k) && !/^(code|state|nonce|key|sig|auth)$/i.test(k) && (typeof x === 'string' || typeof x === 'number')) { report.bodyFields++; note(k); return [k, REDACTED]; }
      return [k, scrubJson(x)];
    }));
    return typeof v === 'string' ? scrubText(v) : v;
  };
  const scrubBody = (text: string, mime = ''): string => {
    const t = text.trim();
    if (/json/i.test(mime) || /^[[{]/.test(t)) { try { return JSON.stringify(scrubJson(JSON.parse(t))); } catch { /* not JSON */ } }
    if (/x-www-form-urlencoded/i.test(mime)) return scrubQuery(text);
    return scrubText(text);
  };
  const scrubQuery = (q: string): string => q.split('&').map((pair) => {
    const i = pair.indexOf('=');
    const k = i < 0 ? pair : pair.slice(0, i);
    let name = k; try { name = decodeURIComponent(k.replace(/\+/g, ' ')); } catch { /* keep raw */ }
    if (i >= 0 && secretField(name)) { report.bodyFields++; note(name); return `${k}=${encodeURIComponent(REDACTED)}`; }
    return pair;
  }).join('&');

  const headers = (list: HarNameValue[] | undefined) => (list ?? []).map((h) => {
    const n = h.name.toLowerCase();
    // HTTP/2 pseudo-headers: :authority holds no credentials, but :path repeats the query string.
    if (n.startsWith(':')) {
      const v = String(h.value ?? ''), q = v.indexOf('?');
      return n === ':path' && opt.queryParams && q >= 0 ? { ...h, value: `${v.slice(0, q + 1)}${scrubQuery(v.slice(q + 1))}` } : h;
    }
    if (opt.cookies && (n === 'cookie' || n === 'set-cookie')) { report.cookies++; note(h.name); return { ...h, value: REDACTED }; }
    if (opt.authHeaders && n !== 'cookie' && n !== 'set-cookie' && (SECRET_HEADER.test(h.name) || extra.includes(n))) { report.headers++; note(h.name); return { ...h, value: REDACTED }; }
    return opt.bodies ? { ...h, value: scrubText(String(h.value ?? '')) } : h;
  });

  for (const e of out.log.entries) {
    const rq = e.request, rs = e.response;
    rq.headers = headers(rq.headers);
    rs.headers = headers(rs.headers);
    if (opt.cookies) {
      for (const c of [...(rq.cookies ?? []), ...(rs.cookies ?? [])]) { c.value = REDACTED; report.cookies++; note(`cookie ${c.name}`); }
    }
    if (opt.queryParams) {
      rq.queryString = (rq.queryString ?? []).map((q) => (secretField(q.name) ? (report.query++, note(q.name), { ...q, value: REDACTED }) : q));
      try {
        const u = new URL(rq.url);
        let changed = false;
        for (const [k] of [...u.searchParams]) if (secretField(k)) { u.searchParams.set(k, REDACTED); changed = true; }
        if (changed) rq.url = u.toString();
        // Tokens can also sit in the fragment (OAuth implicit flow).
        if (u.hash && /(access_token|id_token|code)=/.test(u.hash)) { rq.url = rq.url.replace(/#.*$/, `#${REDACTED}`); report.query++; note('url fragment'); }
      } catch { /* not a URL */ }
      if (rs.redirectURL) rs.redirectURL = rs.redirectURL.replace(/([?&#](?:access_token|id_token|refresh_token|code|token|state|session[a-z_]*)=)[^&#]*/gi, (_, p) => { report.query++; note('redirect parameter'); return `${p}${REDACTED}`; });
    }
    if (rq.postData) {
      if (opt.removePostData) { if (rq.postData.text) report.postBodies++; rq.postData = { mimeType: rq.postData.mimeType, text: '' }; }
      else if (opt.bodies) {
        if (rq.postData.text) rq.postData.text = scrubBody(rq.postData.text, rq.postData.mimeType);
        if (rq.postData.params) rq.postData.params = rq.postData.params.map((p) => (secretField(p.name) ? (report.bodyFields++, note(p.name), { ...p, value: REDACTED }) : p));
      }
    }
    if (rs.content?.text !== undefined) {
      if (opt.removeResponseBodies) { report.responseBodies++; rs.content.text = ''; delete rs.content.encoding; }
      else if (opt.bodies && rs.content.encoding !== 'base64') rs.content.text = scrubBody(rs.content.text, rs.content.mimeType);
    }
  }
  return { har: out, report };
}

/** Counts of the sensitive things a HAR holds, for the viewer's warning. */
export function sensitiveCounts(har: Har): { cookies: number; authHeaders: number; tokens: number } {
  const { report } = sanitizeHar(har);
  return { cookies: report.cookies, authHeaders: report.headers, tokens: report.tokens + report.query + report.bodyFields };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** A simple waterfall: one bar per request, placed by start time and sized by duration. */
export function waterfallHtml(rows: HarRow[]): string {
  const end = Math.max(1, ...rows.map((r) => r.start + r.time));
  const bar = (r: HarRow) => {
    const left = (r.start / end) * 100, width = Math.max(0.3, (r.time / end) * 100), wait = r.time ? Math.min(100, (r.wait / r.time) * 100) : 0;
    const colour = r.status >= 400 || r.status === 0 ? '#ef4444' : r.status >= 300 ? '#f59e0b' : '#10b981';
    let path = r.url; try { const u = new URL(r.url); path = u.pathname + u.search; } catch { /* keep */ }
    return `<tr><td class="n">${r.index}</td><td class="m">${esc(r.method)}</td><td class="s" style="color:${colour}">${r.status || '—'}</td><td class="u" title="${esc(r.url)}">${esc(r.host)}<span>${esc(path.slice(0, 120))}</span></td>`
      + `<td class="w"><div class="bar" style="margin-left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;background:${colour}"><div class="wait" style="width:${wait.toFixed(1)}%"></div></div></td><td class="t">${Math.round(r.time)} ms</td></tr>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>
body{font:12px system-ui,sans-serif;margin:8px;color:#111}table{border-collapse:collapse;width:100%;table-layout:fixed}td{padding:2px 6px;border-bottom:1px solid #eee;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.n{width:32px;color:#888}.m{width:56px;font-weight:600}.s{width:40px}.u{width:38%}.u span{color:#666;margin-left:4px}.t{width:64px;text-align:right;color:#555}.w{position:relative}
.bar{height:10px;border-radius:2px;opacity:.85}.wait{height:100%;background:rgba(0,0,0,.25);border-radius:2px 0 0 2px}p{color:#666}
</style><p>Bars show when each request started and how long it took (${Math.round(end)} ms in all). The darker part is the wait for the first byte. Red: error, amber: redirect.</p><table>${rows.map(bar).join('')}</table>`;
}
