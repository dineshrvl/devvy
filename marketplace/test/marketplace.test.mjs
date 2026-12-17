// node --test marketplace/test/*.test.mjs
// The plugin manifest, permission detection, packing, the registry checks (the good case and every
// bad one), index signing and verification, the validator and index-build commands, and the three
// first-party plugins' own behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CATEGORIES, INDEX_CONTEXT, LICENSES, checkManifest, checkRegistryEntry, checkTool, confusableWith, detectPermissions, hostAllowed, httpOrigin, needsConsent,
  addedPermissions, anyAdded, packPlugin, parseSkillMd, permissionIssues, permissionLines, readIndexBody, readPackage, releaseAssetOf, revocationOf, sha256Hex,
} from '../lib/plugin.mjs';
import { MARKET_ROOT, REPO_ROOT, buildIndexBody, checkRegistry, generateKeypair, packFolder, registerFolder, repoStats, sha256, signIndex, verifyIndex } from '../lib/registry.mjs';
import { main as validate } from '../validate.mjs';
import { main as buildIndex } from '../build-index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-market-test-'));
const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2)); };
const lines = () => { const out = []; return { out, log: (s) => out.push(String(s)) }; };

const manifest = (over = {}) => ({
  manifestVersion: 1, id: 'acme/json-extras', name: 'JSON extras', summary: 'More JSON tools.', version: '1.0.0',
  publisher: { name: 'Acme', github: 'acme' }, license: 'MIT', categories: ['data'], pricing: { model: 'free' },
  tools: [{ id: 'sort', file: 'tools/sort.json' }], ...over,
});
const script = (code = 'return input;') => ({ format: 'devvy-tool', version: 1, kind: 'script', name: 'Sort keys', script: { code } });
const http = (url = 'https://api.acme.dev/run') => ({ kind: 'http', name: 'Call', http: { method: 'POST', url, body: '{{input | json}}' } });
const webapp = (url = 'https://app.acme.dev/') => ({ kind: 'webapp', name: 'App', webapp: { url } });

/** A plugin folder on disk. */
function folder(m = manifest(), files = { 'tools/sort.json': script() }) {
  const dir = tmp();
  write(path.join(dir, 'devvy-plugin.json'), m);
  for (const [f, v] of Object.entries(files)) write(path.join(dir, f), v);
  return dir;
}
/** A marketplace root with one external plugin registered (its package committed). */
function market(m = manifest(), files, { repo = 'acme/devvy-json-extras', tag = 'v1.0.0' } = {}) {
  const root = tmp();
  const r = registerFolder(folder(m, files), { root, repoRoot: root, repo, tag, released: '2026-12-01' });
  assert.deepEqual(r.issues, []);
  return { root, ...r };
}
const check = (root, opts = {}) => checkRegistry({ root, repoRoot: root, builtInIds: new Set(['json-formatter']), ...opts });

// ---------------------------------------------------------------------------------------------

test('manifest: a valid one passes, and each wrong field is named', () => {
  assert.deepEqual(checkManifest(manifest()), []);
  const bad = (over, re) => { const i = checkManifest(manifest(over)); assert.ok(i.some((x) => re.test(x)), `${JSON.stringify(over)} -> ${i.join(' | ')}`); };
  bad({ manifestVersion: 2 }, /^manifestVersion/);
  bad({ id: 'JsonExtras' }, /^id: must be "publisher\/name"/);
  bad({ id: 'acme/x' }, /^id/);
  bad({ name: '' }, /^name/);
  bad({ summary: 'x'.repeat(141) }, /^summary/);
  bad({ version: '1.0' }, /^version: must be semver/);
  bad({ publisher: { name: 'Acme', github: 'someone-else' } }, /^publisher.github: must be "acme"/);
  bad({ publisher: { name: 'Acme' } }, /^publisher.github/);
  bad({ license: 'Proprietary' }, /^license/);
  bad({ categories: [] }, /^categories/);
  bad({ categories: ['my-tools'] }, /^categories/);
  bad({ icon: 'not an icon' }, /^icon/);
  bad({ minAppVersion: 'two' }, /^minAppVersion/);
  bad({ links: { homepage: 'http://acme.dev' } }, /^links.homepage: must be an https/);
  bad({ links: { twitter: 'https://x.com/acme' } }, /^links.twitter/);
  bad({ permissions: { network: ['*.acme.dev'] } }, /^permissions.network\[0\]/);
  bad({ permissions: { network: ['https://acme.dev'] } }, /^permissions.network\[0\]/);
  bad({ permissions: { files: true } }, /^permissions.files/);
  bad({ tools: [] }, /^tools/);
  bad({ tools: [{ id: 'a', file: '../outside.json' }] }, /^tools\[0\].file/);
  bad({ tools: [{ id: 'a', file: 'a.json' }, { id: 'a', file: 'b.json' }] }, /used twice/);
  bad({ homepage: 'https://acme.dev' }, /^homepage: is not a field/);
});

test('pricing: only free is accepted in this version, with a clear message', () => {
  assert.deepEqual(checkManifest(manifest({ pricing: { model: 'free' } })), []);
  assert.match(checkManifest(manifest({ pricing: { model: 'paid', price: 5 } })).join('\n'), /pricing.model: must be "free": paid plugins are not available yet/);
  assert.match(checkManifest(manifest({ pricing: undefined })).join('\n'), /pricing: is required/);
});

