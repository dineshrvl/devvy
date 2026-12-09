// Run functions of social-video.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, ToolError, type KvRow, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { probeMedia } from './_device';
import { isOffline, MEDIA } from './_jobs';
import { jobWithToast } from './_progress';
import type { ProbeInfo } from './_probe';
import { AS_OF, PLATFORMS, platformById, type Platform } from './_platforms';
import { asOfNote, checkPlatform, clock, factsFromFfprobe, factsFromProbe, planFix, shape, VERDICT_TEXT, type FixPlan, type Report, type VideoFacts } from './_specs';
import { outExt } from './video';

const sizeRow = (from: number, to: number): KvRow => ({ label: 'Size', value: `${formatBytes(from)}  to  ${formatBytes(to)}` });
const offline = (e: unknown, what: string) => (isOffline(e) ? new ToolError(`${what} needs the Devvy backend (ffmpeg), which is not running. Start it, then press Run again.`) : e);

// ---------------------------------------------------------------- watermark

/** The job settings for one watermark run, from the screen's options. */
export function watermarkParams(o: Record<string, any>): Record<string, unknown> {
  const p: Record<string, unknown> = { kind: o.kind === 'text' ? 'text' : 'image', position: o.position, margin: Number(o.margin), offset_x: Number(o.offset_x), offset_y: Number(o.offset_y),
    opacity: Number(o.opacity), fade_in: Number(o.fade_in), fade_out: Number(o.fade_out) };
  if (p.kind === 'text') Object.assign(p, { text: String(o.text ?? ''), text_size: Number(o.text_size), colour: o.colour_text, shadow: !!o.shadow, box: !!o.box });
  else p.scale = Number(o.scale);
  return p;
}

export async function runWatermark(ctx: RunContext): Promise<Output> {
  const videos = manyFiles(ctx, 'files');
  const o = ctx.opt;
  const params = watermarkParams(o);
  let logo: File | undefined;
  if (params.kind === 'image') {
    logo = ctx.files.logo?.[0];
    if (!logo) throw new Idle('Add a logo image');
  } else if (!String(params.text).trim()) throw new Idle('Type the watermark text');
  const out: { blob: Blob; filename: string }[] = [];
  try {
    for (const [i, v] of videos.entries()) {
      const title = videos.length > 1 ? `Watermarking ${i + 1} of ${videos.length}` : 'Adding the watermark';
      const { blob } = await jobWithToast(ctx, title, 'video-watermark', { files: logo ? [v, logo] : [v] }, params);
      out.push({ blob, filename: rename(v.name, '-watermarked', outExt(v.name)) });
    }
  } catch (e) { throw offline(e, 'Watermarking'); }
  if (out.length === 1) {
    return { kind: 'multi', parts: [{ title: 'Video', output: { kind: 'media', type: 'video', ...out[0] } },
      { title: 'Details', output: { kind: 'kv', rows: [sizeRow(videos[0].size, out[0].blob.size), { label: 'Watermark', value: params.kind === 'text' ? `Text, ${o.position}` : `${logo!.name}, ${o.position}` }] } }] };
  }
  return { kind: 'files', files: out };
}

// ---------------------------------------------------------------- join

export function joinParams(o: Record<string, any>): Record<string, unknown> {
  return { mode: o.mode, size: o.size, fit: o.fit, colour: o.colour, fps: o.fps, crossfade: Number(o.crossfade) || 0 };
}

export async function runJoin(ctx: RunContext): Promise<Output> {
  const clips = manyFiles(ctx, 'files', 2);
  let res;
  try { res = await jobWithToast(ctx, `Joining ${clips.length} videos`, 'video-join', { files: clips }, joinParams(ctx.opt)); }
  catch (e) { throw offline(e, 'Joining'); }
  const x = res.status.extra ?? {};
  const name = res.status.filename?.split('.').pop() ?? 'mp4';
  const rows: KvRow[] = [
    { label: 'Clips', value: String(clips.length), hint: clips.map((c) => c.name).join(', ') },
    { label: 'Method', value: x.copied ? 'Copied, no re-encode (no quality loss)' : 'Re-encoded to one format', hint: x.copied ? undefined : x.reason || undefined },
  ];
  if (!x.copied && x.width) rows.push({ label: 'Picture', value: `${x.width} x ${x.height}, ${x.fps} fps` });
  if (x.length) rows.push({ label: 'Length', value: clock(Number(x.length)) });
  rows.push(sizeRow(clips.reduce((n, c) => n + c.size, 0), res.blob.size));
  return { kind: 'multi', parts: [
    { title: 'Video', output: { kind: 'media', type: 'video', blob: res.blob, filename: rename(clips[0].name, '-joined', name) } },
    { title: 'Details', output: { kind: 'kv', rows } }] };
}

