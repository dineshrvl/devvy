/**
 * The device engine on real (tiny) files. jsdom has no WebCodecs, so nothing here encodes or decodes compressed video
 * or audio: these tests cover what needs no codec (reading, copying, remuxing, cutting on keyframes, muting, pulling the
 * soundtrack out, soft subtitles, tags) and PCM encoding. Re-encoding paths are planned in engine.test.ts and need a browser.
 */
import { describe, expect, it } from 'vitest';
import { canEncodePcm, deviceCaps, encodePcm, encoderRate, keyframesBefore, probeMedia, readTags, runDeviceJob, writeTags } from './_device';
import { NO_CAPS, planConvert, planExtractAudio, planMute, planRotate, planTrimJob, type DeviceJob, type MediaProbe } from './_engine';
import { CLIP_MP4, TONE_FLAC, TONE_M4A, TONE_MP3, TONE_OGG } from './_fixtures';
import { parseSubtitles } from './_subtitles';
import { decodeWav16 } from './_wav';

const blob = (b: Uint8Array, type = '') => new Blob([b as BlobPart], { type });
const clip = () => blob(CLIP_MP4(), 'video/mp4');
const job = (p: { ok: true; job: DeviceJob } | { ok: false; reason: string }) => { if (!p.ok) throw new Error(p.reason); return p.job; };

describe('device engine: reading', () => {
  it('finds no encoders under jsdom and says so instead of failing', async () => {
    const caps = await deviceCaps();
    expect(caps.webcodecs).toBe(false); expect(caps.video).toEqual([]); expect(caps.audio).toEqual(['pcm']);
  });
  it('reads container, tracks, size, frame rate and length', async () => {
    const p = (await probeMedia(clip()))!;
    expect(p).toMatchObject({ container: 'mp4', duration: 3, videoTracks: 1, audioTracks: 1, video: { codec: 'avc', width: 64, height: 48, fps: 10, rotation: 0, decodable: false }, audio: { codec: 'aac', sampleRate: 22050, channels: 1 } });
    expect((await probeMedia(blob(TONE_MP3())))!).toMatchObject({ container: 'mp3', video: null, audio: { codec: 'mp3' } });
    expect(await probeMedia(blob(new TextEncoder().encode('RIFF....AVI LIST not really a video')))).toBeNull();
  });
  it('finds the keyframe at or before a time without decoding', async () => {
    expect(await keyframesBefore(clip(), [0, 0.5, 1, 1.95, 2.4])).toEqual([0, 0, 1, 1, 2]);
  });
});

