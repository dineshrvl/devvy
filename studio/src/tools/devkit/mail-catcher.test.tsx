import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';
import { resetScreenStates } from '~/state/screenState';
import { linksAndCodes, SMTP_SETTINGS } from './_mailCatcher';

vi.setConfig({ testTimeout: 30000 });

describe('links and codes in a caught message', () => {
  it('pulls out the link to click and the code to type', () => {
    const got = linksAndCodes({
      subject: 'Confirm your email',
      text: 'Your code is 481902.\nOpen https://app.example.test/verify?t=abc123def to finish.\n© 2025 Example',
    });
    expect(got.links).toEqual(['https://app.example.test/verify?t=abc123def']);
    // Not the lower-case token inside the address, and not the year in the footer.
    expect(got.codes).toEqual(['481902']);
  });

  it('reads a code in the subject, which is where some senders put it', () => {
    expect(linksAndCodes({ subject: '338291 is your sign-in code', text: 'Enter it within ten minutes.' }).codes).toEqual(['338291']);
  });

  it('takes links from an HTML-only message, and the code from its text', () => {
    const got = linksAndCodes({
      html: '<p>Hi,</p><p>Use <b>A1B2C3</b> or <a href="https://app.example.test/reset?k=1&amp;u=2">reset your password</a>.</p>',
    });
    expect(got.links).toEqual(['https://app.example.test/reset?k=1&u=2']);
    expect(got.codes).toEqual(['A1B2C3']);
  });

  it('lists each link once and leaves the sentence\'s punctuation out of it', () => {
    const got = linksAndCodes({ text: 'Go to https://x.test/a, or https://x.test/a. Terms: <https://x.test/terms>.' });
    expect(got.links).toEqual(['https://x.test/a', 'https://x.test/terms']);
  });

  it('leaves out what only looks like a code', () => {
    const got = linksAndCodes({
      text: 'Hello sam.jones+news@example.test, your order from 2024-03-14 ships soon. Call +44 20 7946 0000.',
    });
    expect(got.codes).toEqual([]);
  });

  it('says what to put in the product under test', () => {
    const out = SMTP_SETTINGS('127.0.0.1', 2525);
    expect(out).toContain('SMTP_HOST=127.0.0.1');
    expect(out).toContain('SMTP_PORT=2525');
    expect(out.toLowerCase()).toContain('no tls');
    expect(out.toLowerCase()).toContain('no auth');
    // A client that cannot be talked out of TLS needs to know these two things.
    expect(out.toLowerCase()).toContain('starttls');
    expect(out.toLowerCase()).toContain('certificate');
  });
});

// ---- the screen, against a fake engine ----

const RAW = [
  'From: Example <no-reply@example.test>',
  'To: sam@example.test',
  'Subject: Confirm your email',
  'Content-Type: text/plain',
  '',
  'Your code is 481902. Open https://app.example.test/verify?t=abc to finish.',
].join('\r\n');

const SUMMARY = {
  id: 'aaaabbbbccccddddeeee', received_at: '2026-12-11T09:30:00Z', envelope_from: 'no-reply@example.test',
  envelope_to: ['sam@example.test'], from: 'Example <no-reply@example.test>', to: ['sam@example.test'], cc: [],
  subject: 'Confirm your email', size: RAW.length, attachments: 0, has_html: true,
  preview: 'Your code is 481902. Open https://app.example.test/verify?t=abc to finish.',
};
const FULL = {
  ...SUMMARY,
  headers: [['From', 'Example <no-reply@example.test>'], ['To', 'sam@example.test'], ['Subject', 'Confirm your email']],
  headers_text: RAW.split('\r\n\r\n')[0],
  text: 'Your code is 481902. Open https://app.example.test/verify?t=abc to finish.',
  html: '<p>Your code is <b>481902</b>. <a href="https://app.example.test/verify?t=abc">Finish</a></p>',
  attachments: [],
};

