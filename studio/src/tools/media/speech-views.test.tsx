import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transcript } from './_captions';
import type { Addon, Candidate } from './_speech';

const talk = JSON.parse(readFileSync(resolve(__dirname, '../../../../backend/tests/fixtures/captions/talk.json'), 'utf8')) as Transcript;

const fake = vi.hoisted(() => ({
  installed: true, aiKey: null as null | { provider: 'anthropic'; key: string; label: string },
  calls: [] as { op: string; p: Record<string, unknown> }[],
}));
const addon = (name: string, installed: boolean): Addon => ({ name, title: name, version: '1', licence: 'MIT', purpose: '', state: installed ? 'installed' : 'not-installed', size: 32_000_000, platform: 'linux-x64', done: 0, total: 0, error: '' });

vi.mock('./_speech', async (original) => {
  const real = await original<typeof import('./_speech')>();
  const status = { id: 'j', op: 'x', state: 'running', percent: 50, eta: null, speed: null, stage: 'Working', elapsed: 1, error: '', filename: null, media_type: null, size: null, extra: {} };
  return {
    ...real,
    speechState: vi.fn(async () => ({ engine: addon('whispercpp', fake.installed), models: { tiny: addon('whisper-tiny', fake.installed), base: addon('whisper-base', false), small: addon('whisper-small', false) } })),
    installAddon: vi.fn(async (_api: unknown, name: string) => { fake.calls.push({ op: 'install', p: { name } }); fake.installed = true; return addon(name, true); }),
    removeAddon: vi.fn(async (_api: unknown, name: string) => addon(name, false)),
    upload: vi.fn(async (_api: unknown, f: File) => ({ id: 'up1', duration: 88, has_video: f.type.startsWith('video/'), has_audio: true, size: f.size })),
    forgetUpload: vi.fn(async () => undefined),
    transcribe: vi.fn(async (_api: unknown, _src: unknown, p: Record<string, unknown>, o: { onProgress?: (s: unknown) => void }) => {
      fake.calls.push({ op: 'transcribe', p }); o.onProgress?.(status);
      return { ...talk, srt: '', vtt: '', text: '', cues: 0 };
    }),
    burnCaptions: vi.fn(async (_api: unknown, _src: unknown, p: Record<string, unknown>) => { fake.calls.push({ op: 'burn', p }); return { blob: new Blob(['mp4'], { type: 'video/mp4' }), status }; }),
    findClips: vi.fn(async (_api: unknown, _src: unknown, p: Record<string, unknown>) => {
      fake.calls.push({ op: 'find', p });
      const c = (id: string, rank: number, start: number, end: number, score: number): Candidate => ({ id, rank, start, end, duration: end - start, score, reasons: ['Opens with a question'], text: `Clip ${id} text`, hook: null, keywords: [], words_per_second: 2.5, parts: {} });
      return { transcript: talk, target: p.target as number, clips: [c('c1', 1, 10, 40, 82), c('c2', 2, 45, 75, 61)] };
    }),
    exportClip: vi.fn(async (_api: unknown, _src: unknown, p: Record<string, unknown>) => { fake.calls.push({ op: 'export', p }); return { blob: new Blob(['clip'], { type: 'video/mp4' }), status }; }),
  };
});
vi.mock('./_aiRank', async (original) => ({
  ...(await original<typeof import('./_aiRank')>()),
  aiKey: () => fake.aiKey,
  rankWithAi: vi.fn(async (_api: unknown, _key: unknown, cands: Candidate[]) => ({ ordered: [...cands].reverse(), reasons: { c2: 'Better hook' } })),
}));

import AutoCaptionsView from './_AutoCaptionsView';
import AutoClipsView from './_AutoClipsView';
import { rankWithAi } from './_aiRank';

let root: Root | null = null, host: HTMLDivElement | null = null;
const mount = async (el: ReactElement) => {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<TooltipProvider>{el}</TooltipProvider>); });
  await settle(10);
  return host;
};
const settle = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const button = (text: string | RegExp) => [...host!.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text || b.getAttribute('aria-label') === text : text.test(b.textContent ?? '') || text.test(b.getAttribute('aria-label') ?? '')))!;
const click = async (text: string | RegExp) => { const b = button(text); if (!b) throw new Error(`no button ${text}`); await act(async () => { b.click(); }); await settle(10); };
const choose = async (f: File) => {
  const input = host!.querySelector('input[type=file]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [f], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await settle(10);
};
const blobs: Blob[] = [];
const video = () => new File([new Uint8Array(1000)], 'talk.mp4', { type: 'video/mp4' });

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = (b: Blob | MediaSource) => { blobs.push(b as Blob); return `blob:test/${blobs.length}`; };
  URL.revokeObjectURL = () => {};
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLAnchorElement.prototype.click = () => {};
});
beforeEach(() => { fake.installed = true; fake.aiKey = null; fake.calls.length = 0; });
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; blobs.length = 0; });

