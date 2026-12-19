// The open-source line in the extension's own code (src/publicServers.ts): the published extension
// is built with __DEVVY_LINE__ = "oss" (scripts/build.mjs). Each module is loaded with the line set.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { engineEnv } from '../../src/engineUtil';
import { scan } from '../../scripts/oss-check.mjs';

const COMMERCIAL_HOST = /thedevvy\.com/i;
const h = vi.hoisted(() => ({ messages: [] as string[], opened: [] as string[] }));
vi.mock('vscode', () => ({
  env: { openExternal: async (u: unknown) => { h.opened.push(String(u)); return true; }, isTelemetryEnabled: true, onDidChangeTelemetryEnabled: () => ({ dispose() {} }), appName: 'Visual Studio Code' },
  Uri: { parse: (s: string) => s },
  version: '1.99.0',
  workspace: { getConfiguration: () => ({ get: (_k: string, d?: unknown) => d, update: async () => undefined }), onDidChangeConfiguration: () => ({ dispose() {} }) },
  window: { showInformationMessage: async (m: string) => { h.messages.push(m); return undefined; }, showInputBox: async () => 'a@b.co' },
  commands: { registerCommand: () => ({ dispose() {} }), executeCommand: async () => undefined },
  ConfigurationTarget: { Global: 1 },
}));