test('tools: the devvy-tool rules, plus a written-out host for http tools', () => {
  const issues = (t) => { const i = []; checkTool(t, 't', i); return i.join('\n'); };
  assert.equal(issues(script()), '');
  assert.equal(issues(http()), '');
  assert.equal(issues(webapp()), '');
  assert.match(issues({ ...script(), allowNetwork: true }), /allowNetwork: is not allowed in a plugin tool/);
  assert.match(issues({ kind: 'package', name: 'x' }), /kind: must be/);
  assert.match(issues({ kind: 'script', name: 'x', script: {} }), /script.code/);
  assert.match(issues(http('{{baseUrl}}/run')), /http.url: .*never a \{\{variable\}\}/);
  assert.match(issues(http('https://{{host}}/run')), /http.url/);
  assert.match(issues(http('http://api.acme.dev/run')), /http.url/);
  assert.match(issues(webapp('http://app.acme.dev/')), /webapp.url/);
  assert.deepEqual(httpOrigin('https://API.acme.dev/v1/{{x}}'), { host: 'api.acme.dev', local: false });
  assert.deepEqual(httpOrigin('http://localhost:8080/run'), { host: 'localhost', local: true });
  assert.equal(httpOrigin('https://user@evil.example/'), null);
});

test('permissions: what the tools need is read from them', () => {
  const d = detectPermissions({
    a: script('const r = await fetch("https://api.acme.dev/x"); return r.text();'),
    b: http('https://hooks.acme.dev/in'), c: webapp('https://app.acme.dev/'), d: http('http://127.0.0.1:9000/run'),
  });
  assert.deepEqual(d.network, ['api.acme.dev', 'app.acme.dev', 'hooks.acme.dev']);
  assert.equal(d.device, true); assert.equal(d.webApp, true); assert.equal(d.scriptNetwork, true);
  // An address in a comment of a script that makes no network call is not a need.
  assert.deepEqual(detectPermissions({ a: script('// see https://example.com/spec\nreturn input;') }).network, []);
  assert.equal(detectPermissions({ a: script('return input;') }).scriptNetwork, false);
});

test('permissions: declared must cover detected, and nothing may be declared for show', () => {
  const need = detectPermissions({ a: script('return (await fetch("https://api.acme.dev/")).text()'), b: webapp(), c: http('http://localhost:1/') });
  const all = permissionIssues({}, need).join('\n');
  assert.match(all, /reaches api.acme.dev, which is not declared/);
  assert.match(all, /permissions.device/);
  assert.match(all, /permissions.webApp: a tool opens a web app/);
  assert.deepEqual(permissionIssues({ network: ['api.acme.dev', 'app.acme.dev'], device: true, webApp: true }, need), []);
  // fetch with a computed address: some host must be declared, and the sandbox allows only that one
  const computed = detectPermissions({ a: script('return (await fetch(options.url)).text()') });
  assert.match(permissionIssues({}, computed).join('\n'), /a script makes network calls, but no host is declared/);
  assert.deepEqual(permissionIssues({ network: ['api.acme.dev'] }, computed), []);
  const plain = detectPermissions({ a: script() });
  assert.match(permissionIssues({ webApp: true }, plain).join('\n'), /no tool is a web app/);
  assert.match(permissionIssues({ secrets: true, network: ['a.example.com'] }, plain).join('\n'), /only http tools can use secret variables/);
  assert.match(permissionIssues({ secrets: true }, detectPermissions({ a: http('https://a.example.com/') })).join('\n'), /not declared/);
});

test('permissions: consent, what an update adds, and the plain words shown', () => {
  assert.equal(needsConsent({ network: ['a.example.com'] }), false);
  assert.equal(needsConsent({ device: true }), true);
  assert.equal(needsConsent({ secrets: true, network: ['a.example.com'] }), true);
  const added = addedPermissions({ network: ['a.example.com'] }, { network: ['a.example.com', 'b.example.com'], secrets: true });
  assert.deepEqual(added, { network: ['b.example.com'], device: false, secrets: true, webApp: false });
  assert.equal(anyAdded(added), true);
  assert.equal(anyAdded(addedPermissions({ network: ['a.example.com'] }, { network: ['a.example.com'] })), false);
  const text = (p, kinds) => permissionLines(p, kinds).map((l) => `${l.level}:${l.text}`);
  assert.deepEqual(text({}, ['script']), ['ok:Runs its scripts in a sandbox on your device', 'ok:No network access']);
  assert.deepEqual(text({ network: ['api.acme.dev'], secrets: true, device: true, webApp: true }, ['http', 'webapp']), [
    'note:Sends data to api.acme.dev', 'note:Opens a web page from its publisher inside a tab', 'warn:Can use your secret variables', 'warn:Talks to a program running on this computer',
  ]);
  assert.equal(hostAllowed('https://api.acme.dev/x', ['api.acme.dev']), true);
  assert.equal(hostAllowed('https://api.acme.dev.evil.example/x', ['api.acme.dev']), false);
  assert.equal(hostAllowed('https://api.acme.dev@evil.example/x', ['api.acme.dev']), false);
  assert.equal(hostAllowed('http://api.acme.dev/x', ['api.acme.dev']), false);
});

