/**
 * Two-level grouping in a company edition (edition.json `functions`, editions/example): the tools
 * list's function switcher and Function ▸ Category ▸ Studio tree, one definition shown under several
 * functions, the remembered function, search with function badges, and the breadcrumb on the
 * tool's page.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { loadEdition } from '../../scripts/edition.mjs';
import { getTool, setEditionCatalogue } from '~/core/registry';
import { setEditionForTests, type EditionPayload } from '~/platform/edition';
import { installEditionTools } from '~/platform/editionTools';
import { functionTree } from '~/platform/editionFunctions';
import { tabStudio, useStore } from '~/state/store';
import { groupIntoStudios, ownerOf } from '~/core/nav';
import { ToolFrame } from '~/workbench/ToolFrame';
import { ToolsPane, pickFunction } from './ToolsPane';
import { FunctionBadges } from './Palette';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  const p = loadEdition('example').payload as EditionPayload;
  setEditionForTests(p); installEditionTools(p);
  useStore.setState({ groupBy: 'category', myTeam: null, myIndustry: null, expanded: [], focus: [], treeFocus: false, favorites: [], tabs: [], activeTabId: null, editionFunction: '' });
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); setEditionForTests(null); setEditionCatalogue(); localStorage.clear(); });

async function render(node: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>); });
  return host;
}
const list = () => host.querySelector('[data-testid="tools-list"]')!;
/** Folder headers' names, in order. */
const folders = (el: Element = list()) => [...el.querySelectorAll('button[aria-expanded] span.text-left')].map((x) => x.textContent);
const toolRows = (name: string) => [...list().querySelectorAll('.group button span.truncate')].filter((x) => x.textContent === name);
/** The row a screen shows as: its studio's, or its own name when its studio shows that one screen. */
const rowOf = (id: string) => { const v = groupIntoStudios([getTool(id)!]).studios[0]; return v.single ? v.single.tool.name : v.studio.name; };
const folder = (name: string, el: Element = list()) => [...el.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].find((b) => b.querySelector('span.text-left')?.textContent === name)!;

describe('tools list with business functions', () => {
  it('shows a function switcher instead of Group by, and every function as a folder', async () => {
    await render(<ToolsPane />);
    expect(host.querySelector('[data-testid="function-switch"]')).toBeTruthy();
    expect(host.querySelector('[aria-label="Group tools by"]')).toBeNull();
    expect(host.querySelector('[data-testid="function-switch"]')!.textContent).toContain('All functions');
    expect(folders()).toEqual(['Engineering', 'Networking', 'Product & Design', 'People & HR', 'Finance & Ops', 'Everyday use']);
  });

  it('lists one tool under two functions: two rows, one definition', async () => {
    useStore.setState({ expanded: ['fn:engineering', 'fn:engineering/developer', 'fn:networking', 'fn:networking/developer'] });
    await render(<ToolsPane />);
    const name = rowOf('network-calc');
    expect(toolRows(name)).toHaveLength(2);
    expect(functionTree().filter((f) => f.categories.some((c) => c.tools.includes(getTool('network-calc')!)))).toHaveLength(2);
    // Opening it from Networking keeps that on its tab.
    act(() => (toolRows(name)[1].closest('button') as HTMLButtonElement).click());
    const studio = ownerOf('network-calc')!.id;
    const tab = useStore.getState().tabs.at(-1)!;
    expect(tabStudio(tab)).toBe(studio);
    expect(tab).toMatchObject({ via: 'networking' });
    act(() => (toolRows(name)[0].closest('button') as HTMLButtonElement).click());
    expect(tabStudio(useStore.getState().tabs.at(-1)!)).toBe(studio);
    expect(useStore.getState().tabs.at(-1)).toMatchObject({ via: 'engineering' });
  });

  it('switches to one function (pinned first, then its categories) and remembers it', async () => {
    await render(<ToolsPane />);
    act(() => pickFunction('people', functionTree()));
    expect(useStore.getState().editionFunction).toBe('people');
    // Its first category opens the first time.
    expect(useStore.getState().expanded).toContain('fn:people/office');
    expect(folders()).toEqual(['Spreadsheets', 'PDF', 'Business']);
    expect(host.querySelector('[data-testid="fn-pinned-people"]')!.textContent).toContain(getTool('payroll')!.name);
    expect(toolRows(rowOf('word-tools'))).toHaveLength(1);
    // Saved with the rest of the app's state.
    expect(JSON.parse(localStorage.getItem('devvy-studio-v2')!).state.editionFunction).toBe('people');
    act(() => folder('PDF').click());
    expect(useStore.getState().expanded).toContain('fn:people/pdf');
    // Back to all of them.
    act(() => pickFunction('', functionTree()));
    expect(folders()).toContain('Networking');
  });

  it('shows every function when the remembered one is gone', async () => {
    useStore.setState({ editionFunction: 'renamed-since' });
    await render(<ToolsPane />);
    expect(folders()[0]).toBe('Engineering');
    expect(host.querySelector('[data-testid="function-switch"]')!.textContent).toContain('All functions');
  });

  it('searches every tool, whatever the function, with its functions as the hint', async () => {
    useStore.setState({ editionFunction: 'people' });
    await render(<ToolsPane />);
    const input = host.querySelector('input[aria-label="Filter tools"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => { setter.call(input, 'network calculators'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    const row = toolRows(getTool('network-calc')!.name)[0].closest('.group')!;
    expect(row.querySelector('[data-hint]')!.textContent).toBe('Engineering +1');
    act(() => (row.querySelector('button') as HTMLButtonElement).click());
    expect(useStore.getState().tabs.at(-1)).toMatchObject({ toolId: 'network-calc', via: 'engineering' });
  });
});

describe('palette badges and breadcrumbs', () => {
  it('badges a result with its functions, the current one first', async () => {
    await render(<><FunctionBadges toolId="network-calc" current="networking" /><FunctionBadges toolId="tidy-lines" current="" /></>);
    const badges = [...host.querySelectorAll('[data-testid="function-badges"]')].map((b) => [...b.children].map((x) => x.textContent));
    expect(badges[0]).toEqual(['Networking', 'Engineering']);
    expect(badges[1]).toEqual(['Engineering', 'Everyday use']);
  });

  it('shows Function › Category for the function the tool was opened from, and goes back to it', async () => {
    useStore.setState({ tabs: [{ id: 't1', toolId: 'network-calc', via: 'networking', values: {} }], activeTabId: 't1' });
    const tool = getTool('network-calc')!;
    await render(<ToolFrame tool={tool} favSlug={tool.id}><div /></ToolFrame>);
    const crumb = host.querySelector('[data-testid="tool-breadcrumb"]')!;
    expect(crumb.textContent).toBe('Networking›Developer');
    act(() => crumb.querySelector('button')!.click());
    expect(useStore.getState()).toMatchObject({ editionFunction: 'networking', pane: 'tools', sidebarOpen: true });
    expect(useStore.getState().expanded).toContain('fn:networking/developer');
  });

  it('keeps the plain category eyebrow without functions', async () => {
    setEditionForTests(null); setEditionCatalogue();
    const tool = getTool('network-calc')!;
    await render(<ToolFrame tool={tool} favSlug={tool.id}><div /></ToolFrame>);
    expect(host.querySelector('[data-testid="tool-breadcrumb"]')).toBeNull();
    expect(host.querySelector('.eyebrow')!.textContent).toBe('Developer');
  });
});
