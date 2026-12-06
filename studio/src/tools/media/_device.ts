/**
 * The on-device media engine: reads, cuts, converts and tags media in the browser with mediabunny (MPL-2.0), which uses
 * the browser's WebCodecs encoders and decoders. Copying, remuxing, trimming on keyframes and tag editing need no codec
 * at all, so those also run where WebCodecs is missing (and under test). Planning lives in _engine.ts.
 */
import type * as MB from 'mediabunny';
import type { Pcm } from './_dsp';
import { audioFamily, deviceStatus, deviceVerdict, EXT_OF, MIME_OF, NO_CAPS, pickAudioCodec, planTrim, type ACodec, type AudioStep, type Container, type DeviceCaps, type DeviceJob, type MediaProbe, type TrimPlan, type VCodec, type VideoStep } from './_engine';
import { abortError, type JobStatus } from './_jobs';
import { offload } from './_offload';
import { drawCues, retime, toVtt, type Cue, type SubStyle } from './_subtitles';

const lib = () => import('mediabunny');
type Lib = typeof MB;

// ---------------------------------------------------------------- capabilities

let capsOnce: Promise<DeviceCaps> | null = null;
/** What this browser can encode, asked once. Never rejects: a browser without WebCodecs simply has no encoders. */
export function deviceCaps(): Promise<DeviceCaps> {
  capsOnce ??= (async () => {
    try {
      const m = await lib();
      const g = globalThis as { VideoEncoder?: unknown; AudioEncoder?: unknown };
      const webcodecs = typeof g.VideoEncoder === 'function' || typeof g.AudioEncoder === 'function';
      const video = webcodecs && typeof g.VideoEncoder === 'function' ? (await m.getEncodableVideoCodecs(['avc', 'hevc', 'vp9', 'av1', 'vp8'])) as VCodec[] : [];
      const audio = (await m.getEncodableAudioCodecs(['aac', 'opus', 'flac', 'mp3', 'vorbis'])) as ACodec[];
      return { webcodecs, video, audio: [...audio, 'pcm'] };
    } catch { return NO_CAPS; }
  })();
  return capsOnce;
}
/** Test hook: forget the cached answer. */
export const forgetDeviceCaps = () => { capsOnce = null; };

const FORMAT_NAME: [keyof Lib, string][] = [['MP4', 'mp4'], ['QTFF', 'mov'], ['WEBM', 'webm'], ['MATROSKA', 'mkv'], ['MP3', 'mp3'], ['WAVE', 'wav'], ['OGG', 'ogg'], ['FLAC', 'flac'], ['ADTS', 'adts'], ['MPEG_TS', 'ts']];

async function openInput(m: Lib, file: Blob): Promise<MB.Input> {
  return new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
}

/** Read what is in a file. Returns null when the container is one the device cannot read (AVI, FLV, WMV and the like). */
export async function probeMedia(file: Blob): Promise<MediaProbe | null> {
  const m = await lib();
  const input = await openInput(m, file);
  try {
    if (!(await input.canRead())) return null;
    const format = await input.getFormat();
    const container = FORMAT_NAME.find(([k]) => m[k] === format)?.[1] ?? 'unknown';
    const [v, a, videos, audios] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.getVideoTracks(), input.getAudioTracks()]);
    const duration = await input.computeDuration();
    let video: MediaProbe['video'] = null, audio: MediaProbe['audio'] = null;
    if (v) {
      let fps = 0;
      try { fps = (await v.computeFrameRateMetrics({ targetPacketCount: 120 })).bestGuessFrameRate; } catch { /* a single-frame track has no rate */ }
      video = { codec: await v.getCodec(), width: await v.getDisplayWidth(), height: await v.getDisplayHeight(), fps: isFinite(fps) ? fps : 0, rotation: await v.getRotation(), decodable: await v.canDecode().catch(() => false), bitrate: await v.getAverageBitrate().catch(() => null) };
    }
    if (a) audio = { codec: await a.getCodec(), sampleRate: await a.getSampleRate(), channels: await a.getNumberOfChannels(), decodable: await a.canDecode().catch(() => false), bitrate: await a.getAverageBitrate().catch(() => null) };
    return { container, size: file.size, duration, video, audio, audioTracks: audios.length, videoTracks: videos.length };
  } catch { return null; }
  finally { input.dispose(); }
}