test('pack: a folder becomes one deterministic package, with a script\'s code taken from its .js file', async () => {
  const dir = folder(manifest({ tools: [{ id: 'sort', file: 'tools/sort.json', code: 'tools/sort.js' }] }), {
    'tools/sort.json': { format: 'devvy-tool', version: 1, kind: 'script', name: 'Sort keys' }, 'tools/sort.js': 'return input.trim();\n',
  });
  const a = packFolder(dir), b = packFolder(dir);
  assert.deepEqual(a.issues, []);
  assert.equal(a.text, b.text);
  assert.equal(a.sha256, sha256(a.text));
  assert.equal(a.sha256, await sha256Hex(a.text));
  assert.equal(a.pkg.tools.sort.script.code, 'return input.trim();\n');
  assert.deepEqual(a.pkg.permissions, { network: [], device: false, secrets: false, webApp: false });
  assert.deepEqual(a.listing.tools, [{ id: 'sort', name: 'Sort keys', kind: 'script', description: '' }]);
  // file names never leave the author's folder
  assert.doesNotMatch(a.text, /tools\/sort/);
});

test('pack: missing files, paths outside the folder and undeclared permissions are refused', () => {
  assert.match(packFolder(tmp()).issues.join(), /devvy-plugin.json: not found/);
  assert.match(packFolder(folder(manifest(), {})).issues.join(), /tools\/sort.json was not found/);
  assert.match(packFolder(folder(manifest(), { 'tools/sort.json': http() })).issues.join(), /reaches api.acme.dev, which is not declared/);
  assert.deepEqual(packFolder(folder(manifest({ permissions: { network: ['api.acme.dev'] } }), { 'tools/sort.json': http() })).issues, []);
  const outside = folder(manifest({ tools: [{ id: 'sort', file: 'tools/sort.json', code: 'tools/link.js' }] }), { 'tools/sort.json': { kind: 'script', name: 'x' } });
  fs.symlinkSync('/etc/hostname', path.join(outside, 'tools/link.js'));
  assert.match(packFolder(outside).issues.join(), /tools\/link.js was not found/);
});

test('package: reading one back checks everything again', () => {
  const good = packPlugin(manifest(), { sort: script() });
  assert.deepEqual(readPackage(good).issues, []);
  const edit = (fn) => { const d = JSON.parse(good); fn(d); return readPackage(JSON.stringify(d)).issues.join('\n'); };
  assert.match(readPackage('{nope').issues.join(), /not valid JSON/);
  assert.match(readPackage('{"format":"devvy-tool"}').issues.join(), /not a Devvy plugin package/);
  assert.match(edit((d) => { d.version = 2; }), /newer Devvy/);
  assert.match(edit((d) => { d.tools.extra = script(); }), /tools.extra: is not listed/);
  assert.match(edit((d) => { delete d.tools.sort; }), /tools.sort: is missing/);
  assert.match(edit((d) => { d.tools.sort = http(); }), /not declared/);
  assert.match(edit((d) => { d.manifest.pricing = { model: 'paid' }; }), /paid plugins are not available yet/);
  assert.match(edit((d) => { d.tools.sort.allowSecrets = true; }), /allowSecrets: is not allowed/);
  assert.match(readPackage('x'.repeat(600 * 1024)).issues.join(), /larger than 512 KB/);
});

test('skills: the reserved shape is checked and listed, with tool references resolved', () => {
  const skillMd = '---\nname: tidy-json\ndescription: Sort and tidy JSON with the plugin\'s tools.\n---\nUse the sort tool, then format the result.\n';
  assert.deepEqual(parseSkillMd(skillMd).issues, []);
  assert.match(parseSkillMd('no front matter').issues.join(), /front matter/);
  assert.match(parseSkillMd('---\nname: Tidy JSON\n---\nx').issues.join('\n'), /"name" is required[\s\S]*"description" is required/);
  const m = manifest({ skills: [{ id: 'tidy', path: 'skills/tidy', tools: ['sort', 'devvy:json-formatter'] }] });
  const dir = folder(m, { 'tools/sort.json': script(), 'skills/tidy/SKILL.md': skillMd });
  const ok = packFolder(dir, { builtInIds: new Set(['json-formatter']) });
  assert.deepEqual(ok.issues, []);
  assert.deepEqual(ok.listing.skills, [{ id: 'tidy', name: 'tidy-json', description: "Sort and tidy JSON with the plugin's tools.", tools: ['sort', 'devvy:json-formatter'] }]);
  assert.match(packFolder(dir, { builtInIds: new Set(['other']) }).issues.join(), /"devvy:json-formatter" is not a built-in Devvy tool/);
  assert.match(checkManifest(manifest({ skills: [{ id: 'tidy', path: 'skills/tidy', tools: ['nope'] }] })).join(), /"nope" is not a tool of this plugin/);
  assert.match(packFolder(folder(m, { 'tools/sort.json': script() })).issues.join(), /skills\/tidy\/SKILL.md was not found/);
});

