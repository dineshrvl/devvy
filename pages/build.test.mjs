// node --test pages/*.test.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SITE_URL, build, commercialMentions, copyPacks, inline, parseNotes, renderNotes, verifyPack } from './build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-pages-'));
const b64u = (b) => Buffer.from(b).toString('base64url');

function signer() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const sign = (body) => {
    const b = b64u(JSON.stringify(body));
    return `${b}.${b64u(crypto.sign(null, Buffer.from(`devvy-studio-toolpack-v1.${b}`), privateKey))}`;
  };
  return { keys: { t1: b64u(raw) }, sign };
}
const pack = (over = {}) => ({ kid: 't1', typ: 'toolpack', id: 'example', name: 'Example', version: '1.0.0', released: '2026-12-19', channel: 'public', minPlan: 'community', tools: [], ...over });

test('the site as written names no commercial server and loads nothing from elsewhere', () => {
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(here, 'style.css'), 'utf8');
  assert.doesNotMatch(html + css, /thedevvy\.com/i);
  assert.doesNotMatch(html, /<script/i, 'no scripts');
  assert.doesNotMatch(html + css, /@import|url\(\s*["']?https?:|<link[^>]+href="https?:/i, 'no remote styles or fonts');
  for (const m of html.matchAll(/\s(?:src|href)="([^"#][^"]*)"/g)) {
    const u = m[1];
    if (/^https:\/\//.test(u)) continue;                     // a link the reader may follow
    assert.ok(fs.existsSync(path.join(here, u.replace(/^\.\//, '') || 'index.html')), `missing local file: ${u}`);
  }
  for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.match(html, new RegExp(`id="${m[1]}"`), `no section #${m[1]}`);
});

test('the Sponsor page loads the payment button and nothing else from elsewhere', () => {
  const html = fs.readFileSync(path.join(here, 'sponsor.html'), 'utf8');
  assert.doesNotMatch(html, /thedevvy\.com/i);
  assert.deepEqual([...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]), ['https://checkout.razorpay.com/v1/payment-button.js']);
  assert.equal(html.match(/<script/g).length, 1);
});

test('install links cover both extensions on both marketplaces', () => {
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
  for (const u of [
    'https://marketplace.visualstudio.com/items?itemName=Devvy.devvy"', 'https://open-vsx.org/extension/Devvy/devvy"',
    'https://marketplace.visualstudio.com/items?itemName=Devvy.devvy-net-perf"', 'https://open-vsx.org/extension/Devvy/devvy-net-perf"',
    'https://github.com/dineshrvl/devvy"', 'https://github.com/dineshrvl/devvy/blob/main/CONTRIBUTING.md"',
  ]) assert.ok(html.includes(u), u);
  assert.match(html, /AGPL/);
});

test('the privacy section lists every host the open-source app may call directly', () => {
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
  const hostsFile = fs.readFileSync(path.join(root, 'extension', 'src', 'html.ts'), 'utf8');
  const direct = [...hostsFile.slice(hostsFile.indexOf('export const DIRECT_HOSTS'), hostsFile.indexOf('];', hostsFile.indexOf('export const DIRECT_HOSTS'))).matchAll(/'https:\/\/([^']+)'/g)].map((m) => m[1]);
  assert.ok(direct.length >= 4, 'read the list from extension/src/html.ts');
  for (const h of [...direct, 'github.com', new URL(SITE_URL).host]) assert.ok(html.includes(h), `the privacy section does not mention ${h}`);
});

test('release notes: sections, bullets and inline Markdown', () => {
  const s = parseNotes('# T\n\n<!-- ## 2020-01-01 — not this -->\n\n## 2026-12-19.1 — New <thing>\n\n- **A.** One `x` and [a link](https://example.org/a).\n- B & C\n\n**Do this:** run it.\n\n## 2026-12-09 — Older\n\n- C\n');
  assert.deepEqual(s.map((x) => [x.date, x.title, x.bullets.length, x.paras.length]), [['2026-12-19', 'New <thing>', 2, 1], ['2026-12-09', 'Older', 1, 0]]);
  const html = renderNotes(s, 1);
  assert.match(html, /<h3>New &lt;thing&gt;<\/h3>/);
  assert.match(html, /<time datetime="2026-12-19">19 December 2026<\/time>/);
  assert.match(html, /<strong>A\.<\/strong> One <code>x<\/code> and <a href="https:\/\/example\.org\/a">a link<\/a>\./);
  assert.match(html, /B &amp; C/);
  assert.match(html, /<details class="older">\n<summary>Earlier updates \(1\)<\/summary>/);
  assert.equal(inline('<script>alert(1)</script> [x](javascript:alert(1))'), '&lt;script&gt;alert(1)&lt;/script&gt; [x](javascript:alert(1))');
  assert.equal(inline('see https://dineshrvl.github.io/devvy/.'), 'see <a href="https://dineshrvl.github.io/devvy/">https://dineshrvl.github.io/devvy/</a>.');
});

test('a pack is published only with a valid signature by a trusted key', () => {
  const { keys, sign } = signer();
  const good = sign(pack());
  assert.equal(verifyPack(good, keys).id, 'example');
  const [b, sig] = good.split('.');
  assert.throws(() => verifyPack(`${b64u(JSON.stringify(pack({ name: 'Changed' })))}.${sig}`, keys), /signature/);
  assert.throws(() => verifyPack(good, { other: keys.t1 }), /unknown key/);
  assert.throws(() => verifyPack(signer().sign(pack()), keys), /signature/);
  assert.throws(() => verifyPack(sign(pack({ channel: 'org' })), keys), /public/);
  assert.throws(() => verifyPack('nonsense', keys), /not a tool pack/);
  assert.ok(b);

  const src = tmp(), out = tmp();
  fs.writeFileSync(path.join(src, 'example-1.0.0.devvypack'), good);
  fs.writeFileSync(path.join(src, 'index.json'), JSON.stringify({ version: 1, packs: [{ id: 'example', name: 'Example', version: '1.0.0', url: 'example-1.0.0.devvypack', channel: 'public' }] }));
  assert.equal(copyPacks(src, out, keys), 1);
  assert.equal(fs.readFileSync(path.join(out, 'example-1.0.0.devvypack'), 'utf8'), good);
  // An altered pack, a wrong version in the index, or a path out of the folder stops the build.
  fs.writeFileSync(path.join(src, 'example-1.0.0.devvypack'), `${b}.${b64u('x'.repeat(64))}`);
  assert.throws(() => copyPacks(src, tmp(), keys), /signature/);
  fs.writeFileSync(path.join(src, 'example-1.0.0.devvypack'), good);
  fs.writeFileSync(path.join(src, 'index.json'), JSON.stringify({ version: 1, packs: [{ id: 'example', version: '2.0.0', url: 'example-1.0.0.devvypack' }] }));
  assert.throws(() => copyPacks(src, tmp(), keys), /the index says/);
  fs.writeFileSync(path.join(src, 'index.json'), JSON.stringify({ version: 1, packs: [{ id: 'example', version: '1.0.0', url: '../x.devvypack' }] }));
  assert.throws(() => copyPacks(src, tmp(), keys), /file name/);
});

test('the built site: release notes in, packs and schemas served, nothing commercial', () => {
  const out = path.join(tmp(), 'site');
  const r = build(out);
  assert.ok(r.notes >= 10);
  assert.equal(r.schemas, 3);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.ok((html.match(/<article>/g) ?? []).length === r.notes);
  assert.doesNotMatch(html, /WHATSNEW:START/);
  assert.deepEqual(commercialMentions(out), []);
  assert.ok(fs.existsSync(path.join(out, '.nojekyll')));
  // What the open-source app asks this site for (studio/src/platform/publicServers.ts).
  const servers = fs.readFileSync(path.join(root, 'studio', 'src', 'platform', 'publicServers.ts'), 'utf8');
  assert.ok(servers.includes(`export const PAGES_URL = '${SITE_URL}';`));
  const index = JSON.parse(fs.readFileSync(path.join(out, 'packs', 'index.json'), 'utf8'));
  assert.equal(index.version, 1);
  assert.ok(Array.isArray(index.packs));
  for (const f of ['devvy-tool-v1.json', 'devvy-tool-v2.json', 'devvy-plugin-v1.json']) {
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'schemas', f), 'utf8')).$id, `${SITE_URL}/schemas/${f}`);
  }
});

test('the schemas are the published ones, with only their address changed', { skip: !fs.existsSync(path.join(root, 'website', 'public', 'schemas')) }, () => {
  for (const f of fs.readdirSync(path.join(here, 'schemas'))) {
    const site = fs.readFileSync(path.join(root, 'website', 'public', 'schemas', f), 'utf8').replace(/https:\/\/thedevvy\.com\/schemas\//g, `${SITE_URL}/schemas/`);
    assert.equal(fs.readFileSync(path.join(here, 'schemas', f), 'utf8'), site, f);
  }
});
