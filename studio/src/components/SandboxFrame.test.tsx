/** A preview blocked by the webview's content policy offers to allow the host (devvy.previewHosts). */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const mocks = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
  request: vi.fn(async () => ({ hosts: ['https://cdnjs.cloudflare.com'], added: true })),
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('~/platform/host', () => ({
  hostConfig: () => ({ kind: 'vscode', view: 'panel' }),
  request: mocks.request,
}));

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null; host = null;
  delete (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__;
  document.head.innerHTML = '';
  vi.clearAllMocks();
});

describe('SandboxFrame blocked-host opt-in', () => {
  it('offers to allow a host its frame reported, once, and asks the editor to add it', async () => {
    (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__ = { kind: 'vscode', view: 'panel' };
    const nonce = document.createElement('script'); nonce.setAttribute('nonce', 'abc'); document.head.appendChild(nonce);
    const { SandboxFrame } = await import('./SandboxFrame');
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(SandboxFrame, { html: '<html><head></head><body><script src="https://cdnjs.cloudflare.com/x.js"></script></body></html>', sandbox: 'allow-scripts', title: 'Preview' }));
    });
    const frame = host.querySelector('iframe')!;
    expect(frame.getAttribute('srcdoc')).toContain('__devvyCspBlocked');
    const win = frame.contentWindow!;
    expect(win).toBeTruthy();
    const report = { __devvyCspBlocked: true, uri: 'https://cdnjs.cloudflare.com/ajax/libs/dayjs/1/dayjs.min.js', directive: 'script-src-elem' };
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: report, source: win }));
      window.dispatchEvent(new MessageEvent('message', { data: report, source: win }));
    });
    expect(mocks.toast).toHaveBeenCalledTimes(1);
    const [title, opts] = mocks.toast.mock.calls[0] as unknown as [string, { description: string; duration: number; action: { label: string; onClick: () => void } }];
    expect(title).toContain('https://cdnjs.cloudflare.com');
    expect(opts.description).toContain('a script');
    expect(opts.duration).toBe(Infinity);
    expect(opts.action.label).toBe('Allow host');
    await act(async () => { opts.action.onClick(); });
    expect(mocks.request).toHaveBeenCalledWith('previewHosts', { op: 'add', host: 'https://cdnjs.cloudflare.com' });
  });

  it('ignores messages from other windows and hosts the setting cannot hold', async () => {
    (window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__ = { kind: 'vscode', view: 'panel' };
    const nonce = document.createElement('script'); nonce.setAttribute('nonce', 'abc'); document.head.appendChild(nonce);
    const { SandboxFrame } = await import('./SandboxFrame');
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(createElement(SandboxFrame, { html: '<p>hi</p>', sandbox: 'allow-scripts' })); });
    const frame = host.querySelector('iframe')!;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: { __devvyCspBlocked: true, uri: 'https://cdn.example.com/x.js', directive: 'script-src' }, source: window }));
      window.dispatchEvent(new MessageEvent('message', { data: { __devvyCspBlocked: true, uri: 'http://cdn.example.com/x.js', directive: 'script-src' }, source: frame.contentWindow }));
      window.dispatchEvent(new MessageEvent('message', { data: { __devvyCspBlocked: true, uri: 'inline', directive: 'script-src' }, source: frame.contentWindow }));
    });
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});
