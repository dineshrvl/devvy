/**
 * Mock API, version 2: the mock as the screen edits it, the checks it runs before saving, and moving
 * mocks in and out (Devvy's own JSON file, OpenAPI 3 and Swagger 2).
 *
 * The definitions mirror backend/mockapi/core.py, which serves mocks on this computer and on the
 * hosted server. A mock is a name, routes, variables and settings; a route has one or more responses
 * chosen by rules (first match wins, else the default), in sequence or at random. Routes match top to
 * bottom.
 *
 * Every older shape still opens (`migrateDoc`): version 1 mocks (a list of endpoints, as the engine,
 * the hosted server, saved collection items and this device's shareable mocks kept them), version 2
 * mocks and exported files. Version 1 endpoints become routes in the order they used to match, the
 * most specific first.
 */
import { load as yamlLoad } from 'js-yaml';

export const MOCK_VERSION = 2;
export const FILE_FORMAT = 'devvy-mock';
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ANY'] as const;
export type MockMethod = (typeof METHODS)[number];
export const BODY_KINDS = [
  { value: 'json', label: 'JSON' }, { value: 'text', label: 'Text' }, { value: 'xml', label: 'XML' }, { value: 'csv', label: 'CSV' }, { value: 'empty', label: 'Empty' },
] as const;
export type BodyKind = (typeof BODY_KINDS)[number]['value'];
export const RULE_TARGETS = [
  { value: 'query', label: 'Query' }, { value: 'header', label: 'Header' }, { value: 'cookie', label: 'Cookie' },
  { value: 'param', label: 'Path param' }, { value: 'body', label: 'Body' }, { value: 'method', label: 'Method' },
] as const;
export type RuleTarget = (typeof RULE_TARGETS)[number]['value'];
export const RULE_OPS = [
  { value: 'equals', label: 'equals' }, { value: 'not_equals', label: 'not equals' }, { value: 'contains', label: 'contains' },
  { value: 'regex', label: 'matches regex' }, { value: 'exists', label: 'exists' }, { value: 'missing', label: 'is missing' },
] as const;
export type RuleOp = (typeof RULE_OPS)[number]['value'];
export const MODES = [
  { value: 'rules', label: 'Rules' }, { value: 'sequential', label: 'Sequential' }, { value: 'random', label: 'Random' },
] as const;
export type RouteMode = (typeof MODES)[number]['value'];
export type Where = 'local' | 'hosted';

export interface MockRule { target: RuleTarget; key: string; op: RuleOp; value: string }
export interface MockReply {
  id: string; name: string; status: number; content_type: BodyKind; headers: Record<string, string>; body: string; delay_ms: number;
  default: boolean; logic: 'and' | 'or'; rules: MockRule[];
}
export interface MockRoute { id: string; method: MockMethod; path: string; enabled: boolean; note: string; mode: RouteMode; responses: MockReply[] }
export interface MockVar { name: string; value: string }
export interface MockSettings { base_path: string; cors: boolean; delay_ms: number }
export interface MockDoc { name: string; routes: MockRoute[]; env: MockVar[]; settings: MockSettings }

export const LIMITS = {
  local: { routes: 200, responses: 50, body: 1_000_000, delay: 30_000, env: 100, regexRules: 200, regexRepeats: 3, total: 10_000_000 },
  hosted: { routes: 20, responses: 10, body: 64 * 1024, delay: 3_000, env: 30, regexRules: 5, regexRepeats: 2, total: 256 * 1024 },
};

export const TEMPLATES: { token: string; about: string }[] = [
  { token: '{{request.params.id}}', about: 'a path parameter (:id); {{request.params.*}} is what * matched' },
  { token: '{{request.query.page}}', about: 'a query parameter' },
  { token: '{{request.headers.x-user}}', about: 'a request header' },
  { token: '{{request.cookies.sid}}', about: 'a cookie' },
  { token: '{{request.body.user.name}}', about: 'a field of a JSON body (items.0.id works too); {{request.body}} is all of it' },
  { token: '{{request.method}}', about: 'the method; {{request.path}} the path' },
  { token: '{{env.NAME}}', about: 'a variable from Environment' },
  { token: '{{uuid}}', about: 'a random UUID' },
  { token: '{{now}}', about: 'the time now (ISO, UTC); {{timestamp}} in Unix seconds' },
  { token: '{{randomInt 1 100}}', about: 'a whole number from 1 to 100' },
];

