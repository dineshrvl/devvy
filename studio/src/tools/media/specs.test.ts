import { describe, expect, it } from 'vitest';
import { Idle, type Mode, type RunContext } from '~/core/types';
import { withDefaults } from '~/core/runner';
import { findEntry, searchEntries } from '~/core/registry';
import { AS_OF, PLATFORMS, platformById, type Rule } from './_platforms';
import { checkPlatform, checkRule, clock, containerOf, factsFromFfprobe, factsFromProbe, normCodec, planFix, resolutionOk, shape, type VideoFacts } from './_specs';
import { fakeBackend } from './_testkit';
import tool from './social-video';
import { joinParams, reframeParams, sourceTable, summaryTable, watermarkParams } from './_socialVideoRun';

const MB = 1024 * 1024;
const facts = (o: Partial<VideoFacts> = {}): VideoFacts => ({ container: 'mp4', bytes: 50 * MB, seconds: 30, width: 1080, height: 1920, fps: 30, vcodec: 'h264', acodec: 'aac', bitrate: 50 * MB * 8 / 30, ...o });
const P = (id: string) => platformById(id)!;
const statusOf = (id: string, f: VideoFacts, kind: Rule['kind']) => checkPlatform(P(id), f).findings.filter((x) => x.rule.kind === kind).map((x) => x.status);

describe('platform data', () => {
  it('is dated, sourced from the platforms themselves, and well formed', () => {
    expect(AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PLATFORMS.map((p) => p.id)).toEqual(['youtube', 'youtube-shorts', 'instagram-reels', 'instagram-feed', 'instagram-stories', 'tiktok', 'linkedin', 'x', 'facebook', 'whatsapp-status', 'snapchat']);
    const official = /^https:\/\/(support\.google\.com|help\.instagram\.com|support\.tiktok\.com|www\.linkedin\.com|help\.x\.com|docs\.x\.com|www\.facebook\.com|faq\.whatsapp\.com|help\.snapchat\.com)\//;
    for (const p of PLATFORMS) {
      expect(p.sources.length, p.id).toBeGreaterThan(0);
      for (const s of p.sources) expect(s.url, p.id).toMatch(official);
      // A platform without rules must say why.
      if (!p.rules.length) expect(p.notes.join(' '), p.id).toMatch(/does not publish/);
      for (const r of p.rules) {
        if ('min' in r && 'max' in r && typeof r.min === 'number' && typeof r.max === 'number') expect(r.min, `${p.id} ${r.kind}`).toBeLessThanOrEqual(r.max);
        expect(r.why, `${p.id} ${r.kind}`).toBeTruthy();
      }
      if (p.canvas) expect(p.canvas.every((n) => n % 2 === 0)).toBe(true);
    }
  });
  it('keeps the published numbers', () => {
    expect(P('youtube-shorts').rules.find((r) => r.kind === 'duration')).toMatchObject({ max: 180 });
    expect(P('x').rules.find((r) => r.kind === 'duration')).toMatchObject({ max: 140 });
    expect(P('linkedin').rules.find((r) => r.kind === 'bitrate')).toMatchObject({ min: 192_000, max: 30_000_000 });
    expect(P('whatsapp-status').rules.find((r) => r.kind === 'duration')).toMatchObject({ max: 90 });
    expect(P('tiktok').rules.find((r) => r.kind === 'duration')).toMatchObject({ max: 3600 });
  });
});

