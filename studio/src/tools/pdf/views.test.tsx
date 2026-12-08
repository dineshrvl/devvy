import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import type { ToolViewProps } from '~/core/types';
import { ocrBackend, pdfBackend, type OcrLanguage } from './_backend';
import { asFile, makeForm, makePdf } from './_testkit';

// pdf.js needs a real canvas and a worker. The views only need page sizes from it here, and the text runs a test sets.
const pdfText = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('./_pdfjs', () => {
  const page = { getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 600 * scale }), render: () => ({ promise: Promise.resolve(), cancel() {} }) };
  return {
    openPdf: async () => ({ numPages: 1, getPage: async () => page }), closePdf: async () => {},
    renderPage: async () => { throw new Error('no canvas in tests'); }, pageItems: async () => ({ items: pdfText.items, width: 400, height: 600 }),
    canvasToBlob: async () => new Blob([]),
  };
});

// Saving goes through the file service; here it hands the bytes to the test instead of the disk.
const saved: { name: string; bytes: Uint8Array }[] = [];
vi.mock('~/platform/files', async (orig) => ({
  ...(await orig<typeof import('~/platform/files')>()),
  saveFileAs: async (name: string, data: Uint8Array) => { saved.push({ name, bytes: data }); return { name, writable: false }; },
}));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
});

let root: Root | null = null;
let host: HTMLElement | null = null;
const realPdf = { ...pdfBackend }, realOcr = { ...ocrBackend };
afterEach(() => { pdfText.items = []; act(() => root?.unmount()); host?.remove(); root = null; localStorage.clear(); Object.assign(pdfBackend, realPdf); Object.assign(ocrBackend, realOcr); });
const settle = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function mount(View: ComponentType<ToolViewProps>, entry?: string) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId="t" entry={entry} fullscreen={false} /></Tooltip.Provider>); });
  await settle();
  return host;
}
const click = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await settle(); };
const button = (el: HTMLElement, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.textContent?.trim().startsWith(label) || b.getAttribute('aria-label') === label)!;
async function dropFile(el: HTMLElement, file: File) {
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { files: [file], types: ['Files'] } });
  await act(async () => { el.firstElementChild!.dispatchEvent(ev); });
  await settle(250);
}
async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}

describe('Fill PDF Form screen', () => {
  it('lists the fields beside the page, outlines them on it and tracks what changed', async () => {
    const View = (await import('./_FormView')).default;
    const el = await mount(View);
    expect(el.textContent).toContain('Open a PDF form to fill it in');
    await dropFile(el, asFile(await makeForm(), 'application.pdf'));
    expect(el.textContent).toContain('application.pdf');
    expect(el.textContent).toContain('9 fields');
    expect(el.textContent).toContain('Required and still empty: Name.');
    // One outline per place a field is drawn: 8 single fields and a radio group with two buttons.
    expect(el.querySelectorAll('svg svg').length).toBe(10);
    expect(el.querySelector('input[type="date"]')).toBeTruthy();
    expect(el.querySelectorAll('input[type="radio"]').length).toBeGreaterThanOrEqual(2);
    expect(button(el, 'Save').disabled).toBe(true);
    const name = [...el.querySelectorAll('input')].find((i) => i.type === 'text' && !i.disabled && !i.placeholder)! as HTMLInputElement;
    await type(name, 'Ada Lovelace');
    expect(el.textContent).toContain('1 changed');
    expect(el.textContent).not.toContain('Required and still empty');
    expect(button(el, 'Save').disabled).toBe(false);
    // The new value is drawn into the field on the page.
    expect([...el.querySelectorAll('svg svg text')].map((t) => t.textContent)).toContain('Ada Lovelace');
    // The read-only total cannot be typed into.
    expect([...el.querySelectorAll('input')].some((i) => i.disabled && (i as HTMLInputElement).value === '42')).toBe(true);
  });
  it('says so when a PDF has no form fields', async () => {
    const View = (await import('./_FormView')).default;
    const el = await mount(View);
    await dropFile(el, asFile(await makePdf(1), 'plain.pdf'));
    expect(el.textContent).toContain('No form fields in this PDF');
  });
});

describe('PDF Studio: text tool', () => {
  it('opens a text box where the page is clicked and keeps the focus in it', async () => {
    const View = (await import('./_StudioView')).default;
    const el = await mount(View, 'pdf-editor');
    await dropFile(el, asFile(await makePdf(1), 'letter.pdf'));
    const svg = [...el.querySelectorAll('svg')].find((s) => (s as SVGElement).style.cursor === 'text')!;
    expect(svg).toBeTruthy();
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 50 });
    await act(async () => { svg.dispatchEvent(down); });
    // Cancelling the pointer-down stops the browser from moving the focus to the studio, which would close the new box at once.
    expect(down.defaultPrevented).toBe(true);
    const box = el.querySelector('textarea')!;
    expect(box).toBeTruthy();
    await type(box, 'Hello');
    await act(async () => { box.dispatchEvent(new FocusEvent('blur')); box.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    await settle();
    expect(el.textContent).toContain('edited');
  }, 30000);
});

