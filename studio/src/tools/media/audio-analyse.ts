import { defineTool, type KvRow, type Output } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { formatBytes } from '~/lib/util';
import { channelStats, COLOR_MAPS, frames, gainToDb, peak, rms, seconds, type Loudness, type Pcm } from './_dsp';
import { clock, decodeFile, drawSpectrogram, drawWaveform } from './_audio';
import { AUDIO_ACCEPT } from './_formats';
import { isAbort, isOffline, MEDIA } from './_jobs';
import { offload } from './_offload';
import { kbps, streamTable, tagRows, type ProbeInfo } from './_probe';
import { wavInfo } from './_wav';

const audioIn = [{ id: 'file', kind: 'file' as const, label: 'Audio file', accept: AUDIO_ACCEPT, hint: 'Read on this device. Nothing is uploaded.' }];
const db = (g: number) => (isFinite(gainToDb(g)) ? `${gainToDb(g).toFixed(2)} dBFS` : 'Silent');
const layout = (n: number) => (n === 1 ? 'Mono' : n === 2 ? 'Stereo' : `${n} channels`);
const sizes = [{ value: '800x240', label: '800 x 240' }, { value: '1200x300', label: '1200 x 300' }, { value: '1600x400', label: '1600 x 400' }, { value: '1920x1080', label: '1920 x 1080 (HD)' },
  { value: '3000x600', label: '3000 x 600' }, { value: '3840x2160', label: '3840 x 2160 (4K)' }, { value: 'custom', label: 'Custom' }];
const sizeOpts = [
  { id: 'size', label: 'Image size', kind: 'select' as const, default: '1200x300', choices: sizes },
  { id: 'width', label: 'Width', kind: 'number' as const, default: 1600, min: 64, max: 8000, step: 10, unit: 'px', showIf: (o: Record<string, any>) => o.size === 'custom' },
  { id: 'height', label: 'Height', kind: 'number' as const, default: 500, min: 64, max: 4000, step: 10, unit: 'px', showIf: (o: Record<string, any>) => o.size === 'custom' },
  { id: 'scale', label: 'Pixel density', kind: 'select' as const, default: '1', choices: [{ value: '1', label: '1x' }, { value: '2', label: '2x (sharper)' }, { value: '3', label: '3x' }], help: "Multiplies the image size. 2x of 1200 x 300 gives a 2400 x 600 image that looks sharp on high-resolution screens. The result is capped at 12,000 x 8,000 pixels." },
];
/** Image size in pixels from the size options, capped so the canvas stays within what browsers can draw. */
export function imageSize(o: Record<string, any>): { width: number; height: number } {
  const [pw, ph] = String(o.size).split('x').map(Number);
  const k = Math.min(3, Math.max(1, Number(o.scale) || 1));
  const w = (o.size === 'custom' ? Number(o.width) : pw) || 1200, h = (o.size === 'custom' ? Number(o.height) : ph) || 300;
  if (w < 64 || h < 64) throw new Error('The image must be at least 64 pixels wide and tall.');
  return { width: Math.min(12000, Math.round(w * k)), height: Math.min(8000, Math.round(h * k)) };
}

const lufsText = (v: number | null | undefined, unit = 'LUFS') => (v == null || !isFinite(v) ? '-' : `${v.toFixed(1)} ${unit}`);
/** How a loudness reading compares with the usual streaming target, in plain words. */
export function loudnessVerdict(lufs: number | null | undefined): string {
  if (lufs == null || !isFinite(lufs)) return 'Too quiet or too short to measure';
  const d = lufs - -14;
  return Math.abs(d) < 1 ? 'At the -14 LUFS level most streaming services play at' : d > 0 ? `${d.toFixed(1)} LU louder than -14 LUFS; streaming services will turn it down` : `${(-d).toFixed(1)} LU quieter than -14 LUFS`;
}

export function loudnessKv(l: { integrated: number | null; range: number | null; truePeak: number | null; momentaryMax?: number; shortTermMax?: number }, source: string): KvRow[] {
  const rows: KvRow[] = [
    { label: 'Integrated loudness', value: lufsText(l.integrated), hint: loudnessVerdict(l.integrated) },
    { label: 'True peak', value: lufsText(l.truePeak, 'dBTP'), hint: l.truePeak != null && l.truePeak > -1 ? 'Above -1 dBTP: lossy encoding may clip' : 'Peak between samples, after 4x oversampling' },
    { label: 'Loudness range', value: lufsText(l.range, 'LU'), hint: 'Difference between the quiet and loud parts' },
  ];
  if (l.shortTermMax != null) rows.push({ label: 'Loudest 3 seconds', value: lufsText(l.shortTermMax), hint: 'Maximum short-term loudness' });
  if (l.momentaryMax != null) rows.push({ label: 'Loudest 0.4 seconds', value: lufsText(l.momentaryMax), hint: 'Maximum momentary loudness' });
  rows.push({ label: 'Measured by', value: source });
  return rows;
}

