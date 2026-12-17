import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { setRuntimeForTests, type Offer, type PyAnswer, type PyRuntime } from '../data/_pyRuntime';
import { MARK } from './_practiceHarness';

vi.setConfig({ testTimeout: 30000 });
// The code editor is CodeMirror, which jsdom cannot lay out: a plain textarea stands in for it.
vi.mock('~/workbench/CodeEditor', () => ({
  default: ({ value, onChange }: { value: string; onChange?: (v: string) => void }) => <textarea data-testid="editor" value={value} readOnly={!onChange} onChange={(e) => onChange?.(e.target.value)} />,
}));

const KEY = 'devvy.practice.v1';
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('coding practice screen', () => {
  let root: Root | null = null, host: HTMLDivElement;
  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); setRuntimeForTests(null); localStorage.clear(); });

  async function mount() {
    Object.defineProperty(window, 'innerWidth', { value: 1400, configurable: true });
    const View = (await findEntry('coding-practice')!.tool.view!()).default as ComponentType<ToolViewProps>;
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId="t1" fullscreen={false} /></Tooltip.Provider>); });
    await settle();
  }
  const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
  const click = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); await settle(10); };

  it('lists the hundred problems by section and opens the first with Python starter code', async () => {
    await mount();
    expect(host.querySelectorAll('nav[aria-label="Problems"] button').length).toBe(100);
    expect(host.textContent).toContain('0/100 solved');
    expect(host.querySelector('h2')!.textContent).toMatch(/^\d+\. /);
    expect((host.querySelector('[data-testid="editor"]') as HTMLTextAreaElement).value).toMatch(/^(#.*\n)*(def |class )/);
  });

  it('asks before downloading Python in the web app, then runs and marks the problem solved', async () => {
    localStorage.setItem(KEY, JSON.stringify({ last: 'two-sum', lang: 'python' }));
    let offer: Offer | null = { runtime: 'web', title: 'Python', bytes: 12_000_000, detail: 'Downloaded once from this site and kept by the browser.' };
    let runs = 0;
    const ok = (stdout: string): PyAnswer => ({ ok: true, stdout, stderr: '', error: '', result: { kind: 'none' }, frames: [] });
    const rt: PyRuntime = {
      kind: 'web', missing: async () => offer, fetch: async () => { offer = null; },
      upload: async () => '', sql: async () => ok(''), export: async () => new Blob(), cancel: async () => {}, close: () => {},
      // Echo each test's expected answer back, as a correct solution would.
      run: async (code) => {
        runs++;
        const program = JSON.parse(/^exec\(compile\((".*"), "solution\.py"/s.exec(code)![1]) as string;
        const tests = JSON.parse(JSON.parse(/__TESTS = json\.loads\((".*")\)/.exec(program)![1])) as { out: unknown }[];
        return ok(tests.map((t, i) => `${MARK}${JSON.stringify({ i, got: t.out, ms: 1 })}`).join('\n'));
      },
    };
    setRuntimeForTests(async () => rt);
    await mount();
    expect(host.querySelector('h2')!.textContent).toBe('1. Two Sum');

    await click(button('Submit'));
    const prompt = host.querySelector('[data-testid="practice-download"]')!;
    expect(prompt.textContent).toContain('Download Python once');
    expect(runs).toBe(0);
    // Being asked is not an attempt.
    expect(JSON.parse(localStorage.getItem(KEY)!).tried?.['two-sum']).toBeUndefined();

    await click(button('Download and run'));
    expect(runs).toBe(1);
    expect(host.textContent).toContain('Accepted: every test passes');
    const saved = JSON.parse(localStorage.getItem(KEY)!);
    expect(saved.done['two-sum'].lang).toBe('python');
    expect(host.textContent).toContain('1/100 solved');
  });
});
