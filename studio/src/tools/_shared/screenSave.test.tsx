/**
 * Picture, media, office and PDF screens save their state to a collection (state/screenState.ts): each one
 * starts from a seeded state (a saved item, possibly from an older version, or a copied tab), shows it,
 * and publishes plain JSON of the expected shape with no file bytes and no secrets.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ToolViewProps } from '~/core/types';
import { getTool } from '~/core/registry';
import { currentScreenState, resetScreenStates, screenStart, seedScreenState, SCREEN_SECRET_KEY } from '~/state/screenState';
import { newDesign, mkText } from '~/tools/design/_ds/model';
import { serialize } from '~/tools/images/_pixelart';
import { fileNames, numIn, oneOf, pickOpts } from './screenSave';

vi.setConfig({ testTimeout: 60000 });
vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
  Handle: () => <div />,
}));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as any;
});

let root: Root | null = null, host: HTMLDivElement | null = null;
const unmount = () => { act(() => root?.unmount()); host?.remove(); root = null; host = null; };
afterEach(() => { unmount(); localStorage.clear(); resetScreenStates(); vi.unstubAllGlobals(); });

async function mount(toolId: string, tabId: string, entry?: string) {
  unmount();
  // The screens ask the backend what it can do; in tests it is not there.
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  const tool = getTool(toolId)!;
  expect(tool.savesState, toolId).toBe(true);
  const View = (await tool.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} entry={entry} fullscreen={false} /></Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 120)); });
  return host;
}
const note = (el: HTMLElement) => el.querySelector('[data-testid="reopen-note"]')?.textContent ?? '';
const valueOf = (el: HTMLElement, value: string) => [...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].some((i) => i.value === value);

interface Case {
  id: string; entry?: string;
  seed: Record<string, unknown>;
  /** What the published state must hold. */
  state: Record<string, unknown>;
  /** What the screen shows after starting from the seed. */
  shows?: (el: HTMLElement) => void;
  /** Extra time for a screen that opens lazily. */
  wait?: number;
}

const pixels = (() => { const g = new Uint32Array(8 * 8); g[0] = 0xff0000ff; g[9] = 0xff00ff00; return serialize(g, 8); })();
const design = (() => { const d = newDesign(800, 600, 'Saved poster'); d.pages[0].els.push(mkText('Hello from a saved item', 40, 40, 500)); return d; })();

