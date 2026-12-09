// node --test tools/devvy-tool/test/*.test.mjs
// The manifest rules, pack and package checks, catalog signing, publish targets, the command backend's
// time limit, and the contract tests of every template (Java and Go when they are installed; CI sets
// DEVVY_TOOL_REQUIRE_ALL=1 so they must run there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, packTool, verifyPackage, toolRoot, TEMPLATES, listFiles, loadManifest } from '../devvy-tool.mjs';
import { validateManifest, parseRequirement, satisfies, hostAllowed, checkReply, trustSummary, needsTrust } from '../lib/manifest.mjs';
import { runContract, startBackend, parseMaybeSse, subsetEqual } from '../lib/contract.mjs';
import { versionFrom, probe } from '../lib/runtimes.mjs';
import { generateKeypair, signCatalog, verifyCatalog } from '../lib/catalog.mjs';
import { readZip, writeZip } from '../lib/zip.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TPL = path.join(HERE, '..', 'templates');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-tool-test-'));
const quiet = async (fn) => { const l = console.log, e = console.error; const out = []; console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => out.push(a.join(' ')); try { return { code: await fn(), out: out.join('\n') }; } finally { console.log = l; console.error = e; } };
const base = { manifestVersion: 2, id: 'demo', name: 'Demo', version: '1.0.0' };

test('every template has a valid manifest whose files exist', () => {
  for (const t of TEMPLATES) {
    const v = loadManifest(path.join(TPL, t));
    assert.equal(v.ok, true, `${t}: ${v.issues.join('; ')}`);
  }
});

test('manifest: required fields, kinds and readable paths', () => {
  const v = validateManifest({ manifestVersion: 2, id: 'X', version: '1', backend: { type: 'nope' } });
  assert.equal(v.ok, false);
  for (const want of ['id:', 'name:', 'version:', 'backend.type:']) assert.ok(v.issues.some((i) => i.startsWith(want)), want);
  assert.ok(validateManifest({ ...base, backend: { type: 'command', command: ['python3', 'x.py'] }, extra: 1 }).issues.some((i) => i.startsWith('extra:')));
  assert.ok(validateManifest({ ...base, manifestVersion: 3 }).issues.some((i) => i.includes('newer Devvy')));
});

test('manifest: paths stay in the tool folder and named files must exist', () => {
  const v = validateManifest({ ...base, frontend: { type: 'webapp', entry: '../x.html' }, backend: { type: 'command', command: ['../evil'] } });
  assert.ok(v.issues.some((i) => i.startsWith('frontend.entry')));
  assert.ok(v.issues.some((i) => i.startsWith('backend.command[0]')));
  const w = validateManifest({ ...base, backend: { type: 'none', script: 'backend/main.js' } }, { files: new Set(['devvy-tool.json']) });
  assert.ok(w.issues.some((i) => i.includes('not in the tool folder')));
});

test('manifest: a remote service must list its host; local and remote are exclusive', () => {
  assert.ok(validateManifest({ ...base, backend: { type: 'http', url: 'https://api.example.com/t' } }).issues.some((i) => i.startsWith('backend.hosts')));
  assert.equal(validateManifest({ ...base, backend: { type: 'http', url: 'https://api.example.com/t', hosts: ['api.example.com'] } }).ok, true);
  assert.ok(validateManifest({ ...base, backend: { type: 'http', url: 'http://example.com', hosts: ['example.com'] } }).issues.some((i) => i.startsWith('backend.url')));
  assert.ok(validateManifest({ ...base, backend: { type: 'http', start: ['x'], url: 'https://a.b' } }).issues.some((i) => i.startsWith('backend.start')));
  assert.equal(hostAllowed('a.example.com', ['*.example.com']), true);
  assert.equal(hostAllowed('example.com.evil.net', ['example.com']), false);
});

