// Builds the open-source line's GitHub Pages site (https://dineshrvl.github.io/devvy/) into pages/_site
// (or the folder given):  node pages/build.mjs [out]
//
//   index.html, style.css, assets/   the site as written, with the extension's release notes
//                                    (extension/WHATSNEW.md) rendered into the "What's new" section
//   packs/                           the signed tool packs the open-source extension installs
//                                    (studio/src/platform/publicServers.ts packsIndex). Every pack the
//                                    index lists must carry a valid signature by a Devvy key, or the
//                                    build fails: the app checks it again before installing.
//   schemas/                         the JSON Schemas of the tool and plugin file formats, with their
//                                    address set to this site
//   .nojekyll                        so GitHub Pages serves the files as they are
//
// Node's standard library only. The build fails if anything in the site names a commercial Devvy server.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
export const SITE_URL = 'https://dineshrvl.github.io/devvy';
const COMMERCIAL_HOST = /thedevvy\.com/i;
const PACK_CONTEXT = 'devvy-studio-toolpack-v1.';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Inline Markdown of the release notes: **bold**, `code`, [text](https link). Everything else is text. */
export function inline(md) {
  let out = '';
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;
  let last = 0;
  for (let m; (m = re.exec(md));) {
    out += esc(md.slice(last, m.index));
    if (m[1] !== undefined) out += `<strong>${inline(m[1])}</strong>`;
    else if (m[2] !== undefined) out += `<code>${esc(m[2])}</code>`;
    else if (m[3] !== undefined) out += `<a href="${esc(m[4])}">${esc(m[3])}</a>`;
    else out += `<a href="${esc(m[5])}">${esc(m[5])}</a>`;
    last = re.lastIndex;
  }
  return out + esc(md.slice(last));
}

/** The dated sections of WHATSNEW.md ("## YYYY-MM-DD[.n] — Title"), newest first, as the extension reads them. */
export function parseNotes(text) {
  const body = text.replace(/<!--[\s\S]*?-->/g, '');
  const sections = [];
  const re = /^## (\d{4}-\d{2}-\d{2})(?:\.\d+)? [—-] (.+)$/gm;
  const heads = [...body.matchAll(re)];
  heads.forEach((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : body.length;
    const lines = body.slice(h.index + h[0].length, end).split('\n').map((l) => l.trim());
    const bullets = lines.filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    const paras = lines.filter((l) => l && !l.startsWith('- ') && !/^If Devvy helps you/.test(l));
    sections.push({ date: h[1], title: h[2].trim(), bullets, paras });
  });
  return sections;
}

