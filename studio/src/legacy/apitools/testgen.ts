/**
 * Test generation from an OpenAPI specification, on the device. A list of test cases is
 * derived from each operation's schema, then written out for one target framework.
 */
import { buildRequest, deref, listOperations, mergeAllOf, pickBody, queryString, serverUrl, type BuiltRequest, type Json, type Operation, type Security } from './openapi';

export type CaseKind = 'happy' | 'missing-required' | 'wrong-type' | 'boundary' | 'no-auth';
export interface TestCase {
  name: string; kind: CaseKind; op: Operation; request: BuiltRequest;
  /** Accepted status codes. Empty when `any4xx` is set. */
  expect: number[];
  /** Accept every status from 400 to 499. Set for invalid-input cases when the operation declares no usable 4xx response. */
  any4xx?: boolean;
  /** Where the expected statuses come from; written as a comment in the generated test. */
  note?: string;
  auth: boolean;
}
export interface GenOptions {
  target: TargetId; baseUrl?: string;
  /** required-field omission, wrong types and out-of-range values */
  negative?: boolean; auth?: boolean; useExamples?: boolean;
  /** check documented response bodies' required top-level fields on success */
  checkBody?: boolean;
  /** limit to operations with one of these tags or ids; empty means all */
  only?: string[];
}
export type TargetId = 'pytest' | 'jest' | 'postman' | 'k6' | 'restassured' | 'curl';
export const TARGETS: { id: TargetId; label: string; file: string; language: string }[] = [
  { id: 'pytest', label: 'Python: pytest + requests', file: 'test_api.py', language: 'python' },
  { id: 'jest', label: 'JavaScript: Jest or Vitest + fetch', file: 'api.test.js', language: 'javascript' },
  { id: 'postman', label: 'Postman collection v2.1', file: 'api.postman_collection.json', language: 'json' },
  { id: 'k6', label: 'k6 script', file: 'api.k6.js', language: 'javascript' },
  { id: 'restassured', label: 'Java: REST Assured + JUnit 5', file: 'ApiTest.java', language: 'java' },
  { id: 'curl', label: 'Shell script with cURL', file: 'api-tests.sh', language: 'shell' },
];

const NOT_INPUT_ERRORS = [401, 403, 404];
export interface ErrorExpectation { expect: number[]; any4xx: boolean; note: string }

/**
 * The statuses an invalid-input case accepts, from the operation's declared responses.
 * Declared 4xx codes are used as they are, except 401 and 403 (missing or refused credentials,
 * which have their own case) and 404 (the addressed thing does not exist, which says nothing
 * about the input). A declared 4XX range, or no other declared 4xx, gives "any 4xx"; the note
 * says which, so the fallback is visible in the generated file.
 */
export function errorExpectation(op: Operation): ErrorExpectation {
  const statuses = op.responses.map((r) => String(r.status));
  const declared = [...new Set(statuses.map(Number).filter((n) => Number.isInteger(n) && n >= 400 && n < 500 && !NOT_INPUT_ERRORS.includes(n)))].sort((a, b) => a - b);
  if (declared.length) return { expect: declared, any4xx: false, note: `Expected status ${declared.join(' or ')}: the 4xx responses the specification declares for ${op.method} ${op.path} (401, 403 and 404 are not counted).` };
  if (statuses.some((s) => /^4XX$/i.test(s))) return { expect: [], any4xx: true, note: `Any 4xx status is accepted: the specification declares the range 4XX for ${op.method} ${op.path}.` };
  return { expect: [], any4xx: true, note: `FALLBACK: the specification declares no 4xx response for ${op.method} ${op.path} (401, 403 and 404 are not counted), so any 4xx status is accepted. Declare the error response in the specification, or set the exact status here.` };
}
/** "400 or 422", or "any 4xx". */
export const expectLabel = (c: Pick<TestCase, 'expect' | 'any4xx'>) => (c.any4xx ? 'any 4xx' : c.expect.join(' or '));
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function successCodes(op: Operation): number[] {
  const doc = op.responses.map((r) => Number(r.status)).filter((n) => n >= 200 && n < 300);
  if (doc.length) return doc;
  return op.responses.some((r) => r.status === 'default' || /^2XX$/i.test(r.status)) || !op.responses.length ? [200, 201, 202, 204] : [200, 201, 204];
}