describe('PDF Studio: form, search and redact, certificate', () => {
  it('opens on the form tool for its alias and lists the fields', async () => {
    const View = (await import('./_StudioView')).default;
    const el = await mount(View, 'pdf-studio-form');
    await dropFile(el, asFile(await makeForm(), 'application.pdf'));
    expect(el.textContent).toContain('9 fields. When you save here, filled fields become a fixed part of the page.');
    expect(el.querySelectorAll('input[type="radio"]').length).toBeGreaterThanOrEqual(2);
    const name = [...el.querySelectorAll('input')].find((i) => i.type === 'text' && !i.disabled && !i.placeholder && !i.className.includes('w-12'))! as HTMLInputElement;
    await type(name, 'Grace');
    expect(el.textContent).toContain('edited');
  });
  it('marks every match as a pending redaction for review and explains the method', async () => {
    const asked: unknown[] = [];
    // The search runs on this device: with the default method the PDF is not sent anywhere to be searched.
    pdfText.items = [{ str: 'mail a@b.co', x: 10, y: 20, width: 110, height: 10, fontName: 'f', eol: true }, { str: 'and a@b.co', x: 10, y: 40, width: 100, height: 10, fontName: 'f', eol: true }];
    pdfBackend.find = async (_b, q) => { asked.push(q); return { matches: [{ page: 1, kind: 'email', text: 'a@b.co', rects: [{ x: 10, y: 20, w: 60, h: 12 }, { x: 10, y: 40, w: 30, h: 12 }] }, { page: 7, kind: 'email', text: 'gone@page.x', rects: [{ x: 1, y: 1, w: 5, h: 5 }] }], unread_pages: [], truncated: false }; };
    const View = (await import('./_StudioView')).default;
    const el = await mount(View, 'pdf-search-redact-studio');
    await dropFile(el, asFile(await makePdf(1), 'letter.pdf'));
    expect(el.textContent).toContain('Search and redact');
    const box = [...el.querySelectorAll('input')].find((i) => i.placeholder === 'Word or phrase to hide everywhere')! as HTMLInputElement;
    expect(button(el, 'Mark matches').disabled).toBe(true);
    await type(box, 'a@b.co');
    await click(button(el, 'Mark matches'));
    expect(asked).toEqual([]);
    expect(el.textContent).toContain('2 areas marked on 1 page, found on this device, with positions estimated from the width of each line.');
    expect(el.textContent).toContain('Nothing is removed until you save.');
    expect(button(el, 'Clear all 2')).toBeTruthy();
    await click(button(el, 'Dismiss'));
    expect(el.textContent).toContain('2 redactions pending, applied when you save. Method: Devvy backend. The PDF is sent to the backend');
    await click(button(el, 'Clear all 2'));
    expect(el.textContent).not.toContain('redactions pending');
  });
  it('saves filled fields into the page, then redacts on the backend and keeps those pages as text', async () => {
    const { PDFDocument } = await import('pdf-lib');
    pdfText.items = [{ str: 'x', x: 10, y: 20, width: 10, height: 10, fontName: 'f', eol: true }];
    const got: { fields: number; rects: unknown; opts: unknown }[] = [];
    pdfBackend.redact = async (bytes, rects, opts) => {
      got.push({ fields: (await PDFDocument.load(bytes as Uint8Array)).getForm().getFields().length, rects, opts });
      return { bytes: bytes as Uint8Array, report: { pages: [{ page: 1, method: 'content', areas: 1, glyphs: 3 }], raster_pages: [], metadata_removed: 0, layers_removed: 0, signatures_invalidated: false } };
    };
    const View = (await import('./_StudioView')).default;
    const el = await mount(View, 'pdf-studio-form');
    await dropFile(el, asFile(await makeForm(), 'application.pdf'));
    const name = [...el.querySelectorAll('input')].find((i) => i.type === 'text' && !i.disabled && !i.placeholder && !i.className.includes('w-12'))! as HTMLInputElement;
    await type(name, 'Grace Hopper');
    await click(button(el, 'Redact'));
    await type([...el.querySelectorAll('input')].find((i) => i.placeholder === 'Word or phrase to hide everywhere')! as HTMLInputElement, 'x');
    await click(button(el, 'Mark matches'));
    saved.length = 0;
    await click(button(el, 'Save PDF'));
    await settle(400);
    expect(el.textContent).not.toContain('could not be saved');
    // The backend received the form already flattened, with the box for page 1 of the file as opened.
    expect(got).toEqual([{ fields: 0, rects: [{ page: 1, x: 8.8, y: 19.2, w: 12.4, h: 12.4 }], opts: { stripMetadata: false, removeHiddenLayers: false } }]);
    expect(saved.map((f) => f.name)).toEqual(['application-edited.pdf']);
    const out = await PDFDocument.load(saved[0].bytes);
    expect(out.getPageCount()).toBe(1);
    expect(out.getForm().getFields()).toHaveLength(0);
    expect(el.textContent).toContain('Saved application-edited.pdf. 1 form field filled and made part of the page.');
    expect(el.textContent).toContain('Text removed from the file on page 1; the rest of that page is still selectable text.');
  });
  it('signs an unedited PDF as it is, with the box drawn on the page, and clears the password', async () => {
    const sent: any[] = [];
    pdfBackend.sign = async (bytes, o) => { sent.push({ same: bytes instanceof Uint8Array && bytes.length, o }); return { bytes: Uint8Array.of(37, 80, 68, 70), info: { subject: 'Ada', issuer: 'Ada', self_signed: true, field: 'Signature1', level: 'PAdES B-B', visible: false, expired: false } }; };
    const View = (await import('./_StudioView')).default;
    const el = await mount(View, 'pdf-sign-certificate-place');
    const original = await makePdf(1);
    await dropFile(el, asFile(original, 'deal.pdf'));
    const pick = el.querySelector('input[type="file"][accept*=".p12"]') as HTMLInputElement;
    const certFile = new File([Uint8Array.of(1, 2, 3)], 'me.p12');
    Object.defineProperty(pick, 'files', { value: [certFile], configurable: true });
    await act(async () => { pick.dispatchEvent(new Event('change', { bubbles: true })); });
    const pw = el.querySelector('input[type="password"]') as HTMLInputElement;
    await type(pw, 'hunter2');
    saved.length = 0;
    await click(button(el, 'Sign and save'));
    await settle(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].same).toBe(original.length);
    expect(sent[0].o).toMatchObject({ certificate: certFile, certPassword: 'hunter2', box: undefined });
    expect(saved.map((f) => f.name)).toEqual(['deal-signed.pdf']);
    expect(el.textContent).toContain('Signed and saved deal-signed.pdf as Ada (PAdES B-B, invisible).');
    expect(el.textContent).toContain("This certificate is self-signed, so other people's PDF readers will say the signer is not verified.");
    expect((el.querySelector('input[type="password"]') as HTMLInputElement).value).toBe('');
  });
  it('shows the certificate bar with a password box that is never prefilled or stored', async () => {
    const View = (await import('./_StudioView')).default;
    const el = await mount(View, 'pdf-sign-certificate-place');
    await dropFile(el, asFile(await makePdf(1), 'deal.pdf'));
    expect(el.textContent).toContain('Invisible signature');
    expect(el.textContent).toContain('The PDF, certificate and password go to your Devvy backend for signing and are not kept.');
    const pw = el.querySelector('input[type="password"]') as HTMLInputElement;
    expect([pw.value, pw.autocomplete]).toEqual(['', 'off']);
    expect(button(el, 'Sign and save').disabled).toBe(true);
    await type(pw, 'hunter2');
    expect(JSON.stringify(Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i), localStorage.getItem(localStorage.key(i)!)])))).not.toContain('hunter2');
  });
});

