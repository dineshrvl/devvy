/**
 * The open-source line as the app behaves in it (VITE_LINE=oss; platform/publicServers.ts): every
 * module is loaded with the line set, and a `fetch` that records each address. What the line does
 * not have makes no request at all; what it has goes to this repository on GitHub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const COMMERCIAL_HOST = /thedevvy\.com/i;
let calls: string[] = [];

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__DEVVY_LINE__', 'oss');
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
    calls.push(String(url));
    return new Response('{"version":1,"packs":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  localStorage.clear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('the open-source line in the app', () => {
  it('is the line every module sees', async () => {
    const { SERVERS, OSS } = await import('./servers');
    expect(OSS).toBe(true);
    expect(JSON.stringify(SERVERS)).not.toMatch(COMMERCIAL_HOST);
    const hosted = await import('./hosted');
    expect([hosted.SITE_URL, hosted.DOWNLOAD_URL, hosted.ENTERPRISE_URL]).toEqual(['', '', '']);
    expect(hosted.CONTRIBUTE_URL).toBe('https://github.com/dineshrvl/devvy/blob/main/CONTRIBUTING.md');
  });

  it('tool packs come from this repository\'s GitHub Pages, and only from there', async () => {
    const { checkForPacks, indexUrl } = await import('~/toolpacks/store');
    expect(indexUrl()).toBe('https://dineshrvl.github.io/devvy/packs/index.json');
    expect(await checkForPacks({ force: true })).toEqual({ added: [], failed: 0 });
    expect(calls).toEqual(['https://dineshrvl.github.io/devvy/packs/index.json']);
  });

  it('a pack that is not signed by a trusted key is still refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      calls.push(String(url));
      return String(url).endsWith('index.json')
        ? new Response(JSON.stringify({ version: 1, packs: [{ id: 'x', name: 'X', version: '1.0.0', url: 'x-1.0.0.devvypack', channel: 'public' }] }))
        : new Response('bm90LWEtcGFjaw.bm90LWEtc2lnbmF0dXJl');
    }));
    const { checkForPacks, usePacks } = await import('~/toolpacks/store');
    expect(await checkForPacks({ force: true })).toEqual({ added: [], failed: 1 });
    expect(usePacks.getState().installed).toEqual([]);
    expect(calls).toEqual(['https://dineshrvl.github.io/devvy/packs/index.json', 'https://dineshrvl.github.io/devvy/packs/x-1.0.0.devvypack']);
  });

  it('there is no marketplace: no screen, and no request, whatever is asked of the store', async () => {
    const market = await import('~/marketplace/store');
    expect(market.MARKETPLACE_HERE).toBe(false);
    expect(market.publicIndexUrl()).toBe('');
    market.startMarketplace();
    await market.refreshMarket({ force: true }).catch(() => undefined);
    await expect(market.setCompanyMarketplace('https://plugins.example.test')).rejects.toThrow();
    await expect(market.installPlugin('devvy/hl7-viewer')).rejects.toThrow();
    expect(calls).toEqual([]);
    const { allTools } = await import('~/core/registry');
    expect(allTools().some((t) => t.id === 'marketplace')).toBe(false);
    // Making your own tools stays.
    expect(allTools().some((t) => t.id === 'tool-builder')).toBe(true);
    expect(allTools().length).toBeGreaterThan(100);
  });

  it('sends no form: request a tool is a prefilled GitHub issue', async () => {
    const forms = await import('./forms');
    expect(forms.FORMS_HERE).toBe(false);
    await expect(forms.postForm('requests', { tool: 'x' })).rejects.toThrow();
    await expect(forms.postForm('updates/subscribe', { email: 'a@b.c' })).rejects.toThrow();
    await expect(forms.postForm('contact', { topic: 'teams-waitlist' })).rejects.toThrow();
    expect(calls).toEqual([]);
    const { requestUrl } = await import('~/shell/RequestTool');
    const u = new URL(requestUrl('CSV to Parquet', 'Keep the types.', 'community'));
    expect(u.origin + u.pathname).toBe('https://github.com/dineshrvl/devvy/issues/new');
    expect(u.searchParams.get('body')).toContain('CSV to Parquet');
    expect(u.searchParams.get('body')).toContain('Keep the types.');
  });

  it('counts nothing and sends nothing, even when counts were turned on before', async () => {
    localStorage.setItem('devvy.usageCounts', JSON.stringify({ on: true, s: { days: { '2026-01-01': { 'json-formatter': 3 } } } }));
    const usage = await import('./usage');
    expect(usage.USAGE_HERE).toBe(false);
    usage.noteToolUse('json-formatter');
    usage.noteShareOpened();
    expect(await usage.maybeSend(new Date('2026-06-01T00:00:00Z'))).toBe('skipped');
    expect(usage.useUsageAsk.getState().open).toBe(false);
    expect(calls).toEqual([]);
  });

  it('does not read a release feed', async () => {
    const { useUpdate } = await import('./version');
    await useUpdate.getState().check({ force: true } as never).catch(() => undefined);
    expect(calls).toEqual([]);
  });

  it('share links go to the GitHub Pages site, and there are no result links', async () => {
    const share = await import('./share');
    expect(share.toolLink('json-formatter')).toBe('https://dineshrvl.github.io/devvy/');
    expect(share.devvyLink('finance')).toBe('https://dineshrvl.github.io/devvy/');
    expect(share.isAllowedShareUrl('https://dineshrvl.github.io/devvy/')).toBe(true);
    expect(share.isAllowedShareUrl('https://thedevvy.com/')).toBe(false);
    expect(share.isAllowedShareUrl('https://app.thedevvy.com/open#d=abc')).toBe(false);
    const { RESULT_LINKS } = await import('./shareLink');
    expect(RESULT_LINKS).toBe(false);
  });

  it('has no shareable mocks: the mock server is never called', async () => {
    const mock = await import('~/tools/devkit/_mockApi');
    expect(mock.SHAREABLE_MOCKS).toBe(false);
    await expect(mock.hosted.get({ id: 'abc', token: 't' })).rejects.toThrow();
    expect(calls).toEqual([]);
    const tool = (await import('~/tools/devkit/mock-api')).default;
    expect(JSON.stringify(tool.help)).not.toMatch(COMMERCIAL_HOST);
    expect(JSON.stringify(tool.help)).toContain('commercial desktop edition');
  });

  it('exported tool files point at the schema on GitHub Pages', async () => {
    const { SCHEMA_URL } = await import('~/usertools/format');
    expect(SCHEMA_URL).toBe('https://dineshrvl.github.io/devvy/schemas/devvy-tool-v1.json');
  });

  it('bug reports and texts name no commercial server', async () => {
    const { NO_RUNTIME } = await import('~/tools/data/_pyRuntime');
    expect(NO_RUNTIME).not.toMatch(COMMERCIAL_HOST);
    expect(NO_RUNTIME).toMatch(/VS Code extension \(Python runs on the engine\)\.$/);
  });
});
