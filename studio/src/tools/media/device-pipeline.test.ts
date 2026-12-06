/**
 * The re-encoding paths of the device engine, run end to end with stand-in codecs. jsdom has no WebCodecs, so real
 * H.264 or AAC cannot be decoded or encoded here. mediabunny lets a program register its own coders, so these tests
 * register trivial ones (a decoder that hands out grey frames and a tone, an encoder that writes four-byte packets).
 * That exercises everything this app wrote around the codecs: trimming to the exact frame, changing speed, keeping
 * sound in step, progress and cancel. Picture quality, real encoders and drawing on frames still need a browser.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as m from 'mediabunny';
import { probeMedia, runDeviceJob } from './_device';
import { planCompress, planConvert, planSpeed, planTrimJob, type DeviceCaps, type DeviceJob, type MediaProbe, type Plan } from './_engine';
import { CLIP_MP4 } from './_fixtures';

const W = 64, H = 48;
class GreyFrames extends m.CustomVideoDecoder {
  static override supports(codec: m.VideoCodec) { return codec === 'avc'; }
  init() { /* nothing to set up */ }
  decode(packet: m.EncodedPacket) { this.onSample(new m.VideoSample(new Uint8Array(W * H * 1.5).fill(128), { format: 'I420', codedWidth: W, codedHeight: H, timestamp: packet.timestamp, duration: packet.duration })); }
  flush() { /* every packet is answered at once */ }
  close() { /* nothing to free */ }
}
const calls: { encoder: number; timestamp: number; duration: number; key: boolean }[] = [];
let encoders = 0;
/** The frames the real encode received. mediabunny first tries a throwaway encoder with one frame to see that the codec works; that one is left out. */
const frames = () => { const by = new Map<number, typeof calls>(); for (const c of calls) by.set(c.encoder, [...(by.get(c.encoder) ?? []), c]); return [...by.values()].sort((a, b) => b.length - a.length)[0] ?? []; };
class FourBytes extends m.CustomVideoEncoder {
  static override supports(codec: m.VideoCodec) { return codec === 'vp8'; }
  private count = 0;
  private id = ++encoders;
  init() { /* nothing to set up */ }
  encode(sample: m.VideoSample, options: VideoEncoderEncodeOptions) {
    const key = this.count === 0 || !!options.keyFrame;
    calls.push({ encoder: this.id, timestamp: sample.timestamp, duration: sample.duration, key });
    this.onPacket(new m.EncodedPacket(Uint8Array.of(this.count++ & 255, 1, 2, 3), key ? 'key' : 'delta', sample.timestamp, sample.duration), { decoderConfig: { codec: 'vp8', codedWidth: W, codedHeight: H } });
  }
  flush() { /* nothing is held back */ }
  close() { /* nothing to free */ }
}
class Tone extends m.CustomAudioDecoder {
  static override supports(codec: m.AudioCodec) { return codec === 'aac'; }
  private at = 0;
  init() { /* nothing to set up */ }
  decode(packet: m.EncodedPacket) {
    const n = 1024, data = new Float32Array(n);
    for (let i = 0; i < n; i++) data[i] = 0.25 * Math.sin(2 * Math.PI * 440 * (this.at + i) / 22050);
    this.at += n;
    this.onSample(new m.AudioSample({ data, format: 'f32', numberOfChannels: 1, sampleRate: 22050, timestamp: packet.timestamp }));
  }
  flush() { /* every packet is answered at once */ }
  close() { /* nothing to free */ }
}

/** A browser with one video encoder (stood in for by VP8) and PCM sound; the file is named .mkv so results go into Matroska, which holds both. */
const CAPS: DeviceCaps = { webcodecs: true, video: ['vp8'], audio: ['pcm'] };
const clip = () => new Blob([CLIP_MP4() as BlobPart], { type: 'video/mp4' });
const job = (p: Plan): DeviceJob => { if (!p.ok) throw new Error(p.reason); return p.job; };
let probe: MediaProbe;
/** The start time of every video packet in a result, in the order written. */
async function written(blob: Blob): Promise<number[]> {
  const input = new m.Input({ source: new m.BlobSource(blob), formats: m.ALL_FORMATS });
  const out: number[] = [];
  for await (const p of new m.EncodedPacketSink((await input.getPrimaryVideoTrack())!).packets()) out.push(+p.timestamp.toFixed(3));
  input.dispose();
  return out;
}

beforeAll(async () => {
  m.registerDecoder(GreyFrames); m.registerEncoder(FourBytes); m.registerDecoder(Tone);
  probe = (await probeMedia(clip()))!;
  expect(probe.video).toMatchObject({ codec: 'avc', decodable: true }); expect(probe.audio).toMatchObject({ codec: 'aac', decodable: true });   // decodable now that the stand-ins are registered
});