let seq = 0;
/** A short id for routes, responses and folders. */
export const rid = () => `${Date.now().toString(36).slice(-5)}${(seq++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`;

export const newReply = (patch: Partial<MockReply> = {}): MockReply => ({
  id: rid(), name: '', status: 200, content_type: 'json', headers: {}, body: '{\n  "message": "Hello"\n}', delay_ms: 0, default: false, logic: 'and', rules: [], ...patch,
});
export const newRoute = (patch: Partial<MockRoute> = {}): MockRoute => ({
  id: rid(), method: 'GET', path: '/hello', enabled: true, note: '', mode: 'rules', responses: [newReply({ default: true })], ...patch,
});
export const newSettings = (): MockSettings => ({ base_path: '', cors: true, delay_ms: 0 });
export const newDoc = (name = 'My mock', routes: MockRoute[] = [newRoute()]): MockDoc => ({ name, routes, env: [], settings: newSettings() });
export const newRule = (patch: Partial<MockRule> = {}): MockRule => ({ target: 'query', key: '', op: 'equals', value: '', ...patch });

export function exampleDoc(): MockDoc {
  return {
    name: 'Users API',
    env: [{ name: 'COMPANY', value: 'Acme' }],
    settings: newSettings(),
    routes: [
      newRoute({ path: '/users', responses: [newReply({ default: true, body: '[\n  { "id": 1, "name": "Ann" },\n  { "id": 2, "name": "Ben" }\n]' })] }),
      newRoute({
        path: '/users/:id', responses: [
          newReply({ name: 'Not found', status: 404, body: '{\n  "error": "No user {{request.params.id}}"\n}', rules: [newRule({ target: 'param', key: 'id', op: 'equals', value: '0' })] }),
          newReply({ name: 'User', default: true, body: '{\n  "id": "{{request.params.id}}",\n  "name": "User {{request.params.id}}",\n  "company": "{{env.COMPANY}}"\n}' }),
        ],
      }),
      newRoute({ method: 'POST', path: '/users', responses: [newReply({ status: 201, default: true, body: '{\n  "id": "{{uuid}}",\n  "name": "{{request.body.name}}",\n  "created": "{{now}}"\n}' })] }),
      newRoute({ method: 'DELETE', path: '/users/:id', responses: [newReply({ status: 204, content_type: 'empty', body: '', default: true })] }),
    ],
  };
}

// ---- paths ----

const LITERAL = /^[A-Za-z0-9._~!$&'()+,;=@-]{1,100}$/;
const PARAM = /^:[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
export const FORBIDDEN_HEADERS = new Set(['content-type', 'content-length', 'transfer-encoding', 'content-encoding', 'connection', 'keep-alive', 'upgrade',
  'trailer', 'te', 'proxy-authenticate', 'content-security-policy', 'x-content-type-options', 'strict-transport-security', 'date', 'server', 'x-frame-options']);
export const HOSTED_FORBIDDEN_HEADERS = new Set(['set-cookie', 'location', 'refresh', 'content-disposition', 'link', 'clear-site-data']);

export const segments = (p: string) => p.split('/').filter(Boolean);
export const normalisePath = (p: string) => '/' + segments(p.trim()).join('/');
export const isLiteral = (s: string) => LITERAL.test(s);
export const headerNameOk = (s: string) => HEADER_NAME.test(s);

/** Why a path pattern is not allowed, or '' when it is fine. */
export function pathError(p: string): string {
  const t = p.trim();
  if (!t.startsWith('/')) return 'A path starts with /.';
  if (t.length > 300) return 'A path can be at most 300 characters.';
  const segs = segments(t);
  if (segs.length > 20) return 'A path can have at most 20 parts.';
  const names = new Set<string>();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s === '*') { if (i !== segs.length - 1) return '* can only be the last part of a path.'; continue; }
    if (s.startsWith(':')) {
      if (!PARAM.test(s)) return `Parameter names use letters, digits and _: ${s}`;
      if (names.has(s)) return `The parameter ${s} is used twice.`;
      names.add(s);
      continue;
    }
    if (s === '.' || s === '..' || !LITERAL.test(s)) return `Path part not allowed: ${s}`;
  }
  return '';
}

