#!/usr/bin/env node
/**
 * devvy-tool: make, check, test, package and publish Devvy tools from a repository.
 * Node 18+, no dependencies. Docs: docs/guide/onboard-a-tool.md.
 *
 *   devvy-tool init <template> [dir]      python | java | node | go | command | form | webapp
 *   devvy-tool validate [dir]             check devvy-tool.json against the schema and the files
 *   devvy-tool test [dir]                 contract tests: start the backend, health, sample runs, schema
 *   devvy-tool dev [dir] [--port n]       run the backend and a preview page; add the tool to a running Devvy
 *   devvy-tool pack [dir] [--out dist]    a zip with checksums.sha256 inside and a .sha256 beside it
 *   devvy-tool publish [dir] --to <url>   upload to an organisation's hosted Devvy (its tool catalog)
 *   devvy-tool publish [dir] --catalog <folder> [--base-url <url>]   add to a static catalog folder (signed)
 *   devvy-tool publish [dir] --github-release <tag>   attach the zip to a GitHub Release (gh CLI)
 *   devvy-tool keygen <kid>               a company signing key pair for catalogs (same kind as tool packs)
 *   devvy-tool catalog verify <catalog.json> --key kid:publicKey
 *
 * Environment: DEVVY_CATALOG_TOKEN (publish --to), DEVVY_CATALOG_PRIVATE_KEY and DEVVY_CATALOG_KEY_ID
 * (publish --catalog). The tool's folder is [dir] or, when that has no devvy-tool.json, [dir]/tool.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MANIFEST_FILE, parseManifestText, LIMITS } from './lib/manifest.mjs';
import { checkRuntimes } from './lib/runtimes.mjs';
import { runContract, startBackend } from './lib/contract.mjs';
import { readZip, writeZip } from './lib/zip.mjs';
import { CATALOG_FORMAT, entryFor, generateKeypair, signCatalog, upsertTool, verifyCatalog, unb64u } from './lib/catalog.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES = ['python', 'java', 'node', 'go', 'command', 'form', 'webapp'];
const IGNORE = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', '.DS_Store', '.idea', '.vscode', 'target', 'obj', '.devvy-tool']);

class UsageError extends Error {}

function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const [k, v] = a.slice(2).split('=', 2); flags[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true); }
    else pos.push(a);
  }
  return { pos, flags };
}

/** The folder that holds devvy-tool.json: dir itself or dir/tool. */
export function toolRoot(dir = '.') {
  const d = path.resolve(dir);
  if (fs.existsSync(path.join(d, MANIFEST_FILE))) return d;
  if (fs.existsSync(path.join(d, 'tool', MANIFEST_FILE))) return path.join(d, 'tool');
  throw new UsageError(`No ${MANIFEST_FILE} in ${d} (or ${path.join(d, 'tool')}). Run "devvy-tool init <template>" to make one.`);
}

/** Every file under root, relative with "/", leaving out build folders, VCS data and .devvyignore entries. */
export function listFiles(root) {
  const extra = fs.existsSync(path.join(root, '.devvyignore')) ? fs.readFileSync(path.join(root, '.devvyignore'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (IGNORE.has(e.name) || extra.some((x) => r === x.replace(/\/$/, '') || r.startsWith(x.endsWith('/') ? x : `${x}/`))) continue;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && !e.name.endsWith('.pyc') && !e.name.endsWith('.class')) out.push(r);
    }
  };
  walk('');
  return out.sort();
}

export function loadManifest(root) {
  const text = fs.readFileSync(path.join(root, MANIFEST_FILE), 'utf8');
  return parseManifestText(text, { files: new Set(listFiles(root)) });
}