test('registry entry: shape, ownership and the release address', () => {
  const entry = (over = {}) => ({ id: 'acme/json-extras', repo: 'acme/devvy-json-extras', versions: [{ version: '1.0.0', released: '2026-12-01', url: 'https://github.com/acme/devvy-json-extras/releases/download/v1.0.0/json-extras-1.0.0.devvyplugin', sha256: 'a'.repeat(64), size: 100 }], ...over });
  const v = (over) => entry({ versions: [{ ...entry().versions[0], ...over }] });
  const issues = (e, rel = 'acme/json-extras.json') => checkRegistryEntry(e, rel).join('\n');
  assert.equal(issues(entry()), '');
  assert.match(issues(entry(), 'acme/other.json'), /the file must be registry\/acme\/json-extras.json/);
  assert.match(issues(entry({ repo: 'mallory/devvy-json-extras' })), /repo: must belong to "acme"/);
  assert.match(issues(v({ url: 'https://github.com/mallory/devvy-json-extras/releases/download/v1/x.devvyplugin' })), /must be a release asset of the plugin's own repository/);
  assert.match(issues(v({ url: 'https://evil.example/json-extras.devvyplugin' })), /release asset/);
  assert.match(issues(v({ url: 'https://github.com/acme/devvy-json-extras/raw/main/x.devvyplugin' })), /release asset/);
  assert.match(issues(v({ sha256: 'ABC' })), /sha256/);
  assert.match(issues(v({ size: 10_000_000 })), /size/);
  assert.match(issues(entry({ versions: [entry().versions[0], { ...entry().versions[0], version: '0.9.0' }] })), /oldest first/);
  assert.match(issues(entry({ path: 'marketplace/plugins/acme/json-extras', repo: undefined })), /only "devvy\/…" plugins are kept in this repository/);
  assert.match(issues({ ...entry(), id: 'official/json-extras', repo: 'official/x' }, 'official/json-extras.json'), /reserved publisher name/);
  assert.match(issues({ id: 'devvy/hl7-viewer', repo: 'devvy/x', versions: entry().versions }, 'devvy/hl7-viewer.json'), /a first-party plugin has "path"/);
  assert.equal(releaseAssetOf('https://github.com/Acme/Devvy-JSON-Extras/releases/download/v1/a.devvyplugin', 'acme/devvy-json-extras'), true);
  assert.equal(releaseAssetOf('https://github.com/acme/devvy-json-extras/releases/download/v1/../../x', 'acme/devvy-json-extras'), false);
});

test('typosquatting: ids that read like another are refused', () => {
  const have = ['acme/json-extras', 'devvy/hl7-viewer'];
  assert.equal(confusableWith('acme/jsonextras', have), 'acme/json-extras');
  assert.equal(confusableWith('acme/js0n-extras', have), 'acme/json-extras');
  assert.equal(confusableWith('acmee/json-extras', have), 'acme/json-extras');
  assert.equal(confusableWith('ac-me/other-tool', have), 'acme/json-extras');
  assert.equal(confusableWith('dewy/hl7-viewer', have), 'devvy/hl7-viewer'); // vv reads as w
  assert.equal(confusableWith('devvi/other-thing', have), null); // not close by these rules; a reviewer still looks
  assert.equal(confusableWith('acme/yaml-extras', have), null);
  assert.equal(confusableWith('globex/json-extras', have), null);
});

test('registry: a good one passes and lists the newest version', async () => {
  const { root } = market();
  const r = await check(root);
  assert.deepEqual(r.issues, []);
  assert.equal(r.plugins.length, 1);
  assert.equal(r.plugins[0].id, 'acme/json-extras');
  assert.equal(r.plugins[0].package.url, 'packages/acme/json-extras-1.0.0.devvyplugin');
  assert.equal(r.plugins[0].repo, 'acme/devvy-json-extras');
});

test('registry: every bad case is caught', async () => {
  const problems = async (change, opts) => { const m = market(); await change(m); return (await check(m.root, opts)).issues.join('\n'); };
  const entryOf = (m) => JSON.parse(fs.readFileSync(m.entryFile, 'utf8'));
  // the package was swapped after its hash was pinned
  assert.match(await problems((m) => fs.writeFileSync(m.pkgFile, fs.readFileSync(m.pkgFile, 'utf8').replace('return input;', 'return "x";'))), /the package's sha256 is [0-9a-f]{64}, the entry pins/);
  // the hash was "fixed" to match a package that is not the plugin it says
  assert.match(await problems((m) => {
    const text = packPlugin(manifest({ id: 'acme/other-thing' }), { sort: script() });
    fs.writeFileSync(m.pkgFile, text);
    const e = entryOf(m); e.versions[0].sha256 = sha256(text); e.versions[0].size = Buffer.byteLength(text); write(m.entryFile, e);
  }), /the package says it is acme\/other-thing/);
  assert.match(await problems((m) => fs.rmSync(m.pkgFile)), /is missing/);
  assert.match(await problems((m) => { const e = entryOf(m); e.versions[0].size += 1; write(m.entryFile, e); }), /the entry says/);
  assert.match(await problems((m) => write(path.join(m.root, 'registry/acme/broken.json'), '{')), /is not valid JSON/);
  assert.match(await problems((m) => write(path.join(m.root, 'registry/notes.txt'), 'hi')), /only <publisher>\/<name>.json/);
  // a second plugin whose id reads like the first
  assert.match(await problems((m) => {
    const r = registerFolder(folder(manifest({ id: 'acme/jsonextras' })), { root: m.root, repoRoot: m.root, repo: 'acme/x', tag: 'v1' });
    assert.deepEqual(r.issues, []);
  }), /too easily mistaken for acme\/json-extras/);
  // a removed plugin's entry must go, and its id cannot come back
  assert.match(await problems((m) => write(path.join(m.root, 'registry/revoked.json'), { plugins: [{ id: 'acme/json-extras', reason: 'Sent input to an undeclared host.', date: '2026-12-10' }] })), /is in revoked.json/);
  assert.match(await problems((m) => write(path.join(m.root, 'registry/revoked.json'), { plugins: [{ id: 'acme/json-extras' }] })), /revoked.json: plugins\[0\] must be/);
  // a package made for someone else's publisher name
  const stolen = tmp();
  const text = packPlugin(manifest({ id: 'acme/json-extras' }), { sort: script() });
  write(path.join(stolen, 'packages/acme/json-extras-1.0.0.devvyplugin'), text);
  write(path.join(stolen, 'registry/acme/json-extras.json'), { id: 'acme/json-extras', repo: 'Acme/devvy-json-extras', versions: [{ version: '1.0.0', released: '2026-12-01', url: 'https://github.com/Acme/devvy-json-extras/releases/download/v1/x.devvyplugin', sha256: sha256(text), size: Buffer.byteLength(text) }] });
  assert.deepEqual((await check(stolen)).issues, []); // same owner in another letter case is the same owner
});

test('registry online: the release asset must be byte for byte the committed package', async () => {
  const m = market();
  const bytes = fs.readFileSync(m.pkgFile);
  const serve = (body, status = 200) => async (url) => { assert.match(String(url), /^https:\/\/github\.com\/acme\/devvy-json-extras\/releases\/download\/v1\.0\.0\//); return new Response(body, { status }); };
  assert.deepEqual((await check(m.root, { online: true, fetchImpl: serve(bytes) })).issues, []);
  assert.match((await check(m.root, { online: true, fetchImpl: serve(Buffer.concat([bytes, Buffer.from(' ')])) })).issues.join(), /the release asset's sha256 is/);
  assert.match((await check(m.root, { online: true, fetchImpl: serve('', 404) })).issues.join(), /answered HTTP 404/);
  assert.match((await check(m.root, { online: true, fetchImpl: async () => { throw new Error('offline'); } })).issues.join(), /could not download/);
});

test('registry: updates, withdrawn versions and removed plugins', async () => {
  const m = market();
  const dir2 = folder(manifest({ version: '1.1.0' }));
  assert.match(registerFolder(folder(manifest({ version: '0.9.0' })), { root: m.root, repoRoot: m.root, tag: 'v0.9.0' }).issues.join(), /is not newer than 1.0.0/);
  assert.match(registerFolder(folder(manifest(), { 'tools/sort.json': script('return 1;') }), { root: m.root, repoRoot: m.root, tag: 'v1.0.0' }).issues.join(), /a published version never changes/);
  assert.deepEqual(registerFolder(dir2, { root: m.root, repoRoot: m.root, tag: 'v1.1.0', released: '2026-12-05' }).issues, []);
  let r = await check(m.root);
  assert.deepEqual(r.issues, []);
  assert.equal(r.plugins[0].version, '1.1.0');
  assert.deepEqual(r.plugins[0].versions, ['1.0.0', '1.1.0']);
  // withdraw 1.1.0: the index goes back to 1.0.0 and tells apps that have 1.1.0
  const e = JSON.parse(fs.readFileSync(m.entryFile, 'utf8'));
  e.versions[1].yanked = 'Broke sorting of nested keys.';
  write(m.entryFile, e);
  r = await check(m.root);
  assert.deepEqual(r.issues, []);
  assert.equal(r.plugins[0].version, '1.0.0');
  assert.deepEqual(r.revoked.versions, [{ id: 'acme/json-extras', version: '1.1.0', reason: 'Broke sorting of nested keys.' }]);
  // remove the plugin altogether
  fs.rmSync(m.entryFile);
  write(path.join(m.root, 'registry/revoked.json'), { plugins: [{ id: 'acme/json-extras', reason: 'Removed at the publisher\'s request.', date: '2026-12-10' }] });
  r = await check(m.root);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.plugins, []);
  assert.deepEqual(r.revoked.plugins, [{ id: 'acme/json-extras', reason: "Removed at the publisher's request." }]);
  // and nobody can register that id again
  const again = registerFolder(folder(manifest()), { root: m.root, repoRoot: m.root, repo: 'acme/devvy-json-extras', tag: 'v2' });
  assert.deepEqual(again.issues, []);
  assert.match((await check(m.root)).issues.join(), /is in revoked.json/);
});

test('index: signed, verified, and refused when altered, signed by another key or made for another purpose', async () => {
  const { root } = market();
  const body = await buildIndexBody(await check(root), { now: new Date('2026-12-17T10:00:00Z') });
  assert.equal(body.serial, 1797501600);
  assert.equal(body.plugins[0].repo, undefined);
  const k = generateKeypair(), other = generateKeypair();
  const file = signIndex(body, k.privateKey, 'test-1');
  const read = verifyIndex(file, { 'test-1': k.publicKey });
  assert.equal(read.plugins[0].id, 'acme/json-extras');
  assert.equal(read.plugins[0].firstParty, false);
  assert.equal(read.kid, 'test-1');
  assert.throws(() => verifyIndex(file, { 'test-1': other.publicKey }), /altered or is not genuine/);
  assert.throws(() => verifyIndex(file, { 'other': k.publicKey }), /not trusted/);
  // one byte of the body changed
  const [b, s] = file.token.split('.');
  const changed = Buffer.from(Buffer.from(b, 'base64url').toString('utf8').replace('JSON extras', 'JSON extraz')).toString('base64url');
  assert.throws(() => verifyIndex({ ...file, token: `${changed}.${s}` }, { 'test-1': k.publicKey }), /altered or is not genuine/);
  // a valid signature over the same body under the tool pack context is not an index
  const bytes = Buffer.from(b, 'base64url');
  const priv = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(k.privateKey, 'base64url')]), format: 'der', type: 'pkcs8' });
  const packSig = crypto.sign(null, Buffer.concat([Buffer.from('devvy-studio-toolpack-v1.'), bytes]), priv).toString('base64url');
  assert.throws(() => verifyIndex({ ...file, token: `${b}.${packSig}` }, { 'test-1': k.publicKey }), /altered or is not genuine/);
  assert.equal(INDEX_CONTEXT, 'devvy-studio-marketplace-v1.');
  assert.throws(() => verifyIndex({ format: 'devvy-tool-catalog', version: 1, token: file.token }, { 'test-1': k.publicKey }), /not a Devvy marketplace index/);
});

