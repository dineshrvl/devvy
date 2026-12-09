/** Settings > Tool access, and Settings > My tools, as the user sees them. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { useStore } from '~/state/store';
import { useLicence, useUpgrade, type LicenceStatus } from '~/platform/license';
import { newUserTool } from '~/usertools/convert';
import { defaultAccess, activeRole } from './policy';
import { AccessSettings, LOCK_DISCLAIMER } from './AccessSettings';
import { MyToolsManager } from '~/shell/MyTools';

vi.mock('~/components/ask', () => ({ askConfirm: vi.fn(async () => true), askText: vi.fn(async () => null), tell: vi.fn(async () => undefined) }));
vi.mock('~/workbench/CodeEditor', () => ({ default: () => null }));
const downloads: { text: string; filename: string }[] = [];
vi.mock('~/lib/util', async (orig) => ({ ...(await orig<typeof import('~/lib/util')>()), downloadText: (text: string, filename: string) => { downloads.push({ text, filename }); } }));

const status = (plan: 'community' | 'pro' | 'enterprise') => ({ plan, pro: plan !== 'community', enterprise: plan === 'enterprise', activated: plan !== 'community' } as unknown as LicenceStatus);
let root: Root | null = null;
let host: HTMLElement | null = null;
const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined;
const typeInto = async (el: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};
const mount = async (el: React.ReactElement) => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root!.render(createElement(TooltipP.Provider, null, el)); });
  await wait();
};

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => { downloads.length = 0; useStore.setState({ access: defaultAccess(), accessUnlocked: false, userTools: [], editingUserTool: null }); useLicence.setState({ status: status('pro') }); useUpgrade.setState({ ask: null }); });
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; });

describe('Settings > Tool access', () => {
  it('on Free, shows the section with an upgrade prompt and changes nothing', async () => {
    useLicence.setState({ status: status('community') });
    await mount(createElement(AccessSettings));
    expect(host!.textContent).toContain('Tool access by role is part of Pro and Enterprise');
    expect(button('Add role')).toBeUndefined();
    expect(host!.querySelector('[aria-label="New admin PIN"]')).toBeNull();
    await act(async () => { button('Get Pro')!.click(); });
    expect(useUpgrade.getState().ask?.feature).toBe('tool-access');
  });

  it('adds a role, picks categories and tools, and makes it the active role', async () => {
    await mount(createElement(AccessSettings));
    expect(host!.textContent).toContain('Everyone');
    expect(host!.textContent).toContain(LOCK_DISCLAIMER);
    await act(async () => { button('Add role')!.click(); });
    await wait();
    const name = host!.querySelector('[aria-label="Role name"]') as HTMLInputElement;
    await typeInto(name, 'Support');
    expect(host!.textContent).toContain('All except these');
    const security = host!.querySelector('[aria-label="Security (category)"]') as HTMLInputElement;
    await act(async () => { security.click(); });
    await typeInto(host!.querySelector('[aria-label="Search tools"]') as HTMLInputElement, 'json formatter');
    const jsonBox = [...host!.querySelectorAll('label')].find((l) => l.textContent?.trim() === 'JSON Formatter')?.querySelector('input') as HTMLInputElement;
    await act(async () => { jsonBox.click(); });
    const r = useStore.getState().access.roles[1];
    expect(r).toMatchObject({ name: 'Support', mode: 'block', categories: ['security'], tools: ['json-tools'] });
    useStore.getState().set({ access: { ...useStore.getState().access, activeRole: r.id } });
    await wait();
    expect(activeRole(useStore.getState().access).name).toBe('Support');
    await act(async () => { button('Export policy')!.click(); });
    expect(downloads[0].filename).toBe('devvy-tool-policy.json');
    expect(JSON.parse(downloads[0].text)).toMatchObject({ format: 'devvy-tool-policy', version: 1, activeRole: r.id });
  });

  it('sets an admin PIN, locks, and unlocks with it', async () => {
    await mount(createElement(AccessSettings));
    await typeInto(host!.querySelector('[aria-label="New admin PIN"]') as HTMLInputElement, '4321');
    await act(async () => { (host!.querySelector('[aria-label="New admin PIN"]') as HTMLInputElement).form!.requestSubmit(); });
    await wait(400);
    expect(useStore.getState().access.lock?.alg).toBe('PBKDF2-SHA256');
    expect(host!.textContent).toContain('Locked');
    expect(button('Add role')).toBeUndefined();
    await typeInto(host!.querySelector('[aria-label="Admin PIN"]') as HTMLInputElement, '4321');
    await act(async () => { (host!.querySelector('[aria-label="Admin PIN"]') as HTMLInputElement).form!.requestSubmit(); });
    await wait(400);
    expect(useStore.getState().accessUnlocked).toBe(true);
    expect(button('Add role')).toBeTruthy();
    await act(async () => { button('Lock now')!.click(); });
    expect(useStore.getState().accessUnlocked).toBe(false);
  });
});

describe('Settings > My tools', () => {
  it('lists each tool with its kind, and deletes one', async () => {
    useStore.setState({ userTools: [{ ...newUserTool(), id: 'my-a', name: 'Trim' }, { ...newUserTool('http'), id: 'my-b', name: 'Summarise' }, { ...newUserTool('webapp'), id: 'my-c', name: 'Invoices' }] });
    await mount(createElement(MyToolsManager, { variant: 'settings' }));
    const rows = [...host!.querySelectorAll('[role="listitem"]')].map((r) => r.textContent);
    expect(rows[0]).toContain('Trim'); expect(rows[0]).toContain('Script');
    expect(rows[1]).toContain('HTTP service');
    expect(rows[2]).toContain('Web app');
    expect(host!.textContent).toMatch(/never sent to Devvy's servers/);
    expect(button('Format')).toBeTruthy();
    await act(async () => { button('Delete')!.click(); });
    expect(useStore.getState().userTools.map((t) => t.id)).toEqual(['my-b', 'my-c']);
    await act(async () => { button('Export all')!.click(); });
    expect(JSON.parse(downloads[0].text)).toMatchObject({ format: 'devvy-tools', version: 1 });
  });

  it('New tool opens the builder on its kind picker; on Free it asks for Pro instead', async () => {
    const open = vi.spyOn(useStore.getState(), 'openEntry');
    await mount(createElement(MyToolsManager, { variant: 'settings' }));
    await act(async () => { button('New tool')!.click(); });
    expect(useStore.getState().editingUserTool).toBe('@new');
    expect(open).toHaveBeenCalledWith('tool-builder');
    useLicence.setState({ status: status('community') });
    await wait();
    expect(host!.textContent).toContain('Making, editing and importing tools is part of Pro');
    await act(async () => { button('Import')!.click(); });
    expect(useUpgrade.getState().ask?.feature).toBe('tool-builder');
  });
});
