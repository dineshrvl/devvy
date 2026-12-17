// @vitest-environment node
// The devvy command line (src/cli) against a local HTTP server: exit codes, reporters, data files,
// extract chaining, secrets from the environment, and the script sandbox's walls.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { main, parseArgs, seconds } from './main';
import { quickjsExec } from './sandbox';
import { runScript } from '@/api/rest-script-core';
import { readFiles } from '@/api/rest-files';

let server: http.Server;
let base = '';
const seen: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const json = (status: number, v: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(v)); };
      const u = new URL(req.url!, 'http://x');
      if (u.pathname === '/login' && req.method === 'POST') return json(200, { token: `tok-${JSON.parse(body || '{}').user ?? 'anon'}` }, { 'set-cookie': 'sid=abc123; Path=/' });
      if (u.pathname === '/me') {
        if (req.headers.authorization !== 'Bearer tok-ada' && req.headers.authorization !== 'Bearer tok-bob') return json(401, { error: 'no' });
        return json(200, { user: req.headers.authorization.slice(11), cookie: req.headers.cookie ?? '' });
      }
      if (u.pathname === '/secret') return json(req.headers['x-api-key'] === 's3cret' ? 200 : 403, {});
      if (u.pathname === '/redirect') { res.writeHead(302, { location: '/ping' }); return res.end(); }
      if (u.pathname === '/ping') return json(200, { ok: true });
      if (u.pathname === '/slow') { setTimeout(() => json(200, {}), 1500); return; }
      json(404, { error: 'not found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** A collection folder in a temporary directory. */
function collection(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-cli-'));
  for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); }
  return dir;
}
async function run(argv: string[], env: Record<string, string> = {}, cwd = os.tmpdir()) {
  let out = ''; let err = '';
  const code = await main(argv, { out: (s) => { out += s; }, err: (s) => { err += s; }, env, cwd, color: false });
  return { code, out, err };
}

const MANIFEST = 'devvy: collection\nversion: 1\nname: Test API\nvariables:\n  - key: baseUrl\n    value: http://placeholder\n';
const env = () => `name: Local\nvariables:\n  - key: baseUrl\n    value: ${base}\n  - key: apiKey\n    secret: true\n`;