function wrongValue(schema: Json): Json {
  const t = Array.isArray(schema?.type) ? schema.type[0] : schema?.type;
  if (t === 'string') return 12345;
  if (t === 'integer' || t === 'number') return 'not-a-number';
  if (t === 'boolean') return 'not-a-boolean';
  if (t === 'array') return 'not-an-array';
  if (t === 'object') return 'not-an-object';
  return undefined;
}
/** Values just outside what the schema allows, with a label. */
export function boundaryValues(schema: Json): { label: string; value: Json }[] {
  const out: { label: string; value: Json }[] = [];
  if (!schema || typeof schema !== 'object') return out;
  if (typeof schema.minimum === 'number') out.push({ label: `below minimum ${schema.minimum}`, value: schema.minimum - 1 });
  if (typeof schema.maximum === 'number') out.push({ label: `above maximum ${schema.maximum}`, value: schema.maximum + 1 });
  if (typeof schema.minLength === 'number' && schema.minLength > 0) out.push({ label: `shorter than ${schema.minLength}`, value: 'x'.repeat(schema.minLength - 1) });
  if (typeof schema.maxLength === 'number' && schema.maxLength < 10_000) out.push({ label: `longer than ${schema.maxLength}`, value: 'x'.repeat(schema.maxLength + 1) });
  if (Array.isArray(schema.enum) && schema.enum.length) out.push({ label: 'not in enum', value: typeof schema.enum[0] === 'number' ? -987654 : '__not_an_allowed_value__' });
  if (typeof schema.minItems === 'number' && schema.minItems > 0) out.push({ label: `fewer than ${schema.minItems} items`, value: [] });
  return out;
}

/** The test cases for a spec: one success case per operation, then negative and auth cases where the schema supports them. */
export function buildCases(spec: Json, o: Partial<GenOptions> = {}): TestCase[] {
  const cases: TestCase[] = [];
  const only = new Set(o.only ?? []);
  for (const op of listOperations(spec)) {
    if (only.size && !only.has(op.id) && !op.tags.some((t) => only.has(t))) continue;
    const ex = { useExamples: o.useExamples !== false };
    const happy = buildRequest(spec, op, ex);
    const needsAuth = op.security.length > 0;
    const bad = errorExpectation(op);
    cases.push({ name: `${op.method} ${op.path} succeeds`, kind: 'happy', op, request: happy, expect: successCodes(op), auth: needsAuth });
    if (o.negative !== false) {
      const body = pickBody(op);
      const schema = body && /json/i.test(body.contentType) ? mergeAllOf(spec, body.schema) : null;
      if (schema?.properties && happy.body && typeof happy.body === 'object' && !Array.isArray(happy.body)) {
        for (const field of (schema.required ?? []).slice(0, 3)) {
          if (!(field in happy.body)) continue;
          const b = clone(happy.body); delete b[field];
          cases.push({ name: `${op.method} ${op.path} rejects a body without ${field}`, kind: 'missing-required', op, request: { ...happy, body: b, bodyText: JSON.stringify(b, null, 2) }, expect: bad.expect, any4xx: bad.any4xx, note: bad.note, auth: needsAuth });
        }
        const props = Object.entries<Json>(schema.properties).map(([k, v]) => [k, deref(spec, v)] as const).filter(([k]) => k in happy.body);
        const typed = props.find(([, v]) => wrongValue(v) !== undefined && !v?.readOnly);
        if (typed) {
          const b = clone(happy.body); b[typed[0]] = wrongValue(typed[1]);
          cases.push({ name: `${op.method} ${op.path} rejects the wrong type for ${typed[0]}`, kind: 'wrong-type', op, request: { ...happy, body: b, bodyText: JSON.stringify(b, null, 2) }, expect: bad.expect, any4xx: bad.any4xx, note: bad.note, auth: needsAuth });
        }
        let n = 0;
        for (const [k, v] of props) {
          for (const bv of boundaryValues(v)) {
            if (n >= 4) break;
            const b = clone(happy.body); b[k] = bv.value;
            cases.push({ name: `${op.method} ${op.path} rejects ${k} ${bv.label}`, kind: 'boundary', op, request: { ...happy, body: b, bodyText: JSON.stringify(b, null, 2) }, expect: bad.expect, any4xx: bad.any4xx, note: bad.note, auth: needsAuth });
            n++;
          }
        }
      }
      for (const p of op.parameters.filter((x) => x.in === 'query' && x.required).slice(0, 2)) {
        const q = happy.query.filter(([k]) => k !== p.name);
        cases.push({ name: `${op.method} ${op.path} rejects a request without the ${p.name} query parameter`, kind: 'missing-required', op, request: { ...happy, query: q }, expect: bad.expect, any4xx: bad.any4xx, note: bad.note, auth: needsAuth });
      }
      for (const p of op.parameters.filter((x) => x.in === 'query').slice(0, 6)) {
        for (const bv of boundaryValues(deref(spec, p.schema)).filter((x) => typeof x.value !== 'object').slice(0, 2)) {
          const q = happy.query.filter(([k]) => k !== p.name).concat([[p.name, String(bv.value)]]);
          cases.push({ name: `${op.method} ${op.path} rejects ${p.name} ${bv.label}`, kind: 'boundary', op, request: { ...happy, query: q }, expect: bad.expect, any4xx: bad.any4xx, note: bad.note, auth: needsAuth });
        }
      }
    }
    if (o.auth !== false && needsAuth) cases.push({ name: `${op.method} ${op.path} refuses a request without credentials`, kind: 'no-auth', op, request: happy, expect: [401, 403], auth: false });
  }
  return cases;
}

