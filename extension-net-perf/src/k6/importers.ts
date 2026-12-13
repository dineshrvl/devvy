/**
 * Imports into the test builder: a curl command, an OpenAPI 3 document (operations to pick), a Postman
 * collection v2.1, a HAR file and an existing k6 script. Credentials found on the way (Authorization,
 * API keys, passwords) become secrets: names in the test, values never in the generated script.
 */
import { load as loadYaml } from 'js-yaml';
import { blankHttp, envName, type Auth, type HttpStep, type KV, type TestSpec } from './model';
import { readSpecFrom } from './generate';

export interface Imported { steps: HttpStep[]; env: KV[]; secrets: { name: string; value: string }[]; notes: string[] }

/* ---------- curl ---------- */

/** Split a shell command line into words: quotes, backslash escapes, line continuations, $'...'. */
export function shellWords(cmd: string): string[] {
  const out: string[] = [];
  let cur = '', inWord = false, i = 0;
  const s = cmd.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { if (inWord) { out.push(cur); cur = ''; inWord = false; } i++; continue; }
    inWord = true;
    if (c === "'" ) { const j = s.indexOf("'", i + 1); cur += s.slice(i + 1, j < 0 ? s.length : j); i = j < 0 ? s.length : j + 1; continue; }
    if (c === '$' && s[i + 1] === "'") {
      i += 2;
      while (i < s.length && s[i] !== "'") {
        if (s[i] === '\\' && i + 1 < s.length) { const n = s[i + 1]; cur += ({ n: '\n', t: '\t', r: '\r', "'": "'", '\\': '\\', '"': '"' } as Record<string, string>)[n] ?? n; i += 2; } else cur += s[i++];
      }
      i++; continue;
    }
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && /["\\$`]/.test(s[i + 1] ?? '')) { cur += s[i + 1]; i += 2; } else cur += s[i++]; }
      i++; continue;
    }
    if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i += 2; continue; }
    cur += c; i++;
  }
  if (inWord) out.push(cur);
  return out;
}