describe('devvy run', () => {
  it('exits 0 when every check passes, and chains values with Extract and scripts', async () => {
    const dir = collection({
      'devvy.yaml': `${MANIFEST}order: [auth, ping.yaml]\n`,
      'environments/local.yaml': env(),
      'auth/_folder.yaml': 'name: Auth\norder: [login.yaml, me.yaml]\n',
      'auth/login.yaml': `name: Login\nmethod: POST\nurl: '{{baseUrl}}/login'\nbody:\n  type: json\n  content: '{"user": "ada"}'\ntests:\n  - type: status\n    expected: '200'\nextract:\n  - name: token\n    from: json\n    expr: $.token\n`,
      'auth/me.yaml': `name: Me\nmethod: GET\nurl: '{{baseUrl}}/me'\nauth:\n  type: bearer\n  token: '{{token}}'\nscripts:\n  post: |\n    pm.test('is ada', () => pm.expect(pm.response.json().user).to.equal('ada'));\n    pm.test('cookie came back', () => pm.expect(pm.response.json().cookie).to.include('sid=abc123'));\n`,
      'ping.yaml': `name: Ping\nurl: '{{baseUrl}}/redirect'\ntests:\n  - type: jsonpath\n    target: $.ok\n    expected: 'true'\n`,
    });
    const r = await run(['run', dir, '--env', 'local']);
    expect(r.err).toBe('');
    expect(r.out).toContain('Auth / Login');
    expect(r.out).toContain('ok   is ada');
    expect(r.out).toContain('All checks passed.');
    expect(r.code).toBe(0);
  });

  it('exits 1 when a check fails, and writes valid JUnit XML', async () => {
    const dir = collection({
      'devvy.yaml': MANIFEST, 'environments/local.yaml': env(),
      'ping.yaml': `name: Ping\nurl: '{{baseUrl}}/ping'\ntests:\n  - type: status\n    expected: '201'\n`,
    });
    const out = path.join(dir, 'out', 'report.xml');
    const r = await run(['run', dir, '--env=Local', '--reporter', 'cli,junit', '--out', out]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL');
    const xml = fs.readFileSync(out, 'utf8');
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<testsuites ')).toBe(true);
    expect(xml).toMatch(/<testsuites name="Test API" tests="1" failures="1" errors="0"/);
    expect(xml).toContain('<failure message=');
    // Well formed: every element opened is closed, in order.
    const stack: string[] = [];
    for (const m of xml.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
      if (m[3]) continue;
      if (m[1]) expect(stack.pop()).toBe(m[2]); else stack.push(m[2]);
    }
    expect(stack).toEqual([]);
  });

  it('runs once per data row, and writes JSON and HTML reports', async () => {
    const dir = collection({
      'devvy.yaml': MANIFEST, 'environments/local.yaml': env(),
      'login.yaml': `name: Login\nmethod: POST\nurl: '{{baseUrl}}/login'\nbody:\n  type: json\n  content: '{"user": "{{user}}"}'\nscripts:\n  post: |\n    pm.test('token for ' + pm.iterationData.get('user'), () => pm.expect(pm.response.json().token).to.equal('tok-' + pm.iterationData.get('user')));\n`,
      'rows.csv': 'user\nada\nbob\n',
    });
    const r = await run(['run', dir, '--env', 'local', '--data', path.join(dir, 'rows.csv'), '--reporter', 'json,html', '--out-dir', path.join(dir, 'reports')]);
    expect(r.code).toBe(0);
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'reports', 'devvy-report.json'), 'utf8'));
    expect(report.iterations).toBe(2);
    expect(report.steps.map((s: any) => s.tests[0].label)).toEqual(['token for ada', 'token for bob']);
    expect(fs.readFileSync(path.join(dir, 'reports', 'devvy-report.html'), 'utf8')).toContain('All tests passed.');
  });

  it('reads secrets from DEVVY_VAR_ variables and --var, never from files', async () => {
    const dir = collection({
      'devvy.yaml': MANIFEST, 'environments/local.yaml': env(),
      'secret.yaml': `name: Secret\nurl: '{{baseUrl}}/secret'\nheaders:\n  - key: X-Api-Key\n    value: '{{apiKey}}'\ntests:\n  - type: status\n    expected: '200'\n`,
    });
    const missing = await run(['run', dir, '--env', 'local']);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('Not sent: {{apiKey}} is not defined. Pass it with --var apiKey=... or the environment variable DEVVY_VAR_apiKey');
    expect((await run(['run', dir, '--env', 'local'], { DEVVY_VAR_apiKey: 's3cret' })).code).toBe(0);
    expect((await run(['run', dir, '--env', 'local'], { DEVVY_VAR_APIKEY: 's3cret' })).code).toBe(0);
    expect((await run(['run', dir, '--env', 'local', '--var', 'apiKey=s3cret'])).code).toBe(0);
  });

  it('stops at the first failure with --bail, and runs one folder with --folder', async () => {
    const dir = collection({
      'devvy.yaml': `${MANIFEST}order: [a.yaml, b.yaml]\n`, 'environments/local.yaml': env(),
      'a.yaml': `name: A\nurl: '{{baseUrl}}/missing'\ntests:\n  - type: status\n    expected: '200'\n`,
      'b.yaml': `name: B\nurl: '{{baseUrl}}/ping'\n`,
      'group/_folder.yaml': 'name: Group\n', 'group/c.yaml': `name: C\nurl: '{{baseUrl}}/ping'\n`,
    });
    const bail = await run(['run', dir, '--env', 'local', '--bail', '--reporter', 'json', '--out', path.join(dir, 'r.json')]);
    expect(bail.code).toBe(1);
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'r.json'), 'utf8'));
    expect(report.stopped).toBe('failure');
    expect(report.steps.map((s: any) => s.name)).toEqual(['C', 'A']);
    const one = await run(['run', dir, '--env', 'local', '--folder', 'group']);
    expect(one.code).toBe(0);
    expect(one.out).toContain('Group / C');
    expect(one.out).not.toContain('\nA\n');
  });

  it('applies --timeout', async () => {
    const dir = collection({ 'devvy.yaml': MANIFEST, 'environments/local.yaml': env(), 'slow.yaml': `name: Slow\nurl: '{{baseUrl}}/slow'\n` });
    const r = await run(['run', dir, '--env', 'local', '--timeout', '300ms']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('No response within');
  });

  it('exits 2 with clear messages for a broken collection or bad arguments', async () => {
    const dir = collection({ 'devvy.yaml': MANIFEST, 'bad.yaml': 'name: Bad\n  url: : x\n' });
    const broken = await run(['run', dir]);
    expect(broken.code).toBe(2);
    expect(broken.err).toMatch(/error: bad\.yaml: line \d+, column \d+/);
    expect((await run(['run', dir, '--env', 'nope'])).code).toBe(2);
    expect((await run(['run'])).err).toContain('Name the collection folder');
    expect((await run(['run', dir, '--reporter', 'xml'])).err).toContain('Unknown reporter');
    expect((await run(['frobnicate'])).code).toBe(2);
  });
});

