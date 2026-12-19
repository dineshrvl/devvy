import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LINE, OSS, PAGES_URL, REPO_URL, SERVERS, publicServers, toolRequestIssueUrl } from './publicServers';

const COMMERCIAL_HOST = /thedevvy\.com/i;

describe('the commercial line (the default: desktop app, website, web app)', () => {
  it('is what a build without VITE_LINE is', () => {
    expect(LINE).toBe('commercial');
    expect(OSS).toBe(false);
  });

  it('keeps every address the product used before the lines were split', () => {
    expect(SERVERS).toEqual({
      line: 'commercial',
      home: 'https://thedevvy.com', homeName: 'thedevvy.com',
      site: 'https://thedevvy.com',
      webApp: 'https://app.thedevvy.com', webAppName: 'app.thedevvy.com',
      toolPages: 'https://thedevvy.com/tools', teamPages: 'https://thedevvy.com/teams',
      licenceApi: 'https://api.thedevvy.com/api/licensing', formsName: 'thedevvy.com',
      mockApi: 'https://api.thedevvy.com', mockApiName: 'api.thedevvy.com',
      usage: 'https://app.thedevvy.com/api/usage',
      packsIndex: 'https://thedevvy.com/packs/index.json',
      marketplaceIndex: 'https://thedevvy.com/marketplace/index.json',
      releasesFeed: 'https://thedevvy.com/releases/latest.json',
      engineManifest: 'https://thedevvy.com/releases/engine.json',
      download: 'https://thedevvy.com/#download', downloadPage: 'https://thedevvy.com/download/',
      contribute: 'https://thedevvy.com/contribute/',
      enterprise: 'https://thedevvy.com/enterprise/',
      requestPage: 'https://thedevvy.com/',
      supportEmail: 'admin@thedevvy.com',
      schemas: 'https://thedevvy.com/schemas',
      shareHosts: ['thedevvy.com', 'app.thedevvy.com'],
      directHosts: ['https://api.thedevvy.com', 'https://thedevvy.com'],
    });
  });

  it('lets a staging build move the website, the licence server and the mock server, and nothing else', () => {
    const s = publicServers({ site: 'https://staging.example.test/', licenceApi: 'https://lic.example.test/', mockApi: 'https://mock.example.test//' });
    expect(s.site).toBe('https://staging.example.test');
    expect(s.packsIndex).toBe('https://staging.example.test/packs/index.json');
    expect(s.marketplaceIndex).toBe('https://staging.example.test/marketplace/index.json');
    expect(s.releasesFeed).toBe('https://staging.example.test/releases/latest.json');
    expect(s.enterprise).toBe('https://staging.example.test/enterprise/');
    expect(s.licenceApi).toBe('https://lic.example.test/api/licensing');
    expect(s.mockApi).toBe('https://mock.example.test');
    // Share links, the engine list and the schemas' identifiers never move.
    expect(s.home).toBe('https://thedevvy.com');
    expect(s.engineManifest).toBe('https://thedevvy.com/releases/engine.json');
    expect(s.schemas).toBe('https://thedevvy.com/schemas');
  });
});

describe('the open-source line (VITE_LINE=oss: the VS Code extensions)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const load = async () => {
    vi.resetModules();
    vi.stubGlobal('__DEVVY_LINE__', 'oss');
    return import('./publicServers');
  };

  it('names GitHub and nothing else', async () => {
    const m = await load();
    expect(m.LINE).toBe('oss');
    expect(m.OSS).toBe(true);
    expect(JSON.stringify(m.SERVERS)).not.toMatch(COMMERCIAL_HOST);
    expect(m.SERVERS.home).toBe('https://dineshrvl.github.io/devvy');
    expect(m.SERVERS.packsIndex).toBe('https://dineshrvl.github.io/devvy/packs/index.json');
    expect(m.SERVERS.schemas).toBe('https://dineshrvl.github.io/devvy/schemas');
    expect(m.SERVERS.engineManifest).toBe('https://github.com/dineshrvl/devvy/releases/latest/download/engine.json');
    expect(m.SERVERS.contribute).toBe('https://github.com/dineshrvl/devvy/blob/main/CONTRIBUTING.md');
    expect(m.SERVERS.requestPage).toBe('https://github.com/dineshrvl/devvy/issues/new');
    expect(m.SERVERS.shareHosts).toEqual(['dineshrvl.github.io']);
    expect(m.SERVERS.directHosts).toEqual(['https://dineshrvl.github.io']);
  });

  it('has no address for what it does not have: every one is empty, so no link and no request', async () => {
    const { SERVERS: s } = await load();
    for (const k of ['site', 'webApp', 'toolPages', 'teamPages', 'licenceApi', 'mockApi', 'usage', 'marketplaceIndex', 'releasesFeed', 'download', 'downloadPage', 'enterprise', 'supportEmail'] as const) {
      expect(s[k], k).toBe('');
    }
  });

  it('ignores a commercial build\'s overrides', async () => {
    const m = await load();
    expect(m.publicServers({ site: 'https://thedevvy.com', licenceApi: 'https://api.thedevvy.com', mockApi: 'https://api.thedevvy.com' })).toEqual(m.SERVERS);
  });
});