// ---------------------------------------------------------------- platform check and fix

/** Read a video's facts on this device; files this device cannot read are read by the backend's ffprobe. */
export async function readFacts(ctx: Pick<RunContext, 'api' | 'signal'>, f: File): Promise<{ facts: VideoFacts; by: string }> {
  let probe = null;
  try { probe = await probeMedia(f); } catch { probe = null; }
  if (probe?.video && probe.video.width) return { facts: factsFromProbe(f.name, probe), by: 'This device' };
  const form = new FormData();
  form.append('file', f);
  try {
    const info = await ctx.api.form<ProbeInfo>(`${MEDIA}/inspect`, form, ctx.signal);
    return { facts: factsFromFfprobe(f.name, info, f.size), by: 'Backend (ffprobe)' };
  } catch (e) {
    if (isOffline(e)) throw new ToolError('This device cannot read this video, and the Devvy backend (which reads almost any file) is not running. Start the backend, or convert the video to MP4 first.');
    throw e;
  }
}

export function factRows(f: VideoFacts, by: string): KvRow[] {
  return [
    { label: 'Length', value: f.seconds ? clock(f.seconds) : 'unknown' },
    { label: 'Resolution', value: f.width ? `${f.width} x ${f.height}` : 'unknown', hint: f.width ? `Shape ${shape(f.width, f.height)}` : undefined },
    { label: 'Frame rate', value: f.fps ? `${+f.fps.toFixed(2)} fps` : 'unknown' },
    { label: 'File size', value: formatBytes(f.bytes) },
    { label: 'Bitrate', value: f.bitrate ? `${(f.bitrate / 1e6).toFixed(2)} Mbps` : 'unknown', hint: 'Overall, picture and sound together' },
    { label: 'File type', value: f.container.toUpperCase() },
    { label: 'Codecs', value: [f.vcodec ?? 'no video', f.acodec ?? 'no sound'].join(' + ') },
    { label: 'Read by', value: by },
  ];
}

const STATUS_WORD = { ok: 'OK', fail: 'Too far off', warn: 'Advice', unknown: 'Could not check' } as const;

export function reportRows(r: Report): KvRow[] {
  const rows: KvRow[] = [{ label: r.platform.name, value: VERDICT_TEXT[r.verdict], hint: r.findings.length ? undefined : 'No published limits to check' }];
  for (const x of r.findings) rows.push({ label: `${x.label}: ${STATUS_WORD[x.status]}`, value: x.actual, hint: `${x.rule.level === 'limit' ? 'Limit' : 'Recommended'}: ${x.expected}.${x.rule.why ? ` ${x.rule.why}` : ''}` });
  for (const n of r.platform.notes) rows.push({ label: 'Note', value: n });
  return rows;
}

export function summaryTable(f: VideoFacts): { columns: string[]; rows: string[][] } {
  return { columns: ['Platform', 'Result', 'What is off', 'Fix would'],
    rows: PLATFORMS.map((p) => {
      const r = checkPlatform(p, f), plan = planFix(p, f);
      const off = r.findings.filter((x) => x.status === 'fail' || x.status === 'warn').map((x) => `${x.label} ${x.actual} (${x.rule.level === 'limit' ? '' : 'advice: '}${x.expected})`);
      return [p.name, r.findings.length ? VERDICT_TEXT[r.verdict] : 'Nothing published to check', off.join('; ') || '-', plan.needed ? plan.steps.join(' ') : '-'];
    }) };
}

export const sourceTable = (list: Platform[] = PLATFORMS) => ({ columns: ['Platform', 'Source', 'Link'], rows: list.flatMap((p) => p.sources.map((s) => [p.name, s.title, s.url])) });

function planRows(plan: FixPlan): KvRow[] {
  const rows: KvRow[] = plan.steps.map((s, i) => ({ label: `Step ${i + 1}`, value: s }));
  for (const c of plan.cannot) rows.push({ label: 'Not changed', value: c });
  return rows.length ? rows : [{ label: 'Fix', value: 'Nothing to change.' }];
}