export function fromCurl(cmd: string): Imported {
  const w = shellWords(cmd.trim());
  if (w[0] && /(^|[\\/])curl(\.exe)?$/i.test(w[0])) w.shift();
  const step = blankHttp('');
  const secrets: Imported['secrets'] = [], notes: string[] = [];
  const data: string[] = [];
  let method = '', get = false, json = false, form: KV[] = [];
  const take = (i: number) => w[i + 1] ?? '';
  for (let i = 0; i < w.length; i++) {
    let a = w[i];
    let val: string | undefined;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    if (eq > 0) { val = a.slice(eq + 1); a = a.slice(0, eq); }
    const arg = () => (val !== undefined ? val : (i++, w[i] ?? ''));
    switch (a) {
      case '-X': case '--request': method = arg(); break;
      case '-H': case '--header': {
        const h = arg(); const k = h.indexOf(':');
        if (k > 0) step.headers.push({ name: h.slice(0, k).trim(), value: h.slice(k + 1).trim() });
        break;
      }
      case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': {
        const d = arg();
        if (d.startsWith('@') && a !== '--data-raw') notes.push(`The body comes from a file (${d}): paste its content into the body.`);
        data.push(d); break;
      }
      case '--data-urlencode': { const d = arg(); const k = d.indexOf('='); data.push(k > 0 ? `${d.slice(0, k)}=${encodeURIComponent(d.slice(k + 1))}` : encodeURIComponent(d)); break; }
      case '--json': data.push(arg()); json = true; break;
      case '-F': case '--form': case '--form-string': { const f = arg(); const k = f.indexOf('='); if (k > 0) form.push({ name: f.slice(0, k), value: f.slice(k + 1) }); if (f.includes('=@')) notes.push('File uploads (-F name=@file) are sent as text fields: k6 needs open() for files.'); break; }
      case '-u': case '--user': {
        const u = arg(); const k = u.indexOf(':');
        step.auth = { type: 'basic', username: k >= 0 ? u.slice(0, k) : u, secret: 'BASIC_PASSWORD' };
        secrets.push({ name: 'BASIC_PASSWORD', value: k >= 0 ? u.slice(k + 1) : '' });
        break;
      }
      case '-A': case '--user-agent': step.headers.push({ name: 'User-Agent', value: arg() }); break;
      case '-e': case '--referer': step.headers.push({ name: 'Referer', value: arg() }); break;
      case '-b': case '--cookie': step.headers.push({ name: 'Cookie', value: arg() }); break;
      case '-G': case '--get': get = true; break;
      case '-I': case '--head': method = 'HEAD'; break;
      case '--url': step.url = arg(); break;
      case '-o': case '--output': case '-w': case '--write-out': case '-m': case '--max-time': case '--connect-timeout': case '--retry': case '-x': case '--proxy': case '--cacert': case '--cert': case '--key': case '-c': case '--cookie-jar': arg(); break;
      default:
        if (!a.startsWith('-') && !step.url) step.url = w[i];
        else if (/^-[a-zA-Z]{2,}$/.test(a) && a.endsWith('X')) { method = take(i); i++; }
    }
  }
  if (!/^[a-z]+:\/\//i.test(step.url) && step.url) step.url = `http://${step.url}`;
  // Credentials in headers become secrets.
  const extra: KV[] = [];
  step.headers = step.headers.filter((h) => {
    const n = h.name.toLowerCase();
    if (n === 'authorization') {
      const m = /^bearer\s+(.+)$/i.exec(h.value);
      if (m) { step.auth = { type: 'bearer', secret: 'TOKEN' }; secrets.push({ name: 'TOKEN', value: m[1] }); return false; }
      extra.push({ name: h.name, value: '{{AUTHORIZATION}}' }); secrets.push({ name: 'AUTHORIZATION', value: h.value }); return false;
    }
    if (/^(x-)?api[-_]?key$/.test(n)) { step.auth = { type: 'apikey', name: h.name, in: 'header', secret: 'API_KEY' }; secrets.push({ name: 'API_KEY', value: h.value }); return false; }
    return true;
  });
  step.headers.push(...extra);
  const ct = step.headers.find((h) => h.name.toLowerCase() === 'content-type')?.value ?? '';
  if (get && data.length) { step.url += (step.url.includes('?') ? '&' : '?') + data.join('&'); data.length = 0; }
  if (form.length) { step.body = { mode: 'form', form }; method ||= 'POST'; }
  else if (data.length) {
    const body = data.join('&');
    if (json || /json/i.test(ct) || /^\s*[[{]/.test(body)) step.body = { mode: 'json', text: prettyJson(body) };
    else if (/xml/i.test(ct) && /Envelope/.test(body)) step.body = { mode: 'raw', text: body, contentType: ct };
    else step.body = { mode: 'raw', text: body, contentType: ct || 'application/x-www-form-urlencoded' };
    if (json && !ct) step.headers.push({ name: 'Accept', value: 'application/json' });
    method ||= 'POST';
  }
  step.method = (method || 'GET').toUpperCase();
  try { step.name = `${step.method} ${new URL(step.url).pathname}`; } catch { step.name = step.method; }
  return { steps: [step], env: [], secrets, notes };
}

function prettyJson(t: string): string { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } }

/* ---------- OpenAPI 3 ---------- */

export interface ApiOperation { id: string; method: string; path: string; summary: string; tag: string }

type Obj = Record<string, any>;

export function parseOpenApi(text: string): Obj {
  const doc = (/^\s*[{[]/.test(text) ? JSON.parse(text) : loadYaml(text)) as Obj;
  if (!doc || typeof doc !== 'object' || !doc.paths) throw new Error('This is not an OpenAPI document (no "paths").');
  if (doc.swagger) throw new Error('Swagger 2.0 is not supported: convert it to OpenAPI 3 first.');
  return doc;
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

export function listOperations(doc: Obj): ApiOperation[] {
  const out: ApiOperation[] = [];
  for (const [p, item] of Object.entries<Obj>(doc.paths ?? {})) for (const m of METHODS) {
    const op = item?.[m];
    if (!op) continue;
    out.push({ id: `${m.toUpperCase()} ${p}`, method: m.toUpperCase(), path: p, summary: op.summary ?? op.operationId ?? '', tag: op.tags?.[0] ?? '' });
  }
  return out;
}

function deref(doc: Obj, o: Obj | undefined, seen = new Set<string>()): Obj | undefined {
  if (!o || typeof o !== 'object' || typeof o.$ref !== 'string') return o;
  if (seen.has(o.$ref) || !o.$ref.startsWith('#/')) return {};
  seen.add(o.$ref);
  const target = o.$ref.slice(2).split('/').reduce<any>((x, k) => x?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], doc);
  return deref(doc, target, seen);
}

/** A sample value for a JSON schema: example, default, enum, else one built from the type (depth-limited). */
export function sampleFor(doc: Obj, schemaIn: Obj | undefined, depth = 0): unknown {
  const s = deref(doc, schemaIn) ?? {};
  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  if (depth > 6) return null;
  if (s.allOf) return Object.assign({}, ...s.allOf.map((x: Obj) => sampleFor(doc, x, depth + 1)));
  if (s.oneOf || s.anyOf) return sampleFor(doc, (s.oneOf ?? s.anyOf)[0], depth + 1);
  const t = Array.isArray(s.type) ? s.type[0] : s.type ?? (s.properties ? 'object' : s.items ? 'array' : 'string');
  switch (t) {
    case 'object': return Object.fromEntries(Object.entries<Obj>(s.properties ?? {}).map(([k, v]) => [k, sampleFor(doc, v, depth + 1)]));
    case 'array': return [sampleFor(doc, s.items, depth + 1)];
    case 'integer': return 0;
    case 'number': return 0;
    case 'boolean': return true;
    default: return s.format === 'date-time' ? '2026-01-01T00:00:00Z' : s.format === 'date' ? '2026-01-01' : s.format === 'uuid' ? '00000000-0000-0000-0000-000000000000' : s.format === 'email' ? 'user@example.com' : 'string';
  }
}

export function fromOpenApi(doc: Obj, picked: string[]): Imported {
  const server = String(doc.servers?.[0]?.url ?? 'https://example.com').replace(/\{(\w+)\}/g, (_m: string, v: string) => doc.servers?.[0]?.variables?.[v]?.default ?? v);
  const env: KV[] = [{ name: 'BASE_URL', value: server.replace(/\/$/, '') }];
  const secrets: Imported['secrets'] = [];
  const schemes = doc.components?.securitySchemes ?? {};
  const steps: HttpStep[] = [];
  for (const id of picked) {
    const [method, ...rest] = id.split(' ');
    const p = rest.join(' ');
    const item = doc.paths?.[p] ?? {};
    const op = item[method.toLowerCase()];
    if (!op) continue;
    const step = blankHttp('');
    step.method = method;
    step.name = op.operationId || op.summary || `${method} ${p}`;
    const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map((x: Obj) => deref(doc, x) ?? {});
    let urlPath = p;
    for (const prm of params) {
      const v = prm.example ?? sampleFor(doc, prm.schema);
      const name = String(prm.name ?? '');
      if (prm.in === 'path') { const e = envName(name.toUpperCase()); env.push({ name: e, value: String(v) }); urlPath = urlPath.replace(`{${name}}`, `{{${e}}}`); }
      else if (prm.in === 'query' && prm.required) step.query.push({ name, value: String(v) });
      else if (prm.in === 'header' && prm.required) step.headers.push({ name, value: String(v) });
    }
    step.url = `{{BASE_URL}}${urlPath}`;
    const rb = deref(doc, op.requestBody);
    const content = rb?.content ?? {};
    const ctype = Object.keys(content).find((c) => /json/i.test(c)) ?? Object.keys(content)[0];
    if (ctype) {
      const media = content[ctype] ?? {};
      const ex = media.example ?? (media.examples ? deref(doc, Object.values<Obj>(media.examples)[0])?.value : undefined) ?? sampleFor(doc, media.schema);
      if (/json/i.test(ctype)) step.body = { mode: 'json', text: JSON.stringify(ex, null, 2) };
      else if (/x-www-form-urlencoded/i.test(ctype) && ex && typeof ex === 'object') step.body = { mode: 'form', form: Object.entries(ex as Obj).map(([k, v]) => ({ name: k, value: String(v) })) };
      else step.body = { mode: 'raw', text: typeof ex === 'string' ? ex : JSON.stringify(ex), contentType: ctype };
    }
    const sec = (op.security ?? doc.security ?? [])[0];
    const schemeName = sec ? Object.keys(sec)[0] : undefined;
    const sch = schemeName ? deref(doc, schemes[schemeName]) : undefined;
    if (sch) step.auth = authFor(sch, secrets);
    const ok = Object.keys(op.responses ?? {}).find((c) => /^2\d\d$/.test(c));
    step.checks = [{ type: 'status', value: ok ?? '2xx' }];
    steps.push(step);
  }
  return { steps, env: dedupe(env), secrets: dedupeS(secrets), notes: [] };
}

function authFor(sch: Obj, secrets: Imported['secrets']): Auth {
  if (sch.type === 'http' && /bearer/i.test(sch.scheme)) { secrets.push({ name: 'TOKEN', value: '' }); return { type: 'bearer', secret: 'TOKEN' }; }
  if (sch.type === 'oauth2' || sch.type === 'openIdConnect') { secrets.push({ name: 'TOKEN', value: '' }); return { type: 'bearer', secret: 'TOKEN' }; }
  if (sch.type === 'http' && /basic/i.test(sch.scheme)) { secrets.push({ name: 'BASIC_PASSWORD', value: '' }); return { type: 'basic', username: '{{USERNAME}}', secret: 'BASIC_PASSWORD' }; }
  if (sch.type === 'apiKey' && (sch.in === 'header' || sch.in === 'query')) { secrets.push({ name: 'API_KEY', value: '' }); return { type: 'apikey', name: sch.name, in: sch.in, secret: 'API_KEY' }; }
  return { type: 'none' };
}

const dedupe = (kv: KV[]) => kv.filter((x, i) => kv.findIndex((y) => y.name === x.name) === i);
const dedupeS = (kv: Imported['secrets']) => kv.filter((x, i) => kv.findIndex((y) => y.name === x.name) === i);

/* ---------- Postman collection v2.1 ---------- */

const pmVars = (s: string) => String(s ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, v: string) => `{{${envName(v)}}}`);

export function fromPostman(text: string): Imported {
  const col = JSON.parse(text) as Obj;
  if (!col.item || !String(col.info?.schema ?? '').includes('collection')) throw new Error('This is not a Postman collection (v2.0 or v2.1).');
  const env: KV[] = (col.variable ?? []).map((v: Obj) => ({ name: envName(String(v.key)), value: String(v.value ?? '') }));
  const secrets: Imported['secrets'] = [];
  const notes: string[] = [];
  const steps: HttpStep[] = [];
  const walk = (items: Obj[], prefix: string, inherited?: Obj) => {
    for (const it of items) {
      if (Array.isArray(it.item)) { walk(it.item, prefix ? `${prefix} / ${it.name}` : it.name, it.auth ?? inherited); continue; }
      const r = it.request;
      if (!r) continue;
      const step = blankHttp('');
      step.name = prefix ? `${prefix} / ${it.name}` : String(it.name ?? 'Request');
      if (typeof r === 'string') { step.url = pmVars(r); steps.push(step); continue; }
      step.method = String(r.method ?? 'GET').toUpperCase();
      const u = r.url;
      if (typeof u === 'string') step.url = pmVars(u);
      else if (u) {
        step.url = pmVars(String(u.raw ?? '').split('?')[0]);
        for (const qp of u.query ?? []) if (!qp.disabled) step.query.push({ name: String(qp.key), value: pmVars(qp.value ?? '') });
        for (const pv of u.variable ?? []) step.url = step.url.replace(`:${pv.key}`, String(pv.value ?? ''));
      }
      for (const h of r.header ?? []) if (!h.disabled) step.headers.push({ name: String(h.key), value: pmVars(h.value ?? '') });
      const b = r.body;
      if (b?.mode === 'raw') {
        const lang = b.options?.raw?.language;
        step.body = lang === 'json' || /^\s*[[{]/.test(b.raw ?? '') ? { mode: 'json', text: pmVars(b.raw) } : { mode: 'raw', text: pmVars(b.raw), contentType: lang === 'xml' ? 'application/xml' : 'text/plain' };
      } else if (b?.mode === 'urlencoded') step.body = { mode: 'form', form: (b.urlencoded ?? []).filter((x: Obj) => !x.disabled).map((x: Obj) => ({ name: String(x.key), value: pmVars(x.value ?? '') })) };
      else if (b?.mode === 'formdata') { step.body = { mode: 'form', form: (b.formdata ?? []).filter((x: Obj) => !x.disabled && x.type !== 'file').map((x: Obj) => ({ name: String(x.key), value: pmVars(x.value ?? '') })) }; if ((b.formdata ?? []).some((x: Obj) => x.type === 'file')) notes.push(`${step.name}: file fields were left out.`); }
      else if (b?.mode === 'graphql') step.body = { mode: 'graphql', graphql: { query: pmVars(b.graphql?.query ?? ''), variables: pmVars(b.graphql?.variables || '{}') } };
      const auth = r.auth ?? inherited;
      if (auth?.type) {
        const get = (k: string) => { const arr = auth[auth.type]; return Array.isArray(arr) ? String(arr.find((x: Obj) => x.key === k)?.value ?? '') : ''; };
        if (auth.type === 'bearer') { step.auth = { type: 'bearer', secret: 'TOKEN' }; secrets.push({ name: 'TOKEN', value: /\{\{/.test(get('token')) ? '' : get('token') }); }
        else if (auth.type === 'basic') { step.auth = { type: 'basic', username: pmVars(get('username')), secret: 'BASIC_PASSWORD' }; secrets.push({ name: 'BASIC_PASSWORD', value: /\{\{/.test(get('password')) ? '' : get('password') }); }
        else if (auth.type === 'apikey') { step.auth = { type: 'apikey', name: get('key') || 'X-API-Key', in: get('in') === 'query' ? 'query' : 'header', secret: 'API_KEY' }; secrets.push({ name: 'API_KEY', value: /\{\{/.test(get('value')) ? '' : get('value') }); }
        else if (auth.type !== 'noauth') notes.push(`${step.name}: ${auth.type} auth is not converted.`);
      }
      steps.push(step);
    }
  };
  walk(col.item, '', col.auth);
  return { steps, env: dedupe(env), secrets: dedupeS(secrets), notes };
}

/* ---------- HAR ---------- */

const STATIC = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|woff2?|ttf|otf|eot|map|mp4|webm|mp3)(\?|$)/i;
const DROP_HEADERS = new Set(['content-length', 'host', 'connection', 'cookie', 'accept-encoding']);

export function fromHar(text: string, o: { skipStatic?: boolean; thinkTime?: boolean } = {}): Imported {
  const har = JSON.parse(text) as Obj;
  const entries: Obj[] = har?.log?.entries;
  if (!Array.isArray(entries)) throw new Error('This is not a HAR file (no log.entries).');
  const secrets: Imported['secrets'] = [];
  const steps: HttpStep[] = [];
  let prevEnd = NaN;
  for (const e of entries) {
    const r = e.request;
    if (!r?.url || !/^https?:/i.test(r.url)) continue;
    if (o.skipStatic !== false && (STATIC.test(r.url) || /^(image|font|text\/css)/.test(e.response?.content?.mimeType ?? ''))) continue;
    const step = blankHttp(String(r.url).split('#')[0]);
    step.method = String(r.method ?? 'GET').toUpperCase();
    try { const u = new URL(step.url); step.name = `${step.method} ${u.pathname}`; } catch { step.name = step.method; }
    for (const h of r.headers ?? []) {
      const n = String(h.name).toLowerCase();
      if (n.startsWith(':') || DROP_HEADERS.has(n)) continue;
      if (n === 'authorization') { step.headers.push({ name: 'Authorization', value: '{{AUTHORIZATION}}' }); secrets.push({ name: 'AUTHORIZATION', value: String(h.value) }); continue; }
      step.headers.push({ name: String(h.name), value: String(h.value) });
    }
    const pd = r.postData;
    if (pd?.text !== undefined) {
      const ct = String(pd.mimeType ?? '');
      step.body = /json/i.test(ct) ? { mode: 'json', text: prettyJson(pd.text) } : { mode: 'raw', text: String(pd.text), contentType: ct };
    }
    const status = Number(e.response?.status);
    step.checks = [{ type: 'status', value: status >= 100 ? String(status) : '2xx' }];
    const start = Date.parse(e.startedDateTime);
    if (o.thinkTime !== false && isFinite(prevEnd) && isFinite(start) && steps.length) {
      const gap = (start - prevEnd) / 1000;
      if (gap > 0.5) steps[steps.length - 1].think = { min: Math.round(gap * 10) / 10, max: Math.round(gap * 10) / 10 };
    }
    if (isFinite(start)) prevEnd = start + (Number(e.time) || 0);
    steps.push(step);
  }
  return { steps, env: [], secrets: dedupeS(secrets), notes: secrets.length ? ['Authorization headers became the secret AUTHORIZATION; cookies were dropped.'] : [] };
}

/* ---------- an existing k6 script ---------- */

/** A k6 script: its builder state when it has one, else null (open it as a custom script). */
export function fromK6Script(text: string): TestSpec | null {
  return readSpecFrom(text);
}

export function looksLikeK6(text: string): boolean {
  return /from\s+['"]k6(\/[\w/-]+)?['"]/.test(text) || /require\(\s*['"]k6(\/[\w/-]+)?['"]\s*\)/.test(text);
}