test('index body: only known fields with sane values reach the app; revocations are answered', () => {
  const body = { typ: 'marketplace-index', serial: 5, issued: '2026-12-17T10:00:00Z', plugins: [{
    id: 'acme/json-extras', name: 'JSON extras', summary: 's', version: '1.0.0', released: '2026-12-01', publisher: { name: 'Acme', github: 'acme', url: 'javascript:alert(1)' },
    license: 'MIT', categories: ['data', 'bogus'], icon: '<script>', pricing: { model: 'free' }, links: { homepage: 'http://insecure.example', issues: 'https://github.com/acme/x/issues' },
    permissions: { network: ['api.acme.dev'] }, tools: [{ id: 'sort', name: 'Sort', kind: 'script' }], package: { url: 'packages/acme/json-extras-1.0.0.devvyplugin', sha256: 'a'.repeat(64), size: 10 },
    versions: ['1.0.0'], stats: { stars: 12.9, downloads: -4 }, firstParty: true, evil: 'x',
  }], revoked: { plugins: [{ id: 'gone/plugin', reason: 'Malware.' }], versions: [{ id: 'acme/json-extras', version: '0.9.0', reason: 'Bug.' }] } };
  const r = readIndexBody(body);
  const p = r.plugins[0];
  assert.equal(p.publisher.url, undefined);
  assert.deepEqual(p.categories, ['data']);
  assert.equal(p.icon, 'Package');
  assert.deepEqual(p.links, { issues: 'https://github.com/acme/x/issues' });
  assert.equal(p.firstParty, false); // worked out from the id, never taken from the list
  assert.deepEqual(p.stats, { stars: 12, downloads: 0 });
  assert.equal('evil' in p, false);
  assert.deepEqual(revocationOf(r, 'gone/plugin', '1.0.0'), { kind: 'plugin', reason: 'Malware.' });
  assert.deepEqual(revocationOf(r, 'acme/json-extras', '0.9.0'), { kind: 'version', reason: 'Bug.' });
  assert.equal(revocationOf(r, 'acme/json-extras', '1.0.0'), null);
  assert.throws(() => readIndexBody({ ...body, typ: 'toolpack' }), /not a marketplace list/);
  assert.throws(() => readIndexBody({ ...body, plugins: [{ ...body.plugins[0], package: { url: 'x', sha256: 'short', size: 1 } }] }), /has no package/);
});

