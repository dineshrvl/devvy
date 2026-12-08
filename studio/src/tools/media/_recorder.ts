/** Pure helpers for the recorder screen. */
import { inHost } from '~/platform/host';
export type RecKind = 'screen' | 'webcam' | 'voice';

export const KIND_BY_SLUG: Record<string, RecKind> = { 'screen-recorder': 'screen', 'webcam-recorder': 'webcam', 'voice-recorder': 'voice' };

const VIDEO_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

/** The first container this device can record, or '' to let the browser choose. */
export function pickMime(kind: RecKind, isSupported: (type: string) => boolean): string {
  return (kind === 'voice' ? AUDIO_TYPES : VIDEO_TYPES).find((t) => { try { return isSupported(t); } catch { return false; } }) ?? '';
}

export function extFor(mime: string, kind: RecKind): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base.endsWith('/mp4')) return kind === 'voice' ? 'm4a' : 'mp4';
  if (base.endsWith('/ogg')) return 'ogg';
  return 'webm';
}

export function recordingName(kind: RecKind, mime: string, at: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}`;
  return `${kind}-recording-${stamp}.${extFor(mime, kind)}`;
}

/** 75_000 ms -> "01:15", an hour or more -> "1:01:15" */
export function timer(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  const tail = `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return h ? `${h}:${tail}` : tail;
}

const SOURCE: Record<RecKind, string> = { screen: 'the screen', webcam: 'the camera', voice: 'the microphone' };

/** Why this kind of recording cannot start here, or null when the needed APIs exist. */
export function missingApi(kind: RecKind, env: { mediaDevices?: { getUserMedia?: unknown; getDisplayMedia?: unknown } | null; MediaRecorder?: unknown; secure?: boolean }): string | null {
  if (env.secure === false) return 'Recording only works on a secure page (https or localhost).';
  if (!env.MediaRecorder) return 'This app cannot record here because the MediaRecorder API is missing. Try a current version of Chrome, Edge, Firefox or Safari.';
  if (kind === 'screen' && !env.mediaDevices?.getDisplayMedia) return 'Screen capture is not available here. The desktop app\'s built-in web view and mobile browsers do not offer it; open Devvy in Chrome, Edge or Firefox on a computer to record the screen.';
  if (kind !== 'screen' && !env.mediaDevices?.getUserMedia) return `This app cannot reach ${SOURCE[kind]} here because the media devices API is missing.`;
  return null;
}

/** A plain-language message for a getUserMedia / getDisplayMedia / MediaRecorder failure. */
export function explainError(err: unknown, kind: RecKind, inEditor = inHost()): string {
  const name = (err as { name?: string })?.name ?? '';
  const what = SOURCE[kind];
  switch (name) {
    case 'NotAllowedError': case 'PermissionDeniedError': case 'SecurityError':
      // VS Code's web views never get the camera, microphone or screen, so there is no setting the user could change.
      if (inEditor) return `VS Code does not let extensions use ${what}, so this cannot record inside the editor. Record with the Devvy desktop app or in a browser; you can then open the file here to trim or convert it.`;
      return kind === 'screen'
        ? 'Screen sharing was cancelled or blocked. Press Start again and pick a screen, window or tab. On macOS, also allow screen recording for this app in System Settings, Privacy & Security.'
        : `Permission to use ${what} was denied. Allow it for this app in the browser's site settings (or in System Settings, Privacy & Security), then press Start again.`;
    case 'NotFoundError': case 'DevicesNotFoundError':
      return kind === 'screen' ? 'Nothing was available to capture.' : `No ${kind === 'webcam' ? 'camera' : 'microphone'} was found. Plug one in and try again.`;
    case 'NotReadableError': case 'TrackStartError': case 'AbortError':
      return `Could not start ${what}. Another app may be using it; close that app and try again.`;
    case 'OverconstrainedError':
      return `${what.replace(/^./, (c) => c.toUpperCase())} does not support the requested settings.`;
    case 'NotSupportedError':
      return 'This device cannot record in any format this app knows how to save.';
    default:
      return `Recording could not start: ${(err as Error)?.message || String(err)}`;
  }
}

