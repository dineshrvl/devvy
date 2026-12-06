/**
 * Choosing where a media job runs ("This device" through WebCodecs, or the backend's ffmpeg) and planning the device
 * version of each job. Everything here is plain data in, plain data out, so it is unit-tested; the code that touches
 * WebCodecs lives in _device.ts.
 */

export type Engine = 'device' | 'backend';
export type EnginePref = 'auto' | Engine;
/** Codec names as the device engine (mediabunny) spells them. */
export type VCodec = 'avc' | 'hevc' | 'vp9' | 'av1' | 'vp8';
export type ACodec = 'aac' | 'opus' | 'flac' | 'mp3' | 'vorbis' | 'pcm';
export type VideoContainer = 'mp4' | 'mov' | 'mkv' | 'webm';
export type AudioContainer = 'm4a' | 'ogg' | 'flac' | 'wav' | 'mp3' | 'adts';
export type Container = VideoContainer | AudioContainer;

/** What this device can encode, found at run time. Reading, copying and remuxing need none of it. */
export interface DeviceCaps { webcodecs: boolean; video: VCodec[]; audio: ACodec[] }
export const NO_CAPS: DeviceCaps = { webcodecs: false, video: [], audio: ['pcm'] };

export interface ProbeVideo { codec: string | null; width: number; height: number; fps: number; rotation: number; decodable: boolean; bitrate?: number | null }
export interface ProbeAudio { codec: string | null; sampleRate: number; channels: number; decodable: boolean; bitrate?: number | null }
/** What the device engine read from a file. `null` in place of a probe means the container itself could not be read. */
export interface MediaProbe { container: string; size: number; duration: number; video: ProbeVideo | null; audio: ProbeAudio | null; audioTracks: number; videoTracks: number }

export const UI_TO_VCODEC: Record<string, VCodec> = { h264: 'avc', h265: 'hevc', vp9: 'vp9', av1: 'av1', vp8: 'vp8' };
export const VCODEC_NAME: Record<string, string> = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1', vp8: 'VP8', prores: 'ProRes' };
export const ACODEC_NAME: Record<string, string> = { aac: 'AAC', opus: 'Opus', flac: 'FLAC', mp3: 'MP3', vorbis: 'Vorbis', pcm: 'uncompressed PCM' };
const pcmLike = (c: string | null | undefined) => !!c && (c.startsWith('pcm') || c === 'ulaw' || c === 'alaw');
export const audioFamily = (c: string | null | undefined): ACodec | null => (pcmLike(c) ? 'pcm' : (['aac', 'opus', 'flac', 'mp3', 'vorbis'] as const).find((x) => x === c) ?? null);