test('popularity comes from GitHub at build time, and is left out when GitHub cannot be asked', async () => {
  const gh = async (url) => new Response(JSON.stringify(String(url).endsWith('/releases?per_page=100')
    ? [{ assets: [{ download_count: 40 }, { download_count: 2 }] }, { assets: [{ download_count: 8 }] }] : { stargazers_count: 17 }), { status: 200 });
  assert.deepEqual(await repoStats('acme/devvy-json-extras', { fetchImpl: gh, token: '' }), { stars: 17, downloads: 50 });
  assert.deepEqual(await repoStats('acme/x', { fetchImpl: async () => { throw new Error('offline'); }, token: '' }), {});
  const { root } = market();
  const body = await buildIndexBody(await check(root), { stats: true, fetchImpl: gh });
  assert.deepEqual(body.plugins[0].stats, { stars: 17, downloads: 50 });
});

test('validate command: prints what the marketplace would show, packs, and fails with every problem', () => {
  const dir = folder();
  let l = lines();
  assert.equal(validate([dir], l.log), 0);
  assert.match(l.out.join('\n'), /✓ acme\/json-extras 1.0.0: JSON extras[\s\S]*No network access[\s\S]*sha256 [0-9a-f]{64}/);
  const out = path.join(tmp(), 'p.devvyplugin');
  l = lines();
  assert.equal(validate([dir, '--pack', '--out', out, '--json'], l.log), 0);
  const j = JSON.parse(l.out.join('\n'));
  assert.equal(j.sha256, sha256(fs.readFileSync(out)));
  l = lines();
  assert.equal(validate([folder(manifest({ version: 'x', license: 'None' }))], l.log), 1);
  assert.match(l.out.join('\n'), /not a valid plugin[\s\S]*version: must be semver[\s\S]*license/);
  assert.equal(validate([], lines().log), 2);
});