export function basePathError(p: string): string {
  const t = p.trim();
  if (!t || t === '/') return '';
  const e = pathError(t.startsWith('/') ? t : `/${t}`);
  if (e) return e;
  return segments(t).some((s) => s === '*' || s.startsWith(':')) ? 'The base path is fixed text, such as /api/v1 (no :params or *).' : '';
}

export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const segs = segments(pattern), parts = segments(path);
  const params: Record<string, string> = {};
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s === '*') { params['*'] = parts.slice(i).join('/'); return params; }
    if (i >= parts.length) return null;
    if (s.startsWith(':')) params[s.slice(1)] = parts[i];
    else if (s !== parts[i]) return null;
  }
  return parts.length === segs.length ? params : null;
}

/** The route that answers `method path`, as the server picks it: the first one turned on, top to bottom (HEAD falls back to GET). */
export function findRoute(routes: MockRoute[], method: string, path: string): { index: number; params: Record<string, string>; allowed: string[] } {
  const m = method.toUpperCase();
  const hits = routes.map((r, index) => ({ r, index, params: r.enabled ? matchPath(r.path, path) : null })).filter((h) => h.params);
  for (const want of [m, m === 'HEAD' ? 'GET' : '']) {
    if (!want) continue;
    const hit = hits.find((h) => h.r.method === want || h.r.method === 'ANY');
    if (hit) return { index: hit.index, params: hit.params!, allowed: [] };
  }
  return { index: -1, params: {}, allowed: [...new Set(hits.map((h) => h.r.method))] };
}

/** A path that reaches the route: :params as 1 and * as "example". */
export const examplePath = (pattern: string) => '/' + segments(pattern).map((s) => (s === '*' ? 'example' : s.startsWith(':') ? '1' : s)).join('/');
export const exampleUrl = (base: string, pattern: string) => `${base.replace(/\/+$/, '')}${examplePath(pattern) === '/' ? '/' : examplePath(pattern)}`;

/** The index of an earlier route that answers every call this one would get, so this one never answers; -1 when none. */
export function shadowedBy(routes: MockRoute[], i: number): number {
  const r = routes[i];
  if (!r?.enabled || pathError(r.path)) return -1;
  // A path made of this pattern's own parts (a value no literal would have for each :param).
  const probe = '/' + segments(r.path).map((s) => (s === '*' ? '\u0001x/\u0001y' : s.startsWith(':') ? '\u0001' : s)).join('/');
  for (let j = 0; j < i; j++) {
    const e = routes[j];
    if (!e.enabled || pathError(e.path)) continue;
    if (!(e.method === 'ANY' || e.method === r.method)) continue;
    if (matchPath(e.path, probe)) return j;
  }
  return -1;
}

export function curlFor(url: string, method: string): string {
  const m = method === 'ANY' ? 'GET' : method;
  const data = ['POST', 'PUT', 'PATCH'].includes(m) ? ` -H 'Content-Type: application/json' -d '{"name": "Ann"}'` : '';
  return `curl -i${m === 'GET' ? '' : ` -X ${m}`} '${url}'${data}`;
}

// ---- checks ----

