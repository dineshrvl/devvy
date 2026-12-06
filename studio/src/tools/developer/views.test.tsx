import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

// Monaco cannot load in jsdom; the views only need something that shows the text they were given.
vi.mock('~/workbench/CodeEditor', () => ({
  default: ({ value }: { value: string }) => <textarea data-testid="editor" readOnly value={value} />,
  CodeDiff: ({ original, modified, sideBySide }: { original: string; modified: string; sideBySide: boolean }) =>
    <div data-testid="diff" data-side={String(sideBySide)}><pre>{original}</pre><pre>{modified}</pre></div>,
}));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });

async function mount(View: ComponentType<ToolViewProps>, entry?: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry={entry} fullscreen={false} /></Tooltip.Provider>); });
  // Let lazy imports, debounced parsing and the regex run settle.
  await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
  return host;
}
const click = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); };
const button = (el: HTMLElement, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label)!;

describe('Regex view', () => {
  it('shows matches for the default pattern and opens the tab for its alias', async () => {
    const View = (await import('./_RegexView')).default;
    const el = await mount(View, 'regex-tester');
    expect(el.textContent).toContain('2 matches');
    expect(el.querySelectorAll('mark').length).toBe(2);
    expect(el.querySelector('table')!.textContent).toContain('ada@example.com');
  });
  it('opens on the library and loads a pattern with one click', async () => {
    const View = (await import('./_RegexView')).default;
    const el = await mount(View, 'regex-library');
    expect(el.textContent).toContain('IPv4 address');
    const card = [...el.querySelectorAll('div.rounded-lg')].find((d) => d.textContent?.includes('IPv4 address'))!;
    await click(button(card as HTMLElement, 'Use'));
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect((el.querySelector('input[aria-label="Regular expression"]') as HTMLInputElement).value).toContain('25[0-5]');
    expect(el.textContent).toContain('3 matches');
  });
  it('shows split pieces, extraction and the escape helper', async () => {
    const View = (await import('./_RegexView')).default;
    let el = await mount(View, 'regex-splitter');
    expect(el.querySelectorAll('ol li').length).toBe(3);
    act(() => root!.unmount()); host!.remove();
    el = await mount(View, 'regex-match-extractor');
    expect((el.querySelector('textarea[readonly]') as HTMLTextAreaElement).value).toBe('ada@example.com\nsupport+billing@mail.example.co.uk');
    act(() => root!.unmount()); host!.remove();
    el = await mount(View, 'regex-escape');
    expect(el.textContent).toContain('https:\\/\\/example\\.com\\/a\\+b\\?q=\\[1\\]');
  });
});

describe('JSON Studio view', () => {
  it('renders the tree with counts and filters it by search', async () => {
    const View = (await import('./_JsonStudioView')).default;
    const el = await mount(View, 'json-viewer');
    const tree = el.querySelector('[role="tree"]')!;
    expect(tree.textContent).toContain('store');
    expect(tree.textContent).toContain('"Devvy Books"');
    expect(tree.textContent).toContain('[ ] 3 items');
    expect(tree.textContent).not.toContain('Frank Herbert');
    expect(el.textContent).toMatch(/\d+ values/);
    await click(button(el, 'Expand all'));
    expect(tree.textContent).toContain('Frank Herbert');
    await click(button(el, 'Collapse all'));
    expect(tree.textContent).not.toContain('Devvy Books');
  });
  it('reports invalid JSON with its position', async () => {
    localStorage.setItem('devvy:json-studio:text', '{"a": 1,\n "b": }');
    const View = (await import('./_JsonStudioView')).default;
    const el = await mount(View);
    expect(el.textContent).toContain('Line 2, column 7');
  });
});

describe('Diff view', () => {
  it('starts JSON-aware for the json-diff alias and normalises both sides', async () => {
    const View = (await import('./_DiffView')).default;
    const el = await mount(View, 'json-diff');
    const diff = el.querySelector('[data-testid="diff"]')!;
    // Both sides are shown key-sorted, so "dependencies" is on line 2 of each.
    expect(diff.textContent!.startsWith('1{1{2  "dependencies": {2  "dependencies": {')).toBe(true);
    expect(el.textContent).toMatch(/\+\d+-\d+/);
    await click(button(el, 'Inline'));
    expect(el.querySelector('[data-testid="diff"]')!.getAttribute('data-side')).toBe('false');
  });
  it('compares plain text and reports identical sides', async () => {
    localStorage.setItem('devvy:diff:text', JSON.stringify({ left: 'same\n', right: 'same\n' }));
    const View = (await import('./_DiffView')).default;
    const el = await mount(View, 'diff-checker');
    expect(el.textContent).toContain('Identical');
  });
});
