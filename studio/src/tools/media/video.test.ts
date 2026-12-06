import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { Idle, type Mode, type RunContext } from '~/core/types';
import { withDefaults } from '~/core/runner';
import { duration, kbps, probeOutput, rate, streamTable, summaryRows, tagRows, type ProbeInfo } from './_probe';
import { etaText, forgetCapabilities, isAbort, isOffline, pollDelay, progressLine, runJob, type JobStatus } from './_jobs';
import { fakeBackend } from './_testkit';
import tool, { applyCapabilities, CONVERT_PRESETS, convertParams, crfOf, outExt, QUALITY_LEVELS, qualityLabel, sizeRows, unzipImages } from './video';

const INFO: ProbeInfo = {
  format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', format_long_name: 'QuickTime / MOV', duration: '3725.5', size: '10485760', bit_rate: '2500000', tags: { title: 'Demo' } },
  streams: [
    { index: 0, codec_type: 'video', codec_name: 'h264', profile: 'High', width: 1920, height: 1080, pix_fmt: 'yuv420p', avg_frame_rate: '30000/1001', bit_rate: '2300000', duration: '3725.5', nb_frames: '111653', display_aspect_ratio: '16:9', side_data_list: [{ rotation: -90 }] },
    { index: 1, codec_type: 'audio', codec_name: 'aac', profile: 'LC', sample_rate: '48000', channels: 2, channel_layout: 'stereo', bit_rate: '128000', tags: { language: 'eng' } },
  ],
  chapters: [{ start_time: '0', end_time: '60', tags: { title: 'Intro' } }],
};

describe('ffprobe summary', () => {
  it('parses rates, durations and bitrates', () => {
    expect(rate('30000/1001')).toBeCloseTo(29.97, 2); expect(rate('25/1')).toBe(25); expect(rate('0/0')).toBe(0); expect(rate(undefined)).toBe(0);
    expect(duration(3725.5)).toBe('1:02:05.50'); expect(duration(9.04)).toBe('0:00:09.04'); expect(duration(NaN)).toBe('-');
    expect(kbps('128000')).toBe('128 kbps'); expect(kbps(2500000)).toBe('2.50 Mbps'); expect(kbps(undefined)).toBe('-');
  });
  it('builds readable rows', () => {
    const rows = summaryRows(INFO, 'clip.mp4'), get = (l: string) => rows.find((r) => r.label === l);
    expect(rows[0]).toMatchObject({ label: 'Duration', value: '1:02:05.50' });
    expect(get('Container')).toMatchObject({ value: 'QuickTime / MOV' });
    expect(get('Size')?.value).toBe('10.0 MB');
    expect(get('Streams')?.value).toBe('1 video, 1 audio');
    expect(get('Video codec')?.value).toBe('h264 / High');
    expect(get('Resolution')).toMatchObject({ value: '1920 x 1080', hint: 'Aspect 16:9, Rotated -90 degrees' });
    expect(get('Frame rate')?.value).toBe('29.97 fps');
    expect(get('Channels')?.value).toBe('2 (stereo)');
    expect(get('Sample rate')?.value).toBe('48,000 Hz');
  });
  it('copes with audio-only and empty results', () => {
    const rows = summaryRows({ format: { duration: '2' }, streams: [INFO.streams![1]] });
    expect(rows.some((r) => r.label === 'Video codec')).toBe(false); expect(rows.some((r) => r.label === 'Audio codec')).toBe(true);
    expect(summaryRows({})[0].value).toBe('-');
  });
  it('lists streams, tags and chapters', () => {
    expect(streamTable(INFO).rows).toEqual([
      [0, 'video', 'h264 / High', '1920x1080, 29.97 fps, yuv420p', '2.30 Mbps', '1:02:05.50', ''],
      [1, 'audio', 'aac / LC', '48000 Hz, stereo', '128 kbps', '-', 'eng'],
    ]);
    expect(tagRows(INFO)).toEqual([{ label: 'title', value: 'Demo' }, { label: 'Stream 1: language', value: 'eng' }, { label: 'Chapter 1', value: '0:00:00.00 to 0:01:00.00  Intro' }]);
    const out = probeOutput(INFO, 'clip.mp4');
    expect(out.kind === 'multi' && out.parts.map((p) => p.title)).toEqual(['Summary', 'Streams', 'Tags', 'Raw ffprobe']);
    const bare = probeOutput({ streams: [] });
    expect(bare.kind === 'multi' && bare.parts.map((p) => p.title)).toEqual(['Summary', 'Streams', 'Raw ffprobe']);
  });
});