export async function runCheck(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const { facts, by } = await readFacts(ctx, f);
  const parts: { title: string; output: Output }[] = [];
  if (ctx.opt.platform === 'all') {
    parts.push({ title: 'All platforms', output: { kind: 'table', ...summaryTable(facts), filename: 'platform-check.csv' } });
  } else {
    const p = platformById(String(ctx.opt.platform)) ?? PLATFORMS[0];
    const plan = planFix(p, facts, 'pad');
    parts.push({ title: p.name, output: { kind: 'kv', hero: true, rows: reportRows(checkPlatform(p, facts)) } },
      { title: 'Fix', output: { kind: 'kv', rows: [...planRows(plan), ...(plan.needed ? [{ label: 'How', value: 'Open "Fix for a platform" on this screen, choose the same platform and press Run: it makes these changes in one go.' }] : [])] } });
  }
  parts.push({ title: 'Video', output: { kind: 'kv', rows: factRows(facts, by) } },
    { title: 'Sources', output: { kind: 'table', ...sourceTable(ctx.opt.platform === 'all' ? PLATFORMS : [platformById(String(ctx.opt.platform)) ?? PLATFORMS[0]]), filename: `platform-sources-${AS_OF}.csv` } });
  parts.push({ title: 'As of', output: { kind: 'kv', rows: [{ label: 'Limits as of', value: AS_OF, hint: asOfNote() }] } });
  return { kind: 'multi', parts };
}

export async function runFix(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const p = platformById(String(ctx.opt.platform)) ?? PLATFORMS[0];
  const { facts, by } = await readFacts(ctx, f);
  const plan = planFix(p, facts, String(ctx.opt.fit || 'pad'), String(ctx.opt.colour || '#000000'));
  const before = checkPlatform(p, facts);
  if (!plan.needed) {
    return { kind: 'multi', parts: [
      { title: p.name, output: { kind: 'kv', hero: true, rows: [{ label: 'Nothing to fix', value: plan.cannot.length ? 'Only things a re-encode cannot change are off.' : `This video already meets ${p.name}'s published limits.` }, ...planRows(plan).filter((r) => r.label === 'Not changed'), ...reportRows(before).slice(1)] } },
      { title: 'Video', output: { kind: 'kv', rows: factRows(facts, by) } }] };
  }
  let res;
  try { res = await jobWithToast(ctx, `Fixing for ${p.name}`, 'video-fit', { file: f }, plan.params); }
  catch (e) { throw offline(e, 'Fixing'); }
  const parts: { title: string; output: Output }[] = [
    { title: 'Video', output: { kind: 'media', type: 'video', blob: res.blob, filename: rename(f.name, `-${p.id}`, 'mp4') } },
    { title: 'Changes', output: { kind: 'kv', rows: [...planRows(plan), sizeRow(f.size, res.blob.size)] } },
  ];
  // Check the result the same way, when this device can read it.
  let after = null;
  try { after = await probeMedia(res.blob); } catch { after = null; }
  if (after?.video) parts.push({ title: 'Check after', output: { kind: 'kv', hero: true, rows: reportRows(checkPlatform(p, factsFromProbe('fixed.mp4', after))) } });
  parts.push({ title: 'Check before', output: { kind: 'kv', rows: reportRows(before) } });
  return { kind: 'multi', parts };
}

// ---------------------------------------------------------------- reframe

export function reframeParams(o: Record<string, any>): Record<string, unknown> {
  const [w, h] = String(o.canvas || '1080x1920').split('x').map(Number);
  return { width: w, height: h, fit: o.fit, colour: o.colour };
}

export async function runReframe(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const params = reframeParams(ctx.opt);
  let res;
  try { res = await jobWithToast(ctx, 'Reframing', 'video-fit', { file: f }, params); }
  catch (e) { throw offline(e, 'Reframing'); }
  return { kind: 'multi', parts: [
    { title: 'Video', output: { kind: 'media', type: 'video', blob: res.blob, filename: rename(f.name, `-${String(params.width)}x${String(params.height)}`, 'mp4') } },
    { title: 'Details', output: { kind: 'kv', rows: [{ label: 'Size', value: `${params.width} x ${params.height}`, hint: `Shape ${shape(Number(params.width), Number(params.height))}` }, sizeRow(f.size, res.blob.size)] } }] };
}

