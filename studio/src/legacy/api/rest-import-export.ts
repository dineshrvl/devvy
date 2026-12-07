/**
 * REST API Tester: writing the local collection for other tools.
 * Postman Collection v2.1 (with scripts and nested folders), Postman environment files and an
 * OpenAPI 3.0.3 skeleton. No secret value is written: sensitive rows are emptied first and secret
 * variables are exported with empty values.
 */
import { dump as yamlDump } from 'js-yaml';
import { isReference, isSensitiveName, splitSecrets, type AuthMeta, type RequestState, type Row } from './rest-model';
import { toPostman, type LocalCollection, type SavedRequest } from './rest-io';
import { chain, extractScript } from './rest-extract';
import { TEST_TYPES } from './rest-io';
import { extractRules, rid, type ExtractRule, type TestRow } from './rest-model';

type Variable = { key: string; value: string; secret?: boolean };
type Environment = { name: string; vars: Variable[] };
type Meta = AuthMeta & { grant?: string; authUrl?: string; deviceUrl?: string; issuer?: string; audience?: string; redirectUri?: string; usePkce?: boolean };
type Request = RequestState & { preScript?: string; postScript?: string; graphqlOperation?: string };

const REF_G = /\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g;
const SECRET_VAR = /(token|secret|passw|api[-_]?key|private[-_]?key|access[-_]?key|credential|session[-_]?id|cookie|authorization|bearer|jwt)/i;
const NOT_SECRET_VAR = /(url|uri|endpoint|path|type|expir\w*|ttl|name|scope|header|prefix)$/i;
const secretVariable = (v: Variable) => !!v.secret || ((isSensitiveName(v.key) || (SECRET_VAR.test(v.key) && !NOT_SECRET_VAR.test(v.key))) && !!v.value && !isReference(v.value));

/* ---------------------------------------- Postman ---------------------------------------- */

