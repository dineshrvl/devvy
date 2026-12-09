// Run functions of video.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type OptValues, type Output, type RunContext } from '~/core/types';
import { manyFiles, num, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { api as sharedApi } from '~/platform/api';
import { animateOnDevice, canEncodeWebpStills } from './_animate';
import { deviceCaps, probeMedia } from './_device';
import { ACODEC_NAME, animationFrames, animationVerdict, chooseEngine, correctedBitrate, engineRows, missedTarget, planCompress, planConvert, planExtractAudio, planResize, sizeMiss, VCODEC_NAME, type Choice, type DeviceCaps, type DeviceJob, type MediaProbe, type Plan } from './_engine';
import { encodeParams, extOf } from './_formats';
import { capabilities, MEDIA, type Capabilities, type JobInput } from './_jobs';
import { loudnessKv } from './audio-analyse';
import { probeOutput, type ProbeInfo } from './_probe';
import { deviceWithToast, jobWithToast } from './_progress';
import { backendJob, enginePref, route } from './_route';
import { outExt, onDevice, ALL_CODECS, codecChoices, applyCapabilities, applyDeviceCaps, CONVERT_PRESETS } from './video';

const job = (ctx: RunContext, title: string, op: string, input: JobInput, params: Record<string, unknown>) => jobWithToast(ctx, title, op, input, params);
const details = (choice: Choice, notes: string[] = [], rows: KvRow[] = []): { title: string; output: Output } => ({ title: 'Details', output: { kind: 'kv', rows: [...rows, ...engineRows(choice, notes)] } });

/** A single edit that keeps the file a video: on this device when it can, otherwise as a backend job. */
export async function video(ctx: RunContext, title: string, op: string, params: Record<string, unknown>, suffix: string, plan: (name: string, probe: MediaProbe | null, caps: DeviceCaps) => Plan): Promise<Output> {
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
/** A plain-language label for a CRF value on the x264 scale. */
export function qualityLabel(crf: number): string {
  return crf <= 18 ? 'Visually lossless' : crf <= 21 ? 'Very high' : crf <= 24 ? 'High' : crf <= 27 ? 'Good' : crf <= 30 ? 'Balanced' : crf <= 33 ? 'Low' : crf <= 38 ? 'Very low' : 'Rough';
}
export const crfOf = (o: OptValues) => (o.level === 'custom' ? Math.round(Number(o.crf)) : Number(o.level));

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

/** The parameters sent for a conversion, from the preset and the options that apply to it. */
export function convertParams(o: OptValues): Record<string, unknown> {
  const base = { audio_track: o.audio === 'first' ? 'first' : o.audio, subtitles: o.subs, metadata: o.metadata, preset: o.effort, hardware: !!o.hardware };
  if (o.preset === 'custom') return { ...base, format: o.format, codec: o.codec, audio_codec: o.acodec, quality: o.quality, max_height: Number(o.height) || 0, fps: Number(o.fps) || 0, audio_kbps: Number(o.akbps) || 160 };
  if (o.preset === 'remux') return { ...base, ...CONVERT_PRESETS.remux.params, format: o.format };
  return { ...base, ...CONVERT_PRESETS[o.preset]?.params };
}

export async function runVideoConverter(ctx: RunContext): Promise<Output> {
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
}

export async function runVideoCompress(ctx: RunContext): Promise<Output> {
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
}

export function runVideoResize(ctx: RunContext): Output | Promise<Output> {
  const isCustom = ctx.opt.size === 'custom';
  const width = isCustom ? Math.round(n(ctx.opt.width, 'a width', 0, 8192)) : 0;
  const height = isCustom ? Math.round(n(ctx.opt.height, 'a height', 0, 8192)) : Number(ctx.opt.size);
  if (!width && !height) throw new Error('Enter a width, a height, or both.');
  return video(ctx, 'Resizing video', 'video-resize', { width, height }, `-${width || 'auto'}x${height || 'auto'}`, (name, probe, caps) => planResize({ width, height }, name, probe, caps));
}

export async function runExtractAudio(ctx: RunContext): Promise<Output> {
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
}

export async function runVideoToGif(ctx: RunContext): Promise<Output> {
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
}

export async function runGifMakerMedia(ctx: RunContext): Promise<Output> {
  const files = manyFiles(ctx, 'files', 2);
  if (files.length > 300) throw new Error('Use 300 images or fewer.');
  const fmt = String(ctx.opt.format);
  const { blob } = await job(ctx, 'Building animation', 'images-to-gif', { files }, { format: fmt, delay_ms: Math.round(n(ctx.opt.delay, 'a time per image', 20, 10000)),
    width: Math.round(n(ctx.opt.width, 'a width', 16, 4000)), background: ctx.opt.background, loop: !!ctx.opt.loop });
  return { kind: 'image', blob, filename: `animation.${fmt === 'apng' ? 'png' : fmt}` };
}

export async function runVideoFrames(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const { blob } = await job(ctx, 'Saving frames', 'video-frames', { file: f }, { interval: n(ctx.opt.interval, 'an interval', 0.04, 3600), format: ctx.opt.format, width: Math.round(n(ctx.opt.width, 'a width', 0, 8192)) });
  return unzipImages(blob, rename(f.name, '', ''));
}

export async function runVideoThumbnails(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx), o = ctx.opt;
  const { blob } = await job(ctx, 'Reading frames', 'video-thumbnails', { file: f }, { layout: o.layout, columns: o.columns, rows: o.rows, count: o.count, width: Math.round(n(o.width, 'a width', 32, 1920)), format: o.format });
  return o.layout === 'frames' ? unzipImages(blob, rename(f.name, '', '')) : { kind: 'image', blob, filename: rename(f.name, '-contact-sheet', String(o.format)) };
}

export async function runVideoInspector(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const form = new FormData();
  form.append('file', f);
  if (ctx.opt.loudness) form.append('loudness', 'true');
  const info = await ctx.api.form<ProbeInfo & { loudness?: { integrated_lufs: number | null; range_lu: number | null; true_peak_dbtp: number | null } | null }>(`${MEDIA}/inspect`, form, ctx.signal);
  const { loudness, ...probe } = info;
  const out = probeOutput(probe, f.name);
  if (loudness && out.kind === 'multi') out.parts.splice(1, 0, { title: 'Loudness', output: { kind: 'kv', hero: true, rows: loudnessKv({ integrated: loudness.integrated_lufs, range: loudness.range_lu, truePeak: loudness.true_peak_dbtp }, 'ffmpeg ebur128 (EBU R128)') } });
  return out;
}
