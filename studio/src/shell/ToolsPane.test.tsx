/**
 * The side panel's Tools list: grouped by category it lists exactly what it always did; by team or
 * industry it follows core/audiences.ts (Engineering with its sub-groups, as the VS Code tree); My team
 * pins its starter set on top; the choices are saved with the rest of the app's state.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { findEntry, listedTools } from '~/core/registry';
import { CATEGORIES, type Tool } from '~/core/types';
import { ENGINEERING_GROUPS, INDUSTRIES, PINNED_MAX, TEAMS, engineeringGroupsOf, groupName, inAudience, pinnedOf, starterOf, audienceDef } from '~/core/audiences';
import { useStore } from '~/state/store';
import { groupIntoStudios, studiosByCategory, type StudioView } from '~/core/nav';
import { ToolsPane } from './ToolsPane';

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => { useStore.setState({ groupBy: 'category', myTeam: null, myIndustry: null, expanded: ['developer'], focus: [], treeFocus: false, favorites: [] }); });
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); localStorage.clear(); });

async function mount() {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><ToolsPane /></Tooltip.Provider>); });
}
/** What the list shows: folder headers as "> name n" (open "v"), rows indented under them. */
function rows(): string[] {
  const out: string[] = [];
  const walk = (el: Element, depth: number) => {
    for (const c of el.children) {
      if (c.matches('[data-studio-row]')) { out.push(`${'  '.repeat(depth)}${c.querySelector('button span.truncate')?.textContent}`); continue; }
      const head = c.querySelector(':scope > button[aria-expanded]');
      if (head) {
        out.push(`${'  '.repeat(depth)}${head.getAttribute('aria-expanded') === 'true' ? 'v' : '>'} ${head.querySelector('span.text-left')?.textContent} ${head.querySelector('.font-mono')?.textContent}`);
        const body = c.querySelector(':scope > div');
        if (body) walk(body, depth + 1);
      } else if (c.matches('.group')) out.push(`${'  '.repeat(depth)}${c.querySelector('button span.truncate')?.textContent}`);
      else walk(c, depth);
    }
  };
  walk(host.querySelector('[data-testid="tools-list"]')!, 0);
  return out;
}
const byName = (a: Tool, b: Tool) => a.name.localeCompare(b.name);
/** A row's name: the studio's, or the one screen's when the studio shows a single screen. */
const rowName = (v: StudioView) => v.single ? (v.single.slug === v.single.tool.id ? v.single.tool.name : v.single.name) : v.studio.name;
/** The rows a list of screens shows: each screen's studio (by name), then screens no studio owns. */
const studioNames = (list: Tool[]) => { const g = groupIntoStudios(list); return [...g.studios.map(rowName), ...g.loose.map((t) => t.name)]; };
const n = (list: Tool[]) => studioNames(list).length;
/** The list by category: category folders in order, each listing its studios, then loose screens. */
function legacy(open: string[]): string[] {
  const out: string[] = [];
  const by = studiosByCategory(listedTools());
  for (const c of CATEGORIES) {
    const g = by.get(c.id);
    if (!g || !(g.studios.length + g.loose.length)) continue;
    out.push(`${open.includes(c.id) ? 'v' : '>'} ${c.name} ${g.studios.length + g.loose.length}`);
    if (open.includes(c.id)) for (const name of [...g.studios.map(rowName), ...g.loose.map((t) => t.name)]) out.push(`  ${name}`);
  }
  return out;
}

describe('Tools list, grouped by category (the default)', () => {
  it('lists categories, then studios, folder by folder and row by row', async () => {
    await mount();
    expect(useStore.getState().groupBy).toBe('category');
    expect(rows()).toEqual(legacy(['developer']));
    expect(host.querySelector('[data-testid="my-team"]')).toBeNull();
    const sw = host.querySelector('[role="radiogroup"][aria-label="Group tools by"]')!;
    expect([...sw.querySelectorAll('[role="radio"]')].map((b) => `${b.textContent}:${b.getAttribute('aria-checked')}`)).toEqual(['Category:true', 'Team:false', 'Industry:false']);
  });

  it('keeps the folders open as before', async () => {
    useStore.setState({ expanded: ['data', 'pdf'] });
    await mount();
    expect(rows()).toEqual(legacy(['data', 'pdf']));
  });
});