/** The time of the last keyframe at or before each of `times` (null when there is none), read without decoding anything. */
export async function keyframesBefore(file: Blob, times: number[]): Promise<(number | null)[]> {
  const m = await lib();
  const input = await openInput(m, file);
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v) return times.map(() => null);
    const sink = new m.EncodedPacketSink(v);
    const out: (number | null)[] = [];
    for (const t of times) out.push((await sink.getKeyPacket(t, { metadataOnly: true }))?.timestamp ?? null);
    return out;
  } finally { input.dispose(); }
}

let drawOnce: boolean | null = null;
/** Whether frames can be drawn on here (needed to burn subtitles in): an OffscreenCanvas, or a page canvas with a 2D context. */
export function canDrawOnFrames(): boolean {
  if (drawOnce === null) {
    try { drawOnce = typeof OffscreenCanvas !== 'undefined' || (typeof document !== 'undefined' && !!document.createElement('canvas').getContext?.('2d')); }
    catch { drawOnce = false; }
  }
  return drawOnce;
}

// ---------------------------------------------------------------- running a job

export interface DeviceRun { signal?: AbortSignal; onProgress?: (s: JobStatus) => void; stage?: string }
export interface DeviceExtras {
  /** Subtitles drawn onto every frame (re-encodes the video). Cue times are in the source's time. */
  burn?: { cues: Cue[]; style: SubStyle };
  /** Subtitles added as a track the viewer can switch on and off. */
  soft?: { cues: Cue[]; language?: string; name?: string };
  /** Replace the tags instead of keeping the source's. */
  tags?: MB.MetadataTags;
}
export interface DeviceResult { blob: Blob; container: Container; ext: string; trim?: TrimPlan; /** Whether the video packets were copied rather than re-encoded; null when there is no video. */ videoCopied: boolean | null; /** Whether the sound was re-encoded; null when the result has none. */ audioEncoded: boolean | null; vcodec: VCodec | null; acodec: ACodec | null; notes: string[] }

const status = (o: Partial<JobStatus>): JobStatus => ({ id: 'device', op: 'device', state: 'running', percent: null, eta: null, speed: null, stage: '', elapsed: 0, error: '', filename: null, media_type: null, size: null, extra: {}, ...o });

async function outputFormat(m: Lib, container: Container): Promise<MB.OutputFormat> {
  switch (container) {
    case 'mp4': case 'm4a': return new m.Mp4OutputFormat({ fastStart: 'in-memory' });
    case 'mov': return new m.MovOutputFormat({ fastStart: 'in-memory' });
    case 'mkv': return new m.MkvOutputFormat();
    case 'webm': return new m.WebMOutputFormat();
    case 'ogg': return new m.OggOutputFormat();
    case 'flac': return new m.FlacOutputFormat();
    case 'wav': return new m.WavOutputFormat();
    case 'mp3': return new m.Mp3OutputFormat();
    case 'adts': return new m.AdtsOutputFormat();
  }
}
const mbAudioCodec = (c: ACodec | undefined, depth?: 16 | 24 | 32): MB.AudioCodec | undefined => (c === 'pcm' ? (depth === 32 ? 'pcm-f32' : depth === 24 ? 'pcm-s24' : 'pcm-s16') : c);

const REASON: Record<string, string> = {
  undecodable_source_codec: 'this device cannot decode it',
  no_encodable_target_codec: 'this device has no encoder for the format asked for',
  cannot_copy: 'it cannot be copied without re-encoding',
  unknown_source_codec: 'its codec is not recognised',
  max_track_count_of_type_reached: 'the output format has no room for it',
  max_track_count_reached: 'the output format has no room for it',
};

function quality(m: Lib, s: { quantizer?: number; bitrate?: number }): MB.Quality | undefined {
  if (s.quantizer !== undefined) return new m.Quality({ quantizer: s.quantizer, ...(s.bitrate ? { bitrate: s.bitrate } : {}) });
  if (s.bitrate) return new m.Quality({ bitrate: s.bitrate, bitrateMode: 'variable' });
  return undefined;
}

/**
 * Decode one audio track to samples in memory, keeping exactly the stretch from `start` to `end` (seconds). Decoders
 * hand out whole packets, including the encoder's run-in before zero, so each one is cut to the range by its timestamp.
 * Used where the sound has to be processed as a whole (time-stretch).
 */