// ---------------------------------------------------------------- devices, picture-in-picture, saving

export interface DeviceChoice { value: string; label: string }
/** Choices for a device menu. Labels are empty until the user has granted permission once, so number them instead. */
export function deviceChoices(devices: { kind: string; deviceId: string; label: string }[], kind: 'audioinput' | 'videoinput'): DeviceChoice[] {
  const noun = kind === 'audioinput' ? 'Microphone' : 'Camera';
  const seen = new Set<string>();
  const list = devices.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && !seen.has(d.deviceId) && seen.add(d.deviceId));
  return [{ value: '', label: `System default ${noun.toLowerCase()}` }, ...list.map((d, i) => ({ value: d.deviceId, label: d.label || `${noun} ${i + 1}` }))];
}

export type Corner = 'br' | 'bl' | 'tr' | 'tl';
/** Where the webcam picture sits on the screen recording. `size` is its width as a fraction of the frame's shorter side. */
export function pipRect(width: number, height: number, corner: Corner, size: number, circle: boolean, camAspect = 16 / 9): { x: number; y: number; w: number; h: number } {
  const base = Math.min(width, height) * Math.min(0.6, Math.max(0.1, size));
  const w = Math.round(circle ? base : base * (camAspect >= 1 ? 1.4 : 0.8)), h = Math.round(circle ? base : w / camAspect);
  const m = Math.round(Math.min(width, height) * 0.03);
  return { x: corner.endsWith('l') ? m : width - w - m, y: corner.startsWith('t') ? m : height - h - m, w, h };
}

/** Source rectangle that fills a target shape from the middle of a picture (like CSS object-fit: cover). */
export function coverSource(srcW: number, srcH: number, dstW: number, dstH: number): { sx: number; sy: number; sw: number; sh: number } {
  const want = dstW / dstH;
  if (srcW / srcH > want) { const sw = srcH * want; return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH }; }
  const sh = srcW / want;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

export interface SaveChoice { value: string; label: string; ext: string; backend: boolean }
/**
 * Formats a finished recording can be saved in. "original" never re-encodes: untrimmed it is the recorded file
 * itself; trimmed, the backend copies the recorded streams (no quality loss) and the cut starts at a keyframe.
 * Every other choice re-encodes, and says so, which is also what gives a trim that is exact to the frame.
 */
export function saveChoices(kind: RecKind, mime: string, trimmed = false): SaveChoice[] {
  const ext = extFor(mime, kind), EXT = ext.toUpperCase();
  const original: SaveChoice = !trimmed ? { value: 'original', label: `As recorded (${EXT}, no conversion)`, ext, backend: false }
    : kind === 'voice' ? { value: 'original', label: 'As recorded, not re-encoded (audio copied; cut within a few hundredths of a second)', ext, backend: true }
      : { value: 'original', label: `As recorded (${EXT}), not re-encoded (cut starts at the nearest keyframe)`, ext, backend: true };
  const exact = trimmed ? ', exact trim' : '';
  if (kind === 'voice') return [original, { value: 'mp3', label: `MP3 (re-encoded${exact})`, ext: 'mp3', backend: true }, { value: 'm4a', label: `M4A, AAC (re-encoded${exact})`, ext: 'm4a', backend: true },
    { value: 'opus', label: `Opus (re-encoded${exact})`, ext: 'opus', backend: true }, { value: 'flac', label: `FLAC (lossless${exact})`, ext: 'flac', backend: true }, { value: 'wav', label: `WAV (made on this device${exact})`, ext: 'wav', backend: false }];
  return [original, { value: 'mp4', label: `MP4 (H.264 + AAC, plays everywhere; re-encoded${exact})`, ext: 'mp4', backend: true }, { value: 'mp4-small', label: `MP4, smaller file (re-encoded${exact})`, ext: 'mp4', backend: true },
    { value: 'webm', label: `WebM (VP9 + Opus, re-encoded${exact})`, ext: 'webm', backend: true }, { value: 'gif', label: 'Animated GIF (no sound)', ext: 'gif', backend: true }];
}