describe('reading facts', () => {
  it('names codecs and containers the way the rules do', () => {
    expect(normCodec('avc')).toBe('h264'); expect(normCodec('HEVC')).toBe('hevc'); expect(normCodec(null)).toBeNull(); expect(normCodec('dnxhd')).toBe('dnxhd');
    expect(containerOf('a.MOV')).toBe('mov'); expect(containerOf('a.m4v')).toBe('mp4'); expect(containerOf('clip', 'mov,mp4,m4a,3gp,3g2,mj2')).toBe('mp4');
    expect(containerOf('clip', 'matroska,webm')).toBe('webm'); expect(containerOf('clip', 'mkv')).toBe('mkv'); expect(containerOf('clip')).toBe('unknown');
  });
  it('from the device probe and from ffprobe, turning rotated videos upright', () => {
    const f = factsFromProbe('v.mp4', { container: 'mp4', size: 1000, duration: 4, video: { codec: 'avc', width: 720, height: 1280, fps: 29.97, rotation: 0, decodable: true }, audio: null, audioTracks: 0, videoTracks: 1 });
    expect(f).toMatchObject({ vcodec: 'h264', acodec: null, width: 720, height: 1280, bitrate: 2000 });
    const g = factsFromFfprobe('v.mov', { format: { format_name: 'mov,mp4', duration: '10', size: '2000000' },
      streams: [{ codec_type: 'video', codec_name: 'hevc', width: 1920, height: 1080, avg_frame_rate: '30000/1001', side_data_list: [{ rotation: -90 }] }, { codec_type: 'audio', codec_name: 'aac' }] });
    expect(g).toMatchObject({ container: 'mov', width: 1080, height: 1920, vcodec: 'hevc', acodec: 'aac', seconds: 10, bitrate: 1_600_000 });
    expect(g.fps).toBeCloseTo(29.97, 2);
    expect(factsFromFfprobe('x', {}, 5)).toMatchObject({ bytes: 5, seconds: 0, width: 0, bitrate: 0 });
  });
  it('formats times and shapes', () => {
    expect(clock(75)).toBe('1:15'); expect(clock(3725)).toBe('1:02:05'); expect(clock(0)).toBe('0:00');
    expect(shape(1920, 1080)).toBe('16:9'); expect(shape(1080, 1350)).toBe('4:5'); expect(shape(1000, 333)).toBe('3:1'); expect(shape(1001, 333)).toBe('3.01:1'); expect(shape(0, 5)).toBe('?');
  });
});

describe('checking', () => {
  it('a vertical 30 s phone video fits Reels, Shorts, TikTok and WhatsApp', () => {
    for (const id of ['instagram-reels', 'youtube-shorts', 'tiktok', 'whatsapp-status', 'snapchat']) expect(checkPlatform(P(id), facts()).verdict, id).toBe('ok');
  });
  it('limits fail and advice warns', () => {
    const long = facts({ seconds: 200 });
    expect(checkPlatform(P('youtube-shorts'), long).verdict).toBe('fail');
    expect(checkPlatform(P('x'), long).verdict).toBe('fail');
    expect(statusOf('youtube-shorts', facts({ width: 1920, height: 1080 }), 'aspect')).toEqual(['warn']);
    expect(statusOf('instagram-reels', facts({ width: 2400, height: 1000 }), 'aspect')).toEqual(['fail']);   // 2.4:1 is wider than 1.91:1
    expect(statusOf('instagram-reels', facts({ fps: 24 }), 'fps')).toEqual(['warn']);
    expect(statusOf('youtube', facts({ seconds: 20 * 60 }), 'duration')).toEqual(['ok', 'warn']);           // over 15 minutes: unverified accounts only
    expect(statusOf('linkedin', facts({ seconds: 2 }), 'duration')).toEqual(['fail']);
    expect(statusOf('linkedin', facts({ vcodec: 'prores' }), 'vcodec')).toEqual(['warn']);
    expect(statusOf('whatsapp-status', facts({ container: 'mov' }), 'container')).toEqual(['fail']);
    expect(statusOf('facebook', facts({ acodec: null }), 'acodec')).toEqual(['ok']);                      // silence breaks no audio rule
  });
  it('a ratio a few pixels off still counts (even sizes)', () => {
    expect(statusOf('snapchat', facts({ width: 1080, height: 1918 }), 'aspect')).toEqual(['ok']);
    expect(statusOf('facebook', facts({ width: 1440, height: 1800 }), 'aspect')).toEqual(['ok']);
  });
  it('unreadable facts are unknown, not failures', () => {
    const f = facts({ seconds: 0, width: 0, height: 0, fps: 0, vcodec: null, bitrate: 0 });
    const r = checkPlatform(P('linkedin'), f);
    expect(r.findings.filter((x) => x.status === 'unknown').map((x) => x.rule.kind)).toEqual(['duration', 'resolution', 'aspect', 'fps', 'bitrate', 'vcodec']);
    expect(r.verdict).toBe('ok');
  });
  it('resolution boxes, turned and not', () => {
    const li = P('linkedin').rules.find((r) => r.kind === 'resolution') as Extract<Rule, { kind: 'resolution' }>;
    expect(resolutionOk(li, 1080, 1920)).toBe(true);    // vertical is fine on LinkedIn
    expect(resolutionOk(li, 4096, 2304)).toBe(true); expect(resolutionOk(li, 4098, 2304)).toBe(false); expect(resolutionOk(li, 200, 100)).toBe(false);
    const x = P('x').rules.find((r) => r.kind === 'resolution') as Extract<Rule, { kind: 'resolution' }>;
    expect(resolutionOk(x, 1920, 1080)).toBe(true); expect(resolutionOk(x, 1080, 1920)).toBe(false); expect(resolutionOk(x, 1200, 1900)).toBe(true); expect(resolutionOk(x, 3840, 2160)).toBe(false);
  });
  it('YouTube\'s bitrate advice follows the resolution and frame rate', () => {
    const r = P('youtube').rules.find((x) => x.kind === 'bitrate-table')!;
    expect(checkRule(r, facts({ width: 1920, height: 1080, fps: 30, bitrate: 8e6 })).status).toBe('ok');
    expect(checkRule(r, facts({ width: 1920, height: 1080, fps: 60, bitrate: 8e6 }))).toMatchObject({ status: 'warn', expected: 'about 12 Mbps for 1080p at a high frame rate' });
    expect(checkRule(r, facts({ width: 200, height: 100 })).status).toBe('unknown');
  });
});

