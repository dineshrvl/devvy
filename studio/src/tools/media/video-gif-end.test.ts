import { describe, expect, it, vi } from 'vitest';
import type { RunContext } from '~/core/types';
import { withDefaults } from '~/core/runner';

// A 2 second clip this device can decode (jsdom has no WebCodecs, so the probe and the encoder are stand-ins).
vi.mock('./_device', async (original) => ({
  ...(await original<typeof import('./_device')>()),
  probeMedia: vi.fn(async () => ({ container: 'mp4', duration: 2, videoTracks: 1, audioTracks: 0, video: { codec: 'avc', width: 320, height: 240, fps: 15, rotation: 0, decodable: true }, audio: null })),
}));
const animate = vi.fn(async (_f: Blob, o: { start: number; end: number }) => ({ blob: new Blob(['GIF89a'], { type: 'image/gif' }), frames: 24, length: o.end - o.start, width: 320, height: 240 }));
vi.mock('./_animate', () => ({ animateOnDevice: (f: Blob, o: { start: number; end: number }) => animate(f, o), canEncodeWebpStills: async () => true }));
vi.mock('./_progress', async (original) => ({
  ...(await original<typeof import('./_progress')>()),
  deviceWithToast: (_ctx: unknown, _title: string, work: (run: { signal: AbortSignal; onProgress: () => void }) => Promise<unknown>) => work({ signal: new AbortController().signal, onProgress: () => undefined }),
}));

const { default: tool } = await import('./video');
const mode = tool.modes!.find((m) => m.id === 'video-to-gif')!;
const run = (opt: Record<string, unknown> = {}) => mode.run({ input: {}, files: { file: [new File(['v'], 'short.mp4', { type: 'video/mp4' })] }, opt: { ...withDefaults(mode), ...opt },
  api: {} as RunContext['api'], signal: new AbortController().signal });

describe('Video to GIF on this device with a clip shorter than End', () => {
  it('runs to the end of a 2 second clip with the default End (5 s) and says so, as the backend does', async () => {
    const out = await run();
    expect(animate).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ start: 0, end: 2 }));
    expect(out.kind).toBe('multi');
    const details = out.kind === 'multi' ? out.parts[1].output : null;
    expect(details?.kind === 'kv' && details.rows.map((r) => r.value).join(' ')).toMatch(/End \(5 s\) is after the end of the video \(2 s\)/);
  });
  it('keeps an End inside the clip', async () => {
    await run({ start: 0.5, end: 1.5 });
    expect(animate).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ start: 0.5, end: 1.5 }));
  });
  it('still refuses a Start past the end', async () => {
    await expect(run({ start: 3, end: 0 })).rejects.toThrow(/Start is past the end of the video/);
  });
});
