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
async function startToolTab(tool: string) {
  localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { tabs: appTabs, activeTabId: 'a1', favorites: [] }, version: 1 }));
  window.__DEVVY_HOST__ = { kind: 'vscode', view: 'tool', tool };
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

  it('shows the settings page', async () => {
    await startToolTab('@settings');
    expect(host.textContent).toMatch(/Settings/);
    expect(host.textContent).toMatch(/Environments and variables/);
    expect(host.textContent).not.toMatch(/Reset workspace/);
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