describe('devvy import and init', () => {
  it('converts a Postman collection into collection files that run', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-import-'));
    const postman = {
      info: { name: 'From Postman', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [{ name: 'Health', item: [{ name: 'Ping', request: { method: 'GET', url: `${base}/ping`, auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] } }, event: [{ listen: 'test', script: { exec: ["pm.test('ok', () => pm.response.to.have.status(200));"] } }] }] }],
    };
    fs.writeFileSync(path.join(dir, 'p.json'), JSON.stringify(postman));
    const r = await run(['import', 'p.json', '--out', 'api'], {}, dir);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Imported 1 request in 1 folder');
    const { collection: fc, problems } = readFiles(Object.fromEntries(['devvy.yaml', 'health/_folder.yaml', 'health/ping.yaml'].map((f) => [f, fs.readFileSync(path.join(dir, 'api', f), 'utf8')])));
    expect(problems).toEqual([]);
    expect(fc.collection.requests[0].authRefs).toEqual({ token: '{{token}}' });
    const ran = await run(['run', 'api', '--var', 'token=x'], {}, dir);
    expect(ran.out).toContain('ok   ok');
    expect(ran.code).toBe(0);
    expect((await run(['import', 'p.json', '--out', 'api'], {}, dir)).code).toBe(2);
  });

  it('starts an empty collection', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-init-'));
    expect((await run(['init', 'api', '--name', 'Mine'], {}, dir)).code).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'api', 'devvy.yaml'), 'utf8')).toBe('devvy: collection\nversion: 1\nname: Mine\n');
  });

  it('parses arguments', () => {
    const p = parseArgs(['run', 'dir', '--env=a', '--var', 'x=1', '--var', 'y=2', '--bail']);
    expect(p.positional).toEqual(['run', 'dir']);
    expect(p.flags.get('var')).toEqual(['x=1', 'y=2']);
    expect(seconds('500ms')).toBe(0.5);
    expect(seconds('10')).toBe(10);
  });
});

describe('the script sandbox (QuickJS)', () => {
  const ctx = { event: 'test' as const, request: { method: 'GET', url: 'http://x', headers: [], body: null }, response: { code: 200, status: 'OK', headers: [], body: '{"a":1}', responseTime: 1, size: 7 }, environment: {}, collection: {}, data: {}, info: { requestName: 'r', iteration: 0, iterationCount: 1 } };

  it('runs the pm API like the app', async () => {
    const out = await runScript("pm.test('a is 1', () => pm.expect(pm.response.json().a).to.equal(1)); pm.environment.set('x', btoa('hi')); console.log('hello', {n: 1});", ctx, { exec: quickjsExec });
    expect(out.ok).toBe(true);
    expect(out.tests).toEqual([{ name: 'a is 1', pass: true, error: '' }]);
    expect(out.environment).toEqual({ x: 'aGk=' });
    expect(out.logs).toEqual(['hello {"n":1}']);
  });

  it('has no network, no file system, no Node', async () => {
    const probe = "pm.test('probe', () => { pm.expect([typeof fetch, typeof require, typeof process, typeof XMLHttpRequest, typeof globalThis.Deno, typeof importScripts].join()).to.equal('undefined,undefined,undefined,undefined,undefined,undefined'); });";
    const out = await runScript(probe, ctx, { exec: quickjsExec });
    expect(out.tests[0]).toEqual({ name: 'probe', pass: true, error: '' });
    for (const code of ["require('fs')", "process.exit(1)", "fetch('http://127.0.0.1')", "pm.sendRequest('http://x')", "await import('node:fs')", "this.constructor.constructor('return process')().exit()"]) {
      const r = await runScript(code, ctx, { exec: quickjsExec });
      expect(r.ok, code).toBe(false);
    }
  });

  it('stops endless loops at the time limit', async () => {
    const t0 = Date.now();
    const out = await runScript('while (true) {}', ctx, { exec: quickjsExec, timeoutMs: 300 });
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/longer than/);
    expect(Date.now() - t0).toBeLessThan(3000);
    const waits = await runScript('await new Promise(() => {})', ctx, { exec: quickjsExec, timeoutMs: 300 });
    expect(waits.error).toMatch(/did not finish/);
  });

  it('cannot reach the network from a script in a collection run', async () => {
    const dir = collection({
      'devvy.yaml': MANIFEST, 'environments/local.yaml': env(),
      'ping.yaml': `name: Ping\nurl: '{{baseUrl}}/ping'\nscripts:\n  pre: |\n    let reached = 'no';\n    try { await fetch('${base}/canary'); reached = 'fetch'; } catch (e) {}\n    try { const x = new XMLHttpRequest(); x.open('GET', '${base}/canary'); x.send(); reached = 'xhr'; } catch (e) {}\n    pm.test('no network', () => pm.expect(reached).to.equal('no'));\n`,
    });
    const r = await run(['run', dir, '--env', 'local']);
    expect(r.out).toContain('ok   no network');
    expect(r.code).toBe(0);
    expect(seen.some((x) => x.url === '/canary')).toBe(false);
  });
});
