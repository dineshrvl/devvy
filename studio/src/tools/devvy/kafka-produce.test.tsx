/**
 * Kafka Topic Viewer mounted in jsdom against a stand-in REST proxy: Produce must not write to
 * the topic until the user has confirmed a dialog that names the topic.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ToolViewProps } from '~/core/types';
import { CONNECTION_KEYS, writeConnections } from '@/lib/connections';
import devops from './devops';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', defaultValue: p.value ?? '' });
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});

const PROXY = 'http://kafka-proxy.test:8082';
let root: Root | null = null;
let host: HTMLElement | null = null;
let requests: { method: string; url: string; body?: string }[] = [];
const wait = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const button = (match: (b: HTMLButtonElement) => boolean) => [...document.querySelectorAll('button')].find(match as any) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(); };
const produced = () => requests.filter((r) => r.method === 'POST' && /\/topics\/orders$/.test(r.url));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
beforeEach(() => {
  localStorage.clear();
  requests = [];
  writeConnections(CONNECTION_KEYS.kafka, [{ id: 'k1', name: 'prod-cluster', apiUrl: PROXY, token: '' }]);
  vi.stubGlobal('fetch', vi.fn(async (input: any, init: any = {}) => {
    const url = String(input);
    // The backend proxy is "not running": requests then go straight to the REST proxy.
    if (!url.startsWith(PROXY)) throw new TypeError('Failed to fetch');
    const method = init.method ?? 'GET';
    requests.push({ method, url, body: typeof init.body === 'string' ? init.body : undefined });
    const path = url.slice(PROXY.length);
    if (path === '/v3/clusters') return json({ data: [] });
    if (path === '/topics' && method === 'GET') return json(['orders']);
    if (path === '/topics/orders' && method === 'GET') return json({ name: 'orders', configs: {}, partitions: [{ partition: 0, leader: 1, replicas: [{ broker: 1, leader: true, in_sync: true }] }] });
    if (path === '/topics/orders' && method === 'POST') return json({ offsets: [{ partition: 0, offset: 42 }] });
    if (/\/offsets$/.test(path)) return json({ beginning_offset: 0, end_offset: 0 });
    return json({});
  }));
});
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove(); root = null; host = null;
  vi.unstubAllGlobals();
});

async function openProduceForm() {
  const View = (await devops.find((s) => s.id === 'kafka-topic-viewer')!.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId: 't-kafka', fullscreen: false })); });
  await wait(120);
  await click(button((b) => b.textContent?.trim() === 'orders'));
  await wait(120);
  await click(button((b) => b.textContent?.trim() === 'Produce'));
  const send = () => button((b) => /^Produce 1 record to orders/.test(b.textContent?.trim() ?? ''))!;
  expect(send().disabled).toBe(true);
  const value = [...send().parentElement!.querySelectorAll('input')].pop() as HTMLInputElement;
  expect(value).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(value, '{"id":7}');
    value.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait();
  expect(send().disabled).toBe(false);
  await click(send());
}

describe('Kafka Topic Viewer: Produce', () => {
  it('asks first, naming the topic, and writes nothing when the answer is no', async () => {
    await openProduceForm();
    expect(document.body.textContent).toContain('Write 1 record to the topic "orders"?');
    expect(document.body.textContent).toContain('connection: prod-cluster');
    expect(document.body.textContent).toContain('value: {"id":7}');
    expect(produced()).toEqual([]);
    await click(button((b) => b.textContent?.trim() === 'Cancel'));
    await wait(80);
    expect(produced()).toEqual([]);
  });
  it('writes the record only after the confirmation', async () => {
    await openProduceForm();
    expect(produced()).toEqual([]);
    await click(button((b) => b.textContent?.trim() === 'Produce to orders'));
    await wait(120);
    expect(produced()).toHaveLength(1);
    expect(JSON.parse(produced()[0].body!)).toEqual({ records: [{ value: { id: 7 } }] });
  });
});
