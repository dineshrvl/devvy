/**
 * The side panel by studio (core/nav.ts, docs/navigation.md): Category ▸ Studio ▸ Section, search
 * hits with their "Studio › Section" that open in place and show it in the list, the studio screen's
 * section bar, and a company edition with business functions and hidden tools.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { loadEdition } from '../../scripts/edition.mjs';
import { setEditionCatalogue, setHiddenFilter } from '~/core/registry';
import { setEditionForTests, type EditionPayload } from '~/platform/edition';
import { installEditionTools } from '~/platform/editionTools';
import { useStore } from '~/state/store';
import { ToolsPane } from './ToolsPane';
import { StudioBar } from './StudioBar';
import { studioById, studioView } from '~/core/nav';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
  useStore.setState({ groupBy: 'category', myTeam: null, myIndustry: null, expanded: [], focus: [], treeFocus: false, favorites: [], tabs: [], activeTabId: null, editionFunction: '', toolClick: 'new' });
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); setEditionForTests(null); setEditionCatalogue(); setHiddenFilter(null); localStorage.clear(); });

async function render(node: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>); });
  return host;
}
const click = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); };
const active = () => { const s = useStore.getState(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const studioRows = () => [...host.querySelectorAll('[data-studio-row]')].map((x) => x.getAttribute('data-studio-row'));

describe('side panel by studio', () => {
  it('lists a category\'s studios, and a studio\'s sections, which open in its tab', async () => {
    useStore.setState({ expanded: ['data'] });
    await render(<ToolsPane />);
    expect(studioRows()).toEqual(expect.arrayContaining(['json', 'csv', 'converters', 'compare', 'sql']));
    // Far fewer rows than screens.
    expect(host.querySelectorAll('[data-testid="tools-list"] .group').length).toBeLessThan(15);
    await click(host.querySelector('[data-studio-row="json"] button[aria-expanded]'));
    const sections = [...host.querySelectorAll('[data-studio-row="json"] [data-section-row]')].map((x) => x.textContent);
    expect(sections).toEqual(['Explore', 'Format & validate', 'Query', 'Compare', 'Schema & types', 'Convert', 'Mock']);
    await click(host.querySelector('[data-studio-row="json"] [data-section-row="query"]'));
    expect(active()).toMatchObject({ studio: 'json', section: 'query', modeId: 'json-path' });
    // In the studio's tab a section switches in place, even with "new tab" as the click setting.
    await click(host.querySelector('[data-studio-row="json"] [data-section-row="format"]'));
    expect(useStore.getState().tabs).toHaveLength(1);
    expect(active()).toMatchObject({ studio: 'json', section: 'format', toolId: 'json-tools' });
    expect(host.querySelector('[data-studio-row="json"] [data-section-row="format"]')!.className).toContain('bg-accent');
  });

  it('opening a studio goes to its open tab', async () => {
    useStore.setState({ expanded: ['data'] });
    await render(<ToolsPane />);
    await click(host.querySelector('[data-studio-row="csv"] button'));
    await click(host.querySelector('[data-studio-row="json"] button'));
    await click(host.querySelector('[data-studio-row="csv"] button'));
    expect(useStore.getState().tabs.map((t) => t.studio)).toEqual(['csv', 'json']);
    expect(active().studio).toBe('csv');
  });

  it('search hits show where they live, open there and show it in the list', async () => {
    await render(<ToolsPane />);
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Filter tools"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'json to csv');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const first = host.querySelector('[data-testid="tools-list"] .group')!;
    expect(first.textContent).toContain('JSON to CSV');
    expect(first.textContent).toContain('Converters › JSON from/to');
    await click(first.querySelector('button'));
    expect(active()).toMatchObject({ studio: 'converters', section: 'json', modeId: 'json-to-csv' });
    expect(useStore.getState().expanded).toEqual(expect.arrayContaining(['data', 'studio:converters']));
    // The filter is cleared so the list shows the place, with the section highlighted.
    expect(input.value).toBe('');
    expect(host.querySelector('[data-studio-row="converters"] [data-section-row="json"]')!.className).toContain('bg-accent');
  });

  it('groups a team by the studios owning its screens', async () => {
    useStore.setState({ groupBy: 'team', expanded: ['team:finance'] });
    await render(<ToolsPane />);
    expect(studioRows()).toEqual(expect.arrayContaining(['finance']));
  });

  it('shows a studio with one visible screen as that screen, and never lists hidden screens', async () => {
    // Only JSON Formatter and Diff of the JSON screens are allowed.
    setHiddenFilter((t) => (t.category === 'data' && t.id !== 'json-tools') || ['csv-tools', 'excel-convert', 'mock-data'].includes(t.id));
    useStore.setState({ expanded: ['data', 'studio:converters', 'studio:json'] });
    await render(<ToolsPane />);
    const json = [...host.querySelectorAll('[data-studio-row="json"] [data-section-row]')].map((x) => x.getAttribute('data-section-row'));
    expect(json).toEqual(['format', 'compare']);
    const conv = [...host.querySelectorAll('[data-studio-row="converters"] [data-section-row]')].map((x) => x.getAttribute('data-section-row'));
    expect(conv).not.toContain('csv');
    expect(conv).not.toContain('json');
    // SQL & Databases is left with nothing: not listed. Regex is one screen: a plain row.
    expect(studioRows()).not.toContain('sql');
    await act(async () => { useStore.setState({ expanded: ['developer'] }); });
    expect([...host.querySelectorAll('[data-testid="tools-list"] .group button span.truncate')].map((x) => x.textContent)).toContain('Regex');
    expect(studioRows()).not.toContain('regex');
  });
});

describe('studio screen section bar', () => {
  it('shows the sections and the items of the section on show, and switches in place', async () => {
    useStore.getState().openEntry('json-to-csv');
    const tab = active();
    const sv = studioView(studioById('converters')!)!;
    await render(<StudioBar tab={tab} sv={sv} />);
    expect(host.querySelector('[data-section="json"]')!.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('[data-item="json-to-csv"]')!.getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('[data-item="csv-to-json"]')!.getAttribute('aria-selected')).toBe('false');
    await click(host.querySelector('[data-item="yaml-json"]'));
    expect(active()).toMatchObject({ id: tab.id, studio: 'converters', section: 'json', toolId: 'json-convert', modeId: 'yaml-json' });
    await click(host.querySelector('[data-section="units"]'));
    expect(active()).toMatchObject({ id: tab.id, section: 'units', toolId: 'units' });
  });
});

describe('company edition with business functions', () => {
  beforeEach(() => { const p = loadEdition('example').payload as EditionPayload; setEditionForTests(p); installEditionTools(p); });

  it('lists Function ▸ Category ▸ Studio, without the edition\'s hidden tools', async () => {
    useStore.setState({ editionFunction: 'everyday', expanded: ['fn:everyday/text', 'studio:text'] });
    await render(<ToolsPane />);
    expect(studioRows()).toEqual(expect.arrayContaining(['text', 'markdown']));
    const sections = [...host.querySelectorAll('[data-studio-row="text"] [data-section-row]')].map((x) => x.getAttribute('data-section-row'));
    expect(sections).toContain('case');
    expect(sections).not.toContain('fancy'); // fancy-text is hidden in this edition
  });

  it('keeps the function a studio was opened from for its breadcrumb', async () => {
    useStore.setState({ editionFunction: 'networking', expanded: ['fn:networking/devops'] });
    await render(<ToolsPane />);
    expect(studioRows()).toContain('network');
    await click(host.querySelector('[data-studio-row="network"] button'));
    expect(active()).toMatchObject({ studio: 'network', via: 'networking' });
  });
});