const props = { tabId: 't', fullscreen: false };

describe('Auto captions screen', () => {
  it('asks to download the speech engine and model first, with their sizes', async () => {
    fake.installed = false;
    await mount(<AutoCaptionsView {...props} />);
    expect(button(/Download the speech engine/).textContent).toMatch(/MB/);
    await click(/Download the speech engine/);
    expect(fake.calls[0]).toEqual({ op: 'install', p: { name: 'whispercpp' } });
    expect(host!.textContent).toContain('Tiny');
    expect(host!.textContent).toContain('Small');
  });

  it('transcribes, shows an editable transcript, saves SRT and burns captions', async () => {
    await mount(<AutoCaptionsView {...props} />);
    await choose(video());
    await click(/^Transcribe$/);
    expect(fake.calls.find((c) => c.op === 'transcribe')?.p).toMatchObject({ model: 'tiny', language: 'auto' });
    const line1 = host!.querySelector('textarea[aria-label="Line 1"]') as HTMLTextAreaElement;
    expect(line1.value).toBe('Welcome back to the show!');
    expect(host!.querySelectorAll('textarea').length).toBe(talk.segments.length);

    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(line1, 'Welcome back, everyone!'); line1.dispatchEvent(new Event('input', { bubbles: true })); });
    await click('SRT');
    const srt = await blobs.at(-1)!.text();
    expect(srt).toMatch(/^1\n00:00:00,000 --> /);
    expect(srt).toContain('Welcome back, everyone!');

    await click(/Burn captions into the video/);
    const burn = fake.calls.find((c) => c.op === 'burn')!.p as { segments: { text: string }[]; style: { size: number } };
    expect(burn.segments[0].text).toBe('Welcome back, everyone!');
    expect(burn.style.size).toBeGreaterThan(0);
    expect(button(/^Download$/)).toBeTruthy();
  });
});

describe('Auto clips screen', () => {
  it('finds clips, lets you tick and adjust them, and exports the ticked ones', async () => {
    await mount(<AutoClipsView {...props} />);
    await choose(video());
    await click(/Find the best clips/);
    const find = fake.calls.find((c) => c.op === 'find')!.p;
    expect(find).toMatchObject({ target: 30, count: 5, model: 'tiny' });
    expect(host!.textContent).toContain('score 82');
    expect(host!.textContent).toContain('Opens with a question');
    expect(button('Rank with AI')).toBeUndefined();

    const end = host!.querySelector('input[aria-label="Clip 1 end"]') as HTMLInputElement;
    expect(end.value).toBe('0:40.0');
    await click('Clip 1 end later');
    expect((host!.querySelector('input[aria-label="Clip 1 end"]') as HTMLInputElement).value).toBe('0:40.5');

    await click('Export 2 clips as MP4');
    const exports = fake.calls.filter((c) => c.op === 'export').map((c) => c.p as { start: number; end: number; aspect: string; captions: boolean; segments: unknown[] });
    expect(exports).toHaveLength(2);
    expect(exports[0]).toMatchObject({ start: 10, end: 40.5, aspect: '9:16', captions: true });
    expect(exports[0].segments.length).toBeGreaterThan(0);
    expect(host!.textContent).toContain('talk-clip1-9x16.mp4');

    // Finding again reuses the transcript rather than transcribing again.
    await click(/Find clips again/);
    expect(fake.calls.filter((c) => c.op === 'find').at(-1)!.p.transcript).toBeTruthy();
  });

  it('offers Rank with AI only when a key is set, and reorders by it', async () => {
    fake.aiKey = { provider: 'anthropic', key: 'k', label: 'Anthropic (ANTHROPIC_API_KEY)' };
    await mount(<AutoClipsView {...props} />);
    await choose(video());
    await click(/Find the best clips/);
    await click('Rank with AI');
    expect(rankWithAi).toHaveBeenCalled();
    expect(host!.textContent).toContain('AI: Better hook');
    const first = host!.querySelector('[aria-label="Candidates"] input[type=checkbox]') as HTMLInputElement;
    expect(first.getAttribute('aria-label')).toBe('Export clip 1');
    expect(host!.textContent!.indexOf('Clip c2 text')).toBeLessThan(host!.textContent!.indexOf('Clip c1 text'));
  });

  it('refuses a sound-only file', async () => {
    await mount(<AutoClipsView {...props} />);
    await choose(new File([new Uint8Array(10)], 'talk.mp3', { type: 'audio/mpeg' }));
    expect(host!.textContent).toContain('Auto clips needs a video file.');
  });
});
