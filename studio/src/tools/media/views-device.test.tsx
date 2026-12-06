/**
 * The screens that gained an on-device path: the video editor (engine choice, timeline zoom, subtitles) and the tag editor.
 * Real tiny media files are used. jsdom has no WebCodecs, video playback or canvas, so what is exercised is copying,
 * tagging and the logic around them; decoding, encoding and drawing need a browser.
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '~/platform/api';

const holder = vi.hoisted(() => ({ api: null as unknown as ApiClient, saved: [] as { how: string; name: string; data: Blob }[], writable: false }));
vi.mock('~/platform/api', async (original) => ({
  ...(await original<typeof import('~/platform/api')>()),
  api: { base: 'http://test', form: (...a: unknown[]) => (holder.api.form as (...x: unknown[]) => unknown)(...a), json: (...a: unknown[]) => (holder.api.json as (...x: unknown[]) => unknown)(...a),
    blob: () => Promise.reject(new Error('not used')), health: () => Promise.resolve(true) },
}));
vi.mock('~/platform/files', async (original) => ({
  ...(await original<typeof import('~/platform/files')>()),
  saveFile: async (ref: { name: string; writable: boolean } | null, data: Blob) => { holder.saved.push({ how: 'save', name: ref?.name ?? '', data }); return { name: ref?.name ?? 'x', writable: true }; },
  saveFileAs: async (name: string, data: Blob) => { holder.saved.push({ how: 'save-as', name, data }); return { name, writable: true }; },
}));

import { probeMedia, readTags } from './_device';
import { CLIP_MP4, TONE_MP3 } from './_fixtures';
import { transport } from './_jobs';
import { fakeBackend } from './_testkit';
import TagEditorView from './_TagEditorView';
import VideoStudioView from './_VideoStudioView';
import RecorderView from './_RecorderView';

let root: Root | null = null, host: HTMLDivElement | null = null;
const mount = async (el: ReactElement) => {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<TooltipProvider>{el}</TooltipProvider>); });
  return host;
};
const settle = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 80 && !ok(); i++) await settle(25); if (!ok()) throw new Error(`timed out waiting for ${what}`); };
const button = (text: string | RegExp) => [...host!.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text || b.getAttribute('aria-label') === text : text.test(b.textContent ?? '') || text.test(b.getAttribute('aria-label') ?? '')))!;
const click = async (text: string | RegExp) => { const b = button(text); if (!b) throw new Error(`no button ${text}`); await act(async () => { b.click(); }); };
const give = async (input: HTMLInputElement, files: File[]) => {
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await settle(10);
};
const field = (label: string) => host!.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
const type = async (label: string, value: string) => {
  const input = field(label);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { input.focus(); setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { input.blur(); });
};
const urls: Blob[] = [];

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = (b: Blob | MediaSource) => { urls.push(b as Blob); return `blob:test/${urls.length}`; };
  URL.revokeObjectURL = () => {};
  HTMLMediaElement.prototype.pause = () => {};
});
beforeEach(() => { localStorage.clear(); holder.saved.length = 0; });
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; urls.length = 0; });

const props = (entry?: string) => ({ tabId: 't', entry, fullscreen: false });
const clip = () => new File([CLIP_MP4() as BlobPart], 'clip.mp4', { type: 'video/mp4' });
const SRT = '1\n00:00:00,500 --> 00:00:01,400\nHello <i>there</i>\n\n2\n00:00:02,000 --> 00:00:02,800\nSecond line\n';
const subs = () => new File([SRT], 'clip.srt');
const timeline = () => host!.querySelector('[aria-label^="Timeline"]')!.getAttribute('aria-label');

describe('Video Trim & Crop on this device', () => {
  const offlineBackend = () => { const b = fakeBackend({ offline: true }); holder.api = b.api; transport.image = async () => { throw new Error('offline'); }; return b; };

  it('with "This device" chosen, reads the file here, uploads nothing, and exports a cut on keyframes as a copy', async () => {
    localStorage.setItem('devvy:video-studio:engine', 'device');
    const b = offlineBackend();
    await mount(<VideoStudioView {...props('video-trim')} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [clip()]);
    await until(() => /64 x 48 · 10 fps/.test(host!.textContent ?? ''), 'the file to be read on this device');
    expect(field('Out').value).toBe('0:03.000');
    expect(host!.textContent).not.toMatch(/backend is offline/);                      // the backend is not needed, so its absence is not mentioned
    await type('In', '1'); await type('Out', '2');
    // The keyframes around the cut are read a moment after the range settles; both points are on them, so no encoder is needed.
    await until(() => /This device\. You chose this device\./.test(host!.textContent ?? ''), 'the keyframes to be read');
    expect(host!.textContent).toMatch(/Both points are on keyframes: the video will be copied untouched/);
    await click('Export the selection');
    await until(() => /clip-trim\.mp4/.test(host!.textContent ?? ''), 'the export');
    expect(host!.textContent).toMatch(/1\.00 long\. Both cuts fall on keyframes, so the video was copied without re-encoding and the cut is still exact\. Made on this device\./);
    expect(b.jobs).toHaveLength(0); expect(b.forms).toHaveLength(0);
    const out = (await probeMedia(urls.at(-1)!))!;
    expect(out.video).toMatchObject({ codec: 'avc', width: 64, height: 48 }); expect(out.duration).toBeGreaterThan(0.95); expect(out.duration).toBeLessThan(1.1);
  });
  it('says why when "This device" cannot make an exact cut between keyframes here, and offers the fast cut instead', async () => {
    localStorage.setItem('devvy:video-studio:engine', 'device');
    const b = offlineBackend();
    await mount(<VideoStudioView {...props('video-trim')} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [clip()]);
    await until(() => /10 fps/.test(host!.textContent ?? ''), 'the file to be read');
    await type('In', '0.5'); await type('Out', '2.5');
    await until(() => /The points are between keyframes/.test(host!.textContent ?? ''), 'the keyframes to be read');
    expect(host!.textContent).toMatch(/This job cannot run on this device\. This cut does not fall on keyframes, so the video has to be re-encoded, and this browser has no WebCodecs video encoder/);     // shown under Engine before anything is tried
    expect(button('Export the selection').disabled).toBe(true);
    expect(b.jobs).toHaveLength(0); expect(b.forms).toHaveLength(0);                   // and it was not quietly uploaded instead
  });
  it('zooms and scrolls the timeline, and asks for thumbnails of the part in view', async () => {
    const upload = { id: 'up1', duration: 3, width: 64, height: 48, fps: 10, has_audio: true, size: 8083 };
    const b = fakeBackend({ form: () => upload }); holder.api = b.api;
    const strips: string[] = [];
    transport.image = async (_api, path) => { strips.push(path); return new Blob(['jpg'], { type: 'image/jpeg' }); };
    await mount(<VideoStudioView {...props('video-trim')} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [clip()]);
    await until(() => strips.length > 0, 'the first thumbnail strip');
    expect(timeline()).toBe('Timeline, showing 0:00.00 to 0:03.00');
    expect(strips[0]).toMatch(/^\/uploads\/up1\/strip\?count=\d+&height=56$/);         // the whole video: no range
    expect(host!.querySelector('[role=scrollbar]')).toBeNull();
    expect(button('Zoom out').disabled).toBe(true);
    await click('Zoom in');
    expect(timeline()).toBe('Timeline, showing 0:00.00 to 0:01.50');                   // zooms around the playhead, which is at the start
    const bar = host!.querySelector('[role=scrollbar]')!;
    expect(bar.getAttribute('aria-valuemax')).toBe('1.5'); expect(bar.getAttribute('aria-valuenow')).toBe('0');
    await until(() => strips.some((s) => /start=0\.000&end=1\.500/.test(s)), 'thumbnails for the zoomed range');
    await click('Zoom in'); await click('Zoom in');
    expect(timeline()).toBe('Timeline, showing 0:00.00 to 0:00.80');                   // stops at eight frames across (10 fps)
    expect(button('Zoom in').disabled).toBe(true);
    await type('In', '1'); await type('Out', '2');
    await click('Zoom to the selection');
    expect(timeline()).toBe('Timeline, showing 0:00.92 to 0:02.08');                   // the selection with a little room either side
    expect(host!.querySelector('[aria-label="In point"]')!.getAttribute('aria-valuetext')).toBe('0:01.000');
    await click('Show the whole video');
    expect(timeline()).toBe('Timeline, showing 0:00.00 to 0:03.00'); expect(host!.querySelector('[role=scrollbar]')).toBeNull();
    // The keyboard does the same from the editor area.
    const area = host!.querySelector('[tabindex="0"].outline-none') as HTMLElement;
    await act(async () => { area.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); });
    expect(timeline()).toMatch(/to 0:01\.50$|showing 0:00\.\d+ to 0:0[12]\.\d+$/);
    await act(async () => { area.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true })); });
    expect(timeline()).toBe('Timeline, showing 0:00.00 to 0:03.00');
  });
  it('previews subtitles over the video, shifts them, and adds them as a track on this device', async () => {
    localStorage.setItem('devvy:video-studio:engine', 'device');
    const b = offlineBackend();
    await mount(<VideoStudioView {...props('video-subtitle-preview')} />);
    expect(host!.textContent).toMatch(/Load an \.srt or \.vtt file/);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [clip()]);
    await until(() => /10 fps/.test(host!.textContent ?? ''), 'the file to be read');
    await give(host!.querySelector('input[aria-label="Subtitle file"]') as HTMLInputElement, [subs()]);
    expect(host!.textContent).toContain('clip.srt'); expect(host!.textContent).toMatch(/2 cues · 0:00\.5 to 0:02\.8/);
    expect(host!.querySelector('[data-testid=subtitle-preview]')).toBeNull();           // the playhead is at 0, before the first cue
    const items = () => [...host!.querySelectorAll('[role=listitem]')] as HTMLButtonElement[];
    expect(items().map((i) => i.textContent)).toEqual(['0:00.5Hello there', '0:02.0Second line']);
    await act(async () => { items()[0].click(); });                                     // jump to the first cue
    const overlay = () => host!.querySelector('[data-testid=subtitle-preview]') as HTMLElement;
    expect(overlay().textContent).toBe('Hello there');
    expect((overlay().querySelectorAll('span')[1] as HTMLElement).style.fontStyle).toBe('italic');
    expect(overlay().style.bottom).toBe('5%'); expect(overlay().style.fontSize).toBe('18px');   // 5% of the 360 px tall preview
    await click('Subtitles 0.1 seconds later'); await click('Subtitles 0.1 seconds later');
    expect(items()[0].textContent).toBe('0:00.7Hello there');
    expect(host!.querySelector('[data-testid=subtitle-preview]')).toBeNull();           // the cue now starts after the playhead
    // Burning in needs an encoder and a canvas, which jsdom lacks: the reason is shown and nothing is uploaded.
    expect(host!.textContent).toMatch(/This job cannot run on this device\./); expect(button('Export with burned-in subtitles').disabled).toBe(true);
    await click('As a track');
    expect(host!.textContent).toMatch(/This device\. You chose this device\./);
    await click('Export with a subtitle track');
    await until(() => /clip-subs\.mp4/.test(host!.textContent ?? ''), 'the export');
    expect(host!.textContent).toMatch(/subtitle track added, nothing re-encoded/);
    const text = new TextDecoder('latin1').decode(new Uint8Array(await urls.at(-1)!.arrayBuffer()));
    expect(text).toContain('wvtt'); expect(text).toContain('Hello <i>there</i>');
    expect(b.jobs).toHaveLength(0); expect(b.forms).toHaveLength(0);
  });
  it('sends burned-in subtitles to the backend when this device cannot draw them, with the shifted text and the style', async () => {
    const upload = { id: 'up1', duration: 3, width: 64, height: 48, fps: 10, has_audio: true, size: 8083 };
    const b = fakeBackend({ form: () => upload, result: () => ({ blob: new Blob(['out'], { type: 'video/mp4' }), filename: 'subtitled.mp4' }) }); holder.api = b.api;
    transport.image = async () => new Blob(['jpg'], { type: 'image/jpeg' });
    await mount(<VideoStudioView {...props('video-subtitle-preview')} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [clip(), subs()]);     // dropped or picked together
    await until(() => /2 cues/.test(host!.textContent ?? '') && /Backend \(ffmpeg\)\./.test(host!.textContent ?? ''), 'the file and the subtitles');
    expect(host!.textContent).toMatch(/Backend \(ffmpeg\)\. This browser cannot draw on video frames/);
    await click('Subtitles 0.1 seconds earlier');
    await click('Export with burned-in subtitles');
    await until(() => b.jobs.length > 0 && /clip-subtitled\.mp4/.test(host!.textContent ?? ''), 'the backend job');
    expect(b.jobs[0]).toMatchObject({ op: 'video-subtitles', uploadId: 'up1', params: { mode: 'burn', size: 0.05, position: 'bottom', box: false, color: '#ffffff' } });
    expect(b.jobs[0].params.srt).toContain('1\n00:00:00,400 --> 00:00:01,300\nHello <i>there</i>');
    expect(b.forms).toHaveLength(1);                                                    // uploaded once
  });
});

describe('Audio Tag Editor view', () => {
  const mp3 = () => new File([TONE_MP3() as BlobPart], 'old name.mp3', { type: 'audio/mpeg' });
  it('reads the tags on this device, edits them, and saves a file with the same audio', async () => {
    const b = fakeBackend({ offline: true }); holder.api = b.api;
    await mount(<TagEditorView {...props()} />);
    expect(host!.textContent).toMatch(/Open or drop an audio file/); expect(button('Save').disabled).toBe(true);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [mp3()]);
    await until(() => !!field('Title'), 'the tags to be read');
    expect([field('Title').value, field('Artist').value, field('Year').value]).toEqual(['Old title', 'Old artist', '']);
    expect(host!.textContent).toContain('TSSE');                                        // a tag the form does not edit is listed as kept
    expect(host!.textContent).toMatch(/Tags are written on this device\. Nothing is uploaded/);
    expect(button('Save').disabled).toBe(true);                                         // nothing changed yet
    await type('Title', 'New title'); await type('Artist', ''); await type('Year', '99');
    expect(host!.textContent).toContain('Unsaved changes'); expect(host!.textContent).toMatch(/Year must be four digits/);
    await type('Year', '1999'); await type('Track', '3'); await type('Tracks in total', '12');
    await click('Save');
    await until(() => holder.saved.length > 0 && /Saved old name\.mp3/.test(host!.textContent ?? ''), 'the save');
    expect(holder.saved[0]).toMatchObject({ how: 'save', name: 'old name.mp3' });
    const back = (await readTags(holder.saved[0].data))!;
    expect(back.tags).toMatchObject({ title: 'New title', trackNumber: 3, tracksTotal: 12 }); expect(back.tags.artist).toBeUndefined(); expect(back.tags.raw?.TDRC).toBe('1999'); expect(back.codec).toBe('mp3');
    expect(host!.textContent).toMatch(/The audio itself was copied, not re-encoded/);
    expect(button('Save').disabled).toBe(true); expect(field('Title').value).toBe('New title');   // the form now shows what was read back from the saved file
    expect(b.jobs).toHaveLength(0); expect(b.forms).toHaveLength(0);
    // Save As suggests a name made from the tags.
    await type('Artist', 'Someone');
    await click('Save As');
    await until(() => holder.saved.length > 1, 'save as');
    expect(holder.saved[1]).toMatchObject({ how: 'save-as', name: 'Someone - New title.mp3' });
  });
  it('fills empty fields from the file name, reverts, and refuses a cover that is not a JPEG or PNG', async () => {
    holder.api = fakeBackend({ offline: true }).api;
    await mount(<TagEditorView {...props()} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [new File([TONE_MP3() as BlobPart], '07 - The Band - A Song.mp3')]);
    await until(() => !!field('Title'), 'the tags');
    await type('Title', '');
    await click('Fill empty fields from the file name');
    expect([field('Title').value, field('Artist').value, field('Track').value]).toEqual(['A Song', 'Old artist', '7']);   // only the empty ones were filled
    await click('Revert');
    expect([field('Title').value, field('Track').value]).toEqual(['Old title', '']);
    const cover = host!.querySelectorAll('input[type=file]')[1] as HTMLInputElement;
    await give(cover, [new File(['GIF89a....'], 'art.gif', { type: 'image/gif' })]);
    expect(host!.textContent).toMatch(/Cover art must be a JPEG or PNG/);
    await give(cover, [new File([Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 0xff, 0xd9) as BlobPart], 'art.jpg', { type: 'image/jpeg' })]);
    expect(host!.querySelector('img[alt="Cover art"]')).toBeTruthy(); expect(host!.textContent).toMatch(/JPEG · 8 B · new/); expect(button('Save').disabled).toBe(false);
    await click('Remove');
    expect(host!.textContent).toContain('The cover will be removed');
  });
  it('uses the backend for a format the device cannot tag, and says so', async () => {
    const b = fakeBackend({ form: () => ({ format: { duration: '2.5', tags: { title: 'Wave title', artist: 'A' } }, streams: [{ codec_type: 'audio', codec_name: 'pcm_s16le' }], cover: null }),
      result: () => ({ blob: new Blob(['tagged'], { type: 'audio/x-ms-wma' }), filename: 'tagged.wma', extra: { notes: [] } }) });
    holder.api = b.api;
    await mount(<TagEditorView {...props()} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [new File(['not readable here'], 'voice.wma')]);
    await until(() => !!field('Title'), 'the backend to describe the file');
    expect(b.forms[0]).toMatchObject({ path: '/studio/media/inspect', fields: { cover: 'true' } });
    expect(field('Title').value).toBe('Wave title'); expect(host!.textContent).toMatch(/This device cannot read this kind of file, so its tags are read and written by the backend/);
    await type('Album', 'Notes');
    await click('Save');
    await until(() => b.jobs.length > 0 && holder.saved.length > 0, 'the backend job');
    expect(b.jobs[0]).toMatchObject({ op: 'audio-tags', files: ['file:voice.wma'], params: { cover: 'keep', tags: { title: 'Wave title', artist: 'A', album: 'Notes', track: '' } } });
    await click('This device');
    expect(host!.textContent).toMatch(/read and written by the backend/);              // the device is not offered for this file
  });
  it('explains what to do when neither the device nor the backend can read the file', async () => {
    holder.api = fakeBackend({ offline: true }).api;
    await mount(<TagEditorView {...props()} />);
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [new File(['x'], 'voice.wma')]);
    await until(() => /backend, which can, is not running/.test(host!.textContent ?? ''), 'the message');
    await give(host!.querySelector('input[type=file]') as HTMLInputElement, [new File(['x'], 'notes.txt')]);
    await until(() => /not audio files this editor can tag/.test(host!.textContent ?? ''), 'the message');
  });
});

describe('Recorders view: what gets recorded', () => {
  it('explains, for this browser and system, what a screen recording will and will not contain', async () => {
    await mount(<RecorderView {...props('screen-recorder')} />);
    const panel = host!.querySelector('[aria-label="What a screen recording captures here"]')!;
    expect(panel.textContent).toContain('What gets recorded'); expect(panel.textContent).toMatch(/This is decided by the browser, not by Devvy/);
    expect(panel.textContent).toMatch(/Your microphone/);                               // jsdom is an unknown browser: the general answer
    await act(async () => { root!.unmount(); }); host!.remove();
    await mount(<RecorderView {...props('voice-recorder')} />);
    expect(host!.querySelector('[aria-label="What a screen recording captures here"]')).toBeNull();   // only on the Screen recorder
  });
});