describe('device engine: jobs that copy', () => {
  const probe = async () => (await probeMedia(clip()))!;
  it('trims on keyframes without re-encoding and reports that the cut is exact', async () => {
    const p = await probe();
    const r = await runDeviceJob(clip(), job(planTrimJob({ start: 1, end: 2, mode: 'precise' }, 'clip.mp4', p, NO_CAPS)), p, NO_CAPS);
    expect(r.videoCopied).toBe(true); expect(r.trim).toMatchObject({ wholeGops: true, startsAt: 1, endsAt: 2 }); expect(r.notes[0]).toMatch(/keyframes.*copied without re-encoding/);
    const out = (await probeMedia(r.blob))!;
    expect(out.container).toBe('mp4'); expect(out.video).toMatchObject({ codec: 'avc', width: 64, height: 48 });
    expect(out.duration).toBeGreaterThan(0.95); expect(out.duration).toBeLessThan(1.1);
    expect(r.blob.type).toBe('video/mp4');
  });
  it('refuses an exact cut between keyframes when there is no encoder, rather than cutting somewhere else', async () => {
    const p = await probe();
    await expect(runDeviceJob(clip(), job(planTrimJob({ start: 0.5, end: 2.5, mode: 'precise' }, 'clip.mp4', p, NO_CAPS)), p, NO_CAPS)).rejects.toThrow(/WebCodecs/);
  });
  it('makes a fast cut that starts at the keyframe before the In point', async () => {
    const p = await probe();
    const r = await runDeviceJob(clip(), job(planTrimJob({ start: 1.5, end: 0, mode: 'fast' }, 'clip.mp4', p, NO_CAPS)), p, NO_CAPS);
    expect(r.videoCopied).toBe(true); expect(r.trim!.startsAt).toBe(1); expect(r.notes[0]).toMatch(/starts 0\.50 s early/);
    const out = (await probeMedia(r.blob))!;
    expect(out.duration).toBeGreaterThan(1.9); expect(out.duration).toBeLessThan(2.2);
  });
  it('removes the sound and leaves the picture untouched', async () => {
    const p = await probe();
    const r = await runDeviceJob(clip(), job(planMute('clip.mp4', p)), p, NO_CAPS);
    const out = (await probeMedia(r.blob))!;
    expect(out.audio).toBeNull(); expect(out.video!.codec).toBe('avc'); expect(r.videoCopied).toBe(true); expect(out.duration).toBeCloseTo(3, 1);
  });
  it('changes the container only, keeping both streams', async () => {
    const p = await probe();
    for (const format of ['mkv', 'mov'] as const) {
      const r = await runDeviceJob(clip(), job(planConvert({ format, codec: 'auto', audio_codec: 'auto', audio_track: 'first', subtitles: 'none', metadata: 'keep' }, p, NO_CAPS)), p, NO_CAPS);
      const out = (await probeMedia(r.blob))!;
      expect(out.container).toBe(format); expect(out.video!.codec).toBe('avc'); expect(out.audio!.codec).toBe('aac'); expect(r.videoCopied).toBe(true);
    }
    const tags = await readTags((await runDeviceJob(clip(), job(planConvert({ format: 'mkv', codec: 'auto', audio_codec: 'auto', audio_track: 'first', metadata: 'strip' }, p, NO_CAPS)), p, NO_CAPS)).blob);
    expect(tags!.tags.title).toBeUndefined();
    expect((await readTags(clip()))!.tags.title).toBe('Fixture');
  });
  it('copies the soundtrack out as a file of its own', async () => {
    const p = await probe();
    const r = await runDeviceJob(clip(), job(planExtractAudio({ format: 'copy', bitrate: 192, track: 1 }, p, NO_CAPS)), p, NO_CAPS);
    expect(r.ext).toBe('m4a'); expect(r.blob.type).toBe('audio/mp4');
    const out = (await probeMedia(r.blob))!;
    expect(out.video).toBeNull(); expect(out.audio).toMatchObject({ codec: 'aac', sampleRate: 22050 }); expect(out.duration).toBeCloseTo(3, 1);
  });
  it('turns a video by rewriting the rotation flag only', async () => {
    const p = await probe();
    const r = await runDeviceJob(clip(), job(planRotate({ rotation: '90', lossless: true }, 'clip.mp4', p, NO_CAPS)), p, NO_CAPS);
    const out = (await probeMedia(r.blob))!;
    expect(r.videoCopied).toBe(true); expect(out.video).toMatchObject({ rotation: 90, width: 48, height: 64 });
  });
  it('adds subtitles as a track that can be switched off, shifted when the video is trimmed too', async () => {
    const p = await probe();
    const cues = parseSubtitles('1\n00:00:00,500 --> 00:00:01,400\nHello\n\n2\n00:00:02,000 --> 00:00:02,800\n<i>World</i>\n').cues;
    const whole = await runDeviceJob(clip(), { container: 'mp4', video: {}, audio: {}, tags: 'keep', notes: [] }, p, NO_CAPS, {}, { soft: { cues, language: 'eng' } });
    const text = new TextDecoder('latin1').decode(new Uint8Array(await whole.blob.arrayBuffer()));
    expect(text).toContain('wvtt'); expect(text).toContain('Hello'); expect(text).toContain('<i>World</i>');
    expect((await probeMedia(whole.blob))!).toMatchObject({ duration: 3, video: { codec: 'avc' }, audio: { codec: 'aac' } });
    expect((await readTags(whole.blob))!.tags.title).toBe('Fixture');
    await expect(runDeviceJob(clip(), { container: 'mov', video: {}, audio: {}, notes: [] }, p as MediaProbe, NO_CAPS, {}, { soft: { cues } })).rejects.toThrow(/MOV files cannot carry a subtitle track/);
  });
  it('stops when cancelled', async () => {
    const p = await probe();
    const ac = new AbortController(); ac.abort();
    await expect(runDeviceJob(clip(), job(planMute('clip.mp4', p)), p, NO_CAPS, { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('reports progress in the shape the progress bar draws', async () => {
    const p = await probe();
    const seen: (number | null)[] = [];
    await runDeviceJob(clip(), job(planMute('clip.mp4', p)), p, NO_CAPS, { onProgress: (s) => { seen.push(s.percent); expect(s.state).toBe('running'); expect(s.stage).toMatch(/this device|Done/); } });
    expect(seen[0]).toBe(0); expect(seen.at(-1)).toBe(100);
  });
});

describe('device engine: tags', () => {
  const cover = { data: Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9), mimeType: 'image/jpeg', kind: 'coverFront' as const };
  it('rewrites tags in MP3, M4A, FLAC and Ogg without touching the audio', async () => {
    for (const [name, bytes, container] of [['mp3', TONE_MP3(), 'mp3'], ['m4a', TONE_M4A(), 'mp4'], ['flac', TONE_FLAC(), 'flac'], ['ogg', TONE_OGG(), 'ogg']] as const) {
      const before = (await readTags(blob(bytes)))!;
      expect(before.container, name).toBe(container); expect(before.tags.title, name).toBe('Old title');
      const out = await writeTags(blob(bytes), { title: 'New title', artist: 'Someone', album: 'An album', trackNumber: 3, genre: 'Jazz', date: new Date(Date.UTC(2001, 0, 1)), images: [cover] });
      const after = (await readTags(out))!;
      expect(after.tags, name).toMatchObject({ title: 'New title', artist: 'Someone', album: 'An album', trackNumber: 3, genre: 'Jazz' });
      expect(after.tags.date?.getUTCFullYear(), name).toBe(2001);
      expect(after.tags.images?.[0].data.length, name).toBe(cover.data.length);
      expect(after.codec, name).toBe(before.codec);
      expect(Math.abs(after.duration - before.duration), name).toBeLessThan(0.08);       // MP3 gains or loses at most one frame of encoder delay bookkeeping
    }
  });
  it('removes every tag when given none', async () => {
    const out = (await readTags(await writeTags(blob(TONE_MP3()), { creationTime: null })))!;
    expect(out.tags.title).toBeUndefined(); expect(out.tags.artist).toBeUndefined();
  });
  it('says so for a container it cannot write tags into', async () => {
    const wav = await encodePcm({ sampleRate: 8000, channels: [new Float32Array(800)] }, { container: 'wav', codec: 'pcm' });
    await expect(writeTags(wav, { title: 'x' })).rejects.toThrow(/WAV files cannot be written on this device/);
    expect(await readTags(blob(Uint8Array.of(1, 2, 3, 4)))).toBeNull();
  });
});

describe('device engine: encoding processed audio', () => {
  it('writes samples through the same path the lossy encoders use (checked with PCM)', async () => {
    const rate = 8000, c = Float32Array.from({ length: rate * 2.5 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / rate));
    const seen: number[] = [];
    const out = await encodePcm({ sampleRate: rate, channels: [c, c.map((v) => -v)] }, { container: 'wav', codec: 'pcm' }, { onProgress: (s) => seen.push(s.percent ?? -1) });
    const back = decodeWav16(new Uint8Array(await out.arrayBuffer()));
    expect(back.sampleRate).toBe(rate); expect(back.channels).toHaveLength(2); expect(back.channels[0]).toHaveLength(c.length);
    expect(back.channels[0][1234]).toBeCloseTo(c[1234], 3); expect(back.channels[1][1234]).toBeCloseTo(-c[1234], 3);   // chunk boundaries (one second each) leave no gap or repeat
    expect(back.channels[0][8000]).toBeCloseTo(c[8000], 3); expect(back.channels[0][16001]).toBeCloseTo(c[16001], 3);
    expect(seen.at(-1)).toBe(100);
  });
  it('knows which rates each encoder takes and that jsdom has no AAC or Opus encoder', async () => {
    expect([encoderRate('opus', 44100), encoderRate('opus', 48000), encoderRate('aac', 44100), encoderRate('aac', 7350), encoderRate('flac', 7350)]).toEqual([48000, 48000, 44100, 48000, 7350]);
    expect(await canEncodePcm({ container: 'm4a', codec: 'aac', bitrate: 128000 }, 44100, 2)).toBe(false);
    expect(await canEncodePcm({ container: 'ogg', codec: 'opus', bitrate: 96000 }, 48000, 2)).toBe(false);
    expect(await canEncodePcm({ container: 'wav', codec: 'pcm' }, 44100, 2)).toBe(true);
    await expect(encodePcm({ sampleRate: 8000, channels: [] }, { container: 'wav', codec: 'pcm' })).rejects.toThrow(/no audio/);
  });
});
