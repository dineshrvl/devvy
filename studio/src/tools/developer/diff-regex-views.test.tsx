import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

vi.mock('~/workbench/CodeEditor', () => ({
  default: ({ value, placeholder }: { value: string; placeholder?: string }) => <textarea data-testid="editor" data-ph={placeholder} readOnly value={value} />,
}));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });
const settle = (ms = 450) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function mount(View: ComponentType<ToolViewProps>, entry?: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry={entry} fullscreen={false} /></Tooltip.Provider>); });
  await settle();
  return host;
}
const click = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); };
const button = (el: HTMLElement, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label)!;
const editors = (el: HTMLElement) => [...el.querySelectorAll<HTMLTextAreaElement>('[data-testid="editor"]')].map((t) => t.value);

describe('Diff view', () => {
  it('highlights changed words, merges a change with one click and shows the summary', async () => {
    localStorage.setItem('devvy:diff:text', JSON.stringify({ left: 'keep\nbuy 2 apples\nold line\n', right: 'keep\nbuy 3 apples\nnew one\nextra\n' }));
    const View = (await import('./_DiffView')).default;
    const el = await mount(View, 'diff-checker');
    const diff = el.querySelector('[data-testid="diff"]')!;
    expect(el.textContent).toContain('+3-2');
    expect([...diff.querySelectorAll('span.rounded-\\[2px\\]')].map((s) => s.textContent)).toEqual(['2', '3', 'old line', 'new one']);
    await click(button(el, 'Change 1: copy changed to original'));
    await settle();
    expect(editors(el)[0]).toBe('keep\nbuy 3 apples\nnew one\nextra\n');
    expect(el.textContent).toContain('Identical');
  });
  it('marks a moved block in blue on both sides when Moved lines is on', async () => {
    const fn = ['function total(items) {', '  let sum = 0;', '  for (const it of items) sum += it.price;', '  return sum;', '}'];
    const stay = Array.from({ length: 8 }, (_, i) => `const value${i} = ${i};`);
    localStorage.setItem('devvy:diff:text', JSON.stringify({ left: ['a', ...fn, ...stay, 'z'].join('\n'), right: ['a', ...stay, ...fn, 'z'].join('\n') }));
    const View = (await import('./_DiffView')).default;
    const el = await mount(View, 'diff-checker');
    expect(el.querySelectorAll('[data-moved]')).toHaveLength(0);
    const toggle = [...el.querySelectorAll('label')].find((l) => l.textContent === 'Moved lines')!.querySelector('button')!;
    await click(toggle);
    await settle(100);
    expect(el.textContent).toContain('1 moved block');
    expect([...el.querySelectorAll('[data-moved="out"]')].map((n) => n.textContent)).toEqual(fn);
    expect([...el.querySelectorAll('[data-moved="in"]')].map((n) => n.textContent)).toEqual(fn);
    expect(el.querySelector('[data-moved="out"]')!.getAttribute('title')).toBe('Moved to line 10 of the changed text');
    expect(el.querySelector('[data-moved="in"]')!.getAttribute('title')).toBe('Moved from line 2 of the original');
    await settle(600);
    expect(JSON.parse(localStorage.getItem('devvy:diff:text')!).moves).toBe(true);
  });
  it('merges three versions, shows conflicts with accept buttons and writes conflict markers', async () => {
    const View = (await import('./_DiffView')).default;
    const el = await mount(View, 'three-way-merge');
    await settle(300);
    const result = () => editors(el)[3];
    expect(editors(el)).toHaveLength(4);
    expect(el.textContent).toContain('1 of 1 conflict open');
    expect(el.textContent).toContain('Merged automatically: 1 from mine, 2 from theirs');
    expect(result()).toContain('<<<<<<< mine\nfunction greet(name) {\n  console.log(`Hello, ${name}!`);\n||||||| base');
    expect(result()).toContain('>>>>>>> theirs');
    expect(result()).toContain('const retries = 5;\nconst mode = "fast";\nconst timeout = 2500;');
    expect(result()).toContain('greet("team", "Welcome");');
    await click(button(el, 'Accept theirs'));
    expect(el.textContent).toContain('All conflicts resolved');
    expect(result()).not.toContain('<<<<<<<');
    expect(result()).toContain('function greet(name, greeting = "Hello") {\n  console.log(greeting + " " + name);\n}');
    await click(button(el, 'Both, mine first'));
    expect(result()).toContain('console.log(`Hello, ${name}!`);\nfunction greet(name, greeting = "Hello") {');
    await click(button(el, 'Reset'));
    expect(el.textContent).toContain('1 of 1 conflict open');
    await click(button(el, 'Accept all mine'));
    expect(result()).toContain('console.log(`Hello, ${name}!`);\n}\n\nconst retries = 5;');
    await click(button(el, 'Side by side'));
    expect(el.querySelector('[data-testid="diff"]')).toBeTruthy();
  });
  it('lists removed, changed and added lines in three panes and honours ignore case', async () => {
    localStorage.setItem('devvy:diff:text', JSON.stringify({ left: 'A\nb\nc\n', right: 'a\nB2\nd\ne\n', layout: 'summary', ignoreCase: true }));
    const View = (await import('./_DiffView')).default;
    const el = await mount(View, 'diff-checker');
    const s = el.querySelector('[data-testid="diff-summary"]')!;
    expect(s.textContent).toContain('2 lines changed');
    expect(s.textContent).toContain('1 lines added');
    expect(s.textContent).toContain('1 unchanged');
    expect(s.textContent).toMatch(/Removed0.*Changed2.*Added1/);
  });
});

describe('Regex view', () => {
  it('explains the pattern, runs the tests and exports code', async () => {
    localStorage.setItem('devvy:regex:state', JSON.stringify({ pattern: '^(\\d{3})-\\d+$', flags: 'gm', text: '123-4\nabc', cases: [{ text: '123-4', expect: 'match' }, { text: 'abc', expect: 'match' }] }));
    const View = (await import('./_RegexView')).default;
    const el = await mount(View);
    await click(button(el, 'Explain'));
    expect(el.querySelector('[data-testid="regex-explain"]')!.textContent).toContain('a digit (0-9), exactly 3 times');
    expect(el.querySelector('[data-testid="regex-sentence"]')!.textContent).toContain('Matches the start of a line, then group 1');
    await click(button(el, 'Tests'));
    expect(el.textContent).toContain('1 of 2 pass');
    expect(el.querySelector('[data-testid="regex-tests"]')!.textContent).toContain('did not match');
    await click(button(el, 'should match')); // first test: flip its expectation
    await settle(300);
    expect(el.textContent).toContain('0 of 2 pass');
    await click(button(el, 'Code'));
    expect(el.querySelector('[data-testid="regex-code"]')!.textContent).toContain('const re = /^(\\d{3})-\\d+$/gm;');
    await click(button(el, 'Go'));
    expect(el.querySelector('[data-testid="regex-code"]')!.textContent).toContain('regexp.MustCompile(`(?m)^(\\d{3})-\\d+$`)');
    await click(button(el, 'Reference'));
    expect(el.textContent).toContain('Differences between flavours');
  });
});
