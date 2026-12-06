import { describe, expect, it } from 'vitest';
import { MD_SAMPLE, inlineImages, mdStats, renderMarkdown, slugify, splitFrontMatter, standaloneHtml, toggleLinePrefix, toggleWrap } from '@/misc/markdown';

describe('markdown rendering', () => {
  it('renders GitHub-flavoured Markdown', () => {
    const { html } = renderMarkdown('| a | b |\n|:--|--:|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~gone~~ https://example.org');
    expect(html).toContain('<table>'); expect(html).toMatch(/<th[^>]*>a<\/th>/);
    expect(html).toMatch(/<input[^>]*checked/); expect(html).toMatch(/type="checkbox"/);
    expect(html).toContain('<del>gone</del>');
    expect(html).toContain('<a href="https://example.org"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
  it('adds heading anchors and a table of contents with unique ids and source lines', () => {
    const r = renderMarkdown('# Hello World\n\ntext\n\n## Hello World\n\n### `code` & more');
    expect(r.toc).toEqual([
      { level: 1, text: 'Hello World', id: 'hello-world', line: 1 },
      { level: 2, text: 'Hello World', id: 'hello-world-1', line: 5 },
      { level: 3, text: 'code & more', id: 'code--more', line: 7 },
    ]);
    expect(r.html).toContain('<h1 id="hello-world">'); expect(r.html).toContain('href="#hello-world-1"');
    expect(slugify('Ünïcode Title!')).toBe('ünïcode-title');
  });
  it('highlights code and leaves unknown languages escaped', () => {
    const { html } = renderMarkdown('```js\nconst a = "<b>";\n```\n\n```nope\n<i>x</i>\n```');
    expect(html).toContain('hljs-keyword'); expect(html).toContain('language-js');
    expect(html).toContain('&lt;i&gt;x&lt;/i&gt;');
    expect(html).not.toContain('<i>x</i>');
  });
  it('renders maths with KaTeX, and leaves prices alone', () => {
    const r = renderMarkdown('Euler: $e^{i\\pi}+1=0$ costs $5 and $10.\n\n$$\n\\frac{a}{b}\n$$');
    expect(r.html).toContain('class="katex"'); expect(r.html).toContain('<math');
    expect(r.html).toContain('costs $5 and $10');
    expect(r.html).toContain('md-math');
    const ml = renderMarkdown('$x^2$', { mathOutput: 'mathml' });
    expect(ml.html).toContain('<math'); expect(ml.html).not.toContain('katex-html');
    expect(renderMarkdown('$x^2$', { math: false }).html).toContain('$x^2$');
  });
  it('renders footnotes with back links, numbered in order of use', () => {
    const r = renderMarkdown('First[^b] and second[^a] and again[^b]. Missing[^zz].\n\n[^a]: Note **A**.\n[^b]: Note B\n    continues here.');
    expect(r.footnotes).toBe(2);
    expect(r.html).toMatch(/<sup class="md-fn-ref"><a href="#fn-b" id="fnref-b">1<\/a><\/sup>/);
    expect(r.html).toMatch(/href="#fn-a" id="fnref-a">2</);
    expect(r.html).toContain('id="fnref-b-2"');
    expect(r.html).toContain('[^zz]');
    expect(r.html).toMatch(/<li id="fn-b"><p>Note B\s+continues here\./);
    expect(r.html).toContain('<strong>A</strong>');
    expect(r.html.indexOf('id="fn-b"')).toBeLessThan(r.html.indexOf('id="fn-a"'));
  });
  it('reads YAML front matter and keeps it out of the body', () => {
    const r = renderMarkdown('---\ntitle: Notes\ntags: [a, b]\n---\n# Body');
    expect(r.frontMatter).toEqual({ title: 'Notes', tags: ['a', 'b'] });
    expect(r.html).not.toContain('title: Notes');
    expect(r.toc[0].line).toBe(5);
    expect(renderMarkdown('---\na: [1\n---\nx').frontMatterError).toBeTruthy();
    expect(splitFrontMatter('no front matter').raw).toBeNull();
  });
  it('sanitises HTML', () => {
    const { html } = renderMarkdown('<script>alert(1)</script><img src=x onerror="alert(1)"> <a href="javascript:alert(1)">x</a>\n\n<details><summary>s</summary>body</details>');
    expect(html).not.toContain('<script'); expect(html).not.toContain('onerror'); expect(html).not.toContain('javascript:');
    expect(html).toContain('<details>');
  });
  it('marks blocks with their source line for scroll sync', () => {
    const { html } = renderMarkdown('# A\n\npara one\nstill one\n\n- x\n- y\n\nlast', { lineAttrs: true });
    expect([...html.matchAll(/data-line="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([1, 3, 6, 9]);
  });
  it('resolves pasted images', () => {
    const images = { a1: 'data:image/png;base64,AAAA' };
    expect(renderMarkdown('![shot](devvy-img:a1)', { images }).html).toContain('src="data:image/png;base64,AAAA"');
    expect(inlineImages('![shot](devvy-img:a1) ![x](devvy-img:zz)', images)).toBe('![shot](data:image/png;base64,AAAA) ![x](devvy-img:zz)');
  });
  it('renders the sample without leftovers', () => {
    const r = renderMarkdown(MD_SAMPLE);
    expect(r.frontMatter).toMatchObject({ title: 'Release notes' });
    expect(r.toc.map((t) => t.text)).toEqual(['Release notes', 'Tasks', 'Table', 'Code', 'Maths']);
    expect(r.footnotes).toBe(1);
  });
});

describe('markdown export and editing', () => {
  it('builds a standalone document with embedded styles', () => {
    const r = renderMarkdown('# T\n\n$x$', { mathOutput: 'mathml' });
    const doc = standaloneHtml(r.html, { title: 'A <b>', theme: 'auto', toc: r.toc });
    expect(doc.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(doc).toContain('<title>A &lt;b&gt;</title>');
    expect(doc).toContain('prefers-color-scheme: dark'); expect(doc).toContain('.devvy-md pre');
    expect(doc).toContain('class="md-toc"');
    expect(doc).not.toMatch(/<link|<script|(?:src|href)="https?:/);
    expect(standaloneHtml('x', { theme: 'dark' })).toContain('--md-bg:#0f1013');
  });
  it('counts words, characters and reading time', () => {
    const s = mdStats('# Title\n\nOne two three, it\'s **four**.\n\n```\ncode is not counted\n```');
    expect(s.words).toBe(6); expect(s.lines).toBe(7); expect(s.readingMinutes).toBe(1);
    expect(mdStats('')).toMatchObject({ words: 0, lines: 0, readingMinutes: 0 });
  });
  it('toggles inline marks and line prefixes', () => {
    expect(toggleWrap('a word b', 2, 6, '**')).toEqual({ text: 'a **word** b', start: 4, end: 8 });
    expect(toggleWrap('a **word** b', 4, 8, '**')).toEqual({ text: 'a word b', start: 2, end: 6 });
    expect(toggleWrap('a **word** b', 2, 10, '**')).toEqual({ text: 'a word b', start: 2, end: 6 });
    expect(toggleWrap('ab', 1, 1, '`', 'code')).toEqual({ text: 'a`code`b', start: 2, end: 6 });
    expect(toggleLinePrefix(['a', 'b'], '- ')).toEqual(['- a', '- b']);
    expect(toggleLinePrefix(['- a', '- b'], '- ')).toEqual(['a', 'b']);
    expect(toggleLinePrefix(['a', 'b'], '1. ')).toEqual(['1. a', '2. b']);
    expect(toggleLinePrefix(['# a'], '## ')).toEqual(['## a']);
  });
});

/* ----- the screen itself, mounted with real data (editors and charts are stand-ins) ----- */
import { afterEach, beforeAll, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('echarts-for-react', () => ({ default: () => createElement('div', { 'data-testid': 'chart' }) }));

let root: Root | null = null; let host: HTMLElement | null = null;
// React flushes updates when an act() scope ends, so wait in short slices to let chains of effects run
const settle = async (ms = 1200) => { for (let t = 0; t < ms; t += 60) await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); };
async function mountView(load: () => Promise<{ default: unknown }>, tabId: string) {
  const View = (await load()).default as ComponentType<{ tabId: string; fullscreen: boolean }>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId, fullscreen: false })); });
  await settle();
  return host;
}
const editors = () => [...host!.querySelectorAll('[data-testid=editor]')].map((e) => e.textContent ?? '');
const click = async (label: string) => {
  const b = [...host!.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`no button "${label}"`);
  await act(async () => { b.click(); }); await settle(300);
};
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  delete (globalThis as any).Worker; // the JSON client then runs its engine inline
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; localStorage.clear(); });

describe('the screen', () => {
  it('shows the sample with its preview, contents and counts, and stores the text with the tab', async () => {
    const h = await mountView(() => import('./_views/MarkdownVisualizer'), 'md1');
    const article = h.querySelector('article.devvy-md')!;
    expect(article.querySelector('h1')!.textContent).toContain('Release notes');
    expect(article.querySelector('table')).not.toBeNull(); expect(article.querySelector('.katex')).not.toBeNull();
    expect(article.querySelector('input[type=checkbox]')).not.toBeNull(); expect(article.querySelector('.md-footnotes')).not.toBeNull();
    expect(article.querySelectorAll('[data-line]').length).toBeGreaterThan(8);
    expect(h.textContent).toContain('Front matter'); expect(h.textContent).toMatch(/\d+ words · \d[\d,]* characters · \d+ lines · 1 min read/);
    await click('Contents');
    expect([...h.querySelectorAll('button')].filter((b) => ['Tasks', 'Table', 'Code', 'Maths'].includes(b.textContent ?? ''))).toHaveLength(4);
    await click('Preview');
    expect(h.querySelector('[data-testid=editor]')).toBeNull();
    await settle(600);
    expect(JSON.parse(localStorage.getItem('devvy:legacy:md1')!).data).toMatchObject({ viewMode: 'preview' });
  });
});
