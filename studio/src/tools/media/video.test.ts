import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { Idle, type Mode, type RunContext } from '~/core/types';
import { withDefaults } from '~/core/runner';
import { duration, kbps, probeOutput, rate, streamTable, summaryRows, tagRows, type ProbeInfo } from './_probe';
import { etaText, forgetCapabilities, isAbort, isOffline, pollDelay, progressLine, runJob, type JobStatus } from './_jobs';
import { probeMedia } from './_device';
import { CLIP_MP4 } from './_fixtures';
import { fakeBackend } from './_testkit';
import tool, { applyCapabilities, applyDeviceCaps, CONVERT_PRESETS, outExt, QUALITY_LEVELS } from './video';
import { convertParams, crfOf, qualityLabel, sizeRows, unzipImages } from './_videoRun';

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
  it('every mode waits for a file; eight can run on this device and four are backend only', async () => {
    const b = backend();
    for (const m of tool.modes!) await expect(run(m, b.api, {})).rejects.toBeInstanceOf(Idle);
    expect(b.jobs).toHaveLength(0);
    const either = tool.modes!.filter((m) => m.options?.some((o) => o.id === 'engine')).map((m) => m.id);
    expect(either).toEqual(['video-converter', 'video-compress', 'video-resize', 'video-rotate', 'video-speed', 'mute-video', 'extract-audio', 'video-to-gif']);
    for (const m of tool.modes!) {
      if (either.includes(m.id)) { expect(m.runsOn, m.id).toBeUndefined(); expect(m.usesBackendWhenAvailable, m.id).toBe(true); expect(m.live, m.id).toBe(false); expect(m.options![0].id, m.id).toBe('engine'); }
      else expect(m.runsOn, m.id).toBe('backend');
    }
    const engine = mode('mute-video').options![0];
    expect(engine.kind === 'select' && [engine.default, ...engine.choices.map((c) => c.value)]).toEqual(['auto', 'auto', 'device', 'backend']);
    expect(engine.kind === 'select' && engine.choices.map((c) => c.label)).toEqual(['Automatic (this device when it can)', 'This device', 'Backend (ffmpeg)']);
    expect(tool.needsBackend).toBeUndefined();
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
  it('reports the final size against the target, and what was done after a miss', async () => {
    const hit = sizeRows({ source_bytes: 5e6, target_bytes: 1_000_000, estimated_bytes: 1_000_000, video_kbps: 248, passes: 2, codec: 'h264',
      fallback: 'Software two-pass, after a one-pass result missed the target', pass_note: 'Two-pass, bitrate corrected after a first result' }, 963_000);
    expect(hit.find((r) => r.label === 'Target size')).toEqual({ label: 'Target size', value: '977 KB: the result is 3.7% under', hint: 'Software two-pass, after a one-pass result missed the target' });
    expect(hit.find((r) => r.label === 'Video bitrate')).toEqual({ label: 'Video bitrate', value: '248 kbps', hint: 'Two-pass, bitrate corrected after a first result' });
    expect(hit.find((r) => r.label === 'Final size')!.value).toBe('940 KB');
    expect(hit.some((r) => r.label === 'Estimated before encoding')).toBe(false);          // with a target, the estimate is the target itself
    const over = sizeRows({ source_bytes: 5e6, target_bytes: 1_000_000 }, 1_200_000).find((r) => r.label === 'Target size')!;
    expect(over.value).toMatch(/20\.0% over/); expect(over.hint).toMatch(/Still over the target/);
    // The backend's notes about the fallback are shown with the result.
    const b = backend({ source_bytes: 1000, target_bytes: 500, final_bytes: 4, codec: 'h264', passes: 2, video_kbps: 233, notes: ['The hardware encoder came out 20.3% over the target, so the video was encoded again with the software two-pass encoder.'] });
    const out = await run(mode('video-compress'), b.api, { file: [clip] }, { by: 'size', target: 8, hardware: true });
    const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
    expect(rows.at(-1)).toMatchObject({ label: 'Note', value: expect.stringMatching(/hardware encoder came out 20\.3% over.*software two-pass/) });
    expect(rows.at(-2)).toMatchObject({ label: 'Engine', value: 'Backend (ffmpeg)' });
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
  it('labels each codec with the engine that has it, and drops one that neither has', () => {
    try {
      applyCapabilities({ video_encoders: { h264: true, h265: true, vp9: false, av1: false, prores: true } });
      const list = applyDeviceCaps({ video: ['avc', 'vp9'] });                       // as found by the browser's WebCodecs checks
      expect(list.map((c) => c.value)).toEqual(['h264', 'h265', 'vp9']);               // AV1: neither engine has it
      expect(list.map((c) => c.label)).toEqual(['H.264 (plays everywhere)', 'H.265 / HEVC (about 40% smaller, slower) · backend only', 'VP9 (WebM) · this device only']);
      const conv = mode('video-converter').options!.find((o) => o.id === 'codec')!;
      expect(conv.kind === 'select' && conv.choices.at(-1)).toEqual({ value: 'prores', label: 'ProRes 422 HQ (editing) · backend only' });
      // A device with no encoders at all (no WebCodecs): everything the backend has is marked as needing it.
      expect(applyDeviceCaps({ video: [] }).map((c) => c.label)).toEqual(['H.264 (plays everywhere) · backend only', 'H.265 / HEVC (about 40% smaller, slower) · backend only']);
    } finally {
      applyDeviceCaps(null);
      applyCapabilities({ video_encoders: { h264: true, h265: true, vp9: true, av1: true, h264_hw: true, h265_hw: true, prores: true } });
    }
    expect((mode('video-compress').options!.find((o) => o.id === 'codec') as { choices: { label: string }[] }).choices.map((c) => c.label).join()).not.toMatch(/only/);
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
    expect(rows[0].value).toMatch(/no quality lost/); expect(rows.at(-1)).toEqual({ label: 'Note', value: 'Subtitle track 1 was left out.' });
    expect(rows.at(-2)).toMatchObject({ label: 'Engine', value: 'Backend (ffmpeg)' });
  });
  it('sends the animation options and reports the estimate', async () => {
    const b = backend({ estimated_bytes: 2048, frames: 60, length: 5 });
    const out = await run(mode('video-to-gif'), b.api, { file: [clip] }, { start: 2, end: 7, dither: 'bayer', bayer: 2, colors: '64', loops: '3', palette: 'single' });
    expect(b.jobs[0].params).toMatchObject({ format: 'gif', start: 2, duration: 5, fps: 12, width: 480, loop_count: 3, colors: 64, dither: 'bayer', bayer_scale: 2, palette: 'single', speed: 1, reverse: false });
    expect(out.kind === 'multi' && out.parts[1].output.kind === 'kv' && out.parts[1].output.rows.map((r) => r.label)).toEqual(['Size', 'Estimated before encoding', 'Frames', 'Length', 'Engine']);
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
    expect(b.jobs[3].params).toEqual({ format: 'copy', track: 2 }); expect(copy.kind === 'multi' && copy.parts[0].output).toMatchObject({ kind: 'media', type: 'audio', filename: 'holiday.m4a' });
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

describe('Video Tools on this device (a real 3 second MP4; jsdom has no WebCodecs, so only jobs that copy can run here)', () => {
  const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
  const real = () => new File([CLIP_MP4() as BlobPart], 'clip.mp4', { type: 'video/mp4' });
  const run = (id: string, api: RunContext['api'], opt: Record<string, unknown> = {}) =>
    Promise.resolve().then(() => mode(id).run({ input: {}, files: { file: [real()] }, opt: { ...withDefaults(mode(id)), ...opt }, api, signal: new AbortController().signal }));
  const media = (o: Awaited<ReturnType<typeof run>>) => { const m = o.kind === 'multi' ? o.parts[0].output : o; if (m.kind !== 'media') throw new Error('not media'); return m; };
  const rows = (o: Awaited<ReturnType<typeof run>>) => { const p = o.kind === 'multi' ? o.parts[1].output : null; return p?.kind === 'kv' ? Object.fromEntries(p.rows.map((r) => [r.label, r])) : {}; };

  it('removes the sound here by default: no upload, picture copied', async () => {
    const b = fakeBackend();
    const out = await run('mute-video', b.api);
    expect(b.jobs).toHaveLength(0); expect(b.forms).toHaveLength(0);
    expect(media(out).filename).toBe('clip-muted.mp4');
    expect((await probeMedia(media(out).blob))!).toMatchObject({ audio: null, video: { codec: 'avc', width: 64, height: 48 } });
    expect(rows(out).Engine).toEqual({ label: 'Engine', value: 'This device (WebCodecs)', hint: 'This device can do this job, so nothing is uploaded.' });
  });
  it('uses the backend when asked to, even for a job this device could do', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'video/mp4' }) }) });
    const out = await run('mute-video', b.api, { engine: 'backend' });
    expect(b.jobs[0]).toMatchObject({ op: 'mute-video', files: ['file:clip.mp4'] });
    expect(rows(out).Engine).toMatchObject({ value: 'Backend (ffmpeg)', hint: 'You chose the backend (ffmpeg).' });
  });
  it('copies the soundtrack out, turns by the rotation flag and changes the container here', async () => {
    const b = fakeBackend();
    const audio = await run('extract-audio', b.api, { format: 'copy' });
    expect(media(audio)).toMatchObject({ type: 'audio', filename: 'clip.m4a' }); expect(rows(audio).Result.value).toBe('Copied without re-encoding (AAC)');
    expect((await probeMedia(media(audio).blob))!).toMatchObject({ video: null, audio: { codec: 'aac' } });
    const turned = await run('video-rotate', b.api, { rotation: '180', lossless: true });
    expect((await probeMedia(media(turned).blob))!.video).toMatchObject({ rotation: 180, codec: 'avc' }); expect(rows(turned).Note.value).toMatch(/Only the rotation flag was changed/);
    const mkv = await run('video-converter', b.api, { preset: 'remux', format: 'mkv' });
    expect(media(mkv).filename).toBe('clip.mkv'); expect((await probeMedia(media(mkv).blob))!.container).toBe('mkv');
    expect(rows(mkv)).toMatchObject({ Result: { value: 'Streams copied into the new container: no quality lost' }, Video: { value: 'copied (H.264)' }, Audio: { value: 'copied (AAC)' }, Engine: { value: 'This device (WebCodecs)' } });
    expect(b.jobs).toHaveLength(0);
  });
  it('falls back to the backend for a job that needs an encoder this device lacks, and says why', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'video/mp4' }) }) });
    const out = await run('video-resize', b.api);
    expect(b.jobs[0]).toMatchObject({ op: 'video-resize', params: { width: 0, height: 720 } });
    expect(rows(out).Engine).toMatchObject({ value: 'Backend (ffmpeg)', hint: expect.stringMatching(/no WebCodecs video encoder/) });
    for (const [id, opt, why] of [['video-compress', {}, /WebCodecs video encoder/], ['video-speed', {}, /WebCodecs video encoder/], ['extract-audio', { format: 'mp3' }, /no freely licensed MP3 encoder/],
      ['video-converter', { preset: 'editing' }, /ProRes can only be encoded by ffmpeg/], ['video-to-gif', { format: 'apng' }, /APNG is only written by ffmpeg/], ['video-to-gif', {}, /cannot decode the video/]] as const) {
      const fresh = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'video/mp4' }) }) });
      const o = await run(id, fresh.api, opt);
      expect(fresh.jobs, id).toHaveLength(1);
      const all = o.kind === 'multi' ? o.parts.flatMap((p) => (p.output.kind === 'kv' ? p.output.rows : [])) : [];
      expect(all.find((r) => r.label === 'Engine'), id).toMatchObject({ value: 'Backend (ffmpeg)', hint: expect.stringMatching(why) });
    }
  });
  it('never uploads when "This device" is chosen: it stops with the reason instead', async () => {
    const b = fakeBackend();
    await expect(run('video-resize', b.api, { engine: 'device' })).rejects.toThrow(/cannot run on this device\. This browser has no WebCodecs video encoder.*Set Engine to Automatic or Backend/);
    await expect(run('video-to-gif', b.api, { engine: 'device' })).rejects.toThrow(/cannot run on this device\. This device cannot decode the video/);
    await expect(run('extract-audio', b.api, { engine: 'device', format: 'mp3' })).rejects.toThrow(/MP3 cannot be encoded on this device/);
    expect(b.jobs).toHaveLength(0); expect(b.forms).toHaveLength(0);
  });
  it('explains an offline backend after an automatic fallback, instead of only saying it is offline', async () => {
    await expect(run('video-resize', fakeBackend({ offline: true }).api)).rejects.toThrow(/needs the Devvy backend, which is not running\. This browser has no WebCodecs video encoder/);
    await expect(run('mute-video', fakeBackend({ offline: true }).api, { engine: 'backend' })).rejects.toThrow(/Backend not connected/);
    expect(media(await run('mute-video', fakeBackend({ offline: true }).api)).filename).toBe('clip-muted.mp4');     // offline does not matter for what the device can do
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