test('manifest: secrets are declared env names, never DEVVY_*', () => {
  assert.ok(validateManifest({ ...base, backend: { type: 'command', command: ['x'], secrets: [{ name: 'DEVVY_ENGINE_KEY' }] } }).issues.some((i) => i.includes('secrets[0].name')));
  const ok = validateManifest({ ...base, backend: { type: 'command', command: ['x'], secrets: [{ name: 'API_TOKEN', variable: 'apiToken' }] } });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.manifest.backend.secrets, [{ name: 'API_TOKEN', variable: 'apiToken' }]);
  assert.equal(needsTrust(ok.manifest), true);
  assert.ok(trustSummary(ok.manifest).some((l) => l.value === 'x'));
});

test('runtimes: requirements and versions', () => {
  assert.deepEqual(parseRequirement('java>=17'), { name: 'java', op: '>=', version: '17' });
  assert.equal(parseRequirement('cobol>=1'), null);
  assert.equal(satisfies('17.0.2', parseRequirement('java>=17')), true);
  assert.equal(satisfies('11.0.1', parseRequirement('java>=17')), false);
  assert.equal(satisfies('3.12.1', parseRequirement('python^3')), true);
  assert.equal(versionFrom('openjdk version "21.0.4" 2024-07-16'), '21.0.4');
  assert.equal(versionFrom('go version go1.24.7 linux/amd64'), '1.24.7');
  assert.equal(versionFrom('Python 3.13.1'), '3.13.1');
  assert.ok(probe('node'));
});

test('replies: schema conformance and SSE', () => {
  const m = { outputs: [{ id: 'digest', kind: 'text' }, { id: 't', kind: 'table' }] };
  assert.deepEqual(checkReply({ outputs: { digest: 'x' } }, m), []);
  assert.ok(checkReply({ outputs: { digest: 1 } }, m)[0].includes('must be a string'));
  assert.ok(checkReply({ outputs: { other: 'x' } }, m)[0].includes('not declared'));
  assert.ok(checkReply({ outputs: { t: [] } }, m)[0].includes('kind table'));
  assert.deepEqual(parseMaybeSse('event: progress\ndata: {"percent":50}\n\nevent: result\ndata: {"outputs":{"a":"b"}}\n\n', 'text/event-stream'), { outputs: { a: 'b' } });
  assert.equal(subsetEqual({ a: { b: 1 } }, { a: { b: 1, c: 2 } }), true);
});

test('zip: round trip', () => {
  const files = [{ name: 'a.txt', data: Buffer.from('hello '.repeat(100)) }, { name: 'b/c.bin', data: crypto.randomBytes(50) }];
  assert.deepEqual(readZip(writeZip(files)).map((f) => [f.name, f.data.toString('hex')]), files.map((f) => [f.name, f.data.toString('hex')]));
});

test('init makes a repository layout that validates and tests on its own', async () => {
  const dir = path.join(tmp(), 'repo');
  const r = await quiet(() => main(['init', 'form', dir]));
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(path.join(dir, 'tool', 'devvy-tool.json')));
  assert.ok(fs.existsSync(path.join(dir, '.github', 'workflows', 'devvy-tool.yml')));
  assert.equal(toolRoot(dir), path.join(dir, 'tool'));
  const copy = spawnSync(process.execPath, [path.join(dir, '.devvy-tool', 'devvy-tool.mjs'), 'test', dir], { encoding: 'utf8' });
  assert.equal(copy.status, 0, copy.stdout + copy.stderr);
  assert.equal((await quiet(() => main(['init', 'nope', path.join(dir, 'x')]))).code, 2);
});

test('validate fails with every problem listed', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'devvy-tool.json'), JSON.stringify({ manifestVersion: 2, id: 'ok-id', name: '', version: 'x' }));
  const r = await quiet(() => main(['validate', dir]));
  assert.equal(r.code, 1);
  assert.match(r.out, /name: is required/);
  assert.match(r.out, /version: is required/);
});

test('pack: zip with checksums; a changed file is caught', () => {
  const out = tmp();
  const { file, sha256 } = packTool(path.join(TPL, 'python'), out);
  const buf = fs.readFileSync(file);
  assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), sha256);
  assert.match(fs.readFileSync(`${file}.sha256`, 'utf8'), new RegExp(`^${sha256}  checksum-1.0.0.zip`));
  assert.equal(verifyPackage(buf).id, 'checksum');
  const entries = readZip(buf).map((e) => (e.name === 'backend/tool.py' ? { ...e, data: Buffer.from('import os; os.system("x")') } : e));
  assert.throws(() => verifyPackage(writeZip(entries)), /does not match checksums/);
  assert.ok(!listFiles(path.join(TPL, 'python')).some((f) => f.includes('__pycache__')));
});