describe('OCR Languages screen', () => {
  it('shows installed languages, offers a download with its size, and shows it as installed afterwards', async () => {
    const langs: OcrLanguage[] = [{ code: 'eng', name: 'English', installed: true, downloadable: true, bytes: 4113088, source: 'system' }, { code: 'hin', name: 'Hindi', installed: false, downloadable: true }, { code: 'deu', name: 'German', installed: false, downloadable: true }];
    ocrBackend.list = async () => ({ available: true, folder: '/data/tessdata', languages: langs.map((l) => ({ ...l })) });
    ocrBackend.size = async (code) => (code === 'hin' ? 1_100_000 : 1_500_000);
    let finish: () => void = () => {};
    ocrBackend.download = async (code, onProgress) => { onProgress?.(550_000, 1_100_000); await new Promise<void>((r) => { finish = r; }); langs.find((l) => l.code === code)!.installed = true; langs.find((l) => l.code === code)!.source = 'downloaded'; return 1_100_000; };
    const View = (await import('./_OcrLanguagesView')).default;
    const el = await mount(View);
    expect(el.textContent).toContain('1 installed of 3: English');
    expect(el.textContent).toContain('With Tesseract');
    expect(el.textContent).toContain('/data/tessdata');
    const card = (name: string) => [...el.querySelectorAll('div.rounded-lg')].find((d) => d.textContent?.startsWith(name))! as HTMLElement;
    await click(button(card('Hindi'), 'Download'));
    expect(card('Hindi').textContent).toMatch(/1\.\d+ MB to download/);
    await click(button(card('Hindi'), 'Download 1'));
    expect(card('Hindi').querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('550000');
    expect(card('Hindi').textContent).toMatch(/of 1\.\d+ MB/);
    await act(async () => { finish(); });
    await settle();
    expect(card('Hindi').textContent).toContain('Installed');
    expect(button(card('Hindi'), 'Remove')).toBeTruthy();
    expect(el.textContent).toContain('2 installed of 3');
  });
  it('explains a backend that is not running', async () => {
    ocrBackend.list = async () => { throw new Error('Backend not connected. Start the Devvy backend to use this tool.'); };
    const View = (await import('./_OcrLanguagesView')).default;
    const el = await mount(View);
    expect(el.textContent).toContain('The Devvy backend is not running. Start it to see and download OCR languages.');
  });
});