describe('planning a fix', () => {
  it('a wide 3-minute 4K video for Shorts: reframe and cut', () => {
    const plan = planFix(P('youtube-shorts'), facts({ width: 3840, height: 2160, seconds: 240 }), 'blur');
    expect(plan.params).toMatchObject({ width: 1080, height: 1920, fit: 'blur', max_seconds: 180, fps: 0, target_mb: 0 });
    expect(plan.needed).toBe(true);
    expect(plan.steps[0]).toMatch(/1080 x 1920 \(9:16\) by filling the sides with a blurred copy/);
    expect(plan.steps.at(-1)).toMatch(/MP4 with H.264/);
  });
  it('X: shrink into the box, cap 60 fps, cut to 2:20 and compress under 512 MB', () => {
    const plan = planFix(P('x'), facts({ width: 3840, height: 2160, fps: 120, seconds: 600, bytes: 3000 * MB }));
    expect(plan.params).toMatchObject({ width: 1920, height: 1080, fps: 60, max_seconds: 140 });
    expect(plan.params.target_mb).toBe(486.4);
    // A cut that alone brings it under the limit needs no size target.
    expect(planFix(P('x'), facts({ seconds: 600, bytes: 600 * MB, width: 1280, height: 720 })).params.target_mb).toBe(0);
  });
  it('LinkedIn: too wide gets bars to 2.4:1, too high a bitrate gets a ceiling, too short cannot be fixed', () => {
    const plan = planFix(P('linkedin'), facts({ width: 3000, height: 1000, bitrate: 40e6, seconds: 2 }));
    expect([plan.params.width, plan.params.height]).toEqual([3000, 1250]);
    expect(plan.params.max_kbps).toBe(28372);
    expect(plan.cannot.join(' ')).toMatch(/shorter than 3 seconds/);
  });
  it('raises the frame rate only to meet a limit, never for advice', () => {
    expect(planFix(P('linkedin'), facts({ fps: 8 })).params.fps).toBe(10);
    const reels = planFix(P('instagram-reels'), facts({ fps: 24 }));
    expect(reels.params.fps).toBe(0); expect(reels.needed).toBe(false); expect(reels.cannot[0]).toMatch(/24 fps/);
  });
  it('only a codec or file type off still re-encodes; a video that fits needs nothing', () => {
    const plan = planFix(P('whatsapp-status'), facts({ container: 'mov' }));
    expect(plan.needed).toBe(true); expect(plan.steps).toEqual(['Save as MP4 with H.264 video and AAC sound.']);
    expect(planFix(P('instagram-reels'), facts()).needed).toBe(false);
    expect(planFix(P('instagram-feed'), facts({ width: 1920, height: 1080 })).needed).toBe(false);   // nothing published to check
  });
});

