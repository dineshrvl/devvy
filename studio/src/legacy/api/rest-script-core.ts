/**
 * REST API Tester: pre-request and post-response scripts, without the sandbox that runs them.
 * Shared by the app (rest-scripts.ts adds the browser sandbox) and the command-line runner
 * (src/cli/sandbox.ts runs the same wrapped code in QuickJS). Pure: no DOM, no network.
 *
 * A script is JavaScript the user writes. It runs in the same sandbox as user tools
 * (`runUserCode`: a Worker in an origin-less frame, no network, no DOM, time-limited).
 * The sandbox cannot call back into the app, so the script works on a copy of the request,
 * response and variables, and everything it changed comes back as data when it ends.
 *
 * The API (`pm`, also available as `devvy`) follows what users of Postman know:
 *   pm.request      .method .url .body (writable before sending) .headers.get/set/remove/has/all
 *   pm.response     .code .status .headers.get/has/all .text() .json() .responseTime .size
 *                   .to.have.status(200) .to.have.header('x') .to.be.ok
 *   pm.environment / pm.collectionVariables   .get .set .unset .has .toObject
 *   pm.variables    .get (iteration data, then collection, then environment) .set (this run only) .replaceIn
 *   pm.iterationData.get .has .toObject         pm.info .requestName .iteration .eventName
 *   pm.test(name, fn)  with  pm.expect(value)   chai-style assertions (see EXPECT_DOC)
 *   pm.execution.setNextRequest(nameOrNull) / .skipRequest()   (collection runs)
 *   console.log / info / warn / error
 * Not offered: pm.sendRequest (the sandbox has no network), require(), cookies.
 */

export interface ScriptRequest { method: string; url: string; headers: [string, string][]; body: string | null }
export interface ScriptResponse { code: number; status: string; headers: [string, string][]; body: string; responseTime: number; size: number }
export interface ScriptContext {
  event: 'prerequest' | 'test';
  request: ScriptRequest; response: ScriptResponse | null;
  environment: Record<string, string>; collection: Record<string, string>; data: Record<string, unknown>; locals?: Record<string, string>;
  info: { requestName: string; iteration: number; iterationCount: number };
}
export interface ScriptTest { name: string; pass: boolean; error: string; skipped?: boolean }
export interface ScriptOutcome {
  ok: boolean; error: string; logs: string[]; tests: ScriptTest[];
  /** The request after the script (pre-request scripts may change it). */
  request: ScriptRequest;
  /** Variable changes: a string sets, null removes. */
  environment: Record<string, string | null>; collection: Record<string, string | null>; locals: Record<string, string>;
  /** undefined: carry on in order; null: stop the run; a string: the name of the request to run next. */
  nextRequest?: string | null; skipRequest: boolean;
}

export const EXPECT_DOC = 'pm.expect(x).to.equal(v) .eql(v) (deep) .be.a("string") .be.above(n) .below(n) .least(n) .most(n) .within(a, b) .include(v) .match(/re/) .have.property("k", v?) .have.lengthOf(n) .have.keys("a", "b") .be.oneOf([..]) .be.ok .true .false .null .undefined .empty .exist; add .not to negate.';

