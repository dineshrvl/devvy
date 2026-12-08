import { describe, expect, it } from 'vitest';
import { countdownSteps, coverSource, deviceChoices, explainError, extFor, KIND_BY_SLUG, missingApi, pickMime, pipRect, recordingName, saveChoices, saveNote, savePlan, timer, captureGuide, detectPlatform, noSystemSound, systemSoundHint } from './_recorder';
import tool from './recorders';

describe('Recorders', () => {
  it('opens the right recorder for each alias', () => {
    expect(tool.aliases!.map((a) => KIND_BY_SLUG[a.id])).toEqual(['screen', 'webcam', 'voice']);
    expect(typeof tool.view).toBe('function');
  });
  it('picks the first supported recording format', () => {
    expect(pickMime('screen', () => true)).toBe('video/webm;codecs=vp9,opus');
    expect(pickMime('webcam', (t) => t.startsWith('video/mp4'))).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(pickMime('voice', (t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMime('voice', () => false)).toBe('');
    expect(pickMime('voice', () => { throw new Error('boom'); })).toBe('');
  });
  it('names files by kind, time and container', () => {
    const at = new Date(2026, 0, 5, 9, 3, 7);
    expect(recordingName('screen', 'video/webm;codecs=vp9,opus', at)).toBe('screen-recording-20260105-090307.webm');
    expect(recordingName('voice', 'audio/mp4', at)).toBe('voice-recording-20260105-090307.m4a');
    expect(extFor('video/mp4;codecs=avc1', 'webcam')).toBe('mp4'); expect(extFor('audio/ogg;codecs=opus', 'voice')).toBe('ogg'); expect(extFor('', 'voice')).toBe('webm');
  });
  it('formats the timer', () => {
    expect(timer(0)).toBe('00:00'); expect(timer(75_400)).toBe('01:15'); expect(timer(3_675_000)).toBe('1:01:15'); expect(timer(-5)).toBe('00:00');
  });
  it('says clearly when an API is missing', () => {
    const full = { mediaDevices: { getUserMedia: () => {}, getDisplayMedia: () => {} }, MediaRecorder: class {}, secure: true };
    expect(missingApi('screen', full)).toBeNull(); expect(missingApi('voice', full)).toBeNull();
    expect(missingApi('screen', { ...full, mediaDevices: { getUserMedia: () => {} } })).toMatch(/Screen capture is not available/);
    expect(missingApi('webcam', { ...full, mediaDevices: { getUserMedia: () => {} } })).toBeNull();
    expect(missingApi('webcam', { ...full, mediaDevices: null })).toMatch(/cannot reach the camera/);
    expect(missingApi('voice', { ...full, MediaRecorder: undefined })).toMatch(/MediaRecorder API is missing/);
    expect(missingApi('voice', { ...full, secure: false })).toMatch(/secure page/);
  });
  it('explains permission and device errors', () => {
    const err = (name: string) => Object.assign(new Error('x'), { name });
    expect(explainError(err('NotAllowedError'), 'voice')).toMatch(/Permission to use the microphone was denied/);
    expect(explainError(err('NotAllowedError'), 'screen')).toMatch(/cancelled or blocked/);
    // Inside VS Code there is no permission to grant: say so instead of pointing at browser settings.
    expect(explainError(err('NotAllowedError'), 'webcam', true)).toMatch(/VS Code does not let extensions use the camera.*desktop app or in a browser/);
    expect(explainError(err('NotAllowedError'), 'screen', true)).toMatch(/VS Code does not let extensions use the screen/);
    expect(explainError(err('NotFoundError'), 'voice', true)).toMatch(/No microphone was found/);
    expect(explainError(err('NotFoundError'), 'webcam')).toMatch(/No camera was found/);
    expect(explainError(err('NotReadableError'), 'webcam')).toMatch(/Another app may be using it/);
    expect(explainError(new Error('odd failure'), 'voice')).toBe('Recording could not start: odd failure');
  });
  it('lists devices, numbering them until the browser reveals their names', () => {
    const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'Default' }, { kind: 'audioinput', deviceId: 'a1', label: 'USB Mic' }, { kind: 'audioinput', deviceId: 'a1', label: 'USB Mic' },
      { kind: 'audioinput', deviceId: 'a2', label: '' }, { kind: 'videoinput', deviceId: 'v1', label: '' }, { kind: 'audiooutput', deviceId: 'o1', label: 'Speakers' }];
    expect(deviceChoices(devs, 'audioinput')).toEqual([{ value: '', label: 'System default microphone' }, { value: 'a1', label: 'USB Mic' }, { value: 'a2', label: 'Microphone 2' }]);
    expect(deviceChoices(devs, 'videoinput')).toEqual([{ value: '', label: 'System default camera' }, { value: 'v1', label: 'Camera 1' }]);
    expect(deviceChoices([], 'videoinput')).toHaveLength(1);
  });
  it('places the webcam picture in a corner of the screen recording', () => {
    const br = pipRect(1920, 1080, 'br', 0.28, true);
    expect(br.w).toBe(br.h); expect(br.w).toBe(302); expect(br.x + br.w).toBe(1920 - 32); expect(br.y + br.h).toBe(1080 - 32);
    const tl = pipRect(1920, 1080, 'tl', 0.28, false, 4 / 3);
    expect([tl.x, tl.y]).toEqual([32, 32]); expect(tl.w / tl.h).toBeCloseTo(4 / 3, 1); expect(tl.w).toBeGreaterThan(br.w);
    expect(pipRect(1080, 1920, 'bl', 5, true).w).toBe(648);                                               // size is capped at 60% of the short side
    expect(coverSource(1280, 720, 300, 300)).toEqual({ sx: 280, sy: 0, sw: 720, sh: 720 });
    expect(coverSource(480, 640, 400, 200)).toEqual({ sx: 0, sy: 200, sw: 480, sh: 240 });
  });
  it('offers MP4 for video and MP3 for voice, converted by the backend', () => {
    const video = saveChoices('screen', 'video/webm;codecs=vp9,opus');
    expect(video[0]).toMatchObject({ value: 'original', ext: 'webm', backend: false }); expect(video.map((c) => c.value)).toEqual(['original', 'mp4', 'mp4-small', 'webm', 'gif']);
    const voice = saveChoices('voice', 'audio/mp4');
    expect(voice[0].ext).toBe('m4a'); expect(voice.filter((c) => !c.backend).map((c) => c.value)).toEqual(['original', 'wav']);
  });
  it('plans how a take is saved', () => {
    expect(savePlan('screen', 'original', 0, 10, 10)).toBeNull();                                           // nothing to do: download as recorded
    expect(savePlan('screen', 'mp4', 0, 10, 10)).toEqual({ op: 'video-convert', params: { format: 'mp4', codec: 'h264', audio_codec: 'aac', quality: 'high', preset: 'fast', audio_kbps: 160 } });
    expect(savePlan('webcam', 'mp4-small', 2, 7.5, 10)!.params).toMatchObject({ quality: 'low', start: 2, end: 7.5 });
    // A trimmed "As recorded" save is a stream copy, never an encode: no codec or quality settings are sent.
    expect(savePlan('screen', 'original', 1, 10, 10)).toEqual({ op: 'video-trim', params: { mode: 'fast', start: 1, end: 10 }, copy: true });
    expect(savePlan('webcam', 'original', 0, 6, 10)).toEqual({ op: 'video-trim', params: { mode: 'fast', start: 0, end: 6 }, copy: true });
    expect(savePlan('voice', 'original', 0.5, 5, 5)).toEqual({ op: 'extract-audio', params: { format: 'copy', track: 1, start: 0.5, end: 5 }, copy: true });
    // The re-encoded choices keep their exact trim.
    expect(savePlan('screen', 'webm', 1, 10, 10)).toMatchObject({ op: 'video-convert', params: { format: 'webm', codec: 'vp9', start: 1, end: 10 } });
    expect(savePlan('voice', 'opus', 0.5, 5, 5)).toEqual({ op: 'audio-convert', params: { format: 'opus', bitrate: 96, start: 0.5, end: 5 } });
    expect(savePlan('screen', 'gif', 1, 4, 10)).toEqual({ op: 'video-to-gif', params: { format: 'gif', fps: 12, width: 720, start: 1, duration: 3 } });
    expect(savePlan('voice', 'mp3', 0, 5, 5)).toEqual({ op: 'audio-convert', params: { format: 'mp3', bitrate: 192 } });
    expect(savePlan('voice', 'wav', 1, 4, 5)).toBeNull(); expect(savePlan('voice', 'original', 0, 5, 5)).toBeNull();
  });
  it('labels a trimmed save honestly: copied at a keyframe, or re-encoded and exact', () => {
    const full = saveChoices('screen', 'video/webm'), cut = saveChoices('screen', 'video/webm', true);
    expect(full[0]).toMatchObject({ value: 'original', backend: false }); expect(full[0].label).toMatch(/no conversion/);
    expect(cut.map((c) => c.value)).toEqual(full.map((c) => c.value));   // the same choices, so a remembered one still applies
    expect(cut[0]).toMatchObject({ value: 'original', backend: true });
    expect(cut[0].label).toMatch(/not re-encoded/); expect(cut[0].label).toMatch(/nearest keyframe/); expect(cut[0].label).not.toMatch(/no conversion/);
    expect(cut.find((c) => c.value === 'webm')!.label).toMatch(/re-encoded, exact trim/);
    expect(cut.find((c) => c.value === 'mp4')!.label).toMatch(/re-encoded, exact trim/);
    const voice = saveChoices('voice', 'audio/webm', true);
    expect(voice[0].label).toMatch(/not re-encoded/); expect(voice.find((c) => c.value === 'mp3')!.label).toMatch(/re-encoded, exact trim/);
    expect(saveNote('screen', 'original', false)).toMatch(/untouched/);
    expect(saveNote('screen', 'original', true)).toMatch(/without re-encoding.*keyframe at or before your start point/);
    expect(saveNote('screen', 'mp4', true)).toMatch(/re-encodes.*exact to the frame/);
    expect(saveNote('voice', 'original', true)).toMatch(/without re-encoding/);
    expect(saveNote('voice', 'wav', true)).toMatch(/on this device/);
    expect(JSON.stringify(tool.help)).toMatch(/begins at the keyframe at or before your start point/);
    expect(JSON.stringify(tool.help)).not.toMatch(/is re-encoded by the backend \(video as WebM/);
  });
  it('counts down', () => {
    expect(countdownSteps(3)).toEqual([3, 2, 1]); expect(countdownSteps(0)).toEqual([]); expect(countdownSteps(-2)).toEqual([]);
  });
});

describe('what a screen recording captures, per browser and system', () => {
  const UA = {
    chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
    firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0',
    safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    chromeOs: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  };
  it('recognises the browser and the system', () => {
    expect(detectPlatform(UA.chromeMac)).toEqual({ os: 'mac', browser: 'chrome' }); expect(detectPlatform(UA.edgeWin)).toEqual({ os: 'windows', browser: 'edge' });
    expect(detectPlatform(UA.firefoxLinux)).toEqual({ os: 'linux', browser: 'firefox' }); expect(detectPlatform(UA.safariMac)).toEqual({ os: 'mac', browser: 'safari' });
    expect(detectPlatform(UA.chromeOs)).toEqual({ os: 'chromeos', browser: 'chrome' }); expect(detectPlatform(UA.iphone)).toEqual({ os: 'ios', browser: 'safari' });
    expect(detectPlatform(UA.android)).toEqual({ os: 'android', browser: 'chrome' });
    expect(detectPlatform(UA.safariMac, false, 5)).toEqual({ os: 'ios', browser: 'safari' });        // an iPad that says it is a Mac
    expect(detectPlatform(UA.safariMac, true)).toEqual({ os: 'mac', browser: 'app' });               // the desktop app's web view
    expect(detectPlatform('')).toEqual({ os: 'other', browser: 'other' });
  });
  const sound = (g: ReturnType<typeof captureGuide>) => Object.fromEntries(g.rows.map((r) => [r.what, r.sound]));
  it('Chrome and Edge: tab sound everywhere, whole-screen sound on Windows and ChromeOS only, never a window', () => {
    const win = captureGuide('windows', 'edge');
    expect(win.title).toBe('Edge on Windows'); expect(win.available).toBe(true);
    expect(sound(win)).toEqual({ 'A browser tab': 'option', 'A window': 'no', 'The whole screen': 'option', 'Your microphone': 'option' });
    expect(win.rows.find((r) => r.what === 'The whole screen')!.note).toMatch(/Also share system audio/);
    expect(sound(captureGuide('chromeos', 'chrome'))['The whole screen']).toBe('option');
    const mac = captureGuide('mac', 'chrome');
    expect(sound(mac)).toEqual({ 'A browser tab': 'option', 'A window': 'no', 'The whole screen': 'no', 'Your microphone': 'option' });
    expect(mac.rows.find((r) => r.what === 'The whole screen')!.note).toMatch(/macOS does not hand system sound to browsers/);
    expect(mac.tips.join(' ')).toMatch(/Also share tab audio.*BlackHole/s);
    expect(sound(captureGuide('linux', 'chrome'))['The whole screen']).toBe('no'); expect(captureGuide('linux', 'chrome').tips.join(' ')).toMatch(/Monitor of/);
    expect(win.rows.every((r) => r.picture === (r.what === 'Your microphone' ? 'no' : 'yes'))).toBe(true);
  });
  it('Firefox and Safari: picture only, and how to get sound anyway', () => {
    const ff = captureGuide('windows', 'firefox');
    expect(Object.values(sound(ff)).filter((v) => v !== 'no')).toEqual(['option']);                  // only the microphone
    expect(ff.tips.join(' ')).toMatch(/Firefox never gives a web page the computer's sound.*Chrome or Edge.*Stereo Mix/s);
    const safari = captureGuide('mac', 'safari');
    expect(safari.rows.map((r) => r.what)).toEqual(['A window', 'The whole screen', 'Your microphone']);   // Safari cannot share one tab
    expect(safari.tips.join(' ')).toMatch(/cannot share a single tab/);
  });
  it('phones, tablets and the desktop app: no screen capture, with what to use instead', () => {
    for (const g of [captureGuide('ios', 'safari'), captureGuide('android', 'chrome'), captureGuide('mac', 'app')]) { expect(g.available).toBe(false); expect(g.rows).toEqual([]); expect(g.tips[0]).toMatch(/Webcam and Voice recorders work/); }
    expect(captureGuide('android', 'chrome').tips[0]).toMatch(/Quick Settings on Android/); expect(captureGuide('windows', 'app').tips[0]).toMatch(/Open Devvy in Chrome or Edge/);
    expect(captureGuide('other', 'other').rows[0].note).toMatch(/depends on this browser/);
  });
  it('words the switch and the "nothing is arriving" notice for where the user is', () => {
    expect(systemSoundHint('mac', 'chrome')).toBe('Tab sound only on macOS: share a browser tab and tick "Also share tab audio".');
    expect(systemSoundHint('windows', 'chrome')).toMatch(/everything the computer plays when you share the whole screen/);
    expect(systemSoundHint('linux', 'firefox')).toMatch(/Firefox does not give web pages system sound, so this has no effect here/);
    expect(noSystemSound('mac', 'edge')).toMatch(/On macOS only a browser tab can be recorded with sound.*A window or the whole screen is recorded without sound/);
    expect(noSystemSound('windows', 'chrome')).toMatch(/tick "Also share tab audio" or "Also share system audio".*single window never includes sound/);
    expect(noSystemSound('mac', 'safari')).toMatch(/Safari shares the picture only/);
    expect(noSystemSound('other', 'other')).toMatch(/Chrome and Edge share sound for a browser tab/);
  });
});