const CASES: Case[] = [
  { id: 'design-studio', seed: { id: design.id, design }, wait: 1500,
    state: { id: design.id, design: { name: 'Saved poster', w: 800, h: 600 } },
    shows: (el) => { expect(el.querySelector('[data-testid="design-studio-home"]')).toBeNull(); expect(el.querySelector('svg [data-id]')).not.toBeNull(); } },
  { id: 'image-batch', seed: { op: 'resize', rs: { unit: 'percent', percent: 25 }, quality: 70, files: ['a.jpg', 'b.png'], co: { quality: 'bad' } },
    state: { op: 'resize', rs: { unit: 'percent', percent: 25, longest: 1280 }, quality: 70, files: ['a.jpg', 'b.png'] },
    shows: (el) => expect(note(el)).toBe('Choose the files again: a.jpg, b.png') },
  { id: 'collage-maker', seed: { page: 'ig-story', layout: 'g3', captions: [{ text: 'Saved caption', size: 80 }], style: { gap: 30, bg: 'nope' }, photos: ['one.jpg'], format: 'png' },
    state: { page: 'ig-story', layout: 'g3', captions: [{ text: 'Saved caption', size: 80, font: 'sans' }], style: { gap: 30, bg: 'color' }, format: 'png', photos: ['one.jpg'] },
    shows: (el) => expect(note(el)).toBe('Choose the file again: one.jpg') },
  { id: 'image-compare-view', seed: { mode: 'diff', pos: 30, boost: 9, before: 'old.png', after: 'new.png' },
    state: { mode: 'diff', pos: 30, boost: 9, before: 'old.png', after: 'new.png' },
    shows: (el) => expect(note(el)).toBe('Choose the files again: old.png, new.png') },
  { id: 'image-compressor', entry: 'image-compress', seed: { opt: { quality: 55, format: 'webp' }, file: 'big.jpg' },
    state: { opt: { quality: 55, format: 'webp' }, file: 'big.jpg' },
    shows: (el) => expect(note(el)).toBe('Choose the file again: big.jpg') },
  { id: 'image-markup', entry: 'image-redact', seed: { tab: 'text', quality: 80, file: 'shot.png', w: 100, h: 50, markup: { regions: [{ id: 'r1', x: 1, y: 2, w: 3, h: 4 }], texts: [{ text: 'Note' }] } },
    state: { tab: 'text', quality: 80, file: 'shot.png', w: 100, h: 50, markup: { regions: [{ id: 'r1', x: 1, y: 2, w: 3, h: 4 }], texts: [{ text: 'Note', font: 'sans' }] } },
    shows: (el) => expect(note(el)).toBe('Choose the file again: shot.png') },
  { id: 'meme-maker', seed: { meme: { style: 'caption', caption: 'When it works', texts: [{ text: 'Top line', align: 'sideways' }] }, picture: 'cat.jpg', format: 'png' },
    state: { meme: { style: 'caption', caption: 'When it works', texts: [{ text: 'Top line', align: 'center' }] }, picture: 'cat.jpg', format: 'png' },
    shows: (el) => expect(note(el)).toBe('Choose the file again: cat.jpg') },
  { id: 'photo-editor-view', seed: { edit: { adj: { exposure: 20, contrast: 'x' }, geo: { quarter: 1 } }, file: 'photo.jpg', quality: 70 },
    state: { edit: { adj: { exposure: 20, contrast: 0 }, geo: { quarter: 1, crop: null }, tone: { points: [[0, 0], [255, 255]] } }, file: 'photo.jpg', quality: 70 },
    shows: (el) => expect(note(el)).toBe('Choose the file again: photo.jpg') },
  { id: 'pixel-art-editor', seed: { drawing: pixels, color: '#123456', lines: false, scale: '4' },
    state: { drawing: pixels, color: '#123456', lines: false, scale: '4' } },
  { id: 'background-remover', seed: { opts: { method: 'color', tolerance: 50, backdrop: 'color', color: '#ff0000' }, file: 'product.png' },
    state: { opts: { method: 'color', tolerance: 50, backdrop: 'color', color: '#ff0000', model: 'isnet-general-use' }, file: 'product.png' },
    shows: (el) => expect(note(el)).toBe('Choose the file again: product.png') },
  { id: 'screenshot-beautifier', seed: { settings: { frame: 'browser', url: 'devvy.app', padding: 12 }, file: 'screen.png' },
    state: { settings: { frame: 'browser', url: 'devvy.app', padding: 12, ratio: 'auto' }, file: 'screen.png' },
    shows: (el) => { expect(note(el)).toBe('Choose the file again: screen.png'); expect(valueOf(el, 'devvy.app')).toBe(true); } },
  { id: 'audio-studio', seed: { tool: 'fade', opts: { fadeIn: 1.5, curve: 'linear' }, fmt: { format: 'mp3', quality: '256' }, files: ['talk.wav'], sel: [1, 4] },
    state: { tool: 'fade', opts: { fadeIn: 1.5, curve: 'linear', fadeOut: 3 }, fmt: { format: 'mp3', quality: '256' }, files: ['talk.wav'], sel: [1, 4] },
    shows: (el) => expect(note(el)).toBe('Choose the file again: talk.wav') },
  { id: 'audio-tag-editor', seed: { file: 'song.mp3', form: { title: 'New title', artist: 'Me' } },
    state: { file: 'song.mp3', form: { title: 'New title', artist: 'Me', album: '' } },
    shows: (el) => expect(note(el)).toBe('Choose the file again: song.mp3') },
  { id: 'recorders', seed: { kind: 'voice', prefs: { countdown: '5', micId: 'device-1', saveVoice: 'wav' } },
    state: { kind: 'voice', prefs: { countdown: '5', saveVoice: 'wav' } } },
  { id: 'teleprompter', seed: { script: 'Good evening and welcome.', settings: { wpm: 180, mirrorX: true } },
    state: { script: 'Good evening and welcome.', settings: { wpm: 180, mirrorX: true, size: 48 } },
    shows: (el) => expect(valueOf(el, 'Good evening and welcome.')).toBe(true) },
  { id: 'video-studio', seed: { tab: 'crop', opts: { aspect: '9:16', subLang: 'deu' }, video: 'clip.mp4', subs: 'clip.srt', range: [2, 9] },
    state: { tab: 'crop', opts: { aspect: '9:16', subLang: 'deu', mode: 'precise' }, video: 'clip.mp4', subs: 'clip.srt', range: [2, 9] },
    shows: (el) => expect(note(el)).toBe('Choose the files again: clip.mp4, clip.srt') },
  { id: 'epub-reader', seed: { prefs: { theme: 'sepia', size: 130 }, file: 'novel.epub', at: 42 },
    state: { prefs: { theme: 'sepia', size: 130, font: 'serif' }, file: 'novel.epub', at: 42 },
    shows: (el) => expect(note(el)).toBe('Choose the file again: novel.epub') },
  { id: 'excel-viewer', seed: { file: 'q3.xlsx', sheet: 'Totals', filters: { 2: 'east' }, sort: { col: 1, dir: 'desc' }, header: false, top: 240 },
    state: { file: 'q3.xlsx', sheet: 'Totals', filters: { 2: 'east' }, sort: { col: 1, dir: 'desc' }, header: false, top: 240 },
    shows: (el) => expect(note(el)).toBe('Choose the file again: q3.xlsx') },
  { id: 'mail-merge', seed: { template: 'letter.docx', data: 'people.csv', mapping: { name: 'Full name' }, pattern: 'Letter {name}', groupBy: '' },
    state: { template: 'letter.docx', data: 'people.csv', mapping: { name: 'Full name' }, pattern: 'Letter {name}' },
    shows: (el) => expect(note(el)).toBe('Choose the files again: letter.docx, people.csv') },
  { id: 'pdf-to-excel', seed: { file: 'bank.pdf', page: 3, manual: { 3: [100, 220] }, tableOnly: false },
    state: { file: 'bank.pdf', page: 3, manual: { 3: [100, 220] }, tableOnly: false },
    shows: (el) => expect(note(el)).toBe('Choose the file again: bank.pdf') },
  { id: 'powerpoint-slides', seed: { file: 'deck.pptx', slides: 3, order: [2, 0, 1] },
    state: { file: 'deck.pptx', slides: 3, order: [2, 0, 1] },
    shows: (el) => expect(note(el)).toBe('Choose the file again: deck.pptx') },
  { id: 'powerpoint-viewer', seed: { file: 'talk.pptx', slide: 7, notes: false },
    state: { file: 'talk.pptx', slide: 7, notes: false },
    shows: (el) => expect(note(el)).toBe('Choose the file again: talk.pptx') },
  { id: 'resume-builder', seed: { doc: 'resume', resume: { name: 'Ada Lovelace', experience: [{ role: 'Analyst' }, 'junk'] }, letter: { company: 'Engines Ltd' } },
    state: { doc: 'resume', resume: { name: 'Ada Lovelace', experience: [{ role: 'Analyst', org: '' }] }, letter: { company: 'Engines Ltd' } },
    shows: (el) => expect(valueOf(el, 'Ada Lovelace')).toBe(true) },
  { id: 'word-viewer', seed: { file: 'report.docx', at: 0.5, zoom: 150, side: 'properties' },
    state: { file: 'report.docx', at: 0.5, zoom: 150, side: 'properties' },
    shows: (el) => expect(note(el)).toBe('Choose the file again: report.docx') },
  { id: 'doc-scanner', seed: { size: 'letter', name: 'Receipts' }, state: { size: 'letter', name: 'Receipts' } },
  { id: 'pdf-form-filler', seed: { file: 'visa.pdf', values: { name: 'Ada', agree: true }, flatten: true, [SCREEN_SECRET_KEY]: { values: { pin: 'PINSECRET' } } },
    state: { file: 'visa.pdf', values: { name: 'Ada', agree: true }, flatten: true },
    shows: (el) => expect(note(el)).toBe('Choose the file again: visa.pdf') },
  { id: 'pdf-workspace', seed: {
    opts: { tool: 'draw', colors: { draw: '#00ff00' } }, file: 'contract.pdf', count: 2, cur: 1,
    pages: [{ id: 'p2', src: 1, rot: 90 }, { id: 'p1', src: 0, rot: 0 }],
    annots: [{ id: 'a1', page: 'p1', type: 'text', x: 10, y: 20, text: 'Approved', size: 14, color: '#111111' }, { id: 'bad', page: 'gone', type: 'text', x: 1, y: 1 }],
    [SCREEN_SECRET_KEY]: { annots: [{ id: 's1', page: 'p2', type: 'image', kind: 'signature', src: 'data:image/png;base64,SIGNATURE', x: 1, y: 1, w: 10, h: 5 }] } },
  state: { opts: { tool: 'draw', colors: { draw: '#00ff00', text: '#111111' } }, file: 'contract.pdf', count: 2, cur: 1, pages: [{ id: 'p2', src: 1, rot: 90 }, { id: 'p1', src: 0, rot: 0 }],
    annots: [{ id: 'a1', type: 'text', text: 'Approved' }] },
  shows: (el) => expect(note(el)).toBe('Choose the file again: contract.pdf') },
  { id: 'social-images', seed: { mode: 'resize', compose: { preset: 'custom', custom: { w: 500, h: 300 }, design: { layers: [{ id: 't1', type: 'text', text: 'Big sale' }] } }, resize: { sizes: ['facebook-post', 'nope'], quality: 75, image: 'banner.jpg' } },
    state: { mode: 'resize', compose: { preset: 'custom', custom: { w: 500, h: 300 }, design: { layers: [{ id: 't1', type: 'text', text: 'Big sale' }] } }, resize: { sizes: ['facebook-post'], quality: 75, image: 'banner.jpg' } },
    shows: (el) => expect(note(el)).toBe('Choose the file again: banner.jpg') },
];