/** Runs inside the sandbox. Kept free of backticks and ${} so it can be embedded as is. */
const PRELUDE = String.raw`
const __ctx = JSON.parse(input);
const __out = { tests: [], environment: {}, collection: {}, locals: Object.assign({}, __ctx.locals || {}), skipRequest: false };
const __pending = [];
const __show = (v) => { try { const s = typeof v === 'string' ? JSON.stringify(v) : v instanceof RegExp ? String(v) : JSON.stringify(v); return s === undefined ? String(v) : s.length > 200 ? s.slice(0, 200) + '...' : s; } catch (e) { return String(v); } };
const __eql = (a, b) => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return a !== a && b !== b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => __eql(a[k], b[k]));
};
const __type = (v) => v === null ? 'null' : Array.isArray(v) ? 'array' : v instanceof RegExp ? 'regexp' : v instanceof Date ? 'date' : typeof v;
function __expect(actual, message) {
  let negate = false;
  const check = (ok, positive, negative) => { if (negate ? ok : !ok) throw new Error((message ? message + ': ' : '') + (negate ? negative : positive)); return chain; };
  const includes = (v) => typeof actual === 'string' ? actual.includes(String(v)) : Array.isArray(actual) ? actual.some((x) => __eql(x, v)) : actual && typeof actual === 'object' ? (v && typeof v === 'object' ? Object.keys(v).every((k) => __eql(actual[k], v[k])) : Object.prototype.hasOwnProperty.call(actual, v)) : false;
  const size = () => actual == null ? undefined : actual instanceof Map || actual instanceof Set ? actual.size : typeof actual === 'object' && !Array.isArray(actual) ? Object.keys(actual).length : actual.length;
  const chain = {};
  for (const word of ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'does', 'still', 'also', 'deep']) Object.defineProperty(chain, word, { get: () => chain });
  Object.defineProperty(chain, 'not', { get: () => { negate = !negate; return chain; } });
  const getters = {
    ok: () => check(!!actual, 'expected ' + __show(actual) + ' to be truthy', 'expected ' + __show(actual) + ' to be falsy'),
    true: () => check(actual === true, 'expected ' + __show(actual) + ' to be true', 'expected the value not to be true'),
    false: () => check(actual === false, 'expected ' + __show(actual) + ' to be false', 'expected the value not to be false'),
    null: () => check(actual === null, 'expected ' + __show(actual) + ' to be null', 'expected the value not to be null'),
    undefined: () => check(actual === undefined, 'expected ' + __show(actual) + ' to be undefined', 'expected the value not to be undefined'),
    exist: () => check(actual !== null && actual !== undefined, 'expected the value to exist, got ' + __show(actual), 'expected ' + __show(actual) + ' not to exist'),
    empty: () => check(size() === 0, 'expected ' + __show(actual) + ' to be empty', 'expected the value not to be empty'),
    NaN: () => check(actual !== actual, 'expected ' + __show(actual) + ' to be NaN', 'expected the value not to be NaN'),
  };
  for (const k of Object.keys(getters)) Object.defineProperty(chain, k, { get: getters[k] });
  const a = (t) => check(__type(actual) === String(t).toLowerCase(), 'expected ' + __show(actual) + ' to be of type ' + t + ', got ' + __type(actual), 'expected ' + __show(actual) + ' not to be of type ' + t);
  const equal = (v) => check(actual === v, 'expected ' + __show(actual) + ' to equal ' + __show(v), 'expected ' + __show(actual) + ' not to equal ' + __show(v));
  const eql = (v) => check(__eql(actual, v), 'expected ' + __show(actual) + ' to deeply equal ' + __show(v), 'expected ' + __show(actual) + ' not to deeply equal ' + __show(v));
  const include = (v) => check(includes(v), 'expected ' + __show(actual) + ' to include ' + __show(v), 'expected ' + __show(actual) + ' not to include ' + __show(v));
  const above = (n) => check(actual > n, 'expected ' + __show(actual) + ' to be above ' + n, 'expected ' + __show(actual) + ' not to be above ' + n);
  const below = (n) => check(actual < n, 'expected ' + __show(actual) + ' to be below ' + n, 'expected ' + __show(actual) + ' not to be below ' + n);
  const least = (n) => check(actual >= n, 'expected ' + __show(actual) + ' to be at least ' + n, 'expected ' + __show(actual) + ' to be below ' + n);
  const most = (n) => check(actual <= n, 'expected ' + __show(actual) + ' to be at most ' + n, 'expected ' + __show(actual) + ' to be above ' + n);
  const lengthOf = (n) => check(size() === n, 'expected length ' + n + ', got ' + size(), 'expected the length not to be ' + n);
  Object.assign(chain, {
    a, an: a, equal, equals: equal, eq: equal, eql, eqls: eql, include, includes: include, contain: include, contains: include,
    above, gt: above, greaterThan: above, below, lt: below, lessThan: below, least, gte: least, most, lte: most,
    within: (lo, hi) => check(actual >= lo && actual <= hi, 'expected ' + __show(actual) + ' to be within ' + lo + '..' + hi, 'expected ' + __show(actual) + ' not to be within ' + lo + '..' + hi),
    match: (re) => check(re.test(String(actual)), 'expected ' + __show(actual) + ' to match ' + re, 'expected ' + __show(actual) + ' not to match ' + re),
    string: (s) => check(typeof actual === 'string' && actual.includes(s), 'expected ' + __show(actual) + ' to contain ' + __show(s), 'expected ' + __show(actual) + ' not to contain ' + __show(s)),
    lengthOf, length: lengthOf,
    property: (name, value) => {
      const has = actual != null && (name in Object(actual));
      if (value === undefined) return check(has, 'expected ' + __show(actual) + ' to have the property ' + __show(name), 'expected the value not to have the property ' + __show(name));
      return check(has && __eql(actual[name], value), 'expected property ' + __show(name) + ' to be ' + __show(value) + ', got ' + __show(has ? actual[name] : undefined), 'expected property ' + __show(name) + ' not to be ' + __show(value));
    },
    keys: (...names) => { const want = names.flat().map(String).sort(); const got = Object.keys(Object(actual)).sort(); return check(__eql(want, got), 'expected keys ' + __show(want) + ', got ' + __show(got), 'expected keys to differ from ' + __show(want)); },
    oneOf: (list) => check(list.some((x) => __eql(x, actual)), 'expected ' + __show(actual) + ' to be one of ' + __show(list), 'expected ' + __show(actual) + ' not to be one of ' + __show(list)),
    status: (code) => typeof code === 'number' ? check(actual && actual.code === code, 'expected status ' + code + ', got ' + (actual && actual.code), 'expected the status not to be ' + code) : check(actual && String(actual.status).toLowerCase() === String(code).toLowerCase(), 'expected status text ' + __show(code) + ', got ' + __show(actual && actual.status), 'expected the status text not to be ' + __show(code)),
    header: (name, value) => { const got = actual && actual.headers && actual.headers.get(name); return value === undefined ? check(got !== undefined, 'expected the header ' + name + ' to be present', 'expected the header ' + name + ' to be absent') : check(got === value, 'expected header ' + name + ' to be ' + __show(value) + ', got ' + __show(got), 'expected header ' + name + ' not to be ' + __show(value)); },
    jsonBody: () => { let ok = true; try { actual.json(); } catch (e) { ok = false; } return check(ok, 'expected the body to be JSON', 'expected the body not to be JSON'); },
    body: (text) => check(actual && actual.text().includes(text), 'expected the body to contain ' + __show(text), 'expected the body not to contain ' + __show(text)),
  });
  return chain;
}
const __headers = (list, writable) => {
  const find = (name) => list.findIndex((h) => h[0].toLowerCase() === String(name).toLowerCase());
  const api = {
    get: (name) => { const i = find(name); return i < 0 ? undefined : list[i][1]; },
    has: (name) => find(name) >= 0,
    all: () => list.map((h) => ({ key: h[0], value: h[1] })),
    toObject: () => Object.fromEntries(list),
  };
  if (writable) {
    api.set = (name, value) => { const i = find(name); if (i < 0) list.push([String(name), String(value)]); else list[i][1] = String(value); };
    api.upsert = (h) => api.set(h.key, h.value);
    api.add = (h) => { list.push([String(h.key), String(h.value)]); };
    api.remove = (name) => { for (let i = list.length - 1; i >= 0; i--) if (list[i][0].toLowerCase() === String(name).toLowerCase()) list.splice(i, 1); };
  }
  return api;
};
const __scope = (base, changes) => ({
  get: (k) => (k in changes ? (changes[k] === null ? undefined : changes[k]) : base[k]),
  has: (k) => (k in changes ? changes[k] !== null : k in base),
  set: (k, v) => { changes[String(k)] = typeof v === 'string' ? v : v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); },
  unset: (k) => { changes[String(k)] = null; },
  clear: () => { for (const k of Object.keys(base)) changes[k] = null; for (const k of Object.keys(changes)) changes[k] = null; },
  toObject: () => { const o = Object.assign({}, base); for (const k of Object.keys(changes)) { if (changes[k] === null) delete o[k]; else o[k] = changes[k]; } return o; },
});
const __req = __ctx.request;
const __res = __ctx.response;
const __lookup = (k) => {
  if (k in __out.locals) return __out.locals[k];
  if (__ctx.data && k in __ctx.data) { const v = __ctx.data[k]; return typeof v === 'string' ? v : JSON.stringify(v); }
  const c = pm.collectionVariables.get(k); if (c !== undefined) return c;
  return pm.environment.get(k);
};
const pm = {
  info: { requestName: __ctx.info.requestName, iteration: __ctx.info.iteration, iterationCount: __ctx.info.iterationCount, eventName: __ctx.event },
  request: {
    get method() { return __req.method; }, set method(v) { __req.method = String(v).toUpperCase(); },
    get url() { return __req.url; }, set url(v) { __req.url = String(v); },
    get body() { return __req.body; }, set body(v) { __req.body = v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v); },
    headers: __headers(__req.headers, true),
  },
  response: __res ? {
    code: __res.code, status: __res.status, responseTime: __res.responseTime, size: __res.size, responseSize: __res.size,
    headers: __headers(__res.headers, false),
    text: () => __res.body,
    json: () => { try { return JSON.parse(__res.body); } catch (e) { throw new Error('The response body is not JSON: ' + e.message); } },
  } : undefined,
  environment: __scope(__ctx.environment, __out.environment),
  collectionVariables: __scope(__ctx.collection, __out.collection),
  iterationData: { get: (k) => (__ctx.data || {})[k], has: (k) => k in (__ctx.data || {}), toObject: () => Object.assign({}, __ctx.data || {}) },
  variables: {
    get: (k) => __lookup(k), has: (k) => __lookup(k) !== undefined,
    set: (k, v) => { __out.locals[String(k)] = typeof v === 'string' ? v : JSON.stringify(v); },
    replaceIn: (text) => String(text).replace(/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/g, (whole, name) => { const v = __lookup(name); return v === undefined ? whole : v; }),
  },
  expect: __expect,
  test: (name, fn) => {
    const entry = { name: String(name), pass: true, error: '' };
    __out.tests.push(entry);
    const fail = (e) => { entry.pass = false; entry.error = String((e && e.message) || e); };
    try { const r = fn(); if (r && typeof r.then === 'function') __pending.push(r.then(() => {}, fail)); } catch (e) { fail(e); }
  },
  execution: { setNextRequest: (name) => { __out.nextRequest = name === null || name === undefined ? null : String(name); }, skipRequest: () => { __out.skipRequest = true; } },
  sendRequest: () => { throw new Error('pm.sendRequest is not available: scripts run in a sandbox without network access.'); },
};
pm.test.skip = (name) => { __out.tests.push({ name: String(name), pass: true, error: '', skipped: true }); };
pm.globals = pm.collectionVariables;
pm.setNextRequest = pm.execution.setNextRequest;
if (pm.response) {
  const have = { status: (c) => __expect(pm.response).status(c), header: (n, v) => __expect(pm.response).header(n, v), jsonBody: () => __expect(pm.response).jsonBody(), body: (t) => __expect(pm.response).body(t) };
  const be = {};
  const cls = { ok: [200, 299], success: [200, 299], redirection: [300, 399], clientError: [400, 499], serverError: [500, 599], error: [400, 599], info: [100, 199] };
  for (const k of Object.keys(cls)) Object.defineProperty(be, k, { get: () => { if (pm.response.code < cls[k][0] || pm.response.code > cls[k][1]) throw new Error('expected the status to be ' + k + ' (' + cls[k][0] + '-' + cls[k][1] + '), got ' + pm.response.code); return true; } });
  pm.response.to = { have, be, not: { have: { status: (c) => __expect(pm.response).not.status(c), header: (n) => __expect(pm.response).not.header(n) } } };
}
const devvy = pm;
const expect = __expect;
const test = pm.test;
`;

