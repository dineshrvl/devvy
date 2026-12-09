import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// These tests import whole screens; under a full parallel run the first import alone can take several seconds.
vi.setConfig({ testTimeout: 30000 });

// Mermaid measures text with the browser's layout engine, which jsdom does not have. The stand-in keeps the
// contract the app relies on: parse rejects bad text, render returns an <svg> that carries the given id.
const calls: { init: any[]; rendered: string[] } = { init: [], rendered: [] };
vi.mock('~/components/ask', () => ({ askConfirm: vi.fn(async () => true), askText: vi.fn(async () => null), tell: vi.fn(async () => undefined) }));
vi.mock('mermaid', () => ({
  default: {
    initialize: (c: any) => { calls.init.push(c); },
    parse: async (code: string) => {
      if (!/^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|mindmap|timeline|gitGraph|journey|quadrantChart|xychart)/.test(code)) {
        throw new Error(`Parse error on line 1:\n${code.split('\n')[0]}\n^\nExpecting 'graph', got 'NAME'\nmermaid version 11.0.0`);
      }
      return true;
    },
    render: async (id: string, code: string) => { calls.rendered.push(code); return { svg: `<svg id="${id}" width="100%" style="max-width: 320px;" viewBox="0 0 320 180" role="graphics-document"><text>${code.split('\n')[0]}</text></svg>` }; },
  },
}));
vi.mock('~/workbench/CodeEditor', () => ({
  default: ({ value, onChange }: { value: string; onChange?: (v: string) => void }) => <textarea data-testid="editor" value={value} onChange={(e) => onChange?.(e.target.value)} />,
}));
vi.mock('~/workbench/Workbench', () => ({ Handle: () => <div />, PaneHead: ({ title, children, right }: any) => <div><span>{title}</span>{children}{right}</div> }));

