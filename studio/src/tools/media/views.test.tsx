import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '~/platform/api';

const holder = vi.hoisted(() => ({ api: null as unknown as ApiClient }));
vi.mock('~/platform/api', async (original) => ({
  ...(await original<typeof import('~/platform/api')>()),
  api: { base: 'http://test', form: (...a: unknown[]) => (holder.api.form as (...x: unknown[]) => unknown)(...a), json: (...a: unknown[]) => (holder.api.json as (...x: unknown[]) => unknown)(...a),
    blob: () => Promise.reject(new Error('not used')), health: () => Promise.resolve(true) },
}));

import { fadeGain } from './_dsp';
import { transport } from './_jobs';
import { fakeBackend, fakeDecoder } from './_testkit';
import { decodeWav16 } from './_wav';
import { MiniWave, Waveform } from './_Waveform';
import AudioStudioView from './_AudioStudioView';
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
const button = (text: string | RegExp) => [...host!.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text || b.getAttribute('aria-label') === text : text.test(b.textContent ?? '') || text.test(b.getAttribute('aria-label') ?? '')))!;
const click = async (text: string | RegExp) => { const b = button(text); if (!b) throw new Error(`no button ${text}`); await act(async () => { b.click(); }); };
const choose = async (files: File[]) => {
  const input = host!.querySelector('input[type=file]') as HTMLInputElement;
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
afterEach(async () => { await act(async () => { root?.unmount(); }); host?.remove(); root = null; host = null; urls.length = 0; });

const props = (entry?: string) => ({ tabId: 't', entry, fullscreen: false });
const rate = 8000;
const tone = (sec: number, amp = 0.5) => Float32Array.from({ length: sec * rate }, (_, i) => amp * Math.sin(2 * Math.PI * 200 * i / rate));

describe('Waveform component', () => {
  it('mounts with a selection, a toolbar and zoom controls', async () => {
    const seen: [number, number][] = [];
    await mount(<div style={{ height: 200 }}><Waveform pcm={{ sampleRate: rate, channels: [tone(2), tone(2)] }} selection={[0.5, 1.5]} onSelection={(s) => seen.push(s)} regions={[{ start: 0.1, end: 0.2 }]} markers={[{ time: 1, label: 'join' }]} /></div>);
    expect(host!.querySelector('canvas')).toBeTruthy();
    for (const name of ['Play the selection', 'Zoom in', 'Zoom out', 'Zoom to the selection', 'Show the whole file', 'Repeat']) expect(button(name), name).toBeTruthy();
    expect(host!.textContent).toContain('selected 0:01.000'); expect(host!.textContent).toContain('/ 0:02.000');
    expect(button('Zoom out').disabled).toBe(true);
    await click('Zoom in');
    expect(button('Zoom out').disabled).toBe(false);
    await click('Show the whole file');
    expect(button('Zoom out').disabled).toBe(true);
    await act(async () => { host!.querySelector('canvas')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(seen).toEqual([[0, 2]]);                                             // double-click selects everything
    const group = host!.querySelector('[role=group]')!;
    await act(async () => { group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })); });
    await act(async () => { group.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true })); });
    expect(seen[1][0]).toBeCloseTo(0.2, 6); expect(seen[1][1]).toBe(1.5);       // I moves the start handle to the playhead
  });
  it('mounts view-only and as a list thumbnail', async () => {
    await mount(<div><Waveform pcm={{ sampleRate: rate, channels: [tone(1)] }} gainAt={(t) => fadeGain(t, 1, 0.2, 0.2)} /><MiniWave pcm={{ sampleRate: rate, channels: [tone(1)] }} /></div>);
    expect(host!.querySelectorAll('canvas')).toHaveLength(2); expect(button('Zoom to the selection')).toBeUndefined(); expect(button('Play')).toBeTruthy();
  });
});

