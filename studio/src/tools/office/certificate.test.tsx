import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import type { ToolViewProps } from '~/core/types';
import { findEntry } from '~/core/registry';
import { currentScreenState, resetScreenStates, seedScreenState } from '~/state/screenState';
import tool from './certificate-generator';
import { buildCertificates, certificateZip, cleanFields, fitSize, imageSize, leftEdge, newField, readBackground, sampleBackground, starterFields } from './_certificate';
import { RED_PNG } from '~/tools/pdf/_testkit';

vi.setConfig({ testTimeout: 30000 });
vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
}));
vi.mock('~/tools/pdf/_pdfjs', () => ({ openPdf: async () => { throw new Error('no pdf.js in tests'); }, closePdf: async () => {}, renderPage: async () => { throw new Error('no canvas'); } }));
const saved: { name: string; data: Blob }[] = [];
vi.mock('~/platform/files', async (orig) => ({
  ...(await orig<typeof import('~/platform/files')>()),
  openFile: async () => null,
  saveFileAs: async (name: string, data: Blob) => { saved.push({ name, data }); return { name }; },
}));

describe('certificate logic', () => {
  it('reads a PDF background at its page size and a picture at A4 width', async () => {
    const pdf = await readBackground(await sampleBackground());
    expect([pdf.kind, pdf.width, pdf.height]).toEqual(['pdf', 842, 595]);
    const png = await readBackground(new File([RED_PNG], 'bg.png', { type: 'image/png' }));
    expect([png.kind, png.width, png.height]).toEqual(['image', 842, 842]);
    await expect(readBackground(new File(['x'], 'notes.txt', { type: 'text/plain' }))).rejects.toThrow(/picture \(PNG or JPEG\) or a PDF/);
    expect(await imageSize(new Blob([RED_PNG]), RED_PNG)).toEqual([1, 1]);
  });
  it('starts with the name column and a line for the course', () => {
    const f = starterFields(['Full Name', 'Course', 'Date']);
    expect(f.map((x) => x.text)).toEqual(['{Full Name}', 'for completing {Course}', '{Date}']);
  });
  it('shrinks long text and anchors it by alignment', () => {
    expect(fitSize((s) => s * 10, 20, 400)).toBe(20);
    expect(fitSize((s) => s * 10, 20, 100)).toBe(10);
    expect([leftEdge(100, 40, 'left'), leftEdge(100, 40, 'center'), leftEdge(100, 40, 'right')]).toEqual([100, 80, 60]);
  });
  it('cleans saved fields', () => {
    expect(cleanFields([{ text: '{a}', x: 2, y: -1, size: 999, color: 'red', font: 'comic', align: 'up' }, null, { x: 1 }])).toEqual([
      expect.objectContaining({ text: '{a}', x: 1, y: 0, size: 300, color: '#1f2937', font: 'helvetica', align: 'center' })]);
    expect(cleanFields('nope')).toEqual([]);
  });
  it('makes one PDF per row, one with all, and a ZIP of both', async () => {
    const bg = await readBackground(await sampleBackground());
    const fields = [newField({ text: '{name}', x: 0.5, y: 0.5 }), newField({ text: 'for {course}', y: 0.6, size: 14, font: 'times-italic' })];
    const rows = [{ name: 'Asha Rao', course: 'Fire Safety' }, { name: 'Zażółć Gęślą', course: 'First Aid' }, { name: 'Asha Rao', course: 'Again' }];
    const r = await buildCertificates(bg, fields, rows, 'Certificate {name}');
    expect(r.files.map((f) => f.filename)).toEqual(['Certificate Asha Rao.pdf', 'Certificate Zażółć Gęślą.pdf', 'Certificate Asha Rao-2.pdf']);
    const all = await PDFDocument.load(r.combined);
    expect(all.getPageCount()).toBe(3);
    expect(all.getPage(0).getSize()).toEqual({ width: 842, height: 595 });
    const zip = await JSZip.loadAsync(await (await certificateZip(r)).arrayBuffer());
    expect(Object.keys(zip.files).filter((n) => !n.endsWith('/')).sort()).toEqual(['all-certificates.pdf', 'certificates/Certificate Asha Rao-2.pdf', 'certificates/Certificate Asha Rao.pdf', 'certificates/Certificate Zażółć Gęślą.pdf']);
    await expect(buildCertificates(bg, [newField({ text: '{surname}' })], rows, '')).rejects.toThrow(/no column named "surname"/);
  });
});

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  URL.createObjectURL ??= () => 'blob:x';
  URL.revokeObjectURL ??= () => {};
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); resetScreenStates(); saved.length = 0; });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 300)); });
async function mount(tabId = 't1') {
  const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
  await settle();
}
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  return act(async () => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
}

