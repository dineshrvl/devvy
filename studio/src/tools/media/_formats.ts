/** Output format choices shared by every audio tool, and how they map to backend encoder settings. Pure. */
import type { OptionSpec, OptValues } from '~/core/types';

export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.flac,.ogg,.oga,.m4a,.aac,.opus,.aif,.aiff,.wma,.mka';

export const FORMATS: { value: string; label: string; ext: string; lossless: boolean }[] = [
  { value: 'wav', label: 'WAV (lossless, made on this device)', ext: 'wav', lossless: true },
  { value: 'mp3', label: 'MP3 (backend)', ext: 'mp3', lossless: false },
  { value: 'm4a', label: 'M4A (AAC)', ext: 'm4a', lossless: false },
  { value: 'opus', label: 'Opus', ext: 'opus', lossless: false },
  { value: 'ogg', label: 'OGG Vorbis (backend)', ext: 'ogg', lossless: false },
  { value: 'flac', label: 'FLAC (lossless, smaller)', ext: 'flac', lossless: true },
];
export const QUALITIES = [
  { value: 'vbr-best', label: 'VBR, best quality' }, { value: 'vbr-high', label: 'VBR, high quality' }, { value: 'vbr-medium', label: 'VBR, medium (smaller)' },
  ...['320', '256', '192', '160', '128', '96', '64', '48', '32'].map((v) => ({ value: v, label: `${v} kbps` })),
];
const lossy = (o: OptValues) => !['wav', 'flac'].includes(o.format);
/** Bit depths each lossless format can really hold. FLAC has no floating-point format, so float is a WAV choice only. */
export const WAV_DEPTHS = [{ value: '16', label: '16-bit' }, { value: '24', label: '24-bit' }, { value: '32', label: '32-bit float' }];
export const FLAC_DEPTHS = [{ value: '16', label: '16-bit' }, { value: '24', label: '24-bit' }];

/** The "Save as" options. `def` is the format selected at first. */
export function saveOptions(def = 'wav', quality = '192'): OptionSpec[] {
  return [
    { id: 'format', label: 'Save as', kind: 'select', default: def, choices: FORMATS.map(({ value, label }) => ({ value, label })),
      help: 'WAV is written on this device. M4A (AAC), Opus and FLAC are encoded on this device when the browser has the encoder, and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg), because there is no freely licensed MP3 or Vorbis encoder for browsers. When a format cannot be made you get a WAV with a note.' },
    { id: 'quality', label: 'Bitrate / quality', kind: 'select', default: quality, showIf: lossy, choices: QUALITIES,
      help: 'VBR spends bits where the sound needs them (MP3 V0 / V2 / V4, Vorbis q9 / q7 / q5). Opus is always variable; 96 to 128 kbps is transparent for most music.' },
    { id: 'depth', label: 'Bit depth', kind: 'select', default: '16', showIf: (o) => o.format === 'wav', choices: WAV_DEPTHS,
      help: '16-bit is CD quality and opens everywhere. 24-bit keeps more headroom for further editing. 32-bit float keeps the samples exactly as they were computed, including levels above full scale.' },
    { id: 'flacDepth', label: 'Bit depth', kind: 'select', default: '16', showIf: (o) => o.format === 'flac', choices: FLAC_DEPTHS,
      help: 'FLAC stores whole-number samples, 16-bit or 24-bit here. It has no floating-point format, so 32-bit float is offered for WAV only.' },
  ];
}

export const extOf = (format: unknown) => FORMATS.find((f) => f.value === format)?.ext ?? 'wav';
export const labelOf = (format: unknown) => (FORMATS.find((f) => f.value === format)?.label ?? 'WAV').replace(/ \(.*/, '');
/** Bit depth for WAV output. */
export const depthOf = (o: OptValues): 16 | 24 | 32 => (String(o.depth) === '24' ? 24 : String(o.depth) === '32' ? 32 : 16);
/**
 * Bit depth for FLAC output: 16 or 24, from the FLAC option. Callers that only carry one `depth` value (the audio
 * cutter) fall back to it, and must not offer 32 for FLAC; see `depthFor`.
 */
export const flacDepthOf = (o: OptValues): 16 | 24 => (String(o.flacDepth ?? o.depth) === '24' ? 24 : 16);
/** The depth value to keep when the format changes: a WAV-only depth is replaced by the highest depth the new format has. */
export const depthFor = (format: string, depth: string): string => (format === 'flac' && !FLAC_DEPTHS.some((d) => d.value === depth) ? '24' : depth);

const VBR_KBPS: Record<string, number> = { best: 256, high: 192, medium: 128 };
/** Backend encoder settings for the chosen options. VBR choices fall back to a matching bitrate for codecs without a quality scale. */
export function encodeParams(o: OptValues): { format: string; bitrate: number; quality: string; bit_depth: number } {
  const format = FORMATS.some((f) => f.value === o.format) ? String(o.format) : 'wav';
  const q = String(o.quality ?? '192');
  const vbr = q.startsWith('vbr-') ? q.slice(4) : '';
  const scale = vbr && (format === 'mp3' || format === 'ogg');
  const bitrate = vbr ? VBR_KBPS[vbr] ?? 192 : Math.min(format === 'opus' ? 510 : 320, Math.max(format === 'opus' ? 6 : 32, Number(q) || 192));
  return { format, bitrate, quality: scale ? vbr : '', bit_depth: format === 'flac' ? flacDepthOf(o) : depthOf(o) };
}

/** Loudness targets used by the main streaming services and broadcast standards. */
export const LOUDNESS_PRESETS: Record<string, { label: string; lufs: number; peak: number }> = {
  spotify: { label: 'Spotify (-14 LUFS, -1 dBTP)', lufs: -14, peak: -1 },
  youtube: { label: 'YouTube (-14 LUFS, -1 dBTP)', lufs: -14, peak: -1 },
  apple: { label: 'Apple Music (-16 LUFS, -1 dBTP)', lufs: -16, peak: -1 },
  podcast: { label: 'Podcasts, Apple / Spotify (-16 LUFS, -1 dBTP)', lufs: -16, peak: -1 },
  amazon: { label: 'Amazon Music (-14 LUFS, -2 dBTP)', lufs: -14, peak: -2 },
  tidal: { label: 'TIDAL (-14 LUFS, -1 dBTP)', lufs: -14, peak: -1 },
  deezer: { label: 'Deezer (-15 LUFS, -1 dBTP)', lufs: -15, peak: -1 },
  ebu: { label: 'Broadcast, EBU R128 (-23 LUFS, -1 dBTP)', lufs: -23, peak: -1 },
  atsc: { label: 'Broadcast, ATSC A/85 (-24 LKFS, -2 dBTP)', lufs: -24, peak: -2 },
  audiobook: { label: 'Audiobook, ACX (-20 LUFS, -3 dBTP)', lufs: -20, peak: -3 },
};
export function loudnessTarget(o: OptValues): { lufs: number; peak: number } {
  const p = LOUDNESS_PRESETS[String(o.preset)];
  return p ? { lufs: p.lufs, peak: p.peak } : { lufs: Number(o.lufs), peak: Number(o.peak) };
}
