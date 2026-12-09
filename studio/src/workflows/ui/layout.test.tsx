/**
 * One list of workflows, never two: in the full app the sidebar's Workflows pane lists them and the
 * Workflows screen shows only the editor; in a single-tool view (a VS Code tool tab, no sidebar) the
 * screen lists them itself. Every action on the list stays reachable from the one that is shown.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { useStore } from '~/state/store';
import { useWorkflows } from '../store';
import { useMemoryStorage } from '../storage';
import { fromTemplate, TEMPLATES } from '../templates';
import WorkflowsView from './WorkflowsView';
import { WorkflowsPane } from './Pane';
import { ContentPane } from '~/shell/Shell';

const host = vi.hoisted(() => ({ single: false }));
vi.mock('~/platform/host', async (orig) => {
  const real = await orig<typeof import('~/platform/host')>();
  return { ...real, isSingleToolView: () => host.single };
});
vi.mock('~/workbench/CodeEditor', () => ({ default: (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', readOnly: true, value: p.value ?? '' }) }));
vi.mock('~/platform/api', async (orig) => {
  const real = await orig<typeof import('~/platform/api')>();
  const down = async () => { throw new real.BackendDown(); };
  return { ...real, api: { base: 'http://offline.test', json: down, blob: down, form: down, health: async () => false } };
});

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as any).DOMMatrixReadOnly ??= class { m22 = 1; constructor() {} };
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => {};
});

let root: Root, el: HTMLDivElement;
beforeEach(() => {
  host.single = false;
  useMemoryStorage();
  useWorkflows.setState({ list: [], loaded: false, openRequest: null, shown: null });
  useStore.setState({ tabs: [], activeTabId: null, pane: 'tools', sidebarOpen: true });
  localStorage.clear();
  el = document.createElement('div');
  el.style.height = '800px';
  document.body.appendChild(el);
  root = createRoot(el);
});
afterEach(async () => { await act(async () => root.unmount()); el.remove(); document.body.innerHTML = ''; });

const mount = async (node: React.ReactElement) => { await act(async () => { root.render(createElement(TooltipP.Provider, null, node)); }); await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
const button = (text: string | RegExp) => [...document.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text || b.getAttribute('aria-label') === text : text.test(b.textContent ?? ''))) as HTMLButtonElement | undefined;
const until = async (fn: () => boolean, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await act(async () => { await new Promise((r) => setTimeout(r, 25)); }); } };
const lists = () => document.querySelectorAll('[data-testid="workflow-list"]').length;
const filters = () => document.querySelectorAll('[aria-label="Filter workflows"]').length;

/** The app's left side as App.tsx lays it out, with the Workflows screen next to it. */
const app = (tabId = 't1') => createElement('div', { style: { display: 'flex' } },
  createElement(ContentPane, { variables: null, myTools: null, collections: null }),
  createElement(WorkflowsView, { tabId, fullscreen: false }));

