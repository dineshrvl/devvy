import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { Tool } from '~/core/types';
import { registerTools } from '~/core/registry';
import { useStore } from '~/state/store';
import { ToolHost } from '~/shell/ToolHost';
import ShareDialog, { outputText, type ShareResultSource } from './ShareDialog';
import { unpackFragment } from '~/platform/shareLink';
import { findSensitive, redactForShare } from '~/platform/shareSensitive';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove();
  document.body.innerHTML = '';
  useStore.setState({ myTeam: null });
  vi.restoreAllMocks();
});

const settle = (ms = 50) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const button = (text: string, within: ParentNode = document) => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const message = () => (document.querySelector('[data-testid="share-message"]') as HTMLTextAreaElement).value;
const link = () => (document.querySelector('[data-testid="share-link"]') as HTMLInputElement).value;
const tool = { id: 'json-tools', name: 'JSON Formatter' };

async function render(props: { getResult?: () => ShareResultSource | null; initial?: 'tool' | 'devvy' | 'result'; withTool?: boolean }) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<Tooltip.Provider><ShareDialog open onOpenChange={() => undefined} tool={props.withTool === false ? undefined : tool} getResult={props.getResult} initial={props.initial} /></Tooltip.Provider>);
  });
  await settle();
}
async function choose(label: string) {
  const tab = [...document.querySelectorAll('[role="tab"]')].find((b) => b.textContent === label) as HTMLButtonElement;
  await act(async () => { tab.click(); });
  await settle();
}

describe('Share dialog', () => {
  it('shares this tool: its page, an editable message, and opens WhatsApp with them', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await render({});
    expect(link()).toBe('https://thedevvy.com/tools/json-tools/');
    expect(message()).toContain("Devvy's free, offline JSON Formatter");
    await act(async () => { button('WhatsApp')!.click(); });
    const u = new URL(open.mock.calls[0][0] as string);
    expect(u.host).toBe('wa.me');
    expect(u.searchParams.get('text')).toContain('https://thedevvy.com/tools/json-tools/');
  });

  it('shares Devvy, or your team’s page when My team is set', async () => {
    useStore.setState({ myTeam: 'marketing' as never });
    await render({ initial: 'devvy' });
    expect(link()).toBe('https://thedevvy.com/teams/marketing/');
    expect(message()).toContain('Marketing');
  });

  it('reads the result only when "A result" is chosen; a small one goes in the message', async () => {
    const getResult = vi.fn(() => ({ slug: 'json-formatter', output: { kind: 'code' as const, value: '{\n  "a": 1\n}' }, input: { src: '{"a":1}' }, opt: {}, hasFiles: false }));
    await render({ getResult });
    expect(getResult).not.toHaveBeenCalled();
    await choose('A result');
    expect(getResult).toHaveBeenCalledTimes(1);
    expect(message()).toContain('{\n  "a": 1\n}');
    expect(document.querySelector('[data-testid="share-sensitive"]')).toBeNull();
  });

  it('warns when the result looks private, and Redact first takes it out', async () => {
    const secret = 'AKIAIOSFODNN7EXAMPLE';
    await render({ getResult: () => ({ slug: 'json-formatter', output: { kind: 'code', value: `{"key": "${secret}", "mail": "alice@example.com"}` }, input: {}, opt: {}, hasFiles: false }) });
    await choose('A result');
    const warn = document.querySelector('[data-testid="share-sensitive"]')!;
    expect(warn.textContent).toMatch(/AWS access key ID/);
    expect(warn.textContent).toMatch(/Email address/);
    await act(async () => { button('Redact first', warn)!.click(); });
    await settle();
    expect(message()).not.toContain(secret);
    expect(message()).not.toContain('alice@example.com');
    expect(document.querySelector('[data-testid="share-sensitive"]')).toBeNull();
  });

  it('a large result: Share as a link packs the input into the fragment, and shows what it holds', async () => {
    const big = JSON.stringify(Array.from({ length: 300 }, (_, i) => ({ id: i, name: `item ${i}` })));
    await render({ getResult: () => ({ slug: 'json-formatter', output: { kind: 'code', value: big }, input: { src: big }, opt: { sort: true }, hasFiles: false }) });
    await choose('A result');
    expect(document.querySelector('[data-testid="share-message"]')).toBeNull();
    await act(async () => { button('Share as a link')!.click(); });
    await settle();
    expect(link().startsWith('https://app.thedevvy.com/open#d=')).toBe(true);
    const back = unpackFragment(link().slice(link().indexOf('#')));
    expect(back).toEqual({ ok: true, payload: { v: 1, t: 'json-formatter', i: { src: big }, o: { sort: true } } });
    expect(document.querySelector('[data-testid="share-link-content"]')!.textContent).toContain('item 299');
  });

  it('too big for a link: says so and offers Save as file', async () => {
    let seed = 7;
    const noise = Array.from({ length: 20_000 }, () => { seed = (seed * 16807) % 2147483647; return String.fromCharCode(33 + (seed % 90)); }).join('');
    await render({ getResult: () => ({ slug: 'json-formatter', output: { kind: 'code', value: noise }, input: { src: noise }, opt: {}, hasFiles: false }) });
    await choose('A result');
    await act(async () => { button('Share as a link')!.click(); });
    await settle();
    expect(document.body.textContent).toContain('Too big to share as a link');
    expect(button('Save as file')).toBeDefined();
  });

  it('turns outputs into text: tables as CSV, key/values as lines, images as nothing', () => {
    expect(outputText({ kind: 'table', columns: ['a', 'b'], rows: [[1, 'x']] })).toContain('a,b');
    expect(outputText({ kind: 'kv', rows: [{ label: 'A', value: '1' }] })).toBe('A: 1');
    expect(outputText({ kind: 'image', blob: new Blob(), filename: 'x.png' })).toBeNull();
  });
});

describe('sensitive content', () => {
  it('finds keys, tokens and personal details, and redacts them', () => {
    expect(findSensitive('hello world, nothing here')).toBeNull();
    const s = findSensitive('token ghp_' + 'a1B2'.repeat(9), 'call +44 20 7946 0958');
    expect(s?.kinds).toEqual(expect.arrayContaining(['GitHub token', 'Phone number']));
    expect(redactForShare('mail bob@example.com')).toBe('mail [EMAIL]');
  });
});

describe('Share in the tool header', () => {
  it('is in every tool’s header and opens the dialog', async () => {
    const t: Tool = { id: 'share-test', name: 'Share Test', description: 'x', category: 'developer', modes: [{ id: 'share-test', name: 'Share Test', inputs: [{ id: 'src', kind: 'code' }], run: ({ input }) => ({ kind: 'code', value: input.src ?? '' }) }] };
    registerTools([t]);
    const tab = { id: 't-share', toolId: t.id, values: {} };
    useStore.setState({ tabs: [tab as any], activeTabId: tab.id });
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><ToolHost tab={tab as any} active /></Tooltip.Provider>); });
    await settle(300);
    const btn = document.querySelector('button[aria-label="Share this tool or a result"]') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    await act(async () => { btn.click(); });
    await settle(500);
    expect(document.querySelector('[data-testid="share-dialog"]')).not.toBeNull();
    // Your own tools: no page to link to, so Share offers Devvy.
    expect(link()).toBe('https://thedevvy.com/');
  });
});