export function renderNotes(sections, recent = 6) {
  const one = (s) => [
    '<article>',
    `  <h3>${inline(s.title)}</h3>`,
    `  <time datetime="${s.date}">${new Date(`${s.date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</time>`,
    s.bullets.length ? `  <ul>\n${s.bullets.map((b) => `    <li>${inline(b)}</li>`).join('\n')}\n  </ul>` : '',
    ...s.paras.map((p) => `  <p>${inline(p)}</p>`),
    '</article>',
  ].filter(Boolean).join('\n');
  const first = sections.slice(0, recent).map(one).join('\n');
  const rest = sections.slice(recent);
  return rest.length ? `${first}\n<details class="older">\n<summary>Earlier updates (${rest.length})</summary>\n${rest.map(one).join('\n')}\n</details>` : first;
}

const unb64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** Throws unless `token` is a tool pack signed by one of `keys` (key id -> base64url raw Ed25519 public key). */
export function verifyPack(token, keys) {
  const parts = String(token).trim().split('.');
  if (parts.length !== 2 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) throw new Error('not a tool pack token');
  const body = JSON.parse(unb64u(parts[0]).toString('utf8'));
  const raw = keys[body.kid];
  if (!raw) throw new Error(`signed by an unknown key (${body.kid})`);
  // A raw 32-byte Ed25519 public key, wrapped in its fixed SubjectPublicKeyInfo header.
  const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), unb64u(raw)]), format: 'der', type: 'spki' });
  if (!crypto.verify(null, Buffer.from(PACK_CONTEXT + parts[0]), key, unb64u(parts[1]))) throw new Error('the signature does not match');
  if (body.typ !== 'toolpack' || body.channel !== 'public') throw new Error('not a public tool pack');
  return body;
}

/** Copy the pack list and its packs, each verified. Packs are committed in pages/packs/, already signed. */
export function copyPacks(src, out, keys) {
  const index = JSON.parse(fs.readFileSync(path.join(src, 'index.json'), 'utf8'));
  if (index.version !== 1 || !Array.isArray(index.packs)) throw new Error(`${src}/index.json is not a pack list`);
  fs.mkdirSync(out, { recursive: true });
  for (const e of index.packs) {
    if (typeof e.url !== 'string' || !/^[A-Za-z0-9._-]+$/.test(e.url)) throw new Error(`pack ${e.id}: "url" must be a file name next to index.json`);
    const token = fs.readFileSync(path.join(src, e.url), 'utf8');
    let body;
    try { body = verifyPack(token, keys); } catch (err) { throw new Error(`pack ${e.url}: ${err.message}`); }
    if (body.id !== e.id || body.version !== e.version) throw new Error(`pack ${e.url}: the index says ${e.id} ${e.version}, the pack is ${body.id} ${body.version}`);
    fs.writeFileSync(path.join(out, e.url), token);
  }
  fs.writeFileSync(path.join(out, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  return index.packs.length;
}

/** The published schemas, with their address ($id) on this site: what the open-source build writes as "$schema". */
export function copySchemas(src, out) {
  fs.mkdirSync(out, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(src).filter((x) => /^devvy-(tool|plugin)-v\d+\.json$/.test(x)).sort()) {
    const text = fs.readFileSync(path.join(src, f), 'utf8').replace(/https:\/\/thedevvy\.com\/schemas\//g, `${SITE_URL}/schemas/`);
    JSON.parse(text);
    fs.writeFileSync(path.join(out, f), text);
    n++;
  }
  return n;
}

export function commercialMentions(dir) {
  const hits = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const p = path.join(e.parentPath ?? e.path, e.name);
    fs.readFileSync(p, 'latin1').split('\n').forEach((l, i) => { if (COMMERCIAL_HOST.test(l)) hits.push(`${path.relative(dir, p)}:${i + 1}`); });
  }
  return hits;
}

export function build(out = path.join(here, '_site')) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'assets'), { recursive: true });

  const notes = parseNotes(fs.readFileSync(path.join(root, 'extension', 'WHATSNEW.md'), 'utf8'));
  if (!notes.length) throw new Error('extension/WHATSNEW.md has no dated section');
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
  const slot = /<!-- WHATSNEW:START[^>]*-->[\s\S]*?<!-- WHATSNEW:END -->/;
  if (!slot.test(html)) throw new Error('pages/index.html has lost its WHATSNEW markers');
  fs.writeFileSync(path.join(out, 'index.html'), html.replace(slot, () => renderNotes(notes)));
  for (const f of ['style.css', 'sponsor.html']) fs.copyFileSync(path.join(here, f), path.join(out, f));
  for (const f of fs.readdirSync(path.join(here, 'assets'))) fs.copyFileSync(path.join(here, 'assets', f), path.join(out, 'assets', f));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');

  const keys = JSON.parse(fs.readFileSync(path.join(root, 'studio', 'src', 'toolpacks', 'keys.json'), 'utf8')).keys;
  const packs = copyPacks(path.join(here, 'packs'), path.join(out, 'packs'), keys);
  const schemas = copySchemas(path.join(here, 'schemas'), path.join(out, 'schemas'));

  const hits = commercialMentions(out);
  if (hits.length) throw new Error(`the site names a commercial Devvy server:\n  ${hits.join('\n  ')}`);
  return { out, notes: notes.length, packs, schemas };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = build(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
    console.log(`pages: ${r.out}: ${r.notes} release notes, ${r.packs} tool pack(s), ${r.schemas} schemas`);
  } catch (e) {
    console.error(`pages: ${e.message}`);
    process.exit(1);
  }
}
