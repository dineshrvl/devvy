#!/usr/bin/env node
/**
 * Build devvy.mcpb, the Claude Desktop extension (an MCP Bundle: https://github.com/modelcontextprotocol/mcpb).
 *
 *   node integrations/claude-desktop/build.mjs [output.mcpb] [--version 2.0.0]
 *
 * The bundle holds manifest.json (this folder's, with the version filled in), the launcher shared with
 * the Claude Code plugin (integrations/claude-code/devvy/server/devvy-mcp.mjs) and the app icon. It
 * has no node_modules: the launcher uses only Node's standard library, and Claude Desktop ships Node.
 * Packed and validated with the official CLI, pinned (npx @anthropic-ai/mcpb@MCPB_CLI). The staging
 * folder is temporary and removed afterwards.
 *
 * Version: --version, else MCPB_VERSION, else studio/src-tauri/tauri.conf.json (the release's version).
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MCPB_CLI = '2.1.2';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const LAUNCHER = path.join(ROOT, 'integrations', 'claude-code', 'devvy', 'server', 'devvy-mcp.mjs');
export const ICON = path.join(ROOT, 'studio', 'src-tauri', 'icons', 'icon.png');

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
export const mcpb = (...args) => execFileSync(npx, ['-y', `@anthropic-ai/mcpb@${MCPB_CLI}`, ...args], { stdio: 'inherit', shell: process.platform === 'win32' });

/** Write the bundle's folder: manifest (with `version`), server/devvy-mcp.mjs, icon.png. */
export function stage(dir, version) {
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'manifest.json'), 'utf8'));
  if (version) manifest.version = version;
  fs.mkdirSync(path.join(dir, 'server'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.copyFileSync(LAUNCHER, path.join(dir, 'server', 'devvy-mcp.mjs'));
  fs.copyFileSync(ICON, path.join(dir, 'icon.png'));
  fs.copyFileSync(path.join(HERE, 'README.md'), path.join(dir, 'README.md'));
  return manifest;
}

function main(argv) {
  let out = path.join(ROOT, 'out', 'devvy.mcpb');
  let version = process.env.MCPB_VERSION;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--version') version = argv[++i];
    else out = path.resolve(argv[i]);
  }
  version ||= JSON.parse(fs.readFileSync(path.join(ROOT, 'studio', 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-mcpb-'));
  try {
    stage(dir, version);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.rmSync(out, { force: true });
    mcpb('validate', path.join(dir, 'manifest.json'));
    mcpb('pack', dir, out);
    console.log(`devvy.mcpb ${version}: ${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
