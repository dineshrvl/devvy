import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ENTRY, NotPlainJson, aiUsageLine, apply, clampInlineKB, entryFor, launcherPath, launcherScript, localDay, plan, preview, readAiUsage, settingsFile,
  targets, undo, usageFile, writeAiSettings, writeLauncher,
} from '../../src/aiConfig';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devvy-ai-'));
const LAUNCHER = '/home/me/.local/share/devvy-studio/mcp/devvy-mcp';
const entry = entryFor({}, LAUNCHER, 'linux');

function write(file: string, value: unknown | string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 4));
}
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));

describe('targets', () => {
  it('knows where each editor keeps its MCP servers', () => {
    const home = '/h';
    const t = Object.fromEntries(targets({ home, platform: 'linux', exists: (p) => p === '/h/.cursor' }).map((x) => [x.id, x]));
    expect(t.cursor).toMatchObject({ file: '/h/.cursor/mcp.json', found: true, key: 'mcpServers' });
    expect(t.windsurf).toMatchObject({ file: '/h/.codeium/windsurf/mcp_config.json', found: false });
    expect(t.antigravity.file).toBe('/h/.gemini/config/mcp_config.json');
    expect(t['claude-desktop'].file).toBe('/h/.config/Claude/claude_desktop_config.json');
    expect(t['claude-code']).toMatchObject({ file: '/h/.claude.json', typed: true });
    const mac = Object.fromEntries(targets({ home, platform: 'darwin', exists: () => false }).map((x) => [x.id, x]));
    expect(mac['claude-desktop'].file).toBe('/h/Library/Application Support/Claude/claude_desktop_config.json');
    const win = Object.fromEntries(targets({ home, platform: 'win32', appData: 'C:\\AD', exists: () => false }).map((x) => [x.id, x]));
    expect(win['claude-desktop'].file).toContain('Claude');
  });
  it('uses the older Antigravity file when only it exists', () => {
    const t = targets({ home: '/h', platform: 'linux', exists: (p) => p === '/h/.gemini/antigravity/mcp_config.json' || p === '/h/.gemini/antigravity' });
    expect(t.find((x) => x.id === 'antigravity')).toMatchObject({ file: '/h/.gemini/antigravity/mcp_config.json', found: true });
  });
});

describe('the entry and the launcher', () => {
  it('starts the launcher, with no key in it', () => {
    expect(entry).toEqual({ command: LAUNCHER, args: [] });
    expect(entryFor({ typed: true }, LAUNCHER, 'linux')).toEqual({ type: 'stdio', command: LAUNCHER, args: [] });
    expect(entryFor({}, 'C:\\D\\devvy-mcp.cmd', 'win32')).toEqual({ command: 'cmd', args: ['/c', 'C:\\D\\devvy-mcp.cmd'] });
    expect(JSON.stringify(entry)).not.toMatch(/key/i);
    expect(preview('mcpServers', entry)).toBe(JSON.stringify({ mcpServers: { devvy: entry } }, null, 2));
  });
  it('writes the launcher only when it changes, and runs the engine with --mcp-stdio', () => {
    const d = tmp();
    expect(writeLauncher(d, "/opt/it's here/devvy-engine", 'linux')).toBe(true);
    const p = launcherPath(d, 'linux');
    expect(fs.readFileSync(p, 'utf8')).toBe(launcherScript("/opt/it's here/devvy-engine", 'linux'));
    expect(fs.readFileSync(p, 'utf8')).toContain(`exec '/opt/it'\\''s here/devvy-engine' --mcp-stdio "$@"`);
    if (process.platform !== 'win32') expect(fs.statSync(p).mode & 0o111).toBeTruthy();
    expect(writeLauncher(d, "/opt/it's here/devvy-engine", 'linux')).toBe(false);
    expect(writeLauncher(d, '/opt/new/devvy-engine', 'linux')).toBe(true);
    expect(launcherScript('C:\\E\\devvy-engine.exe', 'win32')).toContain('"C:\\E\\devvy-engine.exe" --mcp-stdio %*');
  });
  it('runs the real launcher script', () => {
    if (process.platform === 'win32') return;
    const d = tmp();
    const fake = path.join(d, 'fake-engine');
    fs.writeFileSync(fake, '#!/bin/sh\necho "args: $*"\n', { mode: 0o755 });
    writeLauncher(d, fake);
    const out = execFileSync(launcherPath(d), ['x']).toString();
    expect(out.trim()).toBe('args: --mcp-stdio x');
  });
});

