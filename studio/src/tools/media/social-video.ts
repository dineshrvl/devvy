import { defineTool, Idle, ToolError, type KvRow, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { manyFiles, oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { probeMedia } from './_device';
import { isOffline, MEDIA } from './_jobs';
import { jobWithToast } from './_progress';
import type { ProbeInfo } from './_probe';
import { AS_OF, PLATFORMS, platformById, type Platform } from './_platforms';
import { asOfNote, checkPlatform, clock, factsFromFfprobe, factsFromProbe, planFix, shape, VERDICT_TEXT, type FixPlan, type Report, type VideoFacts } from './_specs';
import { outExt } from './video';

const videoAccept = 'video/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.m4v,.ts,.mts,.3gp';
const UP = 'Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.';

// ---------------------------------------------------------------- shared options

const positionOpt: OptionSpec = { id: 'position', label: 'Position', kind: 'select', default: 'bottom-right', choices: [
  { value: 'top-left', label: 'Top left' }, { value: 'top', label: 'Top centre' }, { value: 'top-right', label: 'Top right' },
  { value: 'left', label: 'Middle left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Middle right' },
  { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom', label: 'Bottom centre' }, { value: 'bottom-right', label: 'Bottom right' }] };
const fitOpt = (dflt: string): OptionSpec => ({ id: 'fit', label: 'Fit', kind: 'select', default: dflt, choices: [
  { value: 'pad', label: 'Add bars (letterbox)' }, { value: 'blur', label: 'Blurred copy behind' }, { value: 'crop', label: 'Fill and crop the edges' }],
  help: 'How a picture of another shape is fitted: bars keep the whole picture, a blurred copy fills the bars with the video itself, crop fills the frame and cuts the edges off.' });
const colourOpt: OptionSpec = { id: 'colour', label: 'Bar colour', kind: 'color', default: '#000000', showIf: (o) => o.fit === 'pad' };
export const CANVAS_CHOICES = [
  { value: '1080x1920', label: '9:16 vertical (1080 x 1920)' }, { value: '1080x1080', label: '1:1 square (1080 x 1080)' },
  { value: '1080x1350', label: '4:5 portrait (1080 x 1350)' }, { value: '1920x1080', label: '16:9 wide (1920 x 1080)' },
  { value: '1280x720', label: '16:9 wide (1280 x 720)' }, { value: '720x1280', label: '9:16 vertical (720 x 1280)' }, { value: '3840x2160', label: '16:9 4K (3840 x 2160)' },
];
const platformChoices = PLATFORMS.map((p) => ({ value: p.id, label: p.name }));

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

async function runWatermark(ctx: RunContext): Promise<Output> {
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

async function runJoin(ctx: RunContext): Promise<Output> {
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

async function runCheck(ctx: RunContext): Promise<Output> {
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

async function runFix(ctx: RunContext): Promise<Output> {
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

async function runReframe(ctx: RunContext): Promise<Output> {
  const f = oneFile(ctx);
  const params = reframeParams(ctx.opt);
  let res;
  try { res = await jobWithToast(ctx, 'Reframing', 'video-fit', { file: f }, params); }
  catch (e) { throw offline(e, 'Reframing'); }
  return { kind: 'multi', parts: [
    { title: 'Video', output: { kind: 'media', type: 'video', blob: res.blob, filename: rename(f.name, `-${String(params.width)}x${String(params.height)}`, 'mp4') } },
    { title: 'Details', output: { kind: 'kv', rows: [{ label: 'Size', value: `${params.width} x ${params.height}`, hint: `Shape ${shape(Number(params.width), Number(params.height))}` }, sizeRow(f.size, res.blob.size)] } }] };
}

// ---------------------------------------------------------------- the screen

export default defineTool({
  id: 'social-video', name: 'Social Video', category: 'media', icon: 'Stamp',
  description: 'Get a video ready to post: add a logo or text watermark (to many videos at once), join clips into one video, reframe to 9:16, 1:1 or 4:5 with bars or a blurred background, and check a video against the published upload limits of YouTube, Shorts, Instagram, TikTok, LinkedIn, X, Facebook, WhatsApp Status and Snapchat, with a one-click fix. Edits run with ffmpeg on the Devvy backend on this machine.',
  keywords: ['watermark', 'logo', 'join', 'merge', 'concatenate', 'reframe', 'reels', 'shorts', 'tiktok', 'instagram', 'linkedin', 'twitter', 'upload limits', 'video specs', 'social media'],
  help: { summary: 'Everyday edits before posting a video: brand it with a watermark, put clips together, change its shape for vertical or square feeds, and find out before uploading whether a platform will take it.',
    notes: ['Watermark, Join, Reframe and Fix upload the video to the Devvy backend on this machine, which runs ffmpeg; nothing goes to any other server. Check for a platform reads the video on this device when it can, and asks the backend\'s ffprobe for formats this device cannot read.',
      `The platform limits are as of ${AS_OF}, taken from each platform's own help pages; the Sources tab of a check links them. Where a platform does not publish a number it is not checked.`] },
  modes: [
    { id: 'video-watermark', name: 'Watermark', runsOn: 'backend', description: 'Put a logo or a line of text on a video: nine positions with a margin and fine offsets, opacity, size relative to the width, optional fade in and out. Add several videos to watermark them all the same way.',
      keywords: ['watermark video', 'add logo to video', 'logo overlay', 'brand video', 'text overlay', 'copyright', 'batch watermark'],
      inputs: [
        { id: 'files', kind: 'file', label: 'Videos', accept: videoAccept, multiple: true, hint: `One or more videos; each gets the same watermark. ${UP}` },
        { id: 'logo', kind: 'file', label: 'Logo image', accept: 'image/png,image/webp,image/jpeg,image/*', hint: 'For an image watermark. A PNG with a transparent background looks best.' },
      ],
      options: [
        { id: 'kind', label: 'Watermark', kind: 'select', default: 'image', choices: [{ value: 'image', label: 'Logo image' }, { value: 'text', label: 'Text' }] },
        { id: 'text', label: 'Text', kind: 'text', default: '', placeholder: '© Your name', showIf: (o) => o.kind === 'text' },
        positionOpt,
        { id: 'margin', label: 'Margin', kind: 'range', default: 3, min: 0, max: 20, step: 0.5, unit: '%', help: 'Gap from the edge, as a share of the shorter side, so it looks the same on vertical and wide videos. Not used for a centred mark.' },
        { id: 'offset_x', label: 'Move right', kind: 'number', default: 0, min: -50, max: 50, step: 0.5, unit: '%', help: 'Fine adjustment, as a share of the width. Negative moves left.' },
        { id: 'offset_y', label: 'Move down', kind: 'number', default: 0, min: -50, max: 50, step: 0.5, unit: '%', help: 'Fine adjustment, as a share of the height. Negative moves up.' },
        { id: 'scale', label: 'Logo width', kind: 'range', default: 15, min: 2, max: 60, step: 1, unit: '% of the video', showIf: (o) => o.kind !== 'text', help: 'The logo keeps its shape. The same setting gives the same look on 720p and 4K.' },
        { id: 'text_size', label: 'Text size', kind: 'range', default: 5, min: 2, max: 20, step: 0.5, unit: '% of the height', showIf: (o) => o.kind === 'text' },
        { id: 'colour_text', label: 'Text colour', kind: 'color', default: '#ffffff', showIf: (o) => o.kind === 'text' },
        { id: 'shadow', label: 'Shadow behind the text', kind: 'toggle', default: true, showIf: (o) => o.kind === 'text' },
        { id: 'box', label: 'Dark box behind the text', kind: 'toggle', default: false, showIf: (o) => o.kind === 'text' },
        { id: 'opacity', label: 'Opacity', kind: 'range', default: 80, min: 5, max: 100, step: 5, unit: '%' },
        { id: 'fade_in', label: 'Fade in', kind: 'number', default: 0, min: 0, max: 10, step: 0.5, unit: 's' },
        { id: 'fade_out', label: 'Fade out', kind: 'number', default: 0, min: 0, max: 10, step: 0.5, unit: 's', help: 'Fades the watermark out over the last seconds of the video.' },
      ],
      help: { steps: ['Add one or more videos.', 'Choose Logo image and add a PNG, or choose Text and type it.', 'Pick a position, then set the margin, size and opacity.', 'Press Run. Several videos give a list of files to download.'],
        notes: ['The video is re-encoded (H.264 and AAC in MP4 and MOV, VP9 and Opus in WebM) because the watermark becomes part of the picture. The file type is kept for MP4, MOV, MKV and WebM; others become MP4.', 'Text is drawn by ffmpeg with the default sans-serif font of the machine the backend runs on.', `${UP}`] },
      run: runWatermark },
    { id: 'video-join', name: 'Join videos', runsOn: 'backend', description: 'Put clips one after another into one video, in the order listed. Clips that match (same codec, size, frame rate and sound) are joined by copying, with no quality loss; mixed clips are re-encoded to one size and frame rate, with bars, a blurred background or a crop. Optional crossfade.',
      keywords: ['merge videos', 'join mp4', 'combine videos', 'concatenate video', 'video joiner', 'video merger', 'intro outro', 'crossfade', 'stitch clips'],
      inputs: [{ id: 'files', kind: 'file', label: 'Videos, in order', accept: videoAccept, multiple: true, hint: `Two or more clips, joined in the order shown. Put an intro first and an outro last. ${UP}` }],
      options: [
        { id: 'mode', label: 'Method', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (copy when the clips match)' }, { value: 'copy', label: 'Copy only, never re-encode' }, { value: 'encode', label: 'Always re-encode' }],
          help: 'Copying is instant and lossless but needs every clip to have the same codec, size, frame rate and sound format. Automatic says why it re-encoded.' },
        { id: 'size', label: 'Size', kind: 'select', default: 'first', showIf: (o) => o.mode !== 'copy', choices: [{ value: 'first', label: 'Same as the first clip' }, ...CANVAS_CHOICES], help: 'Used when re-encoding.' },
        { ...fitOpt('pad'), showIf: (o) => o.mode !== 'copy' },
        { ...colourOpt, showIf: (o) => o.mode !== 'copy' && o.fit === 'pad' },
        { id: 'fps', label: 'Frame rate', kind: 'select', default: '0', showIf: (o) => o.mode !== 'copy', choices: [{ value: '0', label: 'Same as the first clip' }, { value: '24', label: '24 fps' }, { value: '25', label: '25 fps' }, { value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }] },
        { id: 'crossfade', label: 'Crossfade', kind: 'range', default: 0, min: 0, max: 3, step: 0.25, unit: 's', showIf: (o) => o.mode !== 'copy', help: 'Blends picture and sound between clips. Needs re-encoding, and shortens the result by this much at each join.' },
      ],
      help: { steps: ['Add the clips in the order they should play.', 'Leave Method on Automatic.', 'If the clips differ, pick the size, how to fit other shapes and the frame rate.', 'Press Run.'],
        notes: ['A clip without sound gets silence, so the sound stays in step.', 'Re-encoding writes MP4 with H.264 and AAC. Copying keeps the first clip\'s file type.', `Up to 50 clips. ${UP}`] },
      run: runJoin },
    { id: 'video-reframe', name: 'Reframe', runsOn: 'backend', description: 'Change a video\'s shape to 9:16, 1:1, 4:5 or 16:9 without losing any of the picture: bars in a colour, or a blurred copy of the video behind it. Or fill and crop.',
      keywords: ['reframe video', 'vertical video', '9:16', 'square video', '4:5', 'blur background', 'letterbox', 'pillarbox', 'fit to reels'],
      inputs: [{ id: 'file', kind: 'file', label: 'Video file', accept: videoAccept, hint: UP }],
      options: [
        { id: 'canvas', label: 'Shape', kind: 'select', default: '1080x1920', choices: CANVAS_CHOICES },
        fitOpt('blur'), colourOpt,
      ],
      help: { notes: ['Video Trim & Crop crops only; this keeps the whole frame.', 'The result is MP4 with H.264 and AAC.', UP] },
      run: runReframe },
    { id: 'platform-check', name: 'Check for a platform', usesBackendWhenAvailable: true, live: false,
      description: 'Check a video against the published upload limits of social platforms: length, file size, shape, resolution, frame rate, bitrate, file type and codecs. Shows what is off and what a fix would change.',
      keywords: ['reels size', 'shorts requirements', 'tiktok video size', 'instagram video size', 'youtube upload limits', 'linkedin video specs', 'twitter video limits', 'x video length', 'whatsapp status length', 'video spec checker', 'upload rejected'],
      inputs: [{ id: 'file', kind: 'file', label: 'Video file', accept: videoAccept, hint: 'Read on this device when it can (MP4, MOV, MKV, WebM); other formats are read by the Devvy backend\'s ffprobe.' }],
      options: [{ id: 'platform', label: 'Platform', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All platforms (summary)' }, ...platformChoices] }],
      help: { steps: ['Drop a video.', 'Leave All platforms for a summary table, or pick one platform for every check with the reason.', 'To fix it, switch to Fix for a platform.'],
        notes: ['Limit means the platform refuses or cuts a video outside it; Recommended means it uploads but may look worse or be cropped.', `Limits as of ${AS_OF}, from each platform's own help pages, listed on the Sources tab. Where a platform does not publish a number (for example TikTok's file size), it is not checked.`, 'Bitrate is the overall rate of the file (picture and sound).'] },
      run: runCheck },
    { id: 'platform-fix', name: 'Fix for a platform', runsOn: 'backend',
      description: 'One click to make a video fit a platform: reframe to its shape (bars, blur or crop), cut it to the longest allowed length, cap the frame rate, compress to the size limit, and save as MP4 (H.264 and AAC). Checks the result again.',
      keywords: ['make video fit instagram', 'resize for reels', 'resize for tiktok', 'fix video for upload', 'shorts 9:16', 'compress for x'],
      inputs: [{ id: 'file', kind: 'file', label: 'Video file', accept: videoAccept, hint: UP }],
      options: [{ id: 'platform', label: 'Platform', kind: 'select', default: 'instagram-reels', choices: platformChoices }, fitOpt('blur'), colourOpt],
      help: { notes: ['Length is cut from the end. A video shorter than a platform\'s minimum cannot be made longer; join another clip to it.', 'When nothing is off, nothing is encoded.', UP] },
      run: runFix },
  ],
});