describe('device engine with stand-in codecs', () => {
  it('re-encodes for a cut between keyframes, and the result starts and ends on the exact frames', async () => {
    calls.length = 0;
    const r = await runDeviceJob(clip(), job(planTrimJob({ start: 0.5, end: 2.3, mode: 'precise' }, 'clip.mkv', probe, CAPS)), probe, CAPS);
    expect(r.videoCopied).toBe(false); expect(r.trim).toMatchObject({ wholeGops: false, startsAt: 0.5, endsAt: 2.3 }); expect(r.notes[0]).toBe('Re-encoded so the cut lands on the exact frame.');
    expect(r.vcodec).toBe('vp8'); expect(r.audioEncoded).toBe(true); expect(r.acodec).toBe('pcm');
    const seen = frames();
    expect(seen).toHaveLength(18);                                                     // frames 5 to 22 of a 10 fps clip
    expect(seen[0].timestamp).toBeCloseTo(0, 6); expect(seen.at(-1)!.timestamp).toBeCloseTo(1.7, 6); expect(seen[0].key).toBe(true);
    const out = (await probeMedia(r.blob))!;
    expect(await written(r.blob)).toEqual(Array.from({ length: 18 }, (_, i) => +(i * 0.1).toFixed(3)));   // and that is what is in the file
    expect(out.container).toBe('mkv'); expect(out.video!.codec).toBe('vp8'); expect(out.audio!.codec).toMatch(/^pcm/);
    expect(out.duration).toBeGreaterThan(1.78); expect(out.duration).toBeLessThan(1.85);    // 1.8 s of picture; the sound is cut to the same length
  });
  it('still copies when the same cut falls on keyframes, even though an encoder is available', async () => {
    calls.length = 0;
    const r = await runDeviceJob(clip(), job(planTrimJob({ start: 1, end: 2, mode: 'precise' }, 'clip.mp4', probe, { ...CAPS, video: ['avc'] })), probe, { ...CAPS, video: ['avc'] });
    expect(r.videoCopied).toBe(true); expect(calls).toHaveLength(0);                   // the encoder was never asked for a frame
    expect((await probeMedia(r.blob))!.video!.codec).toBe('avc');
  });
  it('doubles the speed: half the length, the original frame rate, and sound that still ends with the picture', async () => {
    calls.length = 0;
    const plan = job(planSpeed({ speed: 2, keepAudio: true }, 'clip.mkv', probe, CAPS));
    const stages: string[] = [];
    const r = await runDeviceJob(clip(), plan, probe, CAPS, { onProgress: (s) => { if (!stages.includes(s.stage)) stages.push(s.stage); } });
    const seen = frames();
    expect(seen).toHaveLength(15);                                                     // every second frame of 30
    expect(seen[1].timestamp - seen[0].timestamp).toBeCloseTo(0.1, 6);                 // still 10 frames a second
    expect(seen.at(-1)!.timestamp + seen.at(-1)!.duration).toBeCloseTo(1.5, 6);
    const out = (await probeMedia(r.blob))!;
    // What was written, not only what the encoder was handed: fifteen packets a tenth of a second apart.
    expect(await written(r.blob)).toEqual(Array.from({ length: 15 }, (_, i) => +(i * 0.1).toFixed(3)));
    const input = new m.Input({ source: new m.BlobSource(r.blob), formats: m.ALL_FORMATS });
    expect(await (await input.getPrimaryAudioTrack())!.computeDuration()).toBeCloseTo(1.5, 2);
    expect(out.duration).toBeGreaterThan(1.49); expect(out.duration).toBeLessThan(1.52);
    expect(out.audio).toMatchObject({ sampleRate: 22050, channels: 1 }); expect(r.audioEncoded).toBe(true);
    expect(stages).toEqual(expect.arrayContaining(['Reading the sound', 'Changing the speed of the sound', 'Encoding on this device', 'Done']));
    expect(r.notes.join(' ')).toMatch(/WSOLA/);
  });
  it('halves the speed without sound: twice the length, every frame kept', async () => {
    calls.length = 0;
    const r = await runDeviceJob(clip(), job(planSpeed({ speed: 0.5, keepAudio: false }, 'clip.mkv', probe, CAPS)), probe, CAPS);
    const seen = frames();
    expect(await written(r.blob)).toEqual(Array.from({ length: 30 }, (_, i) => +(i * 0.2).toFixed(3)));
    expect(seen).toHaveLength(30); expect(seen[1].timestamp).toBeCloseTo(0.2, 6); expect(seen[0].duration).toBeCloseTo(0.2, 6);
    const out = (await probeMedia(r.blob))!;
    expect(out.audio).toBeNull(); expect(out.duration).toBeCloseTo(6, 1);
  });
  it('converts to another codec, re-encoding the picture and copying sound that already fits', async () => {
    calls.length = 0;
    const r = await runDeviceJob(clip(), job(planConvert({ format: 'mkv', codec: 'vp8', audio_codec: 'auto', audio_track: 'first', quality: 'medium', fps: 5 }, probe, CAPS)), probe, CAPS);
    expect(r.videoCopied).toBe(false); expect(r.audioEncoded).toBe(false);             // AAC fits in MKV, so it is copied
    const seen = frames();
    expect(seen).toHaveLength(15); expect(seen[1].timestamp).toBeCloseTo(0.2, 6);      // 5 frames a second for 3 seconds
    expect(await written(r.blob)).toEqual(Array.from({ length: 15 }, (_, i) => +(i * 0.2).toFixed(3)));
    expect((await probeMedia(r.blob))!).toMatchObject({ container: 'mkv', video: { codec: 'vp8' }, audio: { codec: 'aac' } });
  });
  it('compresses to a size target with the planned bitrate and reports through the same result', async () => {
    const plan = planCompress({ codec: 'vp8', crf: 23, audio_kbps: 0, target_mb: 0.5 }, probe, CAPS);
    expect(plan.targetBytes).toBe(524288);
    const j = job(plan);
    const r = await runDeviceJob(clip(), { ...j, container: 'mkv' }, probe, CAPS);
    expect(r.videoCopied).toBe(false); expect((await probeMedia(r.blob))!.audio).toBeNull();
  });
  it('cancels part-way through an encode', async () => {
    const ac = new AbortController();
    let ticks = 0;
    const run = runDeviceJob(clip(), job(planSpeed({ speed: 0.5, keepAudio: false }, 'clip.mkv', probe, CAPS)), probe, CAPS, { signal: ac.signal, onProgress: () => { if (++ticks === 3) ac.abort(); } });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });
});
