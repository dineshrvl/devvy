/**
 * Checking a video against a platform's limits (_platforms.ts) and planning the fix. Plain data in, plain data out,
 * so it is unit-tested in specs.test.ts; reading the file and running the fix are in social-video.ts.
 */
import { formatBytes } from '~/lib/util';
import type { MediaProbe } from './_engine';
import type { ProbeInfo } from './_probe';
import { rate } from './_probe';
import { AS_OF, type Platform, type Rule } from './_platforms';

/** What the checker needs to know about a video. 0 or null means it could not be read. */
export interface VideoFacts {
  container: string; bytes: number; seconds: number;
  width: number; height: number; fps: number;
  vcodec: string | null; acodec: string | null;
  /** Overall bits per second. */
  bitrate: number;
}

const CODEC_ALIAS: Record<string, string> = { avc: 'h264', avc1: 'h264', h264: 'h264', hevc: 'hevc', h265: 'hevc', hvc1: 'hevc', vp9: 'vp9', vp8: 'vp8', av1: 'av1', prores: 'prores', mpeg4: 'mpeg4', aac: 'aac', opus: 'opus', mp3: 'mp3', vorbis: 'vorbis', flac: 'flac' };
export const normCodec = (c: string | null | undefined): string | null => (c ? CODEC_ALIAS[c.toLowerCase()] ?? c.toLowerCase() : null);
export const CODEC_LABEL: Record<string, string> = { h264: 'H.264', hevc: 'H.265 (HEVC)', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', prores: 'ProRes', mpeg4: 'MPEG-4 Part 2', aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC' };
const codecName = (c: string | null) => (c ? CODEC_LABEL[c] ?? c : 'none');

const EXT_CONTAINER: Record<string, string> = { mp4: 'mp4', m4v: 'mp4', mov: 'mov', qt: 'mov', mkv: 'mkv', webm: 'webm', avi: 'avi', wmv: 'wmv', '3gp': '3gp', '3g2': '3gp', mpg: 'mpeg', mpeg: 'mpeg', ts: 'ts', mts: 'ts', m2ts: 'ts', flv: 'flv' };
/** The file type a platform sees: from the name's extension, else from what the reader found. */
export function containerOf(name: string, found = ''): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (EXT_CONTAINER[ext]) return EXT_CONTAINER[ext];
  const f = found.toLowerCase();
  if (f.includes('webm')) return 'webm';
  if (f.includes('matroska') || f === 'mkv') return 'mkv';
  if (f.includes('mp4') || f.includes('mov')) return f.startsWith('mov') && !f.includes('mp4') ? 'mov' : 'mp4';
  return f || 'unknown';
}

export function factsFromProbe(name: string, p: MediaProbe): VideoFacts {
  const seconds = isFinite(p.duration) && p.duration > 0 ? p.duration : 0;
  return {
    container: containerOf(name, p.container), bytes: p.size, seconds,
    width: p.video?.width ?? 0, height: p.video?.height ?? 0, fps: p.video?.fps ?? 0,
    vcodec: normCodec(p.video?.codec), acodec: normCodec(p.audio?.codec),
    bitrate: seconds ? p.size * 8 / seconds : 0,
  };
}

export function factsFromFfprobe(name: string, info: ProbeInfo, size = 0): VideoFacts {
  const streams = info.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video'), a = streams.find((s) => s.codec_type === 'audio');
  const seconds = Number(info.format?.duration) || Number(v?.duration) || 0;
  const bytes = Number(info.format?.size) || size;
  const turned = Math.abs((v?.side_data_list ?? []).map((d) => Number(d.rotation)).find((r) => isFinite(r) && r !== 0) ?? 0) % 180 === 90;
  return {
    container: containerOf(name, info.format?.format_name), bytes, seconds,
    width: (turned ? v?.height : v?.width) ?? 0, height: (turned ? v?.width : v?.height) ?? 0,
    fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate),
    vcodec: normCodec(v?.codec_name), acodec: normCodec(a?.codec_name),
    bitrate: Number(info.format?.bit_rate) || (seconds ? bytes * 8 / seconds : 0),
  };
}

// ---------------------------------------------------------------- checking

export type Status = 'ok' | 'fail' | 'warn' | 'unknown';
export interface Finding { rule: Rule; status: Status; label: string; actual: string; expected: string }
export interface Report { platform: Platform; verdict: 'ok' | 'fail' | 'warn'; findings: Finding[] }

const LABEL: Record<Rule['kind'], string> = { duration: 'Length', filesize: 'File size', aspect: 'Shape', resolution: 'Resolution', fps: 'Frame rate', bitrate: 'Bitrate', 'bitrate-table': 'Bitrate', container: 'File type', vcodec: 'Video codec', acodec: 'Audio codec' };