describe('merging into an editor settings file', () => {
  it('adds the entry and keeps everything else', () => {
    const d = tmp();
    const f = path.join(d, 'mcp.json');
    write(f, { mcpServers: { other: { command: 'x' } }, theme: 'dark' });
    const p = plan(f, fs.readFileSync(f, 'utf8'), 'mcpServers', entry);
    expect(p.action).toBe('add');
    const r = apply(p, 'mcpServers', entry)!;
    expect(read(f)).toEqual({ mcpServers: { other: { command: 'x' }, devvy: entry }, theme: 'dark' });
    expect(fs.readFileSync(f, 'utf8')).toContain('\n    "mcpServers"'); // the file's own indentation
    expect(r).toMatchObject({ file: f, existed: true, previous: undefined });
  });
  it('is idempotent', () => {
    const d = tmp();
    const f = path.join(d, 'mcp.json');
    apply(plan(f, undefined, 'mcpServers', entry), 'mcpServers', entry);
    const before = fs.readFileSync(f, 'utf8');
    const again = plan(f, before, 'mcpServers', entry);
    expect(again.action).toBe('none');
    expect(apply(again, 'mcpServers', entry)).toBeUndefined();
    expect(fs.readFileSync(f, 'utf8')).toBe(before);
  });
  it('never touches a file that is not plain JSON', () => {
    const d = tmp();
    const f = path.join(d, 'mcp.json');
    const jsonc = '{\n  // my servers\n  "mcpServers": {},\n}\n';
    write(f, jsonc);
    expect(() => plan(f, jsonc, 'mcpServers', entry)).toThrow(NotPlainJson);
    expect(() => plan(f, '[1,2]', 'mcpServers', entry)).toThrow(NotPlainJson);
    expect(() => plan(f, '{"mcpServers": [1]}', 'mcpServers', entry)).toThrow(/not an object/);
    expect(fs.readFileSync(f, 'utf8')).toBe(jsonc);
  });
  it('replaces only a different devvy entry, and undo puts it back', () => {
    const d = tmp();
    const f = path.join(d, 'mcp.json');
    const mine = { command: '/old/devvy-engine', args: ['--mcp-stdio'] };
    write(f, { mcpServers: { devvy: mine, keep: { url: 'http://x' } } });
    const p = plan(f, fs.readFileSync(f, 'utf8'), 'mcpServers', entry);
    expect(p.action).toBe('replace');
    const r = apply(p, 'mcpServers', entry)!;
    // The user changes something else in the file afterwards: undo keeps that.
    const now = read(f);
    now.mcpServers.added = { command: 'y' };
    write(f, now);
    expect(undo(r)).toMatch(/put back/);
    expect(read(f)).toEqual({ mcpServers: { devvy: mine, keep: { url: 'http://x' }, added: { command: 'y' } } });
  });
  it('undo removes what it added, and a file it created', () => {
    const d = tmp();
    const f = path.join(d, 'nested', 'mcp.json');
    const r = apply(plan(f, undefined, 'mcpServers', entry), 'mcpServers', entry)!;
    expect(r.existed).toBe(false);
    if (process.platform !== 'win32') expect(fs.statSync(f).mode & 0o077).toBe(0);
    expect(undo(r)).toMatch(/removed/);
    expect(fs.existsSync(f)).toBe(false);

    const g = path.join(d, 'claude.json');
    write(g, { numStartups: 3 });
    const r2 = apply(plan(g, fs.readFileSync(g, 'utf8'), 'mcpServers', entry), 'mcpServers', entry)!;
    expect(undo(r2)).toMatch(/removed/);
    expect(read(g)).toEqual({ numStartups: 3 });
  });
  it('undo leaves an entry the user changed since', () => {
    const d = tmp();
    const f = path.join(d, 'mcp.json');
    const r = apply(plan(f, undefined, 'mcpServers', entry), 'mcpServers', entry)!;
    write(f, { mcpServers: { [ENTRY]: { command: 'mine' } } });
    expect(undo(r)).toMatch(/changed since/);
    expect(read(f).mcpServers.devvy).toEqual({ command: 'mine' });
    fs.rmSync(f);
    expect(undo(r)).toMatch(/gone/);
  });
});

