/**
 * The Claude Desktop manifest, the Claude Code plugin and the marketplace stay in step with each other
 * and with the engine's tools. With the official CLIs on hand (they need the network the first time):
 *   MCPB_VALIDATE=1 node --test integrations/test/*.test.mjs    also runs `mcpb validate`
 *   (and `claude plugin validate`, when the claude CLI is installed)
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { MCPB_CLI, stage } from '../claude-desktop/build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const manifest = json('integrations/claude-desktop/manifest.json');
const plugin = json('integrations/claude-code/devvy/.claude-plugin/plugin.json');
const mcp = json('integrations/claude-code/devvy/.mcp.json');
const market = json('.claude-plugin/marketplace.json');

/** Every tool the engine offers (backend/*.py @tool("name", ...)). */
function engineTools() {
  const names = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, 'backend')).filter((f) => f.endsWith('.py'))) {
    for (const m of read(`backend/${f}`).matchAll(/^@tool\("([a-z_]+)"/gm)) names.add(m[1]);
  }
  return names;
}

test('the manifest lists every tool the engine offers, and the setup tool', () => {
  const listed = new Set(manifest.tools.map((t) => t.name));
  const engine = engineTools();
  assert.ok(engine.size >= 11, 'found the engine tools');
  for (const name of engine) assert.ok(listed.has(name), `${name} is missing from manifest.json "tools"`);
  for (const name of listed) assert.ok(engine.has(name) || name === 'devvy_setup_status', `${name} is not an engine tool`);
  assert.ok(read('integrations/claude-code/devvy/server/devvy-mcp.mjs').includes("'devvy_setup_status'"));
});

test('the bundle runs the launcher with the settings it declares, and holds no secrets', () => {
  const env = manifest.server.mcp_config.env;
  assert.equal(manifest.server.type, 'node');
  assert.equal(manifest.server.entry_point, 'server/devvy-mcp.mjs');
  assert.deepEqual(manifest.server.mcp_config.args, ['${__dirname}/server/devvy-mcp.mjs']);
  for (const v of Object.values(env)) {
    const key = v.match(/^\$\{user_config\.([a-z_]+)\}$/)?.[1];
    assert.ok(key && manifest.user_config[key], `${v} names a user_config entry`);
  }
  for (const [k, c] of Object.entries(manifest.user_config)) {
    assert.ok(!c.sensitive, `${k} is not a secret`);
    assert.equal(c.type, 'boolean');
  }
  assert.deepEqual(manifest.compatibility.platforms.sort(), ['darwin', 'linux', 'win32']);
  assert.ok(manifest.privacy_policies[0].startsWith('https://'));
  const text = JSON.stringify(manifest) + read('integrations/claude-code/devvy/server/devvy-mcp.mjs');
  assert.ok(!/(api[_-]?key|token|password)"?\s*[:=]\s*"[A-Za-z0-9]{12,}/i.test(text), 'no credential-looking values');
});

test('the plugin and the bundle offer the same settings to the same launcher', () => {
  const server = mcp.mcpServers.devvy;
  assert.equal(server.command, 'node');
  assert.deepEqual(server.args, ['${CLAUDE_PLUGIN_ROOT}/server/devvy-mcp.mjs']);
  assert.deepEqual(server.env, manifest.server.mcp_config.env);
  assert.deepEqual(Object.keys(plugin.userConfig).sort(), Object.keys(manifest.user_config).sort());
  for (const [k, c] of Object.entries(plugin.userConfig)) {
    assert.equal(c.default, manifest.user_config[k].default, `${k} has the same default`);
    assert.ok('default' in c, `${k} has a default (Cowork skips servers whose options have none)`);
  }
  // Every setting the launcher reads is one the clients set.
  const launcher = read('integrations/claude-code/devvy/server/devvy-mcp.mjs');
  for (const name of Object.keys(server.env)) assert.ok(launcher.includes(name), `the launcher reads ${name}`);
});

test('the marketplace lists the plugin under one name, inside the repository', () => {
  assert.equal(market.name, 'devvy');
  const [entry] = market.plugins;
  assert.equal(entry.name, plugin.name);
  assert.ok(!entry.source.includes('..'));
  assert.ok(fs.existsSync(path.join(ROOT, entry.source, '.claude-plugin', 'plugin.json')));
});

test('each skill is named after its folder, and commands have descriptions', () => {
  const skills = path.join(ROOT, 'integrations/claude-code/devvy/skills');
  const names = fs.readdirSync(skills);
  assert.ok(names.length >= 2 && names.length <= 6);
  for (const name of names) {
    const text = fs.readFileSync(path.join(skills, name, 'SKILL.md'), 'utf8');
    const front = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    assert.ok(front, `${name}: frontmatter`);
    assert.equal(front.match(/^name: (.+)$/m)?.[1], name);
    const desc = front.match(/^description: (.+)$/m)?.[1] ?? '';
    assert.ok(desc.length > 40 && desc.length <= 1024, `${name}: description of 40-1024 characters`);
    assert.match(name, /^[a-z0-9-]{1,64}$/);
  }
  const commands = path.join(ROOT, 'integrations/claude-code/devvy/commands');
  for (const f of fs.readdirSync(commands)) assert.match(fs.readFileSync(path.join(commands, f), 'utf8'), /^---\ndescription: .+/);
  // The plugin folder is self-contained: no links (the directory refuses them).
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    assert.ok(!e.isSymbolicLink(), `${p} is a link`);
    if (e.isDirectory()) walk(p);
  });
  walk(path.join(ROOT, 'integrations/claude-code/devvy'));
});

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
test('the official CLIs accept the manifest, plugin and marketplace', { skip: process.env.MCPB_VALIDATE !== '1' && 'set MCPB_VALIDATE=1' }, () => {
  // The bundle as built (the icon is copied in at build time).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-mcpb-test-'));
  try {
    stage(dir, '9.9.9');
    execFileSync(npx, ['-y', `@anthropic-ai/mcpb@${MCPB_CLI}`, 'validate', path.join(dir, 'manifest.json')], { stdio: 'pipe', shell: process.platform === 'win32' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  let claude = true;
  try { execFileSync('claude', ['--version'], { stdio: 'pipe' }); } catch { claude = false; }
  if (claude) {
    execFileSync('claude', ['plugin', 'validate', '--strict', '--profile', 'directory', path.join(ROOT, 'integrations/claude-code/devvy')], { stdio: 'pipe' });
    execFileSync('claude', ['plugin', 'validate', '--strict', ROOT], { stdio: 'pipe' });
  }
});
