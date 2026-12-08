/**
 * REST API Tester: reading other tools' files into the local collection.
 * OpenAPI 3.x / Swagger 2.0, HAR 1.2, Postman collections and environments, Insomnia exports and
 * cURL commands. Pure functions; nothing here keeps a secret value: literal credentials are dropped
 * and counted, {{variable}} references are kept.
 * The writers (Postman, OpenAPI, YAML) are in rest-import-export.ts and re-exported from here.
 */
import { load as yamlLoad } from 'js-yaml';
import {
  defaultState, emptyRow, isReference, isSensitiveName, paramsFromUrl, rid, splitSecrets, urlWithParams,
  type AuthMeta, type AuthType, type RequestState, type Row, type Secrets,
} from './rest-model';
import { fromPostman, parseCurl, type LocalCollection } from './rest-io';
import { importHttpClientExport } from './rest-migrate';
import { deref, exampleFor, listOperations, paramValue, parseSpec, serverUrl, type Operation } from '../apitools/openapi';

export { exportPostman, exportOpenApi, toYaml } from './rest-import-export';
import { readDevvyTestBlock } from './rest-import-export';

export type ImportFormat = 'openapi3' | 'swagger2' | 'postman-collection' | 'postman-environment' | 'insomnia' | 'har' | 'curl' | 'devvy-http' | 'unknown';
export interface ImportedVariable { key: string; value: string; secret?: boolean }
export interface ImportedEnvironment { name: string; vars: ImportedVariable[] }
export type OAuthGrant = 'client_credentials' | 'authorization_code' | 'device_code' | 'password' | 'refresh_token';
/** AuthMeta with the OAuth 2.0 fields the request model is gaining. */
export type ImportAuthMeta = AuthMeta & { grant?: OAuthGrant; authUrl?: string; deviceUrl?: string; issuer?: string; audience?: string; redirectUri?: string; usePkce?: boolean };
/** RequestState with the optional script, GraphQL and cookie fields. */
export type ImportRequest = RequestState & { preScript?: string; postScript?: string; graphqlOperation?: string; sendCookies?: boolean };
export interface ImportResult {
  format: ImportFormat; name: string; collection: LocalCollection; environments: ImportedEnvironment[];
  /** Secret values that were in the file and were dropped. */
  secrets: number;
  notes: string[];
  /**
   * By request id: the secret fields of the Auth tab that the source filled with a {{variable}}
   * reference (never a literal value). They can be placed in the in-memory secrets when the request is opened.
   */
  authRefs: Record<string, Partial<Secrets>>;
}
export interface ImportOptions {
  /** Keep the values of secret environment variables (default: they are emptied and counted). Use only when variables are stored safely. */
  keepSecretVariables?: boolean;
}

/* ---------------------------------------- shared helpers ---------------------------------------- */

const REF_G = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
/** The value is made of {{references}} only (no literal letters or digits). */
const pureRef = (v: string) => isReference(v) && !/[A-Za-z0-9]/.test(v.replace(REF_G, ''));
const literal = (v: unknown) => typeof v === 'string' && v !== '' && !pureRef(v);
const str = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const row = (key: string, value: string, extra: Partial<Row> = {}): Row => ({ id: rid(), key, value, enabled: true, ...extra });
const withBlank = (list: Row[]) => [...list, emptyRow()];
const SECRET_VAR = /(token|secret|passw|api[-_]?key|private[-_]?key|access[-_]?key|credential|session[-_]?id|cookie|authorization|bearer|jwt)/i;
const NOT_SECRET_VAR = /(url|uri|endpoint|path|type|expir\w*|ttl|name|scope|header|prefix)$/i;
/** A variable or JSON field whose name says it holds a credential. */
export const isSecretName = (name: string) => isSensitiveName(name) || (SECRET_VAR.test(name ?? '') && !NOT_SECRET_VAR.test(name ?? ''));
const varName = (name: string) => { const n = String(name).replace(/[^\w.-]/g, '_'); return /^[A-Za-z_]/.test(n) ? n : `_${n}`; };
const tryJson = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
const baseName = (filename?: string) => (filename ?? '').split(/[\\/]/).pop()?.replace(/\.(json|ya?ml|har|sh|txt|curl)$/i, '').replace(/\.postman_(collection|environment|globals)$/i, '') ?? '';