export const isTrimmed = (start: number, end: number, total: number) => start > 0.01 || (end > 0 && end < total - 0.01);

/**
 * The backend job that saves a recording in a chosen format, with an optional trim, or null when nothing needs the backend.
 * A trimmed "original" is a stream copy (video-trim in fast mode, or the audio track copied out), never an encode.
 */
export function savePlan(kind: RecKind, choice: string, start: number, end: number, total: number): { op: string; params: Record<string, unknown>; copy?: boolean } | null {
  const trimmed = isTrimmed(start, end, total);
  const window = trimmed ? { start: +start.toFixed(3), end: +end.toFixed(3) } : {};
  if (choice === 'original') {
    if (!trimmed) return null;
    return kind === 'voice' ? { op: 'extract-audio', params: { format: 'copy', track: 1, ...window }, copy: true } : { op: 'video-trim', params: { mode: 'fast', ...window }, copy: true };
  }
  if (kind === 'voice') {
    if (choice === 'wav') return null;
    return { op: 'audio-convert', params: { format: choice, bitrate: choice === 'opus' ? 96 : 192, ...window } };
  }
  if (choice === 'gif') return { op: 'video-to-gif', params: { format: 'gif', fps: 12, width: 720, start: window.start ?? 0, ...(trimmed ? { duration: +(end - start).toFixed(3) } : {}) } };
  if (choice === 'webm') return { op: 'video-convert', params: { format: 'webm', codec: 'vp9', audio_codec: 'opus', quality: 'medium', preset: 'fast', ...window } };
  return { op: 'video-convert', params: { format: 'mp4', codec: 'h264', audio_codec: 'aac', quality: choice === 'mp4-small' ? 'low' : 'high', preset: 'fast', audio_kbps: 160, ...window } };
}

/** One line under the Save button saying where the save happens and whether the recording is re-encoded. */
export function saveNote(kind: RecKind, choice: string, trimmed: boolean): string {
  if (choice === 'original') {
    if (!trimmed) return 'Saved straight from this device: the recorded file, untouched.';
    return kind === 'voice'
      ? 'The Devvy backend (ffmpeg) copies the recorded audio without re-encoding it, so nothing is lost. The file type can change (WebM audio is saved as .opus).'
      : 'The Devvy backend (ffmpeg) copies the recorded video and sound without re-encoding, so nothing is lost. The video can only start on a keyframe, so the kept part begins at the keyframe at or before your start point and may be up to a few seconds longer. Pick MP4 or WebM for a cut that is exact to the frame.';
  }
  if (kind === 'voice' && choice === 'wav') return 'Decoded, trimmed and written on this device. The trim is exact.';
  if (choice === 'flac') return `The Devvy backend (ffmpeg) decodes the recording and writes FLAC. FLAC is lossless, but what the recorder already discarded stays lost.${trimmed ? ' The trim is exact.' : ''}`;
  return `The Devvy backend (ffmpeg) re-encodes the recording in this format, which costs a little quality.${trimmed ? ' The trim is exact to the frame.' : ''}`;
}

/** 3 -> [3, 2, 1] */
export const countdownSteps = (seconds: number) => Array.from({ length: Math.max(0, Math.floor(seconds)) }, (_, i) => Math.floor(seconds) - i);

// ---------------------------------------------------------------- what a screen recording captures, per browser and system