/** The code handed to the sandbox: the API above, then the user's script, then the collected results. */
export function wrapScript(code: string): string {
  return `${PRELUDE}
let __error = '';
try {
  await (async () => {
${code}
  })();
  await Promise.all(__pending);
} catch (e) { __error = String((e && e.message) || e); }
return { ok: !__error, error: __error, tests: __out.tests, request: __req, environment: __out.environment, collection: __out.collection, locals: __out.locals, nextRequest: __out.nextRequest, hasNext: 'nextRequest' in __out, skipRequest: __out.skipRequest };`;
}

/** What a sandbox answers: the same shape as the user-tool sandbox's result. */
export interface SandboxResult { ok: boolean; text?: string; json?: boolean; error?: string; logs: string[] }
/** Runs wrapped script code in a sandbox: (code, JSON input, time limit) -> result. */
export type Exec = (wrapped: string, input: string, timeoutMs: number, signal?: AbortSignal) => Promise<SandboxResult>;

/**
 * Runs the same wrapped code in this realm. For unit tests only (jsdom has no Worker); the app
 * always uses its frame sandbox (rest-scripts.ts) and the CLI its QuickJS sandbox.
 */
export const inlineExec: Exec = async (wrapped, input) => {
  const logs: string[] = [];
  const fmt = (a: unknown[]) => a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  const con = { log: (...a: unknown[]) => logs.push(fmt(a)), info: (...a: unknown[]) => logs.push(fmt(a)), warn: (...a: unknown[]) => logs.push(`warn: ${fmt(a)}`), error: (...a: unknown[]) => logs.push(`error: ${fmt(a)}`) };
  try {
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    const value = await new AsyncFunction('input', 'options', 'vars', 'console', wrapped)(input, {}, {}, con);
    return { ok: true, text: JSON.stringify(value), json: true, logs };
  } catch (e) { return { ok: false, error: String((e as Error)?.message ?? e), logs }; }
};