describe('Social Video screen', () => {
  const mode = (id: string) => tool.modes!.find((m) => m.id === id)!;
  const run = (m: Mode, api: RunContext['api'], files: Record<string, File[]>, opt: Record<string, unknown> = {}) =>
    Promise.resolve().then(() => m.run({ input: {}, files, opt: { ...withDefaults(m), ...opt }, api, signal: new AbortController().signal }));
  const clip = (name = 'a.mp4') => new File(['v'.repeat(100)], name, { type: 'video/mp4' });

  it('every mode waits for its files', async () => {
    const b = fakeBackend();
    for (const m of tool.modes!) await expect(run(m, b.api, {}), m.id).rejects.toBeInstanceOf(Idle);
    await expect(run(mode('video-join'), b.api, { files: [clip()] })).rejects.toBeInstanceOf(Idle);
    await expect(run(mode('video-watermark'), b.api, { files: [clip()] })).rejects.toThrow('Add a logo image');
    await expect(run(mode('video-watermark'), b.api, { files: [clip()] }, { kind: 'text', text: ' ' })).rejects.toThrow('Type the watermark text');
    expect(b.jobs).toHaveLength(0);
  });
  it('turns options into job settings', () => {
    const wm = withDefaults(mode('video-watermark'));
    expect(watermarkParams(wm)).toEqual({ kind: 'image', position: 'bottom-right', margin: 3, offset_x: 0, offset_y: 0, opacity: 80, fade_in: 0, fade_out: 0, scale: 15 });
    expect(watermarkParams({ ...wm, kind: 'text', text: 'Hi' })).toMatchObject({ kind: 'text', text: 'Hi', text_size: 5, colour: '#ffffff', shadow: true, box: false });
    expect(joinParams(withDefaults(mode('video-join')))).toEqual({ mode: 'auto', size: 'first', fit: 'pad', colour: '#000000', fps: '0', crossfade: 0 });
    expect(reframeParams(withDefaults(mode('video-reframe')))).toEqual({ width: 1080, height: 1920, fit: 'blur', colour: '#000000' });
  });
  it('watermarks each video with the same logo, as separate jobs', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['out'], { type: 'video/mp4' }), filename: 'watermarked.mp4' }) });
    const logo = new File(['png'], 'logo.png', { type: 'image/png' });
    const out = await run(mode('video-watermark'), b.api, { files: [clip('a.mp4'), clip('b.mov')], logo: [logo] });
    expect(b.jobs.map((j) => [j.op, j.files])).toEqual([['video-watermark', ['files:a.mp4', 'files:logo.png']], ['video-watermark', ['files:b.mov', 'files:logo.png']]]);
    expect(out.kind === 'files' && out.files.map((f) => f.filename)).toEqual(['a-watermarked.mp4', 'b-watermarked.mov']);
    const one = await run(mode('video-watermark'), b.api, { files: [clip()] }, { kind: 'text', text: '© me' });
    expect(b.jobs.at(-1)!.files).toEqual(['files:a.mp4']);
    expect(one.kind === 'multi' && one.parts.map((p) => p.title)).toEqual(['Video', 'Details']);
  });
  it('joins in order and says why it re-encoded', async () => {
    const b = fakeBackend({ result: () => ({ blob: new Blob(['j'], { type: 'video/mp4' }), filename: 'joined.mp4', extra: { copied: false, reason: 'File 2 has a different width from file 1.', width: 1280, height: 720, fps: 30, length: 9.5 } }) });
    const out = await run(mode('video-join'), b.api, { files: [clip('intro.mp4'), clip('main.mp4'), clip('outro.mp4')] }, { crossfade: 0.5 });
    expect(b.jobs[0]).toMatchObject({ op: 'video-join', files: ['files:intro.mp4', 'files:main.mp4', 'files:outro.mp4'], params: { crossfade: 0.5 } });
    const rows = out.kind === 'multi' && out.parts[1].output.kind === 'kv' ? out.parts[1].output.rows : [];
    expect(rows.find((r) => r.label === 'Method')).toMatchObject({ value: 'Re-encoded to one format', hint: 'File 2 has a different width from file 1.' });
    expect(rows.find((r) => r.label === 'Length')?.value).toBe('0:10');
  });
  it('says plainly when the backend is not running', async () => {
    const b = fakeBackend({ offline: true });
    await expect(run(mode('video-reframe'), b.api, { file: [clip()] })).rejects.toThrow(/needs the Devvy backend/);
    await expect(run(mode('platform-check'), b.api, { file: [clip()] })).rejects.toThrow(/cannot read this video/);
  });
  it('checks a file this device cannot read through ffprobe, then fixes it with one job', async () => {
    const info = { format: { format_name: 'mov,mp4', duration: '200', size: String(60 * MB), bit_rate: '2400000' },
      streams: [{ codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30/1' }, { codec_type: 'audio', codec_name: 'aac' }] };
    const b = fakeBackend({ form: () => info, result: () => ({ blob: new Blob(['f'], { type: 'video/mp4' }), filename: 'fitted.mp4' }) });
    const all = await run(mode('platform-check'), b.api, { file: [clip('talk.mp4')] });
    expect(b.forms[0].path).toBe('/studio/media/inspect');
    expect(all.kind === 'multi' && all.parts.map((p) => p.title)).toEqual(['All platforms', 'Video', 'Sources', 'As of']);
    const table = all.kind === 'multi' && all.parts[0].output.kind === 'table' ? all.parts[0].output : null;
    expect(table!.rows.find((r) => r[0] === 'YouTube Shorts')![1]).toBe('Will be refused or cut');
    expect(table!.rows.find((r) => r[0] === 'YouTube')![1]).toBe('Uploads, with advice');   // 2.4 Mbps is under the 8 Mbps advised for 1080p
    const one = await run(mode('platform-check'), b.api, { file: [clip('talk.mp4')] }, { platform: 'youtube-shorts' });
    expect(one.kind === 'multi' && one.parts.map((p) => p.title)).toEqual(['YouTube Shorts', 'Fix', 'Video', 'Sources', 'As of']);
    const fixed = await run(mode('platform-fix'), b.api, { file: [clip('talk.mp4')] }, { platform: 'youtube-shorts' });
    expect(b.jobs).toEqual([expect.objectContaining({ op: 'video-fit', params: { width: 1080, height: 1920, fit: 'blur', colour: '#000000', max_seconds: 180, fps: 0, target_mb: 0, max_kbps: 0 } })]);
    expect(fixed.kind === 'multi' && fixed.parts[0].output).toMatchObject({ kind: 'media', filename: 'talk-youtube-shorts.mp4' });
    // Nothing off: no job.
    const ok = await run(mode('platform-fix'), b.api, { file: [clip('talk.mp4')] }, { platform: 'youtube' });
    expect(b.jobs).toHaveLength(1);
    expect(ok.kind === 'multi' && ok.parts[0].output.kind === 'kv' && ok.parts[0].output.rows[0].label).toBe('Nothing to fix');
  });
  it('lists every platform with its sources', () => {
    expect(summaryTable(facts()).rows).toHaveLength(PLATFORMS.length);
    expect(sourceTable().rows.length).toBeGreaterThanOrEqual(PLATFORMS.length);
  });
  it('is found by what people search for', () => {
    for (const [q, slug] of [['watermark video', 'video-watermark'], ['add logo to video', 'video-watermark'], ['merge videos', 'video-join'], ['join mp4', 'video-join'],
      ['reels size', 'platform-check'], ['shorts requirements', 'platform-check'], ['tiktok video size', 'platform-check']] as const) {
      expect(searchEntries(q, 5).map((e) => e.slug), q).toContain(slug);
    }
    expect(findEntry('platform-fix')?.tool.id).toBe('social-video');
  });
});
