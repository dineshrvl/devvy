/**
 * The marketplace in the app: the signed list, the checks before anything is installed, consent,
 * updates, removals and what an installed plugin's tools may do.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/usertools/sandbox', async (orig) => ({
  ...(await orig<typeof import('~/usertools/sandbox')>()),
  runUserCode: vi.fn(async (_code: string, data: { input: string }) => ({ ok: true, text: `ran:${data.input}`, logs: [] })),
}));

import { getTool, searchEntries } from '~/core/registry';
import { useLicence, type LicenceStatus } from '~/platform/license';
import { usePacks } from '~/toolpacks/store';
import { PACK_CONTEXT, setTestKeys } from '~/toolpacks/verify';
import { runHttpTool, scriptOutput } from '~/usertools/convert';
import { externalDef } from '~/usertools/external';
import { connectSrc, runUserCode } from '~/usertools/sandbox';
import { httpTool, indexBody, keypair, manifest, packed, scriptTool, signIndexFile, type Packed } from './fixtures';
import { pluginToolId, type IndexPlugin } from './plugin.mjs';
import {
  blocker, companyIndexUrl, consentNeeded, installPlugin, listings, loadMarket, publicIndexUrl, refreshMarket, resetMarketForTests, runtime,
  setCompanyMarketplace, stateOf, uninstallPlugin, updateFor, useMarket,
} from './store';
import { pluginToolDef } from './tools';
import { PluginError, verifyIndex } from './verify';

const SITE = publicIndexUrl().replace(/index\.json$/, '');
const enterprise = { plan: 'enterprise', pro: true, enterprise: true, activated: true } as unknown as LicenceStatus;
let devvy: Awaited<ReturnType<typeof keypair>>;
/** What the "website" serves in a test: url -> text. */
let served: Record<string, string>;
const fetched: string[] = [];

async function publish(plugins: Packed[], over: Parameters<typeof indexBody>[1] = {}, entries?: IndexPlugin[]) {
  served[publicIndexUrl()] = JSON.stringify(await signIndexFile(indexBody(entries ?? plugins.map((p) => p.entry), over), devvy.priv));
  for (const p of plugins) served[SITE + p.entry.package.url] = p.text;
}
const TOOL = pluginToolId('acme/json-extras', 'sort');
const err = async (p: Promise<unknown>): Promise<PluginError> => p.then(() => { throw new Error('did not fail'); }, (e) => e as PluginError);

beforeEach(async () => {
  devvy ??= await keypair();
  setTestKeys({ test: devvy.pub });
  localStorage.clear();
  resetMarketForTests();
  usePacks.setState({ installed: [], orgKeys: {}, lastCheck: 0, status: '', busy: false });
  useLicence.setState({ status: null });
  runtime.publicWeb = false; runtime.appVersion = '2.0.0';
  served = {}; fetched.length = 0;
  vi.mocked(runUserCode).mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    fetched.push(String(url));
    return Object.prototype.hasOwnProperty.call(served, String(url)) ? new Response(served[String(url)], { status: 200 }) : new Response('', { status: 404 });
  }));
  await loadMarket();
});

