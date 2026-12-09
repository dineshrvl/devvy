/**
 * The launcher shared by the Claude Desktop extension and the Claude Code plugin
 * (integrations/claude-code/devvy/server/devvy-mcp.mjs): finding an engine, downloading and checking
 * one (with the network mocked), and the MCP answers it gives while it sets up.
 *
 *   node --test integrations/test/
 */
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  Setup, allowList, writeList, childEnv, desktopCandidates, editorStorageDirs, findEngine, installEngine, installedIn, launcherTarget,
  parseBool, pickAsset, sha256Matches, unsafeEntry, updateIfDue, binaryName,
} from '../claude-code/devvy/server/devvy-mcp.mjs';

const posix = process.platform !== 'win32';
const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-launcher-test-')); made.push(d); return d; };
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const touch = (p, text = '') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text, { mode: 0o755 }); return p; };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// A fake engine: `devvy-engine --mcp-stdio` that answers initialize, tools/list and tools/call.
const FAKE_ENGINE = `
import * as readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
rl.on('line', (l) => {
  const m = JSON.parse(l);
  if (m.id === undefined) return;
  if (m.method === 'initialize') return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'devvy', version: 'fake' } } });
  if (m.method === 'tools/list') return send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'devvy_list_tools', inputSchema: { type: 'object' } }] } });
  if (m.method === 'tools/call') return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'allow=' + (process.env.DEVVY_AI_ALLOW ?? 'unset') + ' write=' + (process.env.DEVVY_AI_WRITE ?? 'unset') }], isError: false } });
  send({ jsonrpc: '2.0', id: m.id, result: {} });
});
rl.on('close', () => process.exit(0));
`;