/** What each container the device can write is able to hold. */
export const HOLDS: Record<Container, { video: string[]; audio: ACodec[] }> = {
  mp4: { video: ['avc', 'hevc', 'vp9', 'av1', 'vp8'], audio: ['aac', 'opus', 'mp3', 'vorbis', 'flac', 'pcm'] },
  mov: { video: ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'], audio: ['aac', 'opus', 'mp3', 'vorbis', 'flac', 'pcm'] },
  mkv: { video: ['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores'], audio: ['aac', 'opus', 'mp3', 'vorbis', 'flac', 'pcm'] },
  webm: { video: ['vp9', 'av1', 'vp8'], audio: ['opus', 'vorbis'] },
  m4a: { video: [], audio: ['aac'] }, ogg: { video: [], audio: ['opus', 'vorbis'] }, flac: { video: [], audio: ['flac'] },
  wav: { video: [], audio: ['pcm'] }, mp3: { video: [], audio: ['mp3'] }, adts: { video: [], audio: ['aac'] },
};
export const EXT_OF: Record<Container, string> = { mp4: 'mp4', mov: 'mov', mkv: 'mkv', webm: 'webm', m4a: 'm4a', ogg: 'ogg', flac: 'flac', wav: 'wav', mp3: 'mp3', adts: 'aac' };
export const MIME_OF: Record<Container, string> = { mp4: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav', mp3: 'audio/mpeg', adts: 'audio/aac' };

/** Files up to this size use the device automatically. The result is built in memory, so very large files go to the backend unless the user insists. */
export const AUTO_DEVICE_MAX_BYTES = 1024 * 1024 * 1024;
/** Browsers cannot hold a single buffer larger than about this. */
export const DEVICE_HARD_MAX_BYTES = 2 * 1024 * 1024 * 1024 - 1;

export const ENGINE_CHOICES = [{ value: 'auto', label: 'Automatic (this device when it can)' }, { value: 'device', label: 'This device' }, { value: 'backend', label: 'Backend (ffmpeg)' }];
export const ENGINE_HELP = 'Where the work is done. "This device" uses the browser\'s own video and audio encoders (WebCodecs): nothing is uploaded and it works offline. "Backend (ffmpeg)" uploads the file to the Devvy backend on this machine, which has more codecs and finer control. Automatic picks this device when it can do the job and the file is under 1 GB, and says why when it uses the backend instead.';

// ---------------------------------------------------------------- the job a device run carries out

export interface VideoStep {
  /** Target codec. Left out, the source codec is kept when the container can hold it. */
  codec?: VCodec;
  /** Re-encode even if the packets could be copied. */
  force?: boolean;
  width?: number; height?: number; fit?: 'fill' | 'contain' | 'cover';
  rotate?: 0 | 90 | 180 | 270; flip?: boolean;
  /** Write rotation as a flag in the file instead of turning the pixels (MP4 and MOV). */
  rotateByFlag?: boolean;
  crop?: { left: number; top: number; width: number; height: number };
  frameRate?: number;
  /** Constant quantiser (the device's version of CRF), with `bitrate` as the fallback for encoders without one. */
  quantizer?: number;
  /** Bits per second. */
  bitrate?: number;
  hardware?: 'no-preference' | 'prefer-hardware' | 'prefer-software';
  /** Playback speed: 2 halves the length. */
  speed?: number;
  /** When speeding up, frames are dropped so the result has at most this many per second (the source's own rate). */
  speedFps?: number;
  keyFrameInterval?: number;
}
export interface AudioStep {
  codec?: ACodec; force?: boolean;
  /** Bits per second. */
  bitrate?: number;
  channels?: number; sampleRate?: number;
  /** 1-based audio track to keep; left out keeps the main one. 'all' keeps every track. */
  track?: number | 'all';
  /** Time-stretch the sound by this factor without changing its pitch. */
  speed?: number;
  /** 32 means 32-bit float, for WAV only. */
  bitDepth?: 16 | 24 | 32;
}
export interface DeviceJob {
  container: Container;
  trim?: { start: number; end?: number };
  /** 'exact' copies packets only where the cut falls on a keyframe and re-encodes otherwise; 'keyframe' always copies and lets the start move back to a keyframe. */
  cut?: 'exact' | 'keyframe';
  video: 'drop' | VideoStep;
  audio: 'drop' | AudioStep;
  tags?: 'keep' | 'strip';
  notes: string[];
}
export type Plan = { ok: true; job: DeviceJob } | { ok: false; reason: string };
const no = (reason: string): Plan => ({ ok: false, reason });

const READABLE = 'MP4, MOV, MKV, WebM, MP3, WAV, Ogg, FLAC, AAC and MPEG-TS';
export const UNREADABLE = `This device cannot read this kind of file (it reads ${READABLE}).`;

/** Whether a step changes the picture, so the video must be decoded and encoded again. */
export function videoNeedsEncode(v: VideoStep, src: ProbeVideo, container: Container): boolean {
  if (v.force || v.width || v.height || v.crop || v.frameRate || v.flip || (v.speed && v.speed !== 1) || v.quantizer !== undefined || v.bitrate !== undefined) return true;
  if (v.rotate && !(v.rotateByFlag && (container === 'mp4' || container === 'mov'))) return true;
  if (v.codec && v.codec !== src.codec) return true;
  return !src.codec || !HOLDS[container].video.includes(src.codec);
}
export function audioNeedsEncode(a: AudioStep, src: ProbeAudio, container: Container): boolean {
  const have = audioFamily(src.codec);
  if (a.force || a.channels || a.sampleRate || (a.speed && a.speed !== 1)) return true;
  if (a.codec && a.codec !== have) return true;
  return !have || !HOLDS[container].audio.includes(have);
}

/** The codec a re-encode will use: the one asked for, else the source codec if this device can encode it and the container holds it, else the first that fits. */
export function pickVideoCodec(want: VCodec | undefined, src: ProbeVideo, container: Container, caps: DeviceCaps): VCodec | null {
  const fits = (c: string | null | undefined): c is VCodec => !!c && HOLDS[container].video.includes(c) && caps.video.includes(c as VCodec);
  if (want) return fits(want) ? want : null;
  if (fits(src.codec)) return src.codec;
  return (['avc', 'vp9', 'hevc', 'av1', 'vp8'] as VCodec[]).find(fits) ?? null;
}
export function pickAudioCodec(want: ACodec | undefined, src: ProbeAudio | null, container: Container, caps: DeviceCaps): ACodec | null {
  const fits = (c: ACodec | null | undefined): c is ACodec => !!c && HOLDS[container].audio.includes(c) && caps.audio.includes(c);
  if (want) return fits(want) ? want : null;
  const have = audioFamily(src?.codec);
  if (fits(have)) return have;
  return (['aac', 'opus', 'flac', 'pcm'] as ACodec[]).find(fits) ?? null;
}

/**
 * Can this device run the job on this file? Checks the things that differ between machines: whether WebCodecs exists,
 * whether the source can be decoded, and whether an encoder for the target exists. Returns the reason when it cannot.
 * For an exact trim, pass `wholeGops` once the keyframes around the cut are known: a cut that falls on keyframes copies
 * the packets and needs no encoder at all.
 */
export function deviceVerdict(job: DeviceJob, probe: MediaProbe | null, caps: DeviceCaps, wholeGops?: boolean): { ok: true; encodesVideo: boolean; encodesAudio: boolean; vcodec: VCodec | null; acodec: ACodec | null } | { ok: false; reason: string } {
  if (!probe) return { ok: false, reason: UNREADABLE };
  const fail = (reason: string) => ({ ok: false as const, reason });
  const exactTrim = job.cut === 'exact' && !!job.trim;
  let encodesVideo = false, encodesAudio = false, vcodec: VCodec | null = null, acodec: ACodec | null = null;
  if (job.video !== 'drop') {
    if (!probe.video) return fail('This file has no video track.');
    if (!HOLDS[job.container].video.length) return fail(`A ${EXT_OF[job.container].toUpperCase()} file cannot hold video.`);
    // On an exact trim the codec and quality are only what to use if it has to re-encode, so they do not count as a change.
    const step: VideoStep = exactTrim ? { ...job.video, codec: undefined, quantizer: undefined, bitrate: undefined } : job.video;
    const changes = videoNeedsEncode(step, probe.video, job.container);
    if (job.cut === 'keyframe' && changes) return fail(probe.video.codec && HOLDS[job.container].video.includes(probe.video.codec) ? 'This edit changes the picture, so it cannot be done by copying.' : `${VCODEC_NAME[probe.video.codec ?? ''] ?? 'This video codec'} does not fit in ${EXT_OF[job.container].toUpperCase()}.`);
    encodesVideo = job.cut === 'keyframe' ? false : changes || (exactTrim && wholeGops !== true);
    if (encodesVideo) {
      if (!caps.webcodecs || !caps.video.length) return fail(exactTrim && !changes ? 'This cut does not fall on keyframes, so the video has to be re-encoded, and this browser has no WebCodecs video encoder.' : 'This browser has no WebCodecs video encoder (it needs a current Chrome, Edge, Safari or Firefox).');
      if (!probe.video.decodable) return fail(`This device cannot decode the video in this file (${VCODEC_NAME[probe.video.codec ?? ''] ?? probe.video.codec ?? 'unknown codec'}).`);
      vcodec = pickVideoCodec(job.video.codec, probe.video, job.container, caps);
      if (!vcodec) return fail(job.video.codec ? `This device has no ${VCODEC_NAME[job.video.codec]} encoder${HOLDS[job.container].video.includes(job.video.codec) ? '' : ` that fits in ${EXT_OF[job.container].toUpperCase()}`}.` : `This device has no video encoder that fits in ${EXT_OF[job.container].toUpperCase()}.`);
    }
  }
  if (job.audio !== 'drop' && probe.audio) {
    encodesAudio = job.cut === 'keyframe' ? false : audioNeedsEncode(job.audio, probe.audio, job.container) || (exactTrim && wholeGops !== true);
    if (job.cut === 'keyframe' && audioNeedsEncode(job.audio, probe.audio, job.container)) return fail(`${ACODEC_NAME[audioFamily(probe.audio.codec) ?? ''] ?? 'The sound in this file'} does not fit in ${EXT_OF[job.container].toUpperCase()}, so it cannot be copied.`);
    if (encodesAudio) {
      if (job.audio.codec === 'mp3' || job.audio.codec === 'vorbis') return fail(`${ACODEC_NAME[job.audio.codec]} cannot be encoded on this device: there is no freely licensed browser encoder for it.`);
      if (!probe.audio.decodable) return fail(`This device cannot decode the sound in this file (${probe.audio.codec ?? 'unknown codec'}).`);
      acodec = pickAudioCodec(job.audio.codec, probe.audio, job.container, caps);
      if (!acodec) return fail(job.audio.codec ? `This device has no ${ACODEC_NAME[job.audio.codec]} encoder.` : `This device has no audio encoder that fits in ${EXT_OF[job.container].toUpperCase()}.`);
    }
  } else if (job.audio !== 'drop' && job.video === 'drop') return fail('This file has no audio track.');
  return { ok: true, encodesVideo, encodesAudio, vcodec, acodec };
}

export interface Choice { engine: Engine; /** One sentence saying why this engine is used. */ reason: string; /** True when Automatic wanted the device but had to use the backend. */ fellBack: boolean }

/**
 * Pick the engine. Automatic uses the device when it can run the job and the file is of reasonable size. An explicit
 * "This device" is never silently turned into an upload: when the device cannot do it, that is an error.
 */
export function chooseEngine(pref: EnginePref, verdict: { ok: true } | { ok: false; reason: string }, size: number): Choice {
  if (pref === 'backend') return { engine: 'backend', reason: 'You chose the backend (ffmpeg).', fellBack: false };
  const tooBig = size > DEVICE_HARD_MAX_BYTES;
  if (pref === 'device') {
    if (!verdict.ok) throw new Error(`This job cannot run on this device. ${verdict.reason} Set Engine to Automatic or Backend (ffmpeg).`);
    if (tooBig) throw new Error('This file is larger than 2 GB, which is more than a browser can hold in memory. Set Engine to Backend (ffmpeg).');
    return { engine: 'device', reason: 'You chose this device.', fellBack: false };
  }
  if (!verdict.ok) return { engine: 'backend', reason: verdict.reason, fellBack: true };
  if (size > AUTO_DEVICE_MAX_BYTES) return { engine: 'backend', reason: 'The file is larger than 1 GB. The device engine builds the result in memory, so large files are sent to the backend.', fellBack: true };
  return { engine: 'device', reason: 'This device can do this job, so nothing is uploaded.', fellBack: false };
}

/** The message shown when Automatic fell back to the backend and the backend is not running. */
export const offlineAfterFallback = (c: Choice) => `This job needs the Devvy backend, which is not running. ${c.reason}`;

// ---------------------------------------------------------------- quality and size

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** A constant-quantiser value for a codec from a CRF on the H.264 scale (0 to 51). VP9 and AV1 count to 63. */
export function quantizerFor(codec: VCodec, crf: number): number {
  if (codec === 'avc') return clamp(Math.round(crf), 0, 51);
  if (codec === 'hevc') return clamp(Math.round(crf + 2), 0, 51);
  return clamp(Math.round(crf * 63 / 51), 0, 63);
}
/** A bitrate giving roughly CRF-like quality, for encoders that only take a bitrate. Bits per second. */
export function bitrateForCrf(width: number, height: number, fps: number, crf: number, codec: VCodec = 'avc'): number {
  const bpp = 0.1 * Math.pow(2, (23 - crf) / 6) * (codec === 'avc' || codec === 'vp8' ? 1 : codec === 'av1' ? 0.6 : 0.7);
  return Math.max(150_000, Math.round(width * height * (fps || 30) * bpp));
}
/** Video bits per second that land a file on a target size, leaving room for the sound and the container. */
export function videoBitrateForSize(targetBytes: number, duration: number, audioBitsPerSecond: number): number {
  if (!(duration > 0)) throw new Error('The length of this video could not be read, so a target size cannot be worked out.');
  return Math.floor(targetBytes * 8 / duration * 0.97 - audioBitsPerSecond);
}
export const MIN_VIDEO_BITRATE = 40_000;
/** How far a result is from the target size, as a signed fraction (0.08 = 8% over). */
export const sizeMiss = (finalBytes: number, targetBytes: number) => (targetBytes > 0 ? (finalBytes - targetBytes) / targetBytes : 0);
/** True when a size-targeted result is off by more than 5%: too large always counts; too small counts only when bits were left unused. */
export const missedTarget = (finalBytes: number, targetBytes: number) => Math.abs(sizeMiss(finalBytes, targetBytes)) > 0.05;
/** The bitrate for a second attempt after a miss: scaled by how far off the first was, aiming 2% under so it lands inside. */
export function correctedBitrate(firstBitrate: number, finalBytes: number, targetBytes: number, audioBytes: number): number {
  const video = Math.max(1, finalBytes - audioBytes), wanted = Math.max(1, targetBytes * 0.98 - audioBytes);
  return Math.max(MIN_VIDEO_BITRATE, Math.floor(firstBitrate * wanted / video));
}

/** Output size for "limit the height" and explicit sizes: keeps the shape, never enlarges unless asked, even numbers only. */
export function scaledSize(srcW: number, srcH: number, o: { width?: number; height?: number; maxHeight?: number }): { width: number; height: number; changed: boolean } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  let w = srcW, h = srcH;
  if (o.maxHeight && srcH > o.maxHeight) { h = o.maxHeight; w = srcW * h / srcH; }
  else if (o.width && o.height) { w = o.width; h = o.height; }
  else if (o.width) { w = o.width; h = srcH * w / srcW; }
  else if (o.height) { h = o.height; w = srcW * h / srcH; }
  const out = { width: even(w), height: even(h) };
  return { ...out, changed: out.width !== even(srcW) || out.height !== even(srcH) };
}

// ---------------------------------------------------------------- trimming

export interface TrimPlan {
  /** True when the kept range is made of whole groups of pictures, so the video can be copied with no re-encoding. */
  wholeGops: boolean;
  /** Where the result really starts, in source seconds. Earlier than `start` only for a keyframe cut. */
  startsAt: number;
  endsAt: number;
  note: string;
}
/**
 * Decide how a trim is carried out. `keyBefore` is the time of the last keyframe at or before each cut point (as read
 * from the file); `keyAtEnd` is null when the end is the end of the file.
 */
export function planTrim(o: { start: number; end: number; duration: number; fps: number; mode: 'precise' | 'fast'; keyBeforeStart: number | null; keyBeforeEnd: number | null }): TrimPlan {
  const tol = 0.5 / (o.fps > 0 ? o.fps : 30);
  const toEnd = o.end <= 0 || o.end >= o.duration - tol;
  const end = toEnd ? o.duration : o.end;
  if (!(end > o.start)) throw new Error('The Out point must be after the In point.');
  const startOnKey = o.keyBeforeStart != null && Math.abs(o.keyBeforeStart - o.start) <= tol;
  const endOnKey = toEnd || (o.keyBeforeEnd != null && Math.abs(o.keyBeforeEnd - end) <= tol);
  if (o.mode === 'fast') {
    const startsAt = o.keyBeforeStart ?? 0;
    const early = o.start - startsAt;
    return { wholeGops: true, startsAt, endsAt: end, note: early > tol ? `Copied without re-encoding. The result starts ${early.toFixed(2)} s early, at the keyframe before the In point.` : 'Copied without re-encoding; the In point is on a keyframe.' };
  }
  if (startOnKey && endOnKey) return { wholeGops: true, startsAt: o.start, endsAt: end, note: 'Both cuts fall on keyframes, so the video was copied without re-encoding and the cut is still exact.' };
  return { wholeGops: false, startsAt: o.start, endsAt: end, note: 'Re-encoded so the cut lands on the exact frame.' };
}

// ---------------------------------------------------------------- plans for each job

const videoContainer = (name: string): VideoContainer => {
  const e = name.split('.').pop()?.toLowerCase() ?? '';
  return name.includes('.') && (['mp4', 'mov', 'mkv', 'webm'] as const).includes(e as VideoContainer) ? (e as VideoContainer) : e === 'm4v' ? 'mp4' : 'mp4';
};
/** The container an edit keeps: the source's when the device can write it, MP4 otherwise (matching the backend). */
export const keepContainer = videoContainer;

const CRF_OF: Record<string, number> = { high: 18, medium: 23, low: 28 };

/** Convert format, from the same settings the backend takes. */
export function planConvert(p: Record<string, any>, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const container = String(p.format) as VideoContainer;
  if (!['mp4', 'mov', 'mkv', 'webm'].includes(container)) return no('Unknown container.');
  if (p.codec === 'prores') return no('ProRes can only be encoded by ffmpeg.');
  if (p.audio_codec === 'mp3') return no('MP3 sound can only be encoded by ffmpeg.');
  if (p.subtitles && p.subtitles !== 'none') return no('Keeping subtitle tracks from the file needs ffmpeg.');
  if (p.audio_track && !['first', 'none', 'all'].includes(String(p.audio_track)) && Number(p.audio_track) > probe.audioTracks) return no(`This file has only ${probe.audioTracks} audio track${probe.audioTracks === 1 ? '' : 's'}.`);
  const notes: string[] = [];
  const v: VideoStep = {};
  const size = scaledSize(probe.video.width, probe.video.height, { maxHeight: Number(p.max_height) || 0 });
  if (size.changed) { v.width = size.width; v.height = size.height; }
  if (Number(p.fps) > 0 && Number(p.fps) < probe.video.fps - 0.01) v.frameRate = Number(p.fps);
  if (p.codec === 'copy') { if (v.width || v.frameRate) return no('"Copy, never re-encode" cannot also change the size or frame rate.'); }
  else if (p.codec && p.codec !== 'auto') v.codec = UI_TO_VCODEC[String(p.codec)];
  if (p.hardware) v.hardware = 'prefer-hardware';
  if (videoNeedsEncode(v, probe.video, container)) {
    if (p.codec === 'copy') return no(`${VCODEC_NAME[probe.video.codec ?? ''] ?? 'This video codec'} does not fit in ${container.toUpperCase()}, so it cannot be copied.`);
    const codec = pickVideoCodec(v.codec, probe.video, container, caps);
    const crf = CRF_OF[String(p.quality)] ?? 23;
    if (codec) { v.codec = codec; v.quantizer = quantizerFor(codec, crf); v.bitrate = bitrateForCrf(v.width ?? probe.video.width, v.height ?? probe.video.height, v.frameRate ?? probe.video.fps, crf, codec); }
    if (p.preset && p.preset !== 'medium') notes.push('Encoder effort has no effect on this device; the browser\'s encoder chooses its own speed.');
  }
  let audio: DeviceJob['audio'] = 'drop';
  if (p.audio_track !== 'none' && probe.audio) {
    const a: AudioStep = {};
    if (p.audio_track === 'all') a.track = 'all'; else if (p.audio_track && p.audio_track !== 'first') a.track = Number(p.audio_track);
    const want = String(p.audio_codec ?? 'auto');
    if (want !== 'auto' && want !== 'copy') a.codec = want as ACodec;
    if (want === 'copy' && audioNeedsEncode(a, probe.audio, container)) return no(`${ACODEC_NAME[audioFamily(probe.audio.codec) ?? ''] ?? 'This audio codec'} does not fit in ${container.toUpperCase()}, so it cannot be copied.`);
    if (audioNeedsEncode(a, probe.audio, container)) a.bitrate = (Number(p.audio_kbps) || 160) * 1000;
    audio = a;
  }
  return { ok: true, job: { container, video: v, audio, tags: p.metadata === 'strip' ? 'strip' : 'keep', notes } };
}

/** Compress: by quality (constant quantiser) or to a size (bitrate). */
export function planCompress(p: Record<string, any>, probe: MediaProbe | null, caps: DeviceCaps): Plan & { targetBytes?: number; audioBitrate?: number } {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const codec = UI_TO_VCODEC[String(p.codec)] ?? 'avc';
  const container: VideoContainer = codec === 'vp9' ? 'webm' : 'mp4';
  const size = scaledSize(probe.video.width, probe.video.height, { maxHeight: Number(p.max_height) || 0 });
  const fps = Number(p.fps) > 0 && Number(p.fps) < probe.video.fps - 0.01 ? Number(p.fps) : 0;
  const v: VideoStep = { codec, force: true, ...(size.changed ? { width: size.width, height: size.height } : {}), ...(fps ? { frameRate: fps } : {}), ...(p.hardware ? { hardware: 'prefer-hardware' as const } : {}) };
  const audioKbps = Number(p.audio_kbps) || 0;
  const hasAudio = !!probe.audio && audioKbps > 0;
  const audioBitrate = hasAudio ? audioKbps * 1000 : 0;
  const notes: string[] = [];
  let targetBytes: number | undefined;
  if (Number(p.target_mb) > 0) {
    targetBytes = Math.round(Number(p.target_mb) * 1024 * 1024);
    v.bitrate = videoBitrateForSize(targetBytes, probe.duration, audioBitrate);
    if (v.bitrate < MIN_VIDEO_BITRATE) throw new Error('That target size is too small for a video of this length. Choose a larger size, a lower audio bitrate, or trim the video first.');
    notes.push('Browser encoders have no two-pass mode. The size is checked after encoding and the video is encoded once more at a corrected bitrate if it misses the target by more than 5%.');
  } else {
    const crf = Number(p.crf);
    v.quantizer = quantizerFor(codec, crf);
    v.bitrate = bitrateForCrf(size.width, size.height, fps || probe.video.fps, crf, codec);
    notes.push('On this device the quality number is a constant quantiser, not ffmpeg\'s CRF: the same number gives a similar look but usually a somewhat larger file.');
  }
  if (p.preset && p.preset !== 'medium') notes.push('Encoder effort has no effect on this device.');
  const audio: DeviceJob['audio'] = hasAudio ? { codec: container === 'webm' ? 'opus' : 'aac', force: true, bitrate: audioBitrate } : 'drop';
  void caps;
  return { ok: true, job: { container, video: v, audio, tags: 'keep', notes }, targetBytes, audioBitrate };
}

const reencode = (probe: MediaProbe, container: VideoContainer, caps: DeviceCaps, crf: number, w: number, h: number, fps: number): Pick<VideoStep, 'codec' | 'quantizer' | 'bitrate'> => {
  const codec = pickVideoCodec(undefined, probe.video!, container, caps) ?? (container === 'webm' ? 'vp9' : 'avc');
  return { codec, quantizer: quantizerFor(codec, crf), bitrate: bitrateForCrf(w, h, fps, crf, codec) };
};

export function planResize(p: { width: number; height: number }, name: string, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const container = keepContainer(name);
  const s = scaledSize(probe.video.width, probe.video.height, { width: p.width || undefined, height: p.height || undefined });
  return { ok: true, job: { container, video: { force: true, width: s.width, height: s.height, fit: 'fill', ...reencode(probe, container, caps, 20, s.width, s.height, probe.video.fps) }, audio: probe.audio ? {} : 'drop', tags: 'keep', notes: [] } };
}

export function planRotate(p: { rotation: string; lossless: boolean }, name: string, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const container = keepContainer(name);
  const turn = p.rotation === '90' ? 90 : p.rotation === '180' ? 180 : p.rotation === '270' ? 270 : 0;
  const audio: DeviceJob['audio'] = probe.audio ? {} : 'drop';
  if (p.lossless && turn) {
    if (container !== 'mp4' && container !== 'mov') return no('Instant rotation sets a flag that only MP4 and MOV files have.');
    return { ok: true, job: { container, video: { rotate: turn, rotateByFlag: true }, audio, tags: 'keep', notes: ['Only the rotation flag was changed; the picture was copied untouched.'] } };
  }
  const swap = turn === 90 || turn === 270;
  const w = swap ? probe.video.height : probe.video.width, h = swap ? probe.video.width : probe.video.height;
  // A top-to-bottom flip is a half turn followed by a left-to-right mirror.
  const step: VideoStep = p.rotation === 'flip-h' ? { flip: true } : p.rotation === 'flip-v' ? { rotate: 180, flip: true } : { rotate: turn as 90 | 180 | 270 };
  return { ok: true, job: { container, video: { ...step, force: true, ...reencode(probe, container, caps, 20, w, h, probe.video.fps) }, audio, tags: 'keep', notes: [] } };
}

export const MAX_STRETCH_SECONDS = 45 * 60;
export function planSpeed(p: { speed: number; keepAudio: boolean }, name: string, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  if (!(p.speed >= 0.25 && p.speed <= 4)) throw new Error('Speed must be between 0.25x and 4x.');
  if (p.keepAudio && probe.audio && probe.duration > MAX_STRETCH_SECONDS) return no('Changing the speed of sound on this device holds the whole soundtrack in memory, so videos over 45 minutes with sound are sent to the backend.');
  const container = keepContainer(name);
  const v: VideoStep = { force: true, speed: p.speed, ...reencode(probe, container, caps, 20, probe.video.width, probe.video.height, probe.video.fps) };
  // Speeding up would otherwise multiply the frame rate; frames are dropped so the result plays at the source rate.
  if (p.speed > 1 && probe.video.fps > 0) v.speedFps = probe.video.fps;
  const audio: DeviceJob['audio'] = p.keepAudio && probe.audio ? { force: true, speed: p.speed, codec: pickAudioCodec(undefined, null, container, caps) ?? (container === 'webm' ? 'opus' : 'aac'), bitrate: 160_000 } : 'drop';
  const notes = audio !== 'drop' ? ['The sound was time-stretched on this device (WSOLA), which keeps the pitch but is less clean than the backend\'s Rubber Band on music and at large speed changes.'] : [];
  return { ok: true, job: { container, video: v, audio, tags: 'keep', notes } };
}

export function planMute(name: string, probe: MediaProbe | null): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const container = keepContainer(name);
  if (!probe.video.codec || !HOLDS[container].video.includes(probe.video.codec)) return no(`${VCODEC_NAME[probe.video.codec ?? ''] ?? 'This video codec'} cannot be copied into ${container.toUpperCase()} on this device.`);
  return { ok: true, job: { container, video: {}, audio: 'drop', tags: 'keep', notes: [] } };
}

