import { defineTool, Idle, type KvRow, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { canDrawOnFrames, runDeviceJob } from './_device';
import { engineRows, planBurn, planSoftSubs, softContainer, type DeviceCaps, type MediaProbe, type Plan } from './_engine';
import { deviceWithToast } from './_progress';
import { backendJob, engineOpt, route } from './_route';
import { DEFAULT_STYLE, detectFormat, FPS_PRESETS, formatTime, parseSubtitles, retime, serialise, styleParams, subtitleStats, toSrt, type Cue, type SubStyle } from './_subtitles';
import { outExt } from './video';

export const SAMPLE = `1
00:00:01,000 --> 00:00:03,500
Welcome to the <i>show</i>.

2
00:00:04,000 --> 00:00:06,200
Today we are talking
about subtitles.

3
00:00:07,000 --> 00:00:09,000
Let's begin.
`;

const subAccept = '.srt,.vtt,text/vtt,application/x-subrip,text/plain';
const textIn = [
  { id: 'src', kind: 'code' as const, label: 'Subtitles (SRT or WebVTT)', language: 'plaintext', sample: SAMPLE, placeholder: 'Paste the contents of an .srt or .vtt file, or add the file below' },
  { id: 'file', kind: 'file' as const, label: 'Or a subtitle file', accept: subAccept, hint: 'An .srt or .vtt file. When a file is added it is used instead of the pasted text. It is read on this device.' },
];

/** The subtitles a mode works on: the file when one was added, otherwise the pasted text. */
export async function readSubs(ctx: RunContext, fileId = 'file'): Promise<{ text: string; name: string }> {
  const f = ctx.files[fileId]?.[0];
  if (f) {
    if (f.size > 20 * 1024 * 1024) throw new Error('That file is too large to be a subtitle file.');
    return { text: await f.text(), name: f.name };
  }
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle('Paste subtitles or add a file');
  return { text, name: `subtitles.${detectFormat(text)}` };
}
function parsed(text: string) {
  const p = parseSubtitles(text);
  if (!p.cues.length) throw new Error('No subtitle cues were found. A cue is a line such as "00:00:01,000 --> 00:00:03,500" followed by its text.');
  return p;
}
const clock = (sec: number) => formatTime(sec, 'vtt');
function statRows(cues: Cue[], warnings: string[]): KvRow[] {
  const s = subtitleStats(cues);
  return [
    { label: 'Cues', value: s.count.toLocaleString('en-US') },
    { label: 'First cue starts', value: clock(s.first) }, { label: 'Last cue ends', value: clock(s.last) },
    { label: 'Longest line', value: `${s.longest} characters`, hint: s.longest > 42 ? 'Lines over about 42 characters are hard to read and may be wrapped by the player.' : undefined },
    { label: 'Reading speed', value: `${s.cps.toFixed(1)} characters per second`, hint: s.cps > 20 ? 'Over 20 is fast for most viewers.' : undefined },
    ...(s.overlaps ? [{ label: 'Overlapping cues', value: String(s.overlaps), hint: 'These cues start before the one before them has ended, so both are on screen together.' }] : []),
    ...warnings.map((value, i) => ({ label: warnings.length > 1 ? `Warning ${i + 1}` : 'Warning', value })),
  ];
}

const shiftOpts: OptionSpec[] = [
  { id: 'offset', label: 'Shift', kind: 'number', default: 0, min: -36000, max: 36000, step: 0.1, unit: 's', help: 'Positive makes the subtitles appear later, negative earlier. Use it when the subtitles are early or late by the same amount all the way through.' },
  { id: 'fps', label: 'Speed correction', kind: 'select', default: '1', choices: [...FPS_PRESETS.map(({ value, label }) => ({ value, label })), { value: 'custom', label: 'Custom factor' }],
    help: 'Use it when the subtitles start in sync and drift further out as the video goes on. That happens when they were timed for a version of the film at a different frame rate.' },
  { id: 'factor', label: 'Factor', kind: 'number', default: 1, min: 0.5, max: 2, step: 0.0001, showIf: (o) => o.fps === 'custom', help: 'Every time is multiplied by this before the shift is added. Above 1 stretches the subtitles out.' },
];
/** Apply the shift options. */
export function shifted(cues: Cue[], o: Record<string, any>): ReturnType<typeof retime> {
  const scale = o.fps === 'custom' ? Number(o.factor) : FPS_PRESETS.find((p) => p.value === String(o.fps ?? '1'))?.scale ?? 1;
  return retime(cues, { offset: Number(o.offset) || 0, scale, from: Number(o.from) || 0, to: Number(o.to) || 0 });
}

const videoIn = [
  { id: 'file', kind: 'file' as const, label: 'Video file', accept: 'video/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.m4v,.ts', hint: 'Processed on this device when it can do the job (nothing is uploaded), otherwise by the Devvy backend on this machine. The Engine option decides.' },
  { id: 'subs', kind: 'file' as const, label: 'Subtitle file', accept: subAccept, hint: 'An .srt or .vtt file. It is read on this device; when the backend does the work the subtitle text is sent with the video.' },
];
const styleOpts: OptionSpec[] = [
  { id: 'size', label: 'Text size', kind: 'range', default: 5, min: 2, max: 12, step: 0.5, unit: '% of height', help: '5% is the size most players use.' },
  { id: 'color', label: 'Text colour', kind: 'color', default: '#ffffff' },
  { id: 'outline', label: 'Outline colour', kind: 'color', default: '#000000' },
  { id: 'position', label: 'Position', kind: 'select', default: 'bottom', choices: [{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }] },
  { id: 'margin', label: 'Distance from the edge', kind: 'range', default: 5, min: 0, max: 30, step: 1, unit: '% of height' },
  { id: 'box', label: 'Dark box behind the text', kind: 'toggle', default: false, help: 'Easier to read over a busy picture than an outline alone.' },
  { id: 'bold', label: 'Bold', kind: 'toggle', default: false },
];
export const styleOf = (o: Record<string, any>): SubStyle => ({ ...DEFAULT_STYLE, size: (Number(o.size) || 5) / 100, color: String(o.color || '#ffffff'), outline: String(o.outline || '#000000'),
  position: o.position === 'top' ? 'top' : 'bottom', margin: (Number(o.margin) || 0) / 100, box: !!o.box, bold: !!o.bold });

async function videoAndCues(ctx: RunContext): Promise<{ f: File; cues: Cue[]; warnings: string[] }> {
  const f = ctx.files.file?.[0], s = ctx.files.subs?.[0];
  if (!f) throw new Idle('Choose a video to begin');
  if (!s) throw new Idle('Add the subtitle file');
  const p = parsed((await readSubs(ctx, 'subs')).text);
  const r = shifted(p.cues, ctx.opt);
  if (!r.cues.length) throw new Error('With this shift every cue ends before the video starts.');
  return { f, cues: r.cues, warnings: p.warnings };
}

async function addSubtitles(ctx: RunContext, mode: 'burn' | 'soft'): Promise<Output> {
  const { f, cues, warnings } = await videoAndCues(ctx);
  const o = ctx.opt, style = styleOf(o);
  const language = String(o.language || 'und').toLowerCase().replace(/[^a-z]/g, '').slice(0, 3) || 'und';
  const plan = (probe: MediaProbe | null, caps: DeviceCaps): Plan => (mode === 'burn' ? planBurn({}, f.name, probe, caps, canDrawOnFrames()) : planSoftSubs({ format: String(o.container || 'same') }, f.name, probe));
  const r = await route(ctx, f, plan);
  const title = mode === 'burn' ? 'Burning in subtitles' : 'Adding the subtitle track';
  const tail = (extra: KvRow[], notes: string[]) => ({ title: 'Details', output: { kind: 'kv' as const, rows: [{ label: 'Cues used', value: cues.length.toLocaleString('en-US') }, ...extra, ...engineRows(r.choice, [...notes, ...warnings]) ] } });
  if (r.choice.engine === 'device') {
    const d = await deviceWithToast(ctx, title, (run) => runDeviceJob(f, r.job!, r.probe!, r.caps, run, mode === 'burn' ? { burn: { cues, style } } : { soft: { cues, language, name: String(o.trackName || '') } }));
    return { kind: 'multi', parts: [{ title: 'Video', output: { kind: 'media', type: 'video', blob: d.blob, filename: rename(f.name, mode === 'burn' ? '-subtitled' : '-subs', d.ext) } },
      tail([{ label: 'Result', value: mode === 'burn' ? 'Subtitles drawn into the picture; the video was re-encoded and the sound copied' : 'Subtitle track added; video and sound copied untouched' }, { label: 'Size', value: `${formatBytes(f.size)}  to  ${formatBytes(d.blob.size)}` }], d.notes)] };
  }
  const want = String(o.container || 'same');
  const format = mode === 'soft' ? (want === 'same' ? outExt(f.name) : softContainer(want, f.name)) : outExt(f.name);
  const params = mode === 'burn' ? { mode, srt: toSrt(cues), ...styleParams(style) } : { mode, srt: toSrt(cues), format, language, title: String(o.trackName || ''), default: !!o.defaultTrack };
  const { blob, status } = await backendJob(ctx, r.choice, title, 'video-subtitles', { file: f }, params);
  return { kind: 'multi', parts: [{ title: 'Video', output: { kind: 'media', type: 'video', blob, filename: rename(f.name, mode === 'burn' ? '-subtitled' : '-subs', format) } },
    tail([{ label: 'Result', value: mode === 'burn' ? 'Subtitles drawn into the picture by ffmpeg (libass)' : `Subtitle track added (${status.extra?.codec ?? 'text'}); video and sound copied untouched` }, { label: 'Size', value: `${formatBytes(f.size)}  to  ${formatBytes(blob.size)}` }], [])] };
}

const SHIFT_NOTE = 'Shift and Speed correction are applied to the subtitle times before they are added, so a file that is a little out of sync can be fixed in the same step.';
const ENGINE_NOTE = '"This device" uses the browser (WebCodecs, through the mediabunny library) and uploads nothing. "Backend (ffmpeg)" uploads the video and the subtitle text to the Devvy backend on this machine. Automatic uses this device when it can do the job and the video is under 1 GB, and the Details tab says which engine ran and why.';

export default defineTool({
  id: 'subtitle-tools', name: 'Subtitles', category: 'media', icon: 'Captions',
  description: 'Convert subtitles between SRT and WebVTT, shift or stretch their timing, burn them into a video, or add them as a track the viewer can switch on and off.',
  keywords: ['subtitles', 'captions', 'srt', 'vtt', 'webvtt', 'closed captions', 'sync', 'hardsub', 'softsub'],
  modes: [
    { id: 'subtitle-converter', name: 'SRT / VTT converter',
      description: 'Convert subtitles between SubRip (.srt) and WebVTT (.vtt), cleaning up numbering, times and markup on the way. Runs on this device.',
      keywords: ['srt to vtt', 'vtt to srt', 'webvtt', 'subrip', 'captions', 'convert subtitles'], inputs: textIn,
      options: [{ id: 'to', label: 'Convert to', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'The other format' }, { value: 'vtt', label: 'WebVTT (.vtt)' }, { value: 'srt', label: 'SubRip (.srt)' }], help: 'WebVTT is what web pages and HTML video players use. SRT is what most desktop players, televisions and video sites accept.' }],
      help: { summary: 'Converts a subtitle file between the two common text formats: SRT (SubRip), used by most media players and upload sites, and WebVTT, used by web browsers. Use it when a player or website asks for the format you do not have.',
        steps: ['Paste the subtitle text, or add the .srt or .vtt file.', 'Leave "Convert to" on "The other format", or pick one. Choosing the format the file already has rewrites it cleanly.', 'Copy or download the result. The Details tab counts the cues and points out anything unusual.'],
        example: { input: '1\n00:00:01,000 --> 00:00:03,500\nWelcome to the <i>show</i>.', output: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nWelcome to the <i>show</i>.', note: 'SRT times use a comma before the milliseconds and WebVTT a full stop; WebVTT starts with a WEBVTT line and needs no cue numbers.' },
        notes: ['A cue is one subtitle: a start time, an end time and the text shown between them.', 'Italic, bold and underline tags are kept. Font and colour tags, karaoke timing and positioning codes such as {\\an8} are removed, because the other format has no equivalent. A WebVTT speaker tag becomes a "Name: " prefix.', 'WebVTT cue settings (position, alignment) are kept when writing WebVTT and dropped when writing SRT, which has no place for them. STYLE, REGION and NOTE blocks are not carried over.', 'Cues are numbered again from 1 and sorted by start time. Blocks that cannot be read as a cue are left out and counted on the Details tab.', 'ASS and SSA subtitle files are not read here.'] },
      run: async (ctx) => {
        const src = await readSubs(ctx), p = parsed(src.text);
        const to = ctx.opt.to === 'srt' || ctx.opt.to === 'vtt' ? ctx.opt.to : p.format === 'srt' ? 'vtt' : 'srt';
        return { kind: 'multi', parts: [
          { title: to === 'vtt' ? 'WebVTT' : 'SRT', output: { kind: 'code', language: 'plaintext', value: serialise(p.cues, to), filename: rename(src.name, '', to) } },
          { title: 'Details', output: { kind: 'kv', rows: [{ label: 'Converted', value: `${p.format === 'vtt' ? 'WebVTT' : 'SRT'} to ${to === 'vtt' ? 'WebVTT' : 'SRT'}` }, ...statRows(p.cues, p.warnings)] } },
        ] };
      } },
    { id: 'subtitle-shift', name: 'Shift / resync',
      description: 'Move every subtitle earlier or later, or stretch the timing to fit a video at a different frame rate. Runs on this device.',
      keywords: ['sync', 'resync', 'delay', 'offset', 'timing', 'out of sync', 'frame rate', '23.976', '25 fps'], inputs: textIn,
      options: [
        { ...shiftOpts[0], default: 1.5 } as OptionSpec, shiftOpts[1], shiftOpts[2],
        { id: 'from', label: 'Only cues from', kind: 'number', default: 0, min: 0, step: 1, unit: 's', help: 'Cues that start before this time are left alone. Use it when the subtitles go out of sync part-way through, for example after an advert break was cut out.' },
        { id: 'to', label: 'Only cues before', kind: 'number', default: 0, min: 0, step: 1, unit: 's', help: '0 means to the end.' },
        { id: 'format', label: 'Save as', kind: 'select', default: 'same', choices: [{ value: 'same', label: 'The same format' }, { value: 'srt', label: 'SubRip (.srt)' }, { value: 'vtt', label: 'WebVTT (.vtt)' }] },
      ],
      help: { summary: 'Fixes subtitles that are out of step with the video. Shift moves every subtitle by the same amount; Speed correction stretches or squeezes the timing when the subtitles drift further out as the video plays.',
        steps: ['Paste the subtitle text, or add the file.', 'If the subtitles are late or early by a constant amount, set Shift: note how many seconds late a line appears and enter that as a negative number.', 'If they start right and drift, choose the frame rates under Speed correction instead (or as well).', 'Download the result and try it with the video.'],
        example: { input: 'A cue at 00:00:04,000 --> 00:00:06,200 with Shift 1.5 s', output: '00:00:05,500 --> 00:00:07,700' },
        notes: ['The speed factor is applied first, then the shift.', 'A cue moved wholly before the start of the video is dropped, and one that straddles the start begins at zero. The Details tab counts both.', '"Only cues from" and "Only cues before" limit which cues move; the rest keep their times. Cues are sorted again afterwards, so a large partial shift can change their order.', 'Frame rates: films are shot at 24 (or 23.976) frames per second and sped up to 25 for European television, which makes them 4% shorter. Subtitles made for one version drift on the other by about 2.5 seconds per minute.'] },
      run: async (ctx) => {
        const src = await readSubs(ctx), p = parsed(src.text);
        const r = shifted(p.cues, ctx.opt);
        const to = ctx.opt.format === 'srt' || ctx.opt.format === 'vtt' ? ctx.opt.format : p.format;
        if (!r.cues.length) throw new Error('With this shift every cue ends before the video starts, so nothing is left.');
        return { kind: 'multi', parts: [
          { title: to === 'vtt' ? 'WebVTT' : 'SRT', output: { kind: 'code', language: 'plaintext', value: serialise(r.cues, to), filename: rename(src.name, '-shifted', to) } },
          { title: 'Details', output: { kind: 'kv', rows: [{ label: 'Cues moved', value: r.moved.toLocaleString('en-US') }, { label: 'Cues dropped', value: String(r.dropped), hint: r.dropped ? 'They ended before the start of the video after the shift.' : undefined }, ...statRows(r.cues, p.warnings)] } },
        ] };
      } },
    { id: 'burn-subtitles', name: 'Burn subtitles into video', usesBackendWhenAvailable: true, live: false,
      description: 'Draw subtitles from an SRT or WebVTT file onto the picture so they show in every player. On this device with the browser\'s encoder, or with ffmpeg (libass) on the backend.',
      keywords: ['hardsub', 'hard subtitles', 'burn in', 'open captions', 'embed subtitles', 'caption video'], inputs: videoIn,
      options: [engineOpt, ...styleOpts, ...shiftOpts],
      help: { summary: 'Draws the subtitles onto the picture itself, so they are always visible and work everywhere, including social media and players with no subtitle support. The video is re-encoded.',
        steps: ['Add the video and the .srt or .vtt file.', 'Set the text size, colours and position.', 'Press Run. Play the result to check the timing; if the text is early or late, set Shift and run again.'],
        notes: ['Burned-in subtitles cannot be switched off or removed afterwards. To keep them optional, use "Add a subtitle track" instead.', 'The video is re-encoded at high quality, which takes about as long as playing it on a fast machine and loses a little quality. The sound is copied untouched.', 'Italic, bold and underline in the subtitle file are drawn. Long lines are wrapped to fit 90% of the width.', 'On this device the text is drawn by the browser with the system sans-serif font; on the backend it is drawn by libass. Sizes and positions match, the exact letter shapes do not. Scripts that need complex shaping (Arabic, Indic scripts) and right-to-left text are handled more reliably by the backend.', 'To see the subtitles over the video before exporting, open Video Trim & Crop and use its Subtitles tab.', SHIFT_NOTE, ENGINE_NOTE] },
      run: (ctx) => addSubtitles(ctx, 'burn') },
    { id: 'mux-subtitles', name: 'Add a subtitle track', usesBackendWhenAvailable: true, live: false,
      description: 'Put subtitles inside the video file as a separate track the viewer can switch on and off. Video and sound are copied untouched, so it takes seconds. On this device or the backend.',
      keywords: ['softsub', 'soft subtitles', 'mux subtitles', 'embed srt', 'closed captions', 'subtitle track', 'mkv subtitles'], inputs: videoIn,
      options: [engineOpt,
        { id: 'container', label: 'Save as', kind: 'select', default: 'same', choices: [{ value: 'same', label: 'The same kind of file' }, { value: 'mp4', label: 'MP4' }, { value: 'mkv', label: 'MKV (holds anything)' }, { value: 'webm', label: 'WebM' }] },
        { id: 'language', label: 'Language code', kind: 'text', default: 'eng', placeholder: 'eng', help: 'A three-letter ISO 639-2 code, such as eng, spa, fra, deu, hin. Players show it in their subtitle menu. Use und if unknown.' },
        { id: 'trackName', label: 'Track name', kind: 'text', default: '', placeholder: 'English', help: 'Optional. Shown by players that list tracks by name (mostly for MKV).' },
        { id: 'defaultTrack', label: 'Show by default', kind: 'toggle', default: true, help: 'Marks the track as the default so players that honour the flag switch it on. Backend only; on this device the flag is left for the player to decide.' },
        ...shiftOpts],
      help: { summary: 'Adds subtitles to a video file as their own track. The picture and sound are not touched, so there is no quality loss and it finishes in seconds. The viewer turns the subtitles on in the player\'s subtitle menu.',
        steps: ['Add the video and the .srt or .vtt file.', 'Set the language code so players label the track correctly.', 'Press Run.'],
        notes: ['Not every player shows subtitle tracks inside MP4 files: VLC, mpv, QuickTime and most televisions do; web browsers do not show them unless the page turns them on; most social media sites ignore them. For those, burn the subtitles in instead.', 'MKV can hold any video with any subtitles. MP4 stores them as timed text. WebM stores WebVTT and only takes VP8, VP9 or AV1 video with Opus or Vorbis sound.', 'Nothing is re-encoded. If the video or sound does not fit the chosen file type, the job stops and says so rather than re-encoding; choose MKV.', 'On this device the track is written as WebVTT, which MP4, MKV and WebM can carry; a MOV file becomes an MP4 with the same video and sound. The backend writes the usual format for each container (mov_text for MP4 and MOV, SRT for MKV, WebVTT for WebM) and keeps subtitle tracks the file already has.', SHIFT_NOTE, ENGINE_NOTE] },
      run: (ctx) => addSubtitles(ctx, 'soft') },
  ],
});