const js = (s: string) => JSON.stringify(s);
/** A string literal for a Postman script; {{variables}} are filled in by Postman when the script runs. */
const lit = (s: string) => (/\{\{/.test(s) ? `pm.variables.replaceIn(${js(s)})` : js(s));

/**
 * The Tests tab's checks as pm.test lines, so an exported collection still checks the same things
 * in Postman. A JSON path Postman cannot follow without a library becomes a comment.
 */
export function checksScript(tests: TestRow[] | undefined): string {
  const lines: string[] = [];
  for (const t of tests ?? []) {
    if (!t.enabled) continue;
    const target = t.target.trim(); const expected = t.expected;
    const label = `${TEST_TYPES.find((x) => x.value === t.type)?.label ?? t.type}${target ? ` ${target}` : ''}${expected && t.type !== 'jsonpath-exists' ? ` ${t.type === 'jsonpath' ? '= ' : ''}${expected}` : ''}`;
    const test = (body: string) => lines.push(`pm.test(${js(label)}, () => { ${body} });`);
    if (t.type === 'status') {
      const spec = expected.trim() || '2xx';
      const parts = spec.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
        if (/^\dxx$/i.test(p)) return `Math.floor(c / 100) === ${p[0]}`;
        const range = p.match(/^(\d{3})\s*-\s*(\d{3})$/);
        if (range) return `(c >= ${range[1]} && c <= ${range[2]})`;
        return /^\d{3}$/.test(p) ? `c === ${p}` : null;
      });
      if (parts.some((x) => x === null)) { lines.push(`// ${label}: not converted.`); continue; }
      test(`const c = pm.response.code; pm.expect(${parts.join(' || ')}, 'status ' + c).to.be.true;`);
    } else if (t.type === 'time') test(`pm.expect(pm.response.responseTime).to.be.below(Number(${lit(expected)}));`);
    else if (t.type === 'header') test(expected ? `pm.expect((pm.response.headers.get(${lit(target)}) || '').toLowerCase()).to.include(${lit(expected)}.toLowerCase());` : `pm.response.to.have.header(${lit(target)});`);
    else if (t.type === 'body') test(`pm.expect(pm.response.text()).to.include(${lit(expected)});`);
    else if (t.type === 'jsonpath' || t.type === 'jsonpath-exists') {
      const c = chain(target);
      if (c === null || /\{\{/.test(target)) { lines.push(`// ${label}: not converted, Postman has no JSONPath.`); continue; }
      const read = `const v = pm.response.json()${c};`;
      if (t.type === 'jsonpath-exists') { test(`${read} pm.expect(v).to.not.be.undefined;`); continue; }
      let want: unknown = expected; try { want = JSON.parse(expected); } catch { /* text */ }
      test(want !== null && typeof want === 'object' ? `${read} pm.expect(v).to.eql(${JSON.stringify(want)});` : `${read} pm.expect(String(v)).to.eql(String(${/\{\{/.test(expected) ? lit(expected) : js(String(want))}));`);
    }
  }
  return lines.join('\n');
}

const BLOCK_START = '// Devvy API Client: the checks of the Tests tab and the Extract rules.';
const BLOCK_DATA = '// devvy-data: ';
const BLOCK_END = '// End of the Devvy API Client part.';
/**
 * The Tests tab and Extract rules as the start of a Postman test script: runnable lines, then the
 * rules themselves as JSON on one comment line, so importing the file here gives back the rows.
 */
export function devvyTestBlock(tests: TestRow[] | undefined, extract: ExtractRule[] | undefined): string {
  const t = (tests ?? []).map(({ id: _id, ...rest }) => rest); const x = (extract ?? []).map(({ id: _id, ...rest }) => rest);
  if (!t.length && !x.length) return '';
  return [BLOCK_START, checksScript(tests), extractScript(extract), `${BLOCK_DATA}${JSON.stringify({ tests: t, extract: x })}`, BLOCK_END].filter(Boolean).join('\n');
}
/** Take that block out of a test script again. Null when the script has none. */
export function readDevvyTestBlock(script: string): { script: string; tests: TestRow[]; extract: ExtractRule[] } | null {
  const start = script.indexOf(BLOCK_START); const end = script.indexOf(BLOCK_END, start);
  if (start < 0 || end < 0) return null;
  const block = script.slice(start, end);
  const line = block.split('\n').find((l) => l.startsWith(BLOCK_DATA));
  let data: any;
  try { data = JSON.parse(line?.slice(BLOCK_DATA.length) ?? ''); } catch { return null; }
  const tests: TestRow[] = (Array.isArray(data?.tests) ? data.tests : []).filter((r: any) => r && TEST_TYPES.some((x) => x.value === r.type))
    .map((r: any) => ({ id: rid(), type: r.type, target: String(r.target ?? ''), expected: String(r.expected ?? ''), enabled: r.enabled !== false }));
  const rest = `${script.slice(0, start)}${script.slice(end + BLOCK_END.length)}`.replace(/^\s+|\s+$/g, '');
  return { script: rest, tests, extract: extractRules(data?.extract) };
}

const event = (listen: 'prerequest' | 'test', src: string) => ({ listen, script: { type: 'text/javascript', exec: src.split(/\r?\n/) } });

function postmanItem(r: SavedRequest, name: string): any {
  const s = r.request as Request;
  const item: any = (toPostman({ folders: [], requests: [{ ...r, folderId: null }] }, name).item as any[])[0];
  // Here the checks run first, then the Extract rules, then the post-response script: Postman's test script keeps that order.
  const post = [devvyTestBlock(s.tests, s.extract), s.postScript?.trim() ? s.postScript : ''].filter(Boolean).join('\n\n');
  const events = [s.preScript?.trim() ? event('prerequest', s.preScript) : null, post ? event('test', post) : null].filter(Boolean);
  if (events.length) item.event = events;
  const m = s.authMeta as Meta;
  const oauth: any[] | undefined = item.request?.auth?.oauth2;
  if (Array.isArray(oauth)) {
    const set = (key: string, value: unknown) => {
      if (value === undefined || value === '' || value === null) return;
      const hit = oauth.find((x) => x.key === key);
      if (hit) hit.value = value; else oauth.push({ key, value, type: typeof value === 'boolean' ? 'boolean' : 'string' });
    };
    if (m.grant) set('grant_type', m.grant === 'authorization_code' && m.usePkce ? 'authorization_code_with_pkce' : m.grant === 'password' ? 'password_credentials' : m.grant);
    set('authUrl', m.authUrl); set('redirect_uri', m.redirectUri); set('audience', m.audience); set('issuer', m.issuer); set('deviceUrl', m.deviceUrl);
  }
  if (s.bodyType === 'graphql' && s.graphqlOperation && item.request?.body?.graphql) item.request.body.graphql.operationName = s.graphqlOperation;
  const behaviour: Record<string, boolean> = {};
  if (s.options?.follow === false) behaviour.followRedirects = false;
  if (s.options?.verifyTls === false) behaviour.strictSSL = false;
  if (Object.keys(behaviour).length) item.protocolProfileBehavior = behaviour;
  return item;
}

/**
 * A Postman Collection v2.1 document and Postman environment files.
 * Folders named "Parent / Child" become nested folders; scripts are written as `event` entries.
 * Secret values are left empty.
 */
export function exportPostman(collection: LocalCollection, name = 'Devvy REST collection', environments: Environment[] = []): { collection: Record<string, any>; environments: Record<string, any>[] } {
  const doc: Record<string, any> = { ...toPostman({ folders: [], requests: [] }, name), item: [] as any[] };
  const nodes = new Map<string, { name: string; item: any[] }>();
  const byId = new Map<string, { name: string; item: any[] }>();
  for (const f of collection.folders) {
    const parts = f.name.split(' / ').map((p) => p.trim()).filter(Boolean);
    const segments = parts.length ? parts : [f.name || 'Folder'];
    let path = ''; let parent: any[] = doc.item; let node: { name: string; item: any[] } | undefined;
    for (const seg of segments) {
      path = path ? `${path} / ${seg}` : seg;
      node = nodes.get(path);
      if (!node) { node = { name: seg, item: [] }; nodes.set(path, node); parent.push(node); }
      parent = node.item;
    }
    if (node) byId.set(f.id, node);
  }
  const loose: any[] = [];
  for (const r of collection.requests) {
    const item = postmanItem(r, name);
    const node = r.folderId ? byId.get(r.folderId) : undefined;
    // A folder's own requests come before its sub-folders, as Postman lists them after import here.
    if (node) node.item.splice(node.item.filter((x) => !Array.isArray(x.item)).length, 0, item); else loose.push(item);
  }
  doc.item.push(...loose);
  return {
    collection: doc,
    environments: environments.map((env) => ({
      name: env.name,
      values: env.vars.filter((v) => v.key).map((v) => (secretVariable(v) ? { key: v.key, value: '', type: 'secret', enabled: true } : { key: v.key, value: v.value, type: 'default', enabled: true })),
      _postman_variable_scope: 'environment',
    })),
  };
}

/* ---------------------------------------- OpenAPI ---------------------------------------- */

const OPENAPI_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const PLACEHOLDER = 'Placeholder: the response was not recorded. Replace it with the real responses of the API.';

function inferSchema(v: unknown): Record<string, any> {
  if (v === null || v === undefined) return { nullable: true };
  if (Array.isArray(v)) return { type: 'array', items: v.length ? inferSchema(v[0]) : {} };
  if (typeof v === 'object') return { type: 'object', properties: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, inferSchema(x)])) };
  if (typeof v === 'number') return { type: Number.isInteger(v) ? 'integer' : 'number' };
  if (typeof v === 'boolean') return { type: 'boolean' };
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(s)) return { type: 'string', format: 'date-time' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { type: 'string', format: 'date' };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return { type: 'string', format: 'uuid' };
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) return { type: 'string', format: 'email' };
  return { type: 'string' };
}
/** The type a text value most likely has (query and header values are always text here). */
function typed(value: string): { schema: Record<string, any>; example?: unknown } {
  if (value === '' || isReference(value)) return { schema: { type: 'string' } };
  if (/^-?\d+$/.test(value) && value.length < 16) return { schema: { type: 'integer' }, example: Number(value) };
  if (/^-?\d+\.\d+$/.test(value)) return { schema: { type: 'number' }, example: Number(value) };
  if (value === 'true' || value === 'false') return { schema: { type: 'boolean' }, example: value === 'true' };
  return { schema: inferSchema(value), example: value };
}