/** Top-level fields a successful response must have, from the documented schema. */
function requiredResponseFields(spec: Json, op: Operation): string[] {
  const res = op.responses.find((r) => /^2/.test(r.status) && r.schema && /json/i.test(r.contentType ?? 'json'));
  if (!res) return [];
  const s = mergeAllOf(spec, res.schema);
  return s?.type === 'object' || s?.properties ? (s.required ?? []).filter((f: string) => !deref(spec, s.properties?.[f])?.writeOnly).slice(0, 8) : [];
}

const ident = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'case';
function uniqueNames(cases: TestCase[], style: (s: string) => string): string[] {
  const seen = new Map<string, number>();
  return cases.map((c) => { const base = style(c.name); const n = (seen.get(base) ?? 0) + 1; seen.set(base, n); return n === 1 ? base : `${base}_${n}`; });
}
const camel = (s: string) => ident(s).replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const pathAndQuery = (r: BuiltRequest) => `${r.path}${queryString(r.query)}`;
const plainHeaders = (r: BuiltRequest) => Object.entries(r.headers);
const firstSec = (c: TestCase): Security | undefined => (c.auth ? c.op.security.find((s) => s.kind !== 'other') : undefined);
const isJson = (r: BuiltRequest) => /json/i.test(r.contentType ?? '');
const pyLit = (v: Json, indent = 4): string => JSON.stringify(v, null, 4).replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None').split('\n').join(`\n${' '.repeat(indent)}`);
const jq = (s: string) => JSON.stringify(s);
const header = (title: string, cases: TestCase[], c: string) => [
  `${c} Tests for ${title}, generated from its OpenAPI specification by Devvy.`,
  `${c} ${cases.length} cases: ${(['happy', 'missing-required', 'wrong-type', 'boundary', 'no-auth'] as CaseKind[]).map((k) => `${cases.filter((x) => x.kind === k).length} ${k}`).join(', ')}.`,
  `${c} Example values come from the schemas. Replace ids and other values that must exist on your server.`,
];