function fakeEngine({ messages = [SUMMARY], host = '127.0.0.1' } = {}) {
  const calls: string[] = [];
  let running = false;
  let port = 1025;
  const left = [...messages];
  const status = () => ({ running, host, port, started_at: running ? '2026-12-11T09:00:00Z' : null,
    messages: left.length, bytes: left.reduce((n, m) => n + m.size, 0),
    limits: { messages: 200, bytes: 52428800, message_bytes: 10485760 } });
  const reply = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://127.0.0.1:8001').pathname;
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${path}`);
    if (path === '/api/studio/mail/status') return reply(status());
    if (path === '/api/studio/mail/start') { running = true; port = JSON.parse(String(init?.body ?? '{}')).port || 1025; return reply(status()); }
    if (path === '/api/studio/mail/stop') { running = false; return reply(status()); }
    if (path === '/api/studio/mail/messages' && method === 'GET') return reply({ messages: left, total: left.length });
    if (path === '/api/studio/mail/messages' && method === 'DELETE') { left.length = 0; return reply(status()); }
    const one = /^\/api\/studio\/mail\/messages\/([^/]+)(\/raw)?$/.exec(path);
    if (one && method === 'DELETE') { const i = left.findIndex((m) => m.id === one[1]); if (i >= 0) left.splice(i, 1); return reply(status()); }
    if (one && one[2]) return new Response(RAW, { status: 200 });
    if (one) return reply(FULL);
    return reply({ detail: `nothing at ${path}` }, { status: 404 });
  });
  return { fn, calls, status };
}

describe('mail catcher screen', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true }); useStore.setState({ backendUp: true, tabs: [], activeTabId: null }); });
  afterEach(() => { unmount(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetScreenStates(); useStore.setState({ backendUp: null, tabs: [], activeTabId: null }); });

  function unmount() { act(() => root?.unmount()); root = null; host?.remove(); }
  async function mount(tabId = 't1') {
    unmount();
    const View = (await findEntry('mail-catcher')!.tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
    await settle();
    return host;
  }
  const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const all = (el: HTMLElement, sel: string) => [...el.querySelectorAll(sel)] as HTMLElement[];
  const button = (el: HTMLElement, label: string) => {
    const b = all(el, 'button').find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
    if (!b) throw new Error(`No button "${label}" in: ${all(el, 'button').map((x) => x.textContent?.trim() || x.getAttribute('aria-label')).join(' | ')}`);
    return b as HTMLButtonElement;
  };
  const click = async (el: HTMLElement, label: string) => { await act(async () => { button(el, label).click(); }); await settle(); };

  it('shows the address to send to, starts the listener and lists what arrived', async () => {
    const engine = fakeEngine();
    vi.stubGlobal('fetch', engine.fn);
    const el = await mount();
    expect(el.textContent).toContain('127.0.0.1:1025');
    expect(el.textContent).toContain('SMTP_PORT=1025');
    await click(el, 'Start');
    expect(engine.calls).toContain('POST /api/studio/mail/start');
    expect(engine.status().running).toBe(true);
    const items = all(el, '[data-testid="mail-item"]');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('Confirm your email');
    expect(items[0].textContent).toContain('sam@example.test');
  });

  it('shows the address the engine is actually listening on, not a built-in one', async () => {
    // The bind address is the engine's setting (DEVVY_MAIL_HOST); the screen reports what it says.
    vi.stubGlobal('fetch', fakeEngine({ host: '192.0.2.10' }).fn);
    const el = await mount();
    expect(el.querySelector('[data-testid="mail-address"]')?.textContent).toBe('192.0.2.10:1025');
    expect(el.textContent).toContain('SMTP_HOST=192.0.2.10');
  });

  it('says how to point a client that insists on TLS at it', async () => {
    vi.stubGlobal('fetch', fakeEngine().fn);
    const el = await mount();
    expect(el.textContent).toContain('STARTTLS');
    expect(el.textContent?.toLowerCase()).toContain('certificate');
  });

  it('opens a message: the code and the link first, the HTML in a frame that loads nothing', async () => {
    vi.stubGlobal('fetch', fakeEngine().fn);
    const el = await mount();
    await act(async () => { all(el, '[data-testid="mail-item"]')[0].click(); });
    await settle();
    expect(el.textContent).toContain('481902');
    expect(el.querySelector('[data-testid="mail-link"]')?.textContent).toBe('https://app.example.test/verify?t=abc');
    await click(el, 'HTML');
    const frame = el.querySelector('iframe')!;
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('<b>481902</b>');
    // Nothing may be fetched from the network by the message itself.
    expect(frame.getAttribute('srcdoc')).toContain("default-src 'none'");
  });

  it('hands the raw headers to the Email Headers tool instead of analysing them again', async () => {
    vi.stubGlobal('fetch', fakeEngine().fn);
    const el = await mount();
    await act(async () => { all(el, '[data-testid="mail-item"]')[0].click(); });
    await settle();
    await click(el, 'Check the headers');
    const tab = useStore.getState().tabs.at(-1)!;
    expect(tab.toolId).toBe('email-tools');
    expect(tab.values[tab.modeId!].input.src).toContain('Subject: Confirm your email');
  });

  it('deletes one message and clears the inbox', async () => {
    const engine = fakeEngine();
    vi.stubGlobal('fetch', engine.fn);
    const el = await mount();
    await act(async () => { all(el, '[data-testid="mail-item"]')[0].click(); });
    await settle();
    await click(el, 'Delete this message');
    expect(engine.calls.some((c) => c.startsWith('DELETE /api/studio/mail/messages/aaaa'))).toBe(true);
    expect(all(el, '[data-testid="mail-item"]')).toHaveLength(0);
    expect(el.textContent).toContain('Nothing caught yet');
  });

  it('says what to do when the engine is not running', async () => {
    useStore.setState({ backendUp: false });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('nope'); }));
    const el = await mount();
    expect(el.textContent).toMatch(/engine/i);
    expect(all(el, 'button').find((b) => b.textContent?.trim() === 'Start')).toBeUndefined();
  });
});
