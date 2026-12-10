import { expect, it } from 'vitest';
import type { Tool } from '~/core/types';

const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const tools = Object.values(modules).map((m) => m.default).filter(Boolean);

it('says so on every device mode that uploads when the backend is running', () => {
  const flagged = tools.flatMap((t) => (t.modes ?? []).filter((m) => m.usesBackendWhenAvailable).map((m) => m.id)).sort();
  expect(flagged).toEqual([
    'audio-inspector',                                                            // ffprobe and the loudness meter read the file
    'audio-speed', 'audio-volume', 'normalize-audio', 'reverse-audio', 'stereo-to-mono',   // MP3 and OGG are always encoded by the backend; the rest when this browser has no encoder
    'binaural-beats', 'dtmf-generator', 'frequency-sweep',                        // the same Save as options
    'audio-converter',                                                            // on this device when it can, otherwise uploaded
    'video-converter', 'video-compress', 'video-resize', 'video-rotate', 'video-speed', 'mute-video', 'extract-audio', 'video-to-gif',   // Engine: this device or the backend
    'burn-subtitles', 'mux-subtitles',                                            // Engine: this device or the backend
    'platform-check',                                                             // read here when it can, otherwise by the backend's ffprobe
  ].sort());
  // These only work on this device: they never call the backend.
  const plain = tools.flatMap((t) => (t.modes ?? []).filter((m) => m.runsOn !== 'backend' && !m.usesBackendWhenAvailable).map((m) => m.id)).sort();
  // Tone and noise is a screen that plays sound live in the browser.
  expect(plain).toEqual(['audio-spectrogram', 'audio-waveform', 'subtitle-converter', 'subtitle-shift', 'tone-and-noise']);
});

it('every device mode with a Save as option is flagged, because Save as can upload', () => {
  for (const t of tools) for (const m of t.modes ?? []) {
    if (m.runsOn === 'backend') continue;
    if ((m.options ?? []).some((o) => o.id === 'format' && o.kind === 'select' && o.choices.some((c) => c.value === 'mp3'))) expect(m.usesBackendWhenAvailable, m.id).toBe(true);
  }
});

it('every mode with an Engine option can upload, says so, and waits for Run', () => {
  for (const t of tools) for (const m of t.modes ?? []) {
    if (!(m.options ?? []).some((o) => o.id === 'engine')) continue;
    expect(m.runsOn, m.id).not.toBe('backend');
    expect(m.usesBackendWhenAvailable, m.id).toBe(true);
    expect(m.live, m.id).toBe(false);
    expect(JSON.stringify(m.help), m.id).toMatch(/this device/i);
    expect(JSON.stringify(m.help), m.id).toMatch(/upload/);
  }
});

it('flags the custom screens that convert through the backend', () => {
  const by = (id: string) => tools.find((t) => t.id === id)!;
  expect(by('audio-studio').usesBackendWhenAvailable).toBe(true);     // MP3 and OGG export, and formats this browser cannot encode
  expect(by('recorders').usesBackendWhenAvailable).toBe(true);        // trim and convert
  expect(by('video-studio').usesBackendWhenAvailable).toBe(true);     // exports on this device or the backend
  expect(by('audio-tag-editor').usesBackendWhenAvailable).toBe(true); // formats the device cannot tag
  // Only speech to text needs the engine outright: whisper.cpp runs there, and there is no device version.
  expect(tools.filter((t) => t.needsBackend).map((t) => t.id).sort()).toEqual(['auto-captions', 'auto-clips']);
  // The modes that still have no device version say so by running on the backend.
  expect(by('video-tools').modes!.filter((m) => m.runsOn === 'backend').map((m) => m.id)).toEqual(['video-frames', 'video-thumbnails', 'video-inspector']);
});