function pytest(spec: Json, cases: TestCase[], o: GenOptions, base: string): string {
  const names = uniqueNames(cases, (s) => `test_${ident(s)}`);
  const out = [...header(spec.info?.title ?? 'the API', cases, '#'), 'import os', '', 'import pytest', 'import requests', '',
    `BASE_URL = os.environ.get("API_BASE_URL", ${jq(base)})`, 'TOKEN = os.environ.get("API_TOKEN", "")', 'API_KEY = os.environ.get("API_KEY", "")', 'BASIC_USER = os.environ.get("API_USER", "")', 'BASIC_PASSWORD = os.environ.get("API_PASSWORD", "")', 'TIMEOUT = 30', '', ''];
  cases.forEach((c, i) => {
    const r = c.request; const sec = firstSec(c);
    out.push(`def ${names[i]}():`);
    if (c.note) out.push(`    # ${c.note}`);
    out.push(`    headers = ${pyLit(Object.fromEntries(plainHeaders(r).filter(([k]) => !(isJson(r) && k === 'Content-Type'))))}`);
    out.push(`    params = ${pyLit(r.query.map(([k, v]) => [k, v]))}`);
    const kw = ['headers=headers', 'params=params', 'timeout=TIMEOUT'];
    if (sec?.kind === 'bearer') out.push('    headers["Authorization"] = f"Bearer {TOKEN}"');
    else if (sec?.kind === 'apiKeyHeader') out.push(`    headers[${jq(sec.name)}] = API_KEY`);
    else if (sec?.kind === 'apiKeyQuery') out.push(`    params.append([${jq(sec.name)}, API_KEY])`);
    else if (sec?.kind === 'apiKeyCookie') kw.push(`cookies={${jq(sec.name)}: API_KEY}`);
    else if (sec?.kind === 'basic') kw.push('auth=(BASIC_USER, BASIC_PASSWORD)');
    if (r.body !== undefined) kw.push(isJson(r) ? `json=${pyLit(r.body, 8)}` : /urlencoded|multipart/.test(r.contentType ?? '') && typeof r.body === 'object' ? `data=${pyLit(r.body, 8)}` : `data=${jq(r.bodyText ?? '')}`);
    out.push(`    response = requests.request(${jq(r.method)}, f"{BASE_URL}${r.path.replace(/[{}]/g, (m) => m + m)}", ${kw.join(', ')})`);
    out.push(c.any4xx ? '    assert 400 <= response.status_code < 500, response.text' : `    assert response.status_code in ${JSON.stringify(c.expect)}, response.text`);
    if (c.kind === 'happy' && o.checkBody !== false) {
      const fields = requiredResponseFields(spec, c.op);
      if (fields.length) { out.push('    if response.status_code != 204 and response.content:', '        body = response.json()', `        for field in ${JSON.stringify(fields)}:`, '            assert field in body, f"missing {field}"'); }
    }
    out.push('', '');
  });
  return `${out.join('\n').trimEnd()}\n`;
}

function jsAuth(sec: Security | undefined, env: (n: string) => string): string[] {
  if (sec?.kind === 'bearer') return [`headers['Authorization'] = \`Bearer \${${env('API_TOKEN')}}\`;`];
  if (sec?.kind === 'apiKeyHeader') return [`headers[${jq(sec.name)}] = ${env('API_KEY')};`];
  if (sec?.kind === 'apiKeyCookie') return [`headers['Cookie'] = \`${sec.name}=\${${env('API_KEY')}}\`;`];
  if (sec?.kind === 'basic') return [`headers['Authorization'] = 'Basic ' + ${env('API_BASIC')};`];
  return [];
}
const jsUrl = (c: TestCase, sec: Security | undefined, env: (n: string) => string) => {
  const p = pathAndQuery(c.request);
  return sec?.kind === 'apiKeyQuery' ? `\`\${BASE_URL}${p}${p.includes('?') ? '&' : '?'}${encodeURIComponent(sec.name)}=\${${env('API_KEY')}}\`` : `\`\${BASE_URL}${p.replace(/`/g, '\\`').replace(/\$\{/g, '\\${')}\``;
};