function splitTarget(url: string): { server: string; path: string } {
  const u = (url ?? '').trim().split('#')[0].split('?')[0];
  let origin = ''; let path = u;
  const full = u.match(/^([a-z][a-z0-9+.-]*:\/\/[^/]*)(\/.*)?$/i);
  const variable = u.match(/^(\{\{\s*[A-Za-z_][\w.-]*\s*\}\})(\/.*)?$/);
  if (full) { origin = full[1]; path = full[2] ?? '/'; }
  else if (variable) { origin = variable[1]; path = variable[2] ?? '/'; }
  else if (!u.startsWith('/')) {
    const slash = u.indexOf('/');
    const host = slash < 0 ? u : u.slice(0, slash);
    origin = host ? `${/^(localhost|127\.|\[::1\]|0\.0\.0\.0|192\.168\.|10\.)/.test(host) ? 'http' : 'https'}://${host}` : '';
    path = slash < 0 ? '/' : u.slice(slash);
  }
  const segments = path.split('/').map((seg) => (/^:[A-Za-z_]\w*$/.test(seg) ? `{${seg.slice(1)}}` : seg.replace(REF_G, '{$1}')));
  return { server: origin.replace(REF_G, '{$1}'), path: segments.join('/') || '/' };
}

const operationId = (name: string, used: Set<string>) => {
  const words = name.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  let id = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w[0].toLowerCase() + w.slice(1))).join('') || 'operation';
  if (/^\d/.test(id)) id = `op${id}`;
  let unique = id; let n = 2;
  while (used.has(unique)) unique = `${id}${n++}`;
  used.add(unique);
  return unique;
};
const named = (rows: Row[]) => rows.filter((r) => r.key.trim());