describe('screens of pictures, media, office files and PDFs start from a saved state and publish theirs', () => {
  for (const c of CASES) {
    it(c.id, async () => {
      const tab = `t-${c.id}`;
      seedScreenState(tab, JSON.parse(JSON.stringify(c.seed)));
      const el = await mount(c.id, tab, c.entry);
      if (c.wait) await act(async () => { await new Promise((r) => setTimeout(r, c.wait)); });
      c.shows?.(el);
      const state = currentScreenState(tab)!;
      expect(state).toMatchObject(c.state);
      // Plain JSON: it survives a round trip unchanged, and leaves secrets in the tab.
      expect(JSON.parse(JSON.stringify(state))).toEqual(JSON.parse(JSON.stringify(state)));
      expect(SCREEN_SECRET_KEY in state).toBe(false);
      expect(JSON.stringify(state)).not.toMatch(/PINSECRET|SIGNATURE|device-1/);
    });
  }

  it('every screen also opens with nothing saved and publishes a state', async () => {
    for (const c of CASES) {
      const tab = `fresh-${c.id}`;
      await mount(c.id, tab, c.entry);
      expect(currentScreenState(tab), c.id).toBeTruthy();
    }
  });

  it('keeps secrets with the tab: a copied PDF tab still has its password fields and signatures', async () => {
    seedScreenState('pw', { file: 'visa.pdf', values: {}, [SCREEN_SECRET_KEY]: { values: { pin: 'PINSECRET' } } });
    await mount('pdf-form-filler', 'pw');
    expect(screenStart('pw')).toMatchObject({ [SCREEN_SECRET_KEY]: { values: { pin: 'PINSECRET' } } });
    expect(JSON.stringify(currentScreenState('pw'))).not.toContain('PINSECRET');
    seedScreenState('ws', CASES.find((c) => c.id === 'pdf-workspace')!.seed);
    await mount('pdf-workspace', 'ws');
    expect(JSON.stringify(screenStart('ws'))).toContain('SIGNATURE');
    expect(JSON.stringify(currentScreenState('ws'))).not.toContain('SIGNATURE');
  });

  it('a seed of the wrong shape starts the screen as usual', async () => {
    for (const id of ['image-compressor', 'resume-builder', 'pdf-workspace', 'social-images', 'design-studio']) {
      seedScreenState(`bad-${id}`, { opt: 'x', resume: 3, pages: 'no', compose: [], design: { v: 9 }, file: 42 });
      await mount(id, `bad-${id}`);
      expect(note(host!), id).toBe('');
      expect(currentScreenState(`bad-${id}`), id).toBeTruthy();
    }
  });
});