/** The file type that holds a codec when the soundtrack is copied out untouched. */
export const COPY_CONTAINER: Partial<Record<ACodec, AudioContainer>> = { aac: 'm4a', mp3: 'mp3', opus: 'ogg', vorbis: 'ogg', flac: 'flac', pcm: 'wav' };
/** Audio formats (by the app's format id) the device can encode, given its encoders. */
export const DEVICE_AUDIO: Record<string, { container: AudioContainer; codec: ACodec; ext: string } | undefined> = {
  wav: { container: 'wav', codec: 'pcm', ext: 'wav' }, m4a: { container: 'm4a', codec: 'aac', ext: 'm4a' },
  opus: { container: 'ogg', codec: 'opus', ext: 'opus' }, flac: { container: 'flac', codec: 'flac', ext: 'flac' },
};
/** Why an audio format cannot be made on this device, or '' when it can. */
export function audioFormatBlocker(format: string, caps: DeviceCaps): string {
  if (format === 'mp3') return 'MP3 cannot be encoded on this device: there is no freely licensed MP3 encoder for browsers, so MP3 is made by the backend (ffmpeg).';
  if (format === 'ogg') return 'OGG Vorbis cannot be encoded on this device; browsers have no Vorbis encoder. Opus is the modern replacement and is made here.';
  const t = DEVICE_AUDIO[format];
  if (!t) return 'This format is only made by the backend (ffmpeg).';
  if (t.codec === 'pcm') return '';
  if (!caps.webcodecs) return 'This browser has no WebCodecs audio encoder.';
  return caps.audio.includes(t.codec) ? '' : `This browser has no ${ACODEC_NAME[t.codec]} encoder.`;
}

