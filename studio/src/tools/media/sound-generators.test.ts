import { describe, expect, it } from 'vitest';
import { Idle, type Output, type RunContext } from '~/core/types';
import { withDefaults } from '~/core/runner';
import { decodeWav16 } from './_wav';
import tool from './sound-generators';

const run = (id: string, opt: Record<string, unknown> = {}) => {
  const mode = tool.modes!.find((m) => m.id === id)!;
  return Promise.resolve().then(() => mode.run({ input: {}, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as RunContext['api'], signal: new AbortController().signal }));
};
const audio = (o: Output) => { const m = o.kind === 'multi' ? o.parts[0].output : o; if (m.kind !== 'media') throw new Error('not media'); return m; };
const read = async (o: Output | Promise<Output>) => decodeWav16(new Uint8Array(await audio(await o).blob.arrayBuffer()));

describe('Sound Generators', () => {
  it('produces playable audio from the defaults of every mode', async () => {
    // Tone and noise plays live on a screen of its own; the others render a file.
    for (const mode of tool.modes!.filter((m) => !m.view)) {
      const m = audio(await run(mode.id));
      expect(m.type).toBe('audio'); expect(m.blob.type).toBe('audio/wav'); expect(m.blob.size).toBeGreaterThan(44); expect(m.filename).toMatch(/\.wav$/);
    }
  });
  it('renders the requested length and channel count', async () => {
    const b = await read(run('binaural-beats', { duration: 2, rate: '48000' }));
    expect(b.sampleRate).toBe(48000); expect(b.channels).toHaveLength(2); expect(b.channels[0]).toHaveLength(96000);
    const s = await read(run('frequency-sweep', { duration: 0.5 }));
    expect(s.channels).toHaveLength(1); expect(s.channels[0]).toHaveLength(22050);
    const d = await read(run('dtmf-generator', { keys: '12', tone: 100, gap: 100 }));
    expect(d.channels[0]).toHaveLength(Math.round(0.3 * 44100));
  });
  it('reports the two ear frequencies and the DTMF pairs', async () => {
    const b = await run('binaural-beats', { band: 'custom', beat: 7, carrier: 300 });
    expect(b.kind === 'multi' && b.parts[1].output.kind === 'kv' && b.parts[1].output.rows.slice(0, 3).map((r) => r.value)).toEqual(['300 Hz', '307 Hz', '7 Hz']);
    const d = await run('dtmf-generator', { keys: '9#' });
    expect(d.kind === 'multi' && d.parts[1].output.kind === 'table' && d.parts[1].output.rows).toEqual([['9', 852, 1477], ['#', 941, 1477]]);
  });
  it('explains bad values in plain words', async () => {
    await expect(run('dtmf-generator', { keys: '  ' })).rejects.toBeInstanceOf(Idle);
    await expect(run('dtmf-generator', { keys: '12z' })).rejects.toThrow(/not a telephone key/);
    await expect(run('frequency-sweep', { to: 30000 })).rejects.toThrow(/End frequency must be between 1 and 22050/);
    await expect(run('binaural-beats', { duration: 5000 })).rejects.toThrow(/Length in seconds/);
  });
  it('can save in other formats through the backend', async () => {
    const { fakeBackend } = await import('./_testkit');
    const b = fakeBackend({ result: () => ({ blob: new Blob(['x'], { type: 'audio/ogg' }) }) });
    const mode = tool.modes!.find((m) => m.id === 'frequency-sweep')!;
    const out = await mode.run({ input: {}, files: {}, opt: { ...withDefaults(mode), duration: 0.2, format: 'opus', quality: '96' }, api: b.api, signal: new AbortController().signal });
    expect(b.jobs[0]).toMatchObject({ op: 'audio-convert', params: { format: 'opus', bitrate: 96 } });
    expect(out).toMatchObject({ kind: 'media', filename: 'sweep-20-20000hz.opus' });
  });
});