test('build-index command: checks, refuses to write without a key, and writes a signed index with its packages', async () => {
  const { root } = market();
  let l = lines();
  assert.equal(await buildIndex(['--check', '--root', root], { out: l.log, env: {} }), 0);
  assert.match(l.out.join('\n'), /✓ 1 plugin/);
  const site = tmp();
  l = lines();
  assert.equal(await buildIndex(['--out', site, '--root', root], { out: l.log, env: {} }), 1);
  assert.match(l.out.join('\n'), /No signing key/);
  assert.equal(fs.existsSync(path.join(site, 'index.json')), false);
  const k = generateKeypair();
  assert.equal(await buildIndex(['--out', site, '--root', root], { out: lines().log, env: { DEVVY_MARKETPLACE_PRIVATE_KEY: k.privateKey, DEVVY_MARKETPLACE_KEY_ID: 'm-test' } }), 0);
  const index = verifyIndex(JSON.parse(fs.readFileSync(path.join(site, 'index.json'), 'utf8')), { 'm-test': k.publicKey });
  const pkg = fs.readFileSync(path.join(site, index.plugins[0].package.url));
  assert.equal(sha256(pkg), index.plugins[0].package.sha256);
  // a broken registry writes nothing
  fs.appendFileSync(path.join(root, 'packages/acme/json-extras-1.0.0.devvyplugin'), ' ');
  const site2 = tmp();
  assert.equal(await buildIndex(['--out', site2, '--root', root], { out: lines().log, env: { DEVVY_MARKETPLACE_PRIVATE_KEY: k.privateKey, DEVVY_MARKETPLACE_KEY_ID: 'm-test' } }), 1);
  assert.equal(fs.existsSync(path.join(site2, 'index.json')), false);
});

// ---------------------------------------------------------------------------------------------
// This repository's own registry and first-party plugins
// ---------------------------------------------------------------------------------------------

test('this repository: the registry is valid and the app\'s copy of plugin.mjs is identical', async () => {
  const r = await checkRegistry();
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.plugins.map((p) => p.id), ['devvy/freight-modes', 'devvy/gst-invoice-check', 'devvy/hl7-viewer']);
  for (const p of r.plugins) assert.deepEqual(p.permissions, { network: [], device: false, secrets: false, webApp: false }, p.id);
  assert.equal(fs.readFileSync(path.join(MARKET_ROOT, 'lib/plugin.mjs'), 'utf8'), fs.readFileSync(path.join(REPO_ROOT, 'studio/src/marketplace/plugin.mjs'), 'utf8'));
  // the template is a valid plugin as it stands
  assert.deepEqual(packFolder(path.join(MARKET_ROOT, 'template')).issues, []);
});

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const run = (plugin, tool, input, options = {}) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(MARKET_ROOT, 'packages/devvy', `${plugin}-1.0.0.devvyplugin`), 'utf8'));
  const t = pkg.tools[tool];
  const defaults = Object.fromEntries((t.options ?? []).map((o) => [o.id, o.kind === 'toggle' ? o.default === true : o.default]));
  return new AsyncFunction('input', 'options', 'vars', 'console', t.script.code)(input, { ...defaults, ...options }, {}, console);
};

test('HL7 v2 viewer: fields, components, repeats, escapes and JSON', async () => {
  const msg = ['MSH|^~\\&|LAB|GENERAL|EHR|CLINIC|202612171030||ORU^R01|MSG00001|P|2.5', 'PID|1||12345^^^HOSP^MR~99887^^^NAT^NI||DOE^JANE^Q||19800101|F', 'OBX|1|NM|718-7^Hemoglobin^LN||13.2|g/dL|12.0-16.0|N|||F', 'OBX|2|ST|NOTE||a \\T\\ b \\F\\ c'].join('\r');
  const t = await run('hl7-viewer', 'view', msg);
  assert.equal(t.$output, 'table');
  assert.deepEqual(t.columns, ['Segment', 'Position', 'Field', 'Value']);
  const row = (pos, seg) => t.rows.find((r) => r[1] === pos && (!seg || r[0] === seg));
  assert.deepEqual(row('MSH-1'), ['MSH', 'MSH-1', 'Field separator', '|']);
  assert.deepEqual(row('MSH-2'), ['MSH', 'MSH-2', 'Encoding characters', '^~\\&']);
  assert.deepEqual(row('MSH-9.1'), ['MSH', 'MSH-9.1', 'Message type', 'ORU']);
  assert.deepEqual(row('MSH-12'), ['MSH', 'MSH-12', 'Version ID', '2.5']);
  assert.deepEqual(row('PID-3[2].1'), ['PID', 'PID-3[2].1', 'Patient identifier list', '99887']);
  assert.deepEqual(row('PID-5.2'), ['PID', 'PID-5.2', 'Patient name', 'JANE']);
  assert.deepEqual(row('OBX-5', 'OBX #1'), ['OBX #1', 'OBX-5', 'Observation value', '13.2']);
  assert.deepEqual(row('OBX-5', 'OBX #2'), ['OBX #2', 'OBX-5', 'Observation value', 'a & b | c']);
  assert.equal(t.rows.some((r) => r[3] === ''), false);
  const whole = await run('hl7-viewer', 'view', msg, { components: false });
  assert.deepEqual(whole.rows.find((r) => r[1] === 'PID-5'), ['PID', 'PID-5', 'Patient name', 'DOE^JANE^Q']);
  const json = await run('hl7-viewer', 'view', msg, { json: true });
  assert.deepEqual(json[1].fields['PID-5'], ['DOE', 'JANE', 'Q']);
  assert.deepEqual(json[0].fields['MSH-9'], ['ORU', 'R01']);
  assert.equal(await run('hl7-viewer', 'view', '  '), '');
  await assert.rejects(run('hl7-viewer', 'view', 'hello world'), /starts with MSH/);
});

