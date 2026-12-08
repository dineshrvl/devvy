/**
 * Swagger Payload Builder mounted in jsdom: the cURL tab fills {{baseUrl}} and {{token}} in from
 * the active environment's variables and names the ones that are not defined.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import type { ToolViewProps } from '~/core/types';
import { useStore } from '~/state/store';
import api from './api';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', readOnly: true, value: p.value ?? '' });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
const wait = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
const setVars = (vars: { key: string; value: string; secret?: boolean }[]) => act(async () => { useStore.setState({ envs: [{ id: 'default', name: 'Default', vars }], activeEnvId: 'default' }); });
const curl = () => [...host!.querySelectorAll('textarea')].map((t) => t.value).find((v) => v.startsWith('curl '))!;
const findOp = () => [...host!.querySelectorAll('button')].find((b) => /^POST/.test(b.textContent ?? '') && /\/books/.test(b.textContent ?? ''));
const info = () => host!.querySelector('[data-testid="curl-vars"]')!.textContent ?? '';

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(async () => {
  localStorage.clear();
  useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: [] }], activeEnvId: 'default' });
  const View = (await api.find((s) => s.id === 'swagger-payload-builder')!.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root!.render(createElement(TooltipP.Provider, null, createElement(View, { tabId: 't-swagger', fullscreen: false }))); });
  for (let i = 0; i < 40 && !findOp(); i++) await wait(50);
  // the sample's POST /books needs a bearer token
  await act(async () => { findOp()!.click(); });
  await act(async () => { button('cURL').click(); });
  await wait();
});
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; });

describe('Swagger Payload Builder: cURL', () => {
  it('names the placeholders that are not defined', () => {
    expect(curl()).toContain("'{{baseUrl}}/books'");
    expect(curl()).toContain('Bearer {{token}}');
    expect(info()).toContain('Not defined in the active environment');
    expect(info()).toContain('{{baseUrl}}');
    expect(info()).toContain('{{token}}');
  });
  it('fills them in from the variables and stops listing them', async () => {
    await setVars([{ key: 'baseUrl', value: 'https://staging.example.test/v1' }]);
    expect(curl()).toContain("'https://staging.example.test/v1/books'");
    expect(curl()).toContain('Bearer {{token}}');
    expect(info()).toContain('Not defined in the active environment');
    expect(info()).not.toContain('{{baseUrl}}');
    await setVars([{ key: 'baseUrl', value: 'https://staging.example.test/v1' }, { key: 'token', value: 'tok-123' }]);
    expect(curl()).toContain("-H 'Authorization: Bearer tok-123'");
    expect(curl()).not.toContain('{{');
    expect(info()).not.toContain('Not defined');
    expect(info()).toContain('Filled in from the active environment');
  });
  it('keeps a secret variable out of the command until asked', async () => {
    await setVars([{ key: 'baseUrl', value: 'https://api.test' }, { key: 'token', value: 'hunter2', secret: true }]);
    expect(curl()).toContain('Bearer {{token}}');
    expect(host!.textContent).not.toContain('hunter2');
    expect(info()).toContain('Secret variables, not written into the command');
    expect(info()).not.toContain('Not defined');
    const sw = host!.querySelector('[data-testid="curl-vars"] [role="switch"]') as HTMLElement;
    await act(async () => { sw.click(); });
    expect(curl()).toContain("-H 'Authorization: Bearer hunter2'");
  });
  it('scrolls its view tabs instead of drawing them over the copy and download buttons', () => {
    const views = host!.querySelector('[data-testid="swagger-views"]')!;
    expect(views.className).toContain('overflow-x-auto');
    expect(views.textContent).toContain('Response example');
  });
});
