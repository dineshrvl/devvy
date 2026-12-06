import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

// Monaco cannot load under jsdom; a textarea stands in for it.
vi.mock('~/workbench/CodeEditor', () => ({
  default: ({ value, onChange, readOnly }: { value: string; onChange?: (v: string) => void; readOnly?: boolean }) =>
    <textarea data-editor readOnly={readOnly} value={value} onChange={(e) => onChange?.(e.target.value)} />,
}));

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });

async function mount(slug: string) {
  const entry = findEntry(slug)!;
  const View = (await entry.tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t1" entry={slug} fullscreen={false} /></Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  return host;
}
const press = (el: Element, init: KeyboardEventInit, type = 'keydown') => act(() => { el.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })); });

describe('custom views render and respond', () => {
  it('TOTP shows a code, a countdown and the otpauth address', async () => {
    const el = await mount('totp-generator');
    expect(el.textContent).toMatch(/\d{3} \d{3}/);
    expect(el.textContent).toContain('otpauth://totp/Devvy:user%40example.com?');
    expect(el.textContent).toMatch(/\d+s left/);
    const secret = el.querySelector('input[placeholder="JBSWY3DPEHPK3PXP"]') as HTMLInputElement;
    expect(secret.value).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('keyboard tester reports key, code and modifiers', async () => {
    const el = await mount('keyboard-tester');
    const area = el.querySelector('[role="application"]')!;
    await press(area, { key: 'K', code: 'KeyK', keyCode: 75, ctrlKey: true, shiftKey: true });
    expect(el.textContent).toContain('Ctrl + Shift + K');
    expect(el.textContent).toContain('KeyK');
    expect(el.textContent).toContain('e.ctrlKey && e.shiftKey && e.key === "k"');
    expect(el.textContent).toContain('1 event');
    await press(area, { key: ' ', code: 'Space', keyCode: 32 });
    expect(el.textContent).toContain('Space');
    expect(el.textContent).toContain('2 events');
  });

  it('playground builds a sandboxed preview from the three editors', async () => {
    const el = await mount('css-playground');
    expect(el.querySelectorAll('[data-editor]').length).toBe(3);
    const frame = el.querySelector('iframe')!;
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('Hello, playground');
    expect(frame.getAttribute('srcdoc')).toContain('__devvyPlay');
    expect(el.textContent).toContain('console.log output and errors from the preview appear here.');
  });

  it('HTTP client sends through the proxy and shows the response', async () => {
    const fetchMock = vi.fn(async (url: any, init?: any) => {
      expect(String(url)).toMatch(/\/api\/studio\/http\/send$/);
      const sent = JSON.parse(init.body);
      expect(sent).toMatchObject({ method: 'GET', url: 'https://httpbin.org/get', follow_redirects: true });
      return new Response(JSON.stringify({ status: 200, status_text: 'OK', headers: [['content-type', 'application/json'], ['x-test', 'yes']], body: btoa('{"hello":"world"}'), elapsed_ms: 12.3, size: 17, url: sent.url, truncated: false, redirects: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const el = await mount('http-client');
      const send = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Send')!;
      await act(async () => { send.click(); await new Promise((r) => setTimeout(r, 30)); });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(el.textContent).toContain('200 OK');
      expect(el.textContent).toContain('12 ms');
      expect(el.textContent).toContain('17 B');
      expect(el.textContent).toContain('via backend');
      expect((el.querySelector('textarea[readonly]') as HTMLTextAreaElement).value).toBe('{\n  "hello": "world"\n}');
    } finally { vi.unstubAllGlobals(); }
  });

  it('HTTP client falls back to the browser when the backend is down, and says so', async () => {
    const fetchMock = vi.fn(async (url: any) => {
      if (String(url).includes('/api/studio/http/send')) throw new TypeError('Failed to fetch');
      return new Response('plain text', { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'text/plain' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const el = await mount('http-client');
      const send = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Send')!;
      await act(async () => { send.click(); await new Promise((r) => setTimeout(r, 30)); });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(el.textContent).toContain('404 Not Found');
      expect(el.textContent).toContain('via browser');
      expect(el.textContent).toContain('The Devvy backend is not running, so requests are sent by the browser.');
    } finally { vi.unstubAllGlobals(); }
  });
});