function addVar(vars: ImportedVariable[], key: string, value: string, secret?: boolean) {
  if (!key || vars.some((v) => v.key === key)) return;
  vars.push(secret ? { key, value, secret: true } : { key, value });
}
function addFolder(c: LocalCollection, byName: Map<string, string>, name: string): string {
  let id = byName.get(name);
  if (!id) { id = rid(); byName.set(name, id); c.folders.push({ id, name }); }
  return id;
}
/** Empty the values of secret variables unless the caller keeps them. Returns how many were emptied. */
function guardVariables(envs: ImportedEnvironment[], keep: boolean): number {
  let dropped = 0;
  for (const env of envs) {
    env.vars = env.vars.map((v) => {
      const secret = v.secret || (isSecretName(v.key) && literal(v.value));
      if (!secret) return v;
      if (keep || !literal(v.value)) return { ...v, secret: true };
      dropped++;
      return { key: v.key, value: '', secret: true };
    });
  }
  return dropped;
}
/** Blank the text values of credential fields in a JSON body. */
function scrubJson(v: any, count: { n: number }): any {
  if (Array.isArray(v)) return v.map((x) => scrubJson(x, count));
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => {
    if (typeof x === 'string' && isSecretName(k) && literal(x)) { count.n++; return [k, '']; }
    return [k, scrubJson(x, count)];
  }));
}
const decodeForm = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
const formRows = (text: string) => text.split('&').filter(Boolean).map((p) => { const eq = p.indexOf('='); return row(decodeForm(eq < 0 ? p : p.slice(0, eq)), eq < 0 ? '' : decodeForm(p.slice(eq + 1))); });
const dropHeader = (headers: Row[], name: string) => headers.filter((h) => h.key.toLowerCase() !== name);
/** Turn /:id segments into /{{id}}. Returns the names found. */
function colonSegments(url: string, names?: Set<string>): { url: string; found: string[] } {
  const found: string[] = [];
  const at = url.search(/[?#]/);
  const head = (at < 0 ? url : url.slice(0, at)).replace(/\/:([A-Za-z_]\w*)(?=\/|$)/g, (m, n: string) => { if (names && !names.has(n)) return m; found.push(n); return `/{{${n}}}`; });
  return { url: head + (at < 0 ? '' : url.slice(at)), found };
}

function readDocument(text: string): any {
  const src = (text ?? '').replace(/^﻿/, '').trim();
  if (!src) return undefined;
  if (src[0] === '{' || src[0] === '[') { const j = tryJson(src); if (j !== undefined) return j; }
  try { return yamlLoad(src); } catch { return undefined; }
}
const startsWithCurl = (text: string) => {
  const first = (text ?? '').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
  return !!first && /^(\$\s+)?curl(\.exe)?(\s|$)/i.test(first);
};

/* ---------------------------------------- format detection ---------------------------------------- */

function formatOf(doc: any): ImportFormat {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'unknown';
  if (/^3\./.test(String(doc.openapi ?? ''))) return 'openapi3';
  if (/^2\./.test(String(doc.swagger ?? ''))) return 'swagger2';
  if (doc.log && typeof doc.log === 'object' && Array.isArray(doc.log.entries)) return 'har';
  if ((doc._type === 'export' || doc.__export_format !== undefined) && Array.isArray(doc.resources)) return 'insomnia';
  if (typeof doc.type === 'string' && /insomnia\.rest\//.test(doc.type)) return 'insomnia';
  if (Array.isArray(doc.item) && (doc.info && typeof doc.info === 'object')) return 'postman-collection';
  if (doc.devvy === 'http-collections' && Array.isArray(doc.collections)) return 'devvy-http';
  if (Array.isArray(doc.values) && doc.values.every((v: any) => v && typeof v === 'object' && 'key' in v)) return 'postman-environment';
  return 'unknown';
}

/** What kind of file this is, judged by its content (JSON or YAML); the file name is only a hint for plain text. */
export function detectFormat(text: string, filename?: string): ImportFormat {
  if (!(text ?? '').trim()) return 'unknown';
  if (startsWithCurl(text)) return 'curl';
  const found = formatOf(readDocument(text));
  if (found !== 'unknown') return found;
  if (/\.(sh|bash|zsh|curl|txt|cmd|bat|ps1)$/i.test(filename ?? '') && /^\s*curl(\.exe)?\s/im.test(text)) return 'curl';
  return 'unknown';
}

/* ---------------------------------------- OpenAPI / Swagger ---------------------------------------- */

interface AuthPick { authType: AuthType; meta: Partial<ImportAuthMeta>; refs: Partial<Secrets>; vars: [string, boolean][]; header?: Row; note?: string }
const NO_AUTH: AuthPick = { authType: 'none', meta: {}, refs: {}, vars: [] };

function openApiAuth(spec: any, rawOp: any): AuthPick {
  const reqs = rawOp?.security ?? spec.security;
  if (!Array.isArray(reqs) || !reqs.length || reqs.some((r: any) => r && !Object.keys(r).length)) return NO_AUTH;
  const schemes = spec.components?.securitySchemes ?? spec.securityDefinitions ?? {};
  const names = Object.keys(reqs[0] ?? {});
  let other = '';
  for (const name of names) {
    const d = deref(spec, schemes[name]) ?? {};
    const scopes: string[] = Array.isArray(reqs[0][name]) ? reqs[0][name] : [];
    const type = String(d.type ?? ''); const scheme = String(d.scheme ?? '').toLowerCase();
    if (type === 'apiKey' && d.in === 'header' && /^authorization$/i.test(d.name ?? '') && /sigv4/i.test(String(d['x-amazon-apigateway-authtype'] ?? ''))) {
      return { authType: 'awsv4', meta: {}, refs: { awsAccessKey: '{{awsAccessKey}}', awsSecretKey: '{{awsSecretKey}}' }, vars: [['awsAccessKey', true], ['awsSecretKey', true]] };
    }
    if (type === 'http' && scheme === 'bearer') return { authType: 'bearer', meta: {}, refs: { token: '{{token}}' }, vars: [['token', true]] };
    if ((type === 'http' && scheme === 'basic') || type === 'basic') return { authType: 'basic', meta: { username: '{{username}}' }, refs: { password: '{{password}}' }, vars: [['username', false], ['password', true]] };
    if (type === 'apiKey' && (d.in === 'header' || d.in === 'query')) return { authType: 'apikey', meta: { keyName: String(d.name ?? 'X-API-Key'), keyIn: d.in }, refs: { apiKey: '{{apiKey}}' }, vars: [['apiKey', true]] };
    if (type === 'apiKey' && d.in === 'cookie') return { ...NO_AUTH, vars: [['apiKey', true]], header: row('Cookie', `${d.name ?? 'session'}={{apiKey}}`), note: `The security scheme "${name}" is an API key in a cookie: it was added as a Cookie header that uses {{apiKey}}.` };
    if (type === 'oauth2') {
      const meta: Partial<ImportAuthMeta> = { clientId: '{{clientId}}' };
      let note: string | undefined;
      let flow: any; let declared: Record<string, string> = {};
      if (d.flows && typeof d.flows === 'object') {
        const order: [string, OAuthGrant | null][] = [['clientCredentials', 'client_credentials'], ['authorizationCode', 'authorization_code'], ['password', 'password'], ['deviceAuthorization', 'device_code'], ['implicit', null]];
        const hit = order.find(([k]) => d.flows[k]);
        if (hit) { flow = d.flows[hit[0]]; if (hit[1]) meta.grant = hit[1]; else note = `The security scheme "${name}" uses the OAuth 2.0 implicit flow, which is not supported: paste an access token in the Auth tab.`; }
        if (flow?.deviceAuthorizationUrl) meta.deviceUrl = String(flow.deviceAuthorizationUrl);
      } else {
        flow = d;
        const grants: Record<string, OAuthGrant> = { application: 'client_credentials', accessCode: 'authorization_code', password: 'password' };
        if (grants[d.flow]) meta.grant = grants[d.flow]; else note = `The security scheme "${name}" uses the OAuth 2.0 ${d.flow ?? 'implicit'} flow, which is not supported: paste an access token in the Auth tab.`;
      }
      declared = flow?.scopes && typeof flow.scopes === 'object' ? flow.scopes : {};
      if (flow?.tokenUrl) meta.tokenUrl = String(flow.tokenUrl);
      if (flow?.authorizationUrl) meta.authUrl = String(flow.authorizationUrl);
      meta.scope = (scopes.length ? scopes : Object.keys(declared)).join(' ');
      return { authType: 'oauth2', meta, refs: { clientSecret: '{{clientSecret}}' }, vars: [['clientId', false], ['clientSecret', true]], note };
    }
    if (type === 'openIdConnect') {
      const issuer = String(d.openIdConnectUrl ?? '').replace(/\/\.well-known\/openid-configuration\/?$/, '');
      return { authType: 'oauth2', meta: { clientId: '{{clientId}}', issuer, scope: scopes.join(' ') }, refs: { clientSecret: '{{clientSecret}}' }, vars: [['clientId', false], ['clientSecret', true]], note: `The security scheme "${name}" is OpenID Connect: the issuer was copied; the token address is not in the specification.` };
    }
    other = other || `The security scheme "${name}" (${type === 'http' ? `http ${scheme}` : type || 'unknown type'}) has no matching Auth type and was not set.`;
  }
  return { ...NO_AUTH, note: other || undefined };
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function toXml(v: any, tag: string, pad = ''): string {
  const t = tag.replace(/[^\w.-]/g, '_') || 'item';
  if (Array.isArray(v)) return v.map((x) => toXml(x, t, pad)).join('\n');
  if (v && typeof v === 'object') return `${pad}<${t}>\n${Object.entries(v).map(([k, x]) => toXml(x, k, `${pad}  `)).join('\n')}\n${pad}</${t}>`;
  return `${pad}<${t}>${xmlEsc(str(v))}</${t}>`;
}

function importOpenApi(text: string): ImportResult {
  const parsed = parseSpec(text);
  const spec = parsed.spec;
  const ops: Operation[] = listOperations(spec);
  if (!ops.length) throw new Error('The specification has no operations under "paths", so there is nothing to import.');
  const notes: string[] = [];
  const collection: LocalCollection = { folders: [], requests: [] };
  const folders = new Map<string, string>();
  const vars: ImportedVariable[] = [];
  const authRefs: Record<string, Partial<Secrets>> = {};
  const authNotes = new Set<string>();
  const base = serverUrl(spec);
  addVar(vars, 'baseUrl', base);
  if (!base) notes.push('The specification names no server: set the "baseUrl" variable before sending.');
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) notes.push(`The server address "${base}" is relative: put the full address in the "baseUrl" variable.`);
  const serverCount = spec.swagger ? (spec.schemes?.length ?? 1) : (spec.servers?.length ?? 0);
  if (serverCount > 1) notes.push(`The specification lists ${serverCount} servers; "baseUrl" is the first.`);
  let cookieParams = 0; let binaryBodies = 0;

  for (const op of ops) {
    const rawOp = deref(spec, spec.paths?.[op.path])?.[op.method.toLowerCase()] ?? {};
    const s = defaultState() as ImportRequest;
    s.name = op.summary || (typeof rawOp.operationId === 'string' && rawOp.operationId) || `${op.method} ${op.path}`;
    s.method = op.method;
    const params: Row[] = []; let headers: Row[] = [];
    for (const p of op.parameters) {
      const value = paramValue(spec, p);
      if (p.in === 'path') addVar(vars, varName(p.name), str(value));
      else if (p.in === 'cookie') cookieParams++;
      else if (p.in === 'header' && /^(accept|content-type|authorization)$/i.test(p.name)) continue;
      else {
        const target = p.in === 'query' ? params : headers;
        if (isSensitiveName(p.name)) { addVar(vars, varName(p.name), '', true); target.push(row(p.name, `{{${varName(p.name)}}}`, { enabled: p.required })); }
        else if (Array.isArray(value) && p.in === 'query') (value.length ? value : ['']).forEach((x) => target.push(row(p.name, str(x), { enabled: p.required })));
        else target.push(row(p.name, Array.isArray(value) ? value.map(str).join(',') : str(value), { enabled: p.required }));
      }
    }
    const path = op.path.replace(/\{([^}]+)\}/g, (_m, n: string) => `{{${varName(n)}}}`);
    s.url = urlWithParams(`{{baseUrl}}${path.startsWith('/') ? '' : '/'}${path}`, params);
    s.params = withBlank(params);

    const b = op.bodies.find((x) => /json/i.test(x.contentType)) ?? op.bodies.find((x) => /x-www-form-urlencoded/i.test(x.contentType)) ?? op.bodies.find((x) => /multipart\//i.test(x.contentType)) ?? op.bodies[0];
    if (!b) s.bodyType = 'none';
    else {
      const schema = deref(spec, b.schema) ?? {};
      const example = b.example !== undefined ? b.example : exampleFor(spec, b.schema, { direction: 'request' });
      const ct = b.contentType.toLowerCase();
      const fields = (): [string, any][] => (example && typeof example === 'object' && !Array.isArray(example) ? Object.entries(example) : []);
      if (/json/.test(ct)) { s.bodyType = 'json'; s.bodyContent = typeof example === 'string' ? example : JSON.stringify(example ?? {}, null, 2); }
      else if (/x-www-form-urlencoded/.test(ct)) { s.bodyType = 'form'; s.form = withBlank(fields().map(([k, v]) => row(k, str(v)))); }
      else if (/multipart\//.test(ct)) {
        s.bodyType = 'multipart';
        s.multipart = withBlank(fields().map(([k, v]) => {
          const prop = deref(spec, schema.properties?.[k]) ?? {};
          const file = prop.format === 'binary' || prop.format === 'byte' || prop.type === 'file';
          return file ? row(k, '', { kind: 'file' }) : row(k, str(v), { kind: 'text' });
        }));
      } else if (/xml/.test(ct)) {
        s.bodyType = 'xml';
        const root = schema.xml?.name ?? (typeof b.schema?.$ref === 'string' ? b.schema.$ref.split('/').pop() : '') ?? 'root';
        s.bodyContent = typeof example === 'string' ? example : toXml(example ?? {}, root || 'root');
        if (ct !== 'application/xml') headers.push(row('Content-Type', b.contentType));
      } else if (schema.format === 'binary' || /octet-stream|^(image|audio|video)\//.test(ct)) {
        s.bodyType = 'binary'; binaryBodies++;
        headers.push(row('Content-Type', b.contentType));
      } else {
        s.bodyType = 'text'; s.bodyContent = typeof example === 'string' ? example : example === undefined ? '' : JSON.stringify(example, null, 2);
        if (ct !== 'text/plain') headers.push(row('Content-Type', b.contentType));
      }
    }
    const ok = op.responses.find((r) => /^2/.test(r.status));
    const accept = op.responses.find((r) => /^2/.test(r.status) && r.contentType)?.contentType;
    if (accept) headers.push(row('Accept', accept));
    if (ok) s.tests = [{ id: rid(), type: 'status', target: '', expected: /^\d{3}$/.test(ok.status) ? ok.status : ok.status.toLowerCase(), enabled: true }];

    const auth = openApiAuth(spec, rawOp);
    s.authType = auth.authType;
    s.authMeta = { ...s.authMeta, ...auth.meta } as AuthMeta;
    auth.vars.forEach(([k, secret]) => addVar(vars, k, '', secret));
    if (auth.header) headers = [...headers, auth.header];
    if (auth.note) authNotes.add(auth.note);
    s.headers = withBlank(headers);

    const id = rid();
    if (Object.keys(auth.refs).length) authRefs[id] = auth.refs;
    collection.requests.push({ id, folderId: addFolder(collection, folders, String(op.tags[0] ?? 'General')), name: s.name, request: s });
  }
  notes.unshift(`Imported ${plural(ops.length, 'operation')} in ${plural(collection.folders.length, 'folder')} from ${spec.swagger ? 'Swagger 2.0' : `OpenAPI ${parsed.version}`}.`);
  notes.push(...authNotes);
  if (Object.keys(authRefs).length) notes.push('Credentials are variable references such as {{token}}: give them values in the environment.');
  if (cookieParams) notes.push(`${plural(cookieParams, 'cookie parameter')} ${cookieParams === 1 ? 'was' : 'were'} not imported.`);
  if (binaryBodies) notes.push(`${plural(binaryBodies, 'operation')} ${binaryBodies === 1 ? 'sends' : 'send'} a file as the body: choose the file in the Body tab.`);
  return { format: spec.swagger ? 'swagger2' : 'openapi3', name: parsed.title, collection, environments: [{ name: parsed.title, vars }], secrets: 0, notes, authRefs };
}

/* ---------------------------------------- HAR ---------------------------------------- */

const HAR_DROP = /^(content-length|host|connection|accept-encoding|keep-alive|transfer-encoding|te|upgrade|proxy-connection|trailer)$/i;

function importHar(doc: any, filename?: string): ImportResult {
  const entries: any[] = doc.log.entries;
  const pages = new Map<string, string>((Array.isArray(doc.log.pages) ? doc.log.pages : []).filter((p: any) => p?.id).map((p: any) => [String(p.id), String(p.title || p.id)]));
  const collection: LocalCollection = { folders: [], requests: [] };
  const folders = new Map<string, string>();
  const notes: string[] = [];
  let secrets = 0; let skipped = 0; let binary = 0;
  for (const e of entries) {
    const q = e?.request;
    let u: URL | null = null;
    try { u = q && typeof q.url === 'string' && /^https?:\/\//i.test(q.url) ? new URL(q.url) : null; } catch { u = null; }
    if (!u) { skipped++; continue; }
    const s = defaultState();
    s.method = String(q.method ?? 'GET').toUpperCase();
    s.name = `${s.method} ${u.pathname}`;
    s.url = q.url; s.params = paramsFromUrl(q.url);
    let headers: Row[] = []; let sawCookie = false;
    for (const h of Array.isArray(q.headers) ? q.headers : []) {
      const name = String(h?.name ?? '').trim(); const value = String(h?.value ?? '');
      if (!name || name.startsWith(':') || HAR_DROP.test(name) || /^sec-(fetch|ch)-/i.test(name)) continue;
      if (/^cookie$/i.test(name)) { sawCookie = true; if (value) secrets++; continue; }
      if (/^proxy-authorization$/i.test(name)) { if (value) secrets++; continue; }
      if (/^authorization$/i.test(name)) {
        if (value) secrets++;
        const basic = value.match(/^Basic\s+(.+)$/i);
        if (/^Bearer\s+/i.test(value)) s.authType = 'bearer';
        else if (basic) { try { s.authMeta.username = atob(basic[1]).split(':')[0]; s.authType = 'basic'; } catch { /* dropped */ } }
        continue;
      }
      headers.push(row(name, value));
    }
    if (!sawCookie && Array.isArray(q.cookies) && q.cookies.length) secrets++;

    const pd = q.postData;
    const mime = String(pd?.mimeType ?? headers.find((h) => h.key.toLowerCase() === 'content-type')?.value ?? '').toLowerCase();
    let text = typeof pd?.text === 'string' ? pd.text : '';
    if (pd?.encoding === 'base64' && text) {
      if (/json|xml|text\/|urlencoded|graphql|javascript/.test(mime)) { try { text = new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))); } catch { text = ''; } }
      else { text = ''; binary++; }
    }
    const hasParams = Array.isArray(pd?.params) && pd.params.length > 0;
    if (!pd || (!text && !hasParams)) s.bodyType = 'none';
    else if (/multipart\//.test(mime)) {
      s.bodyType = 'multipart';
      s.multipart = withBlank((hasParams ? pd.params : []).filter((p: any) => p?.name != null).map((p: any) => (p.fileName ? row(String(p.name), '', { kind: 'file', fileName: String(p.fileName).split(/[\\/]/).pop(), contentType: p.contentType ? String(p.contentType) : undefined }) : row(String(p.name), String(p.value ?? ''), { kind: 'text' }))));
      if (!hasParams) notes.push(`"${s.name}": the multipart body has no field list in the file, so its fields were not imported.`);
      headers = dropHeader(headers, 'content-type');
    } else if (/x-www-form-urlencoded/.test(mime)) {
      s.bodyType = 'form';
      s.form = withBlank(hasParams ? pd.params.filter((p: any) => p?.name != null).map((p: any) => row(decodeForm(String(p.name)), decodeForm(String(p.value ?? '')))) : formRows(text));
      headers = dropHeader(headers, 'content-type');
    } else {
      const json = /json/.test(mime) || /^\s*[[{]/.test(text) ? tryJson(text) : undefined;
      if (json !== undefined && json !== null && typeof json === 'object') {
        const count = { n: 0 };
        const clean = scrubJson(json, count);
        secrets += count.n;
        if (!Array.isArray(clean) && typeof clean.query === 'string' && /graphql/i.test(`${q.url} ${mime}`)) {
          s.bodyType = 'graphql'; s.graphqlQuery = clean.query; s.graphqlVariables = JSON.stringify(clean.variables ?? {}, null, 2);
          if (typeof clean.operationName === 'string' && clean.operationName) (s as ImportRequest).graphqlOperation = clean.operationName;
        } else { s.bodyType = 'json'; s.bodyContent = JSON.stringify(clean, null, 2); }
        if (/^application\/json\s*(;.*)?$/.test(mime) || s.bodyType === 'graphql') headers = dropHeader(headers, 'content-type');
      } else if (/xml/.test(mime)) { s.bodyType = 'xml'; s.bodyContent = text; }
      else { s.bodyType = 'text'; s.bodyContent = text; }
    }
    s.headers = withBlank(headers);
    const { stored, rowSecrets } = splitSecrets(s);
    secrets += Object.keys(rowSecrets).length;
    collection.requests.push({ id: rid(), folderId: addFolder(collection, folders, pages.get(String(e.pageref ?? '')) ?? u.host), name: s.name, request: stored });
  }
  if (!collection.requests.length) throw new Error('The HAR file has no http or https requests to import.');
  notes.unshift(`Imported ${plural(collection.requests.length, 'request')} from the HAR file. Responses and timings are not imported.`);
  if (skipped) notes.push(`${plural(skipped, 'entry', 'entries')} without an http or https address ${skipped === 1 ? 'was' : 'were'} skipped.`);
  if (binary) notes.push(`${plural(binary, 'binary body', 'binary bodies')} ${binary === 1 ? 'was' : 'were'} not imported.`);
  return { format: 'har', name: baseName(filename) || 'HAR import', collection, environments: [], secrets, notes, authRefs: {} };
}

/* ---------------------------------------- Postman ---------------------------------------- */

const pmGet = (list: any, key: string): string => (Array.isArray(list) ? str(list.find((x: any) => x?.key === key)?.value) : str(list?.[key]));
function pmScripts(events: any): { pre: string; post: string } {
  const out = { pre: [] as string[], post: [] as string[] };
  for (const ev of Array.isArray(events) ? events : []) {
    if (ev?.disabled) continue;
    const exec = ev?.script?.exec;
    const src = Array.isArray(exec) ? exec.join('\n') : typeof exec === 'string' ? exec : '';
    if (!src.trim()) continue;
    if (ev.listen === 'prerequest') out.pre.push(src); else if (ev.listen === 'test') out.post.push(src);
  }
  return { pre: out.pre.join('\n\n'), post: out.post.join('\n\n') };
}
/** The {{reference}} values of a Postman auth block, by the secret field they belong in. */
function pmAuthRefs(a: any): Partial<Secrets> {
  const out: Partial<Secrets> = {};
  if (!a?.type) return out;
  const set = (field: Exclude<keyof Secrets, 'rows' | 'tokenExpiresAt'>, key: string) => { const v = pmGet(a[a.type], key); if (v && pureRef(v)) out[field] = v; };
  if (a.type === 'bearer') set('token', 'token');
  if (a.type === 'basic') set('password', 'password');
  if (a.type === 'apikey') set('apiKey', 'value');
  if (a.type === 'oauth2') { set('clientSecret', 'clientSecret'); set('accessToken', 'accessToken'); }
  if (a.type === 'awsv4') { set('awsAccessKey', 'accessKey'); set('awsSecretKey', 'secretKey'); set('awsSessionToken', 'sessionToken'); }
  return out;
}
function pmOAuthExtras(a: any, meta: ImportAuthMeta, notes: Set<string>) {
  if (a?.type !== 'oauth2') return;
  const g = pmGet(a.oauth2, 'grant_type');
  const map: Record<string, OAuthGrant> = { authorization_code: 'authorization_code', authorization_code_with_pkce: 'authorization_code', client_credentials: 'client_credentials', password_credentials: 'password', password: 'password', device_code: 'device_code', refresh_token: 'refresh_token' };
  if (map[g]) meta.grant = map[g];
  else if (g === 'implicit') notes.add('A request uses the OAuth 2.0 implicit flow, which is not supported: paste an access token in the Auth tab.');
  if (g === 'authorization_code_with_pkce') meta.usePkce = true;
  const copy = (field: 'authUrl' | 'redirectUri' | 'audience' | 'issuer' | 'deviceUrl', ...keys: string[]) => { for (const k of keys) { const v = pmGet(a.oauth2, k); if (v) { meta[field] = v; return; } } };
  copy('authUrl', 'authUrl'); copy('redirectUri', 'redirect_uri', 'redirectUri'); copy('audience', 'audience'); copy('issuer', 'issuer'); copy('deviceUrl', 'deviceUrl');
}

/**
 * fromPostman counts an auth block as one dropped secret when any key containing "token" has a value,
 * which also matches addresses such as accessTokenUrl. True when that count was for a non-secret field only.
 */
function pmFalseSecret(a: any): boolean {
  const list = a?.type && Array.isArray(a[a.type]) ? a[a.type] : null;
  if (!list) return false;
  const counted = (x: any) => /token|password|secret|value|accessKey/i.test(x?.key) && x.value && !/\{\{.+\}\}/.test(String(x.value));
  const real = (x: any) => /^(token|password|value|clientSecret|accessKey|secretKey|sessionToken|accessToken|refreshToken|consumerSecret|tokenSecret)$/.test(String(x?.key));
  return list.some(counted) && !list.some((x: any) => counted(x) && real(x));
}

function importPostmanCollection(doc: any): ImportResult {
  const { collection, name, skippedSecrets } = fromPostman(doc);
  let secrets = skippedSecrets;
  const notes: string[] = []; const noteSet = new Set<string>();
  const authRefs: Record<string, Partial<Secrets>> = {};
  const vars: ImportedVariable[] = [];
  for (const v of Array.isArray(doc.variable) ? doc.variable : []) {
    if (v?.key == null || v.disabled) continue;
    addVar(vars, String(v.key), str(v.value), v.type === 'secret');
  }
  type Level = { label: string; pre: string; post: string; auth: any };
  const inherited = new Map<any, RequestState>();
  let at = 0; let examples = 0; let pathValues = 0;
  // The same walk as fromPostman, so the n-th request found here is the n-th it returned.
  const walk = (items: any[], chain: Level[], prefix: string) => {
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      if (Array.isArray(it.item)) {
        const label = `${prefix}${it.name ?? 'Folder'}`;
        walk(it.item, [...chain, { label: `folder "${label}"`, ...pmScripts(it.event), auth: it.auth }], `${label} / `);
      } else if (it.request) {
        const saved = collection.requests[at++];
        if (!saved) continue;
        const s = saved.request as ImportRequest;
        const own = pmScripts(it.event);
        const join = (kind: 'pre' | 'post') => [...chain.filter((l) => l[kind]).map((l) => `// From the ${l.label}\n${l[kind]}`), own[kind]].filter(Boolean).join('\n\n');
        const pre = join('pre'); let post = join('post');
        // A collection exported from here carries the Tests tab and Extract rules in its test script.
        const devvy = readDevvyTestBlock(post);
        if (devvy) { post = devvy.script; s.tests = devvy.tests; s.extract = devvy.extract; }
        if (pre) s.preScript = pre;
        if (post) s.postScript = post;
        if (Array.isArray(it.response)) examples += it.response.length;
        const req = typeof it.request === 'object' ? it.request : {};
        let auth = req.auth;
        if (pmFalseSecret(auth)) secrets--;
        if (!auth) {
          auth = [...chain].reverse().find((l) => l.auth)?.auth;
          if (auth && auth.type !== 'noauth') {
            let hit = inherited.get(auth);
            if (!hit) {
              const one = fromPostman({ item: [{ name: 'auth', request: { method: 'GET', url: '', auth } }] });
              hit = one.collection.requests[0].request;
              secrets += one.skippedSecrets - (pmFalseSecret(auth) ? 1 : 0);
              inherited.set(auth, hit);
            }
            s.authType = hit.authType; s.authMeta = { ...hit.authMeta };
          }
        }
        if (auth?.type) {
          pmOAuthExtras(auth, s.authMeta as ImportAuthMeta, noteSet);
          const refs = pmAuthRefs(auth);
          if (Object.keys(refs).length) authRefs[saved.id] = refs;
          if (!['noauth', 'bearer', 'basic', 'apikey', 'oauth2', 'awsv4'].includes(auth.type)) noteSet.add(`The "${auth.type}" authorisation type is not supported and was not set.`);
        }
        const declared = Array.isArray(req.url?.variable) ? req.url.variable.filter((v: any) => v?.key != null) : [];
        if (declared.length) {
          const swapped = colonSegments(s.url, new Set(declared.map((v: any) => String(v.key))));
          s.url = swapped.url;
          for (const n of swapped.found) { addVar(vars, n, str(declared.find((v: any) => String(v.key) === n)?.value)); pathValues++; }
        }
        const ppb = it.protocolProfileBehavior;
        if (ppb?.followRedirects === false) s.options = { ...s.options, follow: false };
        if (ppb?.strictSSL === false) s.options = { ...s.options, verifyTls: false };
        const op = typeof req.body?.graphql?.operationName === 'string' ? req.body.graphql.operationName : '';
        if (op) s.graphqlOperation = op;
      }
    }
  };
  walk(doc.item, [{ label: `collection "${name}"`, ...pmScripts(doc.event), auth: doc.auth }], '');
  notes.push(`Imported ${plural(collection.requests.length, 'request')} in ${plural(collection.folders.length, 'folder')} from the Postman collection.`);
  if (pathValues) notes.push('Path variables written as :name are now {{name}}; their values are in the collection variables.');
  if (examples) notes.push(`${plural(examples, 'saved example response')} ${examples === 1 ? 'was' : 'were'} not imported.`);
  notes.push(...noteSet);
  return { format: 'postman-collection', name, collection, environments: vars.length ? [{ name: `${name} variables`, vars }] : [], secrets, notes, authRefs };
}

function importPostmanEnvironment(doc: any, filename?: string): ImportResult {
  const globals = doc._postman_variable_scope === 'globals';
  const name = String(doc.name || (globals ? 'Globals' : baseName(filename) || 'Imported environment'));
  const vars: ImportedVariable[] = []; let off = 0;
  for (const v of doc.values) {
    if (v?.key == null || v.key === '') continue;
    if (v.enabled === false) { off++; continue; }
    addVar(vars, String(v.key), str(v.value), v.type === 'secret');
  }
  const notes = [`Imported ${plural(vars.length, 'variable')} from the Postman ${globals ? 'globals' : 'environment'} "${name}".`];
  if (off) notes.push(`${plural(off, 'disabled variable')} ${off === 1 ? 'was' : 'were'} skipped.`);
  return { format: 'postman-environment', name, collection: { folders: [], requests: [] }, environments: [{ name, vars }], secrets: 0, notes, authRefs: {} };
}

/* ---------------------------------------- Insomnia ---------------------------------------- */

/** Insomnia template tags to {{name}}: {{ _.name }}, {{ _['name'] }} and {{ name }}. */
const tpl = (v: unknown): string => str(v)
  .replace(/\{\{\s*_\[\s*['"]([^'"]+)['"]\s*\]\s*\}\}/g, (_m, n: string) => `{{${varName(n)}}}`)
  .replace(/\{\{\s*(?:_\.)?([A-Za-z_][\w.-]*)\s*\}\}/g, '{{$1}}');

function flattenData(data: any, prefix: string, out: ImportedVariable[]) {
  for (const [k, v] of Object.entries(data && typeof data === 'object' ? data : {})) {
    const key = `${prefix}${k}`;
    if (v && typeof v === 'object' && !Array.isArray(v)) flattenData(v, `${key}.`, out);
    else addVar(out, key, tpl(v));
  }
}

/** Insomnia v5 (YAML, nested) rewritten as the flat v4 resource list. */
function insomniaV5Resources(doc: any): any[] {
  if (!Array.isArray(doc.collection)) throw new Error(`This Insomnia file (${doc.type}) holds no request collection. In Insomnia, export the collection as Insomnia v4 (JSON) and import that file.`);
  const resources: any[] = [{ _id: 'wrk_1', _type: 'workspace', name: doc.name ?? 'Insomnia collection' }];
  let n = 0;
  const walk = (items: any[], parentId: string) => {
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      const _id = String(it.meta?.id ?? `v5_${n++}`);
      const common = { _id, parentId, name: it.name, metaSortKey: it.meta?.sortKey };
      if (Array.isArray(it.children)) {
        resources.push({ ...common, _type: 'request_group', environment: it.environment, authentication: it.authentication });
        walk(it.children, _id);
      } else if (typeof it.url === 'string' && typeof it.method === 'string') {
        resources.push({ ...common, _type: 'request', url: it.url, method: it.method, headers: it.headers, parameters: it.parameters, pathParameters: it.pathParameters, body: it.body, authentication: it.authentication, preRequestScript: it.scripts?.preRequest, afterResponseScript: it.scripts?.afterResponse });
      } else resources.push({ ...common, _type: it.url !== undefined ? 'other_request' : 'unknown' });
    }
  };
  walk(doc.collection, 'wrk_1');
  const env = doc.environments;
  if (env && typeof env === 'object') {
    resources.push({ _id: 'env_base', _type: 'environment', parentId: 'wrk_1', name: env.name ?? 'Base Environment', data: env.data });
    (Array.isArray(env.subEnvironments) ? env.subEnvironments : []).forEach((sub: any, i: number) => resources.push({ _id: `env_sub_${i}`, _type: 'environment', parentId: 'env_base', name: sub?.name ?? `Environment ${i + 1}`, data: sub?.data }));
  }
  if (Array.isArray(doc.cookieJar?.cookies) && doc.cookieJar.cookies.length) resources.push({ _id: 'jar_1', _type: 'cookie_jar', parentId: 'wrk_1', cookies: doc.cookieJar.cookies });
  return resources;
}

function importInsomnia(doc: any): ImportResult {
  let resources: any[];
  if (typeof doc.type === 'string') {
    if (!/\/5\./.test(doc.type)) throw new Error(`This Insomnia format (${doc.type}) is not supported. In Insomnia, export as Insomnia v4 (JSON) and import that file.`);
    resources = insomniaV5Resources(doc);
  } else {
    if (Number(doc.__export_format) !== 4) throw new Error(`This is an Insomnia export in format ${doc.__export_format ?? 'unknown'}. In Insomnia, export as Insomnia v4 (JSON) and import that file.`);
    resources = doc.resources.filter((r: any) => r && typeof r === 'object');
  }
  const byId = new Map<string, any>(resources.map((r) => [String(r._id), r]));
  const workspaces = resources.filter((r) => r._type === 'workspace');
  const name = String(workspaces[0]?.name ?? 'Insomnia import');
  const order = new Map(resources.map((r, i) => [r, i]));
  const sorted = (list: any[]) => [...list].sort((a, b) => (typeof a.metaSortKey === 'number' && typeof b.metaSortKey === 'number' && a.metaSortKey !== b.metaSortKey ? a.metaSortKey - b.metaSortKey : (order.get(a) ?? 0) - (order.get(b) ?? 0)));
  const childrenOf = (id: string | null) => sorted(resources.filter((r) => (id === null ? (!r.parentId || !byId.has(String(r.parentId))) && r._type !== 'workspace' : String(r.parentId) === id)));

  const collection: LocalCollection = { folders: [], requests: [] };
  const folders = new Map<string, string>();
  const notes: string[] = []; const noteSet = new Set<string>();
  const authRefs: Record<string, Partial<Secrets>> = {};
  const pathVars: ImportedVariable[] = [];
  let secrets = 0; let tags = 0; let folderEnvs = 0; let scripts = 0;
  const other = new Map<string, number>();
  const countedAuth = new Set<any>();

  const convertAuth = (a: any, s: ImportRequest): Partial<Secrets> => {
    const refs: Partial<Secrets> = {};
    if (!a || typeof a !== 'object' || !a.type || a.disabled) return refs;
    const meta = s.authMeta as ImportAuthMeta;
    const first = !countedAuth.has(a); countedAuth.add(a);
    const secret = (field: Exclude<keyof Secrets, 'rows' | 'tokenExpiresAt'>, raw: unknown) => { const v = tpl(raw); if (!v) return; if (pureRef(v)) refs[field] = v; else if (first) secrets++; };
    switch (a.type) {
      case 'bearer': s.authType = 'bearer'; secret('token', a.token); if (a.prefix && a.prefix !== 'Bearer') noteSet.add(`A bearer token with the prefix "${a.prefix}" was imported as a plain Bearer token.`); break;
      case 'basic': s.authType = 'basic'; meta.username = tpl(a.username); secret('password', a.password); break;
      case 'apikey':
        if (a.addTo === 'cookie') { noteSet.add('An API key sent as a cookie was not set: add a Cookie header that uses a variable.'); if (first && literal(tpl(a.value))) secrets++; break; }
        s.authType = 'apikey'; meta.keyName = tpl(a.key) || 'X-API-Key'; meta.keyIn = /query/i.test(String(a.addTo ?? '')) ? 'query' : 'header'; secret('apiKey', a.value); break;
      case 'oauth2': {
        s.authType = 'oauth2';
        const grants: Record<string, OAuthGrant> = { authorization_code: 'authorization_code', client_credentials: 'client_credentials', password: 'password', refresh_token: 'refresh_token', device_code: 'device_code' };
        if (grants[a.grantType]) meta.grant = grants[a.grantType];
        else if (a.grantType) noteSet.add(`The OAuth 2.0 "${a.grantType}" grant is not supported: paste an access token in the Auth tab.`);
        meta.tokenUrl = tpl(a.accessTokenUrl); meta.clientId = tpl(a.clientId); meta.scope = tpl(a.scope);
        meta.clientAuth = a.credentialsInBody === true || a.credentialsInBody === 'true' ? 'body' : 'basic';
        if (a.authorizationUrl) meta.authUrl = tpl(a.authorizationUrl);
        if (a.redirectUrl) meta.redirectUri = tpl(a.redirectUrl);
        if (a.audience) meta.audience = tpl(a.audience);
        if (a.usePkce !== undefined) meta.usePkce = a.usePkce === true || a.usePkce === 'true';
        if (a.username) meta.username = tpl(a.username);
        secret('clientSecret', a.clientSecret); secret('password', a.password); secret('accessToken', a.accessToken);
        if (first && literal(tpl(a.refreshToken))) secrets++;
        break;
      }
      case 'iam':
        s.authType = 'awsv4'; meta.awsRegion = tpl(a.region) || 'us-east-1'; meta.awsService = tpl(a.service) || 'execute-api';
        secret('awsAccessKey', a.accessKeyId); secret('awsSecretKey', a.secretAccessKey); secret('awsSessionToken', a.sessionToken); break;
      case 'none': break;
      default: noteSet.add(`The "${a.type}" authentication type is not supported and was not set.`);
    }
    return refs;
  };

  const convertRequest = (r: any, folderId: string | null, inheritedAuth: any) => {
    const s = defaultState() as ImportRequest;
    s.name = String(r.name ?? ''); s.method = String(r.method ?? 'GET').toUpperCase();
    const raw = tpl(r.url);
    const fromUrl = paramsFromUrl(raw).filter((p) => p.key || p.value);
    const listed = (Array.isArray(r.parameters) ? r.parameters : []).filter((p: any) => p?.name).map((p: any) => row(tpl(p.name), tpl(p.value), { enabled: !p.disabled }));
    s.params = withBlank([...fromUrl, ...listed]);
    const declared = (Array.isArray(r.pathParameters) ? r.pathParameters : []).filter((p: any) => p?.name);
    let url = urlWithParams(raw, s.params);
    if (declared.length) {
      const swapped = colonSegments(url, new Set(declared.map((p: any) => String(p.name))));
      url = swapped.url;
      for (const n of swapped.found) addVar(pathVars, n, tpl(declared.find((p: any) => String(p.name) === n)?.value));
    }
    s.url = url;
    let headers: Row[] = (Array.isArray(r.headers) ? r.headers : []).filter((h: any) => h?.name).map((h: any) => row(tpl(h.name), tpl(h.value), { enabled: !h.disabled }));
    const body = r.body ?? {};
    const mime = String(body.mimeType ?? '').toLowerCase();
    const text = tpl(body.text);
    const list = (Array.isArray(body.params) ? body.params : []).filter((p: any) => p?.name != null);
    if (/x-www-form-urlencoded/.test(mime)) { s.bodyType = 'form'; s.form = withBlank(list.map((p: any) => row(tpl(p.name), tpl(p.value), { enabled: !p.disabled }))); headers = dropHeader(headers, 'content-type'); }
    else if (/multipart\//.test(mime)) {
      s.bodyType = 'multipart';
      s.multipart = withBlank(list.map((p: any) => (p.type === 'file' ? row(tpl(p.name), '', { enabled: !p.disabled, kind: 'file', fileName: String(p.fileName ?? '').split(/[\\/]/).pop() || undefined }) : row(tpl(p.name), tpl(p.value), { enabled: !p.disabled, kind: 'text' }))));
      headers = dropHeader(headers, 'content-type');
    } else if (/graphql/.test(mime)) {
      s.bodyType = 'graphql';
      const g: any = tryJson(text);
      if (g && typeof g === 'object' && typeof g.query === 'string') {
        s.graphqlQuery = g.query;
        s.graphqlVariables = typeof g.variables === 'string' ? g.variables || '{}' : JSON.stringify(g.variables ?? {}, null, 2);
        if (typeof g.operationName === 'string' && g.operationName) s.graphqlOperation = g.operationName;
      } else s.graphqlQuery = text;
      headers = dropHeader(headers, 'content-type');
    } else if (/json/.test(mime)) { s.bodyType = 'json'; s.bodyContent = text; if (headers.some((h) => /^application\/json\s*(;.*)?$/i.test(h.value) && h.key.toLowerCase() === 'content-type')) headers = dropHeader(headers, 'content-type'); }
    else if (/xml/.test(mime)) { s.bodyType = 'xml'; s.bodyContent = text; }
    else if (body.fileName && !text) { s.bodyType = 'binary'; s.binaryName = String(body.fileName).split(/[\\/]/).pop() ?? ''; }
    else if (text) { s.bodyType = 'text'; s.bodyContent = text; }
    else s.bodyType = 'none';
    s.headers = withBlank(headers);

    const ownAuth = r.authentication && typeof r.authentication === 'object' && r.authentication.type ? r.authentication : null;
    const refs = convertAuth(ownAuth ?? inheritedAuth, s);
    const script = (src: unknown) => { const t = typeof src === 'string' ? src.trim() : ''; if (!t) return ''; scripts++; return t.replace(/\binsomnia\./g, 'pm.'); };
    const pre = script(r.preRequestScript); const post = script(r.afterResponseScript);
    if (pre) s.preScript = pre;
    if (post) s.postScript = post;

    const { stored, rowSecrets } = splitSecrets(s);
    secrets += Object.keys(rowSecrets).length;
    tags += (JSON.stringify(stored).match(/\{%/g) ?? []).length;
    const id = String(rid());
    if (Object.keys(refs).length) authRefs[id] = refs;
    collection.requests.push({ id, folderId, name: s.name || `${s.method} ${s.url}`, request: stored });
  };

  const walk = (parentId: string | null, folderId: string | null, prefix: string, auth: any) => {
    for (const r of childrenOf(parentId)) {
      if (r._type === 'request_group') {
        const label = `${prefix}${r.name ?? 'Folder'}`;
        if (r.environment && typeof r.environment === 'object' && Object.keys(r.environment).length) folderEnvs++;
        const own = r.authentication && typeof r.authentication === 'object' && r.authentication.type ? r.authentication : null;
        walk(String(r._id), addFolder(collection, folders, label), `${label} / `, own ?? auth);
      } else if (r._type === 'request') convertRequest(r, folderId, auth);
      else if (!['environment', 'cookie_jar', 'workspace'].includes(r._type)) other.set(String(r._type), (other.get(String(r._type)) ?? 0) + 1);
    }
  };
  if (workspaces.length > 1) for (const w of workspaces) walk(String(w._id), addFolder(collection, folders, String(w.name ?? 'Workspace')), `${w.name ?? 'Workspace'} / `, null);
  else { if (workspaces[0]) walk(String(workspaces[0]._id), null, '', null); walk(null, null, '', null); }

  const environments: ImportedEnvironment[] = [];
  const envs = resources.filter((r) => r._type === 'environment');
  for (const base of sorted(envs.filter((e) => !envs.some((p) => String(p._id) === String(e.parentId))))) {
    const baseVars: ImportedVariable[] = [];
    flattenData(base.data, '', baseVars);
    const subs = sorted(envs.filter((e) => String(e.parentId) === String(base._id)));
    if (baseVars.length || !subs.length) environments.push({ name: String(base.name ?? 'Base Environment'), vars: baseVars });
    for (const sub of subs) {
      const own: ImportedVariable[] = [];
      flattenData(sub.data, '', own);
      environments.push({ name: String(sub.name ?? 'Environment'), vars: [...own, ...baseVars.filter((b) => !own.some((o) => o.key === b.key))] });
    }
  }
  if (pathVars.length) {
    if (!environments.length) environments.push({ name: `${name} variables`, vars: [] });
    pathVars.forEach((v) => addVar(environments[0].vars, v.key, v.value));
    notes.push('Path parameters written as :name are now {{name}}; their values are in the first environment.');
  }
  for (const jar of resources.filter((r) => r._type === 'cookie_jar')) secrets += Array.isArray(jar.cookies) ? jar.cookies.length : 0;

  if (!collection.requests.length && !environments.some((e) => e.vars.length)) throw new Error('The Insomnia file has no HTTP requests or environments to import.');
  notes.unshift(`Imported ${plural(collection.requests.length, 'request')} in ${plural(collection.folders.length, 'folder')} and ${plural(environments.length, 'environment')} from Insomnia.`);
  if (environments.length > 1) notes.push('Each sub-environment also holds the base environment values it does not override.');
  if (tags) notes.push(`${plural(tags, 'Insomnia template tag')} ({% ... %}) ${tags === 1 ? 'was' : 'were'} left as written: replace ${tags === 1 ? 'it' : 'them'} with variables.`);
  if (scripts) notes.push('Scripts were carried over with "insomnia." rewritten as "pm.": check them before use.');
  if (folderEnvs) notes.push(`${plural(folderEnvs, 'folder environment')} ${folderEnvs === 1 ? 'was' : 'were'} not imported.`);
  for (const [type, n] of other) notes.push(`${n} "${type}" ${n === 1 ? 'item was' : 'items were'} not imported.`);
  notes.push(...noteSet);
  return { format: 'insomnia', name, collection, environments, secrets, notes, authRefs };
}

/* ---------------------------------------- cURL ---------------------------------------- */

/** Split text into separate curl commands: a command starts on a line that begins with "curl ". */
export function splitCurlCommands(text: string): string[] {
  const out: string[] = []; let cur: string[] | null = null; let continued = false;
  for (const line of (text ?? '').split(/\r?\n/)) {
    const starts = !continued && /^\s*(\$\s+)?curl(\.exe)?(\s|$)/i.test(line);
    if (starts) { if (cur) out.push(cur.join('\n')); cur = [line.replace(/^\s*\$\s+/, '')]; }
    else if (cur && !(!continued && /^\s*#/.test(line))) cur.push(line);
    continued = /[\\`^]\s*$/.test(line);
  }
  if (cur) out.push(cur.join('\n'));
  return out.map((c) => c.trim().replace(/[;&|\s]+$/, '')).filter(Boolean);
}

const shellVar = (v: string) => v.match(/^\$\{?([A-Za-z_]\w*)\}?$/)?.[1];

function importCurl(text: string, filename?: string): ImportResult {
  const commands = splitCurlCommands(text);
  if (!commands.length) throw new Error('No curl command was found. A command must start with "curl" at the beginning of a line.');
  const collection: LocalCollection = { folders: [], requests: [] };
  const notes: string[] = []; const authRefs: Record<string, Partial<Secrets>> = {};
  let secrets = 0; let firstError: Error | null = null;
  commands.forEach((cmd, i) => {
    let parsed: ReturnType<typeof parseCurl>;
    try { parsed = parseCurl(cmd); } catch (e) { firstError = firstError ?? (e as Error); notes.push(`Command ${i + 1} was skipped: ${(e as Error).message}`); return; }
    const refs: Partial<Secrets> = {};
    for (const [k, v] of Object.entries(parsed.secrets)) {
      if (k === 'rows' || typeof v !== 'string' || !v) continue;
      const name = shellVar(v);
      if (name) refs[k as Exclude<keyof Secrets, 'rows' | 'tokenExpiresAt'>] = `{{${name}}}`; else if (pureRef(v)) refs[k as Exclude<keyof Secrets, 'rows' | 'tokenExpiresAt'>] = v; else secrets++;
    }
    const state = { ...parsed.state, headers: parsed.state.headers.map((h) => { const n = shellVar(h.value); return n ? { ...h, value: `{{${n}}}` } : h; }) };
    const { stored, rowSecrets } = splitSecrets(state);
    secrets += Object.keys(rowSecrets).length;
    let path = stored.url;
    try { path = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(stored.url) ? stored.url : `https://${stored.url}`).pathname; } catch { path = stored.url.split(/[?#]/)[0]; }
    const name = `${stored.method} ${path}`;
    const id = rid();
    if (Object.keys(refs).length) authRefs[id] = refs;
    collection.requests.push({ id, folderId: null, name, request: { ...stored, name } });
    parsed.notes.forEach((n) => notes.push(commands.length > 1 ? `Command ${i + 1}: ${n}` : n));
  });
  if (!collection.requests.length) throw firstError ?? new Error('No curl command could be read.');
  notes.unshift(`Imported ${plural(collection.requests.length, 'curl command')}.`);
  return { format: 'curl', name: baseName(filename) || 'cURL import', collection, environments: [], secrets, notes, authRefs };
}

/* ---------------------------------------- the old HTTP Client's export ---------------------------------------- */

/** A file exported by the HTTP Client screen, which was merged into this one. Each of its collections becomes a folder. */
function importDevvyHttp(doc: any, filename?: string): ImportResult {
  const got = importHttpClientExport(doc)!;
  const authRefs: Record<string, Partial<Secrets>> = {};
  got.collection.requests = got.collection.requests.map(({ authRefs: refs, ...r }) => { if (refs) authRefs[r.id] = refs; return r; });
  return { format: 'devvy-http', name: baseName(filename) || 'HTTP Client collections', collection: got.collection, environments: [], secrets: got.secrets, notes: [], authRefs };
}

/* ---------------------------------------- entry point ---------------------------------------- */

/**
 * Read a file from another API tool. The format is detected from the content.
 * Literal secret values (tokens, passwords, cookies, API keys) are never kept: they are dropped and counted in `secrets`.
 */
/**
 * What an import adds to the collection: its folders named "<import name> / <folder>", and a folder
 * of the import's own name for the requests outside any folder. That folder is only made when such
 * requests exist, so an OpenAPI import (one folder per tag) leaves no empty folder behind.
 */
export function groupImported(got: Pick<ImportResult, 'name' | 'collection' | 'authRefs'>): LocalCollection {
  const loose = got.collection.requests.some((r) => !r.folderId);
  const root = loose ? { id: rid(), name: got.name } : null;
  const folders = [...(root ? [root] : []), ...got.collection.folders.map((f) => ({ ...f, name: `${got.name} / ${f.name}` }))];
  const requests = got.collection.requests.map((r) => ({
    ...r, folderId: r.folderId ?? root?.id ?? null,
    ...(got.authRefs?.[r.id] && Object.keys(got.authRefs[r.id]).length ? { authRefs: got.authRefs[r.id] } : {}),
  }));
  return { folders, requests };
}

export function importAny(text: string, filename?: string, options: ImportOptions = {}): ImportResult {
  if (!(text ?? '').trim()) throw new Error('The file is empty.');
  const format = detectFormat(text, filename);
  let result: ImportResult;
  if (format === 'curl') result = importCurl(text, filename);
  else if (format === 'openapi3' || format === 'swagger2') result = importOpenApi(text);
  else {
    const doc = readDocument(text);
    if (format === 'har') result = importHar(doc, filename);
    else if (format === 'postman-collection') result = importPostmanCollection(doc);
    else if (format === 'postman-environment') result = importPostmanEnvironment(doc, filename);
    else if (format === 'insomnia') result = importInsomnia(doc);
    else if (format === 'devvy-http') result = importDevvyHttp(doc, filename);
    else if (doc === undefined) throw new Error('The file is neither JSON nor YAML, and it is not a curl command.');
    else throw new Error('The format was not recognised. Supported: OpenAPI 3 and Swagger 2 (JSON or YAML), Postman collections and environments, Insomnia exports, HAR files, curl commands and HTTP Client exports.');
  }
  // Last line of defence: nothing with a literal credential leaves this function.
  let extra = 0;
  result.collection.requests = result.collection.requests.map((r) => {
    const { stored, rowSecrets } = splitSecrets(r.request);
    extra += Object.keys(rowSecrets).length;
    return { ...r, request: stored };
  });
  for (const [id, refs] of Object.entries(result.authRefs)) {
    result.authRefs[id] = Object.fromEntries(Object.entries(refs).filter(([, v]) => typeof v === 'string' && pureRef(v)));
    if (!Object.keys(result.authRefs[id]).length) delete result.authRefs[id];
  }
  result.secrets += extra + guardVariables(result.environments, !!options.keepSecretVariables);
  if (result.secrets) result.notes.push(`${plural(result.secrets, 'secret value')} in the file ${result.secrets === 1 ? 'was' : 'were'} not imported. Enter ${result.secrets === 1 ? 'it' : 'them'} again in the Auth tab or as secret variables.`);
  return result;
}