function cmdInit(template, dir) {
  if (!TEMPLATES.includes(template)) throw new UsageError(`Choose a template: ${TEMPLATES.join(', ')}.`);
  const target = path.resolve(dir ?? `my-${template}-tool`);
  if (fs.existsSync(target) && fs.readdirSync(target).length) throw new UsageError(`${target} is not empty.`);
  const toolDir = path.join(target, 'tool');
  fs.cpSync(path.join(HERE, 'templates', template), toolDir, { recursive: true });
  const wf = path.join(target, '.github', 'workflows');
  fs.mkdirSync(wf, { recursive: true });
  fs.copyFileSync(path.join(HERE, 'ci', 'tool-repo-workflow.yml'), path.join(wf, 'devvy-tool.yml'));
  // A copy of this CLI (without the templates), so the repository works on its own and in CI.
  const cli = path.join(target, '.devvy-tool');
  fs.mkdirSync(cli, { recursive: true });
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(cli, 'devvy-tool.mjs'));
  for (const d of ['lib', 'schema']) fs.cpSync(path.join(HERE, d), path.join(cli, d), { recursive: true });
  fs.writeFileSync(path.join(target, 'README.md'), `# ${template} tool for Devvy\n\nThe tool is in \`tool/\`: \`devvy-tool.json\` (the manifest), \`backend/\`, \`tests/contract.json\`${template === 'webapp' ? ' and `frontend/`' : ''}.\n\n\`\`\`sh\nnode .devvy-tool/devvy-tool.mjs validate\nnode .devvy-tool/devvy-tool.mjs test\nnode .devvy-tool/devvy-tool.mjs dev\nnode .devvy-tool/devvy-tool.mjs pack\n\`\`\`\n\nCI (.github/workflows/devvy-tool.yml) validates and runs the contract tests on every push; on a release it attaches the package and, when configured, publishes it to your organisation's catalog. See docs/guide/onboard-a-tool.md in the Devvy repository.\n`);
  const rel = path.relative(process.cwd(), target) || '.';
  console.log(`Made ${rel} from the ${template} template.\nNext: edit tool/devvy-tool.json (id, name, owner), then run "node ${path.join(rel, '.devvy-tool', 'devvy-tool.mjs')} test ${rel}".`);
}

function cmdValidate(dir) {
  const root = toolRoot(dir);
  const v = loadManifest(root);
  if (!v.ok) { console.error(`✗ ${path.join(root, MANIFEST_FILE)}:`); for (const i of v.issues) console.error(`  • ${i}`); return 1; }
  const m = v.manifest;
  console.log(`✓ ${m.id} ${m.version}: ${m.name} (frontend ${m.frontend.type}, backend ${m.backend.type})`);
  for (const r of checkRuntimes(m.runtimes)) console.log(`${r.ok ? '  ✓' : '  !'} ${r.message}`);
  const size = listFiles(root).reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
  if (m.frontend.type === 'webapp' && size > LIMITS.bundleBytes * 5) console.log(`  ! The folder is ${Math.round(size / 1024)} KB; keep the frontend bundle small.`);
  return 0;
}

async function cmdTest(dir) {
  const root = toolRoot(dir);
  const v = loadManifest(root);
  if (!v.ok) { cmdValidate(dir); return 1; }
  const missing = checkRuntimes(v.manifest.runtimes).filter((r) => !r.ok);
  for (const r of missing) console.error(`✗ ${r.message}`);
  if (missing.length) return 1;
  console.log(`Contract tests for ${v.manifest.id} (${v.manifest.backend.type} backend)`);
  const checks = await runContract(root, v.manifest, { log: (l) => console.log(`  ${l}`) });
  const failed = checks.filter((c) => !c.ok && !c.skipped);
  console.log(failed.length ? `${failed.length} of ${checks.length} checks failed.` : `All ${checks.filter((c) => !c.skipped).length} checks passed.`);
  return failed.length ? 1 : 0;
}