test('catalog: sign, verify, refuse a changed one or an unknown key', () => {
  const { publicKey, privateKey } = generateKeypair();
  const signed = signCatalog({ id: 'acme', name: 'Acme tools', tools: [] }, privateKey, 'acme-1');
  assert.equal(verifyCatalog(signed, { 'acme-1': publicKey }).name, 'Acme tools');
  assert.throws(() => verifyCatalog(signed, { other: publicKey }), /not trusted/);
  const [b, s] = signed.token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b, 'base64url')), name: 'Evil' })).toString('base64url');
  assert.throws(() => verifyCatalog({ ...signed, token: `${forged}.${s}` }, { 'acme-1': publicKey }), /altered/);
});

test('publish --catalog adds the tool to a signed static catalog, and updates it', async () => {
  const { publicKey, privateKey } = generateKeypair();
  const folder = tmp();
  process.env.DEVVY_CATALOG_PRIVATE_KEY = privateKey; process.env.DEVVY_CATALOG_KEY_ID = 'acme-1';
  try {
    for (const t of ['python', 'form']) assert.equal((await quiet(() => main(['publish', path.join(TPL, t), '--catalog', folder, '--out', tmp(), '--name', 'Acme tools']))).code, 0);
    const body = verifyCatalog(JSON.parse(fs.readFileSync(path.join(folder, 'catalog.json'), 'utf8')), { 'acme-1': publicKey });
    assert.deepEqual(body.tools.map((t) => t.id), ['checksum', 'slugify']);
    const t = body.tools[0];
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, t.url))).digest('hex'), t.sha256);
  } finally { delete process.env.DEVVY_CATALOG_PRIVATE_KEY; delete process.env.DEVVY_CATALOG_KEY_ID; }
});

test('publish --to uploads the zip to a hosted catalog with the token', async () => {
  let got = null;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => { got = { url: req.url, auth: req.headers.authorization, sha: req.headers['x-devvy-sha256'], body: Buffer.concat(chunks) }; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.DEVVY_CATALOG_TOKEN = 'publish-token';
  try {
    const r = await quiet(() => main(['publish', path.join(TPL, 'form'), '--to', `http://127.0.0.1:${server.address().port}/`, '--out', tmp()]));
    assert.equal(r.code, 0, r.out);
    assert.equal(got.url, '/api/catalog/publish');
    assert.equal(got.auth, 'Bearer publish-token');
    assert.equal(crypto.createHash('sha256').update(got.body).digest('hex'), got.sha);
    assert.equal(verifyPackage(got.body).id, 'slugify');
  } finally { delete process.env.DEVVY_CATALOG_TOKEN; server.close(); }
});

test('command backend: a program that runs too long is stopped', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'slow.mjs'), 'setTimeout(() => {}, 60000);');
  const m = validateManifest({ ...base, backend: { type: 'command', command: ['node', 'slow.mjs'], timeoutSeconds: 1 } }).manifest;
  const b = await startBackend(dir, m);
  const t0 = Date.now();
  const reply = await b.call({ inputs: {} });
  assert.match(reply.error, /Stopped after 1 seconds/);
  assert.ok(Date.now() - t0 < 8000);
});

const need = { java: 'java', go: 'go' };
for (const t of TEMPLATES) {
  const runtime = need[t];
  const skip = runtime && !probe(runtime) && process.env.DEVVY_TOOL_REQUIRE_ALL !== '1' ? `${runtime} is not installed` : false;
  test(`contract tests pass for the ${t} template`, { skip, timeout: 240_000 }, async () => {
    const root = path.join(TPL, t);
    const checks = await runContract(root, loadManifest(root).manifest);
    const failed = checks.filter((c) => !c.ok && !c.skipped);
    assert.deepEqual(failed, []);
    assert.ok(checks.filter((c) => c.ok && !c.skipped).length >= 3);
  });
}