describe('Video Tools screen', () => {
  const zip = () => new Blob([zipSync({ 'frame-0002.png': new Uint8Array([2]), 'frame-0001.png': new Uint8Array([1]) }) as BlobPart], { type: 'application/zip' });
  const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
  const run = (m: Mode, api: RunContext['api'], files: Record<string, File[]>, opt: Record<string, unknown> = {}) =>
    Promise.resolve().then(() => m.run({ input: {}, files, opt: { ...withDefaults(m), ...opt }, api, signal: new AbortController().signal }));
  const clip = new File(['v'.repeat(1000)], 'holiday.MOV', { type: 'video/quicktime' });
  const backend = (extra: Record<string, any> = {}) => fakeBackend({
    result: (j) => ({ blob: /frames|thumbnails/.test(j.op) && j.params.layout !== 'grid' ? zip() : new Blob(['data'], { type: 'video/mp4' }), filename: j.op === 'extract-audio' && j.params.format === 'copy' ? 'audio.m4a' : 'out.bin', extra }),
    form: () => ({ ...INFO, loudness: { integrated_lufs: -19.2, range_lu: 7, true_peak_dbtp: -0.4 } }),
  });

  it('keeps known containers and falls back to mp4', () => {
    expect(outExt('a.mov')).toBe('mov'); expect(outExt('a.WEBM')).toBe('webm'); expect(outExt('a.avi')).toBe('mp4'); expect(outExt('noext')).toBe('mp4'); expect(outExt('mkv')).toBe('mp4');
  });
  it('every mode runs on the backend and waits for a file', async () => {
    const b = backend();
    for (const m of tool.modes!) {
      expect(m.runsOn).toBe('backend');
      await expect(run(m, b.api, {})).rejects.toBeInstanceOf(Idle);
    }
    expect(b.jobs).toHaveLength(0);
    expect(tool.modes!.map((m) => m.id)).not.toContain('video-trim');            // trim and crop live in the visual editor
  });
  it('starts a job for each single-file mode with its default options', async () => {
    const expected: Record<string, [string, string]> = {
      'video-converter': ['video-convert', 'holiday.mp4'], 'video-compress': ['video-compress', 'holiday-compressed.mp4'], 'video-resize': ['video-resize', 'holiday-autox720.mov'],
      'video-rotate': ['video-rotate', 'holiday-rotated.mov'], 'video-speed': ['video-speed', 'holiday-2x.mov'], 'mute-video': ['mute-video', 'holiday-muted.mov'], 'extract-audio': ['extract-audio', 'holiday.mp3'],
      'video-to-gif': ['video-to-gif', 'holiday.gif'], 'video-thumbnails': ['video-thumbnails', 'holiday-contact-sheet.jpg'],
    };
    for (const [id, [op, filename]] of Object.entries(expected)) {
      const b = backend();
      const out = await run(mode(id), b.api, { file: [clip] });
      expect(b.jobs[0].op).toBe(op);
      expect(b.jobs[0].files).toEqual(['file:holiday.MOV']);
      const media = out.kind === 'multi' ? out.parts[0].output : out;
      expect(media).toMatchObject({ filename });
      expect(JSON.stringify(b.jobs[0].params)).not.toMatch(/null|NaN/);
      expect(b.deleted).toEqual(['job1']);                                         // the server copy is freed once downloaded
    }
  });
  it('compresses by quality or to a size, and reports the saving', async () => {
    const b = backend({ source_bytes: 1000, estimated_bytes: 500, final_bytes: 4, codec: 'h265', width: 1280, height: 720, duration: 10 });
    const out = await run(mode('video-compress'), b.api, { file: [clip] }, { by: 'size', target: 8, codec: 'h265', audio: '0' });
    expect(b.jobs[0].params).toEqual({ codec: 'h265', hardware: false, crf: 23, preset: 'medium', max_height: 0, fps: 0, audio_kbps: 0, target_mb: 8, two_pass: true });
    const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
    expect(rows[0]).toMatchObject({ label: 'Saved', value: '99.6% smaller' });
    expect(rows.find((r) => r.label === 'Estimated before encoding')?.value).toBe('about 500 B');
    expect(rows.find((r) => r.label === 'Codec')?.value).toBe('H.265');
    await run(mode('video-compress'), b.api, { file: [clip] }, { level: '23', height: '720', hardware: true });
    expect(b.jobs[1].params).toMatchObject({ crf: 23, target_mb: 0, max_height: 720, hardware: true, codec: 'h264' });
    await run(mode('video-compress'), b.api, { file: [clip] }, { level: 'custom', crf: 33, codec: 'av1', hardware: true });
    expect(b.jobs[2].params).toMatchObject({ crf: 33, codec: 'av1', hardware: false });   // hardware applies to H.264 and H.265 only
    expect(sizeRows({ source_bytes: 100 }, 150)[0]).toMatchObject({ value: '50.0% larger' });
  });
  it('labels CRF values', () => {
    expect([18, 23, 28, 35, 45].map(qualityLabel)).toEqual(['Visually lossless', 'High', 'Balanced', 'Very low', 'Rough']);
    expect(crfOf({ level: '26' })).toBe(26); expect(crfOf({ level: 'custom', crf: 30.4 })).toBe(30);
    expect(QUALITY_LEVELS.filter((q) => q.crf).every((q) => q.label.includes(String(q.crf)))).toBe(true);
  });
  it('only offers codecs the backend has encoders for', async () => {
    expect(applyCapabilities({ video_encoders: { h264: true, h265: false, vp9: true, av1: false, h264_hw: false } })).toEqual(['h264', 'vp9']);
    const codec = mode('video-compress').options!.find((o) => o.id === 'codec')!, hwOpt = mode('video-compress').options!.find((o) => o.id === 'hardware')!;
    expect(codec.kind === 'select' && codec.choices.map((c) => c.value)).toEqual(['h264', 'vp9']);
    expect(hwOpt.showIf!({ codec: 'h264' })).toBe(false);
    const conv = mode('video-converter').options!.find((o) => o.id === 'codec')!;
    expect(conv.kind === 'select' && conv.choices.map((c) => c.value)).toEqual(['auto', 'copy', 'h264', 'vp9']);
    // A run asks the backend and refuses a codec it does not have.
    forgetCapabilities();
    const b = backend();
    (b.api as unknown as { json: unknown }).json = async (method: string, path: string) => (path.endsWith('/capabilities') ? { video_encoders: { h264: true, h265: true, vp9: false, av1: false, h264_hw: true, h265_hw: false } } : method === 'DELETE' ? {} : { id: 'job1', state: 'done', percent: 100, extra: {} });
    await expect(run(mode('video-compress'), b.api, { file: [clip] }, { codec: 'av1' })).rejects.toThrow(/no AV1 encoder.*H\.264, H\.265/);
    await expect(run(mode('video-compress'), b.api, { file: [clip] }, { codec: 'h265', hardware: true })).rejects.toThrow(/no hardware encoder for H\.265/);
    expect(b.jobs).toHaveLength(0);
    expect(hwOpt.showIf!({ codec: 'h264' })).toBe(true);
    applyCapabilities({ video_encoders: { h264: true, h265: true, vp9: true, av1: true, h264_hw: true, h265_hw: true, prores: true } });
    forgetCapabilities();
  });
  it('builds conversion settings from presets', async () => {
    const base = { audio: 'first', subs: 'none', metadata: 'keep', effort: 'medium', hardware: false, format: 'mkv' };
    expect(convertParams({ ...base, preset: 'web' })).toMatchObject({ format: 'mp4', codec: 'h264', audio_codec: 'aac', max_height: 1080, audio_track: 'first', metadata: 'keep' });
    expect(convertParams({ ...base, preset: 'remux' })).toMatchObject({ format: 'mkv', codec: 'auto', audio_codec: 'auto' });
    expect(convertParams({ ...base, preset: 'editing' })).toMatchObject({ format: 'mov', codec: 'prores', audio_codec: 'pcm' });
    expect(convertParams({ ...base, preset: 'archive', subs: 'none' })).toMatchObject({ codec: 'h265', audio_track: 'all', subtitles: 'all' });
    expect(convertParams({ ...base, preset: 'custom', codec: 'vp9', acodec: 'opus', quality: 'high', height: '720', fps: '30', akbps: '128', audio: '2', subs: 'all', metadata: 'strip' }))
      .toEqual({ audio_track: '2', subtitles: 'all', metadata: 'strip', preset: 'medium', hardware: false, format: 'mkv', codec: 'vp9', audio_codec: 'opus', quality: 'high', max_height: 720, fps: 30, audio_kbps: 128 });
    expect(Object.keys(CONVERT_PRESETS)).toEqual(['remux', 'web', 'mobile', 'editing', 'archive', 'webm', 'custom']);
    const b = backend({ remuxed: true, video: 'copied (h264)', audio: 'copied (aac)', notes: ['Subtitle track 1 was left out.'] });
    const out = await run(mode('video-converter'), b.api, { file: [clip] }, { preset: 'remux', format: 'mkv' });
    const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
    expect(out.kind === 'multi' && out.parts[0].output).toMatchObject({ filename: 'holiday.mkv' });
    expect(rows[0].value).toMatch(/no quality lost/); expect(rows.at(-1)).toEqual({ label: 'Note 1', value: 'Subtitle track 1 was left out.' });
  });
  it('sends the animation options and reports the estimate', async () => {
    const b = backend({ estimated_bytes: 2048, frames: 60, length: 5 });
    const out = await run(mode('video-to-gif'), b.api, { file: [clip] }, { start: 2, end: 7, dither: 'bayer', bayer: 2, colors: '64', loops: '3', palette: 'single' });
    expect(b.jobs[0].params).toMatchObject({ format: 'gif', start: 2, duration: 5, fps: 12, width: 480, loop_count: 3, colors: 64, dither: 'bayer', bayer_scale: 2, palette: 'single', speed: 1, reverse: false });
    expect(out.kind === 'multi' && out.parts[1].output.kind === 'kv' && out.parts[1].output.rows.map((r) => r.label)).toEqual(['Size', 'Estimated before encoding', 'Frames', 'Length']);
    const webp = await run(mode('video-to-gif'), b.api, { file: [clip] }, { format: 'webp', end: 0 });
    expect(b.jobs[1].params).toMatchObject({ format: 'webp', duration: 0 }); expect(webp.kind === 'multi' && webp.parts[0].output).toMatchObject({ kind: 'image', filename: 'holiday.webp' });
    const apng = await run(mode('video-to-gif'), b.api, { file: [clip] }, { format: 'apng' });
    expect(apng.kind === 'multi' && apng.parts[0].output).toMatchObject({ filename: 'holiday.png' });
  });
  it('sends the right fields for the simple edits', async () => {
    const b = backend();
    await run(mode('video-resize'), b.api, { file: [clip] }, { size: 'custom', width: 640, height: 0 });
    expect(b.jobs[0].params).toEqual({ width: 640, height: 0 });
    await run(mode('video-speed'), b.api, { file: [clip] }, { audio: false });
    expect(b.jobs[1].params).toEqual({ speed: 2, keep_audio: false });
    await run(mode('video-rotate'), b.api, { file: [clip] }, { lossless: true });
    expect(b.jobs[2].params).toEqual({ rotation: '90', lossless: true });
    const copy = await run(mode('extract-audio'), b.api, { file: [clip] }, { format: 'copy', track: '2' });
    expect(b.jobs[3].params).toEqual({ format: 'copy', track: 2 }); expect(copy).toMatchObject({ filename: 'holiday.m4a' });
    await run(mode('extract-audio'), b.api, { file: [clip] }, { format: 'opus', quality: '96' });
    expect(b.jobs[4].params).toMatchObject({ format: 'opus', bitrate: 96, track: 1 });
  });
  it('rejects impossible values before calling the backend', async () => {
    const b = backend();
    await expect(run(mode('video-to-gif'), b.api, { file: [clip] }, { start: 5, end: 2 })).rejects.toThrow(/End must be later than start/);
    await expect(run(mode('video-resize'), b.api, { file: [clip] }, { size: 'custom', width: 0, height: 0 })).rejects.toThrow(/width, a height, or both/);
    await expect(run(mode('video-compress'), b.api, { file: [clip] }, { by: 'size', target: 0 })).rejects.toThrow(/Target size must be between 0.1 and 100000/);
    await expect(run(mode('gif-maker-media'), b.api, { files: [clip] })).rejects.toBeInstanceOf(Idle);
    expect(b.jobs).toHaveLength(0);
  });
  it('uploads several images for the GIF maker', async () => {
    const b = backend();
    const out = await run(mode('gif-maker-media'), b.api, { files: [new File(['1'], 'a.png'), new File(['2'], 'b.jpg')] }, { format: 'webp' });
    expect(b.jobs[0]).toMatchObject({ op: 'images-to-gif', files: ['files:a.png', 'files:b.jpg'], params: { format: 'webp', delay_ms: 500, width: 480, background: 'white', loop: true } });
    expect(out).toMatchObject({ kind: 'image', filename: 'animation.webp' });
  });
  it('unpacks zipped frames into sorted image files', async () => {
    const out = await unzipImages(zip(), 'clip');
    expect(out.kind === 'files' && out.files.map((f) => [f.filename, f.blob.type, f.blob.size])).toEqual([['clip-frame-0001.png', 'image/png', 1], ['clip-frame-0002.png', 'image/png', 1]]);
    const b = backend();
    const frames = await run(mode('video-frames'), b.api, { file: [clip] });
    expect(frames.kind === 'files' && frames.files.map((f) => f.filename)).toEqual(['holiday-frame-0001.png', 'holiday-frame-0002.png']);
    const thumbs = await run(mode('video-thumbnails'), b.api, { file: [clip] }, { layout: 'frames' });
    expect(thumbs.kind).toBe('files');
    await expect(unzipImages(new Blob([zipSync({}) as BlobPart]), 'x')).rejects.toThrow(/No images/);
  });
  it('turns ffprobe JSON into tabs, with loudness on request', async () => {
    const b = backend();
    const out = await run(mode('video-inspector'), b.api, { file: [clip] }, { loudness: true });
    expect(b.forms[0]).toMatchObject({ path: '/studio/media/inspect', fields: { loudness: 'true' } });
    expect(out.kind === 'multi' && out.parts.map((p) => p.title)).toEqual(['Summary', 'Loudness', 'Streams', 'Tags', 'Raw ffprobe']);
    expect(out.kind === 'multi' && out.parts[0].output.kind === 'kv' && out.parts[0].output.rows[1]).toEqual({ label: 'File', value: 'holiday.MOV' });
    expect(out.kind === 'multi' && out.parts[1].output.kind === 'kv' && out.parts[1].output.rows[0].value).toBe('-19.2 LUFS');
  });
});