async function decodeTrack(m: Lib, track: MB.InputAudioTrack, start: number, end: number): Promise<Pcm> {
  const sink = new m.AudioSampleSink(track);
  const parts: Float32Array[][] = [];
  let rate = 0, count = 0, total = 0;
  for await (const s of sink.samples(start, end)) {
    rate ||= s.sampleRate; count ||= s.numberOfChannels;
    const from = Math.max(0, Math.round((start - s.timestamp) * s.sampleRate)), to = Math.min(s.numberOfFrames, Math.round((end - s.timestamp) * s.sampleRate));
    if (to > from) {
      const chunk: Float32Array[] = [];
      for (let ch = 0; ch < count; ch++) { const a = new Float32Array(to - from); s.copyTo(a, { planeIndex: ch, format: 'f32-planar', frameOffset: from, frameCount: to - from }); chunk.push(a); }
      parts.push(chunk); total += to - from;
    }
    s.close();
  }
  const channels = Array.from({ length: count }, () => new Float32Array(total));
  let at = 0;
  for (const chunk of parts) { chunk.forEach((a, ch) => channels[ch].set(a, at)); at += chunk[0].length; }
  return { sampleRate: rate || 48000, channels };
}

/** Feed samples to an encoder track a second at a time, so memory stays flat and cancel is prompt. */
async function feedPcm(m: Lib, source: MB.AudioSampleSource, pcm: Pcm, signal?: AbortSignal, tick?: (fraction: number) => void): Promise<void> {
  const n = pcm.channels[0]?.length ?? 0, step = Math.max(1024, Math.round(pcm.sampleRate)), count = pcm.channels.length;
  for (let at = 0; at < n; at += step) {
    if (signal?.aborted) throw abortError();
    const len = Math.min(step, n - at), data = new Float32Array(len * count);
    for (let ch = 0; ch < count; ch++) data.set(pcm.channels[ch].subarray(at, at + len), ch * len);
    const sample = new m.AudioSample({ data, format: 'f32-planar', numberOfChannels: count, sampleRate: pcm.sampleRate, timestamp: at / pcm.sampleRate });
    await source.add(sample);
    sample.close();
    tick?.((at + len) / n);
  }
}

/** Sample rates each encoder takes; anything else is resampled to 48 kHz first. */
const RATES: Partial<Record<ACodec, number[]>> = { opus: [8000, 12000, 16000, 24000, 48000], aac: [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000] };
export const encoderRate = (codec: ACodec, rate: number) => (RATES[codec] && !RATES[codec]!.includes(rate) ? 48000 : rate);

/**
 * Carry out a planned job on this device. Throws an AbortError when cancelled, and a plain Error naming the track when
 * a track turns out not to be convertible after all.
 */