describe('the settings the engine reads', () => {
  it('writes only known opt-in tools, readable only by the user', () => {
    const d = tmp();
    expect(writeAiSettings(d, { enabled: true, allow: ['devvy_run_workflow', 'rm_rf', 'devvy_http_request', 'devvy_http_request'] })).toBe(true);
    expect(read(settingsFile(d))).toEqual({ enabled: true, allow: ['devvy_http_request', 'devvy_run_workflow'], write: [] });
    if (process.platform !== 'win32') expect(fs.statSync(settingsFile(d)).mode & 0o077).toBe(0);
    expect(writeAiSettings(d, { enabled: true, allow: ['devvy_http_request', 'devvy_run_workflow'] })).toBe(false);
    writeAiSettings(d, { enabled: false, allow: [] });
    expect(read(settingsFile(d))).toEqual({ enabled: false, allow: [], write: [] });
  });
  it('writes only known areas the AI may change', () => {
    const d = tmp();
    writeAiSettings(d, { enabled: true, allow: ['devvy_run_request'], write: ['requests', 'everything', 'mocks', 'requests'] });
    expect(read(settingsFile(d))).toEqual({ enabled: true, allow: ['devvy_run_request'], write: ['mocks', 'requests'] });
  });
  it('writes the inline limit, kept within its bounds', () => {
    const d = tmp();
    writeAiSettings(d, { enabled: true, allow: [], inlineLimitKB: 16 });
    expect(read(settingsFile(d))).toEqual({ enabled: true, allow: [], write: [], inlineLimitKB: 16 });
    writeAiSettings(d, { enabled: true, allow: [], inlineLimitKB: 5000 });
    expect(read(settingsFile(d)).inlineLimitKB).toBe(200);
    expect(clampInlineKB(0)).toBe(1);
    expect(clampInlineKB('big')).toBe(8);
    expect(clampInlineKB(undefined)).toBe(8);
    expect(clampInlineKB(12.4)).toBe(12);
  });
});

describe('tokens kept out of the context', () => {
  it("reads today's total from ai-usage.json", () => {
    const d = tmp();
    expect(readAiUsage(d)).toBeUndefined();
    expect(aiUsageLine(undefined)).toBe("Devvy kept ~0 tokens out of your AI's context today");
    const day = localDay(new Date(2026, 11, 9));
    expect(day).toBe('2026-12-09');
    write(usageFile(d), { version: 1, days: { [day]: { tokens_saved: 12400, calls: 3, files: 2 }, '2026-12-08': { tokens_saved: 1 } } });
    const u = readAiUsage(d, day);
    expect(u).toEqual({ tokens_saved: 12400, calls: 3, files: 2 });
    expect(aiUsageLine(u)).toBe("Devvy kept ~12,400 tokens out of your AI's context today (3 tool calls, 2 results saved to files)");
    expect(aiUsageLine({ tokens_saved: 0, calls: 1, files: 0 })).toBe("Devvy kept ~0 tokens out of your AI's context today (1 tool call)");
    write(usageFile(d), { days: { [day]: { tokens_saved: -5, calls: 'x' } } });
    expect(readAiUsage(d, day)).toEqual({ tokens_saved: 0, calls: 0, files: 0 });
    write(usageFile(d), '{broken');
    expect(readAiUsage(d, day)).toBeUndefined();
  });
});
