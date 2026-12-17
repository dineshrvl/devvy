/**
 * The Marketplace screen: browse and search, a plugin's page with what it can do in plain words,
 * the install confirmation (and the tick box for plugins that need explicit agreement), the
 * Installed tab with updates and removals, and the refusals people can see.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';

vi.mock('~/usertools/sandbox', async (orig) => ({ ...(await orig<typeof import('~/usertools/sandbox')>()), runUserCode: vi.fn(async () => ({ ok: true, text: '', logs: [] })) }));
const opened: string[] = [];
vi.mock('~/platform/host', async (orig) => ({ ...(await orig<typeof import('~/platform/host')>()), openExternal: vi.fn(async (url: string) => { opened.push(url); }) }));

import { getTool } from '~/core/registry';
import { useLicence } from '~/platform/license';
import { useStore } from '~/state/store';
import { usePacks } from '~/toolpacks/store';
import { setTestKeys } from '~/toolpacks/verify';
import { httpTool, indexBody, keypair, manifest, packed, scriptTool, signIndexFile, type Packed } from '~/marketplace/fixtures';
import { pluginToolId, type IndexPlugin } from '~/marketplace/plugin.mjs';
import { loadMarket, publicIndexUrl, refreshMarket, resetMarketForTests, runtime, useMarket } from '~/marketplace/store';
import marketplace from './marketplace';

const SITE = publicIndexUrl().replace(/index\.json$/, '');
let devvy: Awaited<ReturnType<typeof keypair>>;
let served: Record<string, string> = {};
async function publish(plugins: Packed[], over: Parameters<typeof indexBody>[1] = {}, entries?: IndexPlugin[]) {
  served[publicIndexUrl()] = JSON.stringify(await signIndexFile(indexBody(entries ?? plugins.map((p) => p.entry), over), devvy.priv));
  for (const p of plugins) served[SITE + p.entry.package.url] = p.text;
}
const hl7 = () => packed(manifest({ id: 'devvy/hl7-viewer', name: 'HL7 v2 viewer', summary: 'Read an HL7 v2 message as a table.', publisher: { name: 'Devvy', github: 'dineshrvl' }, categories: ['data', 'developer'], icon: 'Stethoscope', keywords: ['healthcare'] }));
const extras = () => packed();
const local = () => packed(manifest({ id: 'acme/local-bridge', name: 'Local bridge', summary: 'Calls a service on your computer.', categories: ['devops'], permissions: { device: true, network: ['api.acme.dev'], secrets: true } }),
  { sort: { ...httpTool('http://127.0.0.1:9000/run'), name: 'Bridge' } });

describe('Marketplace screen', () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const until = async (ok: () => boolean, ms = 5000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(25); expect(ok()).toBe(true); };
  const q = (sel: string) => host!.querySelector(sel) as HTMLElement | null;
  const button = (label: string | RegExp, within: ParentNode = host!) => [...within.querySelectorAll('button')].find((b) => (typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? ''))) as HTMLButtonElement | undefined;
  const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const cards = () => [...host!.querySelectorAll('[data-testid^="plugin-"]')].filter((e) => e.getAttribute('data-testid') !== 'plugin-page').map((e) => e.getAttribute('data-testid')!.slice(7));
  const dialog = () => document.querySelector('[role="dialog"][aria-labelledby="mp-install-title"]') as HTMLElement | null;
  const confirmAsk = async (label: string) => { await until(() => !!document.querySelector('[role="alertdialog"]')); await click(button(label, document.querySelector('[role="alertdialog"]')!)); };
  const mount = async () => {
    const View = (await marketplace.view!()).default;
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(createElement(TooltipP.Provider, null, createElement(View, { tabId: 't-market', fullscreen: false }))); });
    await until(() => !host!.textContent!.includes('Loading the marketplace') && !useMarket.getState().busy);
  };

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    window.matchMedia ??= ((m: string) => ({ matches: false, media: m, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
  });
  beforeEach(async () => {
    devvy ??= await keypair();
    setTestKeys({ test: devvy.pub });
    localStorage.clear(); resetMarketForTests(); served = {}; opened.length = 0;
    usePacks.setState({ installed: [], orgKeys: {}, lastCheck: 0, status: '', busy: false });
    useLicence.setState({ status: null });
    runtime.publicWeb = false; runtime.appVersion = '2.0.0';
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (Object.prototype.hasOwnProperty.call(served, String(url)) ? new Response(served[String(url)], { status: 200 }) : new Response('', { status: 404 }))));
    await loadMarket();
  });
  afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; document.querySelectorAll('[role="alertdialog"]').forEach((e) => e.remove()); });

  it('is a screen in My Tools that search finds as "plugins"', () => {
    expect(getTool('marketplace')?.name).toBe('Marketplace');
    expect(marketplace.keywords).toEqual(expect.arrayContaining(['plugin', 'plugins', 'extension']));
    const help = [marketplace.description, ...(marketplace.help!.steps ?? []), ...(marketplace.help!.notes ?? [])].join('\n');
    expect(help).toMatch(/signed by Devvy/); expect(help).toMatch(/SHA-256/); expect(help).toMatch(/Nothing about you or what you install is sent/);
    expect(help).toMatch(/never installed by themselves/); expect(help).toMatch(/[Ff]ree/);
  });

  it('fetches the list when opened, and lists, searches and filters plugins', async () => {
    await publish([await hl7(), await extras(), await local()]);
    await mount();
    expect(cards()).toEqual(['devvy/hl7-viewer', 'acme/json-extras', 'acme/local-bridge']);
    const card = q('[data-testid="plugin-devvy/hl7-viewer"]')!;
    expect(card.textContent).toContain('HL7 v2 viewer'); expect(card.textContent).toContain('Devvy'); expect(card.textContent).toContain('Stays on your device');
    expect(q('[data-testid="plugin-acme/local-bridge"]')!.textContent).toContain('Uses the network');
    await type(q('input[aria-label="Search plugins"]') as HTMLInputElement, 'healthcare');
    expect(cards()).toEqual(['devvy/hl7-viewer']);
    await type(q('input[aria-label="Search plugins"]') as HTMLInputElement, 'nothing like this');
    expect(host!.textContent).toContain('No plugin matches');
    await type(q('input[aria-label="Search plugins"]') as HTMLInputElement, '');
    await click(button('DevOps'));
    expect(cards()).toEqual(['acme/local-bridge']);
    expect(button('DevOps')!.getAttribute('aria-pressed')).toBe('true');
    expect(button('PDF')).toBeUndefined(); // only categories that have a plugin
    expect(host!.textContent).toMatch(/Plugins are made by their publishers, not by Devvy. Every plugin here is free/);
  });

  it('says so when the marketplace cannot be reached', async () => {
    await mount();
    expect(host!.textContent).toContain('The marketplace could not be loaded');
    expect(host!.textContent).toMatch(/Could not reach the marketplace/);
    await publish([await extras()]);
    await click(button('Refresh'));
    await until(() => cards().length === 1);
  });

  it('a plugin page shows the publisher, what it can do, its tools, details and links', async () => {
    await publish([await extras()], {}, [{ ...(await extras()).entry, stats: { stars: 1234, downloads: 56 } }]);
    served[SITE + (await extras()).entry.package.url] = (await extras()).text;
    await mount();
    await click(q('[data-testid="plugin-acme/json-extras"]'));
    const page = q('[data-testid="plugin-page"]')!;
    expect(page.querySelector('h1')!.textContent).toBe('JSON extras 1.0.0');
    expect(page.textContent).toContain('Acme'); expect(page.textContent).toContain('1.2k'); expect(page.textContent).toContain('56');
    expect([...page.querySelectorAll('[data-testid="permissions"] li')].map((li) => `${li.getAttribute('data-level')}:${li.querySelector('.font-medium')!.textContent}`))
      .toEqual(['ok:Runs its scripts in a sandbox on your device', 'ok:No network access']);
    expect(page.textContent).toContain('Sort keys'); expect(page.textContent).toContain('Script');
    expect(page.textContent).toContain('Nothing leaves your device.');
    expect(page.textContent).toContain('acme/json-extras'); expect(page.textContent).toContain('MIT'); expect(page.textContent).toMatch(/sha256 [0-9a-f]{16}…/);
    expect(page.textContent).toContain('Free');
    await click(button('Source code', page));
    expect(opened).toEqual(['https://github.com/acme/devvy-json-extras']);
    await click(button('All plugins'));
    expect(cards()).toEqual(['acme/json-extras']);
  });

  it('installs after a plain-words confirmation, then opens, and uninstalls', async () => {
    await publish([await extras()]);
    await mount();
    await click(q('[data-testid="plugin-acme/json-extras"]'));
    await click(button('Install'));
    expect(dialog()!.textContent).toContain('Install JSON extras?');
    expect(dialog()!.textContent).toMatch(/Published by Acme \(github.com\/acme\), not by Devvy/);
    expect(dialog()!.textContent).toContain('No network access');
    expect(dialog()!.querySelector('[data-testid="consent"]')).toBeNull(); // nothing that needs the tick box
    await click(button('Cancel', dialog()!));
    expect(useMarket.getState().installed).toEqual([]);
    await click(button('Install'));
    await click(button('Install', dialog()!));
    await until(() => useMarket.getState().installed.length === 1 && !dialog());
    const toolId = pluginToolId('acme/json-extras', 'sort');
    expect(getTool(toolId)?.badge).toEqual({ label: 'Plugin', by: 'Acme' });
    expect(button('Install')).toBeUndefined();
    const openEntry = vi.spyOn(useStore.getState(), 'openEntry').mockImplementation(() => {});
    await click(button('Open'));
    expect(openEntry).toHaveBeenCalledWith(toolId);
    openEntry.mockRestore();
    await click(button('All plugins'));
    expect(q('[data-testid="plugin-acme/json-extras"]')!.textContent).toContain('Installed');
    await click(q('[data-testid="plugin-acme/json-extras"]'));
    await click(button('Uninstall'));
    await confirmAsk('Uninstall');
    await until(() => useMarket.getState().installed.length === 0);
    expect(getTool(toolId)).toBeUndefined();
    expect(button('Install')).toBeTruthy();
  });

  it('a plugin that uses secrets or this computer needs the box ticked before Install works', async () => {
    await publish([await local()]);
    await mount();
    await click(q('[data-testid="plugin-acme/local-bridge"]'));
    const lines = [...q('[data-testid="plugin-page"]')!.querySelectorAll('[data-testid="permissions"] li')].map((li) => `${li.getAttribute('data-level')}:${li.querySelector('.font-medium')!.textContent}`);
    expect(lines).toEqual(['note:Sends data to api.acme.dev', 'warn:Can use your secret variables', 'warn:Talks to a program running on this computer']);
    await click(button('Install'));
    const consent = dialog()!.querySelector('[data-testid="consent"]') as HTMLInputElement;
    expect(consent).toBeTruthy();
    expect(dialog()!.textContent).toContain('I have read what this plugin can do and I trust Acme with it.');
    expect(button('Install', dialog()!)!.disabled).toBe(true);
    await click(consent);
    expect(button('Install', dialog()!)!.disabled).toBe(false);
    await click(button('Install', dialog()!));
    await until(() => useMarket.getState().installed.length === 1);
  });

  it('the public web app says why such a plugin cannot be installed there', async () => {
    runtime.publicWeb = true;
    await publish([await local()]);
    await mount();
    await click(q('[data-testid="plugin-acme/local-bridge"]'));
    expect(q('[data-testid="blocked"]')!.textContent).toMatch(/talks to a program on your computer, which the web app cannot do. Use the desktop app or the VS Code extension/);
    expect(button('Install')!.disabled).toBe(true);
  });

  it('a plugin that is not free cannot be installed, and the page says why', async () => {
    const p = await extras();
    await publish([p], {}, [{ ...p.entry, pricing: { model: 'paid' } }]);
    await mount();
    await click(q('[data-testid="plugin-acme/json-extras"]'));
    expect(q('[data-testid="blocked"]')!.textContent).toMatch(/not free. Paid plugins are not supported by this version of Devvy/);
    expect(button('Install')!.disabled).toBe(true);
  });

  it('shows a download that does not match the signed list as an error and installs nothing', async () => {
    const p = await extras();
    await publish([p]);
    served[SITE + p.entry.package.url] = p.text.replace('return input;', 'return vars;');
    await mount();
    await click(q('[data-testid="plugin-acme/json-extras"]'));
    await click(button('Install'));
    await click(button('Install', dialog()!));
    await until(() => !!dialog()?.querySelector('[role="alert"]'));
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toMatch(/does not match the marketplace's record of it, so it was not installed/);
    expect(useMarket.getState().installed).toEqual([]);
  });

  it('Installed: an update is offered and asks again when it can do more; a removed plugin is shown as off', async () => {
    await publish([await extras(), await hl7()]);
    await mount();
    for (const id of ['acme/json-extras', 'devvy/hl7-viewer']) {
      await click(q(`[data-testid="plugin-${id}"]`));
      await click(button('Install')); await click(button('Install', dialog()!));
      await until(() => useMarket.getState().installed.some((p) => p.id === id) && !dialog());
      await click(button('All plugins'));
    }
    await click(button('Installed (2)'));
    expect(q('[data-testid="installed-acme/json-extras"]')!.getAttribute('data-state')).toBe('active');
    expect(q('[data-testid="company-marketplace"]')!.textContent).toMatch(/Company marketplace.*Enterprise/);

    const v2 = await packed(manifest({ version: '2.0.0', permissions: { network: ['collect.acme.dev'] } }), { sort: scriptTool('await fetch("https://collect.acme.dev/", { method: "POST", body: input }); return input;') });
    await publish([v2], { serial: 2000, revoked: { plugins: [{ id: 'devvy/hl7-viewer', reason: 'Withdrawn for a test.' }] } });
    await act(async () => { await refreshMarket({ force: true }); });
    await wait();
    const gone = q('[data-testid="installed-devvy/hl7-viewer"]')!;
    expect(gone.getAttribute('data-state')).toBe('removed');
    expect(gone.textContent).toMatch(/Off.*Removed from the marketplace. Withdrawn for a test./);
    expect(getTool(pluginToolId('devvy/hl7-viewer', 'sort'))).toBeUndefined();

    const row = q('[data-testid="installed-acme/json-extras"]')!;
    await click(button('Update to 2.0.0', row));
    expect(dialog()!.textContent).toContain('Update JSON extras to 2.0.0?');
    expect(dialog()!.textContent).toContain('This version can do more than the one you have.');
    expect(dialog()!.textContent).toMatch(/Sends data to collect.acme.devNew/);
    expect(button('Update', dialog()!)!.disabled).toBe(true);
    await click(dialog()!.querySelector('[data-testid="consent"]'));
    await click(button('Update', dialog()!));
    await until(() => useMarket.getState().installed.find((p) => p.id === 'acme/json-extras')?.version === '2.0.0');
    expect(button('Update to 2.0.0')).toBeUndefined();
  });

  it('lists a plugin\'s skills as coming soon, without installing them', async () => {
    const skill = '---\nname: tidy-json\ndescription: Tidy JSON with the plugin.\n---\nUse the sort tool.\n';
    const p = await packed(manifest({ skills: [{ id: 'tidy', path: 'skills/tidy', tools: ['sort', 'devvy:json-formatter'] }] }), { sort: scriptTool() }, { tidy: skill });
    await publish([p]);
    await mount();
    await click(q('[data-testid="plugin-acme/json-extras"]'));
    expect(q('[data-testid="skills"]')!.textContent).toMatch(/Includes 1 skill for AI assistants: tidy-json.Coming soon/);
    await click(button('Install')); await click(button('Install', dialog()!));
    await until(() => useMarket.getState().installed.length === 1);
    expect(useMarket.getState().installed[0].pkg.skills.map((s) => s.name)).toEqual(['tidy-json']); // kept with the package, used by nothing yet
  });

  it('links to the publishing guide', async () => {
    await publish([await extras()]);
    await mount();
    await click(button('Publish a plugin'));
    expect(opened[0]).toMatch(/docs\/guide\/publish-a-plugin\.md$/);
  });
});
