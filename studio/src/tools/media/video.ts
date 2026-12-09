import { defineTool, type KvRow, type OptionSpec, type OptValues, type Output, type RunContext } from '~/core/types';
import { manyFiles, num, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { api as sharedApi } from '~/platform/api';
import { animateOnDevice, canEncodeWebpStills } from './_animate';
import { deviceCaps, probeMedia, runDeviceJob, type DeviceExtras, type DeviceResult } from './_device';
import { ACODEC_NAME, animationFrames, animationVerdict, chooseEngine, correctedBitrate, engineRows, missedTarget, planCompress, planConvert, planExtractAudio, planMute, planResize, planRotate, planSpeed,
  sizeMiss, VCODEC_NAME, type Choice, type DeviceCaps, type DeviceJob, type MediaProbe, type Plan } from './_engine';
import { encodeParams, extOf, QUALITIES } from './_formats';
import { capabilities, MEDIA, type Capabilities, type JobInput } from './_jobs';
import { loudnessKv } from './audio-analyse';
import { probeOutput, type ProbeInfo } from './_probe';
import { deviceWithToast, jobWithToast } from './_progress';
import { backendJob, engineOpt, enginePref, route, type Route } from './_route';

const videoAccept = 'video/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.m4v,.ts,.mts,.3gp';
const videoIn = [{ id: 'file', kind: 'file' as const, label: 'Video file', accept: videoAccept, hint: 'Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.' }];
/** For modes that can run here: the file stays on this device unless the Engine option (or Automatic, for a job this device cannot do) sends it to the backend. */
const eitherIn = [{ id: 'file', kind: 'file' as const, label: 'Video file', accept: videoAccept, hint: 'Processed on this device when it can do the job (nothing is uploaded), otherwise by the Devvy backend on this machine. The Engine option decides; the result says which was used and why.' }];
const KEEP = ['mp4', 'mov', 'mkv', 'webm'];
const UP_NOTE = "The video is uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running, nothing is produced and you are asked to start it; there is no on-device version of this tool.";
const ENGINE_NOTE = "Engine: \"This device\" uses the browser's own encoders and decoders (WebCodecs) through the mediabunny library. Nothing is uploaded and it works with the backend offline, but it reads only MP4, MOV, MKV, WebM and MPEG-TS, holds the result in memory, and can encode only the codecs this browser has. \"Backend (ffmpeg)\" uploads the file to the Devvy backend on this machine, which reads almost anything and has every encoder. Automatic uses this device when it can do the job and the file is under 1 GB; the Details tab of the result names the engine and gives the reason when the backend was used.";
/** The backend keeps the container when it can write it and falls back to MP4 otherwise. */
export const outExt = (name: string) => { const e = name.split('.').pop()?.toLowerCase() ?? ''; return name.includes('.') && KEEP.includes(e) ? e : 'mp4'; };

const job = (ctx: RunContext, title: string, op: string, input: JobInput, params: Record<string, unknown>) => jobWithToast(ctx, title, op, input, params);

const onDevice = (ctx: RunContext, title: string, f: File, r: Route, extras?: DeviceExtras, over?: DeviceJob): Promise<DeviceResult> =>
  deviceWithToast(ctx, title, (run) => runDeviceJob(f, over ?? r.job!, r.probe!, r.caps, run, extras));
const details = (choice: Choice, notes: string[] = [], rows: KvRow[] = []): { title: string; output: Output } => ({ title: 'Details', output: { kind: 'kv', rows: [...rows, ...engineRows(choice, notes)] } });

/** A single edit that keeps the file a video: on this device when it can, otherwise as a backend job. */
async function video(ctx: RunContext, title: string, op: string, params: Record<string, unknown>, suffix: string, plan: (name: string, probe: MediaProbe | null, caps: DeviceCaps) => Plan): Promise<Output> {
  const f = oneFile(ctx);
  const r = await route(ctx, f, (probe, caps) => plan(f.name, probe, caps));
  if (r.choice.engine === 'device') {
    const d = await onDevice(ctx, title, f, r);
    return { kind: 'multi', parts: [{ title: 'Video', output: { kind: 'media', type: 'video', blob: d.blob, filename: rename(f.name, suffix, d.ext) } }, details(r.choice, d.notes, [{ label: 'Size', value: `${formatBytes(f.size)}  to  ${formatBytes(d.blob.size)}` }])] };
  }
  const { blob } = await backendJob(ctx, r.choice, title, op, { file: f }, params);
  return { kind: 'multi', parts: [{ title: 'Video', output: { kind: 'media', type: 'video', blob, filename: rename(f.name, suffix, outExt(f.name)) } }, details(r.choice, [], [{ label: 'Size', value: `${formatBytes(f.size)}  to  ${formatBytes(blob.size)}` }])] };
}

/** Unpack a zip of images from the backend into separate downloadable files. */
export async function unzipImages(zip: Blob, prefix: string): Promise<Output> {
  const { unzipSync } = await import('fflate');
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const type = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg');
  const files = Object.keys(entries).sort().map((name) => ({ blob: new Blob([entries[name] as BlobPart], { type: type(name) }), filename: `${prefix}-${name}` }));
  if (!files.length) throw new Error('No images came back for these settings.');
  return { kind: 'files', files };
}

const n = (v: unknown, label: string, lo: number, hi: number) => {
  const x = num(v, label);
  if (x < lo || x > hi) throw new Error(`${label.replace(/^an? /, '').replace(/^./, (c) => c.toUpperCase())} must be between ${lo} and ${hi}.`);
  return x;
};
const imageFormat: OptionSpec = { id: 'format', label: 'Image format', kind: 'select', default: 'jpg', choices: [{ value: 'jpg', label: 'JPEG (smaller)' }, { value: 'png', label: 'PNG (lossless)' }] };

// ---------------------------------------------------------------- codecs this machine has

const ALL_CODECS = [
  { value: 'h264', label: 'H.264 (plays everywhere)' }, { value: 'h265', label: 'H.265 / HEVC (about 40% smaller, slower)' },
  { value: 'av1', label: 'AV1 (smallest, slowest to encode)' }, { value: 'vp9', label: 'VP9 (WebM)' },
];
/** Offered codecs. Starts with everything and is narrowed to what the backend's ffmpeg has once it answers. */
const codecChoices: { value: string; label: string }[] = ALL_CODECS.map((c) => ({ ...c }));
const CONVERT_FIXED = [{ value: 'auto', label: 'Automatic (copy when possible)' }, { value: 'copy', label: 'Copy, never re-encode' }];
const convertCodecChoices = [...CONVERT_FIXED, ...ALL_CODECS.map((c) => ({ ...c })), { value: 'prores', label: 'ProRes 422 HQ (editing)' }];
const hw = { h264: true, h265: true };

/** What is known about each engine's encoders. Until an engine has answered, it is assumed to have everything. */
const known: { backend: Record<string, boolean> | null; device: Set<string> | null } = { backend: null, device: null };
const DEVICE_NAME: Record<string, string> = { avc: 'h264', hevc: 'h265', vp9: 'vp9', av1: 'av1' };
/**
 * Rebuild the codec lists from what the two engines can encode. A codec neither can encode is not offered; one that
 * only one engine has says so in its label, so the choice is never a surprise. Changes the lists in place so open screens pick it up.
 */
function rebuildCodecs(): void {
  const be = known.backend, dev = known.device;
  const onBackend = (v: string) => !be || !!be[v], onDevice = (v: string) => !dev || dev.has(v);
  const keep = ALL_CODECS.filter((x) => onBackend(x.value) || (!!dev && dev.has(x.value)));
  const label = (x: { value: string; label: string }) => ({ value: x.value, label: `${x.label}${!onDevice(x.value) ? ' · backend only' : !onBackend(x.value) ? ' · this device only' : ''}` });
  if (!keep.length) return;
  codecChoices.splice(0, codecChoices.length, ...keep.map(label));
  convertCodecChoices.splice(0, convertCodecChoices.length, ...CONVERT_FIXED, ...keep.map(label), ...(!be || be.prores ? [{ value: 'prores', label: `ProRes 422 HQ (editing)${dev ? ' · backend only' : ''}` }] : []));
}
/** Keep only the codecs ffmpeg reported encoders for (plus any this device has). */
export function applyCapabilities(c: Pick<Capabilities, 'video_encoders'>): string[] {
  const have = c.video_encoders ?? {};
  if (ALL_CODECS.some((x) => have[x.value])) { known.backend = have; rebuildCodecs(); }
  hw.h264 = !!have.h264_hw; hw.h265 = !!have.h265_hw;
  return codecChoices.map((x) => x.value);
}
/** Mark which codecs this device's browser can encode, as found by the WebCodecs capability checks. Pass null to forget. */
export function applyDeviceCaps(c: Pick<DeviceCaps, 'video'> | null): { value: string; label: string }[] {
  known.device = c ? new Set(c.video.map((v) => DEVICE_NAME[v]).filter(Boolean)) : null;
  rebuildCodecs();
  return codecChoices.map((x) => ({ ...x }));
}
async function checkCodec(ctx: RunContext, codec: string, hardware: boolean): Promise<void> {
  let caps: Capabilities;
  try { caps = await capabilities(ctx.api, ctx.signal); } catch { return; }   // offline: the job itself will say so
  if (!caps.video_encoders) return;
  applyCapabilities(caps);
  const name = ALL_CODECS.find((c) => c.value === codec)?.label.replace(/ \(.*/, '') ?? codec;
  if (caps.video_encoders[codec] === false) throw new Error(`The ffmpeg on this machine has no ${name} encoder. Choose one of: ${codecChoices.map((c) => c.label.replace(/ \(.*/, '')).join(', ')}.`);
  if (hardware && caps.video_encoders[`${codec}_hw`] === false) throw new Error(`This machine has no hardware encoder for ${name}. Turn "Use the hardware encoder" off.`);
}
// Ask once at start-up (not under test) so the lists are right before the first run.
if (import.meta.env?.MODE !== 'test' && typeof window !== 'undefined') {
  setTimeout(() => { void capabilities(sharedApi).then(applyCapabilities).catch(() => { /* backend offline; asked again on run */ }); }, 1500);
  setTimeout(() => { void deviceCaps().then(applyDeviceCaps); }, 800);
}

// ---------------------------------------------------------------- compress

export const QUALITY_LEVELS: { value: string; label: string; crf?: number }[] = [
  { value: '18', label: 'Visually lossless (CRF 18)', crf: 18 }, { value: '21', label: 'Very high (CRF 21)', crf: 21 }, { value: '23', label: 'High (CRF 23)', crf: 23 },
  { value: '26', label: 'Good (CRF 26)', crf: 26 }, { value: '28', label: 'Balanced, small file (CRF 28)', crf: 28 }, { value: '31', label: 'Low (CRF 31)', crf: 31 },
  { value: '35', label: 'Very low (CRF 35)', crf: 35 }, { value: 'custom', label: 'Custom CRF' },
];
/** A plain-language label for a CRF value on the x264 scale. */
export function qualityLabel(crf: number): string {
  return crf <= 18 ? 'Visually lossless' : crf <= 21 ? 'Very high' : crf <= 24 ? 'High' : crf <= 27 ? 'Good' : crf <= 30 ? 'Balanced' : crf <= 33 ? 'Low' : crf <= 38 ? 'Very low' : 'Rough';
}
export const crfOf = (o: OptValues) => (o.level === 'custom' ? Math.round(Number(o.crf)) : Number(o.level));
const heights = [{ value: '0', label: 'Keep original' }, { value: '2160', label: '2160p (4K)' }, { value: '1440', label: '1440p' }, { value: '1080', label: '1080p' }, { value: '720', label: '720p' }, { value: '480', label: '480p' }, { value: '360', label: '360p' }];
const fpsChoices = [{ value: '0', label: 'Keep original' }, { value: '60', label: '60 fps' }, { value: '30', label: '30 fps' }, { value: '24', label: '24 fps' }, { value: '15', label: '15 fps' }];
const efforts = [{ value: 'veryfast', label: 'Very fast' }, { value: 'fast', label: 'Fast' }, { value: 'medium', label: 'Medium' }, { value: 'slow', label: 'Slow' }, { value: 'veryslow', label: 'Very slow (smallest)' }];

/** Rows for the size report after a compression. */
export function sizeRows(x: Record<string, any>, finalBytes: number): KvRow[] {
  const src = Number(x.source_bytes) || 0;
  const saved = src ? (1 - finalBytes / src) * 100 : 0;
  const rows: KvRow[] = [
    { label: 'Saved', value: src ? (saved >= 0 ? `${saved.toFixed(1)}% smaller` : `${(-saved).toFixed(1)}% larger`) : '-', hint: src && saved < 0 ? 'The source was already compressed harder than these settings. Use a lower quality or a smaller size.' : undefined },
    { label: 'Original size', value: src ? formatBytes(src) : '-' },
    { label: 'Final size', value: formatBytes(finalBytes) },
  ];
  if (x.target_bytes) {
    const miss = (finalBytes - Number(x.target_bytes)) / Number(x.target_bytes) * 100;
    rows.push({ label: 'Target size', value: `${formatBytes(Number(x.target_bytes))}: the result is ${Math.abs(miss).toFixed(1)}% ${miss > 0 ? 'over' : 'under'}`,
      hint: miss > 5 ? 'Still over the target. Lower the resolution, frame rate or audio bitrate, or raise the target.' : x.fallback ? String(x.fallback) : undefined });
  }
  if (x.estimated_bytes && !x.target_bytes) rows.push({ label: 'Estimated before encoding', value: `about ${formatBytes(Number(x.estimated_bytes))}`, hint: x.video_kbps ? 'From the target size' : 'From three short sample encodes' });
  if (x.width && x.height) rows.push({ label: 'Resolution', value: `${x.width} x ${x.height}` });
  rows.push({ label: 'Codec', value: `${String(x.codec ?? '').toUpperCase().replace('H26', 'H.26')}${x.hardware ? ' (hardware encoder)' : ''}` });
  if (x.video_kbps) rows.push({ label: 'Video bitrate', value: `${x.video_kbps} kbps`, hint: x.pass_note ? String(x.pass_note) : x.passes === 2 ? 'Two-pass' : 'Single pass' });
  if (x.duration && finalBytes) rows.push({ label: 'Average bitrate', value: `${Math.round(finalBytes * 8 / x.duration / 1000)} kbps` });
  return rows;
}

// ---------------------------------------------------------------- convert

export const CONVERT_PRESETS: Record<string, { label: string; params: Record<string, unknown>; ext: string }> = {
  remux: { label: 'Change the container only (instant, lossless when the streams fit)', ext: '', params: { codec: 'auto', audio_codec: 'auto' } },
  web: { label: 'Web (MP4, H.264 + AAC, up to 1080p, starts playing at once)', ext: 'mp4', params: { format: 'mp4', codec: 'h264', audio_codec: 'aac', max_height: 1080, quality: 'medium', audio_kbps: 160 } },
  mobile: { label: 'Mobile and messaging (MP4, H.264 + AAC, 720p, small)', ext: 'mp4', params: { format: 'mp4', codec: 'h264', audio_codec: 'aac', max_height: 720, fps: 30, quality: 'low', audio_kbps: 128 } },
  editing: { label: 'Editing (MOV, ProRes 422 HQ + uncompressed audio, very large)', ext: 'mov', params: { format: 'mov', codec: 'prores', audio_codec: 'pcm' } },
  archive: { label: 'Archive (MKV, H.265 high quality, all tracks and subtitles)', ext: 'mkv', params: { format: 'mkv', codec: 'h265', audio_codec: 'copy', quality: 'high', audio_track: 'all', subtitles: 'all' } },
  webm: { label: 'WebM (VP9 + Opus)', ext: 'webm', params: { format: 'webm', codec: 'vp9', audio_codec: 'opus', quality: 'medium' } },
  custom: { label: 'Custom', ext: '', params: {} },
};
const custom = (o: OptValues) => o.preset === 'custom';
const tracks = (none: string) => [{ value: 'first', label: 'First track' }, { value: 'all', label: 'All tracks' }, ...[2, 3, 4, 5, 6].map((k) => ({ value: String(k), label: `Track ${k}` })), { value: 'none', label: none }];

/** The parameters sent for a conversion, from the preset and the options that apply to it. */
export function convertParams(o: OptValues): Record<string, unknown> {
  const base = { audio_track: o.audio === 'first' ? 'first' : o.audio, subtitles: o.subs, metadata: o.metadata, preset: o.effort, hardware: !!o.hardware };
  if (o.preset === 'custom') return { ...base, format: o.format, codec: o.codec, audio_codec: o.acodec, quality: o.quality, max_height: Number(o.height) || 0, fps: Number(o.fps) || 0, audio_kbps: Number(o.akbps) || 160 };
  if (o.preset === 'remux') return { ...base, ...CONVERT_PRESETS.remux.params, format: o.format };
  return { ...base, ...CONVERT_PRESETS[o.preset]?.params };
}

export default defineTool({
  id: 'video-tools', name: 'Video Tools', category: 'media', icon: 'Clapperboard',
  description: 'Convert, compress, resize, rotate and speed up video, remove or extract its sound, and make GIFs and animated WebP, on this device with the browser\'s own encoders or with ffmpeg on the Devvy backend: you choose the engine. Frames, contact sheets and the inspector use the backend.',
  keywords: ['video', 'ffmpeg', 'mp4', 'movie', 'clip'],
  modes: [
    { id: 'video-converter', name: 'Convert format', usesBackendWhenAvailable: true, live: false,
      description: 'Change container and codecs with ready-made presets. Streams that already fit the new container are copied without re-encoding, which is instant and lossless. Choose audio and subtitle tracks and whether tags are kept. Runs on this device when it has the codecs, otherwise on the backend (ffmpeg).',
      keywords: ['mp4', 'webm', 'mov', 'mkv', 'h264', 'h265', 'hevc', 'vp9', 'av1', 'prores', 'transcode', 'remux', 'subtitles', 'webcodecs', 'offline'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'preset', label: 'Preset', kind: 'select', default: 'web', choices: Object.entries(CONVERT_PRESETS).map(([value, p]) => ({ value, label: p.label })) },
        { id: 'format', label: 'Container', kind: 'select', default: 'mp4', showIf: (o) => o.preset === 'custom' || o.preset === 'remux',
          choices: [{ value: 'mp4', label: 'MP4' }, { value: 'mkv', label: 'MKV (Matroska)' }, { value: 'mov', label: 'MOV (QuickTime)' }, { value: 'webm', label: 'WebM' }] },
        { id: 'codec', label: 'Video codec', kind: 'select', default: 'auto', showIf: custom, help: 'Automatic copies the video when it already fits the container and nothing else needs changing.',
          choices: convertCodecChoices },
        { id: 'acodec', label: 'Audio codec', kind: 'select', default: 'auto', showIf: custom, help: "The format of the sound inside the file. AAC suits MP4 and MOV, Opus suits WebM and MKV. Automatic copies the sound unchanged when the new container can hold it.",
          choices: [{ value: 'auto', label: 'Automatic (copy when possible)' }, { value: 'copy', label: 'Copy' }, { value: 'aac', label: 'AAC' }, { value: 'opus', label: 'Opus' }, { value: 'mp3', label: 'MP3' }, { value: 'flac', label: 'FLAC (lossless)' }, { value: 'pcm', label: 'Uncompressed PCM' }] },
        { id: 'quality', label: 'Quality', kind: 'select', default: 'medium', showIf: (o) => custom(o) && o.codec !== 'copy', choices: [{ value: 'high', label: 'High (CRF 18)' }, { value: 'medium', label: 'Balanced (CRF 23)' }, { value: 'low', label: 'Small (CRF 28)' }] },
        { id: 'height', label: 'Limit height', kind: 'select', default: '0', showIf: (o) => custom(o) && o.codec !== 'copy', choices: heights, help: "Scales the picture down to this height, keeping its shape. Smaller videos are not enlarged." },
        { id: 'fps', label: 'Frame rate', kind: 'select', default: '0', showIf: (o) => custom(o) && o.codec !== 'copy', choices: fpsChoices },
        { id: 'akbps', label: 'Audio bitrate', kind: 'select', default: '160', showIf: (o) => custom(o) && ['aac', 'opus', 'mp3'].includes(o.acodec), choices: ['96', '128', '160', '192', '256', '320'].map((v) => ({ value: v, label: `${v} kbps` })) },
        { id: 'effort', label: 'Encoder effort', kind: 'select', default: 'medium', showIf: (o) => o.preset !== 'remux' && o.preset !== 'editing', choices: efforts, help: 'Slower gives a smaller file at the same quality.' },
        { id: 'hardware', label: 'Use the hardware encoder', kind: 'toggle', default: false, showIf: (o) => o.preset !== 'remux' && o.preset !== 'editing',
          help: 'Apple VideoToolbox for H.264 and H.265 on a Mac: several times faster, somewhat larger files.' },
        { id: 'audio', label: 'Audio tracks', kind: 'select', default: 'first', choices: tracks('No audio'), help: "A video can carry several soundtracks, for example different languages. MP4 players often show only the first." },
        { id: 'subs', label: 'Subtitles', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'Leave out' }, { value: 'all', label: 'All tracks' }, ...[1, 2, 3, 4].map((k) => ({ value: String(k), label: `Track ${k}` }))],
          help: 'Text subtitles are converted to suit the container. Picture-based subtitles only fit in MKV.' },
        { id: 'metadata', label: 'Tags and chapters', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep' }, { value: 'strip', label: 'Remove (title, GPS, device, chapters)' }] },
      ],
      help: { summary: "Changes a video into a different file type so it plays where you need it, for example a phone recording in MOV into MP4 for a website, or an MKV into something a television accepts. Presets cover the common targets.",
        steps: ["Add a video file.", "Pick a preset. Use \"Change the container only\" first if the video already plays but the file type is wrong; it is instant and loses nothing.", "Choose which audio tracks and subtitles to keep.", "Press Run. The \"What was done\" tab says whether the video was copied or re-encoded."],
        notes: ["A container (MP4, MKV, MOV, WebM) is the file wrapper. A codec (H.264, H.265, VP9, AV1) is how the picture inside is compressed. Changing only the container copies the picture and sound untouched. Changing the codec re-encodes them, which takes time and loses a little quality.", "Not every codec fits every container: WebM takes only VP9 or AV1 with Opus or Vorbis sound. When a stream does not fit, it is re-encoded and the result tab notes it.", "The Editing preset (ProRes) makes very large files, well over 1 GB per minute at 1080p. It is meant for video editors, not for sharing.", "Quality is given as CRF, a number where lower means better picture and a larger file.", "The codec list shows only what the ffmpeg on the backend machine can encode. The hardware encoder is Apple VideoToolbox, so it is only available when the backend runs on a Mac.",
          "On this device: changing the container only, and any preset whose codecs this browser can encode (H.264 with AAC almost everywhere; VP9, AV1, H.265 and Opus depend on the browser and machine). ProRes, MP3 sound and keeping subtitle tracks from the file always use the backend. Quality on this device is a constant quantiser rather than ffmpeg's CRF, and the Encoder effort option has no effect.", ENGINE_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const params = convertParams(o);
        const r = await route(ctx, f, (probe, caps) => planConvert(params, probe, caps));
        if (r.choice.engine === 'device') {
          const d = await onDevice(ctx, 'Converting video', f, r);
          const remuxed = d.videoCopied === true && !d.audioEncoded;
          const src = r.probe!;
          return { kind: 'multi', parts: [
            { title: 'Video', output: { kind: 'media', type: 'video', blob: d.blob, filename: rename(f.name, '', d.ext) } },
            { title: 'What was done', output: { kind: 'kv', rows: [
              { label: 'Result', value: remuxed ? 'Streams copied into the new container: no quality lost' : 'Re-encoded' },
              { label: 'Video', value: d.videoCopied ? `copied (${VCODEC_NAME[src.video?.codec ?? ''] ?? src.video?.codec})` : `encoded as ${VCODEC_NAME[d.vcodec ?? ''] ?? d.vcodec}` },
              { label: 'Audio', value: d.audioEncoded === null ? 'none' : d.audioEncoded ? `encoded as ${ACODEC_NAME[d.acodec ?? ''] ?? d.acodec}` : `copied (${ACODEC_NAME[d.acodec ?? ''] ?? src.audio?.codec})` },
              { label: 'Size', value: `${formatBytes(f.size)}  to  ${formatBytes(d.blob.size)}` },
              ...engineRows(r.choice, d.notes),
            ] } },
          ] };
        }
        if (typeof params.codec === 'string' && ALL_CODECS.some((c) => c.value === params.codec)) await checkCodec(ctx, params.codec, !!params.hardware && ['h264', 'h265'].includes(params.codec));
        const { blob, status } = await backendJob(ctx, r.choice, 'Converting video', 'video-convert', { file: f }, params);
        const x = status.extra ?? {};
        const rows: KvRow[] = [
          { label: 'Result', value: x.remuxed ? 'Streams copied into the new container: no quality lost' : 'Re-encoded' },
          { label: 'Video', value: String(x.video ?? '-') }, { label: 'Audio', value: String(x.audio ?? '-') },
          { label: 'Size', value: `${formatBytes(f.size)}  to  ${formatBytes(blob.size)}` },
          ...engineRows(r.choice, (x.notes as string[] | undefined) ?? []),
        ];
        return { kind: 'multi', parts: [
          { title: 'Video', output: { kind: 'media', type: 'video', blob, filename: rename(f.name, '', String(params.format)) } },
          { title: 'What was done', output: { kind: 'kv', rows } },
        ] };
      } },
    { id: 'video-compress', name: 'Compress', usesBackendWhenAvailable: true, live: false,
      description: 'Shrink a video by quality or to fit a file size. Pick the codec, resolution, frame rate and audio bitrate; the saving and the final size are reported. Runs on this device when it has the encoder, otherwise on the backend (ffmpeg), which adds two-pass encoding, a size estimate before the encode and encoder effort.',
      keywords: ['reduce size', 'smaller', 'crf', 'bitrate', 'shrink', 'handbrake', 'discord', 'whatsapp', 'email', 'target size', 'hevc', 'av1', 'offline'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'by', label: 'Aim for', kind: 'select', default: 'quality', choices: [{ value: 'quality', label: 'A quality level' }, { value: 'size', label: 'A file size' }] },
        { id: 'level', label: 'Quality', kind: 'select', default: '28', showIf: (o) => o.by !== 'size', choices: QUALITY_LEVELS.map(({ value, label }) => ({ value, label })),
          help: 'CRF on the H.264 scale; it is translated for the other codecs so the same label looks about the same.' },
        { id: 'crf', label: 'CRF', kind: 'range', default: 28, min: 14, max: 45, step: 1, showIf: (o) => o.by !== 'size' && o.level === 'custom', help: 'Lower looks better and is larger. 18 is visually lossless, 23 high, 28 balanced, 35 rough.' },
        { id: 'target', label: 'Target size', kind: 'number', default: 25, min: 0.1, step: 1, unit: 'MB', showIf: (o) => o.by === 'size', help: '10 MB suits Discord, 16 MB WhatsApp, 25 MB most email.' },
        { id: 'twopass', label: 'Two-pass encode', kind: 'toggle', default: true, showIf: (o) => o.by === 'size', help: 'Backend only. Analyses the whole video first so the bits go where they are needed and the size lands close to the target. The hardware encoder and AV1 encode in one pass; if that result misses the target by more than 5% the video is encoded again with the software two-pass encoder.' },
        { id: 'codec', label: 'Codec', kind: 'select', default: 'h264', choices: codecChoices, help: 'Only codecs that this device or the ffmpeg on the backend can encode are listed. One marked "backend only" has no encoder in this browser, so choosing it sends the job to the backend.' },
        { id: 'hardware', label: 'Use the hardware encoder', kind: 'toggle', default: false, showIf: (o) => (o.codec === 'h264' && hw.h264) || (o.codec === 'h265' && hw.h265),
          help: 'Apple VideoToolbox on a Mac: several times faster, but larger files than the software encoder at the same quality.' },
        { id: 'height', label: 'Resolution', kind: 'select', default: '0', choices: heights, help: 'Videos smaller than this are left as they are.' },
        { id: 'fps', label: 'Frame rate', kind: 'select', default: '0', choices: fpsChoices, help: "Pictures per second. Halving 60 fps to 30 saves a lot of space and is fine for most footage except fast action and games." },
        { id: 'preset', label: 'Encoder effort', kind: 'select', default: 'medium', help: 'Slower presets give a smaller file at the same quality.', showIf: (o) => !o.hardware || !['h264', 'h265'].includes(o.codec), choices: efforts },
        { id: 'audio', label: 'Audio', kind: 'select', default: '128', choices: [...['64', '96', '128', '160', '192', '256'].map((v) => ({ value: v, label: `${v} kbps` })), { value: '0', label: 'Remove the sound' }] },
      ],
      help: { summary: "Makes a video file smaller, either by choosing how good it should look or by naming the size it must fit under. Use it to get a video under an email, chat or upload limit, or to save disk space.",
        steps: ["Add a video file.", "Choose what to aim for: a quality level, or a file size in MB.", "Optionally lower the resolution or frame rate; both reduce the size a great deal.", "Press Run. The progress toast shows an estimated size before the full encode, and the Sizes tab shows what was saved."],
        notes: ["CRF is the quality setting used by video encoders: lower numbers look better and make larger files. 18 is hard to tell from the original, 28 is a good balance, 35 is visibly rough.", "H.264 plays on every device. H.265 and AV1 give smaller files at the same quality but take longer to encode and do not play on some older devices and browsers.", "When aiming for a file size, the Sizes tab reports the final size and how far it is from the target. On the backend, two-pass lands within a few percent. A single-pass result (two-pass off, the hardware encoder, or AV1) that misses by more than 5% is encoded again automatically with the software two-pass encoder (H.264 for a hardware H.264 miss, H.265 for H.265, and VP9-style two-pass AV1 where the encoder supports it), and the Sizes tab says so. On this device there is no two-pass: the size is checked after encoding and the video is encoded once more at a corrected bitrate if it missed by more than 5%. A very small target for a long video gives a blocky picture; lower the resolution as well.", "If the source was already heavily compressed the result can come out larger. The Sizes tab says so; choose a lower quality or a smaller resolution.", "The result is MP4, or WebM when the codec is VP9. To choose audio tracks or keep subtitles, use Convert format.",
          "On this device the Quality number is a constant quantiser, which looks about the same as the CRF of that number but usually gives a somewhat larger file; there is no size estimate before encoding and Encoder effort has no effect. For the smallest file at a given quality, choose the backend.", ENGINE_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const bySize = o.by === 'size';
        const crf = bySize ? 23 : n(crfOf(o), 'a CRF', 0, 51);
        const hardware = !!o.hardware && ['h264', 'h265'].includes(o.codec);
        const params = { codec: o.codec, hardware, crf, preset: o.preset, max_height: Number(o.height) || 0, fps: Number(o.fps) || 0, audio_kbps: Number(o.audio),
          target_mb: bySize ? n(o.target, 'a target size', 0.1, 100000) : 0, two_pass: !!o.twopass };
        const title = bySize ? `Compressing to ${params.target_mb} MB` : `Compressing (${qualityLabel(crf)})`;
        let planned: ReturnType<typeof planCompress> | null = null;
        const r = await route(ctx, f, (probe, caps) => (planned = planCompress(params, probe, caps)));
        if (r.choice.engine === 'device') {
          const plan = planned as unknown as Extract<ReturnType<typeof planCompress>, { ok: true }>;
          const v = plan.job.video as Exclude<DeviceJob['video'], 'drop'>;
          let d = await onDevice(ctx, title, f, r), passes = 1, kbps = v.bitrate ?? 0;
          const notes = [...d.notes];
          if (plan.targetBytes && missedTarget(d.blob.size, plan.targetBytes)) {
            // The encoder missed the size: once more at a bitrate corrected by how far off it was.
            const first = d.blob.size, audioBytes = (plan.audioBitrate ?? 0) / 8 * r.probe!.duration;
            const again = correctedBitrate(kbps, first, plan.targetBytes, audioBytes);
            const second = await onDevice(ctx, `${title} (second attempt)`, f, r, undefined, { ...plan.job, video: { ...v, bitrate: again } });
            passes = 2;
            notes.push(`The first encode came out at ${formatBytes(first)}, ${Math.abs(sizeMiss(first, plan.targetBytes) * 100).toFixed(1)}% ${first > plan.targetBytes ? 'over' : 'under'} the target, so the video was encoded again at a corrected bitrate.`);
            if (Math.abs(sizeMiss(second.blob.size, plan.targetBytes)) < Math.abs(sizeMiss(first, plan.targetBytes)) || first > plan.targetBytes) { d = second; kbps = again; }
          }
          const rows = sizeRows({ source_bytes: f.size, codec: o.codec, hardware: false, width: v.width ?? r.probe!.video!.width, height: v.height ?? r.probe!.video!.height, duration: r.probe!.duration,
            ...(bySize ? { video_kbps: Math.round(kbps / 1000), passes, target_bytes: plan.targetBytes } : {}) }, d.blob.size);
          return { kind: 'multi', parts: [
            { title: 'Video', output: { kind: 'media', type: 'video', blob: d.blob, filename: rename(f.name, '-compressed', d.ext) } },
            { title: 'Sizes', output: { kind: 'kv', hero: true, rows: [...rows, ...engineRows(r.choice, notes)] } },
          ] };
        }
        await checkCodec(ctx, String(o.codec), hardware);
        const { blob, status } = await backendJob(ctx, r.choice, title, 'video-compress', { file: f }, params);
        return { kind: 'multi', parts: [
          { title: 'Video', output: { kind: 'media', type: 'video', blob, filename: rename(f.name, '-compressed', status.extra?.container === 'webm' || (o.codec === 'vp9' && !status.extra?.container) ? 'webm' : 'mp4') } },
          { title: 'Sizes', output: { kind: 'kv', hero: true, rows: [...sizeRows({ source_bytes: f.size, ...status.extra }, blob.size), ...engineRows(r.choice, (status.extra?.notes as string[] | undefined) ?? [])] } },
        ] };
      } },
    { id: 'video-resize', name: 'Resize', usesBackendWhenAvailable: true, live: false, description: 'Scale a video to a new resolution, on this device or with ffmpeg (Lanczos resampling) on the backend.',
      keywords: ['scale', 'resolution', '1080p', '720p', '480p', 'downscale', 'upscale'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'size', label: 'Size', kind: 'select', default: '720', choices: [{ value: '2160', label: '2160p (4K)' }, { value: '1440', label: '1440p' }, { value: '1080', label: '1080p' }, { value: '720', label: '720p' }, { value: '480', label: '480p' }, { value: '360', label: '360p' }, { value: 'custom', label: 'Custom' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 1280, min: 0, step: 2, unit: 'px', showIf: (o) => o.size === 'custom', help: 'Set width or height to 0 to keep the shape.' },
        { id: 'height', label: 'Height', kind: 'number', default: 0, min: 0, step: 2, unit: 'px', showIf: (o) => o.size === 'custom' },
      ],
      help: { summary: "Changes the pixel dimensions of a video, for example 4K down to 1080p. Use it to make a smaller file or to match the resolution a platform or screen asks for.",
        notes: ["The presets set the height (720p is 720 pixels high) and work out the width so the picture keeps its shape.", "With Custom, set one of width or height to 0 to keep the shape. If you enter both and they do not match the original shape, the picture is stretched.", "Choosing a size larger than the original enlarges the video. It does not add detail and makes the file bigger.", "The video is re-encoded, so there is a small quality loss. The file keeps its type if it is MP4, MOV, MKV or WebM; anything else becomes MP4.", "On this device the picture is scaled by the browser and the sound is copied untouched. The backend uses Lanczos resampling, which is a little sharper when shrinking a great deal.", ENGINE_NOTE] },
      run: (ctx) => {
        const isCustom = ctx.opt.size === 'custom';
        const width = isCustom ? Math.round(n(ctx.opt.width, 'a width', 0, 8192)) : 0;
        const height = isCustom ? Math.round(n(ctx.opt.height, 'a height', 0, 8192)) : Number(ctx.opt.size);
        if (!width && !height) throw new Error('Enter a width, a height, or both.');
        return video(ctx, 'Resizing video', 'video-resize', { width, height }, `-${width || 'auto'}x${height || 'auto'}`, (name, probe, caps) => planResize({ width, height }, name, probe, caps));
      } },
    { id: 'video-rotate', name: 'Rotate / flip', usesBackendWhenAvailable: true, live: false, description: 'Turn a video by a quarter or half turn, or mirror it. MP4 and MOV files can be turned instantly by rewriting the rotation flag, with no quality loss. Runs on this device or on the backend.',
      keywords: ['rotate', 'flip', 'mirror', 'sideways', 'upside down'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'rotation', label: 'Change', kind: 'select', default: '90', choices: [{ value: '90', label: 'Rotate 90 degrees clockwise' }, { value: '270', label: 'Rotate 90 degrees anticlockwise' }, { value: '180', label: 'Rotate 180 degrees' }, { value: 'flip-h', label: 'Mirror left to right' }, { value: 'flip-v', label: 'Flip top to bottom' }] },
        { id: 'lossless', label: 'Instant, without re-encoding', kind: 'toggle', default: false, showIf: (o) => ['90', '180', '270'].includes(o.rotation),
          help: 'MP4 and MOV only. Sets the rotation flag that players follow. A few older players and some websites ignore it; leave this off for those.' },
      ],
      help: { summary: "Turns a video that plays sideways or upside down, or mirrors it. Typical use: a phone video that was recorded in the wrong orientation.",
        notes: ["Normally the video is re-encoded with the pixels turned, which works in every player but takes time and loses a little quality.", "\"Instant, without re-encoding\" changes only a note in the file that tells players which way up to show it. It is immediate and lossless, works for MP4 and MOV only, and is not offered for mirroring. On this device it needs no encoder at all, so it works in any browser.", ENGINE_NOTE] },
      run: (ctx) => video(ctx, 'Rotating video', 'video-rotate', { rotation: ctx.opt.rotation, lossless: !!ctx.opt.lossless }, '-rotated', (name, probe, caps) => planRotate({ rotation: String(ctx.opt.rotation), lossless: !!ctx.opt.lossless }, name, probe, caps)) },
    { id: 'video-speed', name: 'Speed', usesBackendWhenAvailable: true, live: false, description: 'Speed a video up or slow it down. Sound keeps its normal pitch: Rubber Band time-stretch on the backend, a simpler method on this device.',
      keywords: ['fast forward', 'slow motion', 'timelapse', 'playback rate'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'speed', label: 'Speed', kind: 'range', default: 2, min: 0.25, max: 4, step: 0.05, unit: 'x', help: "2x plays twice as fast and halves the length. 0.5x is half-speed slow motion." },
        { id: 'audio', label: 'Keep the sound', kind: 'toggle', default: true },
      ],
      help: { summary: "Plays a video faster or slower: a time-lapse from a long recording, or slow motion from a short one. Voices and music keep their normal pitch.",
        notes: ["Slowing down repeats existing frames, so it looks less smooth than true slow motion shot at a high frame rate.", "Sound stretched by a large amount (below 0.5x or above 2x) starts to sound artificial. Turn \"Keep the sound\" off to drop it.", "The video is re-encoded.", "On this device the sound is stretched with WSOLA, which keeps the pitch but can sound grainy on music and at large changes; the backend uses Rubber Band, which is cleaner. For music, choose the backend or turn the sound off. On this device a video over 45 minutes with sound is sent to the backend, because the whole soundtrack has to be held in memory.", "When speeding up on this device, frames are dropped so the result plays at the original frame rate.", ENGINE_NOTE] },
      run: (ctx) => video(ctx, 'Changing speed', 'video-speed', { speed: ctx.opt.speed, keep_audio: !!ctx.opt.audio }, `-${ctx.opt.speed}x`, (name, probe, caps) => planSpeed({ speed: Number(ctx.opt.speed), keepAudio: !!ctx.opt.audio }, name, probe, caps)) },
    { id: 'mute-video', name: 'Remove sound', usesBackendWhenAvailable: true, live: false, description: 'Drop the audio track. The picture is copied untouched, so this is quick and lossless. Runs on this device in any browser, or on the backend.',
      keywords: ['mute', 'silent', 'remove audio', 'no sound'], inputs: eitherIn, options: [engineOpt],
      help: { summary: "Removes all sound from a video and leaves the picture exactly as it was. Use it before sharing a clip with unwanted background noise or conversation.", notes: ["The picture is copied, not re-encoded, so it is fast and loses no quality. Every audio track is removed.", "On this device this needs no encoder, so it works in every browser and with the backend offline, for MP4, MOV, MKV and WebM files.", ENGINE_NOTE] },
      run: (ctx) => video(ctx, 'Removing sound', 'mute-video', {}, '-muted', (name, probe) => planMute(name, probe)) },
    { id: 'extract-audio', name: 'Extract audio', usesBackendWhenAvailable: true, live: false, description: 'Save the soundtrack of a video as an audio file. "Original" copies the track without re-encoding, so nothing is lost. Copying, M4A, Opus, FLAC and WAV can be made on this device; MP3 and OGG Vorbis are made by the backend.',
      keywords: ['video to mp3', 'soundtrack', 'rip audio', 'mp4 to mp3'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'format', label: 'Save as', kind: 'select', default: 'mp3', choices: [{ value: 'copy', label: 'Original track, no re-encode (lossless)' }, { value: 'mp3', label: 'MP3' }, { value: 'm4a', label: 'M4A (AAC)' }, { value: 'opus', label: 'Opus' },
          { value: 'ogg', label: 'OGG Vorbis' }, { value: 'flac', label: 'FLAC (lossless)' }, { value: 'wav', label: 'WAV (lossless)' }] },
        { id: 'quality', label: 'Bitrate / quality', kind: 'select', default: '192', showIf: (o) => !['wav', 'flac', 'copy'].includes(o.format), choices: QUALITIES },
        { id: 'track', label: 'Audio track', kind: 'select', default: '1', choices: [1, 2, 3, 4, 5, 6].map((k) => ({ value: String(k), label: `Track ${k}` })), help: "Most videos have one soundtrack. Films and screen recordings may have more, for example other languages or a separate microphone track. The Inspector lists them." },
      ],
      help: { summary: "Saves the sound of a video as an audio file, for example the music from a concert clip or the speech from a recorded meeting.",
        notes: ["\"Original track, no re-encode\" copies the sound exactly as it is stored, with no quality loss. The file type follows what the video contains, usually M4A for MP4 and MOV files.", "The other choices re-encode the sound. Bitrate is the amount of data per second of sound: 192 kbps MP3 is fine for most uses. FLAC and WAV keep everything but are much larger, and cannot restore quality the video never had.",
          "On this device: \"Original track\" works in every browser. M4A (AAC), Opus and FLAC need the browser to have that encoder; WAV always works. MP3 has no freely licensed encoder for browsers and OGG Vorbis has no browser encoder, so those two are always made by the backend (ffmpeg). Automatic sends them there and says so.", ENGINE_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const copy = o.format === 'copy', track = Number(o.track) || 1, enc = encodeParams(o);
        const r = await route(ctx, f, (probe, caps) => planExtractAudio({ format: String(o.format), bitrate: enc.bitrate, track, ...(o.format === 'wav' || o.format === 'flac' ? { bitDepth: enc.bit_depth === 24 ? 24 : 16 } : {}) }, probe, caps));
        if (r.choice.engine === 'device') {
          const d = await onDevice(ctx, 'Extracting audio', f, r);
          return { kind: 'multi', parts: [{ title: 'Audio', output: { kind: 'media', type: 'audio', blob: d.blob, filename: rename(f.name, '', copy ? d.ext : extOf(o.format)) } },
            details(r.choice, d.notes, [{ label: 'Result', value: d.audioEncoded ? `Encoded as ${ACODEC_NAME[d.acodec ?? ''] ?? d.acodec}` : `Copied without re-encoding (${ACODEC_NAME[d.acodec ?? ''] ?? d.acodec})` }])] };
        }
        const { blob, status } = await backendJob(ctx, r.choice, 'Extracting audio', 'extract-audio', { file: f }, { ...(copy ? { format: 'copy' } : enc), track });
        const ext = copy ? (status.filename?.split('.').pop() ?? 'm4a') : extOf(o.format);
        return { kind: 'multi', parts: [{ title: 'Audio', output: { kind: 'media', type: 'audio', blob, filename: rename(f.name, '', ext) } }, details(r.choice)] };
      } },
    { id: 'video-to-gif', name: 'Video to GIF', usesBackendWhenAvailable: true, live: false,
      description: 'Turn a clip into an animated GIF, WebP or APNG. GIFs get a colour palette built from the clip itself, with a choice of dithering. GIF and animated WebP can be made on this device; the backend (ffmpeg) adds APNG and a size estimate before the full encode.',
      keywords: ['gif', 'animated', 'meme', 'mp4 to gif', 'webp', 'apng', 'dither', 'palette'], inputs: eitherIn,
      options: [
        engineOpt,
        { id: 'format', label: 'Save as', kind: 'select', default: 'gif', choices: [{ value: 'gif', label: 'GIF (works everywhere)' }, { value: 'webp', label: 'Animated WebP (much smaller, full colour)' }, { value: 'apng', label: 'APNG (lossless, large)' }] },
        { id: 'start', label: 'Start', kind: 'number', default: 0, min: 0, step: 0.1, unit: 's' },
        { id: 'end', label: 'End', kind: 'number', default: 5, min: 0, step: 0.1, unit: 's', help: '0 runs to the end of the video. Animations get large quickly.' },
        { id: 'fps', label: 'Frame rate', kind: 'range', default: 12, min: 2, max: 50, step: 1, unit: ' fps', help: 'GIF timing is in hundredths of a second, so 10, 12.5, 20, 25 and 50 fps play most evenly.' },
        { id: 'width', label: 'Width', kind: 'number', default: 480, min: 0, max: 4000, step: 10, unit: 'px', help: '0 keeps the original width. The video is never enlarged.' },
        { id: 'loops', label: 'Play', kind: 'select', default: '0', choices: [{ value: '0', label: 'Forever' }, { value: '1', label: 'Once' }, { value: '2', label: 'Twice' }, { value: '3', label: '3 times' }, { value: '5', label: '5 times' }, { value: '10', label: '10 times' }] },
        { id: 'colors', label: 'Colours', kind: 'select', default: '256', showIf: (o) => o.format === 'gif', choices: ['256', '128', '64', '32', '16', '8'].map((v) => ({ value: v, label: v })), help: 'Fewer colours make a smaller file.' },
        { id: 'dither', label: 'Dithering', kind: 'select', default: 'sierra2_4a', showIf: (o) => o.format === 'gif', help: 'How missing colours are faked. Bayer compresses best; error diffusion looks smoothest; none is smallest and suits flat graphics.',
          choices: [{ value: 'sierra2_4a', label: 'Sierra (smooth, default)' }, { value: 'floyd_steinberg', label: 'Floyd-Steinberg (smoothest)' }, { value: 'bayer', label: 'Bayer pattern (smaller file)' }, { value: 'none', label: 'None (flat graphics, smallest)' }] },
        { id: 'bayer', label: 'Bayer pattern strength', kind: 'range', default: 3, min: 0, max: 5, step: 1, showIf: (o) => o.format === 'gif' && o.dither === 'bayer', help: 'Lower shows a stronger pattern with less banding.' },
        { id: 'palette', label: 'Palette', kind: 'select', default: 'diff', showIf: (o) => o.format === 'gif',
          choices: [{ value: 'diff', label: 'One palette, tuned to what moves' }, { value: 'full', label: 'One palette, whole picture' }, { value: 'single', label: 'New palette every frame (best colour, larger)' }], help: "A GIF can show only 256 colours at once; the palette is the set chosen. \"Tuned to what moves\" suits screen recordings with a still background; \"whole picture\" suits footage where everything moves." },
        { id: 'quality', label: 'WebP quality', kind: 'range', default: 75, min: 10, max: 100, step: 5, showIf: (o) => o.format === 'webp' && !o.lossless },
        { id: 'lossless', label: 'Lossless WebP', kind: 'toggle', default: false, showIf: (o) => o.format === 'webp' },
        { id: 'speed', label: 'Speed', kind: 'range', default: 1, min: 0.25, max: 4, step: 0.25, unit: 'x' },
        { id: 'reverse', label: 'Play backwards', kind: 'toggle', default: false },
      ],
      help: { summary: "Turns part of a video into an animated image that plays by itself with no sound, for chat messages, documentation and bug reports. GIF works everywhere; animated WebP is much smaller and sharper where it is supported.",
        steps: ["Add a video file.", "Set Start and End in seconds to choose the part to use. Keep it short.", "Set the width and frame rate. These two have the largest effect on file size.", "Press Run, then check the size on the Details tab."],
        notes: ["GIF is an old format limited to 256 colours per frame, and its files are large: a 5 second clip at 480 pixels wide is often several MB. If the result is too big, reduce the width, frame rate, length or number of colours, or switch to WebP.", "Dithering mixes dots of the available colours to imitate the missing ones. It hides banding in gradients but makes the file larger.", "APNG is an animated PNG with full colour and no loss. It is saved with a .png extension and is the largest of the three.", "Sound is never included. The clip is limited to 10 minutes.",
          "On this device: the frames are decoded by the browser (WebCodecs) and the GIF is built in script, with the same colour count, dithering and looping choices. \"Tuned to what moves\" and \"whole picture\" both give one palette for the whole clip here. Animated WebP is built from WebP stills the browser encodes, so it needs a browser that can encode WebP, and each frame is a whole picture, which makes the file larger than ffmpeg's. APNG, and animations of more than 2,000 frames, always use the backend.", ENGINE_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const start = n(o.start, 'a start time', 0, 1e6), end = n(o.end, 'an end time', 0, 1e6);
        if (end && end <= start) throw new Error('End must be later than start. Use 0 to run to the end of the video.');
        if (end && end - start > 600) throw new Error('Animations are limited to 10 minutes.');
        const width = Math.round(n(o.width, 'a width', 0, 4000)), fps = Number(o.fps) || 12, speed = Number(o.speed) || 1;
        const big = (bytes: number) => (bytes > 8 * 1024 * 1024 ? 'Large for sharing. Try a smaller width, a lower frame rate, fewer colours, or WebP.' : undefined);
        const pref = enginePref(o);
        let choice = chooseEngine('backend', { ok: true }, f.size);
        if (pref !== 'backend') {
          const [probe, webp] = await Promise.all([probeMedia(f), o.format === 'webp' ? canEncodeWebpStills() : Promise.resolve(true)]);
          choice = chooseEngine(pref, animationVerdict({ format: String(o.format), frames: probe ? animationFrames({ start, end, duration: probe.duration, fps, speed }) : 0 }, probe, webp), f.size);
          if (choice.engine === 'device') {
            if (start >= probe!.duration) throw new Error('Start is past the end of the video.');
            // An End past the end of a short clip (the default is 5 s) runs to the end, as the backend (ffmpeg) does.
            const pastEnd = !!end && end > probe!.duration + 0.05;
            const notes = pastEnd ? [`End (${end} s) is after the end of the video (${+probe!.duration.toFixed(2)} s), so the animation runs to the end.`] : [];
            const d = await deviceWithToast(ctx, `Making ${String(o.format).toUpperCase()}`, (run) => animateOnDevice(f, { format: o.format === 'webp' ? 'webp' : 'gif', start, end: end && !pastEnd ? end : probe!.duration, fps, width, plays: Number(o.loops) || 0, colors: Number(o.colors) || 256,
              dither: o.dither, bayerScale: Number(o.bayer) || 0, palette: o.palette, quality: Number(o.quality) || 75, lossless: !!o.lossless, speed, reverse: !!o.reverse }, run));
            return { kind: 'multi', parts: [
              { title: 'Animation', output: { kind: 'image', blob: d.blob, filename: rename(f.name, '', String(o.format)) } },
              details(choice, notes, [{ label: 'Size', value: formatBytes(d.blob.size), hint: big(d.blob.size) }, { label: 'Frames', value: String(d.frames) }, { label: 'Length', value: `${+d.length.toFixed(2)} s` }, { label: 'Picture', value: `${d.width} x ${d.height}` }]),
            ] };
          }
        }
        const { blob, status } = await backendJob(ctx, choice, `Making ${String(o.format).toUpperCase()}`, 'video-to-gif', { file: f }, { format: o.format, start, duration: end ? end - start : 0, fps: o.fps,
          width, loop_count: Number(o.loops) || 0, colors: Number(o.colors) || 256, dither: o.dither, bayer_scale: o.bayer, palette: o.palette,
          quality: o.quality, lossless: !!o.lossless, speed: o.speed, reverse: !!o.reverse });
        const x = status.extra ?? {};
        const rows: KvRow[] = [{ label: 'Size', value: formatBytes(blob.size), hint: big(blob.size) }];
        if (x.estimated_bytes) rows.push({ label: 'Estimated before encoding', value: `about ${formatBytes(x.estimated_bytes)}`, hint: 'From a one-second sample' });
        if (x.frames) rows.push({ label: 'Frames', value: String(x.frames) });
        if (x.length) rows.push({ label: 'Length', value: `${x.length} s` });
        return { kind: 'multi', parts: [
          { title: 'Animation', output: { kind: 'image', blob, filename: rename(f.name, '', o.format === 'apng' ? 'png' : String(o.format)) } },
          details(choice, [], rows),
        ] };
      } },
    { id: 'gif-maker-media', name: 'Images to GIF', runsOn: 'backend', description: 'Build an animated GIF, WebP or APNG from still images, in the order listed.',
      keywords: ['gif maker', 'animation', 'slideshow', 'frames to gif', 'stop motion', 'webp'],
      inputs: [{ id: 'files', kind: 'file', label: 'Images', accept: 'image/*', multiple: true, hint: 'Add two or more images. The first one sets the shape; the others are fitted inside it.' }],
      options: [
        { id: 'format', label: 'Save as', kind: 'select', default: 'gif', choices: [{ value: 'gif', label: 'GIF' }, { value: 'webp', label: 'Animated WebP' }, { value: 'apng', label: 'APNG' }] },
        { id: 'delay', label: 'Time per image', kind: 'number', default: 500, min: 20, max: 10000, step: 10, unit: 'ms' },
        { id: 'width', label: 'Width', kind: 'number', default: 480, min: 16, max: 4000, step: 10, unit: 'px' },
        { id: 'background', label: 'Fill behind smaller images', kind: 'select', default: 'white', choices: [{ value: 'white', label: 'White' }, { value: 'black', label: 'Black' }] },
        { id: 'loop', label: 'Loop forever', kind: 'toggle', default: true },
      ],
      help: { summary: "Builds an animation from a set of still pictures, shown one after another like a slideshow or flip book. Use it for stop-motion, step-by-step screenshots or a simple product slideshow.",
        steps: ["Add two or more images. They play in the order listed.", "Set how long each image stays on screen and the width of the result.", "Press Run."],
        notes: ["The first image sets the shape of the animation. Images of a different shape are fitted inside it, with white or black filling the spare space.", "Every image is shown for the same time. Up to 300 images.", "GIF is limited to 256 colours, so photographs lose some colour; WebP and APNG keep full colour. APNG is saved with a .png extension.", "The images are uploaded to the Devvy backend, which runs ffmpeg. If the backend is not running nothing is produced."] },
      run: async (ctx) => {
        const files = manyFiles(ctx, 'files', 2);
        if (files.length > 300) throw new Error('Use 300 images or fewer.');
        const fmt = String(ctx.opt.format);
        const { blob } = await job(ctx, 'Building animation', 'images-to-gif', { files }, { format: fmt, delay_ms: Math.round(n(ctx.opt.delay, 'a time per image', 20, 10000)),
          width: Math.round(n(ctx.opt.width, 'a width', 16, 4000)), background: ctx.opt.background, loop: !!ctx.opt.loop });
        return { kind: 'image', blob, filename: `animation.${fmt === 'apng' ? 'png' : fmt}` };
      } },
    { id: 'video-frames', name: 'Extract frames', runsOn: 'backend', description: 'Save a still image every so many seconds.',
      keywords: ['frames', 'stills', 'screenshots', 'snapshot', 'video to images'], inputs: videoIn,
      options: [
        { id: 'interval', label: 'One image every', kind: 'number', default: 1, min: 0.04, max: 3600, step: 0.5, unit: 's', help: 'Up to 500 images per run.' },
        { ...imageFormat, choices: [{ value: 'jpg', label: 'JPEG (smaller)' }, { value: 'png', label: 'PNG (lossless)' }, { value: 'webp', label: 'WebP' }] } as OptionSpec,
        { id: 'width', label: 'Width', kind: 'number', default: 0, min: 0, max: 8192, step: 10, unit: 'px', help: '0 keeps the original size.' },
      ],
      help: { summary: "Saves still pictures from a video at a regular interval, for example one every second. Use it to pull screenshots from a recording or to collect images from footage.",
        notes: ["A run produces at most 500 images. For a long video, use a longer interval: one image per second of a 10 minute video is already 600.", "An interval of 0.04 s is every frame of a 25 fps video.", "JPEG is smallest, PNG keeps every pixel exactly and is several times larger, WebP is in between.", "For one overview picture of the whole video, use Thumbnails instead.", UP_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const { blob } = await job(ctx, 'Saving frames', 'video-frames', { file: f }, { interval: n(ctx.opt.interval, 'an interval', 0.04, 3600), format: ctx.opt.format, width: Math.round(n(ctx.opt.width, 'a width', 0, 8192)) });
        return unzipImages(blob, rename(f.name, '', ''));
      } },
    { id: 'video-thumbnails', name: 'Thumbnails', runsOn: 'backend', description: 'Evenly spaced frames from the whole video, as one contact sheet or as separate images.',
      keywords: ['contact sheet', 'preview grid', 'storyboard', 'thumbnail', 'poster'], inputs: videoIn,
      options: [
        { id: 'layout', label: 'Result', kind: 'select', default: 'grid', choices: [{ value: 'grid', label: 'One contact sheet' }, { value: 'frames', label: 'Separate images' }] },
        { id: 'columns', label: 'Columns', kind: 'range', default: 4, min: 1, max: 10, showIf: (o) => o.layout !== 'frames' },
        { id: 'rows', label: 'Rows', kind: 'range', default: 3, min: 1, max: 10, showIf: (o) => o.layout !== 'frames' },
        { id: 'count', label: 'Number of images', kind: 'range', default: 12, min: 1, max: 60, showIf: (o) => o.layout === 'frames' },
        { id: 'width', label: 'Width of each thumbnail', kind: 'number', default: 320, min: 32, max: 1920, step: 10, unit: 'px' },
        imageFormat,
      ],
      help: { summary: "Takes frames spread evenly across the whole video and gives them as one contact sheet (a grid of small pictures in a single image) or as separate images. Use it to preview what is in a video without playing it, or to pick a cover image.",
        notes: ["A contact sheet contains columns times rows pictures: the default 4 by 3 gives 12.", "The pictures are taken at equal spacing through the video, not at scene changes, so a short scene can be missed.", UP_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const { blob } = await job(ctx, 'Reading frames', 'video-thumbnails', { file: f }, { layout: o.layout, columns: o.columns, rows: o.rows, count: o.count, width: Math.round(n(o.width, 'a width', 32, 1920)), format: o.format });
        return o.layout === 'frames' ? unzipImages(blob, rename(f.name, '', '')) : { kind: 'image', blob, filename: rename(f.name, '-contact-sheet', String(o.format)) };
      } },
    { id: 'video-inspector', name: 'Inspector', runsOn: 'backend', description: 'Container, codecs, resolution, frame rate, bitrates, tags and chapters of any video or audio file, read by ffprobe. Optionally measures loudness (EBU R128).',
      keywords: ['metadata', 'ffprobe', 'codec', 'resolution', 'bitrate', 'media info', 'mediainfo'],
      inputs: [{ id: 'file', kind: 'file', label: 'Media file', accept: 'video/*,audio/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.ts', hint: 'Any video or audio file.' }],
      options: [{ id: 'loudness', label: 'Measure loudness', kind: 'toggle', default: false, help: 'Integrated LUFS, true peak and loudness range of the first audio track. Takes a little longer on long files.' }],
      help: { summary: "Shows the technical details of a video or audio file: file type, length, resolution, frame rate, how the picture and sound are compressed, data rates, tags and chapters. Use it to find out why a file will not play somewhere, or to check an export.",
        notes: ["Terms: the container is the file wrapper (MP4, MKV). A codec is the method used to compress the picture or sound (H.264, AAC). Bitrate is the amount of data per second; higher generally means better quality and a larger file. A stream is one track inside the file: a picture, a soundtrack or subtitles.", "The Streams tab lists every track with its number, which is what the track options in Convert format and Extract audio refer to.", "Tags can include the recording date, device model and GPS position. Check them before sharing a file; Convert format can remove them.", "With \"Measure loudness\" on, a Loudness tab is added. LUFS is the unit for how loud something sounds; most streaming services play at about -14 LUFS.", "The file is uploaded to the Devvy backend and read by ffprobe; it is not changed. If the backend is not running there is no result. For audio files, the Inspector on the Audio Analyser screen still gives levels and loudness on this device."] },
      run: async (ctx) => {
        const f = oneFile(ctx);
        const form = new FormData();
        form.append('file', f);
        if (ctx.opt.loudness) form.append('loudness', 'true');
        const info = await ctx.api.form<ProbeInfo & { loudness?: { integrated_lufs: number | null; range_lu: number | null; true_peak_dbtp: number | null } | null }>(`${MEDIA}/inspect`, form, ctx.signal);
        const { loudness, ...probe } = info;
        const out = probeOutput(probe, f.name);
        if (loudness && out.kind === 'multi') out.parts.splice(1, 0, { title: 'Loudness', output: { kind: 'kv', hero: true, rows: loudnessKv({ integrated: loudness.integrated_lufs, range: loudness.range_lu, truePeak: loudness.true_peak_dbtp }, 'ffmpeg ebur128 (EBU R128)') } });
        return out;
      } },
  ],
});
