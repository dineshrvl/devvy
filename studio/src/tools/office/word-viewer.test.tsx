import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import tool from './word-viewer';
import View from './_WordViewerView';
import MailView from './_MailMergeView';
import { clearHighlights, docFacts, highlight, outlineTargets } from './_wordView';
import { p, rawDocx, withPicture } from './_wordTestkit';

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); });
const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 40)); }); };
const mount = (view: any) => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root!.render(createElement(Tooltip.Provider, null, createElement(view, { tabId: 't', fullscreen: false })))); };
const button = (label: RegExp) => [...host.querySelectorAll('button')].find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''))!;

describe('search highlighting', () => {
  const html = '<section class="docx"><article><p><span>Dear Ac</span><span><b>me L</b></span><span>td, hello acme ltd</span></p><p>Second <i>ACME</i> paragraph</p><table><tr><td><p>acme in a cell</p></td></tr></table></article></section>';
  it('marks matches that cross formatting runs and restores the page when cleared', () => {
    const el = document.createElement('div');
    el.innerHTML = html;
    const before = el.innerHTML;
    const hits = highlight(el, 'acme ltd');
    expect(hits).toHaveLength(2);
    // the first match is split over three runs, so it has three marks sharing one id
    expect(el.querySelectorAll('mark[data-hit="0"]')).toHaveLength(3);
    expect([...el.querySelectorAll('mark[data-hit="0"]')].map((m) => m.textContent).join('')).toBe('Acme Ltd');
    expect(el.querySelectorAll('mark[data-hit="1"]')).toHaveLength(1);
    expect(el.textContent).toBe('Dear Acme Ltd, hello acme ltdSecond ACME paragraphacme in a cell');
    expect(highlight(el, 'acme')).toHaveLength(4);
    expect(highlight(el, 'ACME', { matchCase: true })).toHaveLength(1);
    expect(highlight(el, 'acme', { limit: 2 })).toHaveLength(2);
    expect(highlight(el, '')).toHaveLength(0);
    clearHighlights(el);
    expect(el.innerHTML).toBe(before);
  });
  it('finds the rendered element of each heading in order', () => {
    const el = document.createElement('div');
    el.innerHTML = '<section class="docx"><article><p>Intro</p><p>Overview</p><p>text</p><p>Overview</p><p>Missing not</p></article></section>';
    const t = outlineTargets(el, [{ level: 1, text: 'Overview', index: 1 }, { level: 2, text: ' Overview ', index: 3 }, { level: 1, text: 'Gone', index: 9 }]);
    const ps = el.querySelectorAll('p');
    expect(t).toEqual([ps[1], ps[3], null]);
  });
});

describe('document facts', () => {
  it('counts words, paragraphs, tables and pictures and reads properties and the outline', async () => {
    const body = p('Annual report', 'Heading1') + p('Four words right here') + p('Details', 'Heading2') + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>cell text</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const f = await docFacts(await withPicture(body));
    expect(f.words).toBe(9);
    expect(f.paragraphs).toBe(4);
    expect(f.tables).toBe(1);
    expect(f.images).toBe(1);
    expect(f.outline).toEqual([{ level: 1, text: 'Annual report', index: 0 }, { level: 2, text: 'Details', index: 2 }]);
    expect(f.props.creator).toBe('Ada Lovelace');
    expect(f.props.title).toBe('Quarterly report');
    expect(f.pageSize).toBe('210 x 297 mm');
    expect(f.comments).toBe(0);
  });
  it('rejects a file that is not a Word document', async () => {
    await expect(docFacts(new Uint8Array([1, 2, 3]))).rejects.toThrow(/could not be read/);
    expect((await docFacts(await rawDocx(p('x')))).outline).toEqual([]);
  });
});

describe('screens', () => {
  it('the viewer mounts with an empty state and disabled tools', () => {
    mount(View);
    expect(host.textContent).toContain('Open a Word document');
    expect(button(/^Print$/).disabled).toBe(true);
    expect(button(/Export PDF/).disabled).toBe(true);
    // Export PDF stays on this device unless the user chooses the engine.
    expect(host.textContent).toContain('PDF on this device');
    expect(button(/Export PDF/).title).toMatch(/nothing is uploaded/);
    expect(host.querySelector('input[aria-label="Find in document"]')).toBeTruthy();
  });
  it('the viewer refuses a file with the wrong extension', async () => {
    mount(View);
    const drop = new Event('drop', { bubbles: true }) as any;
    drop.dataTransfer = { files: [new File(['x'], 'old.doc')], types: ['Files'] };
    await act(async () => { host.firstElementChild!.dispatchEvent(drop); });
    expect(host.textContent).toContain('Choose a .docx file');
  });
  it('mail merge loads the sample, matches fields and enables output', async () => {
    mount(MailView);
    expect(host.textContent).toContain('Open template (.docx)');
    expect(button(/DOCX per record/).disabled).toBe(true);
    await act(async () => { button(/^Sample$/).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await vi.waitFor(async () => { await settle(1); expect(host.textContent).toContain('1 of 3'); }, { timeout: 15_000, interval: 100 });
    expect(host.textContent).toContain('sample-letter.docx');
    expect(host.textContent).toContain('5 rows, 10 columns');
    expect(host.textContent).toContain('{first_name}');
    expect(host.textContent).toContain('all matched');
    expect(host.textContent).toContain('1 of 3');
    expect(button(/DOCX per record/).disabled).toBe(false);
    await act(async () => { button(/Next record/).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.textContent).toContain('2 of 3');
  });
  it('the viewer screen explains each alias in its help', () => {
    expect(tool.view).toBeTypeOf('function');
    const text = [tool.help!.summary, ...tool.help!.steps!, ...tool.help!.notes!].join(' ');
    expect(text).toMatch(/Outline/);
    expect(text).toMatch(/[Ww]ord count/);
    expect(text).toMatch(/properties/);
    expect(text).toMatch(/Export PDF/);
  });
});
