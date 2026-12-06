import { defineTool, type KvRow, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { oneFile, rename } from '~/tools/_shared/files';
import { dbToGain, gain, gainToDb, normalize, peak, resampleTo, reverse, toMono, withChannels, type Loudness, type Pcm } from './_dsp';
import { decodeFile, renderSpeed } from './_audio';
import { runDeviceJob } from './_device';
import { ACODEC_NAME, engineRows, planAudioConvert } from './_engine';
import { AUDIO_ACCEPT, encodeParams, extOf, labelOf, LOUDNESS_PRESETS, loudnessTarget, saveOptions } from './_formats';
import { isAbort, isOffline } from './_jobs';
import { offload } from './_offload';
import { audioResult, deviceWithToast, jobWithToast } from './_progress';
import { engineOpt, enginePref, route } from './_route';

const audioIn = [{ id: 'file', kind: 'file' as const, label: 'Audio file', accept: AUDIO_ACCEPT, hint: 'MP3, WAV, FLAC, OGG, Opus, M4A and anything else this device can play. Edited on this device. WAV, and M4A, Opus and FLAC where the browser can encode them, are written here; MP3 and OGG Vorbis are encoded by the Devvy backend, which receives the edited audio.' }];
const backendIn = [{ id: 'file', kind: 'file' as const, label: 'Audio file', accept: `${AUDIO_ACCEPT},video/*`, hint: 'Any audio or video file ffmpeg can read. Processed by the Devvy backend on this machine, with a simpler on-device method when it is offline.' }];
const convertIn = [{ id: 'file', kind: 'file' as const, label: 'Audio file', accept: `${AUDIO_ACCEPT},video/*`, hint: 'Converted on this device when it can read the file and has the encoder (nothing is uploaded), otherwise by the Devvy backend on this machine. The Engine option decides; the result says which was used and why.' }];
const load = async (ctx: RunContext) => { const f = oneFile(ctx); return { f, pcm: await decodeFile(f) }; };
const db = (g: number) => (isFinite(gainToDb(g)) ? `${gainToDb(g).toFixed(1)} dB` : '-inf dB');
const lu = (v: number | null | undefined, unit: string) => (v == null || !isFinite(v) ? '-' : `${v.toFixed(1)} ${unit}`);
const OFFLINE = 'The Devvy backend is offline, so this was processed on this device.';
const SAVE_NOTE = "Save as: WAV is written on this device at the chosen bit depth. M4A (AAC), Opus and FLAC are encoded on this device when the browser has that encoder (most current browsers have AAC and Opus; few have FLAC), and by the Devvy backend otherwise. MP3 and OGG Vorbis are always encoded by the backend (ffmpeg): there is no freely licensed MP3 encoder for browsers, and browsers have no Vorbis encoder. Anything the backend encodes is uploaded to it as a full-precision copy. If the format cannot be made here and the backend is offline you get a 16-bit WAV instead, with a note saying why.";
const DECODE_NOTE = "The file is decoded by this device, so it must be a format this device can play. The whole file is held in memory uncompressed, so recordings of an hour or more need a lot of memory.";

/** Rows comparing loudness before and after, from either the backend's ebur128 numbers or the on-device meter. */
export function loudnessRows(before: Partial<Record<string, number | null>>, after: Partial<Record<string, number | null>>): KvRow[] {
  return [
    { label: 'Integrated loudness', value: `${lu(before.integrated_lufs, 'LUFS')}  to  ${lu(after.integrated_lufs, 'LUFS')}`, hint: 'Before and after' },
    { label: 'True peak', value: `${lu(before.true_peak_dbtp, 'dBTP')}  to  ${lu(after.true_peak_dbtp, 'dBTP')}` },
    { label: 'Loudness range', value: `${lu(before.range_lu, 'LU')}  to  ${lu(after.range_lu, 'LU')}` },
  ];
}
const meterRows = (l: Loudness) => ({ integrated_lufs: l.integrated, true_peak_dbtp: l.truePeakDb, range_lu: l.range });

const stretchOpts: OptionSpec[] = [
  { id: 'formant', label: 'Keep the character of voices', kind: 'toggle', default: true, help: 'Formant preservation: stops voices sounding like chipmunks or giants when the pitch moves. Needs the backend (Rubber Band).' },
  { id: 'transients', label: 'Attacks', kind: 'select', default: 'crisp', choices: [{ value: 'crisp', label: 'Crisp (drums, most music)' }, { value: 'mixed', label: 'Mixed' }, { value: 'smooth', label: 'Smooth (pads, solo voice)' }], help: "How the start of each note or drum hit is treated. Crisp keeps hits sharp; Smooth avoids a stuttering sound on sustained material. Used by the backend only." },
  { id: 'part', label: 'Process', kind: 'select', default: 'preview', choices: [{ value: 'preview', label: 'A 15 second preview' }, { value: 'whole', label: 'The whole file' }],
    help: 'Listen to a preview first, then switch to the whole file to export.' },
  { id: 'from', label: 'Preview starts at', kind: 'number', default: 0, min: 0, step: 1, unit: 's', showIf: (o) => o.part === 'preview' },
];

/** Pitch or tempo change: Rubber Band on the backend, WSOLA on this device when the backend is offline. */
async function stretch(ctx: RunContext, tempo: number, semitones: number, suffix: string): Promise<Output> {
  const f = oneFile(ctx), o = ctx.opt;
  const preview = o.part === 'preview';
  const from = Math.max(0, Number(o.from) || 0);
  const tag = `${suffix}${preview ? '-preview' : ''}`;
  try {
    const { blob, status } = await jobWithToast(ctx, preview ? 'Making a preview' : 'Stretching audio', 'audio-stretch', { file: f },
      { tempo, semitones, formant: !!o.formant, transients: o.transients, ...(preview ? { start: from, preview_seconds: 15 } : {}), ...encodeParams(o) });
    const media: Output = { kind: 'media', type: 'audio', blob, filename: rename(f.name, tag, extOf(encodeParams(o).format)) };
    const engine = status.extra?.engine === 'rubberband' ? 'Rubber Band (high quality)' : 'ffmpeg atempo (this ffmpeg has no Rubber Band)';
    return { kind: 'multi', parts: [{ title: preview ? 'Preview' : 'Audio', output: media }, { title: 'Details', output: { kind: 'kv', rows: [
      { label: 'Engine', value: engine },
      { label: 'Formants', value: status.extra?.formant_preserved ? 'Preserved' : 'Shifted with the pitch' },
      { label: 'Result', value: preview ? '15 second preview. Set Process to "The whole file" to export.' : 'Whole file' },
    ] } }] };
  } catch (e) {
    if (isAbort(e) || !isOffline(e)) throw e;
    let pcm = await decodeFile(f);
    if (preview) pcm = { sampleRate: pcm.sampleRate, channels: pcm.channels.map((c) => c.slice(Math.round(from * pcm.sampleRate), Math.round((from + 15) * pcm.sampleRate))) };
    if (!pcm.channels[0].length) throw new Error('The preview start is past the end of the file.');
    let out = tempo !== 1 ? await offload('timeStretch', pcm, tempo) : pcm;
    if (semitones) out = await offload('pitchShift', out, semitones);
    return audioResult(ctx, out, f.name, tag, [], [`${OFFLINE} It used a simpler time-stretch (WSOLA) without formant preservation; start the backend for Rubber Band quality.`]);
  }
}

export default defineTool({
  id: 'audio-edit', name: 'Audio Editor', category: 'media', icon: 'AudioLines',
  description: 'Change volume, normalise loudness, reverse, change speed, pitch and tempo, and convert audio. Results can be saved as WAV, MP3, M4A, Opus, OGG or FLAC.',
  keywords: ['audio', 'sound', 'mp3', 'wav', 'music', 'podcast'],
  modes: [
    { id: 'audio-volume', name: 'Volume', usesBackendWhenAvailable: true, description: 'Make audio louder or quieter by a number of decibels. The edit is made on this device; saving as anything other than WAV sends the edited audio to the backend to be encoded.',
      keywords: ['gain', 'louder', 'quieter', 'boost', 'amplify'], inputs: audioIn,
      options: [
        { id: 'db', label: 'Change', kind: 'range', default: 6, min: -30, max: 30, step: 0.5, unit: 'dB', help: '+6 dB doubles the level, -6 dB halves it.' },
        { id: 'limit', label: 'Stop before it clips', kind: 'toggle', default: true, help: 'Reduces the boost so the loudest peak stays just under full scale.' },
        ...saveOptions(),
      ],
      help: { summary: "Makes a whole audio file louder or quieter by a fixed number of decibels (dB, the unit for sound level). Use it when a recording is too quiet or too loud throughout.",
        steps: ["Add an audio file.", "Set Change: positive values make it louder, negative values quieter.", "Check the Levels tab: it shows the change that was applied and the loudest peak before and after."],
        example: {"input": "A file whose loudest peak is -3.0 dB, Change +6 dB, \"Stop before it clips\" on", "output": "Applied change 3.0 dB, Peak after -0.0 dB", "note": "The boost is cut back so the loudest peak ends at 99.9% of full scale."},
        notes: ["Clipping is what happens when a sound is pushed past the loudest level a file can hold: the tops of the wave are cut flat and it sounds distorted. With \"Stop before it clips\" off, the Levels tab tells you if this happened.", "The same change is applied to every moment of the file. To match a loudness standard, use Normalise instead.", DECODE_NOTE, SAVE_NOTE] },
      run: async (ctx) => {
        const { f, pcm } = await load(ctx);
        const pk = peak(pcm);
        let g = dbToGain(Number(ctx.opt.db));
        const capped = ctx.opt.limit && pk * g > 0.999;
        if (capped) g = 0.999 / pk;
        return audioResult(ctx, gain(pcm, g), f.name, '-volume', [{ title: 'Levels', output: { kind: 'kv', rows: [
          { label: 'Applied change', value: db(g), hint: capped ? 'Reduced to avoid clipping' : undefined },
          { label: 'Peak before', value: db(pk) }, { label: 'Peak after', value: db(Math.min(1, pk * g)) },
          { label: 'Clipping', value: pk * g > 1 ? 'Yes, peaks are flattened at full scale' : 'None' },
        ] } }]);
      } },
    { id: 'normalize-audio', name: 'Normalise', usesBackendWhenAvailable: true, live: false,
      description: 'Bring a file to a target loudness (EBU R128, the measure streaming services use) or a target peak. On the backend, loudness uses ffmpeg\'s two-pass loudnorm. On this device it is measured to the same standard (ITU-R BS.1770), raised with one steady gain, and a look-ahead true-peak limiter catches only the peaks that would pass the limit.',
      keywords: ['normalize', 'loudness', 'level', 'peak', 'lufs', 'r128', 'loudnorm', 'spotify', 'youtube', 'podcast'], inputs: audioIn,
      options: [
        { id: 'engine', label: 'Engine', kind: 'select', default: 'auto', showIf: (o) => o.mode === 'loudness', choices: [{ value: 'auto', label: 'Automatic (backend when it is running)' }, { value: 'device', label: 'This device (gain and true-peak limiter)' }, { value: 'backend', label: 'Backend (ffmpeg loudnorm)' }],
          help: 'This device: nothing is uploaded; the file must be one this device can play and is held in memory. Backend: the file is uploaded; any format ffmpeg reads, and long files use little memory. Both reach the target without clipping.' },
        { id: 'mode', label: 'Method', kind: 'select', default: 'loudness', choices: [{ value: 'loudness', label: 'Loudness (EBU R128, LUFS)' }, { value: 'peak', label: 'Loudest peak' }, { value: 'rms', label: 'Average level (RMS)' }], help: "Loudness matches how loud the file sounds to a listener and is what streaming services use. Loudest peak raises the file until its highest point reaches the target. Average level uses the plain mathematical average (RMS) of the signal." },
        { id: 'preset', label: 'Target', kind: 'select', default: 'spotify', showIf: (o) => o.mode === 'loudness',
          choices: [...Object.entries(LOUDNESS_PRESETS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom' }] },
        { id: 'lufs', label: 'Integrated loudness', kind: 'range', default: -16, min: -40, max: -6, step: 0.5, unit: ' LUFS', showIf: (o) => o.mode === 'loudness' && o.preset === 'custom', help: "The loudness of the whole file. Closer to 0 is louder: -14 suits music streaming, -16 podcasts, -23 European broadcast." },
        { id: 'peak', label: 'True peak limit', kind: 'range', default: -1, min: -9, max: 0, step: 0.1, unit: ' dBTP', showIf: (o) => o.mode === 'loudness' && o.preset === 'custom', help: "The highest level the wave may reach between samples. -1 dBTP leaves room for MP3 and AAC encoding, which can raise peaks slightly." },
        { id: 'dynamics', label: 'Keep the original dynamics', kind: 'toggle', default: true, showIf: (o) => o.mode === 'loudness',
          help: 'Backend: applies one steady gain when the peaks allow it; if the target cannot be reached without clipping, loudnorm adjusts the level over time instead. This device always keeps the dynamics: it applies one gain and limits only the peaks that pass the ceiling.' },
        { id: 'target', label: 'Target level', kind: 'range', default: -1, min: -30, max: 0, step: 0.5, unit: ' dBFS', showIf: (o) => o.mode !== 'loudness',
          help: 'For average level, around -18 to -14 dBFS suits speech and music. The peak is never pushed past full scale.' },
        ...saveOptions(),
      ],
      help: { summary: "Brings a file to a standard loudness so it plays at the same level as other material, or raises it until its loudest peak reaches a chosen level. Use it before publishing music or a podcast, or to even out files recorded at different levels.",
        steps: ["Add an audio file.", "Choose a Method. For Loudness, pick the service you are publishing to, or Custom to enter your own target.", "Press Run.", "Read the Loudness or Levels tab to see the measurements before and after."],
        notes: ["LUFS is the unit for how loud something sounds over time (closer to 0 is louder). EBU R128 is the broadcast standard that defines how it is measured. True peak (dBTP) is the highest point of the wave, including between samples. Loudness range (LU) is the difference between the quiet and loud parts.", "Loudness method with the backend running: the file is uploaded to the Devvy backend and processed by ffmpeg loudnorm in two passes. If a single volume change would push peaks past the limit, it adjusts the level over time so the target is still reached. Any file ffmpeg can read works.", "Loudness method on this device (chosen with Engine, or used automatically when the backend is offline): two stages. First the loudness of the whole file is measured to ITU-R BS.1770 (K-weighting, 400 ms blocks, absolute and relative gating) and one steady gain moves it to the target. Second, a look-ahead true-peak limiter (4x oversampled peak detection, 5 ms look-ahead) turns down only the moments that would pass the true peak limit, and the gain is corrected until the measured result is on target. The Loudness tab shows the measurements before and after, and how hard the limiter worked.", "A file that is one steady tone, or is already squashed flat, cannot be made louder than its peaks allow by any method: the result is then as loud as the limit permits and a note says how far short of the target it is. A limiter working by more than about 6 dB is audible as pumping; choose a lower target if the Loudness tab shows that.", "On this device the file must be one this device can play and is held in memory uncompressed, so recordings over an hour or so are better sent to the backend.", "Loudest peak and Average level always run on this device and never push the peak past full scale.", "With \"Keep the original dynamics\" off, the backend always adjusts the level over time, which can change the balance between quiet and loud passages. This switch has no effect on this device.", SAVE_NOTE] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt;
        if (o.mode !== 'loudness') {
          const pcm = await decodeFile(f);
          const target = Number(o.target);
          const r = normalize(pcm, target, o.mode);
          return audioResult(ctx, r.pcm, f.name, '-normalised', [{ title: 'Levels', output: { kind: 'kv', rows: [
            { label: 'Applied change', value: `${r.gainDb >= 0 ? '+' : ''}${r.gainDb.toFixed(2)} dB` },
            { label: 'Target', value: `${target} dBFS ${o.mode === 'rms' ? 'average' : 'peak'}` },
            { label: 'Peak before', value: db(peak(pcm)) }, { label: 'Peak after', value: db(peak(r.pcm)) },
          ] } }]);
        }
        const t = loudnessTarget(o);
        if (!isFinite(t.lufs) || !isFinite(t.peak)) throw new Error('Enter a target loudness and a true peak limit.');
        const pref = enginePref(o);
        const onDevice = async (why: string): Promise<Output> => {
          const pcm = await decodeFile(f);
          const r = await offload('normalizeLoudness', pcm, t.lufs, t.peak, true);
          const notes = [`${why} Loudness was measured here to ITU-R BS.1770 and ${r.limited ? 'a steady gain was followed by a true-peak limiter' : 'one steady gain was applied'}.`];
          if (!r.reached) notes.push(`The result is ${lu(r.after.integrated, 'LUFS')}, not ${t.lufs} LUFS. This audio cannot be made louder without its peaks passing ${t.peak} dBTP: it is too even (a steady tone, or already heavily compressed) for a limiter to make room. Choose a lower target or a higher peak limit.`);
          else if (r.reductionDb > 6) notes.push(`The limiter had to turn peaks down by up to ${r.reductionDb.toFixed(1)} dB to reach this target, which can be heard as pumping. A target a few LU lower will sound cleaner.`);
          return audioResult(ctx, r.pcm, f.name, '-normalised', [{ title: 'Loudness', output: { kind: 'kv', rows: [...loudnessRows(meterRows(r.before), meterRows(r.after)),
            { label: 'Target', value: `${t.lufs} LUFS, true peak under ${t.peak} dBTP` },
            { label: 'How', value: r.limited ? `Gain of ${r.gainDb >= 0 ? '+' : ''}${r.gainDb.toFixed(2)} dB, then a true-peak limiter` : `One steady gain of ${r.gainDb >= 0 ? '+' : ''}${r.gainDb.toFixed(2)} dB`,
              hint: r.limited ? `Deepest gain reduction ${r.reductionDb.toFixed(1)} dB. Measured and limited on this device.` : 'No peak needed limiting. Measured on this device.' }] } }], notes);
        };
        if (pref === 'device') return onDevice('Processed on this device, as chosen.');
        try {
          const { blob, status } = await jobWithToast(ctx, 'Normalising loudness', 'audio-normalize', { file: f },
            { mode: 'loudness', target_lufs: t.lufs, true_peak: t.peak, keep_dynamics: !!o.dynamics, ...encodeParams(o) });
          const x = status.extra ?? {};
          return { kind: 'multi', parts: [
            { title: 'Audio', output: { kind: 'media', type: 'audio', blob, filename: rename(f.name, '-normalised', extOf(encodeParams(o).format)) } },
            { title: 'Loudness', output: { kind: 'kv', rows: [...loudnessRows(x.before ?? {}, x.after ?? {}),
              { label: 'Target', value: `${t.lufs} LUFS, true peak under ${t.peak} dBTP` },
              { label: 'How', value: x.method === 'dynamic' ? 'Level adjusted over time (a steady gain would have pushed peaks past the limit)' : `One steady gain of ${x.gain_db >= 0 ? '+' : ''}${x.gain_db} dB`, hint: 'ffmpeg loudnorm, two passes' },
            ] } },
          ] };
        } catch (e) {
          if (isAbort(e) || !isOffline(e) || pref === 'backend') throw e;
          return onDevice(OFFLINE);
        }
      } },
    { id: 'reverse-audio', name: 'Reverse', usesBackendWhenAvailable: true, description: 'Play an audio file backwards. The edit is made on this device; saving as anything other than WAV sends the edited audio to the backend to be encoded.', keywords: ['backwards', 'backmasking'], inputs: audioIn, options: saveOptions(),
      help: { summary: "Plays an audio file backwards, from the last sample to the first. Used for sound effects and for checking recordings for reversed speech.", notes: [DECODE_NOTE, SAVE_NOTE] },
      run: async (ctx) => { const { f, pcm } = await load(ctx); return audioResult(ctx, reverse(pcm), f.name, '-reversed'); } },
    { id: 'stereo-to-mono', name: 'Stereo to mono', usesBackendWhenAvailable: true, description: 'Fold a stereo file down to a single channel. The edit is made on this device; saving as anything other than WAV sends the edited audio to the backend to be encoded.', keywords: ['mono', 'downmix', 'channels'], inputs: audioIn,
      options: [{ id: 'mix', label: 'Use', kind: 'select', default: 'average', choices: [{ value: 'average', label: 'Both channels, mixed' }, { value: 'left', label: 'Left channel only' }, { value: 'right', label: 'Right channel only' }] }, ...saveOptions()],
      help: { summary: "Turns a stereo file (separate left and right channels) into mono (one channel). Use it for voice recordings, for a file where only one side has sound, or to halve the size of a WAV.",
        notes: ["\"Both channels, mixed\" averages left and right. Sounds that are opposite in the two channels cancel out and can become quieter or vanish; if that happens, choose one channel instead.", "Files with more than two channels: the mix uses every channel, \"Left\" takes the first and \"Right\" the second.", DECODE_NOTE, SAVE_NOTE] },
      run: async (ctx) => { const { f, pcm } = await load(ctx); return audioResult(ctx, toMono(pcm, ctx.opt.mix), f.name, '-mono'); } },
    { id: 'audio-speed', name: 'Speed (tape style)', usesBackendWhenAvailable: true, description: 'Play faster or slower. The pitch rises and falls with the speed, like a tape or record. The change is made on this device with the browser\'s resampler; saving as anything other than WAV sends the result to the backend to be encoded.',
      keywords: ['faster', 'slower', 'playback rate', 'nightcore', 'chipmunk', 'vaporwave', 'slowed'], inputs: audioIn,
      options: [
        { id: 'speed', label: 'Speed', kind: 'range', default: 1.25, min: 0.25, max: 4, step: 0.05, unit: 'x', help: 'To change speed without changing pitch, use the Tempo mode.' },
        ...saveOptions(),
      ],
      help: { summary: "Plays audio faster or slower the way a tape or record does: the pitch goes up when it is faster and down when it is slower. Use it for \"sped up\" and \"slowed\" versions of a song.",
        example: {"input": "A 60 second file, Speed 2x", "output": "A 30 second file; Details shows Pitch change +12.00 semitones", "note": "A semitone is one step on a piano keyboard; 12 semitones is one octave."},
        notes: ["To change speed without changing pitch use Tempo (keep pitch). To change pitch without changing length use Pitch (keep length).", DECODE_NOTE, SAVE_NOTE] },
      run: async (ctx) => {
        const { f, pcm } = await load(ctx);
        const speed = Number(ctx.opt.speed);
        if (!(speed >= 0.1 && speed <= 10)) throw new Error('Speed must be between 0.1x and 10x.');
        const semis = 12 * Math.log2(speed);
        return audioResult(ctx, speed === 1 ? pcm : await renderSpeed(pcm, speed), f.name, `-${speed}x`, [{ title: 'Details', output: { kind: 'kv', rows: [
          { label: 'Pitch change', value: `${semis >= 0 ? '+' : ''}${semis.toFixed(2)} semitones` },
        ] } }]);
      } },
    { id: 'audio-converter', name: 'Convert format', usesBackendWhenAvailable: true, live: false,
      description: 'Convert between MP3, M4A (AAC), Opus, OGG, FLAC and WAV with a chosen bitrate or VBR quality. Also pulls the sound out of a video file. M4A, Opus, FLAC and WAV are made on this device when the browser has the encoder; MP3 and OGG Vorbis, and anything this device cannot read, use ffmpeg on the backend.',
      keywords: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'bitrate', 'transcode', 'vbr'], inputs: convertIn,
      options: [engineOpt, ...saveOptions('mp3'),
        { id: 'rate', label: 'Sample rate', kind: 'select', default: '0', choices: [{ value: '0', label: 'Same as source' }, ...['22050', '32000', '44100', '48000', '88200', '96000'].map((v) => ({ value: v, label: `${Number(v).toLocaleString('en-US')} Hz` }))], help: "How many measurements of the sound are stored per second. 44,100 Hz is CD quality and 48,000 Hz is the video standard. Leave it alone unless something needs a particular rate." },
        { id: 'channels', label: 'Channels', kind: 'select', default: '0', choices: [{ value: '0', label: 'Same as source' }, { value: '1', label: 'Mono' }, { value: '2', label: 'Stereo' }] },
        { id: 'tags', label: 'Tags (title, artist, ...)', kind: 'select', default: 'keep', choices: [{ value: 'keep', label: 'Keep' }, { value: 'strip', label: 'Remove' }] },
      ],
      help: { summary: "Converts an audio file to MP3, M4A (AAC), Opus, OGG Vorbis, FLAC or WAV, and can pull the sound out of a video file. Use it when a device or app will not play the format you have, or to make a smaller file.",
        steps: ["Add an audio or video file.", "Choose the format under Save as, then a bitrate or quality for MP3, M4A, Opus and OGG, or a bit depth for WAV and FLAC.", "Press Run."],
        notes: ["Bitrate is how much data is used for each second of sound, in kbps: higher sounds better and makes a larger file. 192 kbps MP3 is fine for most listening. VBR (variable bitrate) lets the encoder use more data on complex passages and less on simple ones.", "MP3, M4A, Opus and OGG are lossy: they discard detail to save space. Converting from one lossy format to another loses a little more each time, and converting a lossy file to FLAC or WAV does not bring the detail back.", "On this device (Engine: This device, or Automatic when it can): the file is read and written by the mediabunny library using the browser's own decoders and encoders. Nothing is uploaded. It makes WAV in any browser, and M4A (AAC), Opus and FLAC where the browser has that encoder. Tags and cover art are kept unless you remove them. It reads MP3, WAV, FLAC, Ogg, M4A, AAC, and the sound of MP4, MOV, MKV and WebM video. Surround sound is only encoded here as WAV or FLAC.", "MP3 is always made by the backend: the MP3 encoders that exist for browsers are LGPL-licensed, and there is no permissively licensed one. OGG Vorbis is also backend-only, because browsers have no Vorbis encoder. With Automatic these two go to the backend and the Details tab says why.", "On the backend: the file is uploaded to the Devvy backend and converted by ffmpeg. All six formats are available, any audio or video file ffmpeg can read is accepted, VBR quality scales are used for MP3 and Vorbis, and long files finish quickly.", "If the backend is needed but offline: files this device can play are converted to a 16-bit WAV instead, with a note saying so. Tags are not carried over in that case. The sample rate and channel choices still apply.", "For a video with several soundtracks, use Extract audio on the Video Tools screen, which lets you pick the track."] },
      run: async (ctx) => {
        const f = oneFile(ctx), o = ctx.opt, p = encodeParams(o);
        const r = await route(ctx, f, (probe, caps) => planAudioConvert({ format: p.format, bitrate: p.bitrate, sampleRate: Number(o.rate) || 0, channels: Number(o.channels) || 0, stripTags: o.tags === 'strip', bitDepth: p.bit_depth === 24 ? 24 : p.bit_depth === 32 ? 32 : 16 }, probe, caps));
        const detail = (rows: KvRow[] = [], notes: string[] = []) => ({ title: 'Details', output: { kind: 'kv' as const, rows: [...rows, ...engineRows(r.choice, notes)] } });
        if (r.choice.engine === 'device') {
          const d = await deviceWithToast(ctx, `Converting to ${labelOf(p.format)}`, (run) => runDeviceJob(f, r.job!, r.probe!, r.caps, run));
          return { kind: 'multi', parts: [{ title: 'Audio', output: { kind: 'media', type: 'audio', blob: d.blob, filename: rename(f.name, '', extOf(p.format)) } },
            detail([{ label: 'Result', value: `Encoded as ${ACODEC_NAME[d.acodec ?? ''] ?? labelOf(p.format)}` }], d.notes)] };
        }
        try {
          const { blob } = await jobWithToast(ctx, `Converting to ${p.format.toUpperCase()}`, 'audio-convert', { file: f }, { ...p, sample_rate: o.rate, channels: o.channels, metadata: o.tags });
          return { kind: 'multi', parts: [{ title: 'Audio', output: { kind: 'media', type: 'audio', blob, filename: rename(f.name, '', extOf(p.format)) } }, detail()] };
        } catch (e) {
          if (isAbort(e) || !isOffline(e)) throw e;
          let pcm: Pcm = await decodeFile(f);
          if (Number(o.rate)) pcm = resampleTo(pcm, Number(o.rate));
          if (o.channels === '1') pcm = toMono(pcm); else if (o.channels === '2') pcm = withChannels(pcm, 2);
          return audioResult(ctx, pcm, f.name, '', [], p.format === 'wav' ? [OFFLINE] : []);
        }
      } },
    { id: 'audio-pitch', name: 'Pitch (keep length)', runsOn: 'backend',
      description: 'Shift the pitch up or down without changing how long the audio lasts. Uses the Rubber Band time-stretcher on the backend, with optional formant preservation; offline, a simpler on-device method is used.',
      keywords: ['pitch shift', 'transpose', 'key change', 'semitones', 'rubberband', 'formant'], inputs: backendIn,
      options: [
        { id: 'semitones', label: 'Shift', kind: 'range', default: 2, min: -12, max: 12, step: 1, unit: ' semitones', help: '12 semitones is one octave.' },
        { id: 'cents', label: 'Fine tune', kind: 'range', default: 0, min: -100, max: 100, step: 1, unit: ' cents', help: "A cent is one hundredth of a semitone. Use it to correct a recording that is slightly out of tune." },
        ...stretchOpts, ...saveOptions('mp3')],
      help: { summary: "Raises or lowers the pitch of audio without making it longer or shorter. Use it to move a song into a different key, or to correct a recording that plays slightly sharp or flat.",
        steps: ["Add an audio or video file.", "Set Shift in semitones (one semitone is one step on a piano keyboard) and, if needed, Fine tune.", "Leave Process on \"A 15 second preview\" and press Run to hear the result.", "When it sounds right, set Process to \"The whole file\" and press Run again."],
        notes: ["With the backend running: the file is uploaded and processed by the Rubber Band time-stretcher in ffmpeg, which keeps drums sharp and, with \"Keep the character of voices\" on, stops voices sounding unnaturally thin or deep. Any file ffmpeg can read works and the result is saved in the format you chose. If the ffmpeg on the machine was built without Rubber Band, a plainer method is used and the Details tab says so.", "With the backend offline: this device uses a simpler method (WSOLA). Voices change character as the pitch moves, large shifts can sound grainy or echoey, the Attacks and voice options are ignored, and a long file takes noticeably longer. The file must be one this device can play, and the result is saved as 16-bit WAV unless you chose WAV. A note in the result tells you this happened.", "Shifts of more than a few semitones sound less natural with either method.", "The preview is 15 seconds from \"Preview starts at\". The file name of a preview ends in -preview."] },
      run: (ctx) => {
        oneFile(ctx);
        const semis = Number(ctx.opt.semitones) + (Number(ctx.opt.cents) || 0) / 100;
        if (!isFinite(semis) || Math.abs(semis) > 24) throw new Error('The shift must be between -24 and 24 semitones.');
        return stretch(ctx, 1, semis, '-pitch');
      } },
    { id: 'audio-tempo', name: 'Tempo (keep pitch)', runsOn: 'backend',
      description: 'Make audio faster or slower without changing its pitch. Uses the Rubber Band time-stretcher on the backend; offline, a simpler on-device method is used.',
      keywords: ['time stretch', 'bpm', 'speed up', 'slow down', 'rubberband'], inputs: backendIn,
      options: [{ id: 'tempo', label: 'Tempo', kind: 'range', default: 1.25, min: 0.25, max: 4, step: 0.01, unit: 'x' },
        { id: 'bpm', label: 'Original BPM (optional)', kind: 'number', default: 0, min: 0, max: 400, step: 1, unit: 'BPM', help: 'Enter the tempo of the source to see the new BPM in the result.' },
        ...stretchOpts.filter((s) => s.id !== 'formant'), ...saveOptions('mp3')],
      help: { summary: "Makes audio faster or slower without changing its pitch. Use it to fit music to a different tempo, to slow a passage down for practice or transcription, or to shorten a spoken recording.",
        steps: ["Add an audio or video file.", "Set Tempo: 1.25x is a quarter faster, 0.5x is half speed.", "Leave Process on \"A 15 second preview\" and press Run to hear the result.", "When it sounds right, set Process to \"The whole file\" and press Run again."],
        example: {"input": "Tempo 1.25x, Original BPM 120", "output": "Details shows New tempo 150.0 BPM", "note": "BPM is beats per minute. The BPM field only adds this line to the result; it does not change the audio."},
        notes: ["With the backend running: the file is uploaded and processed by the Rubber Band time-stretcher in ffmpeg, which keeps drum hits sharp and sustained notes smooth. Any file ffmpeg can read works and the result is saved in the format you chose. If the ffmpeg on the machine was built without Rubber Band, a plainer method is used and the Details tab says so.", "With the backend offline: this device uses a simpler method (WSOLA). Drums can sound doubled and sustained notes can warble, more so the further the tempo is from 1x; the Attacks option is ignored and a long file takes noticeably longer. The file must be one this device can play, and the result is saved as 16-bit WAV unless you chose WAV. A note in the result tells you this happened.", "For the tape effect where pitch follows speed, use Speed (tape style)."] },
      run: async (ctx) => {
        oneFile(ctx);
        const tempo = Number(ctx.opt.tempo);
        if (!(tempo >= 0.25 && tempo <= 4)) throw new Error('Tempo must be between 0.25x and 4x.');
        const out = await stretch({ ...ctx, opt: { ...ctx.opt, formant: false } }, tempo, 0, '-tempo');
        const bpm = Number(ctx.opt.bpm);
        if (bpm > 0 && out.kind === 'multi') {
          const details = out.parts.find((p) => p.title === 'Details')?.output;
          if (details?.kind === 'kv') details.rows.push({ label: 'New tempo', value: `${(bpm * tempo).toFixed(1)} BPM`, hint: `From ${bpm} BPM` });
        }
        return out;
      } },
  ],
});