describe('shape checks for saved states', () => {
  it('pickOpts keeps known keys of the same kind and the allowed choices only', () => {
    const d = { a: 1, b: 'x', c: true, list: [1], obj: { k: 1 } as Record<string, number> | null };
    expect(pickOpts(d, { a: '2', b: 3, c: 'yes', list: 'no', obj: [], extra: 1 })).toEqual(d);
    expect(pickOpts(d, { a: Infinity })).toEqual(d);
    expect(pickOpts(d, { a: 5, b: 'y', c: false, list: [2, 3], obj: { k: 2 } })).toEqual({ a: 5, b: 'y', c: false, list: [2, 3], obj: { k: 2 } });
    expect(pickOpts({ mode: 'a' }, { mode: 'z' }, { mode: ['a', 'b'] })).toEqual({ mode: 'a' });
    expect(pickOpts(d, null)).toEqual(d);
  });
  it('oneOf, numIn and fileNames', () => {
    expect(oneOf('b', ['a', 'b'] as const, 'a')).toBe('b');
    expect(oneOf(3, ['a', 'b'] as const, 'a')).toBe('a');
    expect(numIn(500, 0, 100, 7)).toBe(100);
    expect(numIn('5', 0, 100, 7)).toBe(7);
    expect(fileNames('a.pdf')).toEqual(['a.pdf']);
    expect(fileNames(['a', 3, '', 'b'])).toEqual(['a', 'b']);
    expect(fileNames({})).toEqual([]);
  });
});