/**
 * An OpenAPI 3.0.3 skeleton of the collection: servers, paths, parameters, request bodies with the
 * saved body as the example and a schema inferred from it, tags from folders and security schemes
 * from the Auth types. Responses are placeholders. Pass environments to fill in server variable
 * defaults and path parameter examples.
 */
export function exportOpenApi(collection: LocalCollection, name = 'Devvy REST collection', environments: Environment[] = []): Record<string, any> {
  const lookup = (key: string): string | undefined => {
    for (const env of environments) { const v = env.vars.find((x) => x.key === key); if (v && v.value && !secretVariable(v)) return v.value; }
    return undefined;
  };
  const notes: string[] = [];
  const paths: Record<string, any> = {};
  const schemes: Record<string, any> = {};
  const schemeKeys = new Map<string, string>();
  const used = new Set<string>();
  const tags: string[] = [];
  const serverCount = new Map<string, number>();
  const staged: { server: string; op: Record<string, any> }[] = [];
  const folderName = new Map(collection.folders.map((f) => [f.id, f.name]));

  const scheme = (base: string, def: Record<string, any>) => {
    const key = JSON.stringify(def);
    let id = schemeKeys.get(key);
    if (!id) { id = base; let n = 2; while (schemes[id]) id = `${base}${n++}`; schemes[id] = def; schemeKeys.set(key, id); }
    return id;
  };

  for (const saved of collection.requests) {
    const s = splitSecrets(saved.request).stored as Request;
    const method = (s.method || 'GET').toLowerCase();
    const label = saved.name || s.name || `${s.method} ${s.url}`;
    if (!OPENAPI_METHODS.includes(method)) { notes.push(`"${label}" was left out: OpenAPI has no ${s.method} method.`); continue; }
    const { server, path } = splitTarget(s.url);
    if (!server && path === '/' && !s.url.trim()) { notes.push(`"${label}" was left out: it has no URL.`); continue; }
    paths[path] = paths[path] ?? {};
    if (paths[path][method]) { notes.push(`"${label}" was left out: ${s.method} ${path} is already described by another request.`); continue; }

    const op: Record<string, any> = { summary: label, operationId: operationId(label, used) };
    const folder = saved.folderId ? folderName.get(saved.folderId) : undefined;
    if (folder) { op.tags = [folder]; if (!tags.includes(folder)) tags.push(folder); }

    const parameters: Record<string, any>[] = [];
    const seen = new Set<string>();
    for (const m of path.matchAll(/\{([^}]+)\}/g)) {
      if (seen.has(`path:${m[1]}`)) continue;
      seen.add(`path:${m[1]}`);
      const example = lookup(m[1]);
      parameters.push({ name: m[1], in: 'path', required: true, schema: example !== undefined ? typed(example).schema : { type: 'string' }, ...(example !== undefined ? { example: typed(example).example ?? example } : {}) });
    }
    const add = (r: Row, where: 'query' | 'header') => {
      const key = r.key.trim();
      if (seen.has(`${where}:${key.toLowerCase()}`)) return;
      seen.add(`${where}:${key.toLowerCase()}`);
      const t = isSensitiveName(key) ? { schema: { type: 'string' } } : typed(r.value);
      parameters.push({ name: key, in: where, required: r.enabled, schema: t.schema, ...('example' in t && t.example !== undefined ? { example: t.example } : {}) });
    };
    named(s.params).forEach((r) => add(r, 'query'));
    let cookie = false;
    for (const r of named(s.headers)) {
      if (/^(accept|content-type|authorization)$/i.test(r.key.trim())) continue; // OpenAPI describes these elsewhere
      if (/^cookie$/i.test(r.key.trim())) { cookie = true; continue; }
      add(r, 'header');
    }
    if (cookie) notes.push(`"${label}": the Cookie header was left out.`);
    if (parameters.length) op.parameters = parameters;

    if (!['get', 'head'].includes(method)) {
      let media: [string, Record<string, any>] | null = null;
      if (s.bodyType === 'json' && s.bodyContent.trim()) {
        let example: unknown; let ok = true;
        try { example = JSON.parse(s.bodyContent); } catch { ok = false; }
        media = ['application/json', ok ? { schema: inferSchema(example), example } : { schema: {}, example: s.bodyContent }];
      } else if (s.bodyType === 'graphql') {
        let variables: unknown = {};
        try { variables = JSON.parse(s.graphqlVariables || '{}'); } catch { /* keep {} */ }
        const example = { query: s.graphqlQuery, variables, ...(s.graphqlOperation ? { operationName: s.graphqlOperation } : {}) };
        media = ['application/json', { schema: inferSchema(example), example }];
      } else if (s.bodyType === 'form' && named(s.form).length) {
        const rows = named(s.form);
        media = ['application/x-www-form-urlencoded', { schema: { type: 'object', properties: Object.fromEntries(rows.map((r) => [r.key, isSensitiveName(r.key) ? { type: 'string' } : typed(r.value).schema])) }, example: Object.fromEntries(rows.map((r) => [r.key, r.value])) }];
      } else if (s.bodyType === 'multipart' && named(s.multipart).length) {
        const rows = named(s.multipart);
        const text = rows.filter((r) => r.kind !== 'file');
        media = ['multipart/form-data', { schema: { type: 'object', properties: Object.fromEntries(rows.map((r) => [r.key, r.kind === 'file' ? { type: 'string', format: 'binary' } : { type: 'string' }])) }, ...(text.length ? { example: Object.fromEntries(text.map((r) => [r.key, r.value])) } : {}) }];
      } else if (s.bodyType === 'xml' && s.bodyContent.trim()) media = ['application/xml', { schema: { type: 'string' }, example: s.bodyContent }];
      else if (s.bodyType === 'text' && s.bodyContent.trim()) media = [named(s.headers).find((h) => /^content-type$/i.test(h.key.trim()))?.value.split(';')[0].trim() || 'text/plain', { schema: { type: 'string' }, example: s.bodyContent }];
      else if (s.bodyType === 'binary') media = ['application/octet-stream', { schema: { type: 'string', format: 'binary' } }];
      if (media) op.requestBody = { content: { [media[0]]: media[1] } };
    }

    const m = s.authMeta as Meta;
    if (s.authType === 'bearer') op.security = [{ [scheme('bearerAuth', { type: 'http', scheme: 'bearer' })]: [] }];
    else if (s.authType === 'basic') op.security = [{ [scheme('basicAuth', { type: 'http', scheme: 'basic' })]: [] }];
    else if (s.authType === 'apikey') op.security = [{ [scheme('apiKeyAuth', { type: 'apiKey', name: m.keyName || 'X-API-Key', in: m.keyIn === 'query' ? 'query' : 'header' })]: [] }];
    else if (s.authType === 'awsv4') op.security = [{ [scheme('sigv4', { type: 'apiKey', name: 'Authorization', in: 'header', 'x-amazon-apigateway-authtype': 'awsSigv4' })]: [] }];
    else if (s.authType === 'oauth2') {
      const scopeList = (m.scope ?? '').split(/[\s,]+/).filter(Boolean);
      const scopes = Object.fromEntries(scopeList.map((x) => [x, '']));
      const tokenUrl = m.tokenUrl || '/oauth/token';
      if (!m.tokenUrl) notes.push(`"${label}": the OAuth 2.0 token address is not set; "/oauth/token" is a placeholder.`);
      let flows: Record<string, any>;
      if (m.grant === 'authorization_code') flows = { authorizationCode: { authorizationUrl: m.authUrl || '/oauth/authorize', tokenUrl, scopes } };
      else if (m.grant === 'password') flows = { password: { tokenUrl, scopes } };
      else {
        flows = { clientCredentials: { tokenUrl, scopes } };
        if (m.grant && m.grant !== 'client_credentials') notes.push(`"${label}": OpenAPI 3.0 has no ${m.grant} flow; it is written as client credentials.`);
      }
      op.security = [{ [scheme('oauth2Auth', { type: 'oauth2', flows })]: scopeList }];
    }

    const status = s.tests?.find((t) => t.enabled && t.type === 'status' && /^[1-5]\d{2}$/.test(t.expected.trim()))?.expected.trim() ?? '200';
    op.responses = { [status]: { description: PLACEHOLDER } };

    paths[path][method] = op;
    serverCount.set(server, (serverCount.get(server) ?? 0) + 1);
    staged.push({ server, op });
  }

  const serverObject = (url: string) => {
    const names = [...url.matchAll(/\{([^}]+)\}/g)].map((x) => x[1]);
    if (!names.length) return { url };
    return { url, variables: Object.fromEntries(names.map((n) => { const value = lookup(n); return [n, value !== undefined ? { default: value } : { default: 'https://example.com', description: `Placeholder: set this to the value of the {{${n}}} variable.` }]; })) };
  };
  const servers = [...serverCount.entries()].filter(([url]) => url).sort((a, b) => b[1] - a[1]).map(([url]) => url);
  // Operations on another server than the first name it themselves.
  for (const { server, op } of staged) if (server && server !== servers[0]) op.servers = [serverObject(server)];

  const doc: Record<string, any> = { openapi: '3.0.3', info: { title: name, version: '1.0.0', description: 'Generated from a Devvy REST collection. Responses are placeholders.' } };
  if (servers.length) doc.servers = servers.map(serverObject);
  if (tags.length) doc.tags = tags.map((t) => ({ name: t }));
  doc.paths = paths;
  if (Object.keys(schemes).length) doc.components = { securitySchemes: schemes };
  if (notes.length) doc['x-devvy-notes'] = notes;
  return doc;
}

/** YAML text for an exported document. */
export function toYaml(obj: unknown): string {
  return yamlDump(obj, { lineWidth: -1, noRefs: true });
}