/** Codec, container and bitrate rows from ffprobe, for the first audio stream. */
export function codecRows(info: ProbeInfo): KvRow[] {
  const f = info.format ?? {}, a = (info.streams ?? []).find((s) => s.codec_type === 'audio');
  const rows: KvRow[] = [{ label: 'Container', value: f.format_long_name || f.format_name || '-', hint: f.format_long_name ? f.format_name : undefined }];
  if (a) {
    rows.push({ label: 'Codec', value: [a.codec_name, a.profile].filter(Boolean).join(' / ') || '-', hint: a.codec_long_name });
    rows.push({ label: 'Bitrate', value: kbps(a.bit_rate) !== '-' ? kbps(a.bit_rate) : kbps(f.bit_rate), hint: kbps(a.bit_rate) !== '-' ? 'Audio stream' : 'Whole file' });
    if (a.bits_per_raw_sample && Number(a.bits_per_raw_sample) > 0) rows.push({ label: 'Bit depth', value: `${a.bits_per_raw_sample}-bit` });
    if (a.sample_rate) rows.push({ label: 'Source sample rate', value: `${Number(a.sample_rate).toLocaleString('en-US')} Hz` });
    if (a.channel_layout) rows.push({ label: 'Channel layout', value: a.channel_layout });
  }
  return rows;
}