export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Why a rule's regular expression is not allowed (the server's rules, backend/mockapi/rules.py), or ''. */
export function regexError(p: string, maxRepeats = 3): string {
  if (p.length > 200) return 'A regular expression can be at most 200 characters.';
  // The server reads Python patterns: (?i) flags and (?P<name>...) groups are fine there, not in a browser.
  try { new RegExp(p.replace(/\(\?[aiLmsux]+\)/g, '').replace(/\(\?P<\w+>/g, '(')); } catch (e) { return `Not a valid regular expression: ${(e as Error).message}`; }
  let repeats = 0, prev = '';
  for (let i = 0; i < p.length;) {
    const c = p[i];
    if (c === '\\') {
      const n = p[i + 1] ?? '';
      if (/[1-9gk]/.test(n)) return 'Back-references are not allowed in a rule\'s regular expression.';
      i += 2; prev = 'x'; continue;
    }
    if (c === '[') {
      let j = i + 1;
      if (p[j] === '^') j++;
      if (p[j] === ']') j++;
      while (j < p.length && p[j] !== ']') j += p[j] === '\\' ? 2 : 1;
      i = j + 1; prev = 'x'; continue;
    }
    if (c === '(') {
      if (p.startsWith('(?', i) && !(p.startsWith('(?:', i) || p.startsWith('(?P<', i) || /^\(\?[aiLmsux]+\)/.test(p.slice(i)))) {
        return 'Look-arounds and conditionals are not allowed in a rule\'s regular expression.';
      }
      i++; prev = '('; continue;
    }
    if (c === '*' || c === '+' || c === '{') {
      let unbounded = c !== '{';
      if (c === '{') {
        const m = /^\{(\d*)(,?)(\d*)\}/.exec(p.slice(i));
        if (!m) { i++; prev = 'x'; continue; }
        unbounded = !!m[2] && (!m[3] || Number(m[3]) - Number(m[1] || 0) > 10);
        i += m[0].length - 1;
      }
      if (prev === ')') return 'A repeated group such as (ab)+ is not allowed in a rule\'s regular expression; repeat single characters or classes.';
      if (unbounded) repeats++;
      i++;
      if (p[i] === '?' || p[i] === '+') i++;
      prev = 'q'; continue;
    }
    prev = c === ')' ? ')' : 'x';
    i++;
  }
  if (repeats > maxRepeats) return `A rule's regular expression can have at most ${maxRepeats} open-ended repeats (*, + or {n,}) here.`;
  return '';
}

/** Notes that do not stop saving: a JSON body that is not valid JSON once templates are filled in. */
export function bodyWarning(rep: Pick<MockReply, 'content_type' | 'body'>): string {
  if (rep.content_type !== 'json' || !rep.body.trim()) return '';
  const filled = rep.body.replace(/\{\{[^}]*\}\}/g, '0');
  try { JSON.parse(filled); return ''; } catch (e) { return `The body is not valid JSON: ${(e as Error).message}`; }
}

export interface Problem { routeId?: string; replyId?: string; text: string }

/** What stops the mock from being saved where it runs. Empty when it can be saved. */
export function docProblems(d: MockDoc, where: Where): Problem[] {
  const out: Problem[] = [];
  const lim = LIMITS[where];
  const shareable = where === 'hosted';
  if (!d.name.trim()) out.push({ text: 'Give the mock a name.' });
  if (d.name.length > 120) out.push({ text: 'The name can be at most 120 characters.' });
  if (d.routes.length > lim.routes) out.push({ text: `A ${shareable ? 'shareable' : 'local'} mock can have at most ${lim.routes} routes.` });
  const be = basePathError(d.settings.base_path);
  if (be) out.push({ text: `Base path: ${be}` });
  if (d.settings.delay_ms < 0 || d.settings.delay_ms > lim.delay) out.push({ text: `The delay for every answer can be 0 to ${lim.delay} ms.` });
  if (d.env.length > lim.env) out.push({ text: `At most ${lim.env} variables.` });
  const names = new Set<string>();
  for (const v of d.env) {
    if (!ENV_NAME.test(v.name)) out.push({ text: `Variable names use letters, digits and _ (and do not start with a digit): "${v.name}".` });
    else if (names.has(v.name)) out.push({ text: `The variable ${v.name} is listed twice.` });
    names.add(v.name);
    if (v.value.length > 2000) out.push({ text: `The value of ${v.name} is over 2000 characters.` });
  }
  let regexes = 0;
  d.routes.forEach((r, i) => {
    const at = `Route ${i + 1} (${r.method} ${r.path})`;
    const pe = pathError(r.path);
    if (pe) out.push({ routeId: r.id, text: `${at}: ${pe}` });
    if (!r.responses.length) out.push({ routeId: r.id, text: `${at} needs a response.` });
    if (r.responses.length > lim.responses) out.push({ routeId: r.id, text: `${at}: at most ${lim.responses} responses${shareable ? ' on a shareable mock' : ''}.` });
    r.responses.forEach((rep, k) => {
      const ra = `${at}, response ${k + 1}`;
      const fail = (text: string) => out.push({ routeId: r.id, replyId: rep.id, text: `${ra}: ${text}` });
      if (!Number.isInteger(rep.status) || rep.status < 200 || rep.status > 599) fail('the status must be between 200 and 599.');
      if (byteLength(rep.body) > lim.body) fail(`the body is over ${Math.round(lim.body / 1024)} KB.`);
      if (rep.delay_ms < 0 || rep.delay_ms > lim.delay) fail(`the delay can be 0 to ${lim.delay} ms.`);
      const hn = Object.keys(rep.headers);
      if (hn.length > 20) fail('at most 20 headers.');
      for (const n of hn) {
        const low = n.toLowerCase();
        if (!HEADER_NAME.test(n)) fail(`header name not allowed: ${n}`);
        else if (FORBIDDEN_HEADERS.has(low) || low.startsWith('access-control-')) fail(`the ${n} header is set by the mock server.`);
        else if (shareable && HOSTED_FORBIDDEN_HEADERS.has(low)) fail(`the ${n} header is not allowed on a shareable mock.`);
        if (/[\r\n]/.test(rep.headers[n]) || rep.headers[n].length > 1000) fail(`the value of ${n} is too long or has a line break.`);
      }
      if (rep.rules.length > 20) fail('at most 20 rules.');
      rep.rules.forEach((rule, n) => {
        if (rule.target !== 'method' && !rule.key.trim() && rule.target !== 'body') fail(`rule ${n + 1} needs a name to look at.`);
        if (rule.op === 'regex') {
          regexes++;
          const e = regexError(rule.value, lim.regexRepeats);
          if (e) fail(`rule ${n + 1}: ${e}`);
        }
        if (rule.key.length > 200 || rule.value.length > 1000) fail(`rule ${n + 1} is too long.`);
      });
    });
  });
  if (regexes > lim.regexRules) out.push({ text: `At most ${lim.regexRules} rules with a regular expression${shareable ? ' on a shareable mock' : ''}.` });
  if (byteLength(JSON.stringify(toPayload(d))) > lim.total) out.push({ text: `The whole mock is over ${Math.round(lim.total / 1024)} KB.` });
  return out;
}