export async function runDeviceJob(file: Blob, job: DeviceJob, probe: MediaProbe, caps: DeviceCaps, run: DeviceRun = {}, extras: DeviceExtras = {}): Promise<DeviceResult> {
  if (!probe.video && job.video !== 'drop') throw new Error('This file has no video track.');
  if (run.signal?.aborted) throw abortError();
  const m = await lib();
  const input = await openInput(m, file);
  const began = Date.now();
  const report = (fraction: number | null, mediaSec: number, stage: string) => run.onProgress?.(status({ ...deviceStatus(fraction, (Date.now() - began) / 1000, mediaSec, stage), elapsed: (Date.now() - began) / 1000 }));
  try {
    const primaryVideo = await input.getPrimaryVideoTrack(), primaryAudio = await input.getPrimaryAudioTrack();
    const notes = [...job.notes];
    const v: VideoStep | null = job.video === 'drop' ? null : job.video;
    const a: AudioStep | null = job.audio === 'drop' || !probe.audio ? null : job.audio;
    const fps = probe.video?.fps || 30;

    // Trimming: find the keyframes around the cut and decide whether the video can be copied.
    // Copies may slide the whole timeline to start at zero; sound and picture always move together.
    let trimPlan: TrimPlan | undefined, copy: MB.ConversionCopyOptions = { shiftTolerance: Infinity }, forceVideo = !!v?.force;
    let trimStart = job.trim?.start ?? 0;
    if (job.trim) {
      const end = job.trim.end ?? 0;
      if (v && primaryVideo) {
        const sink = new m.EncodedPacketSink(primaryVideo);
        const key = async (t: number) => (await sink.getKeyPacket(t, { metadataOnly: true }))?.timestamp ?? null;
        trimPlan = planTrim({ start: job.trim.start, end, duration: probe.duration, fps, mode: job.cut === 'keyframe' ? 'fast' : 'precise', keyBeforeStart: await key(job.trim.start), keyBeforeEnd: end > 0 ? await key(end) : null });
      }
      if (job.cut === 'keyframe') { copy = { ...copy, mode: 'forced', boundaryPolicy: 'expand' }; trimStart = trimPlan?.startsAt ?? trimStart; }
      else if (job.cut === 'exact' && trimPlan?.wholeGops && !forceVideo) {
        // The video is known to start on its keyframe. Copied sound has to begin a packet or two early (decoders need the run-up).
        // MP4 and MOV hide that lead-in with an edit list, so the cut stays exact; elsewhere the sound is re-encoded when this device can.
        const iso = job.container === 'mp4' || job.container === 'mov';
        const canRecodeSound = !!a && caps.webcodecs && !!probe.audio?.decodable && !!pickAudioCodec(a.codec, probe.audio, job.container, caps);
        if (iso || !a || !canRecodeSound) {
          copy = { ...copy, boundaryTolerance: 0.25 };
          if (!iso && a) notes.push('The sound was copied as well, so it begins up to a tenth of a second before the first picture. Sound and picture stay in sync.');
        } else copy = { boundaryTolerance: 0.5 / fps, shiftTolerance: 0 };
      }
      else { copy = { ...copy, boundaryTolerance: 0 }; if (v && job.cut === 'exact') forceVideo = true; }
    }
    const verdict = deviceVerdict(job, probe, caps, trimPlan ? trimPlan.wholeGops : undefined);
    if (!verdict.ok) throw new Error(verdict.reason);

    // The sound is handled outside the conversion when it must be processed as a whole.
    const stretch = a?.speed && a.speed !== 1 ? a.speed : 0;
    const composable = !!extras.soft || !!stretch;
    const offset = trimStart;
    let canvas: OffscreenCanvas | HTMLCanvasElement | null = null, ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null;
    const speed = v?.speed && v.speed !== 1 ? v.speed : 0;
    const burn = extras.burn;
    // When speeding up, only one frame is kept per frame slot of the result, so the frame rate does not multiply.
    // (The conversion's own frame-rate option cannot be used for this: it snaps output times to its grid, before the speed-up.)
    const slotRate = speed > 1 && v?.speedFps ? v.speedFps : 0;
    let lastSlot = -1;
    const process = v && (speed || burn) ? (sample: MB.VideoSample) => {
      const at = sample.timestamp, len = sample.duration;
      let slotLength = 0;
      if (slotRate) {
        const slot = Math.floor(at / speed * slotRate + 1e-6);
        if (slot <= lastSlot) return null;
        lastSlot = slot; slotLength = 1 / slotRate;
      }
      let out: MB.VideoSample | OffscreenCanvas | HTMLCanvasElement = sample;
      if (burn) {
        const w = sample.displayWidth, h = sample.displayHeight;
        if (!canvas || canvas.width !== w || canvas.height !== h) {
          canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
          ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
        }
        if (!ctx) throw new Error('This browser cannot draw on video frames, so subtitles cannot be burned in here. Use the backend.');
        sample.draw(ctx, 0, 0, w, h);
        drawCues(ctx, burn.cues, at + offset + len / 2, w, h, burn.style);
        out = canvas;
      }
      if (speed) {
        const length = Math.max(len / speed, slotLength);
        if (out === sample) { sample.setTimestamp(at / speed); sample.setDuration(length); }
        else out = new m.VideoSample(out as OffscreenCanvas, { timestamp: at / speed, duration: length });
      }
      return out;
    } : undefined;

    // A codec is named only when the video will be encoded or the job asked for one; naming a different codec on an exact trim would stop a clean copy.
    const wantVideoCodec = forceVideo || process ? v?.codec ?? verdict.vcodec ?? undefined : job.cut === 'exact' ? undefined : v?.codec;
    const videoOptions = (track: MB.InputVideoTrack): MB.ConversionVideoOptions => {
      if (!v || track !== primaryVideo) return { discard: true };
      const mustEncode = forceVideo || !!process;
      const q = mustEncode || v.quantizer !== undefined || v.bitrate !== undefined ? quality(m, v) : undefined;
      return {
        ...(wantVideoCodec ? { codec: wantVideoCodec } : {}), ...(v.width ? { width: v.width } : {}), ...(v.height ? { height: v.height } : {}), ...(v.fit ? { fit: v.fit } : {}),
        ...(v.rotate ? { rotate: v.rotate } : {}), ...(v.flip ? { flip: true } : {}), ...(v.rotate || v.flip ? { allowTransformationMetadata: !!v.rotateByFlag } : {}),
        ...(v.crop ? { crop: v.crop } : {}), ...(v.frameRate ? { frameRate: v.frameRate } : {}),
        // An exact trim that turned out to fall on keyframes passes no quality, because asking for one would force a re-encode.
        ...(q && (mustEncode || !(job.cut === 'exact' && trimPlan?.wholeGops)) ? { quality: q } : {}),
        ...(v.hardware ? { hardwareAcceleration: v.hardware } : {}), ...(mustEncode ? { forceTranscode: true } : {}), ...(process ? { process } : {}), ...(v.keyFrameInterval ? { keyFrameInterval: v.keyFrameInterval } : {}),
      };
    };
    const targetAudioRate = a?.codec && probe.audio ? encoderRate(a.codec, a.sampleRate ?? probe.audio.sampleRate) : a?.sampleRate;
    const audioOptions = (track: MB.InputAudioTrack): MB.ConversionAudioOptions => {
      if (!a || stretch) return { discard: true };
      if (a.track === 'all' ? false : typeof a.track === 'number' ? track.number !== a.track : track !== primaryAudio) return { discard: true };
      const codec = mbAudioCodec(a.codec, a.bitDepth);
      return { ...(codec ? { codec } : {}), ...(a.bitrate && a.codec !== 'pcm' && a.codec !== 'flac' ? { quality: new m.Quality({ bitrate: a.bitrate }) } : {}), ...(a.channels ? { numberOfChannels: a.channels } : {}),
        ...(targetAudioRate && targetAudioRate !== probe.audio?.sampleRate ? { sampleRate: targetAudioRate } : {}), ...(a.codec === 'flac' && a.bitDepth === 16 ? { sampleFormat: 's16' as const } : {}), ...(a.force ? { forceTranscode: true } : {}) };
    };

    const output = new m.Output({ format: await outputFormat(m, job.container), target: new m.BufferTarget() });
    const tags: MB.ConversionOptions['tags'] = extras.tags ? () => extras.tags! : job.tags === 'strip' ? () => ({ creationTime: null }) : undefined;
    const conversion = await m.Conversion.init({ input, output, tracks: 'all', video: videoOptions, audio: audioOptions, ...(job.trim ? { trim: { start: trimStart, ...(job.trim.end ? { end: job.trim.end } : {}) } } : {}),
      copy, ...(tags ? { tags } : {}), showWarnings: false, ...(composable ? { composable: true } : {}) });

    // A track we meant to keep but mediabunny could not carry over is an error, not a silent loss.
    for (const d of conversion.discardedTracks) {
      if (d.reason === 'discarded_by_user') continue;
      const kind = d.track.isVideoTrack() ? 'video' : d.track.isAudioTrack() ? 'sound' : 'track';
      const wanted = (kind === 'video' && v && d.track === primaryVideo) || (kind === 'sound' && a && !stretch && (a.track === 'all' || d.track === primaryAudio || (typeof a.track === 'number' && d.track.number === a.track)));
      if (wanted) throw new Error(`The ${kind} in this file could not be processed on this device: ${REASON[d.reason] ?? d.reason}.`);
    }
    if (!composable && !conversion.isValid) throw new Error('This device could not build a valid file from these settings.');

    const stop = () => { void conversion.cancel().catch(() => { /* already finished */ }); };
    run.signal?.addEventListener('abort', stop, { once: true });
    const stage = run.stage ?? (verdict.encodesVideo || forceVideo ? 'Encoding on this device' : 'Copying on this device');
    conversion.onProgress = (p, t) => report(p, t, stage);
    report(0, 0, stage);
    try {
      if (!composable) await conversion.execute();
      else {
        // Other tracks are added beside the conversion's, so starting and finishing the file is done here.
        let softSource: MB.TextSubtitleSource | null = null, audioSource: MB.AudioSampleSource | null = null, stretched: Pcm | null = null;
        if (extras.soft) {
          if (!output.format.getSupportedSubtitleCodecs().includes('webvtt')) throw new Error(`${EXT_OF[job.container].toUpperCase()} files cannot carry a subtitle track on this device. Choose MP4, MKV or WebM, or use the backend.`);
          softSource = new m.TextSubtitleSource('webvtt');
          output.addSubtitleTrack(softSource, { languageCode: extras.soft.language || 'und', ...(extras.soft.name ? { name: extras.soft.name } : {}) });
        }
        if (stretch && a && primaryAudio) {
          report(null, 0, 'Reading the sound');
          const pcm = await decodeTrack(m, primaryAudio, offset, job.trim?.end ?? probe.duration);
          if (!pcm.channels.length || !pcm.channels[0].length) throw new Error('The sound in this part of the video could not be decoded on this device.');
          if (run.signal?.aborted) throw abortError();
          report(null, 0, 'Changing the speed of the sound');
          stretched = await offload('timeStretch', pcm, stretch);
          const codec = verdict.acodec ?? a.codec ?? 'aac';
          const rate = encoderRate(codec, stretched.sampleRate);
          audioSource = new m.AudioSampleSource({ codec: mbAudioCodec(codec)!, ...(codec === 'pcm' || codec === 'flac' ? {} : { quality: new m.Quality({ bitrate: a.bitrate ?? 160_000 }) }), ...(rate !== stretched.sampleRate ? { transform: { sampleRate: rate } } : {}) });
          output.addAudioTrack(audioSource);
        }
        const kept = extras.tags ?? (job.tags === 'strip' ? { creationTime: null } : await input.getMetadataTags().catch(() => ({})));
        output.setMetadataTags(kept);
        await output.start();
        const side: Promise<void>[] = [];
        if (softSource && extras.soft) {
          const cues = offset || job.trim?.end ? retime(extras.soft.cues.filter((c) => !job.trim?.end || c.start < job.trim.end), { offset: -offset }).cues : extras.soft.cues;
          const src = softSource;
          side.push((async () => { await src.add(toVtt(cues)); src.close(); })());
        }
        if (audioSource && stretched) { const src = audioSource, pcm = stretched; side.push((async () => { await feedPcm(m, src, pcm, run.signal); src.close(); })()); }
        await Promise.all([conversion.execute(), ...side]);
        await output.finalize();
      }
    } catch (e) {
      if (run.signal?.aborted || e instanceof m.ConversionCanceledError) { void output.cancel().catch(() => { /* nothing to release */ }); throw abortError(); }
      throw e;
    } finally { run.signal?.removeEventListener('abort', stop); }

    const buffer = output.target.buffer;
    if (!buffer || !buffer.byteLength) throw new Error('This device produced no output for these settings.');
    const blob = new Blob([buffer], { type: MIME_OF[job.container] });

    // Say truthfully whether the video was copied: a copied stream starts with the very same packet as the source.
    let videoCopied: boolean | null = null;
    if (v && primaryVideo) {
      if (forceVideo || process) videoCopied = false;
      else {
        try {
          const back = new m.Input({ source: new m.BufferSource(buffer), formats: m.ALL_FORMATS });
          try {
            const outTrack = await back.getPrimaryVideoTrack();
            const first = outTrack ? await new m.EncodedPacketSink(outTrack).getFirstPacket({ metadataOnly: true }) : null;
            const srcSink = new m.EncodedPacketSink(primaryVideo);
            const src = job.trim ? await srcSink.getKeyPacket(trimStart + 0.25 / fps, { metadataOnly: true }) ?? await srcSink.getFirstKeyPacket({ metadataOnly: true }) : await srcSink.getFirstPacket({ metadataOnly: true });
            videoCopied = !!first && !!src && first.byteLength === src.byteLength;
          } finally { back.dispose(); }
        } catch { videoCopied = null; }
      }
      if (trimPlan && job.cut === 'exact' && trimPlan.wholeGops && videoCopied === false) trimPlan = { ...trimPlan, wholeGops: false, note: 'Re-encoded so the cut lands on the exact frame.' };
    }
    if (trimPlan) notes.unshift(trimPlan.note);
    report(1, probe.duration, 'Done');
    return { blob, container: job.container, ext: EXT_OF[job.container], trim: trimPlan, videoCopied, audioEncoded: a ? verdict.encodesAudio || !!stretch : null, vcodec: videoCopied ? (probe.video?.codec as VCodec) ?? null : verdict.vcodec, acodec: verdict.acodec ?? audioFamily(probe.audio?.codec), notes };
  } finally { input.dispose(); }
}