export function dataUrlBlob(url: string): Blob {
  const [head, body] = url.split(',');
  const bytes = Uint8Array.from(atob(body ?? ''), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: /data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg' });
}

/** Rows for the inspector, from decoded samples plus what the file itself tells us. */
export function inspectRows(pcm: Pcm, file: { name: string; size: number; type: string }, header?: ReturnType<typeof wavInfo>): KvRow[] {
  const dur = seconds(pcm);
  const rows: KvRow[] = [
    { label: 'Duration', value: clock(dur), hint: `${dur.toFixed(3)} seconds` },
    { label: 'File', value: file.name },
    { label: 'File size', value: formatBytes(file.size) },
    { label: 'Type', value: file.type || 'Unknown' },
    { label: 'Channels', value: `${pcm.channels.length} (${layout(pcm.channels.length)})` },
    header
      ? { label: 'Sample rate', value: `${header.sampleRate.toLocaleString('en-US')} Hz`, hint: 'From the WAV header' }
      : { label: 'Sample rate', value: `${pcm.sampleRate.toLocaleString('en-US')} Hz`, hint: 'As decoded on this device' },
  ];
  if (header) rows.push({ label: 'Bit depth', value: `${header.bitsPerSample}-bit ${header.format === 3 ? 'float' : 'PCM'}` });
  rows.push(
    { label: 'Samples per channel', value: frames(pcm).toLocaleString('en-US') },
    { label: 'Average bitrate', value: dur > 0 ? `${Math.round(file.size * 8 / dur / 1000).toLocaleString('en-US')} kbps` : '-', hint: 'File size divided by duration' },
    { label: 'Peak level', value: db(peak(pcm)) },
    { label: 'RMS level', value: db(rms(pcm)), hint: 'Average loudness' },
    { label: 'Crest factor', value: rms(pcm) > 0 ? `${(gainToDb(peak(pcm)) - gainToDb(rms(pcm))).toFixed(2)} dB` : '-', hint: 'Peak minus RMS. Lower means more compressed.' },
  );
  pcm.channels.forEach((c, i) => {
    const s = channelStats(c), name = pcm.channels.length === 2 ? ['Left', 'Right'][i] : `Channel ${i + 1}`;
    if (pcm.channels.length > 1) rows.push({ label: `${name} peak / RMS`, value: `${db(s.peak)} / ${db(s.rms)}` });
    rows.push({ label: pcm.channels.length > 1 ? `${name} clipped samples` : 'Clipped samples', value: s.clipped.toLocaleString('en-US'), hint: 'At or above 99.9% of full scale' });
    rows.push({ label: pcm.channels.length > 1 ? `${name} DC offset` : 'DC offset', value: `${(s.dc * 100).toFixed(3)} %` });
  });
  return rows;
}

interface Inspection extends ProbeInfo { loudness?: { integrated_lufs: number | null; range_lu: number | null; true_peak_dbtp: number | null } | null; cover?: string | null }

export default defineTool({
  id: 'audio-analyse', name: 'Audio Analyser', category: 'media', icon: 'ChartNoAxesColumn',
  description: 'Inspect an audio file (codec, tags, cover art, levels and EBU R128 loudness) and draw its waveform or spectrogram as an image.',
  keywords: ['audio', 'analyze', 'waveform', 'spectrum', 'levels', 'lufs', 'loudness'],
  modes: [
    { id: 'audio-inspector', name: 'Inspector', usesBackendWhenAvailable: true,
      description: 'Duration, levels, clipping, DC offset and loudness (LUFS, true peak, loudness range) are measured on this device. With the backend running, ffprobe adds codec, bitrate, container, tags and cover art, and ffmpeg\'s EBU R128 meter gives the reference loudness reading.',
      keywords: ['metadata', 'info', 'duration', 'sample rate', 'peak', 'rms', 'loudness', 'lufs', 'true peak', 'tags', 'id3', 'cover art', 'codec', 'bitrate'],
      inputs: [{ ...audioIn[0], hint: 'Measured on this device. With the backend running, the file is also read by ffprobe on this machine.' }],
      help: {"summary": "Reports what is inside an audio file: length, channels, sample rate, peak and average level, clipping, loudness, and (with the backend) codec, bitrate, tags and cover art. Use it to check a file before publishing it or to find out why it sounds wrong.", "steps": ["Add an audio file. It is analysed straight away.", "Read the Summary tab for the basics and the Loudness tab for how loud it will sound next to other material.", "With the backend running, look at Tags, Cover art, Streams and Raw ffprobe for what is stored in the file."], "notes": ["Terms: sample rate is how many measurements of the sound are stored per second. Peak is the highest point of the wave and RMS is its average level, both in dBFS (decibels below the loudest level a file can hold, so 0 is the maximum). LUFS measures how loud the file sounds over its whole length; most streaming services play at about -14 LUFS. True peak (dBTP) includes peaks between samples. DC offset is a constant shift of the wave away from zero, usually from faulty equipment.", "Clipped samples counts samples at or above 99.9% of full scale. More than a handful usually means audible distortion.", "With the backend running: the file is also uploaded to the Devvy backend, where ffprobe reads the codec, bitrate, container, bit depth, tags, chapters and cover art, and ffmpeg takes the loudness reading (EBU R128). It also covers files this device cannot play, although the sample-level rows (peaks, clipping, DC offset) are then left out.", "With the backend offline: everything is measured on this device and nothing is uploaded. You still get duration, levels, clipping and loudness (measured to the same ITU-R BS.1770 standard, usually within a few tenths of the backend figure), but no codec, true bitrate, tags or cover art; a note says so. The sample rate shown is the one this device decoded at, which can differ from the rate stored in the file, except for WAV files where it is read from the header. A file this device cannot play cannot be inspected at all.", "Average bitrate is the file size divided by the duration, so it includes cover art and tags. The Bitrate row from the backend is the audio stream itself."]},
      run: async (ctx) => {
        const f = oneFile(ctx);
        const form = new FormData();
        form.append('file', f); form.append('loudness', 'true'); form.append('cover', 'true');
        const [decoded, probed] = await Promise.allSettled([decodeFile(f), ctx.api.form<Inspection>(`${MEDIA}/inspect`, form, ctx.signal)]);
        if (probed.status === 'rejected' && isAbort(probed.reason)) throw probed.reason;
        const info = probed.status === 'fulfilled' ? probed.value : null;
        if (decoded.status === 'rejected' && !info) throw decoded.reason;
        const pcm = decoded.status === 'fulfilled' ? decoded.value : null;
        const parts: { title: string; output: Output }[] = [];
        const summary: KvRow[] = [];
        if (pcm) summary.push(...inspectRows(pcm, f, wavInfo(new Uint8Array(await f.slice(0, 4096).arrayBuffer()))));
        else summary.push({ label: 'Duration', value: clock(Number(info!.format?.duration) || 0), hint: `${Number(info!.format?.duration || 0).toFixed(3)} seconds` }, { label: 'File', value: f.name }, { label: 'File size', value: formatBytes(f.size) });
        if (info) summary.splice(pcm ? 4 : summary.length, 0, ...codecRows(info));
        parts.push({ title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } });
        let local: Loudness | null = null;
        if (pcm) { try { local = await offload('loudness', pcm); } catch { local = null; } }
        const remote = info?.loudness;
        if (remote) parts.push({ title: 'Loudness', output: { kind: 'kv', hero: true, rows: loudnessKv({ integrated: remote.integrated_lufs, range: remote.range_lu, truePeak: remote.true_peak_dbtp, momentaryMax: local?.momentaryMax, shortTermMax: local?.shortTermMax }, 'ffmpeg ebur128 (EBU R128), on the backend') } });
        else if (local) parts.push({ title: 'Loudness', output: { kind: 'kv', hero: true, rows: loudnessKv({ integrated: local.integrated, range: local.range, truePeak: local.truePeakDb, momentaryMax: local.momentaryMax, shortTermMax: local.shortTermMax }, 'This device (ITU-R BS.1770-4 gating, 4x oversampled peak)') } });
        if (info) {
          const tags = tagRows(info);
          if (tags.length) parts.push({ title: 'Tags', output: { kind: 'kv', rows: tags } });
          if (info.cover) parts.push({ title: 'Cover art', output: { kind: 'image', blob: dataUrlBlob(info.cover), filename: rename(f.name, '-cover', 'jpg') } });
          parts.push({ title: 'Streams', output: { kind: 'table', ...streamTable(info), filename: 'streams.csv' } });
          const { loudness: _l, cover: _c, ...raw } = info;
          parts.push({ title: 'Raw ffprobe', output: { kind: 'code', language: 'json', value: JSON.stringify(raw, null, 2), filename: 'ffprobe.json' } });
        } else {
          const why = probed.status === 'rejected' && !isOffline(probed.reason) ? `The backend could not read this file: ${(probed.reason as Error).message}` : 'The Devvy backend is offline. Start it to add codec, bitrate, container, tags and cover art (read with ffprobe).';
          parts.push({ title: 'Notes', output: { kind: 'kv', rows: [{ label: 'Note', value: why }] } });
        }
        if (!pcm) parts.push({ title: 'Notes', output: { kind: 'kv', rows: [{ label: 'Note', value: 'This device could not decode the file, so sample-level details (peaks, clipping, DC offset) are not shown.' }] } });
        return { kind: 'multi', parts };
      } },
    { id: 'audio-waveform', name: 'Waveform image', description: 'Draw the waveform of an audio file as a PNG at any size. Runs on this device.',
      keywords: ['waveform', 'wave', 'png', 'visualise', 'podcast art'], inputs: audioIn,
      options: [
        ...sizeOpts,
        { id: 'style', label: 'Style', kind: 'select', default: 'filled', choices: [{ value: 'filled', label: 'True waveform' }, { value: 'mirror', label: 'Mirrored envelope' }, { value: 'bars', label: 'Bars' }], help: "True waveform shows the real positive and negative swings. Mirrored envelope draws the loudness symmetrically above and below the centre line. Bars draws the same as separated rounded bars, the look used on podcast and music players." },
        { id: 'color', label: 'Wave colour', kind: 'color', default: '#10b981' },
        { id: 'transparent', label: 'Transparent background', kind: 'toggle' },
        { id: 'background', label: 'Background', kind: 'color', default: '#0f1115', showIf: (o) => !o.transparent },
        { id: 'split', label: 'One row per channel', kind: 'toggle', help: "Off mixes all channels into one wave. On draws left and right (or more) as separate rows." },
        { id: 'axis', label: 'Time axis', kind: 'toggle', default: true },
      ],
      help: {"summary": "Draws the waveform of an audio file (the picture of its loudness over time) as a PNG image. Use it for podcast artwork, video thumbnails, documentation, or to see at a glance where a recording is loud, quiet or silent.", "notes": ["The whole file is drawn across the full width, so a long file shows as a dense band; use a wider image for more detail.", "With a transparent background the PNG can be placed over any colour or picture.", "Pixel density multiplies the image size, capped at 12,000 x 8,000 pixels. The time labels do not grow with it.", "The file is decoded by this device, so it must be a format this device can play. Very long files need a lot of memory."]},
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const blob = await drawWaveform(await decodeFile(f), { ...imageSize(o), color: o.color, background: o.transparent ? 'transparent' : o.background, style: o.style, split: !!o.split, axis: !!o.axis });
        return { kind: 'image', blob, filename: rename(f.name, '-waveform', 'png') };
      } },
    { id: 'audio-spectrogram', name: 'Spectrogram image', description: 'Draw how the frequency content changes over time, on a linear, logarithmic or mel frequency scale, with a choice of colour map and analysis window. Runs on this device.',
      keywords: ['spectrogram', 'spectrum', 'fft', 'frequency', 'sonogram', 'mel', 'viridis', 'magma'], inputs: audioIn,
      options: [
        ...sizeOpts,
        { id: 'scaleY', label: 'Frequency scale', kind: 'select', default: 'log', help: 'Mel follows how pitch is heard and is the usual choice for speech; logarithmic shows musical octaves evenly; linear shows harmonics evenly.',
          choices: [{ value: 'log', label: 'Logarithmic (musical)' }, { value: 'mel', label: 'Mel (perceptual)' }, { value: 'linear', label: 'Linear' }] },
        { id: 'colors', label: 'Colour map', kind: 'select', default: 'magma', choices: [{ value: 'magma', label: 'Magma' }, { value: 'inferno', label: 'Inferno' }, { value: 'viridis', label: 'Viridis' },
          { value: 'heat', label: 'Heat' }, { value: 'grey', label: 'Greyscale' }, { value: 'grey-inverted', label: 'Greyscale, dark on white (print)' }].filter((c) => COLOR_MAPS[c.value]) },
        { id: 'fft', label: 'Window size', kind: 'select', default: '2048', help: 'Larger windows separate pitches better; smaller windows show timing better.',
          choices: ['256', '512', '1024', '2048', '4096', '8192', '16384'].map((v) => ({ value: v, label: `${Number(v).toLocaleString('en-US')} samples` })) },
        { id: 'window', label: 'Window shape', kind: 'select', default: 'hann', choices: [{ value: 'hann', label: 'Hann (general use)' }, { value: 'hamming', label: 'Hamming' }, { value: 'blackman-harris', label: 'Blackman-Harris (cleanest, widest)' }, { value: 'rectangular', label: 'Rectangular' }], help: "How each slice of audio is faded at its edges before analysis. Hann suits almost everything. Blackman-Harris hides smearing around loud tones at the cost of slightly thicker lines. Rectangular is only useful for test signals." },
        { id: 'min', label: 'Lowest frequency', kind: 'number', default: 0, min: 0, max: 20000, step: 10, unit: 'Hz', help: '0 starts at the bottom (20 Hz on the logarithmic scale).' },
        { id: 'max', label: 'Highest frequency', kind: 'number', default: 0, min: 0, max: 96000, step: 500, unit: 'Hz', help: '0 shows everything up to half the sample rate.' },
        { id: 'range', label: 'Dynamic range', kind: 'range', default: 90, min: 40, max: 140, step: 5, unit: ' dB', help: "How far below full level the colour scale reaches. Lower values hide quiet detail and noise; higher values show it." },
        { id: 'axis', label: 'Axes and level legend', kind: 'toggle', default: true },
      ],
      help: {"summary": "Draws a spectrogram: a picture with time running left to right, pitch (frequency) running bottom to top, and colour showing how strong each frequency is at each moment. Use it to find hum, hiss and clicks, to see whether a file really contains high frequencies, or to study speech and music.", "steps": ["Add an audio file.", "Pick a frequency scale: logarithmic for music, mel for speech, linear to look at the top of the range.", "Adjust Window size if notes look smeared (go larger) or fast events look blurred (go smaller)."], "notes": ["All channels are mixed to mono before analysis.", "Frequencies above half the sample rate cannot exist in a file, so that is the highest the picture goes.", "A sharp horizontal cut-off with nothing above it (often near 16 kHz) is a sign the audio was once a low-bitrate MP3 or similar, even if the file is now WAV or FLAC.", "With axes on, the scale on the left is in Hz (k means thousands) and the legend on the right gives the level in dB below full scale.", "The file is decoded by this device, so it must be a format this device can play. Very long files need a lot of memory."]},
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        const blob = await drawSpectrogram(await decodeFile(f), { ...imageSize(o), fftSize: Number(o.fft) || 2048, rangeDb: Number(o.range) || 90, minHz: Math.max(0, Number(o.min) || 0),
          maxHz: Math.max(0, Number(o.max) || 0), scale: o.scaleY, axis: !!o.axis, colors: o.colors, window: o.window });
        return { kind: 'image', blob, filename: rename(f.name, `-spectrogram-${o.scaleY}`, 'png') };
      } },
  ],
});