// ---- reading any shape ----

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, fallback = '', max = 1_000_000) => (typeof v === 'string' ? v.slice(0, max) : fallback);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : fallback);
const pick = <T extends string>(v: unknown, list: readonly { value: T }[] | readonly T[], fallback: T): T => {
  const values = (list as readonly unknown[]).map((x) => (typeof x === 'string' ? x : (x as { value: T }).value));
  return values.includes(v as T) ? v as T : fallback;
};
const headersOf = (v: unknown): Record<string, string> => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string').slice(0, 40)) as Record<string, string> : {});
const idOf = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : rid());

function ruleOf(v: unknown): MockRule | null {
  if (!isObj(v)) return null;
  return { target: pick<RuleTarget>(v.target, RULE_TARGETS, 'query'), key: str(v.key, '', 200), op: pick<RuleOp>(v.op, RULE_OPS, 'equals'), value: str(v.value, '', 1000) };
}
function replyOf(v: unknown): MockReply | null {
  if (!isObj(v)) return null;
  return {
    id: idOf(v.id), name: str(v.name, '', 120), status: num(v.status, 200), content_type: pick<BodyKind>(v.content_type, BODY_KINDS, 'json'),
    headers: headersOf(v.headers), body: str(v.body), delay_ms: num(v.delay_ms, 0), default: v.default === true,
    logic: v.logic === 'or' ? 'or' : 'and', rules: Array.isArray(v.rules) ? v.rules.map(ruleOf).filter((x): x is MockRule => !!x) : [],
  };
}
function routeOf(v: unknown): MockRoute | null {
  if (!isObj(v)) return null;
  const responses = Array.isArray(v.responses) ? v.responses.map(replyOf).filter((x): x is MockReply => !!x) : [];
  return {
    id: idOf(v.id), method: pick<MockMethod>(String(v.method ?? '').toUpperCase(), METHODS, 'GET'), path: str(v.path, '/', 300) || '/',
    enabled: v.enabled !== false, note: str(v.note, '', 200), mode: pick<RouteMode>(v.mode, MODES, 'rules'), responses: responses.length ? responses : [newReply({ default: true })],
  };
}
const rank = (p: string) => segments(p).map((s) => (s === '*' ? 2 : s.startsWith(':') ? 1 : 0));
const cmpRank = (a: number[], b: number[]) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };

