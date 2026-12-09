import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ToolViewProps } from '~/core/types';
import { getTool } from '~/core/registry';
import { useStore } from '~/state/store';
import { currentScreenState, publishScreenState, resetScreenStates, screenStart, seedScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { readSeed, tabSeed } from '~/platform/hostApp';
import { saveBlock, savedItemOf, screenForItem, SCREEN_FORMAT, tabFromItem, tabSaveData } from './tabs';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 60000 });

vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
  Handle: () => <div />,
}));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as any;
});

let root: Root | null = null, host: HTMLDivElement | null = null;
const unmount = () => { act(() => root?.unmount()); host?.remove(); root = null; host = null; };
afterEach(() => { unmount(); localStorage.clear(); resetScreenStates(); vi.unstubAllGlobals(); });

async function mount(toolId: string, tabId: string) {
  unmount();
  const View = (await getTool(toolId)!.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  return host;
}
const input = (el: HTMLElement, sel: string) => el.querySelector(sel) as HTMLInputElement;
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
const button = (el: HTMLElement, label: string) => {
  const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`No button "${label}"`);
  return b as HTMLButtonElement;
};
const click = (el: HTMLElement, label: string) => act(() => { button(el, label).click(); });

/** Save tab `from` of `toolId`, forget everything on the device, and open the saved item in a new tab. */
async function saveAndReopen(toolId: string, from: string) {
  const data = tabSaveData({ id: from, toolId, values: {} })!;
  expect(data).toBeTruthy();
  expect(data.tool_data).toMatchObject({ format: SCREEN_FORMAT, version: 1 });
  // Saved items travel as JSON.
  const item = JSON.parse(JSON.stringify({ id: `item-${toolId}`, name: 'Saved', tool_id: data.tool_id, tool_data: data.tool_data, collection_id: 'c', folder_id: null }));
  unmount();
  localStorage.clear();
  expect(screenForItem(item.tool_id)).toBe(toolId);
  const made = tabFromItem(item, `${from}-reopened`)!;
  expect(made.tab).toMatchObject({ toolId, title: 'Saved' });
  seedScreenState(made.tab.id, made.screen);
  expect(savedItemOf(made.tab.id)).toBe(item.id);
  return { el: await mount(toolId, made.tab.id), data };
}

