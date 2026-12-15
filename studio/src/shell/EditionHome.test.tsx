/**
 * A company edition in the shell (editions/example): its home, its grouped sidebar, and the public
 * sidebar unchanged without one.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { loadEdition } from '../../scripts/edition.mjs';
import { setEditionCatalogue } from '~/core/registry';
import { setEditionForTests, type EditionPayload } from '~/platform/edition';
import { installEditionTools } from '~/platform/editionTools';
import { useStore } from '~/state/store';
import { ContentPane } from './Shell';
import { EditionHome, EditionOnboarding } from './EditionHome';
import { SettingsBody } from './Settings';
import { EnterpriseNote } from './EnterpriseNote';
import { useLicence, useEnterpriseNote } from '~/platform/license';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); setEditionForTests(null); setEditionCatalogue(); useLicence.setState({ status: null }); useEnterpriseNote.setState({ ask: null }); });

async function render(node: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return host;
}
const useExample = () => {
  const p = loadEdition('example').payload as EditionPayload;
  setEditionForTests(p); installEditionTools(p);
  return p;
};
/** The example as an edition from before functions (schema v1): groups only. */
const useGroupsOnly = () => {
  const p = loadEdition('example').payload as EditionPayload;
  const { functions: _, ...config } = p.config;
  const ed = { ...p, config };
  setEditionForTests(ed); installEditionTools(ed);
  return ed;
};
const sidebar = () => <ContentPane variables={null} myTools={null} collections={null} />;

describe('edition shell', () => {
  it('shows the edition home: name, tagline, Add a tool, pinned tools and a tile per function', async () => {
    useExample();
    const el = await render(<EditionHome />);
    const text = el.textContent!;
    expect(el.querySelector('h1')!.textContent).toContain('Toolbox');
    expect(text).toContain('Internal tools');
    expect(text).toContain('Add a tool');
    expect(text).toContain('From a script');
    expect(text).toContain('Import a tool file');
    expect(text).toContain('Tidy Lines');
    const tiles = [...el.querySelectorAll('[data-testid="edition-functions"] > section')].map((x) => x.getAttribute('aria-label'));
    expect(tiles).toEqual(['Engineering', 'Networking', 'Product & Design', 'People & HR', 'Finance & Ops', 'Everyday use']);
    expect(text).toContain('Browse by function');
    expect(text).not.toMatch(/Devvy|Get Pro/);
  });

  it('a function tile opens that function in the tools list, with the category clicked', async () => {
    useExample();
    useStore.getState().set({ editionFunction: '', pane: 'favorites', expanded: [] });
    const el = await render(<EditionHome />);
    const tile = el.querySelector('[data-testid="edition-functions"] > section[aria-label="Networking"]')!;
    const chip = [...tile.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Developer'))!;
    act(() => chip.click());
    expect(useStore.getState()).toMatchObject({ editionFunction: 'networking', pane: 'tools', sidebarOpen: true });
    expect(useStore.getState().expanded).toContain('fn:networking/developer');
  });

  it('an edition from before functions keeps its group tiles on the home', async () => {
    useGroupsOnly();
    const el = await render(<EditionHome />);
    for (const g of ['Engineering', 'Office Utils', 'Everyday use']) expect(el.textContent).toContain(g);
    expect(el.querySelector('[data-testid="edition-functions"]')).toBeNull();
  });

  it('groups the sidebar under the edition\'s headings and leaves hidden tools out (no functions)', async () => {
    useGroupsOnly();
    useStore.getState().set({ sidebarOpen: true, pane: 'tools', expanded: ['text'] });
    const el = await render(sidebar());
    const heads = [...el.querySelectorAll('.eyebrow')].map((x) => x.textContent);
    expect(heads).toEqual(expect.arrayContaining(['Engineering', 'Office Utils', 'Everyday use']));
    expect(el.textContent).toContain('Spreadsheets');
    expect(el.textContent).toContain('Tidy Lines');
    expect(el.textContent).not.toContain('Fancy Text');
  });

  it('keeps the public sidebar as it was without an edition', async () => {
    useStore.getState().set({ sidebarOpen: true, pane: 'tools', expanded: ['text'] });
    const el = await render(sidebar());
    const heads = [...el.querySelectorAll('.eyebrow')].map((x) => x.textContent);
    expect(heads).toEqual(['Tools']);
    expect(el.textContent).toContain('Sheets & Office');
    expect(el.textContent).toContain('Text Studio'); // Fancy Text and friends, under their studio
    expect(el.textContent).not.toContain('Tidy Lines');
  });

  const noLicence = { plan: 'community', pro: false, features: [], activated: false, reason: '', device: { id: 'd', name: 'Here' }, build: { version: '2.0.0', released: '2026-01-01' },
    policy: { version: 7, categories: [], tools: [], modes: [], all_backend_modes: false } } as any;

  it('with licensing: asks for the company licence (home card, once-only dialog), never for a plan', async () => {
    useExample();
    useLicence.setState({ status: noLicence });
    const el = await render(<><EditionHome /><EditionOnboarding /></>);
    expect(el.textContent).toContain('Activate the company licence');
    expect(document.body.textContent).toContain('Welcome to Toolbox');
    act(() => root!.unmount()); root = null; host.remove();
    const settings = await render(<SettingsBody />);
    expect(settings.textContent).toContain('Toolbox licence');
    expect(settings.textContent).not.toMatch(/About Pro|Devvy Studio Free/);
  });

  it('without licensing: no licence card, dialog, settings section or upgrade prompt', async () => {
    const p = useExample();
    setEditionForTests({ ...p, config: { ...p.config, licensing: false } });
    useLicence.setState({ status: noLicence });
    useEnterpriseNote.setState({ ask: { feature: 'mcp' } });
    const el = await render(<><EditionHome /><EditionOnboarding /><EnterpriseNote /></>);
    expect(el.textContent).not.toContain('Activate the company licence');
    expect(el.textContent).toContain('Add a tool');
    expect(document.body.textContent).not.toMatch(/Welcome to Toolbox|needs the company licence/);
    act(() => root!.unmount()); root = null; host.remove();
    const settings = await render(<SettingsBody />);
    expect(settings.textContent).not.toMatch(/licence key|Toolbox licence/i);
  });
});