test('Freight mode comparison: volume, each mode\'s rule and the chargeable weight', async () => {
  const t = await run('freight-modes', 'compare', '60x40x40 cm x 10 @ 12 kg\n# pallets\n1.2 x 0.8 x 1 m x 2 @ 300 kg total\n');
  // 10 cartons of 0.096 m3 and 2 pallets of 0.96 m3 = 2.88 m3; 120 kg + 300 kg = 420 kg
  const by = Object.fromEntries(t.rows.map((r) => [r[0], r]));
  assert.equal(by['Air freight'][2], 2.88);
  assert.equal(by['Air freight'][3], 420);
  assert.equal(by['Air freight'][4], 480); assert.equal(by['Air freight'][5], 480); assert.equal(by['Air freight'][6], 'volume');
  assert.equal(by['Express courier'][4], 576);
  assert.equal(by['Sea freight (LCL)'][4], 2880);
  assert.equal(by['Road freight (Europe)'][4], 959.04);
  assert.equal(by['US domestic parcel'][4], 573.51);
  assert.match(t.columns[1], /^Rule \(as of \d{4}-\d{2}-\d{2}\)$/);
  const heavy = await run('freight-modes', 'compare', '10x10x10 @ 50');
  assert.deepEqual(heavy.rows[0].slice(4), [0.17, 50, 'weight']);
  const own = await run('freight-modes', 'compare', '50x50x50', { divisor: 4000 });
  assert.deepEqual(own.rows[0].slice(0, 2), ['Your divisor', '4000 cm³ per kg']);
  assert.equal(own.rows[0][4], 31.25);
  const inches = await run('freight-modes', 'compare', '12x12x12 x 1 @ 10', { unit: 'in', weightUnit: 'lb', lines: true });
  assert.deepEqual(inches.rows[0], [1, '30.5 × 30.5 × 30.5', 1, 0.0283, 4.54]);
  await assert.rejects(run('freight-modes', 'compare', 'a big box'), /Line 1 is not understood/);
  await assert.rejects(run('freight-modes', 'compare', '1x1x1', { unit: 'yards' }), /Size unit "yards" is not known/);
});

test('GST invoice number and HSN check: each rule, with the date of the rules', async () => {
  const t = await run('gst-invoice-check', 'check', ['INV/24-25/0001, 84713010', 'INV/24-25/0001, 8471', 'INV 24 25 0002, 8471', 'ABCDEFGHIJKLMNOPQ, 998314', '0042, 9983', 'A-1, 84710', 'A-2, 7701', 'A-3, 847130'].join('\n'));
  const r = (i) => t.rows[i];
  assert.deepEqual(r(0).slice(3), ['HSN', 'OK', '']);
  assert.match(r(1)[5], /same number as line 1/);
  assert.match(r(2)[5], /characters that are not allowed: space/);
  assert.match(r(3)[5], /17 characters \(16 at most\)/); assert.equal(r(3)[3], 'SAC');
  assert.match(r(4)[5], /may not start with 0[\s\S]*SAC code has 4 digits \(6 needed\)/);
  assert.match(r(5)[5], /HSN code has 5 digits \(4, 6 or 8\)/);
  assert.match(r(6)[5], /HSN chapter 77 does not exist/);
  assert.equal(r(7)[4], 'OK');
  assert.deepEqual(t.rows.at(-1).slice(1), ['8 checked', '', '', '6 with a problem', 'Rules as of 2026-12-01']);
  const big = await run('gst-invoice-check', 'check', 'A-1, 8471\nA-2, 847130', { above5cr: true, onlyProblems: true });
  assert.equal(big.rows.length, 2);
  assert.match(big.rows[0][5], /4 digits \(6 needed for this turnover\)/);
});

test('the published JSON Schema lists the same fields, licences and categories as the validator', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'website/public/schemas/devvy-plugin-v1.json'), 'utf8'));
  assert.deepEqual(schema.properties.license.enum, LICENSES);
  assert.deepEqual(schema.$defs.category.enum, CATEGORIES);
  const template = JSON.parse(fs.readFileSync(path.join(MARKET_ROOT, 'template/devvy-plugin.json'), 'utf8'));
  for (const k of Object.keys(template)) assert.ok(k in schema.properties, `${k} is in the schema`);
  // Every field the schema offers is one the validator accepts: a manifest using all of them has no "not a field" problem.
  const all = Object.fromEntries(Object.keys(schema.properties).map((k) => [k, template[k] ?? null]));
  assert.deepEqual(checkManifest(all).filter((i) => /is not a field/.test(i)), []);
});
