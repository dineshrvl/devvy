import { describe, expect, it } from 'vitest';
import { Idle, type RunContext } from '~/core/types';
import { withDefaults } from '~/core/runner';
import { probeMedia } from './_device';
import { CLIP_MP4 } from './_fixtures';
import { convertMarkup, cueLines, cuesAt, DEFAULT_STYLE, detectFormat, drawCues, formatTime, FPS_PRESETS, layoutCues, parseSubtitles, parseTime, plainText, retime, retimeFromTwoPoints, serialise, styleParams, subtitleStats, toSrt, toVtt, wrapRuns, type Cue, type Run } from './_subtitles';
import { fakeBackend } from './_testkit';
import tool, { SAMPLE, shifted, styleOf } from './subtitles';

const SRT = '﻿1\r\n00:00:01,000 --> 00:00:03,500\r\nHello <i>there</i>\r\nsecond line\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,200\r\n{\\an8}<font color="#ff0000">Red</font> &amp; <b>bold</b>\r\n\r\n';
const VTT = 'WEBVTT - a title\n\nNOTE this is a comment\nover two lines\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:03.500 line:10% align:start\n<v Anna>Hello</v> <c.loud>there</c>\n\n00:00:04.000 --> 00:00:06.200\n<00:00:04.500>Karaoke <i>word</i>\n';

describe('subtitle times', () => {
  it('reads SRT and WebVTT times, with or without hours and with short fractions', () => {
    expect([parseTime('00:01:05,250'), parseTime('1:05.25'), parseTime('01:02:03.004'), parseTime('00:07')]).toEqual([65.25, 65.25, 3723.004, 7]);
    expect(parseTime('soon')).toBeNaN();
  });
  it('writes them for each format, rounded to the millisecond and never negative', () => {
    expect(formatTime(65.25, 'srt')).toBe('00:01:05,250'); expect(formatTime(65.25, 'vtt')).toBe('00:01:05.250');
    expect(formatTime(3723.0004, 'srt')).toBe('01:02:03,000'); expect(formatTime(59.9996, 'vtt')).toBe('00:01:00.000'); expect(formatTime(-3, 'srt')).toBe('00:00:00,000');
    expect(formatTime(360000.5, 'vtt')).toBe('100:00:00.500');
  });
});

describe('reading subtitle files', () => {
  it('reads SRT with a byte-order mark, Windows line endings and markup', () => {
    const p = parseSubtitles(SRT);
    expect(p.format).toBe('srt'); expect(p.warnings).toEqual([]);
    expect(p.cues).toEqual([{ start: 1, end: 3.5, text: 'Hello <i>there</i>\nsecond line' }, { start: 4, end: 6.2, text: '{\\an8}<font color="#ff0000">Red</font> &amp; <b>bold</b>' }]);
  });
  it('reads WebVTT: skips NOTE and STYLE blocks, keeps cue ids and settings', () => {
    const p = parseSubtitles(VTT);
    expect(p.format).toBe('vtt'); expect(p.cues).toHaveLength(2);
    expect(p.cues[0]).toEqual({ start: 1, end: 3.5, text: '<v Anna>Hello</v> <c.loud>there</c>', settings: 'line:10% align:start', id: 'intro' });
    expect(p.cues[1].id).toBeUndefined();
  });
  it('copes with real-world mess: missing numbers, unsorted cues, junk blocks, empty cues', () => {
    const p = parseSubtitles('00:00:05,000 --> 00:00:06,000\nlater\n\nthis is not a cue\n\n7\n00:00:01,000 --> 00:00:02,000\nearlier\n\n8\n00:00:03,000 --> 00:00:04,000\n\n\n9\n00:00:09,000 --> 00:00:08,000\nbackwards\n');
    expect(p.cues.map((c) => c.text)).toEqual(['earlier', 'later', 'backwards']);                 // sorted; the empty cue is dropped
    expect(p.warnings[0]).toBe('1 block could not be read as a cue and was left out.');
    expect(p.warnings[1]).toMatch(/end at or before the time they start/);
    expect(parseSubtitles('').cues).toEqual([]); expect(parseSubtitles('just some text').cues).toEqual([]);
    expect(detectFormat('﻿WEBVTT\n')).toBe('vtt'); expect(detectFormat('1\n00:00:01,000 --> 00:00:02,000\nx')).toBe('srt');
  });
});