// ---------------------------------------------------------------- encoding processed audio

export interface PcmTarget { container: 'm4a' | 'ogg' | 'flac' | 'wav'; codec: ACodec; /** Bits per second for AAC and Opus. */ bitrate?: number; bitDepth?: 16 | 24 | 32; tags?: MB.MetadataTags }

/** Whether this device can encode samples like these into the target. PCM always can. */
export async function canEncodePcm(target: PcmTarget, sampleRate: number, channels: number): Promise<boolean> {
  if (target.codec === 'pcm') return true;
  try {
    const m = await lib();
    return await m.canEncodeAudio(mbAudioCodec(target.codec)!, { numberOfChannels: channels, sampleRate: encoderRate(target.codec, sampleRate), ...(target.bitrate ? { quality: new m.Quality({ bitrate: target.bitrate }) } : {}) });
  } catch { return false; }
}

/** Encode samples to AAC (M4A), Opus (Ogg), FLAC or WAV on this device. */
export async function encodePcm(pcm: Pcm, target: PcmTarget, run: DeviceRun = {}): Promise<Blob> {
  if (!pcm.channels.length || !pcm.channels[0].length) throw new Error('There is no audio to save.');
  const m = await lib();
  const output = new m.Output({ format: await outputFormat(m, target.container), target: new m.BufferTarget() });
  const rate = encoderRate(target.codec, pcm.sampleRate);
  const lossy = target.codec !== 'pcm' && target.codec !== 'flac';
  const source = new m.AudioSampleSource({ codec: mbAudioCodec(target.codec, target.bitDepth)!, ...(lossy ? { quality: new m.Quality({ bitrate: target.bitrate ?? 160_000 }) } : {}),
    ...(rate !== pcm.sampleRate || (target.codec === 'flac' && target.bitDepth === 16) ? { transform: { ...(rate !== pcm.sampleRate ? { sampleRate: rate } : {}), ...(target.codec === 'flac' && target.bitDepth === 16 ? { sampleFormat: 's16' as const } : {}) } } : {}) });
  output.addAudioTrack(source);
  if (target.tags) output.setMetadataTags(target.tags);
  const began = Date.now(), total = pcm.channels[0].length / pcm.sampleRate;
  try {
    await output.start();
    await feedPcm(m, source, pcm, run.signal, (f) => run.onProgress?.(status({ ...deviceStatus(f, (Date.now() - began) / 1000, f * total, run.stage ?? 'Encoding on this device') })));
    source.close();
    await output.finalize();
  } catch (e) { void output.cancel().catch(() => { /* nothing to release */ }); throw e; }
  const buffer = output.target.buffer;
  if (!buffer?.byteLength) throw new Error('The encoder produced no output.');
  return new Blob([buffer], { type: MIME_OF[target.container] });
}

