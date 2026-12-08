import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

// Monaco cannot load in jsdom, and the workbench pulls in the whole registry; the view only needs these pieces.
vi.mock('~/workbench/CodeEditor', () => ({
  default: ({ value, readOnly }: { value: string; readOnly?: boolean }) => <textarea data-testid={readOnly ? 'result' : 'editor'} readOnly value={value} />,
}));
vi.mock('~/workbench/Workbench', () => ({
  Handle: () => <div />,
  PaneHead: ({ title, children, right }: any) => <div><span>{title}</span>{children}{right}</div>,
}));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function mount(entry?: string) {
  const View = (await import('./_JsonStudioView')).default;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry={entry} fullscreen={false} /></Tooltip.Provider>); });
  await wait(450);
  return host;
}
const click = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); };
const dbl = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }); };
const button = (el: HTMLElement, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label)!;
const typeArea = async (input: HTMLTextAreaElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const key = async (el: Element, k: string) => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); }); };
const editorText = (el: HTMLElement) => (el.querySelector('[data-testid="editor"]') as HTMLTextAreaElement).value;

describe('JSON Studio view', () => {
  it('renders a virtualised tree, expands and collapses', async () => {
    const el = await mount('json-viewer');
    const tree = el.querySelector('[role="tree"]')!;
    expect(tree.textContent).toContain('"Devvy Books"');
    expect(tree.textContent).toContain('[ ] 3 items');
    expect(tree.textContent).not.toContain('Frank Herbert');
    expect(el.textContent).toMatch(/\d+ values/);
    await click(button(el, 'Expand all'));
    expect(tree.textContent).toContain('Frank Herbert');
    await click(button(el, 'Collapse all'));
    expect(tree.textContent).not.toContain('Devvy Books');
    expect(tree.querySelectorAll('[role="treeitem"]').length).toBe(3);
  });
  it('edits a value in the tree, writes it back to the text and undoes it', async () => {
    const el = await mount();
    const row = [...el.querySelectorAll('[role="treeitem"]')].find((r) => r.textContent!.includes('"Devvy Books"'))!;
    await dbl(row.querySelector('span[title="Double-click to edit"]')!);
    const input = row.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('"Devvy Books"');
    await type(input, '"Night Owl"');
    await key(input, 'Enter');
    expect(el.querySelector('[role="tree"]')!.textContent).toContain('"Night Owl"');
    expect(JSON.parse(editorText(el)).store.name).toBe('Night Owl');
    await click(button(el, 'Undo'));
    expect(JSON.parse(editorText(el)).store.name).toBe('Devvy Books');
    await click(button(el, 'Minify'));
    expect(editorText(el)).not.toContain('\n');
    await click(button(el, 'Sort keys'));
    expect(Object.keys(JSON.parse(editorText(el)).store)[0]).toBe('address');
  });
  it('reports invalid JSON with its position and offers a repair', async () => {
    localStorage.setItem('devvy:json-studio:text', '{"a": 1,\n "b": True "c": [1, 2,]');
    const el = await mount();
    expect(el.textContent).toContain('Line 2, column 7');
    expect(el.textContent).toContain('This can be repaired');
    await click(button(el, 'Repair and load'));
    expect(JSON.parse(editorText(el))).toEqual({ a: 1, b: true, c: [1, 2] });
    expect(el.textContent).toMatch(/Repaired:/);
  });
  it('reads JSON5 and says so', async () => {
    localStorage.setItem('devvy:json-studio:text', "{ // settings\n  name: 'x', list: [1, 2,], }");
    const el = await mount();
    expect(el.textContent).toContain('Read as JSON5 / JSONC');
    expect(el.querySelector('[role="tree"]')!.textContent).toContain('"x"');
  });
  it('shows the first array as a table and sorts it', async () => {
    const el = await mount();
    await click(button(el, 'Table'));
    await wait(20);
    expect(el.textContent).toContain('$.store.books · 3 rows · 6 columns');
    const titles = () => [...el.querySelectorAll('[role="table"] [role="row"]')].slice(1).map((r) => r.querySelectorAll('[role="cell"]')[1].textContent);
    expect(titles()).toEqual(['Dune', 'Emma', 'Neuromancer']);
    const price = [...el.querySelectorAll('[role="columnheader"]')].find((h) => h.textContent === 'price')!;
    await click(price);
    expect(titles()).toEqual(['Emma', 'Dune', 'Neuromancer']);
    await click(price);
    expect(titles()).toEqual(['Neuromancer', 'Dune', 'Emma']);
  });
  it('runs JSONPath and JMESPath queries', async () => {
    const el = await mount();
    await click(button(el, 'Query'));
    await wait(400);
    const result = () => (el.querySelector('[data-testid="result"]') as HTMLTextAreaElement).value;
    expect(JSON.parse(result())).toEqual(['Dune', 'Emma']);
    expect(el.textContent).toContain('2 matches');
    await click(button(el, 'JMESPath'));
    await wait(400);
    expect(JSON.parse(result())).toEqual(['Dune', 'Emma']);
    await typeArea(el.querySelector('textarea[aria-label="Query expression"]') as HTMLTextAreaElement, 'length(store.books)');
    await wait(400);
    expect(result()).toBe('3');
  });
  it('opens on jq from its alias, shows error positions, examples, a cheat sheet and saved queries', async () => {
    const el = await mount('jq-playground');
    await wait(900);
    const result = () => (el.querySelector('[data-testid="result"]') as HTMLTextAreaElement).value;
    const area = () => el.querySelector('textarea[aria-label="Query expression"]') as HTMLTextAreaElement;
    expect(area().value).toBe('.store.books[] | select(.price < 10) | .title');
    expect(JSON.parse(result())).toEqual(['Dune', 'Emma']);
    expect(el.textContent).toContain('2 outputs');
    await typeArea(area(), '.store.books | map(');
    await wait(500);
    const alert = el.querySelector('[role="alert"]')!;
    expect(alert.textContent).toMatch(/jq: syntax error.*line 1, column \d+/);
    expect(alert.querySelector('pre')!.textContent).toContain('^');
    const examples = el.querySelector('select[aria-label="Examples"]') as HTMLSelectElement;
    await act(async () => { examples.value = '3'; examples.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(500);
    expect(area().value).toBe('[.store.books[].price] | add');
    expect(Number(result())).toBeCloseTo(28.49);
    await click(button(el, 'Save'));
    await act(async () => { (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(JSON.parse(localStorage.getItem('devvy:json-studio:saved')!)).toEqual([{ name: '[.store.books[].price] | add', lang: 'jq', expr: '[.store.books[].price] | add' }]);
    expect(el.querySelector('select[aria-label="Saved queries"]')!.textContent).toContain('Saved (1)');
    await click(button(el, 'Cheat sheet'));
    expect(el.querySelector('[aria-label="Cheat sheet"]')!.textContent).toContain('select(.price > 5)');
    await click(button(el, 'JSONata'));
    await wait(600);
    expect(JSON.parse(result())).toEqual(['Dune', 'Emma']);
    expect(el.querySelector('[aria-label="Cheat sheet"]')!.textContent).toContain('$sum');
  });
  it('keeps every JSON pane button in a header that wraps in a narrow editor tab', async () => {
    const el = await mount('json-viewer');
    const head = el.querySelector('[data-testid="json-pane-head"]')!;
    expect(head.className).toContain('flex-wrap');
    for (const label of ['Format', 'Open a file', 'Load sample', 'Copy JSON', 'Download JSON', 'Clear']) expect(button(head as HTMLElement, label)).toBeTruthy();
  });
});
