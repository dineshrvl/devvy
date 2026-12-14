/**
 * The Dmeter runtime that generated k6 scripts embed, run here in Node with stand-ins for k6's modules:
 * ${variables} and functions, JSONPath, XPath, CSV, extractors, assertions, timers, transactions.
 */
import { describe, expect, it } from 'vitest';
import RUNTIME from '../src/core/plan/runtime.k6.js?raw';
import { openModelStages, planToK6 } from '../src/core/plan/k6gen';
import { newPlan, newNode } from '../src/core/plan/model';
import { loginPlan } from './helpers/plans';

type Rt = Record<string, any>;
function runtime(setup: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  const metrics: { name: string; v: unknown; tags: unknown }[] = [];
  const logs: string[] = [];
  const slept: number[] = [];
  class M { constructor(public name: string) {} add(v: unknown, tags: unknown) { metrics.push({ name: this.name, v, tags }); } }
  const responses: Record<string, { status: number; body: string; headers?: Record<string, string> }> = {};
  const requests: { method: string; url: string; body: unknown; opts: any }[] = [];
  const http = {
    request(method: string, url: string, body: unknown, opts: unknown) {
      requests.push({ method, url, body, opts });
      const r = responses[url.split('?')[0]] ?? { status: 200, body: '{}' };
      return { status: r.status, status_text: `${r.status} OK`, body: r.body, headers: r.headers ?? {}, timings: { duration: 12, waiting: 10, connecting: 1, tls_handshaking: 0 }, error: '', error_code: 0 };
    },
    file: (d: unknown) => d, CookieJar: class {},
  };
  const fn = new Function('__ENV', 'console', `${RUNTIME}\nreturn dmeterRuntime;`);
  const make = fn(env, { log: (m: string) => logs.push(m), warn: (m: string) => logs.push(`W ${m}`), error: (m: string) => logs.push(`E ${m}`) });
  const checks: Record<string, boolean>[] = [];
  const D: Rt = make({
    http, check: (v: unknown, c: Record<string, (x: unknown) => boolean>) => { checks.push(Object.fromEntries(Object.entries(c).map(([k, f]) => [k, f(v)]))); return true; },
    sleep: (s: number) => slept.push(s), exec: { vu: { idInTest: 1 }, scenario: { iterationInTest: 0 }, instance: { vusActive: 1 }, test: { abort: () => { throw new Error('aborted'); } } },
    encoding: { b64encode: (s: string) => Buffer.from(s).toString('base64'), b64decode: (s: string) => Buffer.from(s, 'base64').toString() },
    Trend: M, Rate: M, Counter: M,
  }, setup);
  return { D, metrics, logs, slept, responses, requests, checks };
}

