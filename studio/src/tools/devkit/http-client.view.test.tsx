import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import tool from './http-client';
import { useStore } from '~/state/store';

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
beforeEach(() => { localStorage.clear(); useStore.getState().saveEnvs([{ id: 'default', name: 'Default', vars: [{ key: 'old', value: '1' }] }], 'default'); });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); vi.unstubAllGlobals(); });

async function mount() {
  const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t1" entry="http-client" fullscreen={false} /></Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  return host;
}
const wait = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = async (el: Element | undefined | null) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await wait(10); };
const byText = (el: Element, sel: string, text: string) => [...el.querySelectorAll(sel)].find((b) => b.textContent === text);
const byLabel = (el: Element, label: string) => el.querySelector(`[aria-label="${label}"]`);
const answer = (body: object, extra: object = {}) => new Response(JSON.stringify({ status: 200, status_text: 'OK', http_version: 'HTTP/1.1', headers: [['content-type', 'application/json'], ['set-cookie', 'sid=abc; Path=/; HttpOnly']],
  body: btoa(JSON.stringify(body)), elapsed_ms: 20, size: 10, url: 'https://httpbin.org/get', truncated: false, redirects: 0,
  timing: { dns_ms: 1, connect_ms: 2, tls_ms: 3, send_ms: 0.2, wait_ms: 10, download_ms: 1, total_ms: 20, connections: 1 }, chain: [], tls: { version: 'TLSv1.3', cipher: 'TLS_AES_256_GCM_SHA384' }, remote_address: '1.2.3.4:443',
  request: { method: 'GET', url: 'https://httpbin.org/get', headers: [['user-agent', 'python-httpx']], body_size: 0 }, ...extra }), { status: 200 });

describe('HTTP client view', () => {
  it('shows cookies, timing and the sent request, records history and saves to a collection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer({ data: { token: 'T0K' } })));
    const el = await mount();
    expect(el.textContent).toContain('No collections yet');
    await click(byText(el, 'button', 'Send')); await wait();
    expect(el.textContent).toContain('200 OK');

    await click(byText(el, '[role="tab"]', 'Cookies 1'));
    expect(el.textContent).toContain('sid'); expect(el.textContent).toContain('HttpOnly');
    await click(byText(el, '[role="tab"]', 'Timing'));
    for (const t of ['DNS lookup', 'TCP connection', 'TLS handshake', 'Waiting for first byte', 'Content download', 'TLSv1.3, TLS_AES_256_GCM_SHA384', '1.2.3.4:443']) expect(el.textContent).toContain(t);
    await click(byText(el, '[role="tab"]', 'Request'));
    expect(el.textContent).toContain('python-httpx');

    await click(byText(el, '[role="tab"]', 'History'));
    expect(el.textContent).toContain('httpbin.org/get');
    expect(JSON.parse(localStorage.getItem('devvy:http-client:history')!)).toHaveLength(1);

    await click(byLabel(el, 'Save to a collection'));
    expect((byLabel(el, 'Request name') as HTMLInputElement).value).toBe('httpbin.org/get');
    await click(byText(el, 'button', 'Save request'));
    expect(el.textContent).toContain('My collection');
    const saved = JSON.parse(localStorage.getItem('devvy:http-client:collections')!);
    expect(saved).toHaveLength(1); expect(saved[0].requests[0]).toMatchObject({ name: 'httpbin.org/get', state: { method: 'GET', url: 'https://httpbin.org/get' } });
  });

  it('shows a warning for curl options it cannot import, and still imports the request', async () => {
    const el = await mount();
    const url = byLabel(el, 'URL') as HTMLInputElement;
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => `curl 'https://e.com/items' -H 'X-A: 1' --cacert ca.pem --retry 3 -x http://proxy.local:3128` } });
    await act(async () => { url.dispatchEvent(paste); });
    await wait(10);
    expect(url.value).toBe('https://e.com/items');
    const alerts = [...el.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
    expect(alerts).toEqual([
      'These curl options have no equivalent here and were left out: --cacert, --retry.',
      'The proxy (http://proxy.local:3128) was left out: this client cannot send through a proxy.',
    ]);
    expect(el.textContent).toContain('Imported from the curl command.');
  });

  it('generates code and lists every body and auth type', async () => {
    const el = await mount();
    await click(byText(el, '[role="tab"]', 'Code'));
    expect((el.querySelector('textarea[readonly]') as HTMLTextAreaElement).value).toBe(`curl -L \\\n  'https://httpbin.org/get' \\\n  -H 'Accept: application/json'`);
    await click(byText(el, '[role="tab"]', 'Auth'));
    for (const t of ['Bearer token', 'Basic', 'API key', 'OAuth 2']) expect(byText(el, '[role="tab"]', t)).toBeTruthy();
    await click(byText(el, '[role="tab"]', 'OAuth 2'));
    expect(el.textContent).toContain('Token URL'); expect(byText(el, 'button', 'Get token')).toBeTruthy();
    await click(byText(el, '[role="tab"]', 'Settings'));
    expect(el.textContent).toContain('Verify TLS certificates'); expect(el.textContent).toContain('Most redirects to follow');
  });

  it('fetches an OAuth 2 token before sending and stores extracted values in the active environment', async () => {
    localStorage.setItem('devvy:http-client:request', JSON.stringify({ method: 'GET', url: 'https://api.example.com/me', auth: 'oauth2', tokenUrl: 'https://auth.example.com/token', clientId: 'id', clientSecret: 'sec',
      extract: [{ on: true, name: 'user_id', from: 'json', expr: '$.id' }, { on: true, name: 'sid', from: 'cookie', expr: 'sid' }] }));
    const sent: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: any, init: any) => {
      const req = JSON.parse(init.body); sent.push(req);
      return req.url.includes('/token') ? answer({ access_token: 'AT-1', expires_in: 3600 }) : answer({ id: 42 });
    }));
    const el = await mount();
    await click(byText(el, 'button', 'Send')); await wait(80);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ method: 'POST', url: 'https://auth.example.com/token', body: 'grant_type=client_credentials', follow_redirects: false });
    expect(sent[0].headers.Authorization).toBe(`Basic ${btoa('id:sec')}`);
    expect(sent[1].headers.Authorization).toBe('Bearer AT-1');
    expect(useStore.getState().envs[0].vars).toEqual([{ key: 'old', value: '1' }, { key: 'user_id', value: '42' }, { key: 'sid', value: 'abc' }]);
    expect(el.textContent).toContain('Set {{user_id}}, {{sid}} in the active environment.');
    await wait(350);
    expect(localStorage.getItem('devvy:http-client:request')).not.toContain('AT-1');
  });
});