describe('Workflows layout', () => {
  it('shows one list of workflows in the full app: the sidebar pane, not a second one inside the screen', async () => {
    const wf = fromTemplate(TEMPLATES.find((t) => t.id === 'emails-unique')!);
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    useStore.setState({ pane: 'workflows', sidebarOpen: true, tabs: [{ id: 't1', toolId: 'workflows', values: {} }], activeTabId: 't1' });
    await mount(app());
    await until(() => !!document.querySelector('[data-testid="workflow-editor"]'));
    expect(lists()).toBe(1);
    expect(filters()).toBe(1);
    expect(document.querySelector('aside [data-testid="workflow-list"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="workflow-editor"]')!.closest('aside')).toBeNull();
    // The sidebar marks the workflow the screen shows; with the pane open there is nothing to show.
    expect(useWorkflows.getState().shown).toBe(wf.id);
    expect(document.querySelector('aside [aria-current="true"]')?.textContent).toContain(wf.name);
    expect(button('Show workflows')).toBeUndefined();
  });

  it('"Show workflows" on the screen opens the sidebar\'s Workflows pane when it is closed or on another pane', async () => {
    const wf = fromTemplate(TEMPLATES[0]);
    useWorkflows.setState({ list: [wf], loaded: true });
    localStorage.setItem('devvy:workflows:last', wf.id);
    useStore.setState({ pane: 'tools', sidebarOpen: false, tabs: [{ id: 't1', toolId: 'workflows', values: {} }], activeTabId: 't1' });
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    expect(lists()).toBe(0);
    await act(async () => button('Show workflows')!.click());
    expect(useStore.getState()).toMatchObject({ pane: 'workflows', sidebarOpen: true });
    expect(button('Show workflows')).toBeUndefined();
  });

  it('the start page\'s Show workflows opens the sidebar pane too', async () => {
    useWorkflows.setState({ list: [], loaded: true });
    useStore.setState({ pane: 'recent', sidebarOpen: true });
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    expect(document.querySelector('[data-testid="workflows-start"]')).toBeTruthy();
    expect(lists()).toBe(0);
    await act(async () => button('Show workflows')!.click());
    expect(useStore.getState().pane).toBe('workflows');
  });

  it('opening a workflow from the sidebar shows it in the screen', async () => {
    const a = fromTemplate(TEMPLATES[0]);
    const b = fromTemplate(TEMPLATES[1]);
    useWorkflows.setState({ list: [a, b], loaded: true });
    localStorage.setItem('devvy:workflows:last', a.id);
    useStore.setState({ pane: 'workflows', sidebarOpen: true });
    useStore.getState().openEntry('workflows');
    await mount(app(useStore.getState().activeTabId!));
    await act(async () => button(new RegExp(b.name))!.click());
    await until(() => (document.querySelector('[data-testid="workflow-editor"] [aria-label="Workflow name"]') as HTMLInputElement | null)?.value === b.name);
    expect(useWorkflows.getState().shown).toBe(b.id);
    expect(useStore.getState().tabs.filter((t) => t.toolId === 'workflows')).toHaveLength(1);
  });

  it('in a single-tool view (VS Code tool tab) the screen has the list itself, once, and can hide it', async () => {
    host.single = true;
    const wf = fromTemplate(TEMPLATES[0]);
    useWorkflows.setState({ list: [wf], loaded: true });
    await mount(createElement(WorkflowsView, { tabId: 't1', fullscreen: false }));
    expect(lists()).toBe(1);
    expect(document.querySelector('[role="complementary"][aria-label="Workflows"]')).toBeTruthy();
    await act(async () => button(new RegExp(wf.name))!.click());
    await until(() => !!document.querySelector('[data-testid="workflow-editor"]'));
    await act(async () => button('Hide list')!.click());
    expect(lists()).toBe(0);
    await act(async () => button('Show workflows')!.click());
    expect(lists()).toBe(1);
    // It never touches the (absent) sidebar.
    expect(useStore.getState().pane).toBe('tools');
  });
});

describe('Workflows pane actions', () => {
  it('creates, renames, duplicates and deletes workflows, and offers the templates', async () => {
    useWorkflows.setState({ list: [], loaded: true });
    await mount(createElement(WorkflowsPane));
    // No workflow yet: the templates are open.
    const tpl = TEMPLATES[0];
    await act(async () => button(tpl.name)!.click());
    expect(useWorkflows.getState().list).toHaveLength(1);
    expect(useWorkflows.getState().openRequest?.id).toBe(useWorkflows.getState().list[0].id);
    expect(useStore.getState().tabs.some((t) => t.toolId === 'workflows')).toBe(true);

    await act(async () => button('New workflow')!.click());
    expect(useWorkflows.getState().list).toHaveLength(2);

    const first = useWorkflows.getState().list.find((w) => w.name === tpl.name)!;
    const row = () => [...document.querySelectorAll('[data-testid="workflow-list"] .group')].find((r) => r.textContent?.includes(first.name))!;
    await act(async () => (row().querySelector('[aria-label="Rename"]') as HTMLButtonElement).click());
    const input = document.querySelector('[data-testid="workflow-list"] input[aria-label="Workflow name"]') as HTMLInputElement;
    expect(input.value).toBe(tpl.name);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Renamed one');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      input.blur();
    });
    expect(useWorkflows.getState().list.find((w) => w.id === first.id)!.name).toBe('Renamed one');

    const renamed = () => [...document.querySelectorAll('[data-testid="workflow-list"] .group')].find((r) => r.querySelector('.truncate')?.textContent === 'Renamed one')!;
    await act(async () => (renamed().querySelector('[aria-label="Duplicate"]') as HTMLButtonElement).click());
    await until(() => useWorkflows.getState().list.some((w) => w.name === 'Renamed one copy'));

    await act(async () => (renamed().querySelector('[aria-label="Delete"]') as HTMLButtonElement).click());
    await until(() => !!document.querySelector('[role="alertdialog"]'));
    const del = [...document.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent?.trim() === 'Delete') as HTMLButtonElement;
    await act(async () => del.click());
    await until(() => !useWorkflows.getState().list.some((w) => w.id === first.id));
    expect(useWorkflows.getState().list).toHaveLength(2);
  });
});