describe('variables and functions', () => {
  it('substitutes ${var}, leaves unknown ones, and evaluates nested functions', () => {
    const { D } = runtime({ properties: { env: 'qa' } }, { TOKEN: 'secret' });
    D.V.user = 'ann'; D.V.n = '3';
    expect(D.sub('hi ${user} ${missing}')).toBe('hi ann ${missing}');
    expect(D.sub('${__P(env)}-${__P(nope,dflt)}-${__property(env)}')).toBe('qa-dflt-qa');
    expect(D.sub('${__env(TOKEN)}|${__env(NOPE,,fallback)}')).toBe('secret|fallback');
    expect(D.sub('${__Random(5,5,r)}')).toBe('5');
    expect(D.V.r).toBe('5');
    expect(D.sub('${__UUID}')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(Number(D.sub('${__time()}'))).toBeGreaterThan(1.7e12);
    expect(D.sub('${__time(yyyy)}')).toBe(String(new Date().getFullYear()));
    expect([D.sub('${__counter(TRUE,c)}'), D.sub('${__counter(TRUE,c)}')]).toEqual(['1', '2']);
    expect(D.sub('${__intSum(${n},4,s)}')).toBe('7');
    expect(D.sub('${__jexl3("${user}" == "ann")}')).toBe('true');
    expect(D.sub('${__javaScript(${n} * 2)}')).toBe('6');
    expect(D.sub('${__urlencode(a b&c)}')).toBe('a+b%26c');
    expect(D.sub('${__base64Encode(hi)}')).toBe('aGk=');
    expect(D.sub('\\${user}')).toBe('${user}');
    expect(D.sub('${__threadNum}')).toBe('1');
  });

  it('gives JavaScript snippets vars, props and prev', () => {
    const { D, responses } = runtime();
    responses['http://h/x'] = { status: 201, body: 'created' };
    D.http('x', { domain: 'h', path: '/x' });
    D.snippet((o: Rt) => { o.vars.put('code', o.prev.getResponseCode()); o.props.put('p', 'v'); o.vars.put('body', o.prev.getResponseDataAsString()); });
    expect(D.V).toMatchObject({ code: '201', body: 'created' });
    expect(D.P.p).toBe('v');
  });
});

describe('JSONPath and XPath', () => {
  const doc = { store: { book: [{ title: 'A', price: 5, tags: ['x'] }, { title: 'B', price: 15 }, { title: 'C', price: 8 }] }, id: 7 };
  it.each([
    ['$.id', [7]], ['$.store.book[0].title', ['A']], ['$.store.book[*].title', ['A', 'B', 'C']], ['$..title', ['A', 'B', 'C']],
    ['$.store.book[-1].title', ['C']], ['$.store.book[0,2].price', [5, 8]], ['$.store.book[1:].title', ['B', 'C']],
    ["$.store.book[?(@.price < 10)].title", ['A', 'C']], ["$['store']['book'][1]['title']", ['B']], ['$.nope', []], ['id', [7]],
  ])('%s', (p, want) => { expect(runtime().D.jsonPath(doc, p)).toEqual(want); });

  it('finds XML text and attributes by path, with namespaces ignored', () => {
    const { D } = runtime();
    const xml = '<?xml version="1.0"?><s:Envelope xmlns:s="x"><s:Body><r><user id="7"><name>Ann &amp; co</name></user><user id="8"><name><![CDATA[Bob]]></name></user></r></s:Body></s:Envelope>';
    expect(D.xmlAll(xml, '//user/name')).toEqual(['Ann & co', 'Bob']);
    expect(D.xmlAll(xml, '//user/@id')).toEqual(['7', '8']);
    expect(D.xmlAll(xml, '/Envelope/Body/r/user/name/text()')).toEqual(['Ann & co', 'Bob']);
    expect(D.xmlAll(xml, '//missing')).toEqual([]);
  });

  it('reads CSV, quoted or not', () => {
    const { D } = runtime();
    expect(D.parseCsv('a,b\n"x, y","say ""hi"""\n\n1,2\r\n', ',', true)).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
    expect(D.parseCsv('a;b\n1;2', ';', false)).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('samples, extractors and assertions', () => {
  it('builds the request from defaults, parameters, headers and auth', () => {
    const { D, requests } = runtime();
    D.V.id = '4';
    D.http('Get', { method: 'GET', path: '/item', params: [{ name: 'id', value: '${id}' }, { name: 'q', value: 'a b', encode: true }], headers: [['X-A', '1']], auth: [{ url: 'https://api.example.com', username: 'u', password: 'p', mechanism: 'BASIC' }], defaults: [{ protocol: 'https', domain: 'api.example.com', port: '443', path: '', params: [] }] });
    expect(requests[0].url).toBe('https://api.example.com/item?id=4&q=a%20b');
    expect(requests[0].opts.headers).toEqual({ 'X-A': '1', Authorization: `Basic ${Buffer.from('u:p').toString('base64')}` });
    D.http('Post', { method: 'POST', domain: 'h', port: '8080', path: 'form', params: [{ name: 'a', value: '1' }] });
    expect(requests[1]).toMatchObject({ url: 'http://h:8080/form', body: 'a=1' });
    expect(requests[1].opts.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  it('extracts with JSON, regex, boundary and XPath extractors (match numbers, defaults, _matchNr)', () => {
    const { D, responses } = runtime();
    responses['http://h/j'] = { status: 200, body: JSON.stringify({ items: [{ id: 1 }, { id: 2 }], token: 't' }), headers: { 'X-Req': 'r1' } };
    const s = D.http('j', { domain: 'h', path: '/j' });
    D.extractJson(s, 'tok;ids;none', '$.token;$.items[*].id;$.x', '1;-1;1', 'NF;;DEF', true);
    expect(D.V).toMatchObject({ tok: 't', ids_1: '1', ids_2: '2', ids_matchNr: '2', ids_ALL: '1,2', none: 'DEF' });
    D.extractRegex(s, 'false', 'rid', '"id":(\\d+)', '$1$', '2', 'NONE', false);
    expect(D.V.rid).toBe('2');
    expect(D.V.rid_g1).toBe('2');
    D.extractRegex(s, 'true', 'hdr', 'X-Req: (\\w+)', '$1$', '1', '', false);
    expect(D.V.hdr).toBe('r1');
    D.extractRegex(s, 'false', 'nope', 'zzz(\\d)', '$1$', '1', 'NONE', false);
    expect(D.V.nope).toBe('NONE');
    D.extractBoundary(s, 'false', 'b', '"token":"', '"', '1', '', false);
    expect(D.V.b).toBe('t');
  });

  it('asserts like JMeter, failing the sample and recording a k6 check', () => {
    const { D, responses, checks } = runtime();
    responses['http://h/a'] = { status: 200, body: '{"name":"Ann","n":null}' };
    const s = D.http('a', { domain: 'h', path: '/a' });
    D.assertResponse(s, 'code', { field: 'Assertion.response_code', rule: 'equals', patterns: ['200'] });
    D.assertResponse(s, 'body', { field: 'Assertion.response_data', rule: 'contains', patterns: ['Ann', 'B[o]b'], or: true });
    D.assertJson(s, 'json', { path: '$.name', validate: true, expected: 'Ann' });
    D.assertJson(s, 'null', { path: '$.n', validate: true, expectNull: true });
    D.assertDuration(s, 'fast', '100');
    D.assertSize(s, 'size', 'SizeAssertion.response_data', 3, '5');
    expect(s.ok).toBe(true);
    D.assertResponse(s, 'not', { field: 'Assertion.response_data', rule: 'substring', not: true, patterns: ['Ann'] });
    expect(s.ok).toBe(false);
    expect(s.failureMessage).toMatch(/expected not to contain/);
    expect(checks.map((c) => Object.values(c)[0])).toEqual([true, true, true, true, true, true, false]);
  });

  it('times transactions without timers, and marks them failed when a child fails', () => {
    const { D, metrics, slept } = runtime();
    D.tx('T', false, () => { const s = D.http('x', { domain: 'h' }); s.ok = false; D.end(s, null); D.wait(200); });
    expect(slept).toEqual([0.2]);
    const tx = metrics.find((m) => m.name === 'dmeter_sample' && (m.tags as Rt).proto === 'tx')!;
    expect(tx.tags).toMatchObject({ name: 'T', ok: 'false' });
    expect(tx.v as number).toBeLessThan(150);
  });

  it('records results-tree samples within its limits', () => {
    const { D, logs } = runtime({ record: { max: 2, maxBody: 5, errorsOnly: false, debug: false, vus: 1 } });
    for (let i = 0; i < 4; i++) D.end(D.http(`s${i}`, { domain: 'h' }), null);
    const rec = logs.filter((l) => l.startsWith('DMETER_RT ')).map((l) => JSON.parse(l.slice(10)));
    expect(rec.map((r) => r.label)).toEqual(['s0', 's1']);
    expect(rec[0].body).toMatch(/^\{\}/);
  });

  it('runs CSV lines, counters and random variables', () => {
    const { D } = runtime();
    const rows = D.parseCsv('user,pw\nann,1\nbob,2\n', ',', false);
    D.csvNext('c', rows, { names: [], ignoreFirst: false, recycle: true, stopThread: false, mode: 'shareMode.thread' });
    expect(D.V).toMatchObject({ user: 'ann', pw: '1' });
    D.csvNext('c', rows, { names: [], ignoreFirst: false, recycle: true, stopThread: false, mode: 'shareMode.thread' });
    D.csvNext('c', rows, { names: [], ignoreFirst: false, recycle: true, stopThread: false, mode: 'shareMode.thread' });
    expect(D.V.user).toBe('ann');
    D.counter('k', { start: '1', incr: '2', end: '', format: '000', name: 'n', perUser: true });
    D.counter('k', { start: '1', incr: '2', end: '', format: '000', name: 'n', perUser: true });
    expect(D.V.n).toBe('003');
    D.randomVar({ name: 'r', format: 'U_00', min: '5', max: '5' });
    expect(D.V.r).toBe('U_05');
  });

  it('takes the shared CSV line from k6\'s test-wide iteration number (unique across nodes)', () => {
    const rows = [['a'], ['b'], ['c'], ['d']];
    const { D } = runtime({}, { DMETER_NODE_INDEX: '1', DMETER_NODE_COUNT: '2' });
    D.csvNext('c', rows, { names: ['x'], recycle: true, mode: 'shareMode.all' });
    expect(D.V.x).toBe('a');
  });
});

describe('generated scripts', () => {
  it('maps thread groups to k6 executors', () => {
    const plan = newPlan();
    const tg = plan.children[0];
    const opts = () => JSON.parse(/export const options = (\{[\s\S]*?\n\});/.exec(planToK6(plan).script)![1]).scenarios.Users_0;
    tg.props = { ...tg.props, threads: '10', rampUp: '5', loops: '3' };
    expect(opts()).toMatchObject({ executor: 'per-vu-iterations', vus: 10, iterations: 3 });
    tg.props = { ...tg.props, loops: '-1', scheduler: true, duration: '60', delay: '2' };
    expect(opts()).toMatchObject({ executor: 'ramping-vus', startVUs: 0, stages: [{ duration: '5s', target: 10 }, { duration: '55s', target: 10 }], startTime: '2s' });
    tg.props = { ...tg.props, executor: 'constant-arrival-rate', rate: '20' };
    expect(opts()).toMatchObject({ executor: 'constant-arrival-rate', rate: 1200, timeUnit: '1m', duration: '60s', preAllocatedVUs: 10, maxVUs: 20 });
  });

  it('turns the JMeter open-model schedule into arrival-rate stages', () => {
    expect(openModelStages('rate(0/sec) random_arrivals(30 sec) rate(10/sec) random_arrivals(1 min) rate(10/sec)')).toEqual({ startRate: 0, stages: [{ duration: '30s', target: 600 }, { duration: '60s', target: 600 }] });
    expect(openModelStages('rate(60/min) random_arrivals(10 s) pause(5 s)')).toEqual({ startRate: 60, stages: [{ duration: '10s', target: 60 }, { duration: '0s', target: 0 }, { duration: '5s', target: 0 }] });
    expect(openModelStages('nonsense')).toBeNull();
  });

  it('puts no secret in the script, lists data files and hosts, and warns about what it cannot run', () => {
    const plan = loginPlan(8080);
    const tg = plan.children.find((c) => c.type === 'ThreadGroup')!;
    tg.children.push(newNode('JsPostProcessor', 'groovy one', { language: 'groovy', script: 'log.info("x")' }));
    const g = planToK6(plan);
    expect(g.files).toEqual(['users.csv']);
    expect(g.hosts).toEqual(['127.0.0.1']);
    expect(g.warnings.join('\n')).toMatch(/groovy one: groovy scripts run in JMeter only/);
    expect(g.script).toContain('${__env(DM_TEST_PW,none)}');
    expect(g.script).toContain('export function Users_0()');
    expect(g.shape).toMatchObject({ vus: 2, iterations: 6 });
  });
});
