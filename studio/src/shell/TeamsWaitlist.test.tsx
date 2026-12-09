/** "Get Devvy for your team": prefilled from My team, and nothing is sent until the button is pressed. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useStore } from '~/state/store';
import TeamsWaitlist from './TeamsWaitlist';

vi.setConfig({ testTimeout: 30000 });
let root: Root | null = null;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });

function type(el: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('teams waitlist', () => {
  it('posts the form with My team prefilled, only on submit', async () => {
    useStore.getState().set({ myTeam: 'finance', myIndustry: 'healthcare' } as never);
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<TeamsWaitlist open onOpenChange={() => {}} />); });
    expect(document.body.textContent).toContain('Nothing is sent until you press Join the waitlist.');
    const inputs = [...document.querySelectorAll('input')] as HTMLInputElement[];
    await act(async () => { type(inputs[0], 'lead@acme.example'); type(inputs[1], 'Acme'); });
    expect(fetchMock).not.toHaveBeenCalled();
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Join the waitlist') as HTMLButtonElement;
    await act(async () => { btn.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.thedevvy.com/api/licensing/contact');
    expect(JSON.parse(String(init.body))).toMatchObject({ topic: 'teams-waitlist', email: 'lead@acme.example', company: 'Acme', size: '11-50', team: 'finance', industry: 'healthcare', source: 'desktop' });
    expect(document.body.textContent).toContain("You're on the list.");
  });
});