export function planExtractAudio(p: { format: string; bitrate: number; track: number; bitDepth?: 16 | 24 }, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.audio) return no('This file has no audio track.');
  if (p.track > probe.audioTracks) throw new Error(`This file has only ${probe.audioTracks} audio track${probe.audioTracks === 1 ? '' : 's'}.`);
  const track = p.track > 1 ? { track: p.track } : {};
  if (p.format === 'copy') {
    const have = audioFamily(probe.audio.codec), container = have ? COPY_CONTAINER[have] : undefined;
    if (!container) return no(`The ${probe.audio.codec ?? 'unknown'} soundtrack cannot be copied into a file of its own on this device.`);
    return { ok: true, job: { container, video: 'drop', audio: { ...track }, tags: 'keep', notes: [] } };
  }
  const blocker = audioFormatBlocker(p.format, caps);
  if (blocker) return no(blocker);
  const t = DEVICE_AUDIO[p.format]!;
  return { ok: true, job: { container: t.container, video: 'drop', audio: { ...track, codec: t.codec, force: true, bitrate: p.bitrate * 1000, ...(p.bitDepth ? { bitDepth: p.bitDepth } : {}) }, tags: 'keep', notes: [] } };
}

/** Convert an audio file (or the sound of a video) to another audio format. */
export function planAudioConvert(p: { format: string; bitrate: number; sampleRate: number; channels: number; stripTags: boolean; bitDepth: 16 | 24 | 32 }, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.audio) return no('This file has no audio track.');
  const blocker = audioFormatBlocker(p.format, caps);
  if (blocker) return no(blocker);
  const t = DEVICE_AUDIO[p.format]!;
  const channels = p.channels && p.channels !== probe.audio.channels ? p.channels : 0, rate = p.sampleRate && p.sampleRate !== probe.audio.sampleRate ? p.sampleRate : 0;
  if (probe.audio.channels > 2 && !channels && t.codec !== 'pcm' && t.codec !== 'flac') return no('Surround sound is mixed down or kept by ffmpeg; on this device only mono and stereo are encoded.');
  const depth = t.codec === 'pcm' ? p.bitDepth : t.codec === 'flac' ? (p.bitDepth === 24 ? 24 : 16) : undefined;
  return { ok: true, job: { container: t.container, video: 'drop', audio: { codec: t.codec, force: true, bitrate: p.bitrate * 1000, ...(channels ? { channels } : {}), ...(rate ? { sampleRate: rate } : {}), ...(depth ? { bitDepth: depth } : {}) }, tags: p.stripTags ? 'strip' : 'keep', notes: [] } };
}