export type Os = 'mac' | 'windows' | 'linux' | 'chromeos' | 'ios' | 'android' | 'other';
export type Browser = 'chrome' | 'edge' | 'firefox' | 'safari' | 'app' | 'other';
export const OS_NAME: Record<Os, string> = { mac: 'macOS', windows: 'Windows', linux: 'Linux', chromeos: 'ChromeOS', ios: 'iPhone or iPad', android: 'Android', other: 'this system' };
export const BROWSER_NAME: Record<Browser, string> = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', safari: 'Safari', app: 'the Devvy desktop app', other: 'this browser' };

/** Work out the browser and system from the user-agent string. `tauri` is true inside the desktop app. */
export function detectPlatform(ua: string, tauri = false, touchPoints = 0): { os: Os; browser: Browser } {
  const u = ua || '';
  const os: Os = /CrOS/.test(u) ? 'chromeos' : /Android/.test(u) ? 'android' : /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && touchPoints > 1) ? 'ios'
    : /Windows/.test(u) ? 'windows' : /Macintosh|Mac OS X/.test(u) ? 'mac' : /Linux|X11/.test(u) ? 'linux' : 'other';
  const browser: Browser = tauri ? 'app' : /Edg\//.test(u) ? 'edge' : /Firefox\/|FxiOS/.test(u) ? 'firefox' : /Chrome\/|Chromium\/|CriOS/.test(u) ? 'chrome' : /Safari\//.test(u) ? 'safari' : 'other';
  return { os, browser };
}

export type Captured = 'yes' | 'no' | 'option';
export interface CaptureRow { what: string; picture: Captured; sound: Captured; note: string }
export interface CaptureGuide { title: string; available: boolean; rows: CaptureRow[]; tips: string[] }

/**
 * What a screen recording made in this browser on this system contains. This is a limit of the browser, not of the
 * app: a web page gets only the picture and sound the browser's sharing dialog hands over.
 */
export function captureGuide(os: Os, browser: Browser): CaptureGuide {
  const title = `${BROWSER_NAME[browser]} on ${OS_NAME[os]}`;
  const mic: CaptureRow = { what: 'Your microphone', picture: 'no', sound: 'option', note: 'Turn on Microphone on the left. It is mixed into the recording alongside any system sound.' };
  if (os === 'ios' || os === 'android') return { title, available: false, rows: [], tips: ['Phone and tablet browsers do not let web pages record the screen. Use the screen recorder built into the system (Control Centre on iPhone and iPad, Quick Settings on Android). The Webcam and Voice recorders work here.'] };
  if (browser === 'app') return { title, available: false, rows: [], tips: ['The desktop app\'s built-in web view does not offer screen capture. Open Devvy in Chrome or Edge on this computer to record the screen. The Webcam and Voice recorders work in the app.'] };
  if (browser === 'firefox') return { title, available: true, rows: [
    { what: 'A browser tab', picture: 'yes', sound: 'no', note: 'Firefox shares tabs as windows, without sound.' },
    { what: 'A window', picture: 'yes', sound: 'no', note: 'Picture only.' },
    { what: 'The whole screen', picture: 'yes', sound: 'no', note: 'Picture only.' }, mic,
  ], tips: ['Firefox never gives a web page the computer\'s sound. To record sound from a video or a call, use Chrome or Edge and share the browser tab it is playing in.', os === 'linux' ? 'On Linux you can also pick a "Monitor of ..." device as the microphone to record what the speakers play.' : os === 'mac' ? 'On macOS a loopback audio driver (for example BlackHole) can be chosen as the microphone to record system sound.' : 'On Windows, "Stereo Mix" (if your sound card offers it) can be chosen as the microphone to record system sound.'] };
  if (browser === 'safari') return { title, available: true, rows: [
    { what: 'A window', picture: 'yes', sound: 'no', note: 'Picture only.' },
    { what: 'The whole screen', picture: 'yes', sound: 'no', note: 'Picture only.' }, mic,
  ], tips: ['Safari never gives a web page the computer\'s sound, and cannot share a single tab. To record sound from a video or a call, use Chrome or Edge and share the browser tab it is playing in.', 'A loopback audio driver (for example BlackHole) can be chosen as the microphone to record system sound.'] };
  if (browser === 'chrome' || browser === 'edge') {
    const screenSound: CaptureRow = os === 'windows' || os === 'chromeos'
      ? { what: 'The whole screen', picture: 'yes', sound: 'option', note: 'Tick "Also share system audio" in the sharing dialog to record everything the computer plays.' }
      : os === 'mac' ? { what: 'The whole screen', picture: 'yes', sound: 'no', note: 'macOS does not hand system sound to browsers. Recent versions of Chrome and Edge on macOS 14.2 or later may show an "Also share system audio" box; if you see it, tick it.' }
      : { what: 'The whole screen', picture: 'yes', sound: 'no', note: 'Picture only on Linux.' };
    return { title, available: true, rows: [
      { what: 'A browser tab', picture: 'yes', sound: 'option', note: 'Tick "Also share tab audio" in the sharing dialog. This is the reliable way to record the sound of a video, a call or music playing in the browser.' },
      { what: 'A window', picture: 'yes', sound: 'no', note: 'Picture only: the sound of another app is not captured.' },
      screenSound, mic,
    ], tips: [
      os === 'windows' || os === 'chromeos' ? 'Leave "System sound" on at the left and tick the audio box in the sharing dialog; without that tick the recording is silent.' : 'Leave "System sound" on at the left, choose a tab in the sharing dialog and tick "Also share tab audio". Sound from other apps is not recorded.',
      ...(os === 'mac' ? ['To record sound from an app outside the browser, install a loopback audio driver (for example BlackHole) and choose it as the microphone.'] : os === 'linux' ? ['To record sound from an app outside the browser, choose a "Monitor of ..." device as the microphone.'] : []),
      'After you press Start, a notice here tells you if no system sound is arriving.',
    ] };
  }
  return { title, available: true, rows: [
    { what: 'A browser tab, a window or the whole screen', picture: 'yes', sound: 'no', note: 'Whether sound is included depends on this browser; most offer the picture only.' }, mic,
  ], tips: ['For sound from a video or a call, Chrome and Edge can record a browser tab with its audio.'] };
}