function jest(spec: Json, cases: TestCase[], o: GenOptions, base: string): string {
  const env = (n: string) => `process.env.${n}`;
  const out = [...header(spec.info?.title ?? 'the API', cases, '//'), '// Runs on Node 18+ with Jest or Vitest (both provide describe, test and expect).', '',
    `const BASE_URL = process.env.API_BASE_URL || ${jq(base)};`, ''];
  const byOp = new Map<string, TestCase[]>();
  for (const c of cases) byOp.set(`${c.op.method} ${c.op.path}`, [...(byOp.get(`${c.op.method} ${c.op.path}`) ?? []), c]);
  for (const [title, list] of byOp) {
    out.push(`describe(${jq(title)}, () => {`);
    for (const c of list) {
      const r = c.request; const sec = firstSec(c);
      out.push(`  test(${jq(c.name.replace(`${title} `, ''))}, async () => {`);
      if (c.note) out.push(`    // ${c.note}`);
      out.push(`    const headers = ${JSON.stringify(r.headers)};`);
      jsAuth(sec, env).forEach((l) => out.push(`    ${l}`));
      out.push(`    const response = await fetch(${jsUrl(c, sec, env)}, {`, `      method: ${jq(r.method)},`, '      headers,');
      if (r.body !== undefined) out.push(`      body: ${isJson(r) ? `JSON.stringify(${JSON.stringify(r.body)})` : jq(r.bodyText ?? '')},`);
      out.push('    });', ...(c.any4xx ? ['    expect(response.status).toBeGreaterThanOrEqual(400);', '    expect(response.status).toBeLessThan(500);'] : [`    expect(${JSON.stringify(c.expect)}).toContain(response.status);`]));
      if (c.kind === 'happy' && o.checkBody !== false) {
        const fields = requiredResponseFields(spec, c.op);
        if (fields.length) out.push('    if (response.status !== 204) {', '      const body = await response.json();', ...fields.map((f) => `      expect(body).toHaveProperty(${jq(f)});`), '    }');
      }
      out.push('  });');
    }
    out.push('});', '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function k6(spec: Json, cases: TestCase[], _o: GenOptions, base: string): string {
  const env = (n: string) => `__ENV.${n}`;
  const out = [...header(spec.info?.title ?? 'the API', cases, '//'), '// Run: k6 run -e API_BASE_URL=https://api.example.com -e API_TOKEN=... api.k6.js', '',
    "import http from 'k6/http';", "import { check, group } from 'k6';", '', 'export const options = { vus: 1, iterations: 1, thresholds: { checks: [\'rate==1.0\'] } };',
    `const BASE_URL = __ENV.API_BASE_URL || ${jq(base)};`, '', 'export default function () {'];
  for (const c of cases) {
    const r = c.request; const sec = firstSec(c);
    out.push(`  group(${jq(c.name)}, () => {`, ...(c.note ? [`    // ${c.note}`] : []), `    const headers = ${JSON.stringify(r.headers)};`);
    jsAuth(sec, env).forEach((l) => out.push(`    ${l}`));
    const body = r.body === undefined ? 'null' : isJson(r) ? `JSON.stringify(${JSON.stringify(r.body)})` : jq(r.bodyText ?? '');
    out.push(`    const res = http.request(${jq(r.method)}, ${jsUrl(c, sec, env)}, ${body}, { headers });`);
    out.push(`    check(res, { ${jq(`status is ${expectLabel(c)}`)}: (r) => ${c.any4xx ? 'r.status >= 400 && r.status < 500' : `${JSON.stringify(c.expect)}.includes(r.status)`} });`, '  });');
  }
  out.push('}');
  return `${out.join('\n')}\n`;
}

function postman(spec: Json, cases: TestCase[], o: GenOptions, base: string): string {
  const folders = new Map<string, Json[]>();
  for (const c of cases) {
    const r = c.request; const sec = firstSec(c);
    const header = plainHeaders(r).map(([key, value]) => ({ key, value }));
    const query = r.query.map(([key, value]) => ({ key, value }));
    let auth: Json = { type: 'noauth' };
    if (sec?.kind === 'bearer') auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] };
    else if (sec?.kind === 'basic') auth = { type: 'basic', basic: [{ key: 'username', value: '{{username}}', type: 'string' }, { key: 'password', value: '{{password}}', type: 'string' }] };
    else if (sec?.kind === 'apiKeyHeader' || sec?.kind === 'apiKeyQuery') auth = { type: 'apikey', apikey: [{ key: 'key', value: sec.name, type: 'string' }, { key: 'value', value: '{{apiKey}}', type: 'string' }, { key: 'in', value: sec.kind === 'apiKeyQuery' ? 'query' : 'header', type: 'string' }] };
    else if (sec?.kind === 'apiKeyCookie') header.push({ key: 'Cookie', value: `${sec.name}={{apiKey}}` });
    const exec = [...(c.note ? [`// ${c.note}`] : []), `pm.test(${jq(`Status is ${expectLabel(c)}`)}, function () {`,
      c.any4xx ? '    pm.expect(pm.response.code).to.be.within(400, 499);' : `    pm.expect(pm.response.code).to.be.oneOf(${JSON.stringify(c.expect)});`, '});'];
    if (c.kind === 'happy' && o.checkBody !== false) {
      const fields = requiredResponseFields(spec, c.op);
      if (fields.length) exec.push('if (pm.response.code !== 204) {', '    pm.test("Response has the required fields", function () {', '        const body = pm.response.json();', ...fields.map((f) => `        pm.expect(body).to.have.property(${jq(f)});`), '    });', '}');
    }
    const item: Json = {
      name: c.name,
      ...(c.note ? { description: c.note } : {}),
      event: [{ listen: 'test', script: { type: 'text/javascript', exec } }],
      request: {
        method: r.method, header, auth,
        url: { raw: `{{baseUrl}}${pathAndQuery(r)}`, host: ['{{baseUrl}}'], path: r.path.split('/').filter(Boolean), ...(query.length ? { query } : {}) },
        ...(r.body !== undefined ? { body: isJson(r) ? { mode: 'raw', raw: JSON.stringify(r.body, null, 2), options: { raw: { language: 'json' } } }
          : /urlencoded/.test(r.contentType ?? '') && typeof r.body === 'object' ? { mode: 'urlencoded', urlencoded: Object.entries(r.body).map(([key, value]) => ({ key, value: String(value) })) }
          : { mode: 'raw', raw: r.bodyText ?? '' } } : {}),
      },
      response: [],
    };
    const folder = c.op.tags[0] ?? 'default';
    folders.set(folder, [...(folders.get(folder) ?? []), item]);
  }
  return `${JSON.stringify({
    info: { name: `${spec.info?.title ?? 'API'} tests`, description: `Generated from the OpenAPI specification by Devvy. ${cases.length} requests.`, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [...folders].map(([name, item]) => ({ name, item })),
    variable: [{ key: 'baseUrl', value: base }, { key: 'token', value: '' }, { key: 'apiKey', value: '' }, { key: 'username', value: '' }, { key: 'password', value: '' }],
  }, null, 2)}\n`;
}