export function planTrimJob(p: { start: number; end: number; mode: 'precise' | 'fast' }, name: string, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const container = keepContainer(name);
  const trim = { start: p.start, ...(p.end > 0 ? { end: p.end } : {}) };
  if (p.mode === 'fast') {
    if (!probe.video.codec || !HOLDS[container].video.includes(probe.video.codec)) return no(`${VCODEC_NAME[probe.video.codec ?? ''] ?? 'This video codec'} cannot be copied into ${container.toUpperCase()} on this device.`);
    return { ok: true, job: { container, trim, cut: 'keyframe', video: {}, audio: probe.audio ? {} : 'drop', tags: 'keep', notes: [] } };
  }
  const enc = reencode(probe, container, caps, 18, probe.video.width, probe.video.height, probe.video.fps);
  // No `force`: where the cut falls on keyframes the packets are copied, and the settings below are used only if it must re-encode.
  return { ok: true, job: { container, trim, cut: 'exact', video: { codec: enc.codec, quantizer: enc.quantizer, bitrate: enc.bitrate }, audio: probe.audio ? {} : 'drop', tags: 'keep', notes: [] } };
}

export function planCrop(p: { x: number; y: number; width: number; height: number; start?: number; end?: number }, name: string, probe: MediaProbe | null, caps: DeviceCaps): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  if (p.x + p.width > probe.video.width || p.y + p.height > probe.video.height) throw new Error('The crop area is outside the picture.');
  const container = keepContainer(name);
  const trim = p.start || p.end ? { trim: { start: p.start ?? 0, ...(p.end && p.end > 0 ? { end: p.end } : {}) } } : {};
  return { ok: true, job: { container, ...trim, video: { force: true, crop: { left: p.x, top: p.y, width: p.width, height: p.height }, ...reencode(probe, container, caps, 20, p.width, p.height, probe.video.fps) }, audio: probe.audio ? {} : 'drop', tags: 'keep', notes: [] } };
}