/** Version 1 endpoints as routes, in the order they matched (the most specific first), as the server does. */
export function routesFromEndpoints(endpoints: unknown[]): MockRoute[] {
  const eps = endpoints.filter(isObj);
  return eps.map((e, i) => ({ e, i })).sort((a, b) => cmpRank(rank(str(a.e.path, '/')), rank(str(b.e.path, '/'))) || a.i - b.i).map(({ e }) => ({
    id: rid(), method: pick<MockMethod>(String(e.method ?? '').toUpperCase(), METHODS, 'GET'), path: str(e.path, '/', 300) || '/', enabled: true,
    note: str(e.note, '', 200), mode: 'rules' as const,
    responses: [{ ...newReply(), status: num(e.status, 200), content_type: pick<BodyKind>(e.content_type, BODY_KINDS, 'json'), headers: headersOf(e.headers), body: str(e.body), delay_ms: num(e.delay_ms, 0), default: true }],
  }));
}

function envOf(v: unknown): MockVar[] {
  if (Array.isArray(v)) return v.filter(isObj).map((x) => ({ name: str(x.name, '', 40), value: str(x.value, '', 2000) })).slice(0, 100);
  if (isObj(v)) return Object.entries(v).filter(([, x]) => typeof x === 'string').map(([name, value]) => ({ name: name.slice(0, 40), value: (value as string).slice(0, 2000) })).slice(0, 100);
  return [];
}

/**
 * A mock from any shape it was kept in: version 2 ({name, routes, env, settings}), version 1 ({name,
 * endpoints}), an exported file ({format: 'devvy-mock', version, mock}) or a saved screen. Unknown
 * fields are dropped and wrong ones get their defaults.
 */
export function migrateDoc(raw: unknown): MockDoc {
  let m: unknown = raw;
  if (isObj(m) && m.format === FILE_FORMAT && isObj(m.mock)) m = m.mock;
  const o = isObj(m) ? m : {};
  const routes = Array.isArray(o.routes) && o.routes.length ? o.routes.map(routeOf).filter((x): x is MockRoute => !!x)
    : Array.isArray(o.endpoints) ? routesFromEndpoints(o.endpoints) : [];
  const s = isObj(o.settings) ? o.settings : {};
  return {
    name: str(o.name, 'My mock', 120) || 'My mock', routes, env: envOf(o.env),
    settings: { base_path: str(s.base_path, '', 200), cors: s.cors !== false, delay_ms: num(s.delay_ms, 0) },
  };
}

/** What the engine and the hosted server take (version 2). */
export function toPayload(d: MockDoc) {
  const bp = d.settings.base_path.trim();
  return {
    name: d.name.trim(),
    routes: d.routes.map((r) => ({ ...r, path: normalisePath(r.path), responses: r.responses.map((x) => ({ ...x })) })),
    env: Object.fromEntries(d.env.filter((v) => v.name.trim()).map((v) => [v.name.trim(), v.value])),
    settings: { ...d.settings, base_path: bp && bp !== '/' ? normalisePath(bp) : '' },
  };
}

/** Each route with its default response, as version 1 endpoints: for older versions of the app that open a saved item. */
export function legacyEndpoints(d: MockDoc) {
  return d.routes.map((r) => {
    const rep = r.responses.find((x) => x.default) ?? r.responses[0] ?? newReply();
    return { method: r.method, path: r.path, status: rep.status, content_type: rep.content_type === 'empty' ? 'text' : rep.content_type, headers: rep.headers, body: rep.body, delay_ms: rep.delay_ms, note: r.note };
  });
}

/** A copy with new ids for its routes and responses. */
export function cloneDoc(d: MockDoc, name = d.name): MockDoc {
  return { ...structuredClone(d), name, routes: d.routes.map((r) => cloneRoute(r)) };
}
export function cloneRoute(r: MockRoute): MockRoute {
  return { ...structuredClone(r), id: rid(), responses: r.responses.map((x) => ({ ...structuredClone(x), id: rid() })) };
}

// ---- files ----