const javaStr = (s: string) => JSON.stringify(s);
function restAssured(spec: Json, cases: TestCase[], _o: GenOptions, base: string): string {
  const names = uniqueNames(cases, camel);
  const out = [...header(spec.info?.title ?? 'the API', cases, '//'), 'import io.restassured.RestAssured;', 'import io.restassured.specification.RequestSpecification;', 'import org.junit.jupiter.api.BeforeAll;', 'import org.junit.jupiter.api.DisplayName;', 'import org.junit.jupiter.api.Test;', '',
    'import static io.restassured.RestAssured.given;', 'import static org.hamcrest.Matchers.allOf;', 'import static org.hamcrest.Matchers.anyOf;', 'import static org.hamcrest.Matchers.greaterThanOrEqualTo;', 'import static org.hamcrest.Matchers.is;', 'import static org.hamcrest.Matchers.lessThan;', '', 'class ApiTest {', '',
    '    private static String env(String name, String fallback) {', '        String v = System.getenv(name);', '        return v == null || v.isEmpty() ? fallback : v;', '    }', '',
    '    @BeforeAll', '    static void setUp() {', `        RestAssured.baseURI = env("API_BASE_URL", ${javaStr(base)});`, '        RestAssured.urlEncodingEnabled = true;', '    }', ''];
  cases.forEach((c, i) => {
    const r = c.request; const sec = firstSec(c);
    out.push('    @Test', `    @DisplayName(${javaStr(c.name)})`, `    void ${names[i]}() {`, ...(c.note ? [`        // ${c.note}`] : []), '        RequestSpecification request = given()');
    for (const [k, v] of plainHeaders(r)) out.push(`            .header(${javaStr(k)}, ${javaStr(v)})`);
    for (const [k, v] of r.query) out.push(`            .queryParam(${javaStr(k)}, ${javaStr(v)})`);
    if (sec?.kind === 'bearer') out.push('            .header("Authorization", "Bearer " + env("API_TOKEN", ""))');
    else if (sec?.kind === 'apiKeyHeader') out.push(`            .header(${javaStr(sec.name)}, env("API_KEY", ""))`);
    else if (sec?.kind === 'apiKeyQuery') out.push(`            .queryParam(${javaStr(sec.name)}, env("API_KEY", ""))`);
    else if (sec?.kind === 'apiKeyCookie') out.push(`            .cookie(${javaStr(sec.name)}, env("API_KEY", ""))`);
    else if (sec?.kind === 'basic') out.push('            .auth().preemptive().basic(env("API_USER", ""), env("API_PASSWORD", ""))');
    if (r.body !== undefined) out.push(`            .body(${javaStr(isJson(r) ? JSON.stringify(r.body) : r.bodyText ?? '')})`);
    out[out.length - 1] += ';';
    out.push(`        request.when().request(${javaStr(r.method)}, ${javaStr(r.path)})`, `            .then().statusCode(${c.any4xx ? 'allOf(greaterThanOrEqualTo(400), lessThan(500))' : `anyOf(${c.expect.map((s) => `is(${s})`).join(', ')})`});`, '    }', '');
  });
  out.push('}');
  return `${out.join('\n')}\n`;
}

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
function curlScript(spec: Json, cases: TestCase[], _o: GenOptions, base: string): string {
  const out = ['#!/usr/bin/env bash', ...header(spec.info?.title ?? 'the API', cases, '#'), '# Run: API_BASE_URL=https://api.example.com API_TOKEN=... bash api-tests.sh', 'set -u',
    `BASE_URL="\${API_BASE_URL:-${base}}"`, 'pass=0; fail=0', '',
    'check() { # name, allowed statuses, then curl arguments', '  local name="$1" allowed="$2"; shift 2', '  local status', '  status=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 30 "$@") || status="000"',
    '  if [[ " $allowed " == *" $status "* ]] || { [[ "$allowed" == "4xx" ]] && [[ "$status" == 4[0-9][0-9] ]]; }; then pass=$((pass + 1)); echo "ok    $name ($status)"', '  else fail=$((fail + 1)); echo "FAIL  $name (got $status, expected one of: $allowed)"; fi', '}', ''];
  for (const c of cases) {
    const r = c.request; const sec = firstSec(c);
    let url = `"$BASE_URL"${shq(pathAndQuery(r))}`;
    const args = ['-X', r.method];
    for (const [k, v] of plainHeaders(r)) args.push('-H', shq(`${k}: ${v}`));
    if (sec?.kind === 'bearer') args.push('-H', '"Authorization: Bearer ${API_TOKEN:-}"');
    else if (sec?.kind === 'apiKeyHeader') args.push('-H', `"${sec.name}: \${API_KEY:-}"`);
    else if (sec?.kind === 'apiKeyQuery') url += `"${r.query.length ? '&' : '?'}${encodeURIComponent(sec.name)}=\${API_KEY:-}"`;
    else if (sec?.kind === 'apiKeyCookie') args.push('-b', `"${sec.name}=\${API_KEY:-}"`);
    else if (sec?.kind === 'basic') args.push('-u', '"${API_USER:-}:${API_PASSWORD:-}"');
    if (r.body !== undefined) args.push('--data-raw', shq(isJson(r) ? JSON.stringify(r.body) : r.bodyText ?? ''));
    if (c.note) out.push(`# ${c.note}`);
    out.push(`check ${shq(c.name)} ${shq(c.any4xx ? '4xx' : c.expect.join(' '))} ${args.join(' ')} ${url}`);
  }
  out.push('', 'echo', 'echo "$pass passed, $fail failed"', '[ "$fail" -eq 0 ]');
  return `${out.join('\n')}\n`;
}

export interface Generated { code: string; filename: string; language: string; cases: number; operations: number; byKind: Record<CaseKind, number> }

/** Generate a test file for the spec. `baseUrl` defaults to the spec's first server. */
export function generateTests(spec: Json, o: GenOptions): Generated {
  const target = TARGETS.find((t) => t.id === o.target) ?? TARGETS[0];
  const cases = buildCases(spec, o);
  if (!cases.length) throw new Error('The specification has no operations to test.');
  const base = (o.baseUrl ?? '').trim().replace(/\/+$/, '') || serverUrl(spec) || 'http://localhost:8000';
  const render = { pytest, jest, postman, k6, restassured: restAssured, curl: curlScript }[target.id];
  const byKind = { happy: 0, 'missing-required': 0, 'wrong-type': 0, boundary: 0, 'no-auth': 0 } as Record<CaseKind, number>;
  for (const c of cases) byKind[c.kind]++;
  return { code: render(spec, cases, o, base), filename: target.file, language: target.language, cases: cases.length, operations: new Set(cases.map((c) => c.op.id + c.op.method + c.op.path)).size, byKind };
}