/** Burn subtitles into the picture: the video is re-encoded with the text drawn on every frame; the sound is copied. */
export function planBurn(p: { start?: number; end?: number }, name: string, probe: MediaProbe | null, caps: DeviceCaps, canDraw: boolean): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  if (!canDraw) return no('This browser cannot draw on video frames (no canvas outside the page), which burning subtitles in on this device needs.');
  const container = keepContainer(name);
  const trim = p.start || p.end ? { trim: { start: p.start ?? 0, ...(p.end && p.end > 0 ? { end: p.end } : {}) } } : {};
  return { ok: true, job: { container, ...trim, video: { force: true, ...reencode(probe, container, caps, 20, probe.video.width, probe.video.height, probe.video.fps) }, audio: probe.audio ? {} : 'drop', tags: 'keep',
    notes: ['The text is drawn by the browser, so its font is this device\'s sans-serif. The backend draws with libass and its own font, so the two exports look slightly different.'] } };
}

/** The container a soft subtitle track goes into on this device: MP4, MKV and WebM can carry one, MOV becomes MP4. */
export function softContainer(want: string, name: string): VideoContainer {
  const c = want === 'same' ? keepContainer(name) : (want as VideoContainer);
  return c === 'mov' ? 'mp4' : c;
}
/** Add subtitles as a track: every stream is copied, so this needs no encoder. */
export function planSoftSubs(p: { format: string; start?: number; end?: number }, name: string, probe: MediaProbe | null): Plan {
  if (!probe) return no(UNREADABLE);
  if (!probe.video) return no('This file has no video track.');
  const container = softContainer(p.format, name);
  if (!probe.video.codec || !HOLDS[container].video.includes(probe.video.codec)) return no(`${VCODEC_NAME[probe.video.codec ?? ''] ?? 'This video codec'} does not fit in ${container.toUpperCase()} without re-encoding. Choose MKV.`);
  const have = audioFamily(probe.audio?.codec);
  if (probe.audio && (!have || !HOLDS[container].audio.includes(have))) return no(`The sound in this file (${probe.audio.codec ?? 'unknown codec'}) does not fit in ${container.toUpperCase()} without re-encoding. Choose MKV.`);
  const trim = p.start || p.end ? { trim: { start: p.start ?? 0, ...(p.end && p.end > 0 ? { end: p.end } : {}) }, cut: 'keyframe' as const } : {};
  const notes = keepContainer(name) === 'mov' && container === 'mp4' ? ['MOV files cannot carry a subtitle track on this device, so the result is an MP4 with the same video and sound.'] : [];
  return { ok: true, job: { container, ...trim, video: {}, audio: probe.audio ? {} : 'drop', tags: 'keep', notes } };
}