// ---------------------------------------------------------------- tags

/** The containers whose tags the device can rewrite, by copying the audio untouched into a new file. */
export const TAG_CONTAINER: Record<string, Container | undefined> = { mp3: 'mp3', mp4: 'm4a', mov: 'm4a', flac: 'flac', ogg: 'ogg' };

export interface TagRead { container: string; tags: MB.MetadataTags; duration: number; codec: string | null; hasVideo: boolean }
export async function readTags(file: Blob): Promise<TagRead | null> {
  const m = await lib();
  const input = await openInput(m, file);
  try {
    if (!(await input.canRead())) return null;
    const format = await input.getFormat();
    const container = FORMAT_NAME.find(([k]) => m[k] === format)?.[1] ?? 'unknown';
    const a = await input.getPrimaryAudioTrack();
    return { container, tags: await input.getMetadataTags(), duration: await input.computeDuration(), codec: a ? await a.getCodec() : null, hasVideo: !!(await input.getPrimaryVideoTrack()) };
  } catch { return null; }
  finally { input.dispose(); }
}

/** Write a file with new tags. The audio (and any video) is copied packet for packet, so nothing is re-encoded. */
export async function writeTags(file: Blob, tags: MB.MetadataTags, signal?: AbortSignal): Promise<Blob> {
  const m = await lib();
  const input = await openInput(m, file);
  try {
    if (!(await input.canRead())) throw new Error('This device cannot read this kind of file.');
    const format = await input.getFormat();
    const name = FORMAT_NAME.find(([k]) => m[k] === format)?.[1] ?? '';
    const hasVideo = !!(await input.getPrimaryVideoTrack());
    const container: Container | undefined = hasVideo && (name === 'mp4' || name === 'mov') ? (name as Container) : TAG_CONTAINER[name];
    if (!container) throw new Error(`Tags in ${name ? name.toUpperCase() : 'this kind of'} files cannot be written on this device.`);
    const output = new m.Output({ format: await outputFormat(m, container), target: new m.BufferTarget() });
    // MP3 and FLAC have no timestamps of their own, so the copy must be allowed to settle at zero.
    const conversion = await m.Conversion.init({ input, output, copy: { mode: 'forced', shiftTolerance: Infinity }, tags: () => tags, showWarnings: false });
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.reason !== 'discarded_by_user' && (d.track.isAudioTrack() || d.track.isVideoTrack()))) throw new Error('The audio in this file cannot be copied into a new file on this device.');
    const stop = () => { void conversion.cancel().catch(() => { /* finished */ }); };
    signal?.addEventListener('abort', stop, { once: true });
    try { await conversion.execute(); }
    catch (e) { if (signal?.aborted || e instanceof m.ConversionCanceledError) throw abortError(); throw e; }
    finally { signal?.removeEventListener('abort', stop); }
    return new Blob([output.target.buffer!], { type: file.type || MIME_OF[container] });
  } finally { input.dispose(); }
}