describe('Audio Cutter view', () => {
  it('opens on the tool for each slug and asks for a file', async () => {
    for (const [slug, hint] of [['audio-trimmer', /Drag the two handles/], ['audio-fade', /fade-in ends/], ['remove-silence', /Pauses that will be cut/], ['audio-joiner', /drag them into order/]] as const) {
      await mount(<AudioStudioView {...props(slug)} />);
      expect(host!.textContent).toMatch(hint); expect(host!.textContent).toMatch(/Drop (an audio file|audio files) here/); expect(button(/Export|Join and export/).disabled).toBe(true);
      await act(async () => { root!.unmount(); }); host!.remove();
    }
    root = null; host = null;
  });
  it('trims by typed times and exports a WAV made on this device', async () => {
    const restore = fakeDecoder(rate, [tone(4)]);
    try {
      localStorage.clear();
      await mount(<AudioStudioView {...props('audio-trimmer')} />);
      await choose([new File(['x'], 'talk.mp3', { type: 'audio/mpeg' })]);
      expect(host!.textContent).toContain('talk.mp3'); expect(host!.textContent).toContain('8,000 Hz · mono');
      expect(field('Start').value).toBe('0:00.000'); expect(field('End').value).toBe('0:04.000');
      await type('Start', '1'); await type('End', '0:02.5');
      expect(field('Length').value).toBe('0:01.500'); expect(host!.textContent).toContain('selected 0:01.500');
      await type('Soften the cut edges', '0');
      await click('Export'); await settle(10);
      expect(host!.textContent).toContain('talk-trim.wav'); expect(host!.querySelector('audio')).toBeTruthy();
      const out = decodeWav16(new Uint8Array(await urls.at(-1)!.arrayBuffer()));
      expect(out.channels[0]).toHaveLength(1.5 * rate); expect(out.channels[0][1]).toBeCloseTo(tone(4)[rate + 1], 3);
      // Cutting the same part out instead keeps the other 2.5 seconds.
      await click('Cut it out'); await click('Export'); await settle(10);
      expect(host!.textContent).toContain('talk-cut.wav');
      expect(decodeWav16(new Uint8Array(await urls.at(-1)!.arrayBuffer())).channels[0]).toHaveLength(2.5 * rate);
    } finally { restore(); }
  });
  it('fades, with the numbers and the handles describing the same thing', async () => {
    const restore = fakeDecoder(rate, [new Float32Array(4 * rate).fill(0.5)]);
    try {
      await mount(<AudioStudioView {...props('audio-fade')} />);
      await choose([new File(['x'], 'bed.wav', { type: 'audio/wav' })]);
      expect(field('Fade in').value).toBe('1'); expect(field('Fade out').value).toBe('1');          // a quarter of a short file
      await type('Fade in', '2');
      await click('Export'); await settle(10);
      const out = decodeWav16(new Uint8Array(await urls.at(-1)!.arrayBuffer())).channels[0];
      expect(host!.textContent).toContain('bed-fade.wav');
      expect(out[0]).toBe(0); expect(out[rate]).toBeCloseTo(0.25, 2); expect(out[2.5 * rate]).toBeCloseTo(0.5, 3); expect(out[out.length - 1]).toBeLessThan(0.01);
    } finally { restore(); }
  });
  it('previews silence removal and exports the result', async () => {
    const wave = new Float32Array(4 * rate); wave.set(tone(1), 0); wave.set(tone(1), 3 * rate);         // sound, a two second pause, sound
    const restore = fakeDecoder(rate, [wave]);
    try {
      await mount(<AudioStudioView {...props('remove-silence')} />);
      await choose([new File(['x'], 'memo.m4a', { type: 'audio/mp4' })]);
      await settle(250);
      expect(host!.textContent).toMatch(/Pauses cut1/); expect(host!.textContent).toMatch(/Time removed0:01\.8/);
      expect(host!.querySelectorAll('canvas')).toHaveLength(2);                                          // before and after
      await click('Export'); await settle(10);
      expect(host!.textContent).toContain('memo-no-silence.wav');
      expect(decodeWav16(new Uint8Array(await urls.at(-1)!.arrayBuffer())).channels[0].length).toBeCloseTo(2.2 * rate, -2);
    } finally { restore(); }
  });
  it('joins files in the listed order, reorders them, and encodes through the backend', async () => {
    const restore = fakeDecoder(rate, [tone(1)]);
    try {
      localStorage.clear();
      holder.api = fakeBackend({ result: () => ({ blob: new Blob(['mp3'], { type: 'audio/mpeg' }), filename: 'output.mp3' }) }).api;
      await mount(<AudioStudioView {...props('audio-joiner')} />);
      await choose([new File(['a'], 'one.wav', { type: 'audio/wav' }), new File(['b'], 'two.wav', { type: 'audio/wav' }), new File(['c'], 'three.wav', { type: 'audio/wav' })]);
      await settle(200);
      const order = () => [...host!.querySelectorAll('[draggable=true]')].map((d) => d.querySelector('span[title]')!.textContent);
      expect(order()).toEqual(['one.wav', 'two.wav', 'three.wav']);
      await act(async () => { (host!.querySelectorAll('button[aria-label="Move down"]')[0] as HTMLButtonElement).click(); });
      expect(order()).toEqual(['two.wav', 'one.wav', 'three.wav']);
      await click('Remove three.wav');
      expect(order()).toEqual(['two.wav', 'one.wav']);
      await type('Silence between', '0.5'); await settle(200);
      await click('Join and export'); await settle(10);
      expect(decodeWav16(new Uint8Array(await urls.at(-1)!.arrayBuffer())).channels[0]).toHaveLength(2.5 * rate);
      expect(host!.textContent).toContain('joined.wav');
    } finally { restore(); }
  });
  it('shows a note when the chosen format needs the backend and it is offline', async () => {
    const restore = fakeDecoder(rate, [tone(1)]);
    try {
      localStorage.setItem('devvy:audio-studio:format', JSON.stringify({ format: 'mp3', quality: '192' }));
      holder.api = fakeBackend({ offline: true }).api;
      await mount(<AudioStudioView {...props('audio-trimmer')} />);
      await choose([new File(['x'], 'a.wav', { type: 'audio/wav' })]);
      await click('Export'); await settle(20);
      expect(host!.textContent).toContain('a-trim.wav'); expect(host!.textContent).toMatch(/offline, so this was saved as 16-bit WAV instead of MP3/);
    } finally { restore(); localStorage.clear(); }
  });
  it('says so when a file cannot be decoded', async () => {
    await mount(<AudioStudioView {...props('audio-trimmer')} />);
    await choose([new File(['x'], 'a.wav', { type: 'audio/wav' })]);
    expect(host!.textContent).toMatch(/Web Audio API is not available/);
    await choose([new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    expect(host!.textContent).toMatch(/not audio/);
  });
});

describe('Video Trim & Crop view', () => {
  const clip = () => new File(['v'.repeat(2000)], 'holiday.mov', { type: 'video/quicktime' });
  const upload = { id: 'up1', duration: 20, width: 1920, height: 1080, fps: 25, has_audio: true, size: 2000 };
  const setUp = (over: Parameters<typeof fakeBackend>[0] = {}) => {
    const b = fakeBackend({ form: () => upload, result: () => ({ blob: new Blob(['out'], { type: 'video/quicktime' }), filename: 'trimmed.mov' }), ...over });
    holder.api = b.api;
    transport.image = async () => new Blob(['jpg'], { type: 'image/jpeg' });
    return b;
  };
  it('uploads once, then trims on exact frames through a job', async () => {
    const b = setUp();
    await mount(<VideoStudioView {...props('video-trim')} />);
    expect(host!.textContent).toMatch(/Drop a video here/);
    await choose([clip()]);
    expect(b.forms[0]).toMatchObject({ path: '/studio/media/uploads', files: ['file:holiday.mov'] });
    expect(host!.textContent).toContain('1920 x 1080 · 25 fps');
    expect(field('In').value).toBe('0:00.000'); expect(field('Out').value).toBe('0:20.000');
    expect(button('Export the selection').disabled).toBe(true);                    // the whole video is selected: nothing to trim
    await type('In', '2.01'); await type('Out', '0:07.5');
    expect(field('In').value).toBe('0:02.000');                                    // snapped to the 25 fps frame grid
    expect(field('Out').value).toBe('0:07.520');                                   // 7.5 s falls between two frames at 25 fps
    expect(host!.textContent).toContain('Frames138'); expect(host!.textContent).toContain('Length0:05.520');
    expect(host!.querySelector('[aria-label="In point"]')!.getAttribute('aria-valuetext')).toBe('0:02.000');
    await click('Export the selection'); await settle(300);
    expect(b.jobs[0]).toEqual({ op: 'video-trim', uploadId: 'up1', files: [], params: { start: 2, end: 7.52, mode: 'precise' } });
    expect(host!.textContent).toContain('holiday-trim.mov'); expect(host!.textContent).toContain('cut on the exact frame');
    expect(b.forms).toHaveLength(1);                                               // not uploaded a second time
  });
  it('crops with a locked shape and numbers that stay in step with the box', async () => {
    const b = setUp();
    await mount(<VideoStudioView {...props('video-crop')} />);
    await choose([clip()]);
    expect(field('Width').value).toBe('1920'); expect(field('Height').value).toBe('1080');
    expect(button('Export the cropped video').disabled).toBe(true);
    await type('Width', '1000'); await type('Left', '5000');
    expect([field('Width').value, field('Left').value]).toEqual(['1000', '920']);  // kept inside the frame
    expect(host!.querySelector('[aria-label^="Crop area"]')!.getAttribute('aria-label')).toBe('Crop area, 1000 by 1080 pixels at 920, 0');
    await click('Reset'); await click('Centre');
    await type('Height', '500'); await type('Top', '100');
    await click('Export the cropped video'); await settle(300);
    expect(b.jobs[0]).toEqual({ op: 'video-crop', uploadId: 'up1', files: [], params: { x: 0, y: 100, width: 1920, height: 500 } });
    expect(host!.textContent).toContain('holiday-crop-1920x500.mov');
  });
  it('explains when the backend is offline or rejects the file', async () => {
    setUp({ offline: true });
    await mount(<VideoStudioView {...props('video-trim')} />);
    await choose([clip()]);
    expect(host!.textContent).toMatch(/backend is offline.*Export need the backend/); expect(button('Try again')).toBeTruthy(); expect(button('Export the selection').disabled).toBe(true);
    await act(async () => { root!.unmount(); }); host!.remove();
    holder.api = { ...fakeBackend().api, form: async () => { throw new Error('This file could not be read as audio or video.'); } } as ApiClient;
    await mount(<VideoStudioView {...props('video-trim')} />);
    await choose([clip()]);
    expect(host!.textContent).toContain('This file could not be read as audio or video.');
    await choose([new File(['x'], 'a.txt', { type: 'text/plain' })]);
    expect(host!.textContent).toMatch(/not a video/);
  });
});

describe('Recorders view', () => {
  it('mounts each recorder with its settings and explains what is missing here', async () => {
    for (const [slug, texts] of [['screen-recorder', ['System sound', 'Webcam in the corner', 'Frame rate', 'Countdown']], ['webcam-recorder', ['Camera', 'Resolution', 'Mirror the preview']], ['voice-recorder', ['Microphone', 'Clean up speech', 'Countdown']]] as const) {
      await mount(<RecorderView {...props(slug)} />);
      for (const t of texts) expect(host!.textContent, `${slug}: ${t}`).toContain(t);
      expect(host!.textContent).toMatch(/recording is not available here/);          // jsdom has no MediaRecorder
      expect(button(/^Start .* recording$/).disabled).toBe(true);
      await act(async () => { root!.unmount(); }); host!.remove();
    }
    root = null; host = null;
  });
});