/** Can this device turn a clip into an animation? GIF is encoded in script; animated WebP needs the browser to encode WebP stills. */
export function animationVerdict(o: { format: string; frames: number }, probe: MediaProbe | null, webpStills: boolean): { ok: true } | { ok: false; reason: string } {
  if (!probe) return { ok: false, reason: UNREADABLE };
  if (!probe.video) return { ok: false, reason: 'This file has no video track.' };
  if (o.format === 'apng') return { ok: false, reason: 'APNG is only written by ffmpeg.' };
  if (!probe.video.decodable) return { ok: false, reason: `This device cannot decode the video in this file (${VCODEC_NAME[probe.video.codec ?? ''] ?? probe.video.codec ?? 'unknown codec'}).` };
  if (o.format === 'webp' && !webpStills) return { ok: false, reason: 'This browser cannot encode WebP pictures, which the animated WebP is built from.' };
  if (o.frames > MAX_DEVICE_FRAMES) return { ok: false, reason: `This animation would have ${Math.round(o.frames).toLocaleString('en-US')} frames; over ${MAX_DEVICE_FRAMES.toLocaleString('en-US')} is sent to the backend.` };
  return { ok: true };
}
export const MAX_DEVICE_FRAMES = 2000;
/** How many frames an animation will have. */
export const animationFrames = (o: { start: number; end: number; duration: number; fps: number; speed: number }) =>
  Math.max(1, Math.round(Math.max(0, (o.end > o.start ? o.end : o.duration) - o.start) / (o.speed > 0 ? o.speed : 1) * o.fps));

/** Rows for a result's details tab that say which engine ran and why. */
export function engineRows(c: Choice, extra: string[] = []): { label: string; value: string; hint?: string }[] {
  return [{ label: 'Engine', value: c.engine === 'device' ? 'This device (WebCodecs)' : 'Backend (ffmpeg)', hint: c.reason }, ...extra.map((value, i) => ({ label: extra.length > 1 ? `Note ${i + 1}` : 'Note', value }))];
}

/** Progress from the device engine in the shape the progress bar already draws. */
export function deviceStatus(fraction: number | null, elapsedSec: number, mediaSec: number, stage: string): { state: 'running'; percent: number | null; eta: number | null; speed: number | null; stage: string } {
  const pct = fraction == null ? null : clamp(fraction * 100, 0, 100);
  const eta = pct && pct >= 1 && elapsedSec > 1 ? Math.round(elapsedSec * (100 - pct) / pct * 10) / 10 : null;
  const speed = elapsedSec > 0.5 && mediaSec > 0 ? Math.round(mediaSec / elapsedSec * 100) / 100 : null;
  return { state: 'running', percent: pct, eta, speed, stage };
}
