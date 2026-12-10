import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { ansiToHtml, notebookStats, notebookToScript, outputHtml, parseNotebook, renderNotebook } from './_notebook';
import { SAMPLE_NOTEBOOK } from './_NotebookView';

vi.setConfig({ testTimeout: 30000 });

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const nb = (cells: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells, ...extra });

describe('notebook outputs', () => {
  it('shows each output type', async () => {
    expect(await outputHtml({ output_type: 'stream', name: 'stdout', text: ['a <b>\n'] })).toBe('<pre class="out stream">a &lt;b&gt;\n</pre>');
    expect(await outputHtml({ output_type: 'stream', name: 'stderr', text: 'warn' })).toContain('stderr');
    const err = await outputHtml({ output_type: 'error', ename: 'ValueError', evalue: 'bad', traceback: ['\x1b[0;31mValueError\x1b[0m: bad'] });
    expect(err).toContain('data-kind="error"');
    expect(err).toContain('ValueError');
    expect(err).not.toContain('\x1b');
    expect(await outputHtml({ output_type: 'error', ename: 'E', evalue: 'x' })).toContain('E: x');
    expect(await outputHtml({ output_type: 'execute_result', data: { 'text/plain': '42' } })).toContain('data-kind="text"');
    const img = await outputHtml({ output_type: 'display_data', data: { 'image/png': `${PNG}\n`, 'text/plain': '<Figure>' }, metadata: { 'image/png': { width: 300 } } });
    expect(img).toContain(`src="data:image/png;base64,${PNG}"`);
    expect(img).toContain('width="300"');
    expect(await outputHtml({ output_type: 'display_data', data: { 'image/png': 'not"base64<' } })).toBe('');
    const svg = await outputHtml({ output_type: 'display_data', data: { 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>' } });
    expect(svg).toContain('data-kind="svg"');
    expect(svg).toMatch(/<img alt="Figure" src="data:image\/svg\+xml/); // as an image: scripts in it never run
    expect(await outputHtml({ output_type: 'display_data', data: { 'application/json': { a: 1 } } })).toContain('&quot;a&quot;: 1');
    expect(await outputHtml({ output_type: 'display_data', data: { 'application/vnd.jupyter.widget-view+json': {}, 'text/plain': 'w' } })).toContain('widget');
    expect(await outputHtml({ output_type: 'display_data', data: { 'application/x-custom': 1 } })).toContain('cannot be shown');
  });

  it('sanitises HTML outputs', async () => {
    const h = await outputHtml({ output_type: 'execute_result', data: { 'text/html': ['<table onclick="x()"><tr><td>1</td></tr></table>', '<script>alert(1)</script><img src=x onerror="y()"><iframe src="https://e.invalid"></iframe>'] } });
    expect(h).toContain('data-kind="html"');
    expect(h).toContain('<td>1</td>');
    expect(h).not.toMatch(/script|onclick|onerror|iframe/);
  });

  it('turns ANSI colours into spans', () => {
    expect(ansiToHtml('\x1b[1;31mError\x1b[0m done')).toBe('<span style="color:#b91c1c;font-weight:600;">Error</span> done');
    expect(ansiToHtml('\x1b[38;2;1;2;3mx\x1b[39m<')).toBe('<span style="color:rgb(1,2,3);">x</span>&lt;');
    expect(ansiToHtml('\x1b[2Kplain')).toBe('plain');
  });
});

describe('notebook files', () => {
  it('reads nbformat 4 with attachments and toggles code, outputs and prompts', async () => {
    const n = parseNotebook(nb([
      { cell_type: 'markdown', source: ['# Title\n', '![plot](attachment:p.png)'], attachments: { 'p.png': { 'image/png': PNG } } },
      { cell_type: 'code', execution_count: 7, source: 'x = 1\nx', outputs: [{ output_type: 'execute_result', execution_count: 7, data: { 'text/plain': '1' } }] },
      { cell_type: 'raw', source: '' },
    ], { metadata: { kernelspec: { display_name: 'Python 3', language: 'python' } } }));
    expect(n).toMatchObject({ title: 'Title', language: 'python', kernel: 'Python 3', nbformat: 4 });
    const all = await renderNotebook(n);
    expect(all).toContain('In [7]:');
    expect(all).toContain('Out[7]:');
    expect(all).toContain(`data:image/png;base64,${PNG}`);
    expect(all).toContain("default-src 'none'");
    expect(all).toContain('<title>Title</title>');
    const noCode = await renderNotebook(n, { showCode: false });
    expect(noCode).not.toContain('In [7]:');
    expect(noCode).toContain('Out[7]:');
    const noOut = await renderNotebook(n, { showOutputs: false });
    expect(noOut).not.toContain('Out[7]:');
    expect(await renderNotebook(n, { showPrompts: false })).toContain('no-prompts');
    expect(notebookToScript(n)).toBe('# # Title\n# ![plot](attachment:p.png)\n\nx = 1\nx\n\n#\n');
  });

  it('reads nbformat 3 worksheets', async () => {
    const n = parseNotebook(JSON.stringify({ nbformat: 3, metadata: { name: 'old' }, worksheets: [{ cells: [
      { cell_type: 'heading', level: 2, source: 'Old' },
      { cell_type: 'code', input: 'print(1)', prompt_number: 3, outputs: [
        { output_type: 'stream', stream: 'stdout', text: '1\n' },
        { output_type: 'pyout', prompt_number: 3, html: '<b>bold</b>', text: 'bold' },
        { output_type: 'pyerr', ename: 'E', evalue: 'v', traceback: ['tb'] },
      ] },
    ] }] }));
    expect(n.nbformat).toBe(3);
    expect(n.cells[0].source).toBe('## Old');
    expect(n.cells[1]).toMatchObject({ source: 'print(1)', execution_count: 3 });
    expect(n.cells[1].outputs.map((o) => o.output_type)).toEqual(['stream', 'execute_result', 'error']);
    const html = await renderNotebook(n);
    expect(html).toContain('<b>bold</b>');
    expect(notebookStats(n)).toMatchObject({ cells: 2, code: 1, markdown: 1, outputs: 3, errors: 1 });
  });

  it('refuses what is not a notebook', () => {
    expect(() => parseNotebook('not json')).toThrow(/not valid JSON/);
    expect(() => parseNotebook('{"a":1}')).toThrow(/no cells/);
  });
});

describe('notebook viewer screen', () => {
  let root: Root | null = null;
  afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });

  it('shows the sample in a sandboxed frame and hides code', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    expect(findEntry('notebook-viewer')!.tool.view).toBeTypeOf('function');
    const { default: Real } = await import('./_NotebookView');
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><Real {...({ tabId: 't1' } as ToolViewProps)} /></Tooltip.Provider>); });
    const sample = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try a sample')!;
    await act(async () => { sample.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    const frame = host.querySelector('[data-testid="notebook-frame"]') as HTMLIFrameElement;
    expect(frame).toBeTruthy();
    expect(frame.getAttribute('sandbox')).toBe('');
    const doc = frame.getAttribute('srcdoc')!;
    expect(doc).toContain('Sales by region');
    expect(doc).toContain('data-kind="error"');
    expect(doc).toContain('data-kind="html"');
    expect(host.textContent).toContain('4 cells: 3 code, 1 markdown');
    expect(host.textContent).toContain('1 error');
    const code = host.querySelector('[role="switch"]') as HTMLElement;
    await act(async () => { code.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect((host.querySelector('[data-testid="notebook-frame"]') as HTMLIFrameElement).getAttribute('srcdoc')).not.toContain('In [1]:');
    expect(parseNotebook(SAMPLE_NOTEBOOK).cells).toHaveLength(4);
  });
});