/** One sentence for the System sound switch, for this browser and system. */
export function systemSoundHint(os: Os, browser: Browser): string {
  if (browser === 'firefox' || browser === 'safari') return `${BROWSER_NAME[browser]} does not give web pages system sound, so this has no effect here. Use the microphone, or record in Chrome or Edge.`;
  if (browser === 'chrome' || browser === 'edge') return os === 'windows' || os === 'chromeos' ? 'Tab sound, or everything the computer plays when you share the whole screen. Tick the audio box in the sharing dialog.' : `Tab sound only on ${OS_NAME[os]}: share a browser tab and tick "Also share tab audio".`;
  return 'Recorded only where the browser offers it. Chrome and Edge record tab sound.';
}

/** The notice shown when a recording started with System sound on but no audio track arrived. */
export function noSystemSound(os: Os, browser: Browser): string {
  if (browser === 'firefox' || browser === 'safari') return `No system sound is being captured: ${BROWSER_NAME[browser]} shares the picture only. Record in Chrome or Edge and share a browser tab to include its sound.`;
  if (browser === 'chrome' || browser === 'edge') return os === 'windows' || os === 'chromeos'
    ? 'No system sound is being captured. Stop, press Start again, and tick "Also share tab audio" or "Also share system audio" in the sharing dialog. Sharing a single window never includes sound.'
    : `No system sound is being captured. On ${OS_NAME[os]} only a browser tab can be recorded with sound: stop, press Start again, choose the tab and tick "Also share tab audio". A window or the whole screen is recorded without sound.`;
  return 'No system sound is being captured. Chrome and Edge share sound for a browser tab (tick "Also share tab audio"), and for the whole screen on Windows and ChromeOS. macOS, Firefox and Safari do not offer system sound to web pages.';
}