export const SCRIPT_TIMEOUT_MS = 5000;
const emptyOutcome = (ctx: ScriptContext, patch: Partial<ScriptOutcome> = {}): ScriptOutcome =>
  ({ ok: true, error: '', logs: [], tests: [], request: ctx.request, environment: {}, collection: {}, locals: { ...(ctx.locals ?? {}) }, skipRequest: false, ...patch });

/** Run one script. An empty script does nothing and costs nothing. Never throws. */
export async function runScript(code: string, ctx: ScriptContext, o: { exec: Exec; timeoutMs?: number; signal?: AbortSignal }): Promise<ScriptOutcome> {
  if (!code || !code.trim()) return emptyOutcome(ctx);
  const exec = o.exec;
  let r: SandboxResult;
  try { r = await exec(wrapScript(code), JSON.stringify(ctx), o.timeoutMs ?? SCRIPT_TIMEOUT_MS, o.signal); }
  catch (e) { return emptyOutcome(ctx, { ok: false, error: String((e as Error)?.message ?? e) }); }
  if (!r.ok) {
    // A syntax error or the time limit: nothing from the script can be trusted.
    const msg = (r.error ?? 'The script failed.').replace('the tool ran longer', 'the script ran longer');
    return emptyOutcome(ctx, { ok: false, error: msg, logs: r.logs ?? [] });
  }
  let v: any;
  try { v = JSON.parse(r.text ?? ''); } catch { return emptyOutcome(ctx, { ok: false, error: 'The script returned no result.', logs: r.logs ?? [] }); }
  const req = v.request ?? ctx.request;
  return {
    ok: !!v.ok, error: String(v.error ?? ''), logs: r.logs ?? [],
    tests: Array.isArray(v.tests) ? v.tests.map((t: any) => ({ name: String(t.name), pass: !!t.pass, error: String(t.error ?? ''), ...(t.skipped ? { skipped: true } : {}) })) : [],
    request: { method: String(req.method ?? ctx.request.method), url: String(req.url ?? ctx.request.url), headers: Array.isArray(req.headers) ? req.headers.map((h: any) => [String(h[0]), String(h[1])] as [string, string]) : ctx.request.headers, body: req.body === null || req.body === undefined ? null : String(req.body) },
    environment: v.environment ?? {}, collection: v.collection ?? {}, locals: v.locals ?? {},
    nextRequest: v.hasNext ? (v.nextRequest ?? null) : undefined, skipRequest: !!v.skipRequest,
  };
}