import { mdToHtml, htmlDocument, printDocument } from './_md';
import { MERMAID_TEMPLATES, hasMermaid, mermaidInHtml, mermaidMessage, renderMermaid, standaloneSvg, svgBox } from './_mermaid';
import tool from './mermaid';
import markdown from './markdown';
import { withDefaults } from '~/core/runner';

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }; });
let root: Root | null = null, host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); });
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe('Mermaid rendering', () => {
  it('draws a diagram with SVG text labels and strict security', async () => {
    const svg = await renderMermaid('flowchart TD\n  A --> B', 'neutral');
    expect(svg).toMatch(/^<svg id="dv-mermaid-\d+"/);
    expect(calls.init.at(-1)).toMatchObject({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', htmlLabels: false, flowchart: { htmlLabels: false } });
  });
  it('reports a mistake with the line, without the version footer', async () => {
    await expect(renderMermaid('flowchrt TD\n A-->B')).rejects.toThrow(/^Parse error on line 1:[\s\S]*Expecting 'graph', got 'NAME'$/);
    expect(mermaidMessage(new Error('Bad thing\nmermaid version 11.4.1'))).toBe('Bad thing');
    await expect(renderMermaid('   ')).rejects.toThrow(/empty/);
  });
  it('every template is a diagram type the parser accepts', async () => {
    expect(MERMAID_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    for (const t of MERMAID_TEMPLATES) expect(await renderMermaid(t.code), t.id).toContain('<svg');
  });
  it('makes a standalone SVG file with a fixed size', () => {
    const out = standaloneSvg('<svg id="x" width="100%" style="max-width: 320px;" viewBox="0 0 320.4 180" role="img"><text>a<br>b</text></svg>', '#ffffff');
    expect(out).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg id="x" viewBox="0 0 320.4 180" role="img" xmlns="http:\/\/www.w3.org\/2000\/svg" width="321" height="180"><rect width="100%" height="100%" fill="#ffffff"\/>/);
    expect(out).toContain('a<br/>b');
    expect(svgBox('<svg viewBox="0 -10 99.2 40">')).toEqual({ width: 100, height: 40 });
  });
});

describe('Mermaid in Markdown', () => {
  const MD = '# Plan\n\n```mermaid\nflowchart LR\n  A["x < y & z"] --> B\n```\n\nText between.\n\n```mermaid\nnot a diagram\n```\n\n```js\nconst a = 1;\n```\n';
  it('replaces mermaid blocks with inline SVG and shows errors in place', async () => {
    const html = await mdToHtml(MD, { mermaid: true, headingIds: true });
    expect(html).toContain('<h1 id="plan">Plan</h1>');
    expect(html).toMatch(/<figure class="mermaid"><svg id="dv-mermaid-\d+"[^>]*>/);
    expect(calls.rendered.at(-1)).toBe('flowchart LR\n  A["x < y & z"] --> B');
    expect(html).toMatch(/<div class="mermaid-error" role="alert"><strong>This Mermaid diagram could not be drawn<\/strong><pre>Parse error on line 1:[\s\S]*?<\/pre><pre><code>not a diagram<\/code><\/pre><\/div>/);
    expect(html).toContain('<p>Text between.</p>');
    expect(html).toContain('language-js');
    expect(html).not.toContain('language-mermaid');
  });
  it('leaves the blocks as code when not asked', async () => {
    const html = await mdToHtml(MD);
    expect(hasMermaid(html)).toBe(true);
    expect(html).not.toContain('<figure');
    expect(await mermaidInHtml('<p>none</p>')).toBe('<p>none</p>');
  });
  it('the page and print stylesheets size the diagrams', () => {
    expect(htmlDocument('<p>x</p>')).toContain('figure.mermaid svg{max-width:100%');
    expect(printDocument('<p>x</p>')).toContain('figure.mermaid{margin:1em 0;text-align:center;break-inside:avoid}');
  });
  it('Markdown to HTML draws diagrams by default and can keep the code', async () => {
    const mode = markdown.modes!.find((m) => m.id === 'markdown-to-html')!;
    const run = (opt: Record<string, unknown>) => mode.run({ input: { src: MD }, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<any>;
    expect((await run({})).parts[0].output.value).toContain('<figure class="mermaid"><svg');
    expect((await run({ mermaid: false })).parts[0].output.value).toContain('language-mermaid');
  });
});

describe('Mermaid diagram screen', () => {
  async function mount(entry?: string) {
    const View = (await tool.view!()).default;
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry={entry} fullscreen={false} /></Tooltip.Provider>); });
    await wait(450);
    return host;
  }
  const typeIn = async (el: HTMLElement, value: string) => {
    const area = el.querySelector('[data-testid="editor"]') as HTMLTextAreaElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value); area.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(450);
  };
  it('is a custom screen with search entries', () => {
    expect(tool.id).toBe('mermaid-studio');
    expect(tool.aliases!.map((a) => a.id)).toEqual(['mermaid-editor', 'flowchart-maker', 'sequence-diagram', 'gantt-chart']);
    expect(tool.help!.summary).toBeTruthy();
  });
  it('draws the template, keeps the last good drawing on a mistake, and switches template', async () => {
    const el = await mount();
    const preview = () => el.querySelector('[data-testid="mermaid-preview"]')!;
    expect(preview().querySelector('svg text')!.textContent).toBe('flowchart TD');
    expect(el.textContent).toContain('320 x 180 px');
    await typeIn(el, 'flowchrt TD\n  A --> B');
    expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/has a mistake\. The last good drawing is still shown\.Parse error on line 1/);
    expect(preview().querySelector('svg')).toBeTruthy();
    await typeIn(el, '```mermaid\npie\n  "a" : 1\n```');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(preview().querySelector('svg text')!.textContent).toBe('pie');
    const select = el.querySelector('select[aria-label="Template"]') as HTMLSelectElement;
    await act(async () => { select.value = 'gantt'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(450);
    expect(preview().querySelector('svg text')!.textContent).toBe('gantt');
    expect(JSON.parse(localStorage.getItem('devvy:mermaid:code')!)).toMatch(/^gantt/);
  });
  it('opens on the matching template from a search entry', async () => {
    const el = await mount('sequence-diagram');
    expect((el.querySelector('[data-testid="editor"]') as HTMLTextAreaElement).value).toMatch(/^sequenceDiagram/);
  });
});