beforeEach(() => { vi.resetModules(); vi.stubGlobal('__DEVVY_LINE__', 'oss'); h.messages.length = 0; h.opened.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the open-source line in the extension', () => {
  it('names GitHub and nothing else', async () => {
    const { SERVERS, OSS } = await import('../../src/publicServers');
    expect(OSS).toBe(true);
    expect(JSON.stringify(SERVERS)).not.toMatch(COMMERCIAL_HOST);
  });

  it('the webview may call GitHub Pages for tool packs, and no Devvy server', async () => {
    const { DIRECT_HOSTS, contentSecurityPolicy } = await import('../../src/html');
    expect(DIRECT_HOSTS).toContain('https://dineshrvl.github.io');
    const csp = contentSecurityPolicy('vscode-resource:', 'n', 'http://127.0.0.1:8001');
    expect(csp).not.toMatch(COMMERCIAL_HOST);
    expect(csp).toContain('https://dineshrvl.github.io');
  });

  it('sends no form and never calls fetch for one', async () => {
    const { FORMS_HERE, postForm, SUPPORT_EMAIL } = await import('../../src/forms');
    expect(FORMS_HERE).toBe(false);
    expect(SUPPORT_EMAIL).toBe('');
    const fetchImpl = vi.fn();
    await expect(postForm('requests', { tool: 'x' }, fetchImpl as never)).rejects.toThrow();
    await expect(postForm('updates/subscribe', { email: 'a@b.co' }, fetchImpl as never)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('the mailing-list command subscribes nobody', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { subscribeToUpdates } = await import('../../src/updatesBox');
    expect(await subscribeToUpdates()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(h.messages.join(' ')).toMatch(/no mailing list/);
  });

  it('counts, asks and sends nothing, even with the old setting on', async () => {
    const post = vi.fn(async () => ({ ok: true }));
    const { UsageCounts, USAGE_HERE } = await import('../../src/usage');
    expect(USAGE_HERE).toBe(false);
    const store = new Map<string, unknown>([['devvy.usageCounts.state', { days: { '2026-01-01': { 'json-formatter': 2 } } }]]);
    const u = new UsageCounts({ globalState: { get: (k: string) => store.get(k), update: async (k: string, v: unknown) => { store.set(k, v); } }, extension: { packageJSON: { version: '1.0.0' } } } as never, post as never);
    expect(u.enabled()).toBe(false);
    u.noteUse('json-formatter');
    expect(await u.maybeSend(new Date('2026-06-01T00:00:00Z'))).toBe('skipped');
    expect(post).not.toHaveBeenCalled();
    expect(u.preview().pending).toBeNull();
    expect(JSON.stringify(u.preview())).not.toMatch(COMMERCIAL_HOST);
  });

  it('an Enterprise feature gets a plain note: no link, nothing to open', async () => {
    const { offerEnterprise, ENTERPRISE_URL, SITE_URL } = await import('../../src/backend');
    expect([ENTERPRISE_URL, SITE_URL]).toEqual(['', '']);
    await offerEnterprise('AI tool authoring');
    expect(h.messages).toEqual(['AI tool authoring is part of the commercial desktop edition. Everything else in this extension is free and open source.']);
    expect(h.opened).toEqual([]);
  });

  it('help links to GitHub and the Pages site, with no email', async () => {
    const { LINKS } = await import('../../src/help');
    expect(LINKS.website).toBe('https://dineshrvl.github.io/devvy');
    expect(LINKS.email).toBe('');
    expect(JSON.stringify(LINKS)).not.toMatch(COMMERCIAL_HOST);
  });

  it('shares link to the Pages site only', async () => {
    const { openShareUrl } = await import('../../src/share');
    await expect(openShareUrl('https://thedevvy.com/')).rejects.toThrow();
    await expect(openShareUrl('https://app.thedevvy.com/open#d=x')).rejects.toThrow();
    expect(await openShareUrl('https://dineshrvl.github.io/devvy/')).toBe(true);
  });

  it('the web app cannot be connected, so there is nothing to say about it', async () => {
    const { pairPortProblem } = await import('../../src/pairPrompt');
    expect(pairPortProblem('{"pid":1}')).toBeUndefined();
    expect(pairPortProblem('{"pid":1,"pair_port":null}')).toBeUndefined();
  });
});

describe('the engine the open-source extension starts', () => {
  it('is told its line, and takes no website connections', () => {
    const env = engineEnv({ PATH: '/bin' }, 'k', false, true);
    expect(env).toMatchObject({ DEVVY_ENGINE_KEY: 'k', DEVVY_LINE: 'oss', DEVVY_PAIR: '0' });
  });
  it('a commercial build (a company edition) starts it as before', () => {
    expect(engineEnv({ PATH: '/bin' }, 'k', false, false)).toEqual({ PATH: '/bin', DEVVY_ENGINE_KEY: 'k' });
    // The unit tests run without a line, which is the commercial one.
    expect(engineEnv({ PATH: '/bin' }, 'k')).toEqual({ PATH: '/bin', DEVVY_ENGINE_KEY: 'k' });
  });
});

describe('scripts/oss-check.mjs (the scan of what the extension ships)', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'oss-check-'));
    mkdirSync(join(dir, 'dist')); mkdirSync(join(dir, 'media', 'app', 'assets'), { recursive: true }); mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(dir, '.vscodeignore'), 'src/**\ntest/**\nnode_modules/**\n*.vsix\n**/*.map\ntsconfig.json\n');
    writeFileSync(join(dir, 'dist', 'extension.js'), 'const a = "https://github.com/dineshrvl/devvy";\n');
    writeFileSync(join(dir, 'media', 'app', 'assets', 'index.js'), 'fetch("https://dineshrvl.github.io/devvy/packs/index.json")\n');
    writeFileSync(join(dir, 'README.md'), '# Fine\n');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('passes a clean package', () => {
    expect(scan(dir)).toEqual({ files: 4, hits: [] });
  });
  it('finds a commercial address in the built app, the code or a text file, with its line', () => {
    writeFileSync(join(dir, 'media', 'app', 'assets', 'chunk.js'), 'x\ny\nfetch("https://API.TheDevvy.com/api/licensing")\n');
    writeFileSync(join(dir, 'README.md'), '# Site\nSee thedevvy.com\n');
    const { hits } = scan(dir);
    expect(hits.map((x: { file: string; line: number }) => `${x.file}:${x.line}`).sort()).toEqual(['README.md:2', 'media/app/assets/chunk.js:3']);
  });
  it('does not look at what a package never carries', () => {
    writeFileSync(join(dir, 'src', 'x.ts'), 'thedevvy.com');
    writeFileSync(join(dir, 'node_modules', 'x', 'index.js'), 'thedevvy.com');
    writeFileSync(join(dir, 'dist', 'extension.js.map'), 'thedevvy.com');
    writeFileSync(join(dir, 'old.vsix'), 'thedevvy.com');
    writeFileSync(join(dir, 'tsconfig.json'), '"thedevvy.com"');
    expect(scan(dir).hits).toEqual([]);
  });
  it('the files this extension always ships are clean in the repository itself', () => {
    const ext = resolve(__dirname, '../..');
    for (const f of ['package.json', 'README.md', 'CHANGELOG.md', 'WHATSNEW.md', 'TESTING.md', 'media/walkthrough/engine.md', '../extension-net-perf/package.json', '../extension-net-perf/README.md', '../extension-net-perf/CHANGELOG.md']) {
      expect(readFileSync(resolve(ext, f), 'utf8'), f).not.toMatch(COMMERCIAL_HOST);
    }
  });
});