export function packTool(root, outDir) {
  const v = loadManifest(root);
  if (!v.ok) throw new UsageError(`${MANIFEST_FILE} is not valid:\n${v.issues.map((i) => `  • ${i}`).join('\n')}`);
  const files = listFiles(root).filter((f) => f !== 'checksums.sha256');
  const entries = files.map((name) => ({ name, data: fs.readFileSync(path.join(root, name)) }));
  const sums = entries.map((e) => `${crypto.createHash('sha256').update(e.data).digest('hex')}  ${e.name}`).join('\n') + '\n';
  const zip = writeZip([...entries, { name: 'checksums.sha256', data: Buffer.from(sums) }]);
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${v.manifest.id}-${v.manifest.version}.zip`);
  fs.writeFileSync(file, zip);
  const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  fs.writeFileSync(`${file}.sha256`, `${sha256}  ${path.basename(file)}\n`);
  return { file, sha256, size: zip.length, manifest: v.manifest };
}

/** Check a package zip: checksums.sha256 lists every file with the right hash, and the manifest is valid. */
export function verifyPackage(buf) {
  const entries = readZip(buf);
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  const sums = byName.get('checksums.sha256');
  if (!sums) throw new Error('The package has no checksums.sha256.');
  const listed = new Map(sums.toString('utf8').trim().split('\n').map((l) => { const m = l.match(/^([a-f0-9]{64})\s+\*?(.+)$/); return m ? [m[2], m[1]] : [l, '']; }));
  for (const [name, data] of byName) {
    if (name === 'checksums.sha256') continue;
    if (listed.get(name) !== crypto.createHash('sha256').update(data).digest('hex')) throw new Error(`${name} does not match checksums.sha256.`);
  }
  for (const name of listed.keys()) if (!byName.has(name)) throw new Error(`${name} is listed in checksums.sha256 but missing.`);
  const v = parseManifestText(byName.get(MANIFEST_FILE)?.toString('utf8') ?? '', { files: new Set(byName.keys()) });
  if (!v.ok) throw new Error(`devvy-tool.json is not valid: ${v.issues.join('; ')}`);
  return v.manifest;
}

async function cmdPublish(dir, flags) {
  const root = toolRoot(dir);
  const { file, sha256, size, manifest } = packTool(root, path.resolve(flags.out ?? path.join(root, 'dist')));
  console.log(`Packed ${path.basename(file)} (${size} bytes, sha256 ${sha256.slice(0, 12)}…)`);
  if (flags.to) {
    // An organisation's hosted Devvy: its catalog takes the zip and signs the new catalog itself.
    const token = process.env.DEVVY_CATALOG_TOKEN;
    if (!token) throw new UsageError('Set DEVVY_CATALOG_TOKEN to the hosted catalog\'s publish token.');
    const base = String(flags.to).replace(/\/+$/, '');
    const res = await fetch(`${base}/api/catalog/publish`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/zip', 'X-Devvy-Sha256': sha256 },
      body: fs.readFileSync(file),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`The catalog refused the tool: HTTP ${res.status} ${text.slice(0, 500)}`);
    const r = JSON.parse(text);
    console.log(`Published ${manifest.id} ${manifest.version} to ${base}. Catalog: ${r.catalog ?? `${base}/api/catalog/catalog.json`}`);
    return 0;
  }
  if (flags.catalog) {
    // A static catalog folder (GitHub Pages, S3, any web server): signed here.
    const key = process.env.DEVVY_CATALOG_PRIVATE_KEY, kid = process.env.DEVVY_CATALOG_KEY_ID;
    if (!key || !kid) throw new UsageError('Set DEVVY_CATALOG_PRIVATE_KEY and DEVVY_CATALOG_KEY_ID (devvy-tool keygen makes them).');
    const folder = path.resolve(flags.catalog);
    fs.mkdirSync(path.join(folder, 'tools'), { recursive: true });
    const catFile = path.join(folder, 'catalog.json');
    let body = { id: flags.id ?? 'company', name: flags.name ?? 'Company tools', org: flags.org ?? '', tools: [] };
    if (fs.existsSync(catFile)) {
      const raw = JSON.parse(fs.readFileSync(catFile, 'utf8'));
      if (raw.format !== CATALOG_FORMAT) throw new Error(`${catFile} is not a tool catalog.`);
      const old = JSON.parse(unb64u(raw.token.split('.')[0]).toString('utf8'));
      if (old.kid !== kid) throw new Error(`The catalog is signed with key ${old.kid}; sign it with the same key.`);
      body = old;
    }
    fs.copyFileSync(file, path.join(folder, 'tools', path.basename(file)));
    const url = flags['base-url'] ? `${String(flags['base-url']).replace(/\/+$/, '')}/tools/${path.basename(file)}` : `tools/${path.basename(file)}`;
    const { typ, kid: _k, ...rest } = body;
    fs.writeFileSync(catFile, JSON.stringify(signCatalog(upsertTool(rest, entryFor(manifest, { url, sha256, size })), key, kid), null, 2) + '\n');
    console.log(`Added ${manifest.id} ${manifest.version} to ${catFile}. Serve the folder over https and subscribe to catalog.json in Devvy.`);
    return 0;
  }
  if (flags['github-release']) {
    const r = spawnSync('gh', ['release', 'upload', String(flags['github-release']), file, `${file}.sha256`, '--clobber'], { stdio: 'inherit' });
    return r.status ?? 1;
  }
  throw new UsageError('Say where to publish: --to <hosted Devvy URL>, --catalog <folder> or --github-release <tag>.');
}

/** The running Devvy engine on this computer (engine.json), or null. */
export function findEngine() {
  const base = process.env.DEVVY_DATA_DIR ?? (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Devvy Studio')
    : process.platform === 'win32' ? path.join(process.env.APPDATA ?? os.homedir(), 'Devvy Studio')
      : path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share'), 'devvy-studio'));
  try { const e = JSON.parse(fs.readFileSync(path.join(base, 'engine.json'), 'utf8')); return e.url && e.key ? e : null; } catch { return null; }
}

async function cmdDev(dir, flags) {
  const root = toolRoot(dir);
  const v = loadManifest(root);
  if (!v.ok) { cmdValidate(dir); return 1; }
  const m = v.manifest;
  for (const r of checkRuntimes(m.runtimes)) if (!r.ok) { console.error(`✗ ${r.message}`); return 1; }
  const backend = m.backend.type === 'none' && !m.backend.script ? null : await startBackend(root, m, { log: (l) => console.log(l) });
  const engine = findEngine();
  if (engine) {
    try {
      const r = await fetch(`${engine.url}/api/studio/toolhost/install`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Devvy-Key': engine.key, 'X-Devvy-App': 'cli' }, body: JSON.stringify({ source: { kind: 'folder', path: root, dev: true } }) });
      console.log(r.ok ? `Added to Devvy (engine ${engine.url}): open Tool Builder > Add a tool > "From devvy-tool dev" to use it.` : `Devvy's engine did not take the tool: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
    } catch (e) { console.log(`Devvy's engine is not reachable (${e.message}); preview only.`); }
  } else console.log('Devvy is not running on this computer; preview only. Start the desktop app to add the tool to it.');
  const port = Number(flags.port ?? 5199);
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST' && u.pathname === '/__devvy/run') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const reply = backend ? await backend.call(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) : { error: 'This tool has no backend.' };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(reply));
    }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(previewPage(m)); }
    if (u.pathname.startsWith('/tool/')) {
      const rel = decodeURIComponent(u.pathname.slice(6));
      const p = path.resolve(root, rel);
      if (!p.startsWith(root + path.sep) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
      const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(p)] ?? 'application/octet-stream';
      let body = fs.readFileSync(p);
      if (type === 'text/html') body = Buffer.from(body.toString('utf8').replace(/<head>/i, `<head><script>${DEV_BRIDGE}</script>`));
      res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': "default-src 'self' 'unsafe-inline'; connect-src 'none'; frame-ancestors 'self'" });
      return res.end(body);
    }
    res.writeHead(404); res.end();
  });
  server.listen(port, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${port}  (Ctrl+C to stop)`));
  const stop = async () => { server.close(); await backend?.stop(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return new Promise(() => {});
}

/** The page side of the bridge for the preview (the app injects its own; see studio/src/usertools/pkg/bridge.ts). */
const DEV_BRIDGE = `(function(){var n=0,w={},h={};addEventListener('message',function(e){var d=e.data;if(!d||d.devvy!==2)return;if(d.id&&w[d.id]){w[d.id](d.error?{error:d.error}:d.result);delete w[d.id];}else if(d.event&&h[d.event])h[d.event].forEach(function(f){f(d.data);});});function call(m,p){return new Promise(function(r){var id=++n;w[id]=r;parent.postMessage({devvy:2,id:id,method:m,params:p||{}},'*');});}
window.devvy={getInputs:function(){return call('getInputs');},run:function(r){return call('run',r);},output:function(o){parent.postMessage({devvy:2,id:++n,method:'output',params:{outputs:o}},'*');},theme:function(){return call('theme');},on:function(ev,f){(h[ev]=h[ev]||[]).push(f);}};})();`;

function previewPage(m) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fields = [...m.inputs.filter((i) => i.kind !== 'file').map((i) => `<label>${esc(i.label ?? i.id)}<textarea data-input="${esc(i.id)}">${esc(i.sample ?? '')}</textarea></label>`),
    ...m.options.map((o) => o.kind === 'select' ? `<label>${esc(o.label)}<select data-option="${esc(o.id)}">${o.choices.map((c) => `<option ${c.value === o.default ? 'selected' : ''} value="${esc(c.value)}">${esc(c.label ?? c.value)}</option>`).join('')}</select></label>`
      : o.kind === 'toggle' ? `<label><input type="checkbox" data-option="${esc(o.id)}" ${o.default ? 'checked' : ''}> ${esc(o.label)}</label>`
        : `<label>${esc(o.label)}<input data-option="${esc(o.id)}" data-kind="${o.kind}" value="${esc(o.default ?? '')}"></label>`)].join('\n');
  return `<!doctype html><meta charset="utf-8"><title>${esc(m.name)} · devvy-tool dev</title>
<style>body{font:14px system-ui;margin:0;display:flex;height:100vh}aside{width:340px;padding:12px;border-right:1px solid #ddd;overflow:auto}main{flex:1;display:flex;flex-direction:column}label{display:block;margin:8px 0;color:#555}textarea,input,select{display:block;width:100%;box-sizing:border-box;margin-top:4px}textarea{height:90px;font-family:monospace}pre{background:#f6f6f6;padding:8px;white-space:pre-wrap}iframe{flex:1;border:0}</style>
<aside><h3>${esc(m.name)} <small>${esc(m.version)}</small></h3><p>Preview of the ${m.frontend.type} frontend with the ${m.backend.type} backend. In Devvy the tool gets the app's own input panel and output.</p>${fields}<button id="run">Run</button><h4>Output</h4><pre id="out"></pre></aside>
<main>${m.frontend.type === 'webapp' ? `<iframe id="app" sandbox="allow-scripts allow-forms" src="/tool/${esc(m.frontend.entry)}"></iframe>` : ''}</main>
<script>
const vals=()=>{const inputs={},options={};document.querySelectorAll('[data-input]').forEach(e=>inputs[e.dataset.input]=e.value);document.querySelectorAll('[data-option]').forEach(e=>options[e.dataset.option]=e.type==='checkbox'?e.checked:e.dataset.kind==='number'||e.dataset.kind==='range'?Number(e.value):e.value);return{inputs,options};};
const run=async(r)=>(await fetch('/__devvy/run',{method:'POST',body:JSON.stringify(r)})).json();
const show=(o)=>{document.getElementById('out').textContent=JSON.stringify(o,null,2);};
document.getElementById('run').onclick=async()=>show(await run(vals()));
addEventListener('message',async(e)=>{const f=document.getElementById('app');if(!f||e.source!==f.contentWindow)return;const d=e.data;if(!d||d.devvy!==2)return;
const reply=(result)=>f.contentWindow.postMessage({devvy:2,id:d.id,result},'*');
if(d.method==='getInputs')reply(vals());else if(d.method==='theme')reply({mode:'light',tokens:{}});else if(d.method==='run')reply(await run({inputs:d.params.inputs||{},options:d.params.options||{}}));else if(d.method==='output')show({outputs:d.params.outputs});});
</script>`;
}

function cmdKeygen(kid) {
  if (!kid || !/^[A-Za-z0-9_.-]{1,64}$/.test(kid)) throw new UsageError('Give a key id, such as acme-1.');
  const { publicKey, privateKey } = generateKeypair();
  console.log(`Public key (add it in Devvy: Settings > Tool packs > Add company pack key):\n  ${kid}:${publicKey}\n\nPrivate key (keep it secret: a CI secret, or the hosted catalog's environment):\n  DEVVY_CATALOG_KEY_ID=${kid}\n  DEVVY_CATALOG_PRIVATE_KEY=${privateKey}`);
}

function cmdCatalog(sub, file, flags) {
  if (sub !== 'verify' || !file) throw new UsageError('Usage: devvy-tool catalog verify <catalog.json> --key kid:publicKey');
  const [kid, pub] = String(flags.key ?? '').split(':');
  const body = verifyCatalog(JSON.parse(fs.readFileSync(file, 'utf8')), { [kid]: pub });
  console.log(`✓ ${body.name} (${body.tools.length} tools, updated ${body.updated}), signed by ${body.kid}`);
  for (const t of body.tools) console.log(`  ${t.id} ${t.version}  ${t.sha256.slice(0, 12)}…  ${t.url}`);
}

export async function main(argv = process.argv.slice(2)) {
  const { pos, flags } = parseArgs(argv);
  const [cmd, ...rest] = pos;
  try {
    switch (cmd) {
      case 'init': cmdInit(rest[0], rest[1]); return 0;
      case 'validate': return cmdValidate(rest[0]);
      case 'test': return await cmdTest(rest[0]);
      case 'dev': return await cmdDev(rest[0], flags);
      case 'pack': { const r = packTool(toolRoot(rest[0]), path.resolve(flags.out ?? path.join(toolRoot(rest[0]), 'dist'))); console.log(`${r.file}\nsha256 ${r.sha256}`); return 0; }
      case 'publish': return await cmdPublish(rest[0], flags);
      case 'keygen': cmdKeygen(rest[0]); return 0;
      case 'catalog': cmdCatalog(rest[0], rest[1], flags); return 0;
      default:
        console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].split('\n').slice(2).map((l) => l.replace(/^ \* ?/, '')).join('\n'));
        return cmd ? 2 : 0;
    }
  } catch (e) {
    console.error(e instanceof UsageError ? e.message : `devvy-tool: ${e.message}`);
    return e instanceof UsageError ? 2 : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { if (typeof code === 'number') process.exitCode = code; });
}
