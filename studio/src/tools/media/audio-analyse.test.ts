import { describe, expect, it } from 'vitest';
import { Idle, type RunContext } from '~/core/types';
import { wavInfo, encodeWav } from './_wav';
import { fakeBackend, fakeDecoder } from './_testkit';
import tool, { codecRows, dataUrlBlob, imageSize, inspectRows, loudnessKv, loudnessVerdict } from './audio-analyse';

describe('Audio Analyser', () => {
  const stereo = { sampleRate: 48000, channels: [Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / 48000)), new Float32Array(48000).fill(1)] };
  it('lists duration, format and levels', () => {
    const rows = inspectRows(stereo, { name: 'a.mp3', size: 16000, type: 'audio/mpeg' });
    const get = (label: string) => rows.find((r) => r.label === label)?.value;
    expect(rows[0]).toMatchObject({ label: 'Duration', value: '0:01', hint: '1.000 seconds' });
    expect(get('Channels')).toBe('2 (Stereo)');
    expect(get('Sample rate')).toBe('48,000 Hz');
    expect(get('Samples per channel')).toBe('48,000');
    expect(get('Average bitrate')).toBe('128 kbps');
    expect(get('Peak level')).toBe('0.00 dBFS');
    expect(get('Left peak / RMS')).toBe('-6.02 dBFS / -9.03 dBFS');
    expect(get('Right clipped samples')).toBe('48,000');
    expect(get('Right DC offset')).toBe('100.000 %');
    expect(get('Left clipped samples')).toBe('0');
  });
  it('prefers the WAV header for sample rate and bit depth', () => {
    const header = wavInfo(encodeWav({ sampleRate: 22050, channels: [new Float32Array(4)] }));
    const rows = inspectRows({ sampleRate: 48000, channels: [new Float32Array(48000)] }, { name: 'a.wav', size: 100, type: 'audio/wav' }, header);
    expect(rows.find((r) => r.label === 'Sample rate')).toMatchObject({ value: '22,050 Hz', hint: 'From the WAV header' });
    expect(rows.find((r) => r.label === 'Bit depth')?.value).toBe('16-bit PCM');
    expect(rows.find((r) => r.label === 'Peak level')?.value).toBe('Silent');
    expect(rows.find((r) => r.label === 'Channels')?.value).toBe('1 (Mono)');
  });
  it('is idle until a file is chosen', async () => {
    const ctx: RunContext = { input: {}, files: {}, opt: {}, api: {} as RunContext['api'], signal: new AbortController().signal };
    for (const mode of tool.modes!) await expect(Promise.resolve().then(() => mode.run(ctx))).rejects.toBeInstanceOf(Idle);
  });
  it('works out the image size from presets, custom sizes and pixel density', () => {
    expect(imageSize({ size: '1200x300', scale: '1' })).toEqual({ width: 1200, height: 300 });
    expect(imageSize({ size: '1920x1080', scale: '2' })).toEqual({ width: 3840, height: 2160 });
    expect(imageSize({ size: 'custom', width: 5000, height: 700, scale: '3' })).toEqual({ width: 12000, height: 2100 });   // capped at what a canvas can hold
    expect(() => imageSize({ size: 'custom', width: 10, height: 700 })).toThrow(/at least 64 pixels/);
    for (const id of ['audio-waveform', 'audio-spectrogram']) expect(tool.modes!.find((m) => m.id === id)!.options!.map((o) => o.id)).toEqual(expect.arrayContaining(['size', 'width', 'height', 'scale']));
    const spec = tool.modes!.find((m) => m.id === 'audio-spectrogram')!.options!;
    const choices = (id: string) => { const o = spec.find((x) => x.id === id)!; return o.kind === 'select' ? o.choices.map((c) => c.value) : []; };
    expect(choices('scaleY')).toEqual(['log', 'mel', 'linear']); expect(choices('colors')).toEqual(['magma', 'inferno', 'viridis', 'heat', 'grey', 'grey-inverted']);
    expect(choices('fft')).toContain('16384'); expect(choices('window')).toContain('blackman-harris');
  });
  it('explains loudness readings', () => {
    expect(loudnessVerdict(-14.3)).toMatch(/At the -14 LUFS level/); expect(loudnessVerdict(-8)).toMatch(/6.0 LU louder.*turn it down/); expect(loudnessVerdict(-23)).toMatch(/9.0 LU quieter/);
    expect(loudnessVerdict(null)).toMatch(/too short/); expect(loudnessVerdict(-Infinity)).toMatch(/too short/);
    const rows = loudnessKv({ integrated: -9.2, range: 5.1, truePeak: 0.3, shortTermMax: -7 }, 'test');
    expect(rows.map((r) => r.value)).toEqual(['-9.2 LUFS', '0.3 dBTP', '5.1 LU', '-7.0 LUFS', 'test']);
    expect(rows[1].hint).toMatch(/may clip/);
  });
  it('lists codec details from ffprobe', () => {
    const rows = codecRows({ format: { format_name: 'mp3', format_long_name: 'MP2/3 (MPEG audio layer 2/3)', bit_rate: '192000' },
      streams: [{ codec_type: 'video', codec_name: 'mjpeg' }, { codec_type: 'audio', codec_name: 'mp3', sample_rate: '44100', channel_layout: 'stereo', bit_rate: '191000' }] });
    expect(rows.map((r) => [r.label, r.value])).toEqual([['Container', 'MP2/3 (MPEG audio layer 2/3)'], ['Codec', 'mp3'], ['Bitrate', '191 kbps'], ['Source sample rate', '44,100 Hz'], ['Channel layout', 'stereo']]);
    expect(codecRows({ format: { bit_rate: '900000' }, streams: [{ codec_type: 'audio', codec_name: 'flac', bits_per_raw_sample: '24' }] }).map((r) => r.value)).toEqual(['-', 'flac', '900 kbps', '24-bit']);
  });
  it('turns cover art into an image', async () => {
    const b = dataUrlBlob('data:image/png;base64,iVBORw==');
    expect(b.type).toBe('image/png'); expect(new Uint8Array(await b.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  });
  const inspector = tool.modes!.find((m) => m.id === 'audio-inspector')!;
  const song = () => new File(['xx'], 'song.mp3', { type: 'audio/mpeg' });
  const probe = { format: { format_name: 'mp3', duration: '2.0', bit_rate: '128000', tags: { title: 'Demo', artist: 'Someone' } }, streams: [{ index: 0, codec_type: 'audio', codec_name: 'mp3', sample_rate: '48000', channels: 1, bit_rate: '128000' }], chapters: [],
    loudness: { integrated_lufs: -18.4, range_lu: 3.2, true_peak_dbtp: -2.5 }, cover: 'data:image/jpeg;base64,/9j/' };
  const titles = (o: Awaited<ReturnType<typeof inspector.run>>) => (o.kind === 'multi' ? o.parts.map((p) => p.title) : []);
  it('combines on-device levels with ffprobe details when the backend is up', async () => {
    const restore = fakeDecoder(48000, [Float32Array.from({ length: 96000 }, (_, i) => 0.25 * Math.sin(2 * Math.PI * 1000 * i / 48000))]);
    try {
      const b = fakeBackend({ form: () => probe });
      const out = await inspector.run({ input: {}, files: { file: [song()] }, opt: {}, api: b.api, signal: new AbortController().signal });
      expect(b.forms[0]).toMatchObject({ path: '/studio/media/inspect', fields: { loudness: 'true', cover: 'true' }, files: ['file:song.mp3'] });
      expect(titles(out)).toEqual(['Summary', 'Loudness', 'Tags', 'Cover art', 'Streams', 'Raw ffprobe']);
      const part = (t: string) => (out.kind === 'multi' ? out.parts.find((p) => p.title === t)!.output : out);
      const summary = part('Summary'), loud = part('Loudness'), raw = part('Raw ffprobe');
      expect(summary.kind === 'kv' && summary.rows.map((r) => r.label)).toEqual(expect.arrayContaining(['Duration', 'Codec', 'Bitrate', 'Container', 'Peak level', 'Clipped samples']));
      expect(summary.kind === 'kv' && summary.rows.find((r) => r.label === 'Peak level')?.value).toBe('-12.04 dBFS');
      expect(loud.kind === 'kv' && loud.rows[0]).toMatchObject({ value: '-18.4 LUFS' }); expect(loud.kind === 'kv' && loud.rows.at(-1)!.value).toMatch(/ffmpeg ebur128/);
      expect(loud.kind === 'kv' && loud.rows.some((r) => r.label === 'Loudest 3 seconds')).toBe(true);     // short-term maximum comes from the on-device meter
      expect(raw.kind === 'code' && raw.value).not.toMatch(/cover|loudness/);
    } finally { restore(); }
  });
  it('measures loudness on the device when the backend is offline', async () => {
    const restore = fakeDecoder(48000, [Float32Array.from({ length: 96000 }, (_, i) => 0.25 * Math.sin(2 * Math.PI * 1000 * i / 48000))]);
    try {
      const out = await inspector.run({ input: {}, files: { file: [song()] }, opt: {}, api: fakeBackend({ offline: true }).api, signal: new AbortController().signal });
      expect(titles(out)).toEqual(['Summary', 'Loudness', 'Notes']);
      const loud = out.kind === 'multi' ? out.parts[1].output : out;
      expect(loud.kind === 'kv' && loud.rows[0].value).toBe('-15.0 LUFS');                                  // mono 1 kHz sine at -12 dBFS
      expect(loud.kind === 'kv' && loud.rows.at(-1)!.value).toMatch(/This device/);
      expect(out.kind === 'multi' && out.parts[2].output.kind === 'kv' && out.parts[2].output.rows[0].value).toMatch(/backend is offline/);
    } finally { restore(); }
  });
  it('still reports what ffprobe knows when this device cannot decode the file', async () => {
    const out = await inspector.run({ input: {}, files: { file: [song()] }, opt: {}, api: fakeBackend({ form: () => probe }).api, signal: new AbortController().signal });
    expect(titles(out)).toEqual(['Summary', 'Loudness', 'Tags', 'Cover art', 'Streams', 'Raw ffprobe', 'Notes']);
    await expect(inspector.run({ input: {}, files: { file: [song()] }, opt: {}, api: fakeBackend({ offline: true }).api, signal: new AbortController().signal })).rejects.toThrow(/Web Audio API is not available/);
  });
});