describe('job client', () => {
  const file = new File(['x'], 'a.mp4');
  it('reports progress, downloads the result and frees it on the backend', async () => {
    const b = fakeBackend({ steps: [{ percent: 10, eta: 9, speed: 1.5 }, { percent: 60, eta: 4 }, { state: 'done', percent: 100 }], result: () => ({ blob: new Blob(['ok'], { type: 'video/mp4' }), filename: 'trimmed.mp4', extra: { length: 4 } }) });
    const seen: [string, number | null][] = [];
    const r = await runJob(b.api, 'video-trim', { file }, { start: 1 }, { onProgress: (s) => seen.push([s.state, s.percent]) });
    expect(seen).toEqual([['uploading', null], ['queued', 0], ['running', 10], ['running', 60], ['done', 100]]);
    expect(await r.blob.text()).toBe('ok'); expect(r.status).toMatchObject({ filename: 'trimmed.mp4', extra: { length: 4 } });
    expect(b.jobs[0]).toEqual({ op: 'video-trim', params: { start: 1 }, files: ['file:a.mp4'], uploadId: '' }); expect(b.deleted).toEqual(['job1']);
  });
  it('can work on an earlier upload', async () => {
    const b = fakeBackend();
    await runJob(b.api, 'video-crop', { uploadId: 'abc' }, { width: 10 });
    expect(b.jobs[0]).toMatchObject({ uploadId: 'abc', files: [] });
    await expect(runJob(b.api, 'video-crop', {}, {})).rejects.toThrow(/no file/);
  });
  it('raises the backend message when a job fails', async () => {
    const b = fakeBackend({ steps: [{ percent: 5 }, { state: 'error', error: 'ffmpeg could not process this file' }] });
    await expect(runJob(b.api, 'video-trim', { file }, {})).rejects.toThrow('ffmpeg could not process this file');
    expect(b.deleted).toEqual(['job1']);
  });
  it('cancels the job on the backend when aborted', async () => {
    const b = fakeBackend({ steps: [{ percent: 5 }] });           // never finishes
    const ac = new AbortController();
    const p = runJob(b.api, 'video-compress', { file }, {}, { signal: ac.signal, onProgress: (s) => { if (s.percent === 5) ac.abort(); } });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(b.deleted).toEqual(['job1']);                           // DELETE kills ffmpeg on the backend
    const cancelled = fakeBackend({ steps: [{ state: 'cancelled' }] });
    await expect(runJob(cancelled.api, 'x', { file }, {})).rejects.toSatisfy(isAbort);
  });
  it('tells offline from other failures', async () => {
    const b = fakeBackend({ offline: true });
    const err = await runJob(b.api, 'video-trim', { file }, {}).catch((e) => e);
    expect(isOffline(err)).toBe(true); expect(isOffline(new Error('400 Bad Request'))).toBe(false); expect(isAbort(err)).toBe(false);
  });
  it('formats time left and a status line', () => {
    expect([etaText(null), etaText(0.4), etaText(42.2), etaText(125), etaText(3725)]).toEqual(['', 'almost done', '43 s left', '2:05 left', '1 h 02 min left']);
    const s: JobStatus = { id: '1', op: 'x', state: 'running', percent: 41.7, eta: 75, speed: 2.5, stage: 'Encoding (pass 2 of 2)', elapsed: 3, error: '', filename: null, media_type: null, size: null, extra: {} };
    expect(progressLine(s)).toBe('Encoding (pass 2 of 2) · 41% · 1:15 left · 2.5x');
    expect(progressLine({ ...s, state: 'queued', stage: '' })).toBe('Waiting');
    expect(pollDelay(0)).toBeLessThan(pollDelay(100)); expect(pollDelay(1000)).toBe(500);
  });
});
