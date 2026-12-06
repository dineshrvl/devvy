import { expect, it } from 'vitest';
import type { Tool } from '~/core/types';

const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const tools = Object.values(modules).map((m) => m.default).filter(Boolean);

it('says so on every device mode that uploads when the backend is running', () => {
  const flagged = tools.flatMap((t) => (t.modes ?? []).filter((m) => m.usesBackendWhenAvailable).map((m) => m.id)).sort();
  expect(flagged).toEqual([
    'audio-inspector',                                                            // ffprobe and the loudness meter read the file
    'audio-speed', 'audio-volume', 'normalize-audio', 'reverse-audio', 'stereo-to-mono',   // any Save as other than WAV is encoded by the backend
    'binaural-beats', 'dtmf-generator', 'frequency-sweep',                        // the same Save as options
  ].sort());
  // The two image modes only decode and draw: they never call the backend.
  const plain = tools.flatMap((t) => (t.modes ?? []).filter((m) => m.runsOn !== 'backend' && !m.usesBackendWhenAvailable).map((m) => m.id)).sort();
  expect(plain).toEqual(['audio-spectrogram', 'audio-waveform']);
});

it('every device mode with a Save as option is flagged, because Save as can upload', () => {
  for (const t of tools) for (const m of t.modes ?? []) {
    if (m.runsOn === 'backend') continue;
    if ((m.options ?? []).some((o) => o.id === 'format' && o.kind === 'select' && o.choices.some((c) => c.value === 'mp3'))) expect(m.usesBackendWhenAvailable, m.id).toBe(true);
  }
});

it('flags the custom screens that convert through the backend', () => {
  const by = (id: string) => tools.find((t) => t.id === id)!;
  expect(by('audio-studio').usesBackendWhenAvailable).toBe(true);   // export as MP3, M4A, Opus, OGG or FLAC
  expect(by('recorders').usesBackendWhenAvailable).toBe(true);      // trim and convert
  expect(by('video-studio').needsBackend).toBe(true);
  expect(by('video-tools').needsBackend).toBe(true);
});
