/** Turn ffprobe's JSON into rows a person can read. Pure, so it is unit-tested. */
import type { KvRow, Output } from '~/core/types';
import { formatBytes } from '~/lib/util';

export interface ProbeStream { index?: number; codec_type?: string; codec_name?: string; codec_long_name?: string; profile?: string; width?: number; height?: number;
  pix_fmt?: string; r_frame_rate?: string; avg_frame_rate?: string; sample_rate?: string; channels?: number; channel_layout?: string; bit_rate?: string;
  duration?: string; nb_frames?: string; display_aspect_ratio?: string; bits_per_raw_sample?: string; tags?: Record<string, string>; side_data_list?: { rotation?: number }[] }
export interface ProbeInfo { format?: { format_name?: string; format_long_name?: string; duration?: string; size?: string; bit_rate?: string; tags?: Record<string, string> };
  streams?: ProbeStream[]; chapters?: { start_time?: string; end_time?: string; tags?: Record<string, string> }[] }

/** "30000/1001" -> 29.97 */
export function rate(text?: string): number {
  if (!text) return 0;
  const [a, b] = text.split('/').map(Number);
  const v = b ? a / b : a;
  return isFinite(v) && v > 0 ? v : 0;
}

export function duration(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '-';
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec - h * 3600 - m * 60;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

export const kbps = (bits?: string | number): string => {
  const n = Number(bits);
  return isFinite(n) && n > 0 ? (n >= 1e6 ? `${(n / 1e6).toFixed(2)} Mbps` : `${Math.round(n / 1000)} kbps`) : '-';
};

const fps = (s: ProbeStream) => { const v = rate(s.avg_frame_rate) || rate(s.r_frame_rate); return v ? `${+v.toFixed(3)} fps` : '-'; };
const rotation = (s: ProbeStream) => (s.side_data_list ?? []).map((d) => Number(d.rotation)).find((r) => isFinite(r) && r !== 0) ?? 0;

export function summaryRows(info: ProbeInfo, fileName?: string): KvRow[] {
  const f = info.format ?? {}, streams = info.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video'), audio = streams.find((s) => s.codec_type === 'audio');
  const rows: KvRow[] = [{ label: 'Duration', value: duration(Number(f.duration)), hint: f.duration ? `${Number(f.duration).toFixed(3)} seconds` : undefined }];
  if (fileName) rows.push({ label: 'File', value: fileName });
  rows.push(
    { label: 'Container', value: f.format_long_name || f.format_name || '-', hint: f.format_long_name ? f.format_name : undefined },
    { label: 'Size', value: f.size ? formatBytes(Number(f.size)) : '-' },
    { label: 'Overall bitrate', value: kbps(f.bit_rate) },
    { label: 'Streams', value: ['video', 'audio', 'subtitle'].map((t) => [streams.filter((s) => s.codec_type === t).length, t] as const).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ') || '-' },
  );
  if (video) {
    const rot = rotation(video);
    rows.push(
      { label: 'Video codec', value: [video.codec_name, video.profile].filter(Boolean).join(' / ') || '-', hint: video.codec_long_name },
      { label: 'Resolution', value: `${video.width ?? '?'} x ${video.height ?? '?'}`, hint: [video.display_aspect_ratio && `Aspect ${video.display_aspect_ratio}`, rot && `Rotated ${rot} degrees`].filter(Boolean).join(', ') || undefined },
      { label: 'Frame rate', value: fps(video) },
      { label: 'Pixel format', value: video.pix_fmt ?? '-' },
      { label: 'Video bitrate', value: kbps(video.bit_rate) },
    );
    if (video.nb_frames) rows.push({ label: 'Frames', value: Number(video.nb_frames).toLocaleString('en-US') });
  }
  if (audio) {
    rows.push(
      { label: 'Audio codec', value: [audio.codec_name, audio.profile].filter(Boolean).join(' / ') || '-', hint: audio.codec_long_name },
      { label: 'Sample rate', value: audio.sample_rate ? `${Number(audio.sample_rate).toLocaleString('en-US')} Hz` : '-' },
      { label: 'Channels', value: [audio.channels, audio.channel_layout && `(${audio.channel_layout})`].filter(Boolean).join(' ') || '-' },
      { label: 'Audio bitrate', value: kbps(audio.bit_rate) },
    );
  }
  return rows;
}

export function streamTable(info: ProbeInfo): { columns: string[]; rows: (string | number)[][] } {
  return { columns: ['#', 'Type', 'Codec', 'Details', 'Bitrate', 'Duration', 'Language'],
    rows: (info.streams ?? []).map((s, i) => [
      s.index ?? i, s.codec_type ?? '-', [s.codec_name, s.profile].filter(Boolean).join(' / ') || '-',
      s.codec_type === 'video' ? [`${s.width}x${s.height}`, fps(s), s.pix_fmt].filter(Boolean).join(', ')
        : s.codec_type === 'audio' ? [s.sample_rate && `${s.sample_rate} Hz`, s.channel_layout || (s.channels && `${s.channels} ch`)].filter(Boolean).join(', ') : '',
      kbps(s.bit_rate), s.duration ? duration(Number(s.duration)) : '-', s.tags?.language ?? '',
    ]) };
}

export function tagRows(info: ProbeInfo): KvRow[] {
  const rows: KvRow[] = Object.entries(info.format?.tags ?? {}).map(([label, value]) => ({ label, value: String(value) }));
  (info.streams ?? []).forEach((s, i) => Object.entries(s.tags ?? {}).forEach(([k, v]) => rows.push({ label: `Stream ${s.index ?? i}: ${k}`, value: String(v) })));
  (info.chapters ?? []).forEach((c, i) => rows.push({ label: `Chapter ${i + 1}`, value: `${duration(Number(c.start_time))} to ${duration(Number(c.end_time))}${c.tags?.title ? `  ${c.tags.title}` : ''}` }));
  return rows;
}

export function probeOutput(info: ProbeInfo, fileName?: string): Output {
  const parts: { title: string; output: Output }[] = [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: summaryRows(info, fileName) } },
    { title: 'Streams', output: { kind: 'table', ...streamTable(info), filename: 'streams.csv' } },
  ];
  const tags = tagRows(info);
  if (tags.length) parts.push({ title: 'Tags', output: { kind: 'kv', rows: tags } });
  parts.push({ title: 'Raw ffprobe', output: { kind: 'code', language: 'json', value: JSON.stringify(info, null, 2), filename: 'ffprobe.json' } });
  return { kind: 'multi', parts };
}