// ---------------------------------------------------------------- pictures from a video (browser only)

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
const canvasBlob = (c: AnyCanvas, type: string, q?: number): Promise<Blob> =>
  'convertToBlob' in c ? c.convertToBlob({ type, quality: q }) : new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), type, q));

/** A strip of evenly spaced thumbnails for a timeline, as one JPEG. Needs WebCodecs to decode the frames. */
export async function deviceStrip(file: Blob, o: { count: number; height: number; start: number; end: number; signal?: AbortSignal }): Promise<Blob> {
  const m = await lib();
  const input = await openInput(m, file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('This device cannot decode the video.');
    const w = Math.max(2, Math.round(o.height * (await track.getDisplayWidth()) / (await track.getDisplayHeight())));
    const sink = new m.CanvasSink(track, { width: w, height: o.height, fit: 'cover', poolSize: 2 });
    const strip = Object.assign(document.createElement('canvas'), { width: w * o.count, height: o.height });
    const ctx = strip.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw the thumbnails.');
    const span = Math.max(0.001, o.end - o.start);
    const times = Array.from({ length: o.count }, (_, i) => o.start + span * (i + 0.5) / o.count);
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (o.signal?.aborted) throw abortError();
      if (frame) ctx.drawImage(frame.canvas, i * w, 0, w, o.height);
      i++;
    }
    return await canvasBlob(strip, 'image/jpeg', 0.7);
  } finally { input.dispose(); }
}