/** A zip like a release's engine zip (devvy-engine/devvy-engine), made with Python's zipfile. */
function engineZip(dir, { extra } = {}) {
  const src = path.join(dir, 'zipsrc');
  touch(path.join(src, 'devvy-engine', 'fake.mjs'), FAKE_ENGINE);
  touch(path.join(src, 'devvy-engine', binaryName()), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake.mjs" "$@"\n`);
  const zip = path.join(dir, 'engine.zip');
  const py = 'import sys,os,zipfile\nsrc,out=sys.argv[1],sys.argv[2]\nz=zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED)\n'
    + 'for root,_,files in os.walk(src):\n  for f in files:\n    p=os.path.join(root,f);i=zipfile.ZipInfo(os.path.relpath(p,src));i.external_attr=0o755<<16\n    z.writestr(i,open(p,"rb").read())\n'
    + 'extra=sys.argv[3] if len(sys.argv)>3 else ""\nif extra: z.writestr(extra,"x")\nz.close()';
  execFileSync('python3', ['-I', '-c', py, src, zip, ...(extra ? [extra] : [])]);
  return fs.readFileSync(zip);
}

/** fetch for a release list at MANIFEST and one zip; records the URLs asked for. */
function mockFetch(zip, { sha256 = sha(zip), version = '9.1.0', fail } = {}) {
  const asked = [];
  const f = async (url) => {
    asked.push(url);
    if (fail) throw Object.assign(new TypeError('fetch failed'), { cause: { code: fail } });
    if (url === 'https://example.test/releases/engine.json') {
      return new Response(JSON.stringify({ version, assets: { 'linux-x64': { url: 'https://example.test/e-linux.zip', sha256, size: zip.length }, 'macos-arm64': { url: 'https://example.test/e-mac.zip', sha256, size: zip.length }, 'macos-x64': { url: 'https://example.test/e-mac.zip', sha256, size: zip.length }, 'windows-x64': { url: 'https://example.test/e-win.zip', sha256, size: zip.length } } }));
    }
    return new Response(zip, { headers: { 'content-length': String(zip.length) } });
  };
  f.asked = asked;
  return f;
}
const MANIFEST = 'https://example.test/releases/engine.json';

// ---------------------------------------------------------------- finding an engine

test('finds an engine in the documented order', { skip: !posix && 'POSIX paths' }, () => {
  const home = tmp();
  const data = path.join(home, 'data');
  const env = { DEVVY_DATA_DIR: data, XDG_CONFIG_HOME: path.join(home, 'cfg') };
  const opts = { env, platform: 'linux', home };
  assert.equal(findEngine(opts), undefined);

  // 5. The desktop app's copy in the data folder.
  const desk = touch(path.join(data, 'engine', 'devvy-engine', 'devvy-engine'));
  assert.deepEqual(findEngine(opts), { bin: desk, source: 'desktop app' });
  assert.ok(desktopCandidates(data, {}, 'darwin', home).includes('/Applications/Devvy Studio.app/Contents/Resources/engine/devvy-engine/devvy-engine'));

  // 4. The VS Code extension's storage (Cursor here), current.json naming the build in use.
  const [code, , , cursor] = editorStorageDirs(env, 'linux', home);
  assert.equal(code, path.join(home, 'cfg', 'Code', 'User', 'globalStorage', 'devvy.devvy'));
  const sha1 = 'a'.repeat(64);
  const vsBin = touch(path.join(cursor, 'engine', '2.0.0+aaaaaaaaaaaa', 'devvy-engine', 'devvy-engine'));
  touch(path.join(cursor, 'engine', 'current.json'), JSON.stringify({ dir: '2.0.0+aaaaaaaaaaaa', version: '2.0.0', sha256: sha1 }));
  assert.equal(findEngine(opts).bin, vsBin);
  assert.equal(findEngine(opts).source, 'VS Code extension');

  // 3. The launcher "Connect AI Assistants" wrote (a quote in the path survives).
  const named = touch(path.join(home, "it's", 'devvy-engine'));
  touch(path.join(data, 'mcp', 'devvy-mcp'), `#!/bin/sh\n# Devvy\nexec '${named.replace(/'/g, `'\\''`)}' --mcp-stdio "$@"\n`);
  assert.equal(launcherTarget(data, 'linux'), named);
  assert.deepEqual(findEngine(opts), { bin: named, source: 'VS Code launcher' });

  // 2. One this launcher installed: the newest folder, or the one current.json names.
  const old = touch(path.join(data, 'engine', '2.0.0+bbbbbbbbbbbb', 'devvy-engine', 'devvy-engine'));
  const newer = touch(path.join(data, 'engine', '2.1.0+cccccccccccc', 'devvy-engine', 'devvy-engine'));
  assert.equal(findEngine(opts).bin, newer);
  touch(path.join(data, 'engine', 'current.json'), JSON.stringify({ dir: '2.0.0+bbbbbbbbbbbb', version: '2.0.0', sha256: 'b'.repeat(64) }));
  assert.equal(findEngine(opts).bin, old);
  assert.equal(findEngine(opts).source, 'data folder');

  // 1. DEVVY_ENGINE_BIN wins; a missing one is skipped.
  assert.equal(findEngine({ ...opts, env: { ...env, DEVVY_ENGINE_BIN: path.join(home, 'nope') } }).bin, old);
  assert.equal(findEngine({ ...opts, env: { ...env, DEVVY_ENGINE_BIN: desk } }).bin, desk);
});

test('reads the Windows launcher', () => {
  const data = tmp();
  touch(path.join(data, 'mcp', 'devvy-mcp.cmd'), '@echo off\r\nrem Devvy\r\n"C:\\Users\\a b\\x\\devvy-engine.exe" --mcp-stdio %*\r\n');
  assert.equal(launcherTarget(data, 'win32'), 'C:\\Users\\a b\\x\\devvy-engine.exe');
});

// ---------------------------------------------------------------- settings

test('maps the settings to DEVVY_AI_ALLOW and DEVVY_AI_WRITE', () => {
  assert.equal(parseBool('true'), true);
  assert.equal(parseBool('false'), false);
  assert.equal(parseBool('${user_config.allow_workflows}'), undefined);
  assert.equal(parseBool(undefined), undefined);
  assert.equal(allowList({}), undefined); // not set: Devvy's own settings decide
  assert.equal(allowList({ DEVVY_ALLOW_WEB_REQUESTS: 'false', DEVVY_ALLOW_WORKFLOWS: 'false' }), '');
  assert.equal(allowList({ DEVVY_ALLOW_WEB_REQUESTS: 'true', DEVVY_ALLOW_WORKFLOWS: 'false' }), 'devvy_http_request,devvy_run_request');
  assert.equal(allowList({ DEVVY_ALLOW_WEB_REQUESTS: 'true', DEVVY_ALLOW_WORKFLOWS: 'true' }), 'devvy_http_request,devvy_run_request,devvy_run_workflow,devvy_run_my_tool');
  assert.equal(writeList({}), undefined);
  assert.equal(writeList({ DEVVY_ALLOW_MOCK_CHANGES: 'true', DEVVY_ALLOW_DATA_CHANGES: 'false' }), 'mocks');
  assert.equal(writeList({ DEVVY_ALLOW_MOCK_CHANGES: 'false', DEVVY_ALLOW_DATA_CHANGES: 'true' }), 'collections,requests,variables,workflows,my_tools');
  assert.equal(childEnv({ X: '1' }).DEVVY_AI_ALLOW, undefined);
  assert.equal(childEnv({ X: '1' }).DEVVY_AI_WRITE, undefined);
  assert.equal(childEnv({ DEVVY_ALLOW_WORKFLOWS: 'true' }).DEVVY_AI_ALLOW, 'devvy_run_workflow,devvy_run_my_tool');
});

// ---------------------------------------------------------------- the release

test('picks the asset for this computer and refuses bad lists', () => {
  const m = { version: '2.0.0', assets: { 'linux-x64': { url: 'https://x/e.zip', sha256: 'A'.repeat(64), size: 5 } } };
  assert.deepEqual(pickAsset(m, 'linux', 'x64'), { version: '2.0.0', platform: 'linux-x64', asset: { url: 'https://x/e.zip', sha256: 'a'.repeat(64), size: 5 } });
  assert.throws(() => pickAsset(m, 'linux', 'arm64'), /not available for linux on arm64/);
  assert.throws(() => pickAsset(m, 'darwin', 'arm64'), /not available for macos-arm64/);
  assert.throws(() => pickAsset({ ...m, assets: { 'linux-x64': { url: 'http://x/e.zip', sha256: 'a'.repeat(64) } } }, 'linux', 'x64'), /not https/);
  assert.throws(() => pickAsset({ ...m, assets: { 'linux-x64': { url: 'https://x/e.zip', sha256: 'nope' } } }, 'linux', 'x64'), /checksum/);
  assert.throws(() => pickAsset({ nope: 1 }, 'linux', 'x64'), /could not be read/);
  assert.ok(sha256Matches('a'.repeat(64), 'A'.repeat(64)));
  assert.ok(!sha256Matches('a'.repeat(64), 'b'.repeat(64)));
  assert.equal(unsafeEntry('../evil'), 'leaves the folder (..)');
  assert.equal(unsafeEntry('/etc/x'), 'is an absolute path');
  assert.equal(unsafeEntry('devvy-engine/devvy-engine'), undefined);
});

test('downloads, checks and installs the engine in the shared layout', { skip: !posix && 'POSIX zip tools' }, async () => {
  const dir = tmp();
  const zip = engineZip(dir);
  const data = path.join(dir, 'data');
  const f = mockFetch(zip);
  const progress = [];
  const eng = await installEngine({ data, manifestUrl: MANIFEST, f, onProgress: (...a) => progress.push(a), platform: 'linux', arch: 'x64' });
  const dirName = `9.1.0+${sha(zip).slice(0, 12)}`;
  assert.equal(eng.bin, path.join(data, 'engine', dirName, 'devvy-engine', 'devvy-engine'));
  assert.ok(fs.statSync(eng.bin).mode & 0o100, 'executable');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'engine', 'current.json'), 'utf8')), { dir: dirName, version: '9.1.0', sha256: sha(zip) });
  assert.deepEqual(f.asked, [MANIFEST, 'https://example.test/e-linux.zip']);
  assert.deepEqual(progress.at(-1), ['unpack']);
  assert.ok(progress.some(([p, done, total]) => p === 'download' && done === zip.length && total === zip.length));
  // Only the install is left in engine/: no temporary folders.
  assert.deepEqual(fs.readdirSync(path.join(data, 'engine')).sort(), [dirName, 'current.json'].sort());
  // The same copy is found next time, and used by the VS Code extension's lookup too (same layout).
  assert.equal(installedIn(data, 'linux').bin, eng.bin);
  assert.equal(findEngine({ env: { DEVVY_DATA_DIR: data }, platform: 'linux', home: dir }).bin, eng.bin);
});

test('refuses a download whose checksum does not match', { skip: !posix && 'POSIX zip tools' }, async () => {
  const dir = tmp();
  const zip = engineZip(dir);
  const data = path.join(dir, 'data');
  await assert.rejects(installEngine({ data, manifestUrl: MANIFEST, f: mockFetch(zip, { sha256: sha(Buffer.from('other')) }), platform: 'linux', arch: 'x64' }),
    /damaged or was changed .* Nothing was installed/);
  assert.deepEqual(fs.readdirSync(path.join(data, 'engine')), []);
  assert.equal(findEngine({ env: { DEVVY_DATA_DIR: data }, platform: 'linux', home: dir }), undefined);
});

test('refuses a package with a path that leaves its folder', { skip: !posix && 'POSIX zip tools' }, async () => {
  const dir = tmp();
  const zip = engineZip(dir, { extra: '../escape.txt' });
  const data = path.join(dir, 'data');
  await assert.rejects(installEngine({ data, manifestUrl: MANIFEST, f: mockFetch(zip), platform: 'linux', arch: 'x64' }), /unsafe/);
  assert.ok(!fs.existsSync(path.join(data, 'escape.txt')) && !fs.existsSync(path.join(dir, 'escape.txt')));
  assert.deepEqual(fs.readdirSync(path.join(data, 'engine')), []);
});

test('says plainly when the network fails', async () => {
  const dir = tmp();
  await assert.rejects(installEngine({ data: dir, manifestUrl: MANIFEST, f: mockFetch(Buffer.from('x'), { fail: 'ENOTFOUND' }), platform: 'linux', arch: 'x64' }),
    /release list \(example.test\) could not be read: the name could not be looked up/);
});

test('updates its own engine once a day', { skip: !posix && 'POSIX zip tools' }, async () => {
  const dir = tmp();
  const zip = engineZip(dir);
  const data = path.join(dir, 'data');
  const first = await installEngine({ data, manifestUrl: MANIFEST, f: mockFetch(zip, { version: '9.1.0' }), platform: 'linux', arch: 'x64' });
  const now = Date.now();
  // Same build: nothing to do. Checked again only after a day.
  assert.equal(await updateIfDue({ data, installed: first, manifestUrl: MANIFEST, f: mockFetch(zip), now }), 'up to date');
  assert.equal(await updateIfDue({ data, installed: first, manifestUrl: MANIFEST, f: mockFetch(zip, { version: '9.2.0' }), now: now + 1000 }), 'not due');
  if (process.platform === 'linux' && process.arch === 'x64') {
    assert.equal(await updateIfDue({ data, installed: first, manifestUrl: MANIFEST, f: mockFetch(zip, { version: '9.2.0' }), now: now + 25 * 3600e3 }), 'updated');
    assert.equal(installedIn(data, 'linux').version, '9.2.0');
    assert.ok(fs.existsSync(first.bin), 'the copy before is kept: a running assistant may still use it');
  }
});

// ---------------------------------------------------------------- MCP while setting up

function collector() {
  const lines = [];
  let wake;
  return {
    lines,
    write(s) { for (const l of s.split('\n').filter(Boolean)) lines.push(JSON.parse(l)); wake?.(); },
    async until(pred, ms = 20000) {
      const end = Date.now() + ms;
      while (!lines.some(pred)) {
        if (Date.now() > end) throw new Error(`timed out; got ${JSON.stringify(lines)}`);
        await new Promise((r) => { wake = r; setTimeout(r, 50); });
      }
      return lines.find(pred);
    },
  };
}

test('answers MCP while it downloads, then hands over to the engine', { skip: !(posix && process.platform === 'linux' && process.arch === 'x64') && 'needs the linux-x64 asset' }, async () => {
  const dir = tmp();
  const zip = engineZip(dir);
  const out = collector();
  const env = { DEVVY_ALLOW_WEB_REQUESTS: 'true', DEVVY_ALLOW_WORKFLOWS: 'false', DEVVY_ALLOW_MOCK_CHANGES: 'true', DEVVY_ALLOW_DATA_CHANGES: 'false', PATH: process.env.PATH };
  const s = new Setup({ env, data: path.join(dir, 'data'), manifestUrl: MANIFEST, out, f: mockFetch(zip) });
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }));
  const init = await out.until((m) => m.id === 1);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: true }, logging: {} });
  s.handle(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  // Progress is reported as MCP log messages, never silently.
  await out.until((m) => m.method === 'notifications/message' && /Downloading the Devvy engine/.test(m.params.data));
  // Then the client is told the tool list changed, and requests go to the engine.
  await out.until((m) => m.method === 'notifications/tools/list_changed');
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
  const list = await out.until((m) => m.id === 2);
  assert.deepEqual(list.result.tools.map((t) => t.name), ['devvy_list_tools']);
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'devvy_list_tools', arguments: {} } }));
  const call = await out.until((m) => m.id === 3);
  assert.equal(call.result.content[0].text, 'allow=devvy_http_request,devvy_run_request write=mocks'); // the settings reached the engine
  assert.ok(!out.lines.some((m) => m.id === 'devvy-launcher-init'), 'the replayed initialize stays inside');
  s.child.removeAllListeners('exit'); // once ready, the launcher exits with its engine: not this test process
  s.child.kill();
});

test('reports a failed setup as a tool error and tries again on request', async () => {
  const dir = tmp();
  const out = collector();
  const s = new Setup({ env: {}, data: path.join(dir, 'data'), manifestUrl: MANIFEST, out, f: mockFetch(Buffer.from('x'), { fail: 'ECONNREFUSED' }) });
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }));
  const err = await out.until((m) => m.method === 'notifications/message' && m.params.level === 'error');
  assert.match(err.params.data, /could not set up its engine: .*connection was refused/);
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
  assert.deepEqual((await out.until((m) => m.id === 2)).result.tools.map((t) => t.name), ['devvy_setup_status']);
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'devvy_list_tools', arguments: {} } }));
  const r3 = await out.until((m) => m.id === 3);
  assert.equal(r3.result.isError, true);
  assert.match(r3.result.content[0].text, /connection was refused/);
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'devvy_setup_status', arguments: {} } }));
  const r4 = await out.until((m) => m.id === 4);
  assert.match(r4.result.content[0].text, /Trying again now/);
  await out.until((m) => m.method === 'notifications/message' && m.params.level === 'error' && m !== err);
});

test('never downloads when that is turned off', async () => {
  const out = collector();
  const f = mockFetch(Buffer.from('x'));
  const s = new Setup({ env: { DEVVY_AUTO_INSTALL: 'false' }, data: tmp(), manifestUrl: MANIFEST, out, f });
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }));
  const err = await out.until((m) => m.params?.level === 'error');
  assert.match(err.params.data, /downloading it is turned off/);
  assert.deepEqual(f.asked, []);
});

// An engine from before AI-assistant support: argparse refuses --mcp-stdio before reading stdin.
const OLD_ENGINE = `#!/bin/sh
echo "usage: devvy-engine [-h] [--port PORT]" >&2
echo "devvy-engine: error: unrecognized arguments: --mcp-stdio" >&2
exit 2
`;

test('says an engine is too old instead of retrying it blindly', { skip: !(posix && process.platform === 'linux' && process.arch === 'x64') && 'needs the linux-x64 asset' }, async () => {
  const dir = tmp();
  const src = path.join(dir, 'zipsrc');
  touch(path.join(src, 'devvy-engine', binaryName()), OLD_ENGINE);
  const zip = path.join(dir, 'old.zip');
  execFileSync('python3', ['-I', '-c', 'import sys,zipfile\nz=zipfile.ZipFile(sys.argv[2],"w")\ni=zipfile.ZipInfo("devvy-engine/devvy-engine");i.external_attr=0o755<<16\nz.writestr(i,open(sys.argv[1],"rb").read());z.close()',
    path.join(src, 'devvy-engine', binaryName()), zip]);
  const out = collector();
  const f = mockFetch(fs.readFileSync(zip), { version: '2.0.0' });
  const s = new Setup({ env: { PATH: process.env.PATH }, data: path.join(dir, 'data'), manifestUrl: MANIFEST, out, f });
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }));
  const err = await out.until((m) => m.params?.level === 'error');
  assert.match(err.params.data, /Devvy engine 2\.0\.0 on this computer is too old for AI assistants/);
  // Trying again does not download it again, and says only what is true.
  const before = f.asked.length;
  s.handle(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'devvy_setup_status', arguments: {} } }));
  await out.until((m) => m.params?.level === 'error' && m !== err);
  assert.deepEqual(f.asked.slice(before), [MANIFEST]);
  assert.equal(out.lines.filter((m) => /Downloading the Devvy engine \(about/.test(m.params?.data ?? '')).length, 1);
});

// ---------------------------------------------------------------- the launcher as a process

test('a too-old installed engine is reported over MCP, not as a crash', { skip: !posix && 'POSIX' }, () => {
  const dir = tmp();
  const bin = touch(path.join(dir, 'devvy-engine'), OLD_ENGINE);
  const launcher = fileURLToPath(new URL('../claude-code/devvy/server/devvy-mcp.mjs', import.meta.url));
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'devvy_list_tools', arguments: {} } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n';
  const stdout = execFileSync(process.execPath, [launcher], { input, stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, DEVVY_ENGINE_BIN: bin, DEVVY_DATA_DIR: dir, DEVVY_AUTO_INSTALL: 'false' } }).toString();
  const replies = stdout.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.id !== undefined);
  assert.equal(replies[0].result.serverInfo.name, 'devvy');
  assert.equal(replies[1].result.isError, true);
  assert.match(replies[1].result.content[0].text, /too old for AI assistants/);
});

test('runs an installed engine with stdin and stdout passed straight through', { skip: !posix && 'POSIX' }, () => {
  const dir = tmp();
  const bin = touch(path.join(dir, 'devvy-engine'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'fake.mjs')}" "$@"\n`);
  touch(path.join(dir, 'fake.mjs'), FAKE_ENGINE);
  const launcher = fileURLToPath(new URL('../claude-code/devvy/server/devvy-mcp.mjs', import.meta.url));
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'x', arguments: {} } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n';
  const stdout = execFileSync(process.execPath, [launcher], { input, env: { PATH: process.env.PATH, DEVVY_ENGINE_BIN: bin, DEVVY_DATA_DIR: dir, DEVVY_ALLOW_WORKFLOWS: 'true' } }).toString();
  const replies = stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(replies[0].result.serverInfo.version, 'fake');
  assert.equal(replies[1].result.content[0].text, 'allow=devvy_run_workflow,devvy_run_my_tool write=unset');
});