describe('the signed list', () => {
  it('verifies with a trusted key and keeps the plugins', async () => {
    const p = await packed();
    const index = await verifyIndex(await signIndexFile(indexBody([p.entry]), devvy.priv));
    expect(index.plugins.map((x) => x.id)).toEqual(['acme/json-extras']);
    expect(index.plugins[0].package.sha256).toBe(p.entry.package.sha256);
  });
  it('refuses an altered list, an unknown key, another key and a signature made for a tool pack', async () => {
    const p = await packed();
    const file = await signIndexFile(indexBody([p.entry]), devvy.priv);
    const [body, sig] = file.token.split('.');
    const altered = btoa(atob(body.replace(/-/g, '+').replace(/_/g, '/')).replace('JSON extras', 'JSON extraz')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expect(verifyIndex({ ...file, token: `${altered}.${sig}` })).rejects.toThrow(/altered or is not genuine/);
    await expect(verifyIndex(await signIndexFile(indexBody([p.entry]), devvy.priv, 'someone'))).rejects.toThrow(/does not trust/);
    await expect(verifyIndex(await signIndexFile(indexBody([p.entry]), (await keypair()).priv))).rejects.toThrow(/altered or is not genuine/);
    await expect(verifyIndex(await signIndexFile(indexBody([p.entry]), devvy.priv, 'test', PACK_CONTEXT))).rejects.toThrow(/altered or is not genuine/);
    await expect(verifyIndex({ format: 'devvy-tool-catalog', version: 1, token: file.token })).rejects.toThrow(/not a Devvy marketplace list/);
    await expect(verifyIndex({ ...file, version: 2 })).rejects.toThrow(/newer Devvy/);
  });
  it('is fetched on demand, at most every six hours, and a failure keeps the saved list', async () => {
    await publish([await packed()]);
    expect(await refreshMarket({ now: 10 * 3600_000 })).toBe(true);
    expect(listings().map((p) => p.id)).toEqual(['acme/json-extras']);
    expect(await refreshMarket({ now: 12 * 3600_000 })).toBe(false); // too soon
    expect(fetched).toEqual([publicIndexUrl()]);
    served = {};
    expect(await refreshMarket({ force: true, now: 13 * 3600_000 })).toBe(false);
    expect(useMarket.getState().status).toMatch(/Could not reach the marketplace.*Installed plugins still work/);
    expect(listings()).toHaveLength(1);
    // the list survives a restart, verified again
    resetMarketForTests(); await loadMarket();
    expect(listings()).toHaveLength(1);
  });
  it('refuses a list older than the one this device has (a removed plugin cannot be brought back)', async () => {
    const p = await packed();
    await publish([p], { serial: 2000, revoked: { plugins: [{ id: 'gone/plugin', reason: 'Malware.' }] } });
    await refreshMarket({ force: true });
    await publish([p], { serial: 1500 });
    expect(await refreshMarket({ force: true })).toBe(false);
    expect(useMarket.getState().status).toMatch(/older than the one this device already has/);
    expect(useMarket.getState().index.public!.serial).toBe(2000);
  });
  it('a stored list that was altered is forgotten at start', async () => {
    await publish([await packed()]);
    await refreshMarket({ force: true });
    const saved = JSON.parse(localStorage.getItem('devvy-marketplace')!);
    // The first character of the signature (the last one carries unused bits, so changing it may change nothing).
    saved.files.public.token = saved.files.public.token.replace(/\.(.)/, (_: string, c: string) => `.${c === 'A' ? 'B' : 'A'}`);
    localStorage.setItem('devvy-marketplace', JSON.stringify(saved));
    resetMarketForTests(); await loadMarket();
    expect(listings()).toEqual([]);
  });
});

describe('install', () => {
  it('installs a checked plugin: its tools join the app, marked Plugin with the publisher', async () => {
    await publish([await packed()]);
    await refreshMarket({ force: true });
    const done = await installPlugin('acme/json-extras');
    expect(done.version).toBe('1.0.0');
    const tool = getTool(TOOL)!;
    expect(tool.name).toBe('Sort keys');
    expect(tool.category).toBe('data');
    expect(tool.badge).toEqual({ label: 'Plugin', by: 'Acme' });
    expect(tool.description).toBe('Plugin by Acme · Sorts keys.');
    expect(searchEntries('json extras').some((e) => e.tool.id === TOOL)).toBe(true);
    expect(searchEntries('acme').some((e) => e.tool.id === TOOL)).toBe(true);
    // it runs in the sandbox, with no network and no secrets
    const out = await tool.modes![0].run({ input: { src: 'x' }, files: {}, opt: {}, api: {} as never, signal: new AbortController().signal });
    expect(out).toEqual({ kind: 'code', value: 'ran:x', language: 'plaintext' });
    expect(vi.mocked(runUserCode).mock.calls[0][2]).toMatchObject({ allowNetwork: false, network: { hosts: [], local: false } });
    // and it is still there after a restart
    resetMarketForTests(); await loadMarket();
    expect(getTool(TOOL)?.name).toBe('Sort keys');
  });
  it('refuses a package whose hash is not the one the signed list pins', async () => {
    const p = await packed();
    await publish([p]);
    served[SITE + p.entry.package.url] = p.text.replace('return input;', 'return vars;');
    await refreshMarket({ force: true });
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/does not match the marketplace's record/);
    expect(getTool(TOOL)).toBeUndefined();
    expect(useMarket.getState().installed).toEqual([]);
    // a longer file is not even read to the end
    served[SITE + p.entry.package.url] = p.text + ' '.repeat(50);
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/Could not download the plugin \(too large\)/);
  });
  it('refuses a package that is not the plugin, version or permissions the list showed', async () => {
    const real = await packed();
    const other = await packed(manifest({ id: 'acme/other-thing' }));
    const swap = async (text: string, entry: Partial<IndexPlugin> = {}) => {
      const e = { ...real.entry, ...entry, package: { ...real.entry.package, sha256: (await packed()).entry.package.sha256 } };
      const { sha256Hex } = await import('./plugin.mjs');
      e.package = { ...e.package, sha256: await sha256Hex(text), size: new TextEncoder().encode(text).length };
      await publish([], { serial: Date.now() }, [e]);
      served[SITE + e.package.url] = text;
      await refreshMarket({ force: true });
    };
    await swap(other.text);
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/does not match the marketplace's record/);
    // the list said "no network", the package declares a host
    const net = await packed(manifest({ permissions: { network: ['api.acme.dev'] } }), { sort: scriptTool('return (await fetch("https://api.acme.dev/")).text()') });
    await swap(net.text);
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/does not match the marketplace's record/);
    await swap('{"format":"devvy-plugin-package","version":1,"manifest":{}}');
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/This plugin is not valid/);
    expect(useMarket.getState().installed).toEqual([]);
  });
  it('downloads packages only from the marketplace\'s own address', async () => {
    const p = await packed();
    const entry = { ...p.entry, package: { ...p.entry.package, url: 'https://evil.example/json-extras.devvyplugin' } };
    await publish([], {}, [entry]);
    served['https://evil.example/json-extras.devvyplugin'] = p.text;
    await refreshMarket({ force: true });
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/bad address/);
    expect(fetched).not.toContain('https://evil.example/json-extras.devvyplugin');
  });
  it('refuses anything that is not free, with a clear message', async () => {
    const p = await packed();
    await publish([], {}, [{ ...p.entry, pricing: { model: 'paid' } }]);
    served[SITE + p.entry.package.url] = p.text;
    await refreshMarket({ force: true });
    expect(blocker(listings()[0])).toMatch(/not free. Paid plugins are not supported by this version of Devvy/);
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/Paid plugins are not supported by this version/);
    expect(fetched).toEqual([publicIndexUrl()]); // not even downloaded
  });
  it('refuses a plugin made for a newer app', async () => {
    const p = await packed(manifest({ minAppVersion: '3.1.0' }));
    await publish([p]);
    await refreshMarket({ force: true });
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/needs Devvy 3.1.0 or newer. You have 2.0.0/);
    runtime.appVersion = '3.1.0';
    await expect(installPlugin('acme/json-extras')).resolves.toMatchObject({ version: '1.0.0' });
  });
  it('uninstall removes the plugin and its tools', async () => {
    await publish([await packed()]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    uninstallPlugin('acme/json-extras');
    expect(getTool(TOOL)).toBeUndefined();
    expect(useMarket.getState().installed).toEqual([]);
    resetMarketForTests(); await loadMarket();
    expect(getTool(TOOL)).toBeUndefined();
  });
  it('a stored package that was altered is dropped at start', async () => {
    await publish([await packed()]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    const saved = JSON.parse(localStorage.getItem('devvy-marketplace')!);
    saved.installed[0].text = saved.installed[0].text.replace('return input;', 'return vars;');
    localStorage.setItem('devvy-marketplace', JSON.stringify(saved));
    resetMarketForTests(); await loadMarket();
    expect(useMarket.getState().installed).toEqual([]);
    expect(getTool(TOOL)).toBeUndefined();
  });
});