export interface AnimFrame { rgba: Uint8ClampedArray; width: number; height: number; /** Seconds this frame stays on screen. */ delay: number; canvas: AnyCanvas }
/** Decode evenly spaced frames of a clip at a given width and rate, handing each to `each`. Needs WebCodecs. */
export async function sampleFrames(file: Blob, o: { start: number; end: number; fps: number; width: number; speed?: number; /** Give every frame its own canvas, for callers that keep using it after an await. */ fresh?: boolean; signal?: AbortSignal; onProgress?: (fraction: number) => void },
  each: (f: AnimFrame, index: number, total: number) => void | Promise<void>): Promise<{ frames: number; width: number; height: number; length: number }> {
  const m = await lib();
  const input = await openInput(m, file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('This file has no video track.');
    if (!(await track.canDecode())) throw new Error('This device cannot decode the video.');
    const sw = await track.getDisplayWidth(), sh = await track.getDisplayHeight();
    const width = o.width > 0 ? Math.min(o.width, sw) : sw, height = Math.max(1, Math.round(sh * width / sw));
    const speed = o.speed && o.speed > 0 ? o.speed : 1;
    const end = o.end > o.start ? o.end : await input.computeDuration();
    const total = Math.max(1, Math.round((end - o.start) / speed * o.fps));
    const times = Array.from({ length: total }, (_, i) => o.start + i * speed / o.fps);
    const sink = new m.CanvasSink(track, { width, height, fit: 'fill', ...(o.fresh ? {} : { poolSize: 1 }) });
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (o.signal?.aborted) throw abortError();
      if (frame) {
        const ctx = (frame.canvas as HTMLCanvasElement).getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
        if (!ctx) throw new Error('This browser cannot read video frames.');
        await each({ rgba: ctx.getImageData(0, 0, width, height).data, width, height, delay: 1 / o.fps, canvas: frame.canvas }, i, total);
      }
      o.onProgress?.(++i / total);
    }
    return { frames: i, width, height, length: total / o.fps };
  } finally { input.dispose(); }
}