export function exportFile(d: MockDoc, now = new Date()): string {
  return JSON.stringify({ format: FILE_FORMAT, version: MOCK_VERSION, exported_at: now.toISOString(), mock: toPayload(d) }, null, 2);
}

export const fileName = (d: MockDoc) => `${(d.name.trim() || 'mock').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'mock'}.devvy-mock.json`;

export interface Imported { docs: MockDoc[]; format: string; notes: string[] }

/** Mocks from a file: a Devvy mock (any version), an OpenAPI 3 or Swagger 2 document (JSON or YAML). */
export function importText(text: string): Imported {
  const t = text.trim();
  if (!t) throw new Error('The file is empty.');
  if (t.length > 20_000_000) throw new Error('The file is over 20 MB.');
  let data: unknown;
  try { data = JSON.parse(t); } catch {
    try { data = yamlLoad(t, { json: true }); } catch (e) { throw new Error(`This is not JSON or YAML: ${(e as Error).message.split('\n')[0]}`); }
  }
  if (!isObj(data)) throw new Error('This file has no mock in it. Choose a Devvy mock file (.devvy-mock.json) or an OpenAPI document.');
  if (typeof data.openapi === 'string' || typeof data.swagger === 'string') return fromOpenApi(data);
  if (data.format === FILE_FORMAT) {
    const v = Number(data.version ?? 1);
    if (v > MOCK_VERSION) throw new Error(`This mock file is from a newer version of Devvy (format ${v}). Update Devvy to open it.`);
    return { docs: [migrateDoc(data)], format: 'Devvy mock', notes: [] };
  }
  if (Array.isArray(data.routes) || Array.isArray(data.endpoints)) return { docs: [migrateDoc(data)], format: 'Devvy mock', notes: [] };
  if (Array.isArray(data.mocks)) return { docs: data.mocks.map(migrateDoc), format: 'Devvy mocks', notes: [] };
  if (isObj(data.info) && Array.isArray(data.item)) throw new Error('Postman collections cannot be imported yet. Export the API as OpenAPI 3, or make the routes here.');
  if (isObj(data.log) && Array.isArray((data.log as Record<string, unknown>).entries)) throw new Error('HAR files cannot be imported yet. Export the API as OpenAPI 3, or make the routes here.');
  throw new Error('This file has no mock in it. Choose a Devvy mock file (.devvy-mock.json) or an OpenAPI document.');
}

const HTTP = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

/** A JSON value that fits a schema, for a response with no example. */
function sampleOf(schema: unknown, root: Record<string, unknown>, depth = 0): unknown {
  if (!isObj(schema) || depth > 6) return null;
  if (typeof schema.$ref === 'string') {
    const path = schema.$ref.replace(/^#\//, '').split('/');
    let at: unknown = root;
    for (const k of path) at = isObj(at) ? at[k.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined;
    return sampleOf(at, root, depth + 1);
  }
  if ('example' in schema) return schema.example;
  if ('default' in schema) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  for (const k of ['allOf', 'oneOf', 'anyOf']) {
    const list = schema[k];
    if (Array.isArray(list) && list.length) {
      if (k !== 'allOf') return sampleOf(list[0], root, depth + 1);
      return Object.assign({}, ...list.map((s) => sampleOf(s, root, depth + 1)).filter(isObj));
    }
  }
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === 'object' || isObj(schema.properties)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(isObj(schema.properties) ? schema.properties : {}).slice(0, 40)) out[k] = sampleOf(v, root, depth + 1);
    return out;
  }
  if (type === 'array') return [sampleOf(schema.items, root, depth + 1)];
  if (type === 'integer' || type === 'number') return 0;
  if (type === 'boolean') return true;
  if (type === 'string') {
    const f = schema.format;
    return f === 'date-time' ? '2026-01-01T00:00:00Z' : f === 'date' ? '2026-01-01' : f === 'uuid' ? '00000000-0000-4000-8000-000000000000' : f === 'email' ? 'ann@example.com' : 'string';
  }
  return null;
}

