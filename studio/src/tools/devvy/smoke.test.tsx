/**
 * Mount smoke test for the carried-over devvy v1 screens: every view module loads and its
 * component mounts in jsdom without throwing. Monaco, charts and the network are stubbed;
 * this does not replace checking the screens in a browser.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement, Component, type ComponentType, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ToolViewProps } from '~/core/types';
import office from './office';
import api from './api';
import devops from './devops';
import data from './data';
import others from './others';

// The store only needs the registry to open tabs; stub it so this test does not load every other tool.
vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', defaultValue: p.value ?? '' });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('echarts-for-react', () => ({ default: () => createElement('div', { 'data-testid': 'chart' }) }));
vi.mock('axios', () => {
  const reply = () => Promise.resolve({ data: {}, status: 200, statusText: 'OK', headers: {} });
  const ax: any = vi.fn(reply);
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'request']) ax[m] = vi.fn(reply);
  ax.interceptors = { request: { use: vi.fn() }, response: { use: vi.fn() } };
  ax.isAxiosError = () => false;
  ax.isCancel = () => false;
  ax.create = () => ax;
  return { default: ax };
});

const screens = [...office, ...api, ...devops, ...data, ...others];
// Each view: a screen's own, or each mode of a screen whose modes are views (JSON Path, Data Generator).
const views = screens.flatMap((s) => s.view ? [[s.id, s.view] as const] : (s.modes ?? []).filter((m) => m.view).map((m) => [m.id, m.view!] as const));

class Catch extends Component<{ children: ReactNode; onError: (e: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { this.props.onError(e); }
  render() { return this.state.failed ? null : this.props.children; }
}

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).Worker = class { onmessage = null; postMessage() {} terminate() {} };
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
  URL.createObjectURL ??= () => 'blob:stub';
  URL.revokeObjectURL ??= () => {};
  // A stand-in for the spreadsheet engine, so SheetVue does not try to download it.
  (window as any).luckysheet = { create: vi.fn(), destroy: vi.fn(), resize: vi.fn(), getAllSheets: () => [], getSheet: () => ({ data: [] }) };
});

afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; host = null;
  localStorage.clear();
});

describe('devvy v1 screens mount', () => {
  it.each(views)('%s', async (id, view) => {
    const View = (await view()).default as ComponentType<ToolViewProps>;
    const errors: Error[] = [];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(Catch, { onError: (e) => errors.push(e), children: createElement(View, { tabId: `t-${id}`, fullscreen: false }) }));
    });
    // Let mount effects (config loading, first requests) settle.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    consoleError.mockRestore();
    expect(errors.map((e) => e.message)).toEqual([]);
    expect(host.querySelector('.devvy-legacy')).not.toBeNull();
    expect(host.querySelector('.devvy-legacy')!.textContent!.length + host.querySelectorAll('input,textarea,button').length).toBeGreaterThan(0);
  }, 30_000);
});