/** 75 -> "1:15", 3725 -> "1:02:05". */
export function clock(sec: number): string {
  const s = Math.round(sec), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
const mbps = (b: number) => (b >= 1e6 ? `${+(b / 1e6).toFixed(2)} Mbps` : `${Math.round(b / 1000)} kbps`);
const range = (lo: string | null, hi: string | null) => (lo && hi ? (lo === hi ? lo : `${lo} to ${hi}`) : lo ? `at least ${lo}` : hi ? `at most ${hi}` : 'any');
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** 1920 x 1080 -> "16:9"; odd sizes give a decimal ratio. */
export function shape(w: number, h: number): string {
  if (!w || !h) return '?';
  const g = gcd(w, h), a = w / g, b = h / g;
  return a <= 64 && b <= 64 ? `${a}:${b}` : w >= h ? `${+(w / h).toFixed(2)}:1` : `1:${+(h / w).toFixed(2)}`;
}
/** Close enough to count as the same ratio: video sizes are rounded to even pixels. */
const TOL = 0.01;

/** One rule against the facts. 'fail' for a broken limit, 'warn' for advice not followed, 'unknown' when the fact could not be read. */
export function checkRule(rule: Rule, f: VideoFacts): Finding {
  const bad: Status = rule.level === 'limit' ? 'fail' : 'warn';
  const out = (status: Status, actual: string, expected: string): Finding => ({ rule, status, label: LABEL[rule.kind], actual, expected });
  const within = (v: number, min?: number, max?: number) => (min === undefined || v >= min * (1 - 1e-9)) && (max === undefined || v <= max * (1 + 1e-9));
  switch (rule.kind) {
    case 'duration': {
      const exp = range(rule.min !== undefined ? `${rule.min} s` : null, rule.max !== undefined ? clock(rule.max) : null);
      if (!f.seconds) return out('unknown', 'unknown', exp);
      return out(within(f.seconds, rule.min, rule.max) ? 'ok' : bad, clock(f.seconds), exp);
    }
    case 'filesize': {
      const exp = range(rule.min !== undefined ? formatBytes(rule.min) : null, rule.max !== undefined ? formatBytes(rule.max) : null);
      return out(within(f.bytes, rule.min, rule.max) ? 'ok' : bad, formatBytes(f.bytes), exp);
    }
    case 'aspect': {
      if (!f.width || !f.height) return out('unknown', 'unknown', rule.label);
      const r = f.width / f.height;
      const ok = (rule.min === undefined || r >= rule.min * (1 - TOL)) && (rule.max === undefined || r <= rule.max * (1 + TOL));
      return out(ok ? 'ok' : bad, shape(f.width, f.height), rule.label);
    }
    case 'resolution': {
      const parts: string[] = [];
      if (rule.min) parts.push(`at least ${rule.min[0]} x ${rule.min[1]}`);
      if (rule.maxBoxes) parts.push(`at most ${rule.maxBoxes.map(([w, h]) => `${w} x ${h}`).join(' or ')}`);
      if (rule.minShort) parts.push(`at least ${rule.minShort} px on the short side`);
      if (rule.maxShort) parts.push(`at most ${rule.maxShort}p`);
      const exp = `${parts.join(', ')}${rule.turn ? ' (either way round)' : ''}`;
      if (!f.width || !f.height) return out('unknown', 'unknown', exp);
      return out(resolutionOk(rule, f.width, f.height) ? 'ok' : bad, `${f.width} x ${f.height}`, exp);
    }
    case 'fps': {
      const exp = range(rule.min !== undefined ? `${rule.min} fps` : null, rule.max !== undefined ? `${rule.max} fps` : null);
      if (!f.fps) return out('unknown', 'unknown', exp);
      return out(within(Math.round(f.fps * 100) / 100, rule.min, rule.max) ? 'ok' : bad, `${+f.fps.toFixed(2)} fps`, exp);
    }
    case 'bitrate': {
      const exp = range(rule.min !== undefined ? mbps(rule.min) : null, rule.max !== undefined ? mbps(rule.max) : null);
      if (!f.bitrate) return out('unknown', 'unknown', exp);
      return out(within(f.bitrate, rule.min, rule.max) ? 'ok' : bad, mbps(f.bitrate), exp);
    }
    case 'bitrate-table': {
      const short = Math.min(f.width, f.height);
      const row = rule.table.find(([h]) => short >= h * 0.95);
      if (!row || !f.bitrate) return out('unknown', f.bitrate ? mbps(f.bitrate) : 'unknown', 'see YouTube\'s table');
      const want = f.fps > 40 ? row[2] : row[1];
      return out(f.bitrate >= want * 0.9 ? 'ok' : 'warn', mbps(f.bitrate), `about ${mbps(want)} for ${row[0]}p${f.fps > 40 ? ' at a high frame rate' : ''}`);
    }
    case 'container':
      return out(rule.allow.includes(f.container) ? 'ok' : bad, f.container.toUpperCase(), rule.allow.map((c) => c.toUpperCase()).join(', '));
    case 'vcodec': {
      const exp = rule.allow ? rule.allow.map((c) => codecName(c)).join(' or ') : `not ${(rule.deny ?? []).map((c) => codecName(c)).join(' or ')}`;
      if (!f.vcodec) return out('unknown', 'unknown', exp);
      const ok = (!rule.allow || rule.allow.includes(f.vcodec)) && !(rule.deny ?? []).includes(f.vcodec);
      return out(ok ? 'ok' : bad, codecName(f.vcodec), exp);
    }
    case 'acodec': {
      const exp = rule.allow.map((c) => codecName(c)).join(' or ');
      if (!f.acodec) return out('ok', 'no sound', exp);   // a silent video breaks no audio rule
      return out(rule.allow.includes(f.acodec) ? 'ok' : bad, codecName(f.acodec), exp);
    }
  }
}

export function resolutionOk(rule: Extract<Rule, { kind: 'resolution' }>, w: number, h: number): boolean {
  const short = Math.min(w, h);
  if (rule.minShort && short < rule.minShort) return false;
  if (rule.maxShort && short > rule.maxShort) return false;
  const fitsMin = ([mw, mh]: [number, number]) => w >= mw && h >= mh;
  const fitsBox = ([bw, bh]: [number, number]) => w <= bw && h <= bh;
  const turn = (b: [number, number]): [number, number][] => (rule.turn ? [b, [b[1], b[0]]] : [b]);
  if (rule.min && !turn(rule.min).some(fitsMin)) return false;
  if (rule.maxBoxes && !rule.maxBoxes.flatMap(turn).some(fitsBox)) return false;
  return true;
}

export function checkPlatform(p: Platform, f: VideoFacts): Report {
  const findings = p.rules.map((r) => checkRule(r, f));
  const verdict = findings.some((x) => x.status === 'fail') ? 'fail' : findings.some((x) => x.status === 'warn') ? 'warn' : 'ok';
  return { platform: p, verdict, findings };
}

export const VERDICT_TEXT = { ok: 'Fits', warn: 'Uploads, with advice', fail: 'Will be refused or cut' } as const;

// ---------------------------------------------------------------- fixing

export interface FixPlan {
  /** Settings for the backend's video-fit job. */
  params: { width: number; height: number; fit: string; colour: string; max_seconds: number; fps: number; target_mb: number; max_kbps: number };
  /** What the fix will do, in plain words. */
  steps: string[];
  /** Problems a re-encode cannot solve (too short, too small a file). */
  cannot: string[];
  needed: boolean;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const clampNum = (v: number, lo = -Infinity, hi = Infinity) => Math.min(hi, Math.max(lo, v));

/** A size that keeps the shape inside the platform's limits when it has no fixed canvas (LinkedIn, X). */
function freeCanvas(p: Platform, f: VideoFacts): [number, number] | null {
  let w = f.width, h = f.height;
  if (!w || !h) return null;
  let changed = false;
  for (const r of p.rules) {
    if (r.kind === 'aspect' && r.level === 'limit') {
      const a = clampNum(w / h, r.min, r.max);
      if (Math.abs(a - w / h) > TOL * (w / h)) { changed = true; if (a > w / h) w = h * a; else h = w / a; }
    }
  }
  for (const r of p.rules) {
    if (r.kind !== 'resolution' || r.level !== 'limit') continue;
    if (r.maxBoxes) {
      const boxes = r.maxBoxes.flatMap((b) => (r.turn ? [b, [b[1], b[0]] as [number, number]] : [b]));
      if (!boxes.some(([bw, bh]) => w <= bw && h <= bh)) {
        const k = Math.max(...boxes.map(([bw, bh]) => Math.min(bw / w, bh / h)));
        w *= k; h *= k; changed = true;
      }
    }
    if (r.min) {
      const mins = r.turn ? [r.min, [r.min[1], r.min[0]] as [number, number]] : [r.min];
      if (!mins.some(([mw, mh]) => w >= mw && h >= mh)) {
        const k = Math.min(...mins.map(([mw, mh]) => Math.max(mw / w, mh / h)));
        w *= k; h *= k; changed = true;
      }
    }
  }
  return changed ? [even(Math.floor(w)), even(Math.floor(h))] : null;
}

/**
 * What to change so the video meets everything the platform asks (limits and advice). Shape and resolution go to the
 * platform's canvas (padded, blurred or cropped); length is cut from the end; frame rate is capped; size and bitrate
 * are targeted. A re-encode always writes MP4 with H.264 and AAC, which also settles file type and codec rules.
 */
export function planFix(p: Platform, f: VideoFacts, fit = 'pad', colour = '#000000'): FixPlan {
  const rep = checkPlatform(p, f);
  const off = (k: Rule['kind']) => rep.findings.filter((x) => x.rule.kind === k && (x.status === 'fail' || x.status === 'warn'));
  const params: FixPlan['params'] = { width: 0, height: 0, fit, colour, max_seconds: 0, fps: 0, target_mb: 0, max_kbps: 0 };
  const steps: string[] = [], cannot: string[] = [];

  const shapeOff = [...off('aspect'), ...off('resolution')];
  if (shapeOff.length) {
    const size = p.canvas ?? freeCanvas(p, f);
    if (size) {
      [params.width, params.height] = size;
      steps.push(`Reframe to ${size[0]} x ${size[1]} (${shape(size[0], size[1])}) by ${fit === 'pad' ? 'adding bars' : fit === 'blur' ? 'filling the sides with a blurred copy' : 'cropping'}.`);
    }
  }
  for (const x of off('duration')) {
    const r = x.rule as Extract<Rule, { kind: 'duration' }>;
    if (r.max !== undefined && f.seconds > r.max) {
      params.max_seconds = params.max_seconds ? Math.min(params.max_seconds, r.max) : r.max;
    } else if (r.min !== undefined && f.seconds < r.min) cannot.push(`It is shorter than ${r.min} seconds; a fix cannot make it longer (join another clip to it).`);
  }
  if (params.max_seconds) steps.push(`Keep the first ${clock(params.max_seconds)} and cut the rest.`);
  for (const x of off('fps')) {
    const r = x.rule as Extract<Rule, { kind: 'fps' }>;
    if (r.max !== undefined && f.fps > r.max) params.fps = r.max;
    else if (r.min !== undefined && f.fps < r.min) {
      if (r.level === 'limit') params.fps = r.min;
      else cannot.push(`It has ${+f.fps.toFixed(2)} fps; repeating frames to reach ${r.min} fps would not make it smoother, so the rate is left as it is.`);
    }
  }
  if (params.fps) steps.push(`Set the frame rate to ${params.fps} fps.`);
  const seconds = params.max_seconds ? Math.min(f.seconds, params.max_seconds) : f.seconds;
  for (const x of off('filesize')) {
    const r = x.rule as Extract<Rule, { kind: 'filesize' }>;
    if (r.max !== undefined && f.bytes > r.max) {
      // A cut alone may be enough: only aim for a size when the kept part would still be too large.
      const kept = seconds && f.seconds ? f.bytes * seconds / f.seconds : f.bytes;
      if (kept > r.max * 0.95) params.target_mb = Math.floor(r.max * 0.95 / (1024 * 1024) * 10) / 10;
    } else if (r.min !== undefined && f.bytes < r.min) cannot.push(`The file is smaller than ${formatBytes(r.min)}; it is probably too short or nearly empty.`);
  }
  if (params.target_mb) steps.push(`Compress to about ${params.target_mb} MB.`);
  for (const x of off('bitrate')) {
    const r = x.rule as Extract<Rule, { kind: 'bitrate' }>;
    if (r.max !== undefined && f.bitrate > r.max) params.max_kbps = Math.floor(r.max * 0.95 / 1000) - 128;
    else if (r.min !== undefined) cannot.push(`The bitrate is below ${mbps(r.min)}; re-encoding cannot add detail that is not there.`);
  }
  if (params.max_kbps) steps.push(`Keep the video bitrate under ${mbps(params.max_kbps * 1000)}.`);
  for (const x of off('bitrate-table')) cannot.push(`The bitrate is ${x.actual}, below YouTube's recommended ${x.expected.replace(/^about /, '')}; YouTube will still take it.`);
  const codecOff = [...off('container'), ...off('vcodec'), ...off('acodec')];
  const changes = steps.length > 0;
  if (codecOff.length || changes) steps.push('Save as MP4 with H.264 video and AAC sound.');
  return { params, steps, cannot, needed: changes || codecOff.length > 0 };
}

export const asOfNote = () => `Limits as of ${AS_OF}, from each platform's own help pages (see Sources). Platforms change them; check the source before a big upload.`;