describe('writing subtitle files', () => {
  it('converts SRT to WebVTT: header, dots, no numbers, font tags and position codes removed', () => {
    expect(toVtt(parseSubtitles(SRT).cues)).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nHello <i>there</i>\nsecond line\n\n00:00:04.000 --> 00:00:06.200\nRed &amp; <b>bold</b>\n');
  });
  it('converts WebVTT to SRT: numbers, commas, voice tags become a name, classes and karaoke times removed', () => {
    expect(toSrt(parseSubtitles(VTT).cues)).toBe('1\n00:00:01,000 --> 00:00:03,500\nAnna: Hello there\n\n2\n00:00:04,000 --> 00:00:06,200\nKaraoke <i>word</i>\n');
  });
  it('keeps WebVTT ids and settings when writing WebVTT, and round-trips', () => {
    const out = toVtt(parseSubtitles(VTT).cues);
    expect(out).toContain('intro\n00:00:01.000 --> 00:00:03.500 line:10% align:start\n');
    expect(parseSubtitles(out).cues).toHaveLength(2);
    const again = parseSubtitles(toSrt(parseSubtitles(SRT).cues));
    expect(again.cues.map((c) => [c.start, c.end])).toEqual([[1, 3.5], [4, 6.2]]);
    expect(serialise(again.cues, 'srt')).toBe(toSrt(again.cues)); expect(serialise(again.cues, 'vtt')).toBe(toVtt(again.cues));
  });
  it('leaves out cues that would never be shown, and never writes the arrow inside WebVTT text', () => {
    expect(toSrt([{ start: 2, end: 2, text: 'never' }, { start: 3, end: 4, text: 'shown' }])).toBe('1\n00:00:03,000 --> 00:00:04,000\nshown\n');
    expect(convertMarkup('a --> b', 'vtt')).toBe('a -> b'); expect(convertMarkup('a --> b', 'srt')).toBe('a --> b');
  });
});

describe('shifting and stretching', () => {
  const cues: Cue[] = [{ start: 1, end: 2, text: 'a' }, { start: 10, end: 12, text: 'b' }, { start: 100, end: 102, text: 'c' }];
  it('moves every cue by the same amount', () => {
    expect(retime(cues, { offset: 1.5 }).cues.map((c) => [c.start, c.end])).toEqual([[2.5, 3.5], [11.5, 13.5], [101.5, 103.5]]);
    expect(retime(cues, { offset: 1.5 })).toMatchObject({ moved: 3, dropped: 0 });
  });
  it('drops cues pushed before the start and clips one that straddles it', () => {
    const r = retime(cues, { offset: -11 });
    expect(r.dropped).toBe(1); expect(r.cues.map((c) => [c.start, c.end, c.text])).toEqual([[0, 1, 'b'], [89, 91, 'c']]);
  });
  it('stretches for a different frame rate, then shifts', () => {
    const r = retime(cues, { scale: 25 / 23.976, offset: 2 });
    expect(r.cues[2].start).toBeCloseTo(100 * 25 / 23.976 + 2, 6); expect(r.cues[0].end - r.cues[0].start).toBeCloseTo(25 / 23.976, 6);
    expect(FPS_PRESETS.find((p) => p.value === '25-23.976')!.scale).toBeCloseTo(1.0427, 3); expect(FPS_PRESETS[0].scale).toBe(1);
    expect(() => retime(cues, { scale: 0 })).toThrow(/greater than zero/); expect(() => retime(cues, { offset: NaN })).toThrow(/shift in seconds/);
  });
  it('can move only part of the file, and keeps the order by time', () => {
    const r = retime(cues, { offset: 5, from: 5, to: 50 });
    expect(r.moved).toBe(1); expect(r.cues.map((c) => c.start)).toEqual([1, 15, 100]);
    expect(retime(cues, { offset: 200, to: 5 }).cues.map((c) => c.text)).toEqual(['b', 'c', 'a']);
    expect(cues[0].start).toBe(1);                                                                   // the input is not changed
  });
  it('works out shift and stretch from two cues lined up by ear', () => {
    const fix = retimeFromTwoPoints({ from: 10, to: 12 }, { from: 100, to: 106.5 });
    expect(fix.scale).toBeCloseTo(1.05, 6); expect(fix.offset).toBeCloseTo(1.5, 6);
    expect(retime(cues, fix).cues.map((c) => +c.start.toFixed(3))).toEqual([2.55, 12, 106.5]);
    expect(() => retimeFromTwoPoints({ from: 10, to: 12 }, { from: 10, to: 20 })).toThrow(/two different cues/);
    expect(() => retimeFromTwoPoints({ from: 10, to: 12 }, { from: 20, to: 5 })).toThrow(/stay after the first/);
  });
});

