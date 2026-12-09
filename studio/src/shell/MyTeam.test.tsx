/**
 * The first-run "What do you work on?" team card shows on a fresh profile only; Skip and picking both
 * answer it; Home's team browse preselects My team. And, inside VS Code, My team stays in step with the
 * extension's devvy.myTeam / devvy.myIndustry (platform/hostTeam.ts).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useStore } from '~/state/store';
import { Home } from './Home';
import { applyTeam, resetTeamSyncForTests, startTeamSync } from '~/platform/hostTeam';

vi.setConfig({ testTimeout: 30000 });
let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });

async function mount() {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><Home /></Tooltip.Provider>); });
}
const card = () => host.querySelector('[data-testid="first-run-team"]');
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;
/** Start the app on this saved state (null: a fresh profile). */
async function startWith(saved: Record<string, unknown> | null) {
  localStorage.clear();
  if (saved) localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: saved, version: 1 }));
  await useStore.persist.rehydrate();
}

describe('first-run team picker', () => {
  it('shows on a fresh profile, and Skip puts it away for good', async () => {
    await startWith(null);
    expect(useStore.getState().teamAsked).toBe(false);
    await mount();
    expect(card()!.textContent).toContain('What do you work on?');
    expect(host.textContent).not.toContain('Pick one or more for a focused list'); // the older focus card waits its turn: never both
    await act(async () => { button('Skip for now').click(); });
    expect(card()).toBeNull();
    expect(useStore.getState()).toMatchObject({ teamAsked: true, focusAsked: true, myTeam: null });
    expect(JSON.parse(localStorage.getItem('devvy-studio-v2')!).state.teamAsked).toBe(true);
  });

  it('never shows for a profile that already has data', async () => {
    await startWith({ favorites: ['base64'], recents: ['jwt-tools'], focusAsked: true });
    expect(useStore.getState().teamAsked).toBe(true);
    await mount();
    expect(card()).toBeNull();
  });

  it('picks a team and an optional industry; Home then browses that team', async () => {
    await startWith(null);
    await mount();
    expect(button('Pin my team’s tools').disabled).toBe(true);
    await act(async () => { button('Marketing & Content').click(); });
    await act(async () => { button('Pin my team’s tools').click(); });
    expect(useStore.getState()).toMatchObject({ myTeam: 'marketing', myIndustry: null, teamAsked: true });
    expect(card()).toBeNull();
    expect(host.querySelector('#audience-title')?.textContent).toBe('Marketing & Content');
    const chip = [...host.querySelectorAll('[aria-label="Browse by team"] button')].find((b) => b.textContent?.startsWith('Marketing'))!;
    expect(chip.getAttribute('aria-pressed')).toBe('true');
  });

  it('the X dismisses it like Skip', async () => {
    await startWith(null);
    await mount();
    await act(async () => { button('Dismiss').click(); });
    expect(card()).toBeNull();
    expect(useStore.getState().teamAsked).toBe(true);
  });
});

describe('My team in VS Code (host bridge)', () => {
  it('sends its values at start, takes the extension’s answer, sends changes, and takes settings changes without echoing them', async () => {
    await startWith({ favorites: [], myTeam: 'hr' });
    resetTeamSyncForTests();
    const calls: [string, Record<string, unknown>][] = [];
    const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      return params.initial ? { team: 'marketing', industry: 'healthcare' } : {};
    });
    startTeamSync({ request: request as never });
    await act(async () => {});
    expect(calls[0]).toEqual(['myTeam', { team: 'hr', industry: null, initial: true }]);
    expect(useStore.getState()).toMatchObject({ myTeam: 'marketing', myIndustry: 'healthcare' });
    expect(calls).toHaveLength(1); // the answer is not sent back
    useStore.getState().set({ myTeam: 'finance' });
    expect(calls[1]).toEqual(['myTeam', { team: 'finance', industry: 'healthcare' }]);
    // The setting changed in the editor.
    applyTeam({ team: 'legal', industry: null });
    expect(useStore.getState()).toMatchObject({ myTeam: 'legal', myIndustry: null, teamAsked: true });
    expect(calls).toHaveLength(2);
    applyTeam({ team: 'not-a-team', industry: 'healthcare' });
    expect(useStore.getState()).toMatchObject({ myTeam: null, myIndustry: 'healthcare' });
    expect(calls).toHaveLength(2);
  });
});