/** Apply a script's variable changes to a plain map. */
export function applyChanges(base: Record<string, string>, changes: Record<string, string | null>): Record<string, string> {
  const out = { ...base };
  for (const [k, v] of Object.entries(changes)) { if (v === null) delete out[k]; else out[k] = v; }
  return out;
}

export const SCRIPT_SNIPPETS: { label: string; event: 'prerequest' | 'test'; code: string }[] = [
  { label: 'Status is 200', event: 'test', code: "pm.test('status is 200', () => {\n  pm.response.to.have.status(200);\n});\n" },
  { label: 'JSON value check', event: 'test', code: "pm.test('has an id', () => {\n  const body = pm.response.json();\n  pm.expect(body.id).to.exist;\n});\n" },
  { label: 'Save a value for later requests', event: 'test', code: "pm.environment.set('token', pm.response.json().access_token);\n" },
  { label: 'Response time under 500 ms', event: 'test', code: "pm.test('fast enough', () => {\n  pm.expect(pm.response.responseTime).to.be.below(500);\n});\n" },
  { label: 'Header check', event: 'test', code: "pm.test('is JSON', () => {\n  pm.expect(pm.response.headers.get('content-type')).to.include('application/json');\n});\n" },
  { label: 'Set a header', event: 'prerequest', code: "pm.request.headers.set('X-Request-ID', String(Date.now()));\n" },
  { label: 'Set a variable', event: 'prerequest', code: "pm.variables.set('now', new Date().toISOString());\n" },
  { label: 'Choose the next request (runs)', event: 'test', code: "// In a collection run: jump to a request by name, or pass null to stop.\npm.execution.setNextRequest('Request name');\n" },
];