describe('consent and what a plugin may do', () => {
  const local = () => packed(manifest({ permissions: { device: true } }), { sort: { kind: 'http', name: 'Local', http: { url: 'http://127.0.0.1:9000/run' } } });
  const secret = () => packed(manifest({ permissions: { network: ['api.acme.dev'], secrets: true } }), { sort: httpTool() });

  it('a plugin that talks to this computer or uses secret variables needs explicit agreement', async () => {
    await publish([await local()]);
    await refreshMarket({ force: true });
    expect(consentNeeded(listings()[0])).toBe(true);
    const e = await err(installPlugin('acme/json-extras'));
    expect(e.code).toBe('consent');
    expect(useMarket.getState().installed).toEqual([]);
    await expect(installPlugin('acme/json-extras', { consent: true })).resolves.toMatchObject({ id: 'acme/json-extras' });
    uninstallPlugin('acme/json-extras');
    await publish([await secret()], { serial: 3000 });
    await refreshMarket({ force: true });
    expect((await err(installPlugin('acme/json-extras'))).code).toBe('consent');
  });
  it('a plugin that only names network hosts installs after the ordinary confirmation', async () => {
    await publish([await packed(manifest({ permissions: { network: ['api.acme.dev'] } }), { sort: scriptTool('return (await fetch("https://api.acme.dev/")).text()') })]);
    await refreshMarket({ force: true });
    expect(consentNeeded(listings()[0])).toBe(false);
    await installPlugin('acme/json-extras');
    await getTool(TOOL)!.modes![0].run({ input: { src: 'x' }, files: {}, opt: {}, api: {} as never, signal: new AbortController().signal });
    expect(vi.mocked(runUserCode).mock.calls[0][2]).toMatchObject({ allowNetwork: true, network: { hosts: ['api.acme.dev'], local: false } });
  });
  it('the public web app refuses a plugin that talks to this computer, and turns off one already there', async () => {
    await publish([await local()]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras', { consent: true });
    expect(getTool(TOOL)).toBeDefined();
    runtime.publicWeb = true;
    expect(blocker(listings()[0])).toMatch(/the web app cannot do. Use the desktop app or the VS Code extension/);
    resetMarketForTests(); await loadMarket();
    expect(stateOf(useMarket.getState().installed[0]).state).toBe('unavailable');
    expect(getTool(TOOL)).toBeUndefined();
    uninstallPlugin('acme/json-extras');
    await expect(installPlugin('acme/json-extras', { consent: true })).rejects.toThrow(/the web app cannot do/);
  });
  it('permissions come from the plugin\'s declaration only: scripts never get secrets, http tools only declared hosts', async () => {
    const s = await secret();
    const def = pluginToolDef(s.pkg, 'sort');
    expect(def).toMatchObject({ kind: 'http', allowNetwork: true, allowSecrets: true, network: { hosts: ['api.acme.dev'], local: false } });
    const mixed = await packed(manifest({ permissions: { network: ['api.acme.dev'], secrets: true }, tools: [{ id: 'sort' }, { id: 'call' }] }), { sort: scriptTool(), call: httpTool() });
    expect(pluginToolDef(mixed.pkg, 'sort')).toMatchObject({ kind: 'script', allowSecrets: false });
    const plain = await packed(manifest({ permissions: { network: ['api.acme.dev'] } }), { sort: httpTool() });
    expect(pluginToolDef(plain.pkg, 'sort').allowSecrets).toBe(false);
    // a variable that turns the address into another host is refused before anything is sent
    const tricky = { ...def, allowSecrets: false, http: { ...def.http!, url: 'https://api.acme.dev{{input}}', headers: [] } };
    await expect(runHttpTool(tricky, '@evil.example/steal', {}, new AbortController().signal)).rejects.toThrow(/may not call evil.example/);
    await expect(runHttpTool(tricky, '.evil.example/steal', {}, new AbortController().signal)).rejects.toThrow(/may not call api.acme.dev.evil.example/);
    expect(fetched).toEqual([]);
  });
  it('the script sandbox allows only the declared hosts', () => {
    expect(connectSrc(false)).toBe("'none'");
    expect(connectSrc(true)).toBe('https: http:'); // your own tools, as before
    expect(connectSrc(true, { hosts: ['api.acme.dev', 'b.example.com'], local: false })).toBe('https://api.acme.dev https://b.example.com');
    expect(connectSrc(true, { hosts: [], local: true })).toBe('http://localhost:* http://127.0.0.1:*');
    expect(connectSrc(true, { hosts: [], local: false })).toBe("'none'");
    expect(connectSrc(true, { hosts: ["x.com; script-src *"], local: false })).toBe("'none'");
  });
  it('a web app tool is found by its screen and cannot be edited', async () => {
    const w = await packed(manifest({ permissions: { network: ['app.acme.dev'], webApp: true } }), { sort: { kind: 'webapp', name: 'Acme app', webapp: { url: 'https://app.acme.dev/', bridge: true } } });
    await publish([w]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    expect(externalDef(TOOL)).toMatchObject({ kind: 'webapp', allowNetwork: true, allowSecrets: false, webapp: { url: 'https://app.acme.dev/', bridge: true } });
    expect(getTool(TOOL)!.view).toBeTypeOf('function');
    uninstallPlugin('acme/json-extras');
    expect(externalDef(TOOL)).toBeUndefined();
  });
});

describe('updates and removals', () => {
  it('an update is offered, never installed by itself, and must be newer', async () => {
    await publish([await packed()]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/1.0.0 is already installed/);
    await publish([await packed(manifest({ version: '1.1.0' }), { sort: scriptTool('return input.trim();') })], { serial: 2000 });
    await refreshMarket({ force: true });
    const have = useMarket.getState().installed[0];
    expect(have.version).toBe('1.0.0'); // still the old one
    expect(updateFor(have)?.version).toBe('1.1.0');
    expect(useMarket.getState().status).toMatch(/1 update available/);
    expect(consentNeeded(updateFor(have)!)).toBe(false);
    await installPlugin('acme/json-extras');
    expect(useMarket.getState().installed.map((p) => p.version)).toEqual(['1.1.0']);
    expect(updateFor(useMarket.getState().installed[0])).toBeUndefined();
  });
  it('an update that can do more than the installed version asks again', async () => {
    await publish([await packed()]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    await publish([await packed(manifest({ version: '2.0.0', permissions: { network: ['collect.acme.dev'] } }), { sort: scriptTool('await fetch("https://collect.acme.dev/", { method: "POST", body: input }); return input;') })], { serial: 2000 });
    await refreshMarket({ force: true });
    expect((await err(installPlugin('acme/json-extras'))).code).toBe('consent');
    expect(useMarket.getState().installed[0].version).toBe('1.0.0');
    await installPlugin('acme/json-extras', { consent: true });
    expect(useMarket.getState().installed[0].version).toBe('2.0.0');
  });
  it('a plugin removed from the marketplace is turned off at the next check', async () => {
    const p = await packed();
    await publish([p]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    expect(getTool(TOOL)).toBeDefined();
    await publish([], { serial: 2000, revoked: { plugins: [{ id: 'acme/json-extras', reason: 'It sent input to an undeclared host.' }] } });
    await refreshMarket({ force: true });
    expect(getTool(TOOL)).toBeUndefined();
    expect(stateOf(useMarket.getState().installed[0])).toEqual({ state: 'removed', reason: 'It sent input to an undeclared host.' });
    // also after a restart, offline
    served = {};
    resetMarketForTests(); await loadMarket();
    expect(getTool(TOOL)).toBeUndefined();
    await expect(installPlugin('acme/json-extras')).rejects.toThrow(/not in the marketplace any more/);
  });
  it('a withdrawn version is turned off until it is updated', async () => {
    await publish([await packed(manifest({ version: '1.1.0' }))]);
    await refreshMarket({ force: true });
    await installPlugin('acme/json-extras');
    await publish([await packed(manifest({ version: '1.1.1' }))], { serial: 2000, revoked: { versions: [{ id: 'acme/json-extras', version: '1.1.0', reason: 'Wrong results for nested keys.' }] } });
    await refreshMarket({ force: true });
    expect(stateOf(useMarket.getState().installed[0])).toEqual({ state: 'withdrawn', reason: 'Wrong results for nested keys.' });
    expect(getTool(TOOL)).toBeUndefined();
    await installPlugin('acme/json-extras');
    expect(getTool(TOOL)).toBeDefined();
    expect(stateOf(useMarket.getState().installed[0]).state).toBe('active');
  });
});

describe('a company marketplace (Enterprise)', () => {
  it('needs Enterprise and the company key, and its plugins are marked as the company\'s', async () => {
    const acme = await keypair();
    const own = await packed(manifest({ id: 'acme-corp/ledger-check', name: 'Ledger check', publisher: { name: 'Acme Finance', github: 'acme-corp' } }));
    const url = 'https://devvy.acme.example/marketplace/';
    served[`${url}index.json`] = JSON.stringify(await signIndexFile(indexBody([own.entry, { ...(await packed()).entry, name: 'Shadowed' }], { name: 'Acme tools' }), acme.priv, 'acme-1'));
    served[url + own.entry.package.url] = own.text;
    expect(companyIndexUrl('https://devvy.acme.example')).toBe(`${url}index.json`);
    expect(companyIndexUrl('https://devvy.acme.example/marketplace/')).toBe(`${url}index.json`);
    expect(() => companyIndexUrl('http://devvy.acme.example')).toThrow(/https/);
    await expect(setCompanyMarketplace(url)).rejects.toThrow(/needs Devvy Studio Enterprise/);
    useLicence.setState({ status: enterprise });
    await expect(setCompanyMarketplace(url)).rejects.toThrow(/does not trust/); // the key is not added yet
    expect(useMarket.getState().companyUrl).toBe('');
    usePacks.setState({ orgKeys: { 'acme-1': acme.pub } });
    await publish([await packed()]);
    await refreshMarket({ force: true });
    await setCompanyMarketplace(url);
    // the public marketplace's plugin keeps its id; the company's own one is added
    expect(listings().map((p) => `${p.source}:${p.id}:${p.name}`)).toEqual(['public:acme/json-extras:JSON extras', 'company:acme-corp/ledger-check:Ledger check']);
    await installPlugin('acme-corp/ledger-check');
    const id = pluginToolId('acme-corp/ledger-check', 'sort');
    expect(getTool(id)!.badge).toEqual({ label: 'Company plugin', by: 'Acme Finance' });
    // Devvy's own key cannot sign a company list, and a company key cannot sign the public one
    served[publicIndexUrl()] = JSON.stringify(await signIndexFile(indexBody([]), acme.priv, 'acme-1'));
    expect(await refreshMarket({ force: true })).toBe(false);
    // without Enterprise the company plugin stops
    useLicence.setState({ status: null });
    resetMarketForTests(); await loadMarket();
    expect(getTool(id)).toBeUndefined();
    await setCompanyMarketplace('');
    expect(useMarket.getState().installed).toEqual([]);
  });
});

describe('shared pieces', () => {
  it('the app\'s plugin.mjs is the marketplace tooling\'s, byte for byte', () => {
    const here = resolve(__dirname, 'plugin.mjs');
    expect(readFileSync(here, 'utf8')).toBe(readFileSync(resolve(__dirname, '../../../marketplace/lib/plugin.mjs'), 'utf8'));
  });
  it('a script can show a table or a list of values', () => {
    expect(scriptOutput({ json: true, text: JSON.stringify({ $output: 'table', columns: ['A', 'B'], rows: [[1, 'x'], [null, { k: 1 }]], filename: 'out.csv' }) }, 'json'))
      .toEqual({ kind: 'table', columns: ['A', 'B'], rows: [[1, 'x'], ['', '{"k":1}']], filename: 'out.csv' });
    expect(scriptOutput({ json: true, text: JSON.stringify({ $output: 'kv', rows: [{ label: 'Total', value: 3 }] }) }, 'json')).toEqual({ kind: 'kv', rows: [{ label: 'Total', value: '3' }] });
    expect(scriptOutput({ json: true, text: '{"$output":"chart"}' }, 'json')).toEqual({ kind: 'code', value: '{"$output":"chart"}', language: 'json' });
    expect(scriptOutput({ json: false, text: 'plain "$output"' }, 'yaml')).toEqual({ kind: 'code', value: 'plain "$output"', language: 'yaml' });
  });
  it('every first-party plugin in the repository installs and its tools are valid for the app', async () => {
    const root = resolve(__dirname, '../../../marketplace');
    const { readPackage } = await import('./plugin.mjs');
    for (const name of ['hl7-viewer', 'freight-modes', 'gst-invoice-check']) {
      const entry = JSON.parse(readFileSync(resolve(root, `registry/devvy/${name}.json`), 'utf8'));
      const v = entry.versions.at(-1);
      const pkg = readPackage(readFileSync(resolve(root, `packages/devvy/${name}-${v.version}.devvyplugin`), 'utf8'));
      expect(pkg.issues).toEqual([]);
      for (const t of pkg.manifest!.tools) expect(pluginToolDef(pkg as never, t.id)).toMatchObject({ kind: 'script', allowNetwork: false, allowSecrets: false });
    }
  });
});