describe('a tool request as a GitHub issue', () => {
  it('is prefilled, on this repository, with what was typed and nothing else', () => {
    const u = new URL(toolRequestIssueUrl('  CSV to Parquet ', 'Keep the column types.', 'Devvy 2.0.0'));
    expect(u.origin + u.pathname).toBe(`${REPO_URL}/issues/new`);
    expect(u.searchParams.get('template')).toBe('tool_request.md');
    expect(u.searchParams.get('labels')).toBe('tool request');
    expect(u.searchParams.get('title')).toBe('Tool request: CSV to Parquet');
    const body = u.searchParams.get('body')!;
    expect(body).toContain('CSV to Parquet');
    expect(body).toContain('Keep the column types.');
    expect(body).toContain('Devvy 2.0.0');
    expect([...u.searchParams.keys()].sort()).toEqual(['body', 'labels', 'template', 'title']);
  });
  it('keeps a long description inside what a link can carry', () => {
    expect(toolRequestIssueUrl('x', 'y'.repeat(9000)).length).toBeLessThan(2500);
  });
  it('the Pages site is this repository\'s', () => {
    expect(PAGES_URL).toBe('https://dineshrvl.github.io/devvy');
  });
});

/**
 * One place for public addresses: no file of the app or the extension's code may name a Devvy
 * server, in code or in a comment, except this module. Allowed, each for a stated reason:
 */
const ALLOWED: { test: (rel: string) => boolean; why: string }[] = [
  { test: (f) => f === 'studio/src/platform/publicServers.ts', why: 'the one module that decides the addresses' },
  { test: (f) => /\.test\.(ts|tsx|mjs|js)$/.test(f), why: 'tests state the commercial line\'s addresses to prove they did not change' },
  { test: (f) => /(^|\/)(fixtures|__fixtures__|testdata)\//.test(f), why: 'recorded sample files' },
  { test: (f) => /\.(md|mdx)$/.test(f), why: 'documentation' },
  // Shared byte for byte with the command-line tools (tools/devvy-tool/lib/manifest.mjs, marketplace/lib/plugin.mjs),
  // which cannot import this module: they carry only the address the JSON Schemas are published at, and
  // an open-source build rewrites it (studio/scripts/line.mjs linePlugin).
  { test: (f) => f === 'studio/src/usertools/pkg/manifest.mjs' || f === 'studio/src/marketplace/plugin.mjs', why: 'file-format modules shared with the CLIs: schema address only, rewritten in an oss build' },
];

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out); else out.push(p);
  }
  return out;
}

describe('one place for public addresses', () => {
  const root = resolve(__dirname, '../../..');
  const scanned = [resolve(root, 'studio/src'), resolve(root, 'extension/src')];

  it('no file in studio/src or extension/src names a Devvy server, except publicServers.ts', () => {
    const found: string[] = [];
    let count = 0;
    for (const dir of scanned) {
      for (const f of files(dir)) {
        const rel = relative(root, f).split('\\').join('/');
        if (ALLOWED.some((a) => a.test(rel)) || !/\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|json|html|css|svg)$/.test(rel)) continue;
        count++;
        const lines = readFileSync(f, 'utf8').split('\n');
        lines.forEach((l, i) => { if (COMMERCIAL_HOST.test(l)) found.push(`${rel}:${i + 1}: ${l.trim().slice(0, 120)}`); });
      }
    }
    expect(count).toBeGreaterThan(1000);
    expect(found, `Use platform/publicServers.ts (SERVERS.<purpose>) instead of naming the server:\n${found.join('\n')}`).toEqual([]);
  });

  it('the shared file-format modules carry the schema address and no other', () => {
    for (const rel of ['studio/src/usertools/pkg/manifest.mjs', 'studio/src/marketplace/plugin.mjs']) {
      const hits = readFileSync(resolve(root, rel), 'utf8').match(/[\w.:/-]*thedevvy\.com[\w./-]*/gi) ?? [];
      expect(hits.length, rel).toBeGreaterThan(0);
      for (const h of hits) expect(h, rel).toMatch(/^https:\/\/thedevvy\.com\/schemas\/devvy-(tool|plugin)-v\d\.json\)?\.?$/);
    }
  });

  it('an open-source build rewrites that schema address to this repository\'s Pages site', async () => {
    const { linePlugin, OSS_SCHEMAS, buildLine, lineDefine } = await import('../../scripts/line.mjs');
    expect(OSS_SCHEMAS).toBe(`${PAGES_URL}/schemas/`);
    const src = readFileSync(resolve(root, 'studio/src/usertools/pkg/manifest.mjs'), 'utf8');
    const oss = linePlugin({ VITE_LINE: 'oss' }) as unknown as { transform(code: string, id: string): { code: string } | null };
    const out = oss.transform(src, '/x/studio/src/usertools/pkg/manifest.mjs')!.code;
    expect(out).not.toMatch(COMMERCIAL_HOST);
    expect(out).toContain('https://dineshrvl.github.io/devvy/schemas/devvy-tool-v2.json');
    const plugin = oss.transform(readFileSync(resolve(root, 'studio/src/marketplace/plugin.mjs'), 'utf8'), '/x/studio/src/marketplace/plugin.mjs?v=1')!.code;
    expect(plugin).not.toMatch(COMMERCIAL_HOST);
    // Only those modules, and only in an oss build.
    expect(oss.transform(src, '/x/studio/src/other.mjs')).toBeNull();
    const commercial = linePlugin({}) as unknown as typeof oss;
    expect(commercial.transform(src, '/x/studio/src/usertools/pkg/manifest.mjs')).toBeNull();
    expect(buildLine({})).toBe('commercial');
    expect(buildLine({ VITE_LINE: 'oss' })).toBe('oss');
    expect(() => buildLine({ VITE_LINE: 'free' })).toThrow();
    expect(lineDefine({ VITE_LINE: 'oss' })).toEqual({ __DEVVY_LINE__: '"oss"' });
    expect(lineDefine({})).toEqual({ __DEVVY_LINE__: '"commercial"' });
    expect(lineDefine({ VITE_LINE: 'oss', VITEST: 'true' })).toEqual({});
  });
});
