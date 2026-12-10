import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.setConfig({ testTimeout: 60000 });

let root: Root | null = null, host: HTMLDivElement;
const posted: Record<string, unknown>[] = [];
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove();
  localStorage.clear(); delete window.__DEVVY_HOST__; delete window.acquireVsCodeApi; posted.length = 0;
  vi.restoreAllMocks(); vi.resetModules();
});

const appTabs = [{ id: 'a1', toolId: 'base64', values: {} }, { id: 'a2', toolId: 'uuid', values: {} }];

/** Start the app as the extension does for a tool tab, with the full app's tabs already saved. */
async function startToolTab(tool: string, extra: { studio?: string; section?: string } = {}) {
  localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { tabs: appTabs, activeTabId: 'a1', favorites: [] }, version: 1 }));
  window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool, ...extra };
  window.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => { posted.push(m as Record<string, unknown>); } });
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  const { initToolView } = await import('~/platform/hostApp');
  initToolView();
  const { default: App } = await import('~/App');
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
}

describe('one tool in an editor tab (VS Code tool tabs)', () => {
  it('shows only the tool: no icon rail, side panel, tab bar or fullscreen button', async () => {
    await startToolTab('json-formatter');
    expect(host.querySelector('nav[aria-label="Sections"]')).toBeNull();
    expect(host.querySelector('[aria-label="Filter tools"]')).toBeNull();
    expect(host.querySelector('[aria-label^="Close "]')).toBeNull();
    expect(host.querySelector('[aria-label="Fullscreen"]')).toBeNull();
    expect(host.querySelector('h1')?.textContent).toMatch(/JSON/);
    expect(host.querySelector('[aria-label="Settings"]')).not.toBeNull();
    const { useStore } = await import('~/state/store');
    expect(useStore.getState().tabs.map((t) => t.toolId)).toEqual(['json-tools']);
  });

  it('keeps the full app\'s saved tabs, and its own tab apart', async () => {
    await startToolTab('json-formatter');
    const { useStore } = await import('~/state/store');
    useStore.getState().toggleFavorite('json-formatter');
    const saved = JSON.parse(localStorage.getItem('devvy-studio-v2')!).state;
    expect(saved.tabs).toEqual(appTabs);
    expect(saved.favorites).toEqual(['json-formatter']);
    const own = JSON.parse(localStorage.getItem('devvy:panel:tabs:json-tools')!);
    expect(own.tabs.map((t: { toolId: string }) => t.toolId)).toEqual(['json-tools']);
  });

  it('sends another tool to the editor instead of opening it here', async () => {
    await startToolTab('json-formatter');
    const { useStore } = await import('~/state/store');
    useStore.getState().openEntry('base64');
    expect(useStore.getState().tabs.map((t) => t.toolId)).toEqual(['json-tools']);
    expect(posted.some((m) => m.type === 'request' && m.method === 'openTool' && (m.params as { slug: string }).slug === 'base64')).toBe(true);
  });

  it('shows Settings with variables, connections and cloud accounts as its sections', async () => {
    await startToolTab('@settings');
    const nav = host.querySelector('nav[aria-label="Settings"]')!;
    expect([...nav.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['General', 'Variables', 'Connections', 'Cloud accounts', 'My tools', 'Tool access']);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('General');
    expect(host.textContent).not.toMatch(/Reset workspace/);
    expect(host.textContent).not.toMatch(/Environments and variables/);
  });

  it('opens on the section asked for, and switches when the editor asks for another', async () => {
    await startToolTab('@settings/variables');
    const current = () => host.querySelector('nav[aria-label="Settings"] [aria-current="page"]')?.textContent;
    expect(current()).toBe('Variables');
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'open', slug: '@settings/cloud' } })); await new Promise((r) => setTimeout(r, 20)); });
    expect(current()).toBe('Cloud accounts');
  });

  it('opens the variables section for a tab saved as the older variables page', async () => {
    await startToolTab('@variables');
    expect(host.querySelector('nav[aria-label="Settings"] [aria-current="page"]')?.textContent).toBe('Variables');
  });

  it('sends a change to the shared state to the other tabs, and takes theirs', async () => {
    await startToolTab('json-formatter');
    const { useStore } = await import('~/state/store');
    useStore.getState().saveEnvs([{ id: 'default', name: 'Default', vars: [{ key: 'host', value: 'a' }] }], 'default');
    const out = posted.filter((m) => m.type === 'shared');
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0].value as string).state.envs[0].vars[0].key).toBe('host');
    // Another tab changed the variables: this one takes them and keeps its own tab.
    const other = JSON.parse(out[0].value as string);
    other.state.tabs = [];
    other.state.envs = [{ id: 'default', name: 'Default', vars: [{ key: 'host', value: 'b' }] }];
    const theirs = JSON.stringify(other);
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'shared', name: 'devvy-studio-v2', value: theirs } })); await new Promise((r) => setTimeout(r, 50)); });
    expect(useStore.getState().envs[0].vars[0].value).toBe('b');
    expect(useStore.getState().tabs.map((t) => t.toolId)).toEqual(['json-tools']);
    expect(posted.filter((m) => m.type === 'shared')).toHaveLength(1);
  });
});