/** Routes with their example responses from an OpenAPI 3 (or Swagger 2) document. */
export function fromOpenApi(api: Record<string, unknown>): Imported {
  const notes: string[] = [];
  const v3 = typeof api.openapi === 'string';
  const info = isObj(api.info) ? api.info : {};
  let base = '';
  if (v3 && Array.isArray(api.servers) && isObj(api.servers[0])) {
    const url = str(api.servers[0].url).replace(/\{[^}]*\}/g, 'x');
    try { base = new URL(url, 'http://h').pathname; } catch { base = ''; }
  } else if (!v3) base = str(api.basePath);
  if (basePathError(base)) base = '';
  const routes: MockRoute[] = [];
  let skipped = 0;
  for (const [rawPath, item] of Object.entries(isObj(api.paths) ? api.paths : {})) {
    if (!isObj(item)) continue;
    const path = '/' + segments(rawPath).map((s) => {
      const m = /^\{([A-Za-z_][A-Za-z0-9_]{0,39})\}$/.exec(s);
      if (m) return `:${m[1]}`;
      return s.includes('{') ? ':param' : s;
    }).join('/');
    if (pathError(path)) { skipped++; continue; }
    for (const method of HTTP) {
      const op = item[method];
      if (!isObj(op)) continue;
      const responses: MockReply[] = [];
      for (const [code, resp] of Object.entries(isObj(op.responses) ? op.responses : {})) {
        const status = code === 'default' ? 500 : Number(code.replace(/X/gi, '0'));
        if (!Number.isInteger(status) || status < 200 || status > 599) continue;
        let r: Record<string, unknown> = isObj(resp) ? resp : {};
        if (typeof r.$ref === 'string') {
          let at: unknown = api;
          for (const k of r.$ref.replace(/^#\//, '').split('/')) at = isObj(at) ? at[k] : undefined;
          r = isObj(at) ? at : {};
        }
        let body: unknown, kind: BodyKind = 'json', found = false;
        if (v3 && isObj(r.content)) {
          const types = Object.keys(r.content);
          const ct = types.find((t) => /json/i.test(t)) ?? types.find((t) => /xml/i.test(t)) ?? types.find((t) => /text|csv/i.test(t)) ?? types[0];
          const media = ct ? r.content[ct] : undefined;
          if (isObj(media)) {
            kind = /json/i.test(ct!) ? 'json' : /xml/i.test(ct!) ? 'xml' : /csv/i.test(ct!) ? 'csv' : 'text';
            if ('example' in media) { body = media.example; found = true; }
            else if (isObj(media.examples)) {
              const first = Object.values(media.examples)[0];
              if (isObj(first) && 'value' in first) { body = first.value; found = true; }
            }
            if (!found && media.schema) { body = sampleOf(media.schema, api); found = true; }
          }
        } else if (!v3) {
          if (isObj(r.examples)) { const ex = (r.examples as Record<string, unknown>)['application/json'] ?? Object.values(r.examples)[0]; if (ex !== undefined) { body = ex; found = true; } }
          if (!found && r.schema) { body = sampleOf(r.schema, api); found = true; }
        }
        if (!found) kind = 'empty';
        const text = !found ? '' : typeof body === 'string' && kind !== 'json' ? body : JSON.stringify(body ?? null, null, 2);
        responses.push(newReply({ name: str(r.description, '', 120).split('\n')[0].slice(0, 120), status, content_type: kind, body: kind === 'empty' ? '' : text }));
        if (responses.length >= LIMITS.local.responses) break;
      }
      if (!responses.length) responses.push(newReply({ content_type: 'empty', body: '' }));
      const ok = responses.findIndex((x) => x.status < 300);
      responses[ok >= 0 ? ok : 0].default = true;
      routes.push(newRoute({ method: method.toUpperCase() as MockMethod, path, note: str(op.summary ?? op.operationId, '', 200), responses }));
      if (routes.length >= LIMITS.local.routes) break;
    }
  }
  if (!routes.length) throw new Error('The OpenAPI document has no paths that can be mocked.');
  if (skipped) notes.push(`${skipped} path${skipped === 1 ? '' : 's'} could not be used.`);
  const doc: MockDoc = { name: str(info.title, 'Imported API', 120) || 'Imported API', routes, env: [], settings: { ...newSettings(), base_path: base === '/' ? '' : base } };
  return { docs: [doc], format: v3 ? 'OpenAPI 3' : 'Swagger 2', notes };
}

// ---- headers as text ----

export function headersToText(h: Record<string, string>): string {
  return Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\n');
}
export function textToHeaders(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}