describe('showing cues', () => {
  const cues = parseSubtitles(SRT).cues;
  it('finds what is on screen at a time, including overlapping cues', () => {
    expect(cuesAt(cues, 0.5)).toEqual([]); expect(cuesAt(cues, 1).map((c) => c.start)).toEqual([1]); expect(cuesAt(cues, 3.5)).toEqual([]); expect(cuesAt(cues, 5).map((c) => c.start)).toEqual([4]);
    const overlap: Cue[] = [{ start: 0, end: 10, text: 'long' }, { start: 2, end: 3, text: 'short' }, { start: 5, end: 6, text: 'later' }];
    expect(cuesAt(overlap, 2.5).map((c) => c.text)).toEqual(['long', 'short']); expect(cuesAt(overlap, 4).map((c) => c.text)).toEqual(['long']);
    const many = Array.from({ length: 5000 }, (_, i) => ({ start: i, end: i + 0.5, text: String(i) }));
    expect(cuesAt(many, 4321.25).map((c) => c.text)).toEqual(['4321']); expect(cuesAt(many, 4321.75)).toEqual([]);
  });
  it('splits text into styled runs per line and unescapes entities', () => {
    expect(cueLines('Hello <i>there</i>\n<b>bold <u>both</u></b>')).toEqual([
      [{ text: 'Hello ', italic: false, bold: false, underline: false }, { text: 'there', italic: true, bold: false, underline: false }],
      [{ text: 'bold ', italic: false, bold: true, underline: false }, { text: 'both', italic: false, bold: true, underline: true }],
    ]);
    expect(plainText(cues[1].text)).toBe('Red & bold'); expect(plainText('a < b\n\n<i></i>\nc')).toBe('a < b\nc');
  });
  it('wraps long lines at spaces and keeps the styling of each word', () => {
    const measure = (r: Run) => r.text.length * 10;
    const rows = wrapRuns(cueLines('one two <i>three four</i> five'), 100, measure);
    expect(rows.map((r) => r.map((x) => x.text).join(''))).toEqual(['one two', 'three four', 'five']);
    expect(rows[1][0].italic).toBe(true); expect(rows[2][0].italic).toBe(false);
    expect(wrapRuns(cueLines('unbreakablyverylongword ok'), 50, measure).map((r) => r.map((x) => x.text).join(''))).toEqual(['unbreakablyverylongword', 'ok']);
  });
  it('lays the block out centred, from the bottom or the top margin', () => {
    const measure = (r: Run, px: number) => r.text.length * px / 2;
    const bottom = layoutCues([cues[0]], 1000, 500, DEFAULT_STYLE, measure);
    expect(bottom.px).toBe(25); expect(bottom.rows).toHaveLength(2);
    expect(bottom.rows[0].x).toBeCloseTo((1000 - 'Hello there'.length * 12.5) / 2); expect(bottom.rows[1].y).toBe(500 - 25 - 31);          // 5% margin above the bottom, one 31 px line up
    expect(bottom.rows[0].y).toBe(bottom.rows[1].y - 31);
    expect(layoutCues([cues[0]], 1000, 500, { ...DEFAULT_STYLE, position: 'top' }, measure).rows[0].y).toBe(25);
    expect(layoutCues([], 1000, 500, DEFAULT_STYLE, measure).rows).toEqual([]);
  });
  it('draws outline then fill for each run, or a box, and reports whether anything was drawn', () => {
    const calls: string[] = [];
    const ctx = { font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, lineJoin: 'round' as CanvasLineJoin, textBaseline: 'top' as CanvasTextBaseline,
      measureText: (t: string) => ({ width: t.length * 10 }) as TextMetrics, fillText: (t: string) => { calls.push(`fill:${t}:${ctx.font.split(' ')[0]}`); }, strokeText: (t: string) => { calls.push(`stroke:${t}`); }, fillRect: () => { calls.push('rect'); } };
    expect(drawCues(ctx, cues, 2, 640, 360)).toBe(true);
    expect(calls).toEqual(['stroke:Hello ', 'fill:Hello :500', 'stroke:there', 'fill:there:italic', 'stroke:second line', 'fill:second line:500']);
    calls.length = 0;
    expect(drawCues(ctx, cues, 2, 640, 360, { ...DEFAULT_STYLE, box: true })).toBe(true);
    expect(calls.filter((c) => c === 'rect')).toHaveLength(2); expect(calls.some((c) => c.startsWith('stroke'))).toBe(false);
    calls.length = 0;
    expect(drawCues(ctx, cues, 3.7, 640, 360)).toBe(false); expect(calls).toEqual([]);
  });
  it('counts cues and flags hard-to-read ones', () => {
    const s = subtitleStats([{ start: 0, end: 2, text: 'a'.repeat(50) }, { start: 1, end: 3, text: 'short\nline' }]);
    expect(s).toMatchObject({ count: 2, first: 0, last: 3, overlaps: 1, longest: 50 }); expect(s.cps).toBeCloseTo(60 / 4, 5);
    expect(subtitleStats([])).toMatchObject({ count: 0, cps: 0 });
    expect(styleParams({ ...DEFAULT_STYLE, box: true })).toEqual({ size: 0.05, color: '#ffffff', outline: '#000000', margin: 0.05, position: 'bottom', box: true, bold: false });
  });
});