/** The JetBrains plugin opens a search result or a tree row in its studio's tab, where its breadcrumb says. */
describe('a studio in an editor tab (JetBrains)', () => {
  it('opens the studio on the section and item asked for, and says where it is', async () => {
    await startToolTab('json-diff', { studio: 'json', section: 'compare' });
    const { useStore } = await import('~/state/store');
    const tabs = useStore.getState().tabs;
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toMatchObject({ studio: 'json', section: 'compare', toolId: 'diff-tool', entry: 'json-diff' });
    const bar = host.querySelector('[data-testid="studio-bar"]')!;
    expect(bar.getAttribute('data-studio')).toBe('json');
    expect(bar.querySelector('[aria-selected="true"][data-section]')?.getAttribute('data-section')).toBe('compare');
    expect(bar.querySelector('[aria-selected="true"][data-item]')?.getAttribute('data-item')).toBe('json-diff');
    expect(host.querySelector('[data-testid="tool-breadcrumb"]')?.textContent).toBe('Data › JSON Studio › Compare');
    // Its own saved tab, apart from the full app's and from the screen's own tab.
    expect(JSON.parse(localStorage.getItem('devvy:panel:tabs:studio:json')!).tabs[0].studio).toBe('json');
  });

  it('switches to another screen of the studio in place, and sends any other tool to the editor', async () => {
    await startToolTab('json-diff', { studio: 'json', section: 'compare' });
    const { useStore } = await import('~/state/store');
    await act(async () => { useStore.getState().openEntry('json-formatter', { studio: 'json', section: 'format' }); });
    expect(useStore.getState().tabs).toHaveLength(1);
    expect(useStore.getState().tabs[0]).toMatchObject({ studio: 'json', section: 'format', toolId: 'json-tools' });
    expect(posted.some((m) => m.type === 'request' && m.method === 'openTool')).toBe(false);
    act(() => { useStore.getState().openEntry('base64'); });
    expect(useStore.getState().tabs.map((t) => t.toolId)).toEqual(['json-tools']);
    expect(posted.some((m) => m.type === 'request' && m.method === 'openTool' && (m.params as { slug: string }).slug === 'base64')).toBe(true);
  });

  it('goes to the section the editor asks for in an open studio tab', async () => {
    await startToolTab('json-formatter', { studio: 'json', section: 'format' });
    const { useStore } = await import('~/state/store');
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'open', slug: 'json-diff', studio: 'json', section: 'compare' } })); await new Promise((r) => setTimeout(r, 20)); });
    expect(useStore.getState().tabs).toHaveLength(1);
    expect(useStore.getState().tabs[0]).toMatchObject({ studio: 'json', section: 'compare', entry: 'json-diff' });
  });

  it('a plain tool tab still shows no studio', async () => {
    await startToolTab('json-diff');
    expect(host.querySelector('[data-testid="studio-bar"]')).toBeNull();
  });
});

describe('settings sections that are tools', () => {
  it('resolves an alias to its screen, so turning the screen off turns the section off', async () => {
    const { guardedTool } = await import('./SingleTool');
    expect(guardedTool('cloud-connections')?.id).toBe('cloud-files');
    expect(guardedTool('devvy-connections')?.id).toBe('devvy-connections');
    expect(guardedTool('no-such-tool')).toBeUndefined();
  });
});