describe('Tools list, grouped by team or industry', () => {
  it('by team: every team with tools, Engineering with its sub-groups first', async () => {
    useStore.setState({ groupBy: 'team', expanded: ['team:engineering', 'team:engineering/backend', 'team:hr'] });
    await mount();
    const shown = rows();
    const teams = TEAMS.filter((a) => listedTools().some((t) => inAudience(t, a.id)));
    expect(shown.filter((l) => /^[>v] /.test(l)).map((l) => l.replace(/ \d+$/, '').slice(2))).toEqual(teams.map((a) => a.name));
    const eng = listedTools().filter((t) => inAudience(t, 'engineering'));
    expect(shown[0]).toBe(`v Engineering ${n(eng)}`);
    const subs = ENGINEERING_GROUPS.filter((g) => eng.some((t) => engineeringGroupsOf(t).includes(g)));
    expect(shown.filter((l) => /^ {2}[>v] /.test(l)).map((l) => l.trim().replace(/ \d+$/, '').slice(2)).slice(0, subs.length)).toEqual(subs.map(groupName));
    const backend = eng.filter((t) => engineeringGroupsOf(t).includes('backend')).sort(byName);
    expect(shown[1]).toBe(`  v Backend & APIs ${n(backend)}`);
    expect(shown.slice(2, 2 + n(backend))).toEqual(studioNames(backend).map((x) => `    ${x}`));
    const hr = listedTools().filter((t) => inAudience(t, 'hr')).sort(byName);
    const at = shown.indexOf(`v HR & People ${n(hr)}`);
    expect(at).toBeGreaterThan(0);
    expect(shown.slice(at + 1, at + 1 + n(hr))).toEqual(studioNames(hr).map((x) => `  ${x}`));
  });

  it('by industry, and the choice is one click on the switch', async () => {
    await mount();
    const radio = [...host.querySelectorAll('[role="radio"]')].find((b) => b.textContent === 'Industry') as HTMLButtonElement;
    await act(async () => { radio.click(); });
    expect(useStore.getState().groupBy).toBe('industry');
    const heads = rows().filter((l) => /^[>v] /.test(l)).map((l) => l.replace(/ \d+$/, '').slice(2));
    expect(heads).toEqual(INDUSTRIES.filter((a) => listedTools().some((t) => inAudience(t, a.id))).map((a) => a.name));
  });

  it('search covers every tool and hints at each hit’s team or category', async () => {
    useStore.setState({ groupBy: 'team', myTeam: 'marketing' });
    await mount();
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Filter tools"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'utm');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const hints = [...host.querySelectorAll('[data-hint]')].map((h) => h.textContent);
    expect(hints.length).toBeGreaterThan(0);
    expect(hints).toContain('Marketing & Content');
    expect(host.querySelector('[role="radiogroup"]')).toBeNull(); // the switch makes room for results
    useStore.setState({ groupBy: 'category' });
    await act(async () => {});
    expect([...host.querySelectorAll('[data-hint]')].every((h) => CATEGORIES.some((c) => c.name === h.textContent))).toBe(true);
  });
});

describe('My team', () => {
  it('derives a starter set from the team’s jobs: first tool of each job first, no repeats, capped', () => {
    for (const a of [...TEAMS, ...INDUSTRIES]) {
      const s = starterOf(a);
      expect(new Set(s).size, a.id).toBe(s.length);
      expect(s.length, a.id).toBeLessThanOrEqual(10);
      expect(s.length, a.id).toBeGreaterThanOrEqual(6);
      const firsts = [...new Set(a.jobs.filter((j) => !j.planned && j.tools.length).map((j) => j.tools[0]))];
      expect(s.slice(0, firsts.length), a.id).toEqual(firsts.slice(0, 10));
      for (const id of s) expect(findEntry(id), `${a.id}: ${id}`).toBeTruthy();
    }
    const both = pinnedOf('marketing', 'healthcare');
    expect(both.length).toBe(PINNED_MAX);
    expect(both.slice(0, starterOf(audienceDef('marketing')).length)).toEqual(starterOf(audienceDef('marketing')));
  });

  it('pins "For <team>" on top with its starter set; everything else stays grouped below', async () => {
    useStore.setState({ myTeam: 'marketing' });
    await mount();
    const pinned = host.querySelector('[data-testid="my-team"]')!;
    expect(pinned.textContent).toContain('For Marketing & Content');
    const names = [...pinned.querySelectorAll('.group.h-7 > button > span.truncate:first-of-type')].map((x) => x.textContent);
    expect(names).toEqual(pinnedOf('marketing', null).map((id) => findEntry(id)!.name));
    expect(names.length).toBeGreaterThanOrEqual(6);
    // The grouped list below is unchanged.
    expect(rows().slice(-legacy(['developer']).length)).toEqual(legacy(['developer']));
  });

  it('clears in one click, collapses, and is saved with the app’s state', async () => {
    useStore.getState().set({ myTeam: 'marketing', myIndustry: 'healthcare', groupBy: 'team' });
    await new Promise((r) => setTimeout(r, 0));
    const raw = localStorage.getItem('devvy-studio-v2')!;
    expect(JSON.parse(raw).state).toMatchObject({ myTeam: 'marketing', myIndustry: 'healthcare', groupBy: 'team' });
    // A restart: what is saved comes back.
    useStore.setState({ myTeam: null, myIndustry: null, groupBy: 'category' });
    localStorage.setItem('devvy-studio-v2', raw);
    await useStore.persist.rehydrate();
    expect(useStore.getState()).toMatchObject({ myTeam: 'marketing', myIndustry: 'healthcare', groupBy: 'team' });
    await mount();
    const pinned = () => host.querySelector('[data-testid="my-team"]');
    expect(pinned()!.textContent).toContain('Healthcare');
    await act(async () => { (pinned()!.querySelector('button[aria-expanded]') as HTMLButtonElement).click(); });
    expect(useStore.getState().expanded).toContain('~mine');
    expect(pinned()!.querySelectorAll('.group.h-7').length).toBe(0);
    await act(async () => { (host.querySelector('button[aria-label="Clear my team"]') as HTMLButtonElement).click(); });
    expect(useStore.getState()).toMatchObject({ myTeam: null, myIndustry: null });
    expect(pinned()).toBeNull();
  });

  it('drops values that are not a team or industry when read back', async () => {
    localStorage.setItem('devvy-studio-v2', JSON.stringify({ state: { myTeam: 'nope', myIndustry: 'marketing', groupBy: 'sideways' }, version: 1 }));
    await useStore.persist.rehydrate();
    expect(useStore.getState()).toMatchObject({ myTeam: null, myIndustry: null, groupBy: 'category' });
  });
});