describe('Certificate Generator screen', () => {
  it('is registered with help, keywords and saved state', () => {
    expect(findEntry('certificate-generator')?.tool).toBe(tool);
    expect(findEntry('bulk-certificates')?.tool).toBe(tool);
    expect(tool.savesState).toBe(true);
    expect(tool.help?.steps?.length).toBeGreaterThan(3);
    expect(tool.keywords).toEqual(expect.arrayContaining(['bulk certificate generator', 'certificate maker with names']));
  });
  it('loads the sample, places the name, edits it, and makes the ZIP', async () => {
    await mount();
    expect(host.textContent).toContain('Try the sample');
    await act(async () => { button('Try the sample').click(); });
    await settle();
    const stage = host.querySelector('[data-testid="stage"]') as HTMLDivElement;
    expect(stage).toBeTruthy();
    const texts = [...stage.querySelectorAll('[data-field]')].map((e) => e.textContent);
    expect(texts).toEqual(['Asha Rao', 'for completing Fire Safety Training', '12 March 2026']);
    // Step to the next row.
    await act(async () => { (host.querySelector('button[aria-label="Next row"]') as HTMLButtonElement).click(); });
    expect(stage.querySelector('[data-field]')!.textContent).toBe('Vikram Shah');
    // Edit the selected text and move it with the keyboard.
    const input = host.querySelector('input[aria-label="Text"]') as HTMLInputElement;
    await type(input, 'Awarded to {name|upper}');
    expect(stage.querySelector('[data-field]')!.textContent).toBe('Awarded to VIKRAM SHAH');
    const first = stage.querySelector('[data-field]') as HTMLDivElement;
    const before = first.style.left;
    await act(async () => { first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })); });
    expect(first.style.left).not.toBe(before);
    // A wrong column is reported and blocks the output.
    await type(input, '{nobody}');
    expect(host.textContent).toContain('There is no column named "nobody"');
    expect(button('ZIP: one PDF each + all').disabled).toBe(true);
    await type(input, '{name}');
    await act(async () => { button('ZIP: one PDF each + all').click(); });
    await settle();
    expect(saved.map((s) => s.name)).toEqual(['sample-certificate-certificates.zip']);
    const zip = await JSZip.loadAsync(await saved[0].data.arrayBuffer());
    expect(Object.keys(zip.files)).toContain('certificates/Certificate Maria Garcia.pdf');
    // The layout, list and background are published for saving to a collection.
    const state = currentScreenState('t1')!;
    expect((state.fields as unknown[]).length).toBe(3);
    expect((state.rows as unknown[]).length).toBe(3);
    expect((state.bg as { kind: string }).kind).toBe('pdf');
  }, 20000);
  it('starts from a saved state', async () => {
    const bg = await sampleBackground();
    const b64 = btoa(String.fromCharCode(...new Uint8Array(await bg.arrayBuffer())));
    seedScreenState('t2', { fields: [{ text: 'Hello {who}', x: 0.5, y: 0.4, size: 30, color: '#000000', font: 'helvetica', align: 'center', maxWidth: 0.8 }], pattern: 'C {who}', rows: [{ who: 'Ada' }], columns: ['who'], dataName: 'w.csv',
      bg: { kind: 'pdf', name: 'bg.pdf', type: 'application/pdf', width: 842, height: 595, data: b64 } });
    await mount('t2');
    expect(host.querySelector('[data-field]')!.textContent).toBe('Hello Ada');
    expect((host.querySelector('input[aria-label="File name pattern"]') as HTMLInputElement).value).toBe('C {who}');
  });
});