describe('screens of their own save their state to a collection', () => {
  it('the four wired screens can be saved; a screen that does not publish its state still says why', () => {
    for (const id of ['mock-api', 'cron-studio', 'calculator', 'clocks']) expect(saveBlock(id), id).toBeUndefined();
    const other = ['sound', 'qr-scanner', 'regex'].map(getTool).find((t) => t?.view && !t.savesState);
    if (other) expect(saveBlock(other.id)).toMatch(/keeps its state inside its own screen/);
  });

  it('leaves secrets out of what is saved and copied, and keeps them in the tab', () => {
    publishScreenState('s1', { a: 1, [SCREEN_SECRET_KEY]: { token: 'tok' } });
    expect(currentScreenState('s1')).toEqual({ a: 1 });
    expect(screenStart('s1')).toMatchObject({ [SCREEN_SECRET_KEY]: { token: 'tok' } });
    const data = tabSaveData({ id: 's1', toolId: 'cron-studio', values: {} })!;
    expect(JSON.stringify(data)).not.toContain('tok');
    // Duplicate Tab in the editor: the copy starts from the same state, without the secret.
    const seed = tabSeed({ id: 's1', toolId: 'cron-studio', values: {} }, null, 's2', currentScreenState('s1'));
    expect(readSeed(JSON.parse(JSON.stringify(seed)), 'cron-studio')?.screen).toEqual({ a: 1 });
  });

  it('forgets the state of a closed tab', () => {
    useStore.setState({ tabs: [{ id: 'open', toolId: 'cron-studio', values: {} }, { id: 'gone', toolId: 'cron-studio', values: {} }] });
    publishScreenState('open', { x: 1 });
    seedScreenState('gone', { y: 1 });
    useStore.setState({ tabs: [{ id: 'open', toolId: 'cron-studio', values: {} }] });
    expect(screenStart('open')).toEqual({ x: 1 });
    expect(screenStart('gone')).toBeUndefined();
    useStore.setState({ tabs: [] });
  });

  it('Cron Helper: the expression, syntax, zone and number of runs', async () => {
    const el = await mount('cron-studio', 'cron1');
    type(input(el, 'input[aria-label="Cron expression"]'), '0 9 * * 1');
    const { el: again, data } = await saveAndReopen('cron-studio', 'cron1');
    expect((data.tool_data as any).state).toMatchObject({ expr: '0 9 * * 1' });
    expect(input(again, 'input[aria-label="Cron expression"]').value).toBe('0 9 * * 1');
  });

  it('Calculator: the entry line, angle unit, history and variables', async () => {
    const el = await mount('calculator', 'calc1');
    const entry = () => input(host!, 'input[aria-label="Expression"]');
    type(entry(), 'rate = 0.07');
    act(() => { entry().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    type(entry(), 'rate * 100');
    click(el, 'Radians');
    const { el: again, data } = await saveAndReopen('calculator', 'calc1');
    expect((data.tool_data as any).state).toMatchObject({ expr: 'rate * 100', degrees: false, vars: [{ name: 'rate', value: '0.07' }] });
    expect(entry().value).toBe('rate * 100');
    expect(again.textContent).toContain('rate = 0.07');
    expect(button(again, 'Radians').getAttribute('aria-selected')).toBe('true');
    // The variable is back: the preview of the entry line uses it.
    expect(again.textContent).toContain('= 7');
  });

  it('Clocks and Timers: the clock on show and its settings', async () => {
    const el = await mount('clocks', 'clk1');
    click(el, 'Timer');
    type(input(el, 'input[placeholder="Tea, laundry, stand-up"]'), 'Tea');
    click(el, 'Metronome');
    type(input(el, 'input[aria-label="Tempo"]'), '144');
    const { el: again, data } = await saveAndReopen('clocks', 'clk1');
    expect((data.tool_data as any).state).toMatchObject({ view: 'metronome', timerLabel: 'Tea', bpm: 144 });
    expect(input(again, 'input[aria-label="Tempo"]').value).toBe('144');
    click(again, 'Timer');
    expect(input(again, 'input[placeholder="Tea, laundry, stand-up"]').value).toBe('Tea');
  });

  it('Mock API: the open mocks, and the one on show as a draft where they do not exist', async () => {
    useStore.setState({ backendUp: false });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    const el = await mount('mock-api', 'mock1');
    click(el, 'Start from an example');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    click(el, 'Settings');
    type(input(el, 'input[aria-label="Mock name"]'), 'Shop API');
    const { el: again, data } = await saveAndReopen('mock-api', 'mock1');
    const state = (data.tool_data as any).state;
    expect(state.version).toBe(2);
    expect(state.open).toHaveLength(1);
    expect(state.mock).toMatchObject({ name: 'Shop API', where: 'hosted', env: { COMPANY: 'Acme' } });
    expect(state.mock.routes.map((r: any) => `${r.method} ${r.path} ${r.responses.length}`)).toEqual(['GET /users 1', 'GET /users/:id 2', 'POST /users 1', 'DELETE /users/:id 1']);
    // Older versions of the app read endpoints.
    expect(state.mock.endpoints.map((e: any) => `${e.method} ${e.path}`)).toEqual(['GET /users', 'GET /users/:id', 'POST /users', 'DELETE /users/:id']);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect([...again.querySelectorAll('[data-testid="mock-tab"]')].map((t) => t.textContent)).toEqual(['Shop API']);
    expect(again.textContent).toContain('Not published yet');
    expect([...again.querySelectorAll('[data-testid="mock-route"]')]).toHaveLength(4);
    useStore.setState({ backendUp: null });
  });

  it('Mock API: an item saved by the previous version opens', async () => {
    useStore.setState({ backendUp: false });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    seedScreenState('old1', { mock: { name: 'Old', where: 'local', enabled: true, endpoints: [{ method: 'GET', path: '/a/:id', status: 200, content_type: 'json', headers: {}, body: '{}', delay_ms: 0, note: '' }] } });
    const el = await mount('mock-api', 'old1');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect([...el.querySelectorAll('[data-testid="mock-tab"]')].map((t) => t.textContent)).toEqual(['Old']);
    expect(input(el, 'input[aria-label="Path"]').value).toBe('/a/:id');
    useStore.setState({ backendUp: null });
  });
});