describe('Subtitles screen', () => {
  const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
  const ctx = (id: string, over: Partial<RunContext> = {}, opt: Record<string, unknown> = {}): RunContext => ({ input: {}, files: {}, api: fakeBackend().api, signal: new AbortController().signal, ...over, opt: { ...withDefaults(mode(id)), ...opt } });
  const run = (id: string, over: Partial<RunContext> = {}, opt: Record<string, unknown> = {}) => Promise.resolve().then(() => mode(id).run(ctx(id, over, opt)));
  const code = (o: Awaited<ReturnType<typeof run>>) => { const first = o.kind === 'multi' ? o.parts[0].output : o; if (first.kind !== 'code') throw new Error('not code'); return first; };
  const rows = (o: Awaited<ReturnType<typeof run>>, title = 'Details') => { const part = o.kind === 'multi' ? o.parts.find((p) => p.title === title)?.output : undefined; return part?.kind === 'kv' ? Object.fromEntries(part.rows.map((r) => [r.label, r.value])) : {}; };

  it('has the four modes and waits for input', async () => {
    expect(tool.modes!.map((m) => m.id)).toEqual(['subtitle-converter', 'subtitle-shift', 'burn-subtitles', 'mux-subtitles']);
    for (const m of tool.modes!) await expect(Promise.resolve().then(() => m.run(ctx(m.id)))).rejects.toBeInstanceOf(Idle);
    expect(mode('subtitle-converter').runsOn).toBeUndefined(); expect(mode('subtitle-shift').usesBackendWhenAvailable).toBeUndefined();   // these two never leave the device
  });
  it('converts pasted text to the other format, or a file to a chosen one', async () => {
    const out = await run('subtitle-converter', { input: { src: SAMPLE } });
    expect(code(out).filename).toBe('subtitles.vtt'); expect(code(out).value.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nWelcome to the <i>show</i>.\n')).toBe(true);
    expect(rows(out)).toMatchObject({ Converted: 'SRT to WebVTT', Cues: '3', 'First cue starts': '00:00:01.000', 'Last cue ends': '00:00:09.000' });
    const file = new File([VTT], 'film.en.vtt', { type: 'text/vtt' });
    const back = await run('subtitle-converter', { input: { src: SAMPLE }, files: { file: [file] } });     // the file wins over the pasted text
    expect(code(back).filename).toBe('film.en.srt'); expect(code(back).value).toContain('Anna: Hello there');
    expect(code(await run('subtitle-converter', { files: { file: [file] } }, { to: 'vtt' })).filename).toBe('film.en.vtt');
    await expect(run('subtitle-converter', { input: { src: 'no cues here' } })).rejects.toThrow(/No subtitle cues were found/);
  });
  it('shifts by the default 1.5 seconds and reports what moved', async () => {
    const out = await run('subtitle-shift', { input: { src: SAMPLE } });
    expect(code(out).value).toContain('1\n00:00:02,500 --> 00:00:05,000\n'); expect(code(out).filename).toBe('subtitles-shifted.srt');
    expect(rows(out)).toMatchObject({ 'Cues moved': '3', 'Cues dropped': '0' });
    const early = await run('subtitle-shift', { input: { src: SAMPLE } }, { offset: -5, format: 'vtt' });
    expect(rows(early)['Cues dropped']).toBe('1'); expect(code(early).value).toContain('00:00:00.000 --> 00:00:01.200'); expect(code(early).filename).toBe('subtitles-shifted.vtt');
    await expect(run('subtitle-shift', { input: { src: SAMPLE } }, { offset: -500 })).rejects.toThrow(/nothing is left/);
    expect(shifted([{ start: 100, end: 101, text: 'x' }], { offset: 0, fps: '25-24' }).cues[0].start).toBeCloseTo(100 * 25 / 24, 6);
    expect(shifted([{ start: 100, end: 101, text: 'x' }], { offset: 1, fps: 'custom', factor: 0.5 }).cues[0].start).toBe(51);
  });
  it('reads the style options', () => {
    expect(styleOf(withDefaults(mode('burn-subtitles')))).toEqual(DEFAULT_STYLE);
    expect(styleOf({ size: 8, color: '#ffff00', outline: '#101010', position: 'top', margin: 10, box: true, bold: true })).toEqual({ size: 0.08, color: '#ffff00', outline: '#101010', position: 'top', margin: 0.1, box: true, bold: true });
  });

  const clip = () => new File([CLIP_MP4() as BlobPart], 'clip.mp4', { type: 'video/mp4' });
  const subs = () => new File([SAMPLE], 'clip.srt');
  it('adds a subtitle track on this device: nothing is uploaded and nothing re-encoded', async () => {
    const b = fakeBackend();
    const out = await run('mux-subtitles', { api: b.api, files: { file: [clip()], subs: [subs()] } }, { offset: -0.5 });
    expect(b.jobs).toHaveLength(0);
    const media = out.kind === 'multi' ? out.parts[0].output : out;
    if (media.kind !== 'media') throw new Error('not media');
    expect(media.filename).toBe('clip-subs.mp4');
    expect((await probeMedia(media.blob))!).toMatchObject({ video: { codec: 'avc' }, audio: { codec: 'aac' } });
    const text = new TextDecoder('latin1').decode(new Uint8Array(await media.blob.arrayBuffer()));
    expect(text).toContain('Welcome to the <i>show</i>.');
    expect(rows(out)).toMatchObject({ 'Cues used': '3', Engine: 'This device (WebCodecs)', Result: 'Subtitle track added; video and sound copied untouched' });
  });
  it('sends burning to the backend when this device has no encoder, with the shifted subtitles and the style', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['burned'], { type: 'video/mp4' }), filename: 'subtitled.mp4' }) });
    const out = await run('burn-subtitles', { api: b.api, files: { file: [clip()], subs: [subs()] } }, { offset: 1, size: 7, box: true, position: 'top' });
    expect(b.jobs[0].op).toBe('video-subtitles'); expect(b.jobs[0].files).toEqual(['file:clip.mp4']);
    expect(b.jobs[0].params).toMatchObject({ mode: 'burn', size: 0.07, box: true, position: 'top', color: '#ffffff' });
    expect(b.jobs[0].params.srt).toContain('1\n00:00:02,000 --> 00:00:04,500\nWelcome to the <i>show</i>.');
    expect(rows(out).Engine).toBe('Backend (ffmpeg)');
    expect((out.kind === 'multi' && out.parts[0].output) as { filename: string }).toMatchObject({ filename: 'clip-subtitled.mp4' });
    // Asked to stay on this device, it says why it cannot instead of uploading.
    await expect(run('burn-subtitles', { api: b.api, files: { file: [clip()], subs: [subs()] } }, { engine: 'device' })).rejects.toThrow(/cannot run on this device\. This browser cannot draw on video frames/);   // jsdom has no canvas; a browser without WebCodecs gets that reason instead
    expect(b.jobs).toHaveLength(1);
  });
  it('uses the backend when asked, and explains an offline backend after a fallback', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'video/x-matroska' }), extra: { codec: 'srt' } }) });
    const out = await run('mux-subtitles', { api: b.api, files: { file: [clip()], subs: [subs()] } }, { engine: 'backend', container: 'mkv', language: 'ENG', trackName: 'English' });
    expect(b.jobs[0].params).toMatchObject({ mode: 'soft', format: 'mkv', language: 'eng', title: 'English', default: true });
    expect(rows(out).Result).toMatch(/Subtitle track added \(srt\)/);
    await expect(run('burn-subtitles', { api: fakeBackend({ offline: true }).api, files: { file: [clip()], subs: [subs()] } })).rejects.toThrow(/needs the Devvy backend, which is not running\. This browser cannot draw on video frames/);
    await expect(run('mux-subtitles', { files: { file: [clip()], subs: [new File(['nothing'], 'bad.srt')] } })).rejects.toThrow(/No subtitle cues/);
  });
});
